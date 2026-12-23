import './dom';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { act, useLayoutEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { pack, unpack, type Packable } from 'peerjs-js-binarypack';
import { LanguageProvider } from '@/shared/i18n/useLanguage';
import { useRoomConnection } from '@/features/blackjack/hooks/useRoomConnection';
import { P2PConnection, type GameMessage, type MessageType } from '@/features/blackjack/lib/p2p';
import {
  createEmptyHand, createInitialGameState, dealInitialCards, finalizeDealerHand, resolveResults,
  sanitizeStateForBroadcast, startNewRound, turnKey, type Card, type GameState, type PlayerState, type Rank,
} from '@/features/blackjack/lib/blackjack';
import { isValidGameStateSync } from '@/features/blackjack/lib/validation';
import { getBalance } from '@/features/blackjack/lib/wallet';

const HOST = 'blackjack-ABC123';
const roots: Root[] = [];
beforeEach(() => { window.localStorage.clear(); });
afterEach(async () => { await act(async () => { for (const root of roots.splice(0)) root.unmount(); }); });

const card = (rank: Rank): Card => ({ rank, suit: 'clubs', faceUp: true });
const seat = (id: string, balance = 1000): PlayerState =>
  ({ id, name: id, balance, hands: [createEmptyHand()], activeHandIndex: 0, ready: false });

async function openRoom(context: TestContext, role: 'host' | 'guest') {
  const identify = (p2p: P2PConnection, id: string) => { Object.defineProperty(p2p, 'peerId', { value: id }); };
  context.mock.method(P2PConnection.prototype, 'createRoom', async function (this: P2PConnection) { identify(this, HOST); return 'ABC123'; });
  context.mock.method(P2PConnection.prototype, 'joinRoom', async function (this: P2PConnection) { identify(this, 'guest'); });
  const sent: Omit<GameMessage, 'timestamp'>[] = [];
  context.mock.method(P2PConnection.prototype, 'send', (message: Omit<GameMessage, 'timestamp'>) => { sent.push(message); });
  let room!: ReturnType<typeof useRoomConnection>;
  function Harness() { const value = useRoomConnection(); useLayoutEffect(() => { room = value; }); return null; }
  const root = createRoot(document.createElement('div'));
  roots.push(root);
  await act(async () => { root.render(<LanguageProvider><Harness /></LanguageProvider>); });
  await act(async () => { await getBalance(); room.setPlayerName('Gabriel'); room.setInputRoomCode('ABC123'); });
  await act(async () => { await (role === 'host' ? room.handleCreateRoom() : room.handleJoinRoom()); });
  if (role === 'host') await act(async () => room.handleStartGame());
  const internals = room.p2pRef.current as unknown as {
    messageHandlers: Set<(message: GameMessage) => void>; disconnectHandlers: Set<(peerId: string) => void>;
  };
  return {
    sent, get room() { return room; }, get state() { return room.gameState; },
    emit(senderId: string, type: MessageType, payload: unknown) {
      internals.messageHandlers.forEach((handler) => handler({ type, payload, senderId, timestamp: Date.now() }));
    },
    drop(peerId: string) { internals.disconnectHandlers.forEach((handler) => handler(peerId)); },
  };
}
type Table = Awaited<ReturnType<typeof openRoom>>;
const join = (table: Table, peer: string, clientId?: string, balance = 1000) =>
  act(async () => table.emit(peer, 'player-join', { name: peer, balance, clientId }));
const bet = (table: Table, peer: string, amount: number) => table.emit(peer, 'player-bet', { playerId: peer, bet: amount });

describe('host ledger', () => {
  it('does not refund a bet when the peer drops before the next render', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'a', 'client-aaaa');
    await act(async () => { bet(table, 'a', 400); table.drop('a'); });
    await join(table, 'a2', 'client-aaaa');
    assert.equal(table.state.players.a2.balance, 600);
  });
  it('does not refund a double when the peer leaves before the next render', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'a', 'client-aaaa');
    await act(async () => { bet(table, 'a', 400); });
    await act(async () => table.room.syncGameState((prev) => ({
      ...prev, phase: 'playing', deck: [card('2')], dealer: { ...createEmptyHand(), cards: [card('9'), { ...card('8'), faceUp: false }] },
      players: { a: { ...prev.players.a, hands: [{ ...prev.players.a.hands[0], cards: [card('5'), card('6')] }] } },
    })));
    await act(async () => {
      table.emit('a', 'player-action', { playerId: 'a', action: 'double', turn: turnKey(table.state, 'a') });
      table.emit('a', 'player-leave', { playerId: 'a' });
    });
    await join(table, 'a', 'client-aaaa');
    assert.equal(table.state.players.a.balance, 200);
  });
  it('ignores a repeated action instead of applying it to the next split hand', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'a');
    await act(async () => { bet(table, 'a', 100); });
    await act(async () => table.room.syncGameState((prev) => {
      const hand = prev.players.a.hands[0];
      return { ...prev, phase: 'playing', turnStartedAt: Date.now(), deck: ['2', '3', '4', '5'].map((rank) => card(rank as Rank)),
        dealer: { ...createEmptyHand(), cards: [card('9'), { ...card('8'), faceUp: false }] },
        players: { a: { ...prev.players.a, hands: [{ ...hand, cards: [card('8'), card('3')] }, { ...hand, cards: [card('8')] }] } } };
    }));
    const double = { playerId: 'a', action: 'double', turn: turnKey(table.state, 'a') };
    await act(async () => { table.emit('a', 'player-action', double); table.emit('a', 'player-action', double); });
    const { hands, activeHandIndex, balance } = table.state.players.a;
    assert.deepEqual([hands[0].doubled, hands[1].doubled, activeHandIndex, balance], [true, false, 1, 800]);
    await act(async () => table.emit('a', 'player-action', { playerId: 'a', action: 'stand' }));
    assert.equal(table.state.players.a.hands[1].stood, false);
  });
  it('broadcasts every transition, even when several land before one render', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'a');
    table.sent.length = 0;
    await act(async () => { bet(table, 'a', 100); table.emit('a', 'player-leave', { playerId: 'a' }); });
    const states = table.sent.filter((message) => message.type === 'game-state-sync').map((message) => message.payload as GameState);
    assert.deepEqual(states.map((state) => state.players.a?.hands[0].bet), [100, undefined]);
  });
  it('applies updater and value forms of syncGameState in order within one batch', async (context) => {
    const table = await openRoom(context, 'host');
    await act(async () => {
      table.room.syncGameState((prev) => ({ ...prev, roundNumber: prev.roundNumber + 1 }));
      table.room.syncGameState({ ...table.room.gameStateRef.current, shoeNumber: 7 });
      table.room.syncGameState((prev) => ({ ...prev, roundNumber: prev.roundNumber + 1 }));
    });
    assert.equal(table.state.roundNumber, 2);
    assert.equal(table.state.shoeNumber, 7);
  });
  it('seats one connection per client and forfeits the wager of the replaced one', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'a', 'client-aaaa');
    await act(async () => bet(table, 'a', 300));
    await join(table, 'b', 'client-aaaa');
    assert.deepEqual(Object.keys(table.state.players), [HOST, 'b']);
    assert.equal(table.state.players.b.balance, 700);
    await act(async () => table.drop('a'));
    assert.equal(table.state.players.b.balance, 700);
  });
  it('keeps the first client ID of a connection, so a re-sent join cannot overwrite another balance', async (context) => {
    const table = await openRoom(context, 'host');
    await join(table, 'rich', 'client-rich', 5000);
    await act(async () => table.drop('rich'));
    await join(table, 'poor', 'client-poor', 10);
    await join(table, 'poor', 'client-rich', 10);
    await act(async () => { bet(table, 'poor', 5); });
    await act(async () => table.emit('poor', 'player-leave', { playerId: 'poor' }));
    await join(table, 'poor', 'client-rich', 10);
    assert.equal(table.state.players.poor.balance, 5);
    await join(table, 'rich2', 'client-rich', 1);
    assert.equal(table.state.players.rich2.balance, 5000);
  });
  it('does not let the returning host exceed the seat limit', async (context) => {
    const table = await openRoom(context, 'host');
    await act(async () => table.room.handleSwitchToSpectator());
    for (const id of ['a', 'b', 'c', 'd', 'e']) await join(table, id);
    await act(async () => { await table.room.handleJoinFromSpectator(); });
    assert.equal(Object.keys(table.state.players).length, 5);
    assert.equal(table.room.isSpectator, true);
    await act(async () => table.drop('a'));
    await act(async () => { await table.room.handleJoinFromSpectator(); });
    assert.equal(table.state.players[HOST].balance, 1000);
    assert.equal(table.room.isSpectator, false);
  });
});

describe('peer view of the host', () => {
  const full = (ids: string[]): GameState => ({ ...sanitizeStateForBroadcast(createInitialGameState()), tableOpen: true, hostId: HOST,
    players: Object.fromEntries(ids.map((id) => [id, seat(id)])) });
  it('watches a full table and can ask again once a seat is free', async (context) => {
    const table = await openRoom(context, 'guest');
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a', 'b', 'c', 'd', 'e'])));
    assert.equal(table.room.isSpectator, true);
    const joins = () => table.sent.filter((message) => message.type === 'player-join').length;
    await act(async () => { await table.room.handleJoinFromSpectator(); });
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a', 'b', 'c', 'd', 'e'])));
    await act(async () => { await table.room.handleJoinFromSpectator(); });
    assert.equal(joins(), 3);
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a', 'b', 'c', 'd', 'guest'])));
    assert.equal(table.room.isSpectator, false);
    assert.equal(table.room.connectionStatus, '');
  });
  it('becomes a spectator when another connection takes its seat', async (context) => {
    const table = await openRoom(context, 'guest');
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a'])));
    assert.equal(table.room.isSpectator, false);
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a', 'guest'])));
    await act(async () => table.emit(HOST, 'game-state-sync', full(['a'])));
    assert.equal(table.room.isSpectator, true);
  });
  it('never starts a round locally', async (context) => {
    const table = await openRoom(context, 'guest');
    await act(async () => table.emit(HOST, 'game-state-sync', { ...full(['guest']), phase: 'results' }));
    await act(async () => table.emit(HOST, 'new-round', {}));
    assert.equal(table.state.phase, 'results');
    assert.equal(table.state.deck.length, 0);
  });
  it('accepts every real broadcast after PeerJS serialization', async () => {
    const wire = async (state: GameState) => {
      const received: unknown = unpack(await pack(sanitizeStateForBroadcast(state) as unknown as Packable) as ArrayBuffer);
      assert.ok(isValidGameStateSync(received), state.phase);
    };
    const waiting: GameState = { ...createInitialGameState(), tableOpen: true, tableMessage: undefined, players: {
      a: { ...seat('a', 900), ready: true, hands: [{ ...createEmptyHand(), bet: 100 }] }, b: seat('b') } };
    await wire(waiting);
    const dealt = dealInitialCards(waiting);
    await wire(dealt);
    const results = resolveResults(finalizeDealerHand({ ...dealt, openingPending: false }));
    await wire(results);
    await wire(startNewRound(results));
  });
});

describe('transport', () => {
  class Connection extends EventEmitter {
    open = true;
    peer: string;
    constructor(peer: string) { super(); this.peer = peer; }
    send() {}
    close() { this.open = false; this.emit('close'); }
  }
  function transport(isHost: boolean) {
    const p2p = new P2PConnection();
    const internals = p2p as unknown as {
      acceptConnection: (connection: Connection) => void;
      connections: Map<string, Connection>; setupConnection: (connection: Connection) => void;
    };
    const received: string[] = [];
    p2p.onMessage((message) => received.push(message.senderId));
    return { p2p, received, accept(connection: Connection) {
      if (isHost) internals.acceptConnection(connection);
      else { internals.connections.set(connection.peer, connection); internals.setupConnection(connection); }
    } };
  }
  it('refuses inherited property names as identity and ignores a replaced connection', () => {
    const { p2p, received, accept } = transport(true);
    try {
      const hostile = new Connection('constructor');
      accept(hostile);
      assert.equal(hostile.open, false);
      const stale = new Connection('a');
      const active = new Connection('a');
      accept(stale);
      accept(active);
      stale.emit('data', { type: 'player-join', payload: {} });
      assert.deepEqual(received, []);
      active.emit('data', { type: 'player-join', payload: {} });
      assert.deepEqual(received, ['a']);
    } finally { p2p.disconnect(); }
  });
  it('delivers every host sync during a burst', () => {
    const { p2p, received, accept } = transport(false);
    try {
      const host = new Connection(HOST);
      accept(host);
      for (let i = 0; i < 60; i++) host.emit('data', { type: 'game-state-sync', payload: {} });
      assert.equal(received.length, 60);
    } finally { p2p.disconnect(); }
  });
});
