// Engine unit tests. Run with: npm test
// (Node's built-in test runner + type stripping — no test dependencies.)
import { describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';

import type { Card, Rank, Suit, Hand, GameState } from './blackjack.ts';
import {
  DEFAULT_ROOM_SETTINGS,
  RESHUFFLE_THRESHOLD,
  createDeck,
  dealCard,
  finishOpening,
  activePlayerId,
  removeSeat,
  startNewRound,
  approximateDecks,
  createEmptyHand,
  handValue,
  isSoft17,
  isBlackjack,
  canSplit,
  nextPlayableHandIndex,
  dealInitialCards,
  playerHit,
  playerStand,
  playerDoubleDown,
  playerSplit,
  playerSurrender,
  playerInsure,
  playerDeclineInsurance,
  hasPendingInsuranceDecision,
  autoStandTimedOutPlayers,
  shouldDealerHit,
  resolveResults,
  sanitizeStateForBroadcast,
  isDealerBlackjackPending,
  allPlayersFinished,
  flipDealerHoleCard,
  dealerHitOne,
  finalizeDealerHand,
  playDealerHand,
  createInitialGameState,
} from './blackjack.ts';

function c(rank: Rank, suit: Suit = 'spades', faceUp = true): Card {
  return { rank, suit, faceUp };
}

function hand(cards: Card[], overrides: Partial<Hand> = {}): Hand {
  return { ...createEmptyHand(), cards, bet: 10, ...overrides };
}

/** Cards without their shoe position. */
const faces = (cards: Card[]) => cards.map(({ suit, rank, faceUp }) => ({ suit, rank, faceUp }));

/** Filler deck above the cut for a single player. Cards passed in `top` are drawn first (dealCard pops the end). */
function deckWithTop(top: Card[]): Card[] {
  const filler: Card[] = Array.from({ length: 80 }, () => c('2', 'clubs'));
  return [...filler, ...top.toReversed()];
}

function baseState(overrides: Partial<GameState> = {}): GameState {
  return {
    phase: 'playing',
    phaseStartedAt: Date.now(),
    turnStartedAt: Date.now(),
    deck: deckWithTop([]),
    dealer: createEmptyHand(),
    players: {},
    roundNumber: 1,
    settings: { ...DEFAULT_ROOM_SETTINGS, insuranceEnabled: true, surrenderEnabled: true },
    tableOpen: true,
    hostId: 'host',
    hostName: 'Host',
    ...overrides,
  };
}

function statePlayer(state: GameState, id = 'p1') {
  const player = state.players[id];
  assert.ok(player, `player ${id} missing`);
  return player;
}

describe('hand valuation', () => {
  it('counts aces as 11 then downgrades to avoid busting', () => {
    assert.equal(handValue([c('A'), c('9')]), 20);
    assert.equal(handValue([c('A'), c('9'), c('5')]), 15);
    assert.equal(handValue([c('A'), c('A'), c('9')]), 21);
    assert.equal(handValue([c('A'), c('A'), c('A'), c('K')]), 13);
  });

  it('counts face cards as 10', () => {
    assert.equal(handValue([c('J'), c('Q')]), 20);
    assert.equal(handValue([c('K'), c('5'), c('6')]), 21);
  });

  it('detects soft 17 vs hard 17', () => {
    assert.equal(isSoft17([c('A'), c('6')]), true);
    assert.equal(isSoft17([c('10'), c('7')]), false);
    assert.equal(isSoft17([c('A'), c('6'), c('10')]), false); // ace downgraded → hard 17
  });

  it('detects natural blackjack only on two cards', () => {
    assert.equal(isBlackjack([c('A'), c('K')]), true);
    assert.equal(isBlackjack([c('7'), c('7'), c('7')]), false);
  });
});

describe('dealer rules', () => {
  it('dealer stands on soft 17', () => {
    const state = baseState({
      phase: 'dealer-turn',
      dealer: hand([c('A'), c('6')], { bet: 0 }),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('9')], { stood: true })], activeHandIndex: 1, balance: 100, ready: true } },
    });
    assert.equal(shouldDealerHit(state), false);
  });

  it('dealer hits 16 and does not draw when every player busted', () => {
    const dealer = hand([c('10'), c('6')], { bet: 0 });
    const active = baseState({
      phase: 'dealer-turn',
      dealer,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('9')], { stood: true })], activeHandIndex: 1, balance: 100, ready: true } },
    });
    assert.equal(shouldDealerHit(active), true);

    const allBusted = baseState({
      phase: 'dealer-turn',
      dealer,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('9'), c('5')], { busted: true })], activeHandIndex: 1, balance: 100, ready: true } },
    });
    assert.equal(shouldDealerHit(allBusted), false);

    const allSurrendered = baseState({
      phase: 'dealer-turn',
      dealer,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')], { surrendered: true, stood: true })], activeHandIndex: 1, balance: 100, ready: true } },
    });
    assert.equal(shouldDealerHit(allSurrendered), false);

    const bustedPlusSittingOut = baseState({
      phase: 'dealer-turn',
      dealer,
      players: {
        p1: { id: 'p1', name: 'P1', hands: [hand([c('10'), c('9'), c('5')], { busted: true })], activeHandIndex: 1, balance: 100, ready: true },
        p2: { id: 'p2', name: 'P2', hands: [hand([], { bet: 0, stood: true })], activeHandIndex: 0, balance: 100, ready: false },
      },
    });
    assert.equal(shouldDealerHit(bustedPlusSittingOut), false);

    const allNaturalBlackjacks = baseState({
      phase: 'dealer-turn',
      dealer,
      players: {
        p1: { id: 'p1', name: 'P1', hands: [hand([c('A'), c('K')], { blackjack: true, stood: true })], activeHandIndex: 1, balance: 100, ready: true },
      },
    });
    assert.equal(shouldDealerHit(allNaturalBlackjacks), false);
  });
});

describe('nextPlayableHandIndex', () => {
  it('skips resolved hands and stops at a playable one', () => {
    const hands = [
      hand([c('10'), c('A')], { stood: true }),
      hand([c('10'), c('A')], { stood: true }),
      hand([c('9'), c('9')]),
    ];
    assert.equal(nextPlayableHandIndex(hands, 0), 2);
    assert.equal(nextPlayableHandIndex(hands, 1), 2);
  });

  it('returns hands.length when nothing is playable', () => {
    const hands = [hand([c('10'), c('9')], { stood: true })];
    assert.equal(nextPlayableHandIndex(hands, 0), 1);
  });
});

describe('splitting', () => {
  it('allows mixed ten-value splits and enforces limits', () => {
    const settings = DEFAULT_ROOM_SETTINGS;
    assert.equal(canSplit(hand([c('10'), c('J')]), 100, settings, 1), true);
    assert.equal(canSplit(hand([c('9'), c('10')]), 100, settings, 1), false);
    assert.equal(canSplit(hand([c('8'), c('8')]), 100, settings, 4), false); // max 4 hands
    assert.equal(canSplit(hand([c('8'), c('8')]), 5, settings, 1), false); // cannot afford
    assert.equal(canSplit(hand([c('8'), c('8')]), 100, { ...settings, splitEnabled: false }, 1), false);
  });

  it('resets insuranceBet to 0 on the second split hand', () => {
    const state = baseState({
      deck: deckWithTop([c('3', 'hearts'), c('4', 'diamonds')]),
      players: {
        p1: {
          id: 'p1',
          name: 'P',
          hands: [hand([c('8', 'spades'), c('8', 'hearts')], { insuranceBet: 5 })],
          activeHandIndex: 0,
          balance: 100,
          ready: true,
        },
      },
    });
    const next = playerSplit(state, 'p1');
    const player = statePlayer(next);
    assert.equal(player.hands[0].insuranceBet, 5);
    assert.equal(player.hands[1].insuranceBet, 0);
  });

  it('advances past split hands that both auto-stand on 21 (stuck-hand regression)', () => {
    // Player has a pair of tens (active) plus a later playable hand from an
    // earlier split. Both split hands will draw an ace → auto-stand on 21.
    // The active index must skip to the remaining playable hand.
    const state = baseState({
      deck: deckWithTop([c('A', 'hearts'), c('A', 'diamonds')]),
      players: {
        p1: {
          id: 'p1',
          name: 'P',
          hands: [hand([c('10', 'spades'), c('10', 'hearts')]), hand([c('6'), c('9')])],
          activeHandIndex: 0,
          balance: 100,
          ready: true,
        },
      },
    });

    const next = playerSplit(state, 'p1');
    const player = statePlayer(next);
    assert.equal(player.hands.length, 3);
    assert.equal(handValue(player.hands[0].cards), 21);
    assert.equal(handValue(player.hands[1].cards), 21);
    assert.equal(player.hands[0].stood, true);
    assert.equal(player.hands[1].stood, true);
    assert.equal(player.hands[0].blackjack, false); // split 21 is not a natural
    assert.equal(player.activeHandIndex, 2); // skipped both stood hands
    assert.equal(player.balance, 90); // second bet deducted
  });

  it('hitting to 21 skips a following auto-stood hand', () => {
    const state = baseState({
      deck: deckWithTop([c('5', 'hearts')]),
      players: {
        p1: {
          id: 'p1',
          name: 'P',
          hands: [
            hand([c('10'), c('6')]),
            hand([c('10', 'hearts'), c('A', 'hearts')], { stood: true }), // auto-stood split 21
            hand([c('7'), c('7')]),
          ],
          activeHandIndex: 0,
          balance: 100,
          ready: true,
        },
      },
    });

    const next = playerHit(state, 'p1');
    const player = statePlayer(next);
    assert.equal(handValue(player.hands[0].cards), 21);
    assert.equal(player.hands[0].stood, true);
    assert.equal(player.activeHandIndex, 2);
  });
});

describe('phase guards', () => {
  it('rejects actions outside the playing phase', () => {
    const players = {
      p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true },
    };
    for (const phase of ['betting', 'dealer-turn', 'results'] as const) {
      const state = baseState({ phase, players });
      assert.equal(playerHit(state, 'p1'), state);
      assert.equal(playerStand(state, 'p1'), state);
      assert.equal(playerDoubleDown(state, 'p1'), state);
      assert.equal(playerSplit(state, 'p1'), state);
      assert.equal(playerSurrender(state, 'p1'), state);
    }
  });
});

describe('double down and surrender', () => {
  it('doubles the bet, draws exactly one card, and stands', () => {
    const state = baseState({
      deck: deckWithTop([c('5', 'hearts')]),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('6'), c('5')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    const next = playerDoubleDown(state, 'p1');
    const player = statePlayer(next);
    assert.equal(player.hands[0].bet, 20);
    assert.equal(player.hands[0].cards.length, 3);
    assert.equal(player.hands[0].stood, true);
    assert.equal(player.balance, 90);
  });

  it('refunds half the bet on surrender', () => {
    const state = baseState({
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    const next = playerSurrender(state, 'p1');
    const player = statePlayer(next);
    assert.equal(player.hands[0].surrendered, true);
    assert.equal(player.balance, 105);
  });

  it('rejects surrender on split hands', () => {
    const state = baseState({
      players: {
        p1: {
          id: 'p1',
          name: 'P',
          hands: [hand([c('8'), c('6')]), hand([c('8'), c('7')])],
          activeHandIndex: 0,
          balance: 100,
          ready: true,
        },
      },
    });
    const next = playerSurrender(state, 'p1');
    assert.equal(next, state); // unchanged
  });
});

describe('insurance', () => {
  const dealerAce = () => hand([c('A', 'hearts'), c('K', 'clubs', false)], { bet: 0 });

  it('costs half the bet and is deducted from balance', () => {
    const state = baseState({
      openingPending: true,
      dealer: dealerAce(),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    const next = playerInsure(state, 'p1');
    const player = statePlayer(next);
    assert.equal(player.hands[0].insuranceBet, 5);
    assert.equal(player.balance, 95);
  });

  it('is rejected after the player has acted (3+ cards) or split', () => {
    const acted = baseState({
      openingPending: true,
      dealer: dealerAce(),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('2'), c('3'), c('5')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    assert.equal(playerInsure(acted, 'p1'), acted);

    const split = baseState({
      openingPending: true,
      dealer: dealerAce(),
      players: {
        p1: { id: 'p1', name: 'P', hands: [hand([c('8'), c('5')]), hand([c('8'), c('7')])], activeHandIndex: 0, balance: 100, ready: true },
      },
    });
    assert.equal(playerInsure(split, 'p1'), split);
  });

  it('is rejected when the dealer does not show an ace or the rule is off', () => {
    const noAce = baseState({
      openingPending: true,
      dealer: hand([c('9', 'hearts'), c('K', 'clubs', false)], { bet: 0 }),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    assert.equal(playerInsure(noAce, 'p1'), noAce);

    const ruleOff = baseState({
      openingPending: true,
      dealer: dealerAce(),
      settings: { ...DEFAULT_ROOM_SETTINGS, insuranceEnabled: false },
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    assert.equal(playerInsure(ruleOff, 'p1'), ruleOff);
  });

  it('tracks pending insurance decisions and allows declining insurance', () => {
    const state = baseState({
      openingPending: true,
      dealer: dealerAce(),
      turnStartedAt: 1000,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    assert.equal(hasPendingInsuranceDecision(state), true);

    const declined = playerDeclineInsurance(state, 'p1');
    assert.equal(declined.players.p1.hands[0].insuranceDecided, true);
    assert.equal(hasPendingInsuranceDecision(declined), false);

    const insured = playerInsure(state, 'p1');
    assert.equal(insured.players.p1.hands[0].insuranceDecided, true);
    assert.ok(insured.turnStartedAt >= 1000);
    assert.equal(hasPendingInsuranceDecision(insured), false);
  });
});

describe('autoStandTimedOutPlayers', () => {
  it('stands only the active hand and leaves the next decision open', () => {
    const state = baseState({
      players: {
        p1: {
          id: 'p1',
          name: 'P1',
          hands: [hand([c('8'), c('5')]), hand([c('8'), c('6')])],
          activeHandIndex: 0,
          balance: 100,
          ready: true,
        },
        p2: {
          id: 'p2',
          name: 'P2',
          hands: [hand([c('10'), c('7')], { stood: true })],
          activeHandIndex: 1,
          balance: 100,
          ready: true,
        },
      },
    });
    const next = autoStandTimedOutPlayers(state);
    assert.equal(next.players.p1.hands[0].stood, true);
    assert.equal(next.players.p1.hands[1].stood, false);
    assert.equal(next.players.p1.activeHandIndex, 1);
    assert.equal(next.players.p2, state.players.p2);
  });
});

describe('settlement', () => {
  function settle(playerHands: Hand[], dealerCards: Card[], dealerFlags: Partial<Hand> = {}) {
    const state = baseState({
      phase: 'results',
      dealer: hand(dealerCards, { bet: 0, stood: true, ...dealerFlags }),
      players: { p1: { id: 'p1', name: 'P', hands: playerHands, activeHandIndex: playerHands.length, balance: 100, ready: true } },
    });
    return statePlayer(resolveResults(state));
  }

  it('pays 3:2 on natural blackjack', () => {
    const player = settle([hand([c('A'), c('K')], { blackjack: true, stood: true })], [c('10', 'hearts'), c('9', 'hearts')]);
    assert.equal(player.hands[0].result, 'blackjack');
    assert.equal(player.hands[0].payout, 25); // 10 + floor(10 * 1.5)
    assert.equal(player.balance, 125);
  });

  it('pays 1:1 on a win and pushes ties', () => {
    const win = settle([hand([c('10'), c('9')], { stood: true })], [c('10', 'hearts'), c('8', 'hearts')]);
    assert.equal(win.hands[0].result, 'win');
    assert.equal(win.balance, 120);

    const push = settle([hand([c('10'), c('9')], { stood: true })], [c('10', 'hearts'), c('9', 'hearts')]);
    assert.equal(push.hands[0].result, 'push');
    assert.equal(push.balance, 110);
  });

  it('player blackjack pushes against dealer blackjack', () => {
    const player = settle(
      [hand([c('A'), c('K')], { blackjack: true, stood: true })],
      [c('A', 'hearts'), c('Q', 'hearts')],
      { blackjack: true }
    );
    assert.equal(player.hands[0].result, 'push');
    assert.equal(player.balance, 110);
  });

  it('busted hand loses even when the dealer busts', () => {
    const player = settle(
      [hand([c('10'), c('9'), c('5')], { busted: true })],
      [c('10', 'hearts'), c('9', 'hearts'), c('5', 'hearts')],
      { busted: true }
    );
    assert.equal(player.hands[0].result, 'lose');
    assert.equal(player.balance, 100);
  });

  it('surrendered hand gets no payout at settlement (half was refunded earlier)', () => {
    const player = settle([hand([c('10'), c('6')], { surrendered: true, stood: true })], [c('10', 'hearts'), c('9', 'hearts')]);
    assert.equal(player.hands[0].result, 'lose');
    assert.equal(player.balance, 100);
  });

  it('pays insurance 2:1 plus stake when dealer has blackjack, loses it otherwise', () => {
    const insured = settle(
      [hand([c('10'), c('9')], { stood: true, insuranceBet: 5 })],
      [c('A', 'hearts'), c('K', 'hearts')],
      { blackjack: true }
    );
    assert.equal(insured.insurancePayout, 15);
    assert.equal(insured.balance, 115); // hand loses, insurance pays 15

    const wasted = settle(
      [hand([c('10'), c('9')], { stood: true, insuranceBet: 5 })],
      [c('10', 'hearts'), c('8', 'hearts')]
    );
    assert.equal(wasted.insurancePayout, undefined);
    assert.equal(wasted.balance, 120); // hand wins, insurance stake already gone
  });
});

describe('shoe management', () => {
  it('swaps in a fresh shoe at the round boundary when below the threshold', () => {
    const shortDeck = Array.from({ length: RESHUFFLE_THRESHOLD - 1 }, () => c('2', 'clubs'));
    const state = baseState({
      phase: 'betting',
      deck: shortDeck,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    const next = dealInitialCards(state);
    // 2 player cards + 2 dealer cards drawn from a fresh 312-card shoe
    assert.equal(next.deck.length, 312 - 4);
  });

  it('keeps the current shoe when above the threshold', () => {
    const deck = createDeck(6).slice(0, RESHUFFLE_THRESHOLD + 20);
    const state = baseState({
      phase: 'betting',
      deck,
      players: { p1: { id: 'p1', name: 'P', hands: [hand([])], activeHandIndex: 0, balance: 100, ready: true } },
    });
    const next = dealInitialCards(state);
    assert.equal(next.deck.length, deck.length - 4);
  });
});

describe('broadcast sanitization', () => {
  it('strips the deck and masks the dealer hole card', () => {
    const holeCard = c('7', 'diamonds', false);
    const state = baseState({
      dealer: hand([c('A', 'hearts'), holeCard], { bet: 0 }),
      players: { p1: { id: 'p1', name: 'P', hands: [hand([c('10'), c('6')])], activeHandIndex: 0, balance: 100, ready: true } },
    });

    const sanitized = sanitizeStateForBroadcast(state);
    assert.equal(sanitized.deck.length, 0);
    assert.equal(sanitized.dealer.cards.length, 2);
    assert.equal(sanitized.dealer.cards[0].rank, 'A'); // up-card intact
    const maskedHole = sanitized.dealer.cards[1];
    assert.equal(maskedHole.faceUp, false);
    assert.equal(maskedHole.rank, '2'); // placeholder never triggers false 21 with a 10
    assert.notEqual(`${maskedHole.rank}-${maskedHole.suit}`, '7-diamonds'); // real card not leaked
    // Original state untouched
    assert.equal(state.dealer.cards[1].rank, '7');
    // Face-up player hands are passed through unchanged
    assert.equal(sanitized.players.p1, state.players.p1);
  });

  it('leaves fully face-up dealers unchanged', () => {
    const state = baseState({
      phase: 'dealer-turn',
      dealer: hand([c('A', 'hearts'), c('K', 'clubs')], { bet: 0 }),
    });
    const sanitized = sanitizeStateForBroadcast(state);
    assert.deepEqual(sanitized.dealer.cards, state.dealer.cards);
  });
});

describe('isDealerBlackjackPending', () => {
  it('is true only while a natural 21 has a face-down hole card', () => {
    const pending = baseState({ dealer: hand([c('A', 'hearts'), c('K', 'clubs', false)], { bet: 0 }) });
    assert.equal(isDealerBlackjackPending(pending), true);

    const revealed = baseState({ dealer: hand([c('A', 'hearts'), c('K', 'clubs')], { bet: 0 }) });
    assert.equal(isDealerBlackjackPending(revealed), false);

    const noBJ = baseState({ dealer: hand([c('A', 'hearts'), c('9', 'clubs', false)], { bet: 0 }) });
    assert.equal(isDealerBlackjackPending(noBJ), false);
  });
});

describe('live table sequence', () => {
  function seat(id: string) {
    return { id, name: id, hands: [hand([])], activeHandIndex: 0, balance: 100, ready: true };
  }

  function opening(...ranks: Rank[]) {
    return dealInitialCards(baseState({
      phase: 'betting',
      players: { a: seat('a'), b: seat('b') },
      deck: [...createDeck().slice(0, 180), ...ranks.toReversed().map(rank => c(rank))],
    }));
  }

  it('deals two passes and rejects out-of-turn and premature actions', () => {
    const game = opening('2', '3', '6', '5', '7', 'K', '4');
    assert.deepEqual(faces(game.players.a.hands[0].cards), [c('2'), c('5')]);
    assert.deepEqual(faces(game.players.b.hands[0].cards), [c('3'), c('7')]);
    assert.deepEqual(faces(game.dealer.cards), [c('6'), c('K', 'spades', false)]);
    assert.equal(playerHit(game, 'a'), game);
    const ready = finishOpening(game);
    assert.equal(playerHit(ready, 'b'), ready);
    assert.equal(playerDoubleDown(ready, 'b'), ready);
    assert.equal(playerSurrender(ready, 'b'), ready);
    const next = autoStandTimedOutPlayers(ready);
    assert.equal(activePlayerId(next), 'b');
    assert.equal(playerHit(next, 'b').players.b.hands[0].cards[2].rank, '4');
  });

  it('starts a full turn only when the acting seat leaves', () => {
    const ready = { ...finishOpening(opening('2', '3', '6', '5', '7', 'K')), turnStartedAt: 1 };
    assert.equal(removeSeat(ready, 'b').turnStartedAt, 1);
    const next = removeSeat(ready, 'a');
    assert.ok(next.turnStartedAt > 1);
    assert.equal(activePlayerId(next), 'b');
  });

  it('reserves the second split draw until after hits or doubles', () => {
    const ready = finishOpening(opening('8', '3', '6', '8', '7', 'K', '2', '9', '4'));
    const split = playerSplit(ready, 'a');
    assert.deepEqual(faces(split.players.a.hands[1].cards), [c('8')]);
    const doubled = playerDoubleDown(split, 'a');
    assert.deepEqual(faces(doubled.players.a.hands[0].cards), [c('8'), c('2'), c('9')]);
    assert.deepEqual(faces(doubled.players.a.hands[1].cards), [c('8'), c('4')]);
    assert.equal(activePlayerId(doubled), 'a');
  });

  it('gives each split ace one card and pays a split 21 as an ordinary hand', () => {
    const ready = finishOpening(opening('A', '3', '6', 'A', '7', 'K', 'K', 'A'));
    const split = playerSplit(ready, 'a');
    assert.ok(split.players.a.hands.every(h => h.stood && !h.blackjack && h.cards.length === 2));
    assert.equal(activePlayerId(split), 'b');
    const settled = resolveResults({ ...split, phase: 'results', dealer: hand([c('K'), c('9')]) });
    assert.equal(settled.players.a.hands[0].payout, 20);
    assert.equal(resolveResults(settled), settled);
    assert.equal(playerSplit(split, 'a'), split);
  });

  it('handles insurance for a natural and closes undecided offers before play', () => {
    const game = opening('A', '3', 'A', 'K', '7', 'K');
    const insured = playerInsure(game, 'a');
    assert.equal(insured.players.a.balance, 95);
    assert.equal(hasPendingInsuranceDecision(insured), true);
    assert.equal(finishOpening(insured).phase, 'dealer-turn');
    const noBJ = opening('A', '3', 'A', 'K', '7', '9');
    const next = finishOpening(noBJ);
    assert.equal(activePlayerId(next), 'b');
    assert.equal(playerInsure(next, 'b'), next);
    assert.equal(next.dealer.cards[1].faceUp, false);
  });

  it('preserves the shoe through betting and only shares a half-deck estimate', () => {
    const game = opening('2', '3', '6', '5', '7', 'K', '4');
    const next = startNewRound({ ...game, phase: 'results' });
    assert.equal(next.deck, game.deck);
    assert.equal(next.shoeNumber, game.shoeNumber);
    const peer = sanitizeStateForBroadcast(next);
    assert.equal(approximateDecks(peer), 3.5);
    assert.equal(peer.deck.length, 0);
    const fresh = startNewRound({ ...game, phase: 'results', deck: game.deck.slice(0, 79) });
    assert.equal(fresh.shoeNumber, 2);
    assert.equal(fresh.deck.length, 312);
    assert.equal(dealCard([c('7')]).deck.length, 0);
    assert.throws(() => dealCard([]), RangeError);
  });
});

describe('transition guards', () => {
  const seat = (hands: Hand[], id = 'p1') => ({ id, name: id, hands, activeHandIndex: 0, balance: 100, ready: true });
  const dealer = () => hand([c('10', 'hearts'), c('6', 'clubs', false)], { bet: 0 });
  const live = (overrides: Partial<GameState> = {}) =>
    baseState({ dealer: dealer(), players: { p1: seat([hand([c('10'), c('7')])]) }, ...overrides });

  it('keeps the hole card down until every hand is finished', () => {
    for (const phase of ['betting', 'dealer-turn', 'results'] as const) {
      const state = live({ phase });
      assert.equal(flipDealerHoleCard(state), state);
    }
    const acting = live();
    assert.equal(flipDealerHoleCard(acting), acting);
    assert.equal(playDealerHand(acting), acting);
    const opening = live({ openingPending: true, players: { p1: seat([hand([c('10'), c('7')], { stood: true })]) } });
    assert.equal(flipDealerHoleCard(opening), opening);
    assert.equal(flipDealerHoleCard({ ...opening, openingPending: false }).phase, 'dealer-turn');
  });

  it('ignores dealer draws and finalization that arrive early, late or twice', () => {
    for (const phase of ['betting', 'playing', 'results'] as const) {
      const state = live({ phase });
      assert.equal(dealerHitOne(state), state);
      assert.equal(finalizeDealerHand(state), state);
    }
    const drawing = live({ phase: 'dealer-turn', deck: deckWithTop([c('5'), c('9')]) });
    assert.equal(finalizeDealerHand(drawing), drawing); // dealer still owes a card on 16
    const done = dealerHitOne(drawing);
    assert.equal(handValue(done.dealer.cards), 21);
    assert.equal(dealerHitOne(done), done);
    const final = finalizeDealerHand(done);
    assert.equal(finalizeDealerHand(final), final);
  });

  it('never settles a round before the results phase', () => {
    for (const phase of ['betting', 'playing', 'dealer-turn'] as const) {
      const state = live({ phase });
      assert.equal(resolveResults(state), state);
    }
  });

  it('does not wipe placed bets when a new round starts twice', () => {
    for (const phase of ['betting', 'playing', 'dealer-turn'] as const) {
      const state = live({ phase });
      assert.equal(startNewRound(state), state);
    }
  });

  it('does not let a seat without cards hang the round', () => {
    const state = live({
      players: { p1: seat([hand([c('10'), c('7')], { stood: true })]), late: seat([createEmptyHand()], 'late') },
    });
    assert.equal(activePlayerId(state), undefined);
    assert.equal(allPlayersFinished(state), true);
  });

  it('does not invent a shoe on a peer replica', () => {
    const peer = sanitizeStateForBroadcast(live({ phase: 'results', shoeNumber: 3 }));
    const next = startNewRound(peer);
    assert.equal(next.phase, 'betting');
    assert.equal(next.shoeNumber, 3);
    assert.equal(next.deck.length, 0);
    assert.equal(approximateDecks(next), approximateDecks(peer));
    // A host whose shoe is spent still gets a new one.
    assert.equal(startNewRound(live({ phase: 'results', shoeNumber: 3, deck: [] })).shoeNumber, 4);
  });
});

describe('shoe reserve', () => {
  it('survives five seats splitting to four hands on the cheapest legal cards', () => {
    const players = Object.fromEntries(Array.from({ length: 5 }, (_, i) =>
      [`p${i}`, { id: `p${i}`, name: 'P', hands: [hand([])], activeHandIndex: 0, balance: 1000, ready: true }]));
    const opening = [...Array.from({ length: 5 }, () => c('2')), c('6'), ...Array.from({ length: 5 }, () => c('2')), c('10')];
    const betting = (size: number) => baseState({
      phase: 'betting', shoeNumber: 1, players,
      deck: [...Array.from({ length: size - opening.length }, () => c('K')), ...opening.toReversed()],
    });
    // Smallest shoe the engine agrees to deal from.
    let size = RESHUFFLE_THRESHOLD;
    while (dealInitialCards(betting(size)).shoeNumber !== 1) size++;
    let state = finishOpening(dealInitialCards(betting(size)));

    // Always draw the cheapest card left in a six-deck shoe, or a two while it allows another split.
    const left = new Map<Rank, number>((['A', '2', '3', '4', '5', '6', '7', '8', '9'] as Rank[]).map(rank => [rank, 24]));
    left.set('2', 14);
    left.set('6', 23);
    const rig = (rank: Rank) => { state = { ...state, deck: [...state.deck.slice(0, -1), c(rank)] }; };
    for (let id = activePlayerId(state); id; id = activePlayerId(state)) {
      const player = state.players[id];
      const splitting = canSplit(player.hands[player.activeHandIndex], player.balance, state.settings, player.hands.length);
      const rank = splitting && player.hands.length < 3 ? '2' : [...left].find(([, count]) => count > 0)![0];
      left.set(rank, left.get(rank)! - 1);
      rig(rank);
      const before = state.deck.length;
      state = splitting ? playerSplit(state, id) : playerHit(state, id);
      // Finishing a hand also deals the next split hand, which draws a filler ten.
      assert.ok(before - state.deck.length <= 2);
    }
    assert.ok(Object.values(state.players).every(p => p.hands.length === 4));
    assert.equal(playDealerHand(state).phase, 'results');
  });
});

describe('randomized rounds', () => {
  // Independent scoring: does not use the engine's value, bust or natural logic.
  const score = (cards: Card[]) => {
    const hard = cards.reduce((sum, card) => sum + (card.rank === 'A' ? 1 : Number(card.rank) || 10), 0);
    return hard <= 11 && cards.some(card => card.rank === 'A') ? hard + 10 : hard;
  };
  const cardKey = (card: Card) => `${card.rank}-${card.suit}`;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  it('conserves chips and cards over thousands of rounds of legal and illegal play', () => {
    let seed = 0x5eed1234;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 0x1_0000_0000;
    };
    const int = (n: number) => Math.floor(random() * n);
    const rng = mock.method(crypto, 'getRandomValues', (buffer: Uint32Array) => {
      buffer[0] = Math.floor(random() * 0x1_0000_0000);
      return buffer;
    });
    const seen = { split4: 0, doubled: 0, surrendered: 0, insured: 0, dealerBJ: 0, natural: 0, left: 0, joined: 0, shoes: 0, emptied: 0 };

    try {
      for (let table = 0; table < 16; table++) {
        const settings = { insuranceEnabled: table % 2 === 0, surrenderEnabled: table % 4 < 2, splitEnabled: table % 8 < 6 };
        let state: GameState = { ...createInitialGameState(settings), tableOpen: true };
        let nextId = 0;
        let used: Card[] = []; // Discards from the current shoe.
        // Stakes and refunds recorded from outside the engine.
        let ledger = new Map<string, number>();

        const checkCards = () => {
          const onTable = [...state.dealer.cards, ...Object.values(state.players).flatMap(p => p.hands.flatMap(h => h.cards))];
          const counts = new Map<string, number>();
          for (const card of [...state.deck, ...used, ...onTable]) counts.set(cardKey(card), (counts.get(cardKey(card)) ?? 0) + 1);
          assert.equal(counts.size, 52);
          assert.ok([...counts.values()].every(n => n === 6), 'every card must exist exactly six times');
        };
        const checkMoney = () => {
          for (const p of Object.values(state.players)) assert.ok(Number.isSafeInteger(p.balance) && p.balance >= 0, `balance ${p.balance}`);
        };
        const checkLeaks = () => {
          const peer = sanitizeStateForBroadcast(state);
          assert.equal(peer.deck.length, 0);
          const hole = state.dealer.cards.findIndex(card => !card.faceUp);
          if (hole < 0) return;
          // Replacing the hole card and the undealt shoe must not alter the broadcast at all.
          const swapped = { ...state, deck: state.deck.map(() => c('9')),
            dealer: { ...state.dealer, cards: state.dealer.cards.map((card, i) => (i === hole ? { ...c('9', 'hearts', false), n: card.n } : card)) } };
          assert.deepEqual(sanitizeStateForBroadcast(swapped), peer);
        };
        const join = () => {
          if (Object.keys(state.players).length >= 5) return;
          const id = `t${table}-${nextId++}`;
          const balance = [1, 3, 20, 101, 1000, 1_000_000][int(6)];
          // Include the unsafe variant: an un-stood empty hand mid-round.
          const empty = { ...createEmptyHand(), stood: state.phase !== 'betting' && int(2) === 0 };
          state = { ...state, players: { ...state.players, [id]: { id, name: id, hands: [empty], activeHandIndex: 0, balance, ready: false } } };
          ledger.set(id, balance);
          seen.joined++;
        };
        const leave = () => {
          const ids = Object.keys(state.players);
          if (!ids.length) return;
          const id = int(2) ? activePlayerId(state) ?? ids[int(ids.length)] : ids[int(ids.length)];
          used.push(...state.players[id].hands.flatMap(h => h.cards));
          state = removeSeat(state, id);
          ledger.delete(id);
          seen.left++;
        };
        const act = (id: string) => {
          const before = state;
          const player = before.players[id];
          const h = player.hands[player.activeHandIndex];
          const [name, action, cost] = ([
            ['hit', playerHit, 0], ['stand', playerStand, 0], ['double', playerDoubleDown, h?.bet],
            ['split', playerSplit, h?.bet], ['split', playerSplit, h?.bet], ['surrender', playerSurrender, -Math.floor((h?.bet ?? 0) / 2)],
            ['insure', playerInsure, Math.floor((player.hands[0]?.bet ?? 0) / 2)], ['decline', playerDeclineInsurance, 0],
          ] as [string, typeof playerHit, number][])[int(8)];
          const allowed = name === 'insure' || name === 'decline'
            ? before.phase === 'playing' && !!before.openingPending
            : activePlayerId(before) === id;
          state = action(before, id);
          if (!allowed) assert.equal(state, before, `${name} accepted out of turn`);
          if (state === before) return;
          ledger.set(id, ledger.get(id)! - cost);
          for (const other of Object.keys(before.players)) if (other !== id) assert.equal(state.players[other], before.players[other]);
          if (name === 'double') seen.doubled++;
          if (name === 'surrender') seen.surrendered++;
          if (name === 'insure') seen.insured++;
          if (state.players[id].hands.length === 4) seen.split4++;
        };
        /** Transitions that do not belong to the current phase must be no-ops. */
        const misfire = () => {
          const before = state;
          if (before.phase !== 'betting') assert.equal(dealInitialCards(before), before);
          if (before.phase !== 'playing') {
            assert.equal(finishOpening(before), before);
            assert.equal(flipDealerHoleCard(before), before);
            assert.equal(autoStandTimedOutPlayers(before), before);
          }
          if (before.phase !== 'dealer-turn') {
            assert.equal(dealerHitOne(before), before);
            assert.equal(finalizeDealerHand(before), before);
          }
          if (before.phase !== 'results') {
            assert.equal(resolveResults(before), before);
            assert.equal(startNewRound(before), before);
          }
        };

        for (let round = 0; round < 250; round++) {
          for (let i = int(3); i > 0; i--) join();
          if (!Object.keys(state.players).length) join();
          let shoe = state.shoeNumber;
          for (const p of Object.values(state.players)) {
            if (int(8) === 0) continue;
            const bet = Math.min(p.balance, [1, 2, 3, 5, 7, 25, 101, 1000, p.balance][int(9)]);
            state = { ...state, players: { ...state.players, [p.id]: { ...p, balance: p.balance - bet, ready: true, hands: [{ ...p.hands[0], bet }] } } };
            ledger.set(p.id, ledger.get(p.id)! - bet);
          }
          misfire();
          if (int(10) === 0) leave();
          const dealt = dealInitialCards(state);
          if (dealt === state) continue; // Nobody has a bet.
          state = dealt;
          if (state.shoeNumber !== shoe) { used = []; seen.shoes++; }
          shoe = state.shoeNumber;

          let steps = 0;
          while (state.phase !== 'results') {
            assert.ok(++steps < 2000, 'round did not terminate');
            misfire();
            checkLeaks();
            const ids = Object.keys(state.players);
            const roll = int(40);
            if (roll === 0) leave();
            else if (roll === 1) join();
            else if (roll < 5 && ids.length) act(ids[int(ids.length)]);
            else if (state.phase === 'dealer-turn') {
              if (shouldDealerHit(state)) state = dealerHitOne(state);
              else state = finalizeDealerHand(state);
            } else if (state.openingPending) {
              if (int(3) && ids.length) act(ids[int(ids.length)]);
              else state = finishOpening(state);
            } else if (activePlayerId(state)) {
              if (int(12) === 0) state = autoStandTimedOutPlayers(state);
              else act(activePlayerId(state)!);
            } else {
              const flipped = flipDealerHoleCard(state);
              assert.notEqual(flipped, state, 'no active player and no dealer turn');
              state = flipped;
            }
            assert.equal(state.shoeNumber, shoe);
            checkMoney();
            if (steps % 5 === 0) checkCards();
          }
          if (!Object.keys(state.players).length) seen.emptied++;

          if (int(4) === 0) join();
          state = resolveResults(state);
          const dealerScore = score(state.dealer.cards);
          const dealerBJ = state.dealer.cards.length === 2 && dealerScore === 21;
          if (dealerBJ) seen.dealerBJ++;
          for (const p of Object.values(state.players)) {
            const payouts = p.hands.map(h => {
              const value = score(h.cards);
              const natural = p.hands.length === 1 && h.cards.length === 2 && value === 21;
              if (!h.cards.length || h.surrendered || value > 21) return 0;
              if (natural) { seen.natural++; return dealerBJ ? h.bet : h.bet + Math.floor(h.bet * 3 / 2); }
              if (dealerBJ) return 0;
              if (dealerScore > 21 || value > dealerScore) return h.bet * 2;
              return value === dealerScore ? h.bet : 0;
            });
            assert.deepEqual(p.hands.map(h => h.payout ?? 0), payouts);
            const insurance = dealerBJ ? 3 * sum(p.hands.map(h => h.insuranceBet)) : 0;
            ledger.set(p.id, ledger.get(p.id)! + sum(payouts) + insurance);
            assert.equal(p.balance, ledger.get(p.id), 'balance differs from the independent ledger');
            const live = p.hands.some(h => h.cards.length && !h.surrendered && !(score(h.cards) > 21) && !(p.hands.length === 1 && h.cards.length === 2 && score(h.cards) === 21));
            if (live) assert.ok(dealerScore >= 17, 'dealer stopped below 17 with a live hand');
          }
          if (int(6) === 0) leave();
          if (int(6) === 0) join();
          const settled = state;
          for (const p of Object.values(resolveResults(settled).players)) assert.equal(p.balance, settled.players[p.id].balance);
          misfire();
          checkCards();
          checkMoney();

          used.push(...state.dealer.cards, ...Object.values(state.players).flatMap(p => p.hands.flatMap(h => h.cards)));
          state = startNewRound(state);
          if (state.shoeNumber !== shoe) { used = []; seen.shoes++; }
          for (const p of Object.values(state.players)) {
            if (ledger.get(p.id) === 0) ledger.set(p.id, 100); // House top-up for a broke seat.
            assert.equal(p.balance, ledger.get(p.id));
          }
          checkCards();
        }
      }
    } finally {
      rng.mock.restore();
    }
    for (const [name, count] of Object.entries(seen)) assert.ok(count > 0, `never exercised: ${name}`);
  });
});
