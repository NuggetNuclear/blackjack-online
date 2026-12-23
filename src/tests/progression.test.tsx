import './dom';
import { afterEach, describe, it, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { act, StrictMode, useEffect, useRef, useState, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LanguageProvider } from '@/shared/i18n/useLanguage';
import { useDealerProgression } from '@/features/blackjack/hooks/useDealerProgression';
import { useAutoplay } from '@/features/blackjack/hooks/useAutoplay';
import {
  BETTING_TIMEOUT_MS, createEmptyHand, createInitialGameState, dealInitialCards, finishOpening, playerHit, registerSeed, removeSeat, revealSeed, startNewRound,
  type Card, type GameState, type Hand, type PlayerState, type Rank,
} from '@/features/blackjack/lib/blackjack';

import { hashText, isDrawPending } from '@/features/blackjack/lib/fairness';

type Update = GameState | ((prev: GameState) => GameState);
const card = (rank: Rank, faceUp = true): Card => ({ rank, suit: 'spades', faceUp });
const seat = (id: string, hand: Partial<Hand> = {}, rest: Partial<PlayerState> = {}): PlayerState =>
  ({ id, name: id, balance: 900, hands: [{ ...createEmptyHand(), ...hand }], activeHandIndex: 0, ready: true, ...rest });
const seats = (...players: PlayerState[]) => Object.fromEntries(players.map((p) => [p.id, p]));
const join = (id: string) => (prev: GameState): GameState =>
  ({ ...prev, players: { ...prev.players, [id]: seat(id, { stood: prev.phase !== 'betting' }, { ready: prev.phase !== 'betting' }) } });

let root: Root | undefined;
afterEach(async () => { await act(async () => root?.unmount()); root = undefined; });

/** Mirrors the app: state and gameStateRef belong to a parent of the hook's component. */
async function table(context: TestContext, make: () => GameState, strict = false) {
  context.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  let state!: GameState;
  let set!: (next: Update) => void;
  const isHostRef = { current: true };
  function Session({ gameState, gameStateRef, sync }: { gameState: GameState; gameStateRef: RefObject<GameState>; sync: (next: Update) => void }) {
    const [next] = useState(() => () => sync((prev) => prev.phase === 'results' ? startNewRound(prev) : prev));
    useDealerProgression({ gameState, gameStateRef, isHostRef, syncGameState: sync, onResultsTimeout: next });
    return null;
  }
  function Room() {
    const [gameState, setGameState] = useState(make);
    const gameStateRef = useRef(gameState);
    useEffect(() => { gameStateRef.current = gameState; state = gameState; set = setGameState; }, [gameState]);
    return <Session gameState={gameState} gameStateRef={gameStateRef} sync={setGameState} />;
  }
  root = createRoot(document.createElement('div'));
  const app = <LanguageProvider><Room /></LanguageProvider>;
  await act(async () => root!.render(strict ? <StrictMode>{app}</StrictMode> : app));
  return {
    get state() { return state; },
    /** `queued` updates are enqueued but not committed when the timers run. */
    tick: (ms: number, ...queued: Update[]) => act(async () => { queued.forEach((u) => set(u)); context.mock.timers.tick(ms); }),
    update: (next: Update) => act(async () => set(next)),
  };
}
const betting = (...players: PlayerState[]): GameState => ({ ...createInitialGameState(), tableOpen: true, players: seats(...players) });
const chips = (p: PlayerState) => p.balance + p.hands.reduce((sum, h) => sum + h.bet, 0);

describe('round progression', () => {
  it('keeps a bet that is queued when the betting deadline fires', async (context) => {
    const t = await table(context, () => betting(seat('a', { bet: 100 }), seat('b', {}, { balance: 1000, ready: false })));
    await t.tick(BETTING_TIMEOUT_MS - 1);
    await t.tick(1, (prev) => ({ ...prev, players: { ...prev.players, b: seat('b', { bet: 100 }) } }));
    assert.equal(t.state.phase, 'playing');
    assert.equal(t.state.players.b.hands[0].bet, 100);
    assert.equal(t.state.players.b.hands[0].cards.length, 2);
    assert.equal(chips(t.state.players.b), 1000);
  });

  it('keeps a join that is queued when a table message expires', async (context) => {
    const t = await table(context, () => ({ ...betting(seat('a', {}, { ready: false })), tableMessage: { text: 'x', id: 1 } }));
    await t.tick(4000, join('b'));
    assert.equal(t.state.tableMessage, undefined);
    assert.ok(t.state.players.b);
  });

  it('deals at the deadline even if a join cancels the all-ready timer', async (context) => {
    const t = await table(context, () => betting(seat('a', {}, { ready: false })));
    await t.tick(BETTING_TIMEOUT_MS - 300);
    await t.update((prev) => ({ ...prev, players: seats(seat('a', { bet: 100 })) }));
    await t.tick(300);
    await t.update(join('b'));
    await t.tick(60_000);
    assert.notEqual(t.state.roundNumber, 0);
  });

  it('waits for the shoe draw, repeats it without a silent player, then deals', async (context) => {
    const seed = 'a'.repeat(64);
    const t = await table(context, () => registerSeed(registerSeed(
      betting(seat('a', { bet: 100 }), seat('b', { bet: 100 })), 'a', hashText(seed)), 'b', hashText('b'.repeat(64))));
    await t.tick(600);
    const first = t.state.draw!;
    assert.equal(isDrawPending(first), true);
    const next = 'c'.repeat(64);
    await t.update((prev) => registerSeed(revealSeed(prev, 'a', first.id, seed), 'a', hashText(next)));
    await t.tick(3999);
    assert.equal(t.state.draw!.id, first.id);
    assert.equal(t.state.phase, 'betting');
    await t.tick(1);
    assert.deepEqual(Object.keys(t.state.draw!.contributors), ['a']);
    await t.update((prev) => revealSeed(prev, 'a', prev.draw!.id, next));
    await t.tick(600);
    assert.equal(t.state.phase, 'playing');
  });

  it('resumes the deal after a draw that starts at the betting deadline', async (context) => {
    const seed = 'a'.repeat(64);
    const t = await table(context, () => registerSeed(
      betting(seat('a', { bet: 100 }), seat('b', {}, { ready: false })), 'a', hashText(seed)));
    await t.tick(BETTING_TIMEOUT_MS);
    assert.equal(isDrawPending(t.state.draw), true);
    await t.update((prev) => revealSeed(prev, 'a', prev.draw!.id, seed));
    await t.tick(1);
    assert.equal(t.state.phase, 'playing');
  });

  it('does not stand a hand whose hit is queued when the turn times out', async (context) => {
    const t = await table(context, () => ({
      ...betting(seat('a', { bet: 100, cards: [card('2'), card('3')] })), phase: 'playing',
      deck: [card('4'), card('4')], dealer: { ...createEmptyHand(), cards: [card('9'), card('9', false)] },
    }));
    await t.tick(9999);
    await t.tick(1, (prev) => playerHit(prev, 'a'));
    assert.equal(t.state.players.a.hands[0].cards.length, 3);
    assert.equal(t.state.players.a.hands[0].stood, false);
    await t.tick(10_000);
    assert.equal(t.state.players.a.hands[0].stood, true);
  });

  it('finishes the dealer turn while peers join and leave continuously', async (context) => {
    const t = await table(context, () => ({
      ...betting(seat('a', { bet: 100, cards: [card('10'), card('9')], stood: true })), phase: 'dealer-turn',
      deck: [card('5')], dealer: { ...createEmptyHand(), cards: [card('10'), card('2')] },
    }));
    for (let i = 0; i < 8; i++) {
      await t.update(i % 2 ? (prev) => removeSeat(prev, 'spam') : join('spam'));
      await t.tick(200);
    }
    assert.equal(t.state.phase, 'results');
    assert.equal(t.state.dealer.cards.length, 3);
    assert.equal(t.state.players.a.balance, 1100);
  });

  it('draws each dealer card once and pays once under StrictMode', async (context) => {
    const t = await table(context, () => ({
      ...betting(seat('a', { bet: 100, cards: [card('10'), card('9')], stood: true })), phase: 'dealer-turn',
      deck: [card('K'), card('3'), card('3')], dealer: { ...createEmptyHand(), cards: [card('10'), card('2')] },
    }), true);
    await t.tick(800);
    assert.equal(t.state.dealer.cards.length, 3);
    await t.tick(800);
    assert.equal(t.state.dealer.cards.length, 4);
    await t.tick(600);
    assert.equal(t.state.phase, 'results');
    assert.equal(t.state.deck.length, 1);
    assert.equal(t.state.players.a.balance, 1100);
  });

  for (const hole of ['K', '9'] as const) {
    it(`peeks at the same moment with a ${hole} in the hole`, async (context) => {
      const t = await table(context, () => ({
        ...betting(seat('a', { bet: 100, cards: [card('10'), card('9')] })), phase: 'playing', openingPending: true,
        settings: { insuranceEnabled: true, surrenderEnabled: true, splitEnabled: true },
        dealer: { ...createEmptyHand(), cards: [card('A'), card(hole, false)] },
      }));
      await t.tick(3000, join('late'));
      await t.tick(3199);
      assert.equal(t.state.openingPending, true);
      await t.tick(1);
      assert.equal(t.state.openingPending, false);
      assert.equal(t.state.phase, hole === 'K' ? 'dealer-turn' : 'playing');
    });
  }

  it('returns to betting when everyone leaves mid-round', async (context) => {
    const t = await table(context, () => finishOpening({
      ...dealInitialCards(betting(seat('a', { bet: 100 }), seat('b', { bet: 100 }))),
      players: seats(seat('a', { bet: 100, cards: [card('2'), card('3')] }), seat('b', { bet: 100, cards: [card('2'), card('3')] })),
      dealer: { ...createEmptyHand(), cards: [card('9'), card('9', false)] },
    }));
    await t.update((prev) => removeSeat(removeSeat(prev, 'a'), 'b'));
    for (const ms of [800, 600, 5000]) await t.tick(ms);
    assert.equal(t.state.phase, 'betting');
  });

  it('is not hung by a seat that has no cards and is not marked as stood', async (context) => {
    const t = await table(context, () => ({
      ...betting(seat('a', { bet: 100, cards: [card('10'), card('9')], stood: true }), seat('b')), phase: 'playing',
      dealer: { ...createEmptyHand(), cards: [card('9'), card('9', false)] },
    }));
    await t.tick(800);
    assert.equal(t.state.phase, 'dealer-turn');
  });
});

describe('autoplay', () => {
  it('acts when the previous commit still showed a finished hand', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const done = { ...betting(seat('p', { bet: 100, cards: [card('10'), card('9')], stood: true })), phase: 'results' as const };
    const mine = { ...betting(seat('p', { bet: 100, cards: [card('10'), card('9')] })), phase: 'playing' as const };
    const calls: string[] = [];
    const isHostRef = { current: false };
    const hit = () => { calls.push('hit'); }, stand = () => { calls.push('stand'); }, noop = () => {};
    const autoplay = { enabled: true, standOn: 17, autoBet: 0 };
    function Child({ gameState, gameStateRef }: { gameState: GameState; gameStateRef: RefObject<GameState> }) {
      useAutoplay({ gameState, gameStateRef, myId: 'p', isSpectator: false, isHostRef, autoplay, balance: 900, currentBet: 0,
        handleHit: hit, handleStand: stand, handleNewRound: noop, handleConfirmBetWith: noop });
      return null;
    }
    function Parent({ gameState }: { gameState: GameState }) {
      const ref = useRef(gameState);
      useEffect(() => { ref.current = gameState; }, [gameState]);
      return <Child gameState={gameState} gameStateRef={ref} />;
    }
    root = createRoot(document.createElement('div'));
    await act(async () => root!.render(<Parent gameState={done} />));
    await act(async () => root!.render(<Parent gameState={mine} />));
    await act(async () => context.mock.timers.tick(600));
    assert.deepEqual(calls, ['stand']);
  });
});
