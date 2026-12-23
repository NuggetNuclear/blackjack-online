import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyHand, createInitialGameState } from './blackjack.ts';
import { dealerCue } from './dealerCue.ts';

describe('cat dealer', () => {
  const hand = { ...createEmptyHand(), bet: 5, cards: [
    { rank: '8', suit: 'clubs', faceUp: true } as const,
    { rank: 'J', suit: 'hearts', faceUp: true } as const,
  ] };
  const player = { id: 'me', name: 'Gabo', hands: [hand], activeHandIndex: 0, ready: false, balance: 995 };
  const game = createInitialGameState();
  const playing = { ...game, players: { me: player }, phase: 'playing' as const };

  it('reacts to the bet before dealing', () => {
    assert.equal(dealerCue(game, player, 0), 'invite');
    assert.equal(dealerCue(game, player, 5), 'ready');
  });

  it('never hints at a hidden blackjack', () => {
    for (const rank of ['2', 'K'] as const) {
      const dealer = { ...hand, cards: [
        { rank: 'A', suit: 'clubs', faceUp: true } as const,
        { rank, suit: 'hearts', faceUp: false } as const,
      ] };
      assert.equal(dealerCue({ ...playing, dealer }, player, 0), 'turn');
    }
  });

  it('reacts when the active index advances past a completed hand', () => {
    const done = { ...player, activeHandIndex: 1 };
    assert.equal(dealerCue(playing, { ...done, hands: [{ ...hand, stood: true }] }, 0), 'stand');
    assert.equal(dealerCue(playing, { ...done, hands: [{ ...hand, doubled: true, stood: true }] }, 0), 'double');
    assert.equal(dealerCue(playing, { ...done, hands: [{ ...hand, busted: true }] }, 0), 'over');
    assert.equal(dealerCue(playing, { ...player, hands: [{ ...hand, cards: [...hand.cards, hand.cards[0]] }] }, 0), 'hit');
  });

  it('knows the difference between taking insurance, declining and hitting 21', () => {
    const insured = { ...hand, insuranceDecided: true, insuranceBet: 2 };
    assert.equal(dealerCue(playing, { ...player, hands: [insured] }, 0), 'insured');
    assert.equal(dealerCue(playing, { ...player, hands: [{ ...insured, insuranceBet: 0 }] }, 0), 'declined');
    const twentyOne = { ...insured, stood: true, cards: [...hand.cards, { ...hand.cards[0], rank: '3' as const }] };
    assert.equal(dealerCue(playing, { ...player, hands: [twentyOne] }, 0), 'twentyOne');
  });

  it('distinguishes split outcomes and spectators', () => {
    const results = { ...game, phase: 'results' as const };
    const win = { ...hand, result: 'win' as const };
    const lose = { ...hand, result: 'lose' as const };
    assert.equal(dealerCue(results, { ...player, hands: [win, lose] }, 0), 'mixed');
    assert.equal(dealerCue(results, { ...player, hands: [win] }, 0), 'beaten');
    assert.equal(dealerCue(results, { ...player, hands: [lose] }, 0), 'laugh');
    assert.equal(dealerCue(results, undefined, 0), 'finish');
  });
});
