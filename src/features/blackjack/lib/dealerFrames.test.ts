import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyHand, createInitialGameState, dealInitialCards, flipDealerHoleCard, playerSplit, playerStand } from './blackjack.ts';
import { mouthFrames, newCards } from './dealerFrames.ts';

describe('dealer animation', () => {
  const game = createInitialGameState();
  game.players.me = {
    id: 'me', name: 'Gabo', ready: true, balance: 995, activeHandIndex: 0,
    hands: [{ ...createEmptyHand(), bet: 5 }],
  };
  const dealt = dealInitialCards(game);

  it('alternates the opening cards across the round number change', () => {
    assert.deepEqual(newCards(game, dealt), [
      { player: 'me', hand: 0, card: 0 }, { hand: 0, card: 0 },
      { player: 'me', hand: 0, card: 1 }, { hand: 0, card: 1 },
    ]);
  });

  it('does not deal again on reconnect, repeated sync or hole card reveal', () => {
    assert.deepEqual(newCards(undefined, dealt), []);
    assert.deepEqual(newCards(dealt, structuredClone(dealt)), []);
    const done = structuredClone(dealt);
    done.openingPending = false;
    done.players.me.hands[0].stood = true;
    const revealed = flipDealerHoleCard(done);
    assert.equal(revealed.phase, 'dealer-turn');
    assert.deepEqual(newCards(done, revealed), []);
  });

  it('only animates the fresh cards when splitting a pair', () => {
    const pair = structuredClone(dealt);
    pair.openingPending = false;
    pair.dealer.cards[0].rank = '6';
    pair.players.me.hands = [{ ...createEmptyHand(), bet: 5, cards: [
      { rank: '8', suit: 'clubs', faceUp: true }, { rank: '8', suit: 'spades', faceUp: true },
    ] }];
    const split = playerSplit(pair, 'me');
    assert.deepEqual(newCards(pair, split), [{ player: 'me', hand: 0, card: 1 }]);
    assert.deepEqual(newCards(split, playerStand(split, 'me')), [{ player: 'me', hand: 1, card: 1 }]);
  });

  it('uses rounded, wide and open drawings for accented speech', () => {
    assert.deepEqual(mouthFrames('¡Oí a!'), ['closed', 'round', 'wide', 'closed', 'open', 'closed', 'closed']);
  });
});
