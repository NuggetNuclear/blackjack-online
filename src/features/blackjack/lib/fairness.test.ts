import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  createDeck, createEmptyHand, createInitialGameState, dealInitialCards, dealerHitOne, deriveShoe, finalizeDealerHand, finishOpening,
  activePlayerId, flipDealerHoleCard, playerDoubleDown, playerHit, playerInsure, playerSplit, playerStand, playerSurrender, registerSeed, removeSeat, requestCut, resolveResults, restartDraw,
  revealSeed, sanitizeStateForBroadcast, shouldDealerHit, startNewRound, type Card, type GameState,
} from './blackjack.ts';
import { hashText, isDrawPending, keyedRandomInt, type ShoeDraw } from './fairness.ts';
import { ShoeAuditor, type AuditMessage, type AuditReport } from './shoeAudit.ts';
import type { OwnMove } from './replay.ts';
import { isValidGameStateSync } from './validation.ts';

const nodeHash = (text: string) => createHash('sha256').update(text).digest('hex');

describe('shuffle derivation', () => {
  const draw: ShoeDraw = {
    id: '0011223344556677', commit: hashText('a'.repeat(64)),
    contributors: { zoe: hashText('b'.repeat(64)), ana: hashText('c'.repeat(64)) },
    seeds: { zoe: 'b'.repeat(64), ana: 'c'.repeat(64) },
  };

  it('can be recomputed from the documentation with an independent SHA-256', () => {
    assert.equal(hashText('ñ♠'), nodeHash('ñ♠'));
    const key = nodeHash(`blackjack-shoe-v1|${draw.id}|${'a'.repeat(64)}|ana:${'c'.repeat(64)}|zoe:${'b'.repeat(64)}`);
    const deck: string[] = [];
    for (let d = 0; d < 6; d++) for (const suit of ['hearts', 'diamonds', 'clubs', 'spades'])
      for (const rank of 'A,2,3,4,5,6,7,8,9,10,J,Q,K'.split(',')) deck.push(`${rank}-${suit}`);
    const words: number[] = [];
    for (let block = 0; block < 60; block++) {
      const digest = createHash('sha256').update(`${key}:${block}`).digest();
      for (let i = 0; i < 32; i += 4) words.push(digest.readUInt32BE(i));
    }
    for (let i = 311; i > 0; i--) {
      const limit = Math.floor(2 ** 32 / (i + 1)) * (i + 1);
      let word = words.shift()!;
      while (word >= limit) word = words.shift()!;
      const j = word % (i + 1);
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    assert.deepEqual(deriveShoe(draw, 'a'.repeat(64)).map((card) => `${card.rank}-${card.suit}`), deck);
  });

  it('spreads values evenly', () => {
    const random = keyedRandomInt('test');
    const counts = Array.from({ length: 13 }, () => 0);
    for (let i = 0; i < 130_000; i++) counts[random(13)]++;
    // Chi-square with 12 degrees of freedom; 32.9 is the 0.1% cutoff, and the key is fixed.
    assert.ok(counts.reduce((sum, count) => sum + (count - 10_000) ** 2 / 10_000, 0) < 32.9);
  });

  it('changes completely with any single seed', () => {
    const other = deriveShoe({ ...draw, seeds: { ...draw.seeds, ana: 'd'.repeat(64) } }, 'a'.repeat(64));
    const same = deriveShoe(draw, 'a'.repeat(64)).filter((card, i) => card.rank === other[i].rank && card.suit === other[i].suit);
    assert.ok(same.length < 30);
  });
});

/** A host engine with guests that audit every broadcast, as over the network. */
class Table {
  state: GameState = { ...createInitialGameState({ insuranceEnabled: true, surrenderEnabled: true, splitEnabled: true }), tableOpen: true, hostId: 'host', hostName: 'host' };
  guests = new Map<string, { auditor: ShoeAuditor; report?: AuditReport; silent?: boolean }>();
  /** Lets a cheating host rewrite what it broadcasts. */
  tamper: (state: GameState) => GameState = (state) => state;

  seat(id: string) {
    this.state = { ...this.state, players: { ...this.state.players, [id]: {
      id, name: id, balance: 100_000, ready: false, activeHandIndex: 0,
      hands: [{ ...createEmptyHand(), stood: this.state.phase !== 'betting' }],
    } } };
  }
  join(id: string) {
    this.seat(id);
    const auditor = new ShoeAuditor();
    auditor.noteJoin(this.state.players[id].balance);
    this.guests.set(id, { auditor });
    this.sync();
  }
  leave(id: string) { this.guests.delete(id); this.set(removeSeat(this.state, id)); }
  set(state: GameState) { if (state !== this.state) { this.state = state; this.sync(); } }
  sync() {
    const wire = JSON.parse(JSON.stringify(this.tamper(sanitizeStateForBroadcast(this.state)))) as GameState;
    assert.ok(isValidGameStateSync(wire));
    assert.equal(wire.shoeSecret, undefined);
    // Every guest receives this state before the host handles any answer: channels are ordered.
    const answers: [string, AuditMessage][] = [];
    for (const [id, guest] of this.guests) {
      const { report, outbox } = guest.auditor.observe(structuredClone(wire), id);
      guest.report = report;
      if (!guest.silent) answers.push(...outbox.map((message): [string, AuditMessage] => [id, message]));
    }
    let { state } = this;
    for (const [id, message] of answers) {
      if (message.type === 'seed-commit') state = registerSeed(state, id, message.payload.commit);
      else {
        const { drawId, seed, next } = message.payload;
        state = registerSeed(revealSeed(state, id, drawId, seed), id, next);
      }
    }
    this.set(state);
  }
  note(id: string, move: OwnMove, bet?: number) { this.guests.get(id)?.auditor.noteMove(move, id, bet); }
  bet() {
    for (const id of Object.keys(this.state.players)) {
      const player = this.state.players[id];
      this.note(id, 'bet', 10);
      this.set({ ...this.state, players: { ...this.state.players,
        [id]: { ...player, ready: true, balance: player.balance - 10, hands: [{ ...player.hands[0], bet: 10 }] } } });
    }
  }
  deal() { this.bet(); this.set(dealInitialCards(this.state)); if (this.state.phase === 'betting') this.set(dealInitialCards(this.state)); }
  act(id: string, move: 'hit' | 'double' | 'split' | 'surrender' | 'stand' | 'insure') {
    if (move !== 'stand') this.note(id, move);
    this.set({ hit: playerHit, double: playerDoubleDown, split: playerSplit, surrender: playerSurrender, stand: playerStand, insure: playerInsure }[move](this.state, id));
  }
  /** Finish the players' turns. */
  players(random = () => 0.9) {
    this.set(finishOpening(this.state));
    for (let id = activePlayerId(this.state); id; id = activePlayerId(this.state)) {
      const before = this.state;
      this.act(id, (['split', 'hit', 'double', 'surrender', 'stand'] as const)[Math.floor(random() * 5)]);
      if (this.state === before) this.act(id, 'stand');
    }
  }
  finish(random?: () => number) {
    this.players(random);
    this.set(flipDealerHoleCard(this.state));
    while (shouldDealerHit(this.state)) this.set(dealerHitOne(this.state));
    this.set(resolveResults(finalizeDealerHand(this.state)));
  }
  play() { this.deal(); this.finish(); }
  next() { this.set(startNewRound(this.state)); }
  report(id: string) { return this.guests.get(id)!.report!; }
}

function table(...guests: string[]) {
  const game = new Table();
  game.seat('host');
  for (const id of guests) game.join(id);
  return game;
}

describe('honest host', () => {
  it('verifies several shoes with joins and leaves, and never raises a false alarm', () => {
    const game = table('ana', 'zoe');
    let step = 0;
    const random = keyedRandomInt('moves');
    const move = () => random(1000) / 1000;
    for (let round = 0; round < 400; round++) {
      if (round % 7 === 3) game.join(`g${round}`);
      if (round % 11 === 5) game.set(requestCut(game.state));
      game.deal();
      assert.equal(game.state.phase, 'playing');
      for (const id of Object.keys(game.state.players)) if (step++ % 2) game.act(id, 'insure');
      const extra = [...game.guests.keys()].find((id) => id.startsWith('g'));
      // Leave during play, with cards on the table.
      if (round % 7 === 6 && extra) game.leave(extra);
      game.finish(move);
      if (round % 13 === 8) game.join(`late${round}`);
      game.next();
      const late = [...game.guests.keys()].find((id) => id.startsWith('late'));
      if (round % 13 === 9 && late) game.leave(late);
      for (const id of game.guests.keys()) assert.equal(game.report(id).failure, undefined, `${id} in round ${round}`);
    }
    const { last } = game.report('ana');
    assert.ok(last && last.shoeNumber > 5 && last.contributed && last.cards > 20 && last.redraws === 0);
  });

  it('puts the randomness of every seated guest in the shoe', () => {
    const game = table('ana', 'zoe');
    game.deal();
    assert.deepEqual(Object.keys(game.state.draw!.contributors).toSorted(), ['ana', 'zoe']);
    assert.ok(game.report('ana').shoe.contributed && game.report('zoe').shoe.contributed);
  });

  it('keeps the secret private until the shoe ends', () => {
    const game = table('ana');
    const seen: string[] = [];
    game.tamper = (state) => { seen.push(JSON.stringify(state)); return state; };
    game.deal();
    const secret = game.state.shoeSecret!;
    game.finish();
    assert.ok(seen.every((wire) => !wire.includes(secret)));
    game.set(requestCut(game.state));
    game.next();
    assert.ok(seen.at(-1)!.includes(secret));
    assert.equal(game.report('ana').last!.secret, secret);
  });

  it('draws again without a guest that stays silent, and tells the others', () => {
    const game = table('ana', 'zoe');
    game.guests.get('zoe')!.silent = true;
    game.bet();
    game.set(dealInitialCards(game.state));
    assert.equal(isDrawPending(game.state.draw), true);
    assert.equal(dealInitialCards(game.state), game.state);
    const first = game.state.draw!;
    game.set(restartDraw(game.state));
    assert.notEqual(game.state.draw!.id, first.id);
    assert.deepEqual(Object.keys(game.state.draw!.contributors), ['ana']);
    assert.notEqual(game.state.draw!.contributors.ana, first.contributors.ana, 'a revealed seed must not be reused');
    game.set(dealInitialCards(game.state));
    assert.equal(game.state.phase, 'playing');
    assert.equal(game.report('ana').shoe.redraws, 1);
    assert.equal(game.report('ana').failure, undefined);
  });

  it('unblocks the deal when the only guest leaves in the middle of a draw', () => {
    const game = table('ana');
    game.guests.get('ana')!.silent = true;
    game.bet();
    game.set(dealInitialCards(game.state));
    game.leave('ana');
    assert.equal(isDrawPending(game.state.draw), false);
    assert.equal(dealInitialCards(game.state).phase, 'playing');
  });

  it('only accepts a matching seed for the draw in progress', () => {
    const game = table('ana');
    game.guests.get('ana')!.silent = true;
    game.bet();
    game.set(dealInitialCards(game.state));
    const { id } = game.state.draw!;
    assert.equal(revealSeed(game.state, 'ana', id, 'f'.repeat(64)), game.state);
    assert.equal(revealSeed(game.state, 'host', id, 'f'.repeat(64)), game.state);
    assert.equal(registerSeed(game.state, 'stranger', 'f'.repeat(64)), game.state);
  });

  it('marks a cut that this guest did not ask for', () => {
    const game = table('ana', 'zoe');
    game.play();
    game.guests.get('ana')!.auditor.noteCutRequest();
    game.set(requestCut(game.state));
    game.next();
    assert.equal(game.report('ana').last!.earlyCut, false);
    assert.equal(game.report('zoe').last!.earlyCut, true);
  });
});

describe('stalling guest', () => {
  it('cannot re-enter the draws it never answers', () => {
    const game = table('ana', 'evil');
    game.guests.get('evil')!.silent = true;
    game.set(registerSeed(game.state, 'evil', 'd'.repeat(64)));
    game.bet();
    game.set(dealInitialCards(game.state));
    assert.ok(game.state.draw!.contributors.evil);
    game.set(registerSeed(game.state, 'evil', 'e'.repeat(64)));
    game.set(restartDraw(game.state));
    assert.deepEqual(Object.keys(game.state.draw!.contributors), ['ana']);
    assert.equal(isDrawPending(game.state.draw), false);
  });
});

describe('guest that arrives late', () => {
  it('does not accuse a host that had started a shoe alone', () => {
    const game = table();
    game.deal();
    game.join('ana');
    game.finish();
    game.next();
    game.play();
    assert.equal(game.report('ana').failure, undefined);
    game.set(requestCut(game.state));
    game.next();
    game.play();
    assert.equal(game.report('ana').shoe.contributed, true);
  });

  it('gets no verdict about a shoe it never saw', () => {
    const game = table('ana');
    game.play();
    game.next();
    game.join('bob');
    game.set(requestCut(game.state));
    game.bet();
    game.set(dealInitialCards(game.state));
    assert.equal(game.state.shoeNumber, 2);
    assert.equal(game.report('bob').last, undefined);
    assert.equal(game.report('bob').failure, undefined);
    assert.ok(game.report('ana').last);
  });
});

describe('cheating host is caught', () => {
  const cut = (game: Table) => { game.set(requestCut(game.state)); game.next(); };
  const reason = (game: Table) => game.report('ana').failure?.reason;
  /** Force a state the engine would not produce. */
  const force = (game: Table, change: (state: GameState) => GameState) => game.set(change(structuredClone(game.state)));
  const expect = (game: Table, expected: string) => {
    assert.equal(reason(game), undefined, 'the setup must be honest');
    return (change: (state: GameState) => GameState) => { force(game, change); assert.equal(reason(game), expected); };
  };
  /** A round where nobody has a natural, in the given stage. */
  const playing = () => {
    for (;;) {
      const game = table('ana');
      game.play();
      game.next();
      game.deal();
      game.set(finishOpening(game.state));
      if (game.state.phase === 'playing' && Object.values(game.state.players).every((p) => !p.hands[0].blackjack)) return game;
    }
  };
  const drawTop = (state: GameState): Card => ({ ...state.deck.pop()!, faceUp: true, n: 311 - state.deck.length });

  it('when it deals from another deck', () => {
    const game = table('ana');
    game.bet();
    game.set(dealInitialCards(game.state));
    game.state = { ...game.state, deck: game.state.deck.toReversed() };
    game.set(dealInitialCards(game.state));
    game.finish();
    assert.equal(reason(game), undefined);
    cut(game);
    assert.equal(reason(game), 'mismatch');
  });

  it('when it replays an old draw with a new secret', () => {
    const game = table('ana');
    game.play();
    const old = game.state.draw!;
    cut(game);
    assert.equal(reason(game), undefined);
    game.bet();
    game.set({ ...game.state, shoeSecret: 'a'.repeat(64), draw: { ...old, commit: hashText('a'.repeat(64)) } });
    assert.equal(reason(game), 'commitment');
  });

  it('when it changes its commitment or adds a contributor after seeing the seeds', () => {
    const seed = 'e'.repeat(64);
    for (const change of [
      (draw: ShoeDraw) => ({ ...draw, commit: hashText('x') }),
      (draw: ShoeDraw) => ({ ...draw, contributors: { ...draw.contributors, puppet: hashText(seed) }, seeds: { ...draw.seeds, puppet: seed } }),
    ]) {
      const game = table('ana');
      game.bet();
      game.tamper = (state) => (state.draw && !isDrawPending(state.draw) ? { ...state, draw: change(state.draw) } : state);
      game.set(dealInitialCards(game.state));
      assert.equal(reason(game), 'commitment');
    }
  });

  it('when it leaves a guest out of the draw', () => {
    const game = table('ana', 'zoe');
    game.bet();
    game.state = { ...game.state, seedCommits: { zoe: game.state.seedCommits!.zoe } };
    game.set(dealInitialCards(game.state));
    assert.equal(reason(game), 'excluded');
  });

  it('when it unlists a registered seed before the draw', () => {
    expect(table('ana'), 'excluded')((state) => ({ ...state, seedCommits: {} }));
  });

  it('when it never lists the seed but accepts a bet and deals', () => {
    for (const puppet of [false, true]) {
      const game = new Table();
      game.tamper = (state) => ({ ...state, seedCommits: undefined });
      game.seat('host');
      game.join('ana');
      game.bet();
      game.state = { ...game.state, seedCommits: puppet ? { host: hashText('f'.repeat(64)) } : {} };
      game.set(dealInitialCards(game.state));
      assert.equal(reason(game), 'excluded');
    }
  });

  it('when it deals a new shoe without a draw or without positions', () => {
    for (const strip of [false, true]) {
      const game = table('ana');
      game.play();
      cut(game);
      game.bet();
      const { seedCommits } = game.state;
      if (strip) game.tamper = (state) => JSON.parse(JSON.stringify(state, (key, value: unknown) => (key === 'n' ? undefined : value))) as GameState;
      assert.equal(reason(game), undefined);
      game.set({ ...dealInitialCards({ ...game.state, seedCommits: {} }), seedCommits });
      assert.ok(['excluded', 'rules'].includes(reason(game)!));
    }
  });

  it('when it hides or falsifies the proof', () => {
    for (const revealedShoe of [undefined, { drawId: 'other', secret: 'a'.repeat(64) }]) {
      const game = table('ana');
      game.play();
      game.tamper = (state) => ({ ...state, revealedShoe });
      cut(game);
      assert.equal(reason(game), 'unrevealed');
    }
  });

  /** End the shoe the way the engine does, whether or not it is due. */
  const newShoe = (state: GameState): GameState => ({
    ...state, deck: createDeck(), shoeNumber: state.shoeNumber! + 1, draw: undefined, shoeSecret: undefined, cutRequested: undefined,
    revealedShoe: { drawId: state.draw!.id, secret: state.shoeSecret! },
  });

  it('when it ends a shoe unused, too soon, or in the middle of a round', () => {
    const unused = table('ana');
    unused.bet();
    unused.set(dealInitialCards(unused.state));
    expect(unused, 'rules')(newShoe);
    const soon = table('ana');
    while (soon.state.deck.length > 150 || soon.state.phase !== 'betting') { soon.play(); soon.next(); }
    expect(soon, 'rules')(newShoe);
    expect(playing(), 'rules')(newShoe);
  });

  it('when it ignores or drops a request to end the shoe', () => {
    for (const change of [
      (state: GameState) => ({ ...state, cutRequested: undefined }),
      (state: GameState) => ({ ...startNewRound({ ...state, cutRequested: undefined }), cutRequested: true }),
    ]) {
      const game = table('ana');
      game.play();
      game.set(requestCut(game.state));
      expect(game, 'rules')(change);
    }
  });

  it('when it changes the amount of a bet', () => {
    const game = table('ana');
    game.note('ana', 'bet', 10);
    expect(game, 'rules')((state) => {
      const { ana } = state.players;
      return { ...state, players: { ...state.players, ana: { ...ana, ready: true, balance: ana.balance - 90_000, hands: [{ ...ana.hands[0], bet: 90_000 }] } } };
    });
  });

  it('when it applies an old request to another hand', () => {
    const game = playing();
    while (activePlayerId(game.state) !== 'ana') game.act(activePlayerId(game.state)!, 'stand');
    game.note('ana', 'hit');
    game.act('ana', 'stand');
    game.finish();
    do { game.next(); game.deal(); game.set(finishOpening(game.state));
      while (activePlayerId(game.state) === 'host') game.act('host', 'stand');
      if (activePlayerId(game.state) !== 'ana') { game.set(flipDealerHoleCard(game.state)); while (shouldDealerHit(game.state)) game.set(dealerHitOne(game.state)); game.set(resolveResults(finalizeDealerHand(game.state))); }
    } while (activePlayerId(game.state) !== 'ana');
    expect(game, 'rules')((state) => playerHit(state, 'ana'));
  });

  it('when the first state already contains a bet for the guest', () => {
    const game = new Table();
    game.tamper = (state) => { const ana = state.players.ana; return { ...state, players: { ...state.players, ana: { ...ana, ready: true, balance: 0, hands: [{ ...ana.hands[0], bet: ana.balance }] } } }; };
    game.seat('host');
    game.join('ana');
    assert.equal(reason(game), 'rules');
  });

  it('when a forged state makes the engine throw', () => {
    const game = playing();
    const [ace] = createDeck().filter((card) => card.rank === 'A');
    while (activePlayerId(game.state) !== 'ana') game.act(activePlayerId(game.state)!, 'stand');
    const auditor = new ShoeAuditor();
    const { ana } = game.state.players;
    const base = { ...sanitizeStateForBroadcast(game.state), players: { ana: { ...ana, hands: [{ ...ana.hands[0], cards: [{ ...ace, n: 1 }, { ...ace, n: 2 }] }] } } };
    auditor.observe(base, 'zoe');
    const { report } = auditor.observe({ ...base, players: { ana: { ...base.players.ana, balance: 0,
      hands: [{ ...base.players.ana.hands[0], cards: [...base.players.ana.hands[0].cards, { ...ace, n: 311 }] }] } } }, 'zoe');
    assert.equal(report.failure?.reason, 'rules');
  });

  it('with a warning when it takes the seat away or returns it with another balance', () => {
    const kicked = table('ana', 'zoe');
    kicked.set(removeSeat(kicked.state, 'ana'));
    assert.equal(kicked.report('ana').seatChanged, true);
    assert.equal(kicked.report('zoe').seatChanged, false);

    for (const [change, declared] of [[0, 100_000], [0, 55], [-10, 100_000]]) {
      const game = table('ana');
      const { auditor } = game.guests.get('ana')!;
      auditor.noteLeave();
      game.set(removeSeat(game.state, 'ana'));
      auditor.noteJoin(declared);
      game.seat('ana');
      game.state.players.ana.balance += change;
      game.sync();
      assert.equal(game.report('ana').seatChanged, change !== 0);
      assert.equal(game.report('ana').failure, undefined);
    }
  });

  it('when it burns cards through the discards', () => {
    expect(playing(), 'rules')((state) => ({ ...state, discards: [drawTop(state)] }));
  });

  it('when it skips a card', () => {
    expect(playing(), 'rules')((state) => { drawTop(state); return playerHit(state, activePlayerId(state)!); });
  });

  it('when it changes or moves a card that was already dealt', () => {
    expect(playing(), 'rules')((state) => { state.players.ana.hands[0].cards[0].suit = state.players.ana.hands[0].cards[0].suit === 'clubs' ? 'hearts' : 'clubs'; return state; });
    expect(playing(), 'rules')((state) => {
      const [mine] = state.players.ana.hands[0].cards;
      state.players.ana.hands[0].cards[0] = state.dealer.cards[0];
      state.dealer.cards[0] = mine;
      return state;
    });
  });

  it('when it swaps opening cards, even with a stale discard as cover', () => {
    const game = table('ana');
    game.play();
    const [stale] = game.state.dealer.cards;
    game.next();
    game.bet();
    expect(game, 'rules')((state) => {
      const dealt = dealInitialCards(state);
      const [mine] = dealt.players.ana.hands[0].cards;
      dealt.players.ana.hands[0].cards[0] = dealt.dealer.cards[0];
      dealt.dealer.cards[0] = mine;
      return { ...dealt, discards: [stale] };
    });
  });

  it('when it reorders the seats between rounds', () => {
    const game = table('ana');
    game.play();
    game.next();
    expect(game, 'rules')((state) => ({ ...state, players: { ana: state.players.ana, host: state.players.host } }));
  });

  it('when it gives a card or a move to someone who did not ask for it', () => {
    const out = playing();
    out.players(() => 0.9);
    if (out.state.players.ana.hands[0].busted) return;
    expect(out, 'rules')((state) => { state.players.ana.hands[0].cards.push(drawTop(state)); return state; });
    const forged = playing();
    while (activePlayerId(forged.state) !== 'ana') forged.act(activePlayerId(forged.state)!, 'stand');
    expect(forged, 'rules')((state) => playerHit(state, 'ana'));
  });

  it('when the dealer hides its hole card, stops early or draws too much', () => {
    const dealerTurn = (hit: boolean) => {
      for (;;) {
        const game = playing();
        while (activePlayerId(game.state)) game.act(activePlayerId(game.state)!, 'stand');
        game.set(flipDealerHoleCard(game.state));
        if (shouldDealerHit(game.state) === hit) return game;
      }
    };
    expect(dealerTurn(true), 'rules')((state) => ({ ...state, phase: 'results' }));
    expect(dealerTurn(false), 'rules')((state) => { state.dealer.cards.push(drawTop(state)); return state; });
    expect(dealerTurn(false), 'rules')((state) => {
      const settled = resolveResults(finalizeDealerHand(state));
      settled.dealer.cards[1].faceUp = false;
      return settled;
    });
  });

  it('when it hides a dealer blackjack at the peek', () => {
    for (;;) {
      const game = table('ana');
      game.deal();
      if (finishOpening(game.state).phase !== 'dealer-turn' || Object.values(game.state.players).some((p) => p.hands[0].blackjack)) continue;
      game.set({ ...game.state, openingPending: false });
      while (activePlayerId(game.state)) game.act(activePlayerId(game.state)!, 'stand');
      assert.equal(reason(game), undefined);
      game.set(flipDealerHoleCard(game.state));
      assert.equal(reason(game), 'rules');
      return;
    }
  });

  it('when it underpays, takes chips or places a bet for a guest', () => {
    const game = playing();
    game.players(() => 0.9);
    game.set(flipDealerHoleCard(game.state));
    while (shouldDealerHit(game.state)) game.set(dealerHitOne(game.state));
    expect(game, 'rules')((state) => { const settled = resolveResults(finalizeDealerHand(state)); settled.players.ana.balance -= 1; return settled; });
    expect(table('ana'), 'rules')((state) => { state.players.ana.balance -= 1; return state; });
    expect(table('ana'), 'rules')((state) => {
      const { ana } = state.players;
      return { ...state, players: { ...state.players, ana: { ...ana, ready: true, balance: ana.balance - 50, hands: [{ ...ana.hands[0], bet: 50 }] } } };
    });
  });
});
