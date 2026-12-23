// ========================
// Legal-move check for guests
// ========================
// The host broadcasts every transition separately, so each new state must be
// exactly what the game engine produces from the previous one. The guest runs
// the engine on its own copy, feeding it the cards that have just appeared.

import {
  activePlayerId, dealInitialCards, dealerHitOne, finalizeDealerHand, finishOpening, flipDealerHoleCard,
  isBlackjack, playerDeclineInsurance, playerDoubleDown, playerHit, playerInsure, playerSplit, playerStand, playerSurrender,
  removeSeat, resolveResults, sanitizeStateForBroadcast, SHOE_SIZE, startNewRound, type Card, type GameState,
} from './blackjack.ts';

/** Moves that only their own player can start. A stand can also be a timeout. */
export type OwnMove = 'bet' | 'hit' | 'double' | 'split' | 'surrender' | 'insure';

export interface Step {
  legal: boolean;
  /** Set when the step is a move by one seat. */
  move?: { playerId: string; kind: OwnMove };
}

export function tableCards(state: GameState): Card[] {
  return [
    ...state.dealer.cards,
    ...Object.values(state.players).flatMap((player) => player.hands.flatMap((hand) => hand.cards)),
    ...(state.discards ?? []),
  ];
}

/** Canonical text of everything that affects the game. Seat order counts; key
 *  order and the difference between undefined and null do not. */
function fingerprint(state: GameState): string {
  const view = sanitizeStateForBroadcast(state);
  return JSON.stringify([
    view.phase, !!view.openingPending, view.roundNumber, view.settings, view.dealer, Object.entries(view.players), view.discards ?? [],
  ], (_key, value: unknown) => {
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)));
  });
}

/** Cards of `next` that were not on the table before, in the order they left the shoe. */
export function freshCards(prev: GameState, next: GameState): Card[] {
  const known = new Set(prev.phase === 'betting' ? [] : tableCards(prev).map((card) => card.n));
  return tableCards(next).filter((card) => !known.has(card.n)).toSorted((a, b) => (a.n ?? -1) - (b.n ?? -1));
}

export function isEmptySeat(state: GameState, id: string): boolean {
  const { hands: [hand, ...rest], activeHandIndex } = state.players[id];
  return !rest.length && activeHandIndex === 0 && !hand.cards.length && hand.bet === 0 && hand.insuranceBet === 0
    && !hand.busted && !hand.blackjack && !hand.doubled && !hand.surrendered && !hand.result && !hand.payout;
}

export function checkStep(before: GameState, next: GameState): Step {
  const target = fingerprint(next);
  if (fingerprint(before) === target) return { legal: true };

  const fresh = freshCards(before, next);
  const start = fresh[0]?.n ?? 0;
  if (!Number.isInteger(start) || start < 0 || start + fresh.length > SHOE_SIZE) return { legal: false };
  // Only the fresh cards matter; the filler gives the shoe its real depth.
  const filler: Card = { suit: 'spades', rank: '2', faceUp: true };
  const deck = [
    ...Array.from({ length: SHOE_SIZE - start - fresh.length }, () => filler),
    ...fresh.map((card) => ({ ...card, faceUp: true })).toReversed(),
  ];
  const hole = next.dealer.cards[1];
  const prev: GameState = {
    ...before, deck, seedCommits: undefined, cutRequested: undefined,
    // Once shown, the hole card must explain every decision made while it was hidden.
    dealer: hole?.faceUp && before.dealer.cards.length === 2 && !before.dealer.cards[1].faceUp && hole.n === before.dealer.cards[1].n
      ? { ...before.dealer, cards: [before.dealer.cards[0], { ...hole, faceUp: false }] } : before.dealer,
  };
  const matches = (state: GameState) => state !== prev && fingerprint(state) === target;

  const gone = Object.keys(prev.players).filter((id) => !next.players[id]);
  const added = Object.keys(next.players).filter((id) => !prev.players[id]);
  if (gone.length || added.length) {
    if (gone.length + added.length !== 1) return { legal: false };
    return { legal: gone.length ? matches(removeSeat(prev, gone[0]))
      : isEmptySeat(next, added[0]) && matches({ ...prev, players: { ...prev.players, [added[0]]: next.players[added[0]] } }) };
  }

  if (prev.phase === 'betting') {
    if (next.phase !== 'betting') return { legal: matches(dealInitialCards({ ...prev, shoeNumber: next.shoeNumber, draw: next.draw })) };
    const playerId = Object.keys(next.players).find((id) => next.players[id].ready && !prev.players[id].ready);
    if (!playerId) return { legal: false };
    const player = prev.players[playerId];
    const bet = next.players[playerId].hands[0].bet;
    const placed = { ...player, ready: true, balance: player.balance - bet, hands: [{ ...player.hands[0], bet }] };
    return {
      legal: Number.isSafeInteger(bet) && bet > 0 && bet <= player.balance && matches({ ...prev, players: { ...prev.players, [playerId]: placed } }),
      move: { playerId, kind: 'bet' },
    };
  }

  if (prev.phase === 'playing') {
    if (matches(finishOpening(prev))) return { legal: true };
    // The peek already ruled out a natural, so one cannot appear afterwards.
    if (matches(flipDealerHoleCard(prev))) return { legal: !isBlackjack(prev.dealer.cards) };
    const active = activePlayerId(prev);
    if (active) {
      if (matches(playerStand(prev, active))) return { legal: true };
      for (const [kind, act] of [['hit', playerHit], ['double', playerDoubleDown], ['split', playerSplit], ['surrender', playerSurrender]] as const) {
        if (matches(act(prev, active))) return { legal: true, move: { playerId: active, kind } };
      }
    }
    for (const playerId of prev.openingPending ? Object.keys(prev.players) : []) {
      if (matches(playerInsure(prev, playerId))) return { legal: true, move: { playerId, kind: 'insure' } };
      if (matches(playerDeclineInsurance(prev, playerId))) return { legal: true };
    }
    return { legal: false };
  }

  if (prev.phase === 'dealer-turn') {
    return { legal: matches(dealerHitOne(prev)) || matches(resolveResults(finalizeDealerHand(prev))) };
  }
  return { legal: matches(startNewRound(prev)) };
}
