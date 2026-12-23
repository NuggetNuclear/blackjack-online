// ========================
// Host-side validation for untrusted peer message payloads
// ========================
// Every peer→host message payload is attacker-controlled. These helpers are
// pure so they can be unit-tested without React.

import { INITIAL_BALANCE } from './wallet.ts';
import type { GameState, RoomSettings } from './blackjack.ts';
import { isRecord } from '../../../shared/lib/guards.ts';

export { isRecord };

export const MAX_PLAYER_NAME_LENGTH = 20;
/** The host's value is saved back to the guest's wallet, so a low cap would
 *  destroy chips. This only keeps payouts well inside safe integers. */
export const MAX_JOIN_BALANCE = 1_000_000_000_000;
export const MAX_TABLE_SEATS = 5;
export const MAX_ROOM_CONNECTIONS = 16;
export const ROOM_CODE_PATTERN = /^[A-Z0-9]{6}$/;
export const CLIENT_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;

export const VALID_PLAYER_ACTIONS = [
  'hit',
  'stand',
  'double',
  'split',
  'surrender',
  'insure',
  'decline-insurance',
] as const;
export type ValidPlayerAction = (typeof VALID_PLAYER_ACTIONS)[number];

const VALID_PHASES = ['betting', 'playing', 'dealer-turn', 'results'] as const;

export function isValidPlayerAction(action: unknown): action is ValidPlayerAction {
  return typeof action === 'string' && (VALID_PLAYER_ACTIONS as readonly string[]).includes(action);
}

/** A bet must be a positive safe integer within the player's balance.
 *  Plain comparisons are not enough: NaN passes both `bet <= 0` and
 *  `bet > balance` checks and would poison every downstream balance. */
export function isValidBet(bet: unknown, balance: number): bet is number {
  return typeof bet === 'number' && Number.isSafeInteger(bet) && bet > 0 && bet <= balance;
}

/** Trimmed, length-capped display name without control or invisible characters,
 *  or null when unusable. */
export function sanitizePlayerName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  // Strip control characters, zero-width spaces, and BiDi override characters
  const clean = name.replace(/[\p{Cc}\u200B-\u200D\u202A-\u202E\u2066-\u2069\uFEFF]/gu, '');
  const trimmed = clean.trim().slice(0, MAX_PLAYER_NAME_LENGTH).trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Peer IDs come from the remote client and become keys of GameState.players,
 *  so names inherited from Object.prototype would resolve to a bogus seat. */
export function isValidPeerId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9 _-]{0,63}$/.test(id) && !(id in Object.prototype);
}

/** Sanitize optional persistent client session identifier used to prevent
 *  balance-reset exploits across WebRTC reconnects. */
export function sanitizeClientId(clientId: unknown): string | null {
  if (typeof clientId !== 'string') return null;
  const trimmed = clientId.trim();
  return CLIENT_ID_PATTERN.test(trimmed) ? trimmed : null;
}

/** Joining balance is client-declared by design (local wallet model), but it
 *  must at least be a finite non-negative integer within a sane cap. */
export function sanitizeJoinBalance(balance: unknown): number {
  if (typeof balance !== 'number' || !Number.isFinite(balance) || balance < 0) {
    return INITIAL_BALANCE;
  }
  return Math.min(Math.floor(balance), MAX_JOIN_BALANCE);
}

/** Validate and normalize RoomSettings payloads sent over P2P. */
export function sanitizeRoomSettings(val: unknown): RoomSettings | null {
  if (!isRecord(val)) return null;
  if (
    typeof val.insuranceEnabled !== 'boolean' ||
    typeof val.surrenderEnabled !== 'boolean'
  ) {
    return null;
  }
  return {
    insuranceEnabled: val.insuranceEnabled,
    surrenderEnabled: val.surrenderEnabled,
    splitEnabled: typeof val.splitEnabled === 'boolean' ? val.splitEnabled : true,
  };
}

const VALID_SUITS: readonly unknown[] = ['hearts', 'diamonds', 'clubs', 'spades'];
const VALID_RANKS: readonly unknown[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const VALID_RESULTS: readonly unknown[] = ['win', 'lose', 'push', 'blackjack'];
const MAX_HANDS = 4;
const MAX_HAND_CARDS = 21;

function isChips(val: unknown): val is number {
  return typeof val === 'number' && Number.isSafeInteger(val) && val >= 0;
}

function areValidCards(val: unknown, max = MAX_HAND_CARDS): boolean {
  return Array.isArray(val) && val.length <= max && val.every((card: unknown) => isRecord(card)
    && VALID_SUITS.includes(card.suit) && VALID_RANKS.includes(card.rank) && typeof card.faceUp === 'boolean'
    && (card.n == null || isChips(card.n)));
}

/** 32 bytes as lowercase hex: every seed, secret and hash of the shoe draw. */
export function isHex32(val: unknown): val is string {
  return typeof val === 'string' && /^[0-9a-f]{64}$/.test(val);
}

function isHexRecord(val: unknown): val is Record<string, string> {
  return isRecord(val) && Object.keys(val).length <= MAX_TABLE_SEATS
    && Object.entries(val).every(([id, hex]) => isValidPeerId(id) && isHex32(hex));
}

function isValidDraw(val: unknown): boolean {
  return isRecord(val) && typeof val.id === 'string' && val.id.length <= 64 && isHex32(val.commit)
    && isHexRecord(val.contributors) && Object.keys(val.contributors).length > 0 && isHexRecord(val.seeds);
}

// Optional fields use == null: PeerJS serializes undefined as null.
function isValidHand(val: unknown): boolean {
  return isRecord(val) && areValidCards(val.cards) && isChips(val.bet) && isChips(val.insuranceBet)
    && [val.stood, val.busted, val.blackjack, val.doubled, val.surrendered].every((flag) => typeof flag === 'boolean')
    && (val.insuranceDecided == null || typeof val.insuranceDecided === 'boolean')
    && (val.result == null || VALID_RESULTS.includes(val.result))
    && (val.payout == null || isChips(val.payout));
}

function isValidPlayer(id: string, val: unknown): boolean {
  return isRecord(val) && val.id === id && typeof val.name === 'string' && isChips(val.balance)
    && typeof val.ready === 'boolean'
    && (val.insurancePayout == null || isChips(val.insurancePayout))
    && Array.isArray(val.hands) && val.hands.length >= 1 && val.hands.length <= MAX_HANDS && val.hands.every(isValidHand)
    // Equal to hands.length once every hand is finished.
    && isChips(val.activeHandIndex) && val.activeHandIndex <= val.hands.length;
}

/** Structural validation for host -> peer `game-state-sync` payloads. */
export function isValidGameStateSync(val: unknown): val is GameState {
  if (!isRecord(val)) return false;
  if (typeof val.phase !== 'string' || !(VALID_PHASES as readonly string[]).includes(val.phase)) return false;
  if (typeof val.phaseStartedAt !== 'number' || !Number.isFinite(val.phaseStartedAt)) return false;
  if (typeof val.turnStartedAt !== 'number' || !Number.isFinite(val.turnStartedAt)) return false;
  if (!isChips(val.roundNumber)) return false;
  if (typeof val.tableOpen !== 'boolean') return false;
  if (typeof val.hostId !== 'string' || typeof val.hostName !== 'string') return false;
  if (val.shoeNumber != null && !Number.isSafeInteger(val.shoeNumber)) return false;
  if (val.openingPending != null && typeof val.openingPending !== 'boolean') return false;
  if (val.approximateDecks != null && (typeof val.approximateDecks !== 'number' ||
    !Number.isFinite(val.approximateDecks) || val.approximateDecks < 0 || val.approximateDecks > 6)) return false;
  if (!Array.isArray(val.deck)) return false;
  if (!isRecord(val.dealer) || !areValidCards(val.dealer.cards)) return false;
  if (val.tableMessage != null && (!isRecord(val.tableMessage)
    || typeof val.tableMessage.text !== 'string' || typeof val.tableMessage.id !== 'number')) return false;
  if (val.draw != null && !isValidDraw(val.draw)) return false;
  if (val.seedCommits != null && !isHexRecord(val.seedCommits)) return false;
  if (val.cutRequested != null && typeof val.cutRequested !== 'boolean') return false;
  if (val.discards != null && !areValidCards(val.discards, 312)) return false;
  if (val.revealedShoe != null && (!isRecord(val.revealedShoe)
    || typeof val.revealedShoe.drawId !== 'string' || !isHex32(val.revealedShoe.secret))) return false;
  if (!isRecord(val.players)) return false;
  const players = Object.entries(val.players);
  if (players.length > MAX_TABLE_SEATS || !players.every(([id, player]) => isValidPlayer(id, player))) return false;
  return sanitizeRoomSettings(val.settings) !== null;
}
