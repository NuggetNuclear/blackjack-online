// ========================
// Blackjack Game Engine
// ========================

import { drawKey, hashText, isDrawPending, keyedRandomInt, randomHex, type RevealedShoe, type ShoeDraw } from './fairness.ts';

export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';

export interface Card {
  suit: Suit;
  rank: Rank;
  faceUp: boolean;
  /** Position in the shoe, 0 for the first card drawn. Public, so players can
   *  check that no card was skipped or swapped. */
  n?: number;
}

export interface Hand {
  cards: Card[];
  bet: number;
  stood: boolean;
  busted: boolean;
  blackjack: boolean;
  doubled: boolean;
  surrendered: boolean;
  insuranceBet: number;
  insuranceDecided?: boolean;
  result?: 'win' | 'lose' | 'push' | 'blackjack';
  payout?: number;
}

export type GamePhase = 'betting' | 'playing' | 'dealer-turn' | 'results';

export interface RoomSettings {
  insuranceEnabled: boolean;
  surrenderEnabled: boolean;
  splitEnabled: boolean;
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  insuranceEnabled: false,
  surrenderEnabled: false,
  splitEnabled: true,
};

export const BETTING_TIMEOUT_MS = 20_000;
export const NEXT_ROUND_TIMEOUT_MS = 5_000;
export const PLAYER_ACTION_TIMEOUT_MS = 10_000;

export interface PlayerState {
  id: string;
  name: string;
  hands: Hand[];
  activeHandIndex: number;
  balance: number;
  ready: boolean; // true when bet is placed
  insurancePayout?: number;
}

export interface GameState {
  phase: GamePhase;
  phaseStartedAt: number;
  /** Timestamp when the current active player's turn started.
   *  Reset whenever a player acts or turn advances. Used for the
   *  10-second action timer. */
  turnStartedAt: number;
  deck: Card[];
  shoeNumber?: number;
  approximateDecks?: number;
  openingPending?: boolean;
  /** Joint draw behind the current shoe; absent when no guest took part. */
  draw?: ShoeDraw;
  /** Host only: preimage of draw.commit. Never broadcast before the shoe ends. */
  shoeSecret?: string;
  /** Proof for the previous shoe. */
  revealedShoe?: RevealedShoe;
  /** Seat id -> hash of the seed that player will add to the next draw. */
  seedCommits?: Record<string, string>;
  /** A player asked to end the shoe so it can be verified. */
  cutRequested?: boolean;
  /** Cards of seats that left during this round. */
  discards?: Card[];
  dealer: Hand;
  players: Record<string, PlayerState>;
  roundNumber: number;
  settings: RoomSettings;
  tableOpen: boolean;
  hostId: string;
  hostName: string;
  tableMessage?: { text: string; id: number };
}

const SUITS: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];
const RANKS: Rank[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

export const SHOE_SIZE = 312;

function orderedDeck(numDecks: number): Card[] {
  const deck: Card[] = [];
  for (let d = 0; d < numDecks; d++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        deck.push({ suit, rank, faceUp: true });
      }
    }
  }
  return deck;
}

export function createDeck(numDecks: number = 6): Card[] {
  return shuffleDeck(orderedDeck(numDecks));
}

/** The only shoe that a finished draw and its host secret can produce. */
export function deriveShoe(draw: ShoeDraw, secret: string): Card[] {
  return shuffleDeck(orderedDeck(6), keyedRandomInt(drawKey(draw, secret)));
}

/** Uniform random integer in [0, maxExclusive) from the platform CSPRNG,
 *  using rejection sampling to avoid modulo bias. */
function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % maxExclusive;
}

export function shuffleDeck(deck: Card[], random = randomInt): Card[] {
  const shuffled = [...deck];
  // Fisher-Yates shuffle
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled;
}


export function handValue(cards: Card[]): number {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    if (card.rank === 'A') {
      aces++;
      total += 11;
    } else if (['J', 'Q', 'K'].includes(card.rank)) {
      total += 10;
    } else {
      total += parseInt(card.rank);
    }
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }

  return total;
}

export function isSoft17(cards: Card[]): boolean {
  const total = handValue(cards);
  if (total !== 17) return false;
  // Check if there's an ace counted as 11
  let sum = 0;
  let aces = 0;
  for (const card of cards) {
    if (card.rank === 'A') {
      aces++;
      sum += 11;
    } else if (['J', 'Q', 'K'].includes(card.rank)) {
      sum += 10;
    } else {
      sum += parseInt(card.rank);
    }
  }
  // Count how many aces we had to reduce
  let reduced = 0;
  while (sum > 21 && reduced < aces) {
    sum -= 10;
    reduced++;
  }
  // Soft 17 means at least one ace is still counted as 11
  return reduced < aces;
}

export function isBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handValue(cards) === 21;
}

export function isBusted(cards: Card[]): boolean {
  return handValue(cards) > 21;
}

export function canDoubleDown(hand: Hand): boolean {
  return hand.cards.length === 2 && !hand.doubled && !hand.stood && !hand.busted;
}

export function createEmptyHand(): Hand {
  return {
    cards: [],
    bet: 0,
    stood: false,
    busted: false,
    blackjack: false,
    doubled: false,
    surrendered: false,
    insuranceBet: 0,
  };
}

export const RESHUFFLE_THRESHOLD = 80;

// Before each hand's final draw its hard total is at most 20 (dealer 16).
// Bound the number of such cards using the cheapest ranks in six decks.
// This reserve depends only on seat count and rules, never on unseen ranks.
export function cutDepth(seats: number, splitEnabled: boolean): number {
  const hands = seats * (splitEnabled ? 4 : 1);
  let budget = hands * 20 + 16;
  let reserve = hands + 1;
  for (let value = 1; value <= 10 && budget >= value; value++) {
    const count = Math.min(24, Math.floor(budget / value));
    reserve += count;
    budget -= count * value;
  }
  return Math.max(RESHUFFLE_THRESHOLD, reserve);
}

function prepareShoe(state: GameState, seats: number): Partial<GameState> {
  const shoeNumber = state.shoeNumber ?? 1;
  const requested = state.cutRequested && state.deck.length < SHOE_SIZE;
  if (!requested && state.deck.length >= cutDepth(seats, state.settings.splitEnabled)) {
    return { shoeNumber, cutRequested: undefined };
  }
  return {
    deck: createDeck(),
    shoeNumber: shoeNumber + 1,
    draw: undefined,
    shoeSecret: undefined,
    cutRequested: undefined,
    // The old shoe is dead, so its secret can be published.
    revealedShoe: state.draw && state.shoeSecret ? { drawId: state.draw.id, secret: state.shoeSecret } : undefined,
  };
}

// ===== Joint shoe draw =====
// 1. Players register sha256(seed) while seated.
// 2. When an untouched shoe is about to be dealt, the host publishes
//    sha256(secret) and freezes the list of registered hashes.
// 3. Players reveal their seeds, and the shoe is derived from all of them.
// The host cannot steer the result: it is committed before seeing any seed.

/** Start a draw with every seated player that registered a seed. Without any,
 *  there is nobody to prove anything to and the local shuffle stays. */
function beginDraw(state: GameState): GameState {
  const contributors = Object.fromEntries(
    Object.entries(state.seedCommits ?? {}).filter(([id]) => state.players[id])
  );
  if (!Object.keys(contributors).length) return { ...state, draw: undefined, shoeSecret: undefined };
  const secret = randomHex(32);
  return {
    ...state,
    draw: { id: randomHex(8), commit: hashText(secret), contributors, seeds: {} },
    shoeSecret: secret,
    seedCommits: {},
  };
}

/** Repeat a draw without the players that never revealed. Seeds already
 *  revealed are never reused, because the host has seen them. */
export function restartDraw(state: GameState): GameState {
  return isDrawPending(state.draw) ? beginDraw(state) : state;
}

export function registerSeed(state: GameState, playerId: string, commit: string): GameState {
  if (!state.players[playerId] || state.seedCommits?.[playerId] === commit) return state;
  // Whoever still owes a seed cannot enter the next draw, or it could stall every deal.
  const { draw } = state;
  if (draw?.contributors[playerId] && !draw.seeds[playerId]) return state;
  return { ...state, seedCommits: { ...state.seedCommits, [playerId]: commit } };
}

export function revealSeed(state: GameState, playerId: string, drawId: string, seed: string): GameState {
  const { draw, shoeSecret } = state;
  if (!draw || !isDrawPending(draw) || !shoeSecret || draw.id !== drawId || draw.seeds[playerId]
    || draw.contributors[playerId] !== hashText(seed)) return state;
  const next = { ...draw, seeds: { ...draw.seeds, [playerId]: seed } };
  return isDrawPending(next)
    ? { ...state, draw: next }
    : { ...state, draw: next, deck: deriveShoe(next, shoeSecret) };
}

export function requestCut(state: GameState): GameState {
  return state.cutRequested || state.deck.length >= SHOE_SIZE ? state : { ...state, cutRequested: true };
}

export function approximateDecks(state: GameState): number {
  return state.approximateDecks ?? Math.round(state.deck.length / 26) / 2;
}

export function dealCard(deck: Card[], faceUp = true): { card: Card; deck: Card[] } {
  const top = deck.at(-1);
  if (!top) throw new RangeError('Empty shoe');
  return { card: { ...top, faceUp, n: SHOE_SIZE - deck.length }, deck: deck.slice(0, -1) };
}

/** Placeholder substituted for any face-down card when replicating state to
 *  peers. The real rank/suit stays host-only until the card is flipped.
 *  Rank '2' is chosen so peers can never inadvertently evaluate a 21/blackjack
 *  if they compute handValue without filtering for faceUp. */
const HIDDEN_CARD: Card = { suit: 'spades', rank: '2', faceUp: false };

function maskFaceDownCards(hand: Hand): Hand {
  if (!hand.cards.some((c) => !c.faceUp)) return hand;
  return { ...hand, cards: hand.cards.map((c) => (c.faceUp ? c : { ...HIDDEN_CARD, n: c.n })) };
}

/** State that is safe to replicate to non-host clients: the deck is stripped
 *  and every face-down card (the dealer hole card) is masked, so peers can
 *  never read hidden card values out of the synced payload. */
export function sanitizeStateForBroadcast(state: GameState): GameState {
  let players = state.players;
  for (const [id, player] of Object.entries(state.players)) {
    const maskedHands = player.hands.map(maskFaceDownCards);
    if (maskedHands.some((hand, i) => hand !== player.hands[i])) {
      if (players === state.players) players = { ...players };
      players[id] = { ...player, hands: maskedHands };
    }
  }
  return { ...state, approximateDecks: approximateDecks(state), deck: [], shoeSecret: undefined, dealer: maskFaceDownCards(state.dealer), players };
}

/** True while the dealer holds an unrevealed natural blackjack: the hole card
 *  is still face down but the two dealer cards already total 21. Host-only
 *  knowledge — the sanitized broadcast masks the hole card, so peers cannot
 *  compute this themselves. */
export function isDealerBlackjackPending(state: GameState): boolean {
  return state.dealer.cards.some((c) => !c.faceUp) && isBlackjack(state.dealer.cards);
}

export function createInitialGameState(settings: RoomSettings = DEFAULT_ROOM_SETTINGS): GameState {
  return {
    phase: 'betting',
    phaseStartedAt: Date.now(),
    turnStartedAt: Date.now(),
    deck: createDeck(),
    shoeNumber: 1,
    dealer: createEmptyHand(),
    players: {},
    roundNumber: 0,
    settings,
    tableOpen: false,
    hostId: '',
    hostName: '',
  };
}

/** First hand index at or after `fromIndex` that can still be played, skipping
 *  hands that are already resolved (e.g. split hands that auto-stood on 21).
 *  Returns hands.length when no playable hand remains. */
export function nextPlayableHandIndex(hands: Hand[], fromIndex: number): number {
  let index = Math.max(0, fromIndex);
  while (index < hands.length) {
    const hand = hands[index];
    if (!hand.stood && !hand.busted && !hand.blackjack && !hand.surrendered) break;
    index++;
  }
  return index;
}

export function dealInitialCards(state: GameState): GameState {
  if (state.phase !== 'betting' || isDrawPending(state.draw)) return state;
  const newPlayers = { ...state.players };
  const activePlayerIds = Object.keys(state.players).filter((id) => {
    const player = state.players[id];
    const hand = player?.hands[0];
    return !!player && player.ready && !!hand && hand.bet > 0;
  });

  if (!activePlayerIds.length) return state;
  const ready = { ...state, ...prepareShoe(state, activePlayerIds.length) };
  // Dealing resumes from this same function once every seed is in.
  if (ready.deck.length === SHOE_SIZE && !ready.draw) {
    const drawing = beginDraw(ready);
    if (drawing.draw) return drawing;
  }
  let deck = ready.deck;
  const draw = (faceUp = true) => {
    const next = dealCard(deck, faceUp);
    deck = next.deck;
    return next.card;
  };
  const dealerCards: Card[] = [];
  const seats = activePlayerIds.map(() => [] as Card[]);
  for (let pass = 0; pass < 2; pass++) {
    for (const cards of seats) cards.push(draw());
    dealerCards.push(draw(pass === 0));
  }
  for (const [index, id] of activePlayerIds.entries()) {
    const cards = seats[index];
    const hand = newPlayers[id].hands[0]; // players always start round with 1 hand
    newPlayers[id] = {
      ...newPlayers[id],
      hands: [{
        ...hand,
        cards,
        blackjack: isBlackjack(cards),
        stood: isBlackjack(cards),
      }],
      activeHandIndex: 0,
    };
  }

  for (const [id, player] of Object.entries(newPlayers)) {
    if (activePlayerIds.includes(id)) continue;
    newPlayers[id] = {
      ...player,
      hands: [{ ...createEmptyHand(), stood: true }],
      activeHandIndex: 0,
    };
  }

  return {
    ...ready,
    openingPending: true,
    discards: undefined,
    tableMessage: undefined,
    deck,
    phase: 'playing',
    phaseStartedAt: Date.now(),
    turnStartedAt: Date.now(),
    dealer: {
      ...state.dealer,
      cards: dealerCards,
      // NOTE: Do NOT set blackjack here — the hole card is face-down, so
      // setting the flag would leak its value to all clients via state sync.
      // BJ detection happens in flipDealerHoleCard / finalizeDealerHand.
    },
    players: newPlayers,
    roundNumber: state.roundNumber + 1,
  };
}

export function activePlayerId(state: GameState): string | undefined {
  if (state.phase !== 'playing' || state.openingPending) return;
  return Object.values(state.players).find((player) => {
    const hand = player.hands[player.activeHandIndex];
    return hand && hand.cards.length >= 2 && nextPlayableHandIndex(player.hands, player.activeHandIndex) === player.activeHandIndex;
  })?.id;
}

/** Identifies the exact decision a player is looking at. Peers send it with each
 *  action so a late or repeated message cannot act on the next hand or card. */
export function turnKey(state: GameState, playerId: string): string | undefined {
  const player = state.players[playerId];
  if (!player) return;
  const cards = player.hands[player.activeHandIndex]?.cards.length ?? 0;
  return [state.roundNumber, player.hands.length, player.activeHandIndex, cards].join(':');
}

export function removeSeat(state: GameState, playerId: string): GameState {
  if (!state.players[playerId]) return state;
  const players = { ...state.players };
  const cards = players[playerId].hands.flatMap((hand) => hand.cards);
  delete players[playerId];
  const seedCommits = { ...state.seedCommits };
  delete seedCommits[playerId];
  const turnStartedAt = activePlayerId(state) === playerId ? Date.now() : state.turnStartedAt;
  const next = {
    ...state, players, turnStartedAt, seedCommits,
    discards: cards.length ? [...(state.discards ?? []), ...cards] : state.discards,
  };
  const { draw } = state;
  return draw && isDrawPending(draw) && draw.contributors[playerId] && !draw.seeds[playerId] ? restartDraw(next) : next;
}

// Only deal the next split hand when the preceding one has finished.
function advanceHand(state: GameState, player: PlayerState, deck: Card[]): GameState {
  const hands = [...player.hands];
  let index = nextPlayableHandIndex(hands, player.activeHandIndex);
  while (index < hands.length && hands[index].cards.length === 1) {
    const hand = hands[index];
    const draw = dealCard(deck);
    deck = draw.deck;
    const cards = [...hand.cards, draw.card];
    const stood = cards[0].rank === 'A' || handValue(cards) === 21;
    hands[index] = { ...hand, cards, stood };
    if (!stood) break;
    index = nextPlayableHandIndex(hands, index + 1);
  }
  return {
    ...state, deck, turnStartedAt: Date.now(),
    players: { ...state.players, [player.id]: { ...player, hands, activeHandIndex: index } },
  };
}

export function playerHit(state: GameState, playerId: string): GameState {
  if (activePlayerId(state) !== playerId) return state;
  const player = state.players[playerId];
  if (!player) return state;
  if (player.activeHandIndex >= player.hands.length) return state;
  const hand = player.hands[player.activeHandIndex];
  if (!hand || hand.cards.length < 2 || hand.stood || hand.busted) return state;

  const { card, deck } = dealCard(state.deck);
  const newCards = [...hand.cards, card];
  const busted = isBusted(newCards);
  const stood = busted || handValue(newCards) === 21;

  const newHands = [...player.hands];
  newHands[player.activeHandIndex] = { ...hand, cards: newCards, busted, stood };

  return advanceHand(state, { ...player, hands: newHands }, deck);
}

export function playerStand(state: GameState, playerId: string): GameState {
  if (activePlayerId(state) !== playerId) return state;
  const player = state.players[playerId];
  if (!player) return state;
  if (player.activeHandIndex >= player.hands.length) return state;
  const hand = player.hands[player.activeHandIndex];
  if (!hand || hand.cards.length < 2 || hand.stood || hand.busted) return state;

  const newHands = [...player.hands];
  newHands[player.activeHandIndex] = { ...hand, stood: true };

  return advanceHand(state, { ...player, hands: newHands }, state.deck);
}

export function playerDoubleDown(state: GameState, playerId: string): GameState {
  if (activePlayerId(state) !== playerId) return state;
  const player = state.players[playerId];
  if (!player) return state;
  const hand = player.hands[player.activeHandIndex];
  if (!hand || !canDoubleDown(hand)) return state;
  if (player.balance < hand.bet) return state;

  const { card, deck } = dealCard(state.deck);
  const newCards = [...hand.cards, card];
  const busted = isBusted(newCards);

  const newHands = [...player.hands];
  newHands[player.activeHandIndex] = {
    ...hand,
    cards: newCards,
    bet: hand.bet * 2,
    doubled: true,
    stood: true,
    busted,
  };

  return advanceHand(state, { ...player, hands: newHands, balance: player.balance - hand.bet }, deck);
}

// ===== Splitting =====

export function canSplit(hand: Hand, balance: number, settings: RoomSettings, handsCount: number): boolean {
  if (!settings.splitEnabled || handsCount >= 4) return false;
  if (hand.cards.length !== 2 || hand.stood || hand.busted || hand.doubled || hand.surrendered) return false;
  if (balance < hand.bet) return false;
  
  const c1 = hand.cards[0];
  const c2 = hand.cards[1];
  
  // Can split if ranks match OR if both are 10-value cards (10, J, Q, K are interchangeable)
  const v1 = ['J', 'Q', 'K'].includes(c1.rank) ? '10' : c1.rank;
  const v2 = ['J', 'Q', 'K'].includes(c2.rank) ? '10' : c2.rank;
  
  return v1 === v2;
}

export function playerSplit(state: GameState, playerId: string): GameState {
  if (activePlayerId(state) !== playerId) return state;
  const player = state.players[playerId];
  if (!player) return state;
  const handIndex = player.activeHandIndex;
  const hand = player.hands[handIndex];
  
  if (!hand || !canSplit(hand, player.balance, state.settings, player.hands.length)) return state;

  const newHands = [...player.hands];
  const [first, second] = hand.cards;
  newHands.splice(handIndex, 1,
    { ...hand, cards: [first], blackjack: false },
    { ...hand, cards: [second], blackjack: false, insuranceBet: 0 },
  );
  return advanceHand(state, { ...player, hands: newHands, balance: player.balance - hand.bet }, state.deck);
}

export function allPlayersFinished(state: GameState): boolean {
  // A seat that was dealt nothing never gets a turn, so it cannot hold up the round.
  return Object.values(state.players).every(
    (p) => p.hands.every((h) => !h.cards.length || h.stood || h.busted || h.blackjack || h.surrendered)
  );
}

// ===== Surrender =====

export function canSurrender(hand: Hand, surrenderEnabled: boolean, handsCount: number = 1): boolean {
  return (
    surrenderEnabled &&
    handsCount === 1 &&
    hand.cards.length === 2 &&
    !hand.stood &&
    !hand.busted &&
    !hand.doubled &&
    !hand.surrendered &&
    !hand.blackjack
  );
}

export function playerSurrender(state: GameState, playerId: string): GameState {
  if (activePlayerId(state) !== playerId) return state;
  const player = state.players[playerId];
  if (!player) return state;
  const hand = player.hands[player.activeHandIndex];
  if (!hand || !canSurrender(hand, state.settings.surrenderEnabled, player.hands.length)) return state;

  const halfBet = Math.floor(hand.bet / 2);
  const newHands = [...player.hands];
  newHands[player.activeHandIndex] = {
    ...hand,
    surrendered: true,
    stood: true,
  };

  return {
    ...state,
    turnStartedAt: Date.now(),
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        balance: player.balance + halfBet,
        hands: newHands,
        activeHandIndex: nextPlayableHandIndex(newHands, player.activeHandIndex + 1),
      },
    },
  };
}

// ===== Insurance =====

export function dealerShowsAce(state: GameState): boolean {
  if (state.dealer.cards.length < 1) return false;
  const upCard = state.dealer.cards.find((c) => c.faceUp);
  return upCard?.rank === 'A';
}

export function playerInsure(state: GameState, playerId: string): GameState {
  if (state.phase !== 'playing') return state;
  if (!state.openingPending || !state.settings.insuranceEnabled) return state;
  if (!dealerShowsAce(state)) return state;

  const player = state.players[playerId];
  if (!player) return state;
  // Standard rule: insurance is only offered on the un-acted initial hand —
  // exactly 2 cards, no split yet, no prior insurance.
  if (player.hands.length !== 1) return state;
  const hand = player.hands[0];
  if (!hand || hand.bet <= 0 || hand.cards.length !== 2) return state;
  if ((hand.stood && !hand.blackjack) || hand.busted || hand.surrendered) return state;
  if (hand.insuranceBet > 0 || hand.insuranceDecided) return state;
  const insuranceCost = Math.floor(hand.bet / 2);
  if (insuranceCost <= 0) return state;
  if (insuranceCost > player.balance) return state;

  const newHands = [...player.hands];
  newHands[0] = { ...hand, insuranceBet: insuranceCost, insuranceDecided: true };

  return {
    ...state,
    turnStartedAt: Date.now(),
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        balance: player.balance - insuranceCost,
        hands: newHands,
      },
    },
  };
}

export function playerDeclineInsurance(state: GameState, playerId?: string): GameState {
  if (!playerId) return state;
  if (state.phase !== 'playing') return state;
  if (!state.openingPending || !state.settings.insuranceEnabled || !dealerShowsAce(state)) return state;
  const player = state.players[playerId];
  if (!player || player.hands.length !== 1) return state;
  const hand = player.hands[0];
  if (!hand || hand.bet <= 0 || hand.cards.length !== 2) return state;
  if (hand.insuranceBet > 0 || hand.insuranceDecided) return state;

  const newHands = [...player.hands];
  newHands[0] = { ...hand, insuranceDecided: true };

  return {
    ...state,
    players: {
      ...state.players,
      [playerId]: {
        ...player,
        hands: newHands,
      },
    },
  };
}

/** True when any player is still eligible to make an insurance decision. */
export function hasPendingInsuranceDecision(state: GameState): boolean {
  if (state.phase !== 'playing' || !state.openingPending || !state.settings.insuranceEnabled || !dealerShowsAce(state)) {
    return false;
  }
  return Object.values(state.players).some((player) => {
    if (player.hands.length !== 1) return false;
    const hand = player.hands[0];
    if (!hand || hand.bet <= 0 || hand.cards.length !== 2) return false;
    if ((hand.stood && !hand.blackjack) || hand.busted || hand.surrendered) return false;
    if (hand.insuranceBet > 0 || hand.insuranceDecided) return false;
    const cost = Math.floor(hand.bet / 2);
    return cost > 0 && player.balance >= cost;
  });
}

export function finishOpening(state: GameState): GameState {
  if (!state.openingPending || state.phase !== 'playing') return state;
  const next = { ...state, openingPending: false, turnStartedAt: Date.now() };
  return isDealerBlackjackPending(next) ? flipDealerHoleCard(next) : next;
}

export function autoStandTimedOutPlayers(state: GameState): GameState {
  const id = activePlayerId(state);
  return id ? playerStand(state, id) : state;
}

/** @deprecated Use the step-by-step animated path (flipDealerHoleCard → dealerHitOne → finalizeDealerHand) instead. */
export function playDealerHand(state: GameState): GameState {
  let next = flipDealerHoleCard(state);
  if (next.phase !== 'dealer-turn') return state;
  while (shouldDealerHit(next)) next = dealerHitOne(next);
  return finalizeDealerHand(next);
}

// ===== Step-by-step dealer functions for animated play =====

/** Flip the dealer's hole card face-up and transition to dealer-turn phase.
 *  Only once every hand is finished, or early when the peek finds blackjack. */
export function flipDealerHoleCard(state: GameState): GameState {
  if (state.phase !== 'playing' || state.openingPending) return state;
  if (!allPlayersFinished(state) && !isDealerBlackjackPending(state)) return state;
  const dealerCards = state.dealer.cards.map((c) => ({ ...c, faceUp: true }));
  return {
    ...state,
    phase: 'dealer-turn',
    phaseStartedAt: Date.now(),
    dealer: {
      ...state.dealer,
      cards: dealerCards,
    },
  };
}

/** Check if the dealer should draw another card (hits on <17) */
export function shouldDealerHit(state: GameState): boolean {
  const activeHands = Object.values(state.players).flatMap((p) =>
    p.hands.filter((h) => h.bet > 0 && h.cards.length > 0)
  );
  if (activeHands.every((h) => h.busted || h.surrendered || h.blackjack)) {
    return false;
  }
  return handValue(state.dealer.cards) < 17;
}

/** Draw exactly one card for the dealer. Returns updated state. */
export function dealerHitOne(state: GameState): GameState {
  if (state.phase !== 'dealer-turn' || !shouldDealerHit(state)) return state;
  const { card, deck } = dealCard(state.deck);
  const newCards = [...state.dealer.cards, card];
  const busted = isBusted(newCards);

  return {
    ...state,
    deck,
    dealer: {
      ...state.dealer,
      cards: newCards,
      busted,
      stood: busted || handValue(newCards) >= 17,
    },
  };
}

/** Finalize the dealer's hand and move to results phase */
export function finalizeDealerHand(state: GameState): GameState {
  if (state.phase !== 'dealer-turn' || shouldDealerHit(state)) return state;
  return {
    ...state,
    phase: 'results',
    phaseStartedAt: Date.now(),
    dealer: {
      ...state.dealer,
      stood: true,
      blackjack: isBlackjack(state.dealer.cards),
      busted: isBusted(state.dealer.cards),
    },
  };
}

export function resolveResults(state: GameState): GameState {
  if (state.phase !== 'results') return state;
  // Settlement is atomic across all seats. Replaying a completed round is a no-op.
  if (Object.values(state.players).some(p => p.hands.some(h => h.result !== undefined))) return state;
  const dealerValue = handValue(state.dealer.cards);
  const dealerBJ = state.dealer.blackjack;
  const newPlayers = { ...state.players };

  for (const [id, player] of Object.entries(newPlayers)) {
    let totalPayout = 0;
    
    // Evaluate each hand independently
    const resolvedHands = player.hands.map((hand) => {
      if (hand.bet <= 0 || hand.cards.length === 0) {
        return { ...hand, result: undefined, payout: undefined };
      }

      const playerValue = handValue(hand.cards);
      const playerBJ = hand.blackjack;
      let result: Hand['result'];
      let payout = 0;

      // Handle surrender — player already got half back in playerSurrender
      if (hand.surrendered) {
        result = 'lose';
        payout = 0;
      } else if (hand.busted) {
        result = 'lose';
        payout = 0;
      } else if (playerBJ && dealerBJ) {
        result = 'push';
        payout = hand.bet;
      } else if (playerBJ) {
        result = 'blackjack';
        payout = hand.bet + Math.floor(hand.bet * 1.5);
      } else if (dealerBJ) {
        result = 'lose';
        payout = 0;
      } else if (state.dealer.busted) {
        result = 'win';
        payout = hand.bet * 2;
      } else if (playerValue > dealerValue) {
        result = 'win';
        payout = hand.bet * 2;
      } else if (playerValue === dealerValue) {
        result = 'push';
        payout = hand.bet;
      } else {
        result = 'lose';
        payout = 0;
      }

      totalPayout += payout;
      return { ...hand, result, payout };
    });

    // Insurance payout is only on the first hand
    let insurancePayout = 0;
    const firstHand = resolvedHands[0];
    if (firstHand && firstHand.insuranceBet > 0) {
      if (dealerBJ) {
        insurancePayout = firstHand.insuranceBet * 3; // original bet back + 2:1 winnings
      }
      // If dealer doesn't have BJ, insurance is lost (already deducted)
    }

    newPlayers[id] = {
      ...player,
      hands: resolvedHands,
      insurancePayout: insurancePayout > 0 ? insurancePayout : undefined,
      balance: player.balance + totalPayout + insurancePayout,
    };
  }

  return {
    ...state,
    players: newPlayers,
  };
}

export function startNewRound(state: GameState): GameState {
  if (state.phase !== 'results') return state;
  const newPlayers: Record<string, PlayerState> = {};

  for (const [id, player] of Object.entries(state.players)) {
    let balance = player.balance;
    // If player is broke, give them $100
    if (balance <= 0) {
      balance = 100;
    }
    newPlayers[id] = {
      ...player,
      balance,
      hands: [{ cards: [], bet: 0, stood: false, busted: false, blackjack: false, doubled: false, surrendered: false, insuranceBet: 0 }],
      activeHandIndex: 0,
      ready: false,
      insurancePayout: undefined,
    };
  }

  // Peers hold a sanitized copy without a deck. Only the host may change shoes.
  const isReplica = state.deck.length === 0 && state.approximateDecks !== undefined;

  return {
    ...state,
    tableMessage: undefined,
    ...(isReplica ? {} : prepareShoe(state, Object.keys(newPlayers).length)),
    openingPending: false,
    discards: undefined,
    phase: 'betting',
    phaseStartedAt: Date.now(),
    turnStartedAt: Date.now(),
    dealer: createEmptyHand(),
    players: newPlayers,
  };
}

export function hasActiveBets(state: GameState): boolean {
  return Object.values(state.players).some((player) => player.hands.some((hand) => hand.bet > 0));
}

export function restartPhaseTimer(state: GameState): GameState {
  return {
    ...state,
    phaseStartedAt: Date.now(),
  };
}

export function addTableMessage(state: GameState, text: string): GameState {
  return {
    ...state,
    tableMessage: { text, id: Date.now() },
  };
}

const SUIT_SYMBOLS: Record<Suit, string> = { hearts: '♥', diamonds: '♦', clubs: '♣', spades: '♠' };

export function suitSymbol(suit: Suit): string {
  return SUIT_SYMBOLS[suit];
}

export function suitColor(suit: Suit): string {
  return suit === 'hearts' || suit === 'diamonds' ? '#ef4444' : '#1e293b';
}
