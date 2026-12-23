import './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { LanguageProvider } from '@/shared/i18n/useLanguage';
import GameRoom from '@/features/blackjack/screens/GameRoom';
import BettingPanel from '@/features/blackjack/components/BettingPanel';
import HistoryPanel from '@/features/blackjack/components/HistoryPanel';
import { useResultsEffects } from '@/features/blackjack/hooks/useResultsEffects';
import { P2PConnection, type GameMessage } from '@/features/blackjack/lib/p2p';
import { createEmptyHand, createInitialGameState, finalizeDealerHand, playerSurrender, resolveResults,
  type Card, type GameState, type Hand } from '@/features/blackjack/lib/blackjack';
import { getBalance } from '@/features/blackjack/lib/wallet';
import { getHistory, netOf, type BetRecord } from '@/features/blackjack/lib/history';
import { sounds } from '@/features/blackjack/lib/sounds';

const roots: Root[] = [];
const wrap = (node: ReactNode) => <LanguageProvider>{node}</LanguageProvider>;
async function mount(node: ReactNode) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => { root.render(wrap(node)); });
  return container;
}
const wait = (ms: number) => act(async () => { await getBalance(); await new Promise((resolve) => setTimeout(resolve, ms)); });
function button(container: HTMLElement, selector: string) {
  const element = container.querySelector<HTMLButtonElement>(selector);
  assert.ok(element, `${selector} exists`);
  return element;
}
const press = (element: HTMLElement) => act(async () => { element.click(); });
const cards = (...ranks: Card['rank'][]): Card[] => ranks.map((rank) => ({ rank, suit: 'spades', faceUp: true }));
const hand = (ranks: Card['rank'][], over: Partial<Hand> = {}): Hand => ({ ...createEmptyHand(), cards: cards(...ranks), bet: 100, ...over });
function table(hands: Hand[], over: Partial<GameState> = {}, balance = 900): GameState {
  return { ...createInitialGameState(), tableOpen: true, phase: 'playing', roundNumber: 1, hostId: 'blackjack-ABC123',
    dealer: { ...createEmptyHand(), cards: cards('10', '8') },
    players: { guest: { id: 'guest', name: 'Gabriel', balance, hands, activeHandIndex: 0, ready: true } }, ...over };
}

beforeEach(() => { window.localStorage.clear(); window.history.replaceState(null, '', '/'); sounds.setEnabled(false); });
afterEach(async () => {
  await act(async () => { for (const root of roots.splice(0)) root.unmount(); });
  document.body.replaceChildren();
});

describe('settled rounds in the history', () => {
  async function record(state: GameState) {
    function Harness() { useResultsEffects({ gameState: state, myId: 'guest', isSpectator: false, sessionKey: 1 }); return null; }
    await mount(<Harness />);
    await act(async () => { await getHistory(); });
    return (await getHistory()).reduce((sum, item) => sum + netOf(item), 0);
  }
  const settle = (state: GameState) => resolveResults(finalizeDealerHand({ ...state, phase: 'dealer-turn' }));

  // Every case started the round with 1000 chips.
  const surrender = table([hand(['10', '6'], { bet: 25 })], {}, 975);
  surrender.settings = { ...surrender.settings, surrenderEnabled: true };
  const cases: [string, GameState][] = [
    ['surrender', settle(playerSurrender(surrender, 'guest'))],
    ['insurance won', settle(table([hand(['10', '9'], { insuranceBet: 50 })],
      { dealer: { ...createEmptyHand(), cards: cards('A', 'K') } }, 850))],
    ['insurance lost with a winning hand', settle(table([hand(['10', '9'], { insuranceBet: 50 })], {}, 850))],
    ['blackjack', settle(table([hand(['A', 'K'], { blackjack: true, stood: true })]))],
    ['push', settle(table([hand(['10', '8'])]))],
    ['split with one doubled loss', settle(table([hand(['8', '10', '3']), hand(['8', '2', '5'], { bet: 200, doubled: true })], {}, 700))],
  ];
  for (const [name, state] of cases) {
    it(`matches the real balance change: ${name}`, async () => {
      assert.equal(await record(state), state.players.guest.balance - 1000);
    });
  }

  it('gives both hands of a split distinct rows', async (context) => {
    const errors: unknown[] = [];
    context.mock.method(console, 'error', (...args: unknown[]) => { errors.push(args[0]); });
    const row: BetRecord = { round: 1, bet: 100, result: 'win', payout: 200, balanceAfter: 1200, timestamp: 5 };
    const container = await mount(<HistoryPanel history={[row, { ...row, result: 'lose', payout: 0 }]} />);
    await press(button(container, 'button'));
    assert.equal(container.querySelectorAll('li').length, 2);
    assert.deepEqual(errors, []);
  });
});

describe('peer intents and bets', () => {
  async function joinTable(context: { mock: { method: typeof import('node:test').mock.method } }) {
    const connections: P2PConnection[] = [];
    const sent: string[] = [];
    context.mock.method(P2PConnection.prototype, 'joinRoom', async function (this: P2PConnection) {
      connections.push(this);
      Object.defineProperty(this, 'peerId', { value: 'guest' });
      Object.defineProperty(this, 'clockOffsetMs', { value: 0 });
    });
    context.mock.method(P2PConnection.prototype, 'send', (message: Omit<GameMessage, 'timestamp'>) => {
      const payload = message.payload as { action?: string };
      if (message.type === 'player-action') sent.push(payload.action!);
      if (message.type === 'player-bet') sent.push('bet');
    });
    window.localStorage.setItem('bj_player_name', 'Gabriel');
    window.history.replaceState(null, '', '/?room=ABC123');
    const container = await mount(<GameRoom />);
    await wait(25);
    await act(async () => { container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await wait(25);
    const sync = (state: GameState) => act(async () => {
      (connections[0] as unknown as { messageHandlers: Set<(message: GameMessage) => void> }).messageHandlers
        .forEach((handler) => handler({ type: 'game-state-sync', payload: state, senderId: 'blackjack-ABC123', timestamp: Date.now() }));
    });
    return { container, sent, sync, balance: () => container.querySelector('.hud-balance__value')!.textContent };
  }

  it('sends and charges a double once while the host has not answered', async (context) => {
    const view = await joinTable(context);
    await view.sync(table([hand(['5', '6']), hand(['5'])], {}, 800));
    await press(button(view.container, '.cbtn--double'));
    assert.equal(view.balance(), '$700');
    await wait(400); // past the button's own click lock, before any sync
    await press(button(view.container, '.cbtn--double'));
    assert.deepEqual(view.sent, ['double']);
    assert.equal(view.balance(), '$700');

    // Once the host answers, the next split hand is playable again.
    const next = table([hand(['5', '6', '9'], { bet: 200, doubled: true, stood: true }), hand(['5', '4'])], {}, 700);
    next.players.guest.activeHandIndex = 1;
    await view.sync(next);
    await wait(400);
    await press(button(view.container, '.cbtn--hit'));
    assert.deepEqual(view.sent, ['double', 'hit']);
  });

  it('allows a retry when the host never applied the intent', async (context) => {
    const view = await joinTable(context);
    await view.sync(table([hand(['5', '6'])]));
    await press(button(view.container, '.cbtn--hit'));
    await wait(400);
    const later = Date.now() + 3_100;
    context.mock.method(Date, 'now', () => later);
    await press(button(view.container, '.cbtn--hit'));
    assert.deepEqual(view.sent, ['hit', 'hit']);
  });

  it('does not carry chips from the last round into the next one', async (context) => {
    const view = await joinTable(context);
    const betting = table([createEmptyHand()], { phase: 'betting', roundNumber: 0 }, 1000);
    betting.players.guest.ready = false;
    await view.sync(betting);
    await press(button(view.container, '.cbtn--fire'));
    await wait(400);
    await press(button(view.container, '.cbtn--primary.cbtn--grow'));
    assert.deepEqual(view.sent, ['bet']);
    await view.sync(table([hand(['10', '7'], { bet: 1000, result: 'lose', payout: 0 })], { phase: 'results' }, 0));
    const next = table([createEmptyHand()], { phase: 'betting' }, 100);
    next.players.guest.ready = false;
    await view.sync(next);
    assert.equal(view.container.querySelector('.status-row__value')!.textContent, '$0');
  });

  it('disables Deal for a bet above the balance', async () => {
    const props = { onBetChange() {}, onConfirmBet() {}, onAllIn() {}, bettingTimeExpired: false };
    const over = await mount(<BettingPanel {...props} balance={100} currentBet={500} />);
    assert.equal(button(over, '.cbtn--primary').disabled, true);
    const allIn = await mount(<BettingPanel {...props} balance={100} currentBet={100} />);
    assert.equal(button(allIn, '.cbtn--primary').disabled, false);
  });
});
