// ========================
// Guest-side audit of the verifiable shuffle
// ========================
// Runs on every state the host sends. It contributes this player's randomness,
// records the cards it was shown and, once the shoe ends, recomputes the shoe.
// Nothing here trusts a verdict from the host.

import { cutDepth, deriveShoe, SHOE_SIZE, turnKey, type Card, type GameState } from './blackjack.ts';
import { hashText, isDrawPending, randomHex, type RevealedShoe, type ShoeDraw } from './fairness.ts';
import { checkStep, freshCards, isEmptySeat, tableCards, type OwnMove } from './replay.ts';

export type AuditFailure =
  /** A committed value changed, or a seed does not match its hash. */
  | 'commitment'
  /** This player registered a seed and the host dealt without it. */
  | 'excluded'
  /** A card, turn, payout or balance does not follow from a legal move. */
  | 'rules'
  /** The shoe ended without a valid proof. */
  | 'unrevealed'
  /** The proof is valid but produces other cards. */
  | 'mismatch';

export interface VerifiedShoe {
  shoeNumber: number;
  cards: number;
  contributed: boolean;
  redraws: number;
  /** Somebody else asked to end this shoe before its cut. */
  earlyCut: boolean;
  commit: string;
  secret: string;
}

export interface AuditReport {
  failure?: { reason: AuditFailure; shoeNumber: number };
  /** Current shoe. commit is missing when there was no joint draw. */
  shoe: { commit?: string; pending: boolean; contributed: boolean; redraws: number; cards: number };
  last?: VerifiedShoe;
  /** The host took this player's seat away, or gave it back with another balance.
   *  Opening the table in a second tab does the same, so it is only a caution. */
  seatChanged: boolean;
}

export type AuditMessage =
  | { type: 'seed-commit'; payload: { commit: string } }
  | { type: 'seed-reveal'; payload: { drawId: string; seed: string; next: string } };

interface TrackedShoe {
  number: number;
  draw?: ShoeDraw;
  complete: boolean;
  contributed: boolean;
  redraws: number;
  /** This player's seed was in a draw that the host abandoned. */
  dropped: boolean;
  /** Shoe position -> face, for every card shown. */
  cards: Map<number, string>;
  /** Next position to be dealt; undefined until known for someone who joined mid-shoe. */
  next?: number;
}

const face = (card: Card) => `${card.rank}-${card.suit}`;
const sameEntries = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => b[key] === value);

function newSeed() {
  const value = randomHex(32);
  return { value, commit: hashText(value) };
}

class AuditError extends Error {
  reason: AuditFailure;
  constructor(reason: AuditFailure) { super(reason); this.reason = reason; }
}

function ensure(condition: unknown, reason: AuditFailure): asserts condition {
  if (!condition) throw new AuditError(reason);
}

const moveKey = (kind: OwnMove, state: GameState, me: string, bet: number) => `${kind}:${turnKey(state, me)}:${kind === 'bet' ? bet : ''}`;

export class ShoeAuditor {
  #seed = newSeed();
  #sent = false;
  /** The host's previous state listed the current seed for the next draw. */
  #registered = false;
  #revealed = new Map<string, string>();
  #askedCut = false;
  /** Moves this player sent this round, each tied to the exact decision and amount. */
  #asked = new Set<string>();
  #joinBalance: number | undefined;
  /** What the seat held when this player left it: the host's own record. */
  #leftBalance: number | undefined;
  #leaving = false;
  #seatChanged = false;
  #state: GameState | undefined;
  #shoe: TrackedShoe | undefined;
  #failure: AuditReport['failure'];
  #last: VerifiedShoe | undefined;

  /** Remember that this player asked for the cut, so it is not reported as early. */
  noteCutRequest(): void { this.#askedCut = true; }

  /** Remember a move sent to the host, so that a move nobody made is detected. */
  noteMove(kind: OwnMove, me: string, bet = 0): void {
    if (this.#state) this.#asked.add(moveKey(kind, this.#state, me, bet));
  }

  /** This player asked for a seat with this balance. */
  noteJoin(balance: number): void { this.#joinBalance = balance; }

  /** This player gave up the seat. */
  noteLeave(): void { this.#leaving = true; }

  observe(state: GameState, me: string): { report: AuditReport; outbox: AuditMessage[] } {
    const outbox: AuditMessage[] = [];
    const number = state.shoeNumber ?? 1;
    const seated = !!state.players[me];
    try {
      if (this.#shoe && this.#shoe.number !== number) {
        const ended = this.#shoe;
        this.#shoe = undefined;
        ensure(number === ended.number + 1, 'commitment');
        const earlyCut = this.#checkCut(ended, state);
        this.#conclude(ended, state.revealedShoe ?? undefined, earlyCut);
        this.#askedCut = false;
        this.#shoe = { number, complete: false, contributed: false, redraws: 0, dropped: false, cards: new Map(), next: 0 };
      }
      this.#shoe ??= { number, complete: false, contributed: false, redraws: 0, dropped: false, cards: new Map() };
      this.#followDraw(this.#shoe, state, state.draw ?? undefined, me, seated, outbox);
      this.#followPlay(this.#shoe, state, me);
    } catch (error) {
      // The first failure stands for the whole session. A forged state can also
      // make the engine throw, which is just as illegal.
      this.#failure ??= { reason: error instanceof AuditError ? error.reason : 'rules', shoeNumber: number };
    }

    const wasSeated = !!this.#state?.players[me];
    if (wasSeated && !seated) {
      if (!this.#leaving) this.#seatChanged = true;
      this.#leaving = false;
      const { balance } = this.#state!.players[me];
      this.#leftBalance = balance > 0 ? balance : 100;
    } else if (!wasSeated && seated) {
      // The declared wallet can differ from the host's record when two tabs share it.
      const { balance } = state.players[me];
      const asked = this.#joinBalance !== undefined;
      if (!asked || (balance !== this.#joinBalance && balance !== this.#leftBalance)) this.#seatChanged = true;
      this.#joinBalance = undefined;
    }
    if (this.#state?.roundNumber !== state.roundNumber) this.#asked.clear();
    this.#state = state;

    const awaited = isDrawPending(state.draw) && state.draw?.contributors[me] === this.#seed.commit;
    if (!seated) this.#sent = false;
    else if (!this.#sent && !awaited && state.seedCommits?.[me] !== this.#seed.commit) {
      this.#sent = true;
      outbox.push({ type: 'seed-commit', payload: { commit: this.#seed.commit } });
    }
    this.#registered = seated && state.seedCommits?.[me] === this.#seed.commit;

    const shoe = this.#shoe;
    return {
      outbox,
      report: {
        failure: this.#failure,
        shoe: {
          commit: shoe?.draw?.commit,
          pending: !!shoe?.draw && !shoe.complete,
          contributed: !!shoe?.contributed,
          redraws: shoe?.redraws ?? 0,
          cards: shoe?.cards.size ?? 0,
        },
        last: this.#last,
        seatChanged: this.#seatChanged,
      },
    };
  }

  #followDraw(shoe: TrackedShoe, state: GameState, draw: ShoeDraw | undefined, me: string, seated: boolean, outbox: AuditMessage[]) {
    if (draw?.id !== shoe.draw?.id) {
      // Replacing a draw is only legitimate before any card leaves the shoe.
      ensure(!shoe.draw || !shoe.cards.size, 'commitment');
      ensure(!shoe.complete, 'commitment');
      // An id is good for one draw: replaying it would reuse a seed the host knows.
      ensure(!draw || !this.#revealed.has(draw.id), 'commitment');
      if (shoe.draw?.contributors[me]) shoe.dropped = true;
      const player = this.#state?.players[me];
      const waiting = this.#registered || (this.#sent && player?.ready && player.hands[0].bet > 0);
      ensure(!draw || !this.#state || !seated || !waiting || shoe.dropped || draw.contributors[me], 'excluded');
      // The host saw this seed and then discarded the draw. A guest dropping out
      // causes the same thing, so it is counted, not treated as proof of cheating.
      if (shoe.draw && this.#revealed.has(shoe.draw.id)) shoe.redraws++;
      shoe.draw = draw && { ...draw, contributors: { ...draw.contributors }, seeds: {} };
      if (isDrawPending(draw)) shoe.next = 0;
    }
    // A registered seed stays listed until a draw takes it.
    ensure(!this.#registered || !seated || state.seedCommits?.[me] === this.#seed.commit
      || draw?.contributors[me] === this.#seed.commit, 'excluded');
    if (!draw || !shoe.draw) return;
    ensure(draw.commit === shoe.draw.commit && sameEntries(draw.contributors, shoe.draw.contributors), 'commitment');

    if (draw.contributors[me] && !this.#revealed.has(draw.id)) {
      // Reveal only now: the host secret and the whole list are already fixed.
      ensure(draw.contributors[me] === this.#seed.commit && !draw.seeds[me], 'commitment');
      const { value } = this.#seed;
      this.#revealed.set(draw.id, value);
      this.#seed = newSeed();
      this.#sent = true;
      this.#registered = false;
      outbox.push({ type: 'seed-reveal', payload: { drawId: draw.id, seed: value, next: this.#seed.commit } });
    }
    if (isDrawPending(draw)) {
      ensure(!shoe.complete, 'commitment');
      return;
    }
    if (shoe.complete) {
      ensure(sameEntries(draw.seeds, shoe.draw.seeds), 'commitment');
      return;
    }
    ensure(Object.keys(draw.seeds).length === Object.keys(draw.contributors).length, 'commitment');
    for (const [id, commit] of Object.entries(draw.contributors)) ensure(hashText(draw.seeds[id]) === commit, 'commitment');
    shoe.contributed = !!draw.contributors[me];
    if (shoe.contributed) ensure(draw.seeds[me] === this.#revealed.get(draw.id), 'commitment');
    shoe.draw.seeds = { ...draw.seeds };
    shoe.complete = true;
  }

  /** Every card and every chip must follow from a legal move on the previous state. */
  #followPlay(shoe: TrackedShoe, state: GameState, me: string) {
    const prev = this.#state;
    const fresh = prev ? freshCards(prev, state) : tableCards(state).toSorted((a, b) => (a.n ?? -1) - (b.n ?? -1));
    if (prev) {
      const { legal, move } = checkStep(prev, state);
      ensure(legal, 'rules');
      if (move?.playerId === me) {
        ensure(this.#asked.has(moveKey(move.kind, prev, me, state.players[me].hands[0].bet)), 'rules');
      }
      // An honored request, or a shoe below the cut, always ends the shoe.
      if (prev.shoeNumber === state.shoeNumber && shoe.next) {
        ensure(!prev.cutRequested || state.cutRequested, 'rules');
        ensure(prev.phase !== 'results' || state.phase !== 'betting' || !this.#mustCut(shoe.next, prev, state), 'rules');
      }
      if (fresh.length) {
        const start = fresh[0].n ?? -1;
        ensure(start === (shoe.next ?? start) && fresh.every((card, i) => card.n === start + i), 'rules');
        // A shoe is always drawn jointly when this player's seed is waiting. A bet
        // travels after the seed, so an accepted bet proves that the seed arrived.
        const waiting = this.#registered || (this.#sent && prev.players[me]?.ready && prev.players[me].hands[0].bet > 0);
        ensure(shoe.draw || start !== 0 || !waiting || shoe.dropped, 'excluded');
      }
    }
    // The first state seen must not contain a bet this player never placed.
    if (!prev && state.players[me]) ensure(isEmptySeat(state, me), 'rules');
    ensure(!fresh.length || !shoe.draw || shoe.complete, 'commitment');
    if (fresh.length) shoe.next = fresh.at(-1)!.n! + 1;
    for (const card of tableCards(state)) if (card.faceUp) shoe.cards.set(card.n!, face(card));
  }

  /** Whether the engine has to change the shoe on this transition. */
  #mustCut(next: number, prev: GameState, state: GameState): boolean {
    const seats = prev.phase === 'results' ? Object.keys(state.players).length
      : Object.values(prev.players).filter((player) => player.ready && player.hands[0].bet > 0).length;
    return !!prev.cutRequested || SHOE_SIZE - next < cutDepth(seats, prev.settings.splitEnabled);
  }

  /** A shoe only ends between rounds, at the cut or on request. Knowing the
   *  cards, a host could otherwise pick the moment. */
  #checkCut(ended: TrackedShoe, state: GameState): boolean {
    const prev = this.#state;
    if (!prev) return false;
    ensure(prev.phase === 'results' ? state.phase === 'betting'
      : prev.phase === 'betting' && (state.phase === 'betting' || (state.phase === 'playing' && !state.draw)), 'rules');
    // Unknown depth: this player arrived after the last card.
    if (ended.next === undefined) return false;
    ensure(ended.next > 0 && this.#mustCut(ended.next, prev, state), 'rules');
    return !this.#askedCut && !this.#mustCut(ended.next, { ...prev, cutRequested: undefined }, state);
  }

  #conclude(shoe: TrackedShoe, revealed: RevealedShoe | undefined, earlyCut: boolean) {
    // Without a joint draw nothing was promised about this shoe.
    if (!shoe.draw) return;
    ensure(shoe.complete && revealed?.drawId === shoe.draw.id && hashText(revealed.secret) === shoe.draw.commit, 'unrevealed');
    const deck = deriveShoe(shoe.draw, revealed.secret);
    for (const [n, shown] of shoe.cards) ensure(face(deck[SHOE_SIZE - 1 - n]) === shown, 'mismatch');
    // Nothing to report to someone who arrived after the last card.
    if (!shoe.cards.size) return;
    this.#last = {
      shoeNumber: shoe.number, cards: shoe.cards.size, contributed: shoe.contributed, redraws: shoe.redraws,
      earlyCut,
      commit: shoe.draw.commit, secret: revealed.secret,
    };
  }
}
