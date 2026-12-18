import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { selectTake, type Cue, type Dialogue } from './dialogue.ts';
import { voiceCues } from './voiceCues.ts';

describe('dealer dialogue', () => {
  const initial: Dialogue = { seed: 31415, bags: {}, event: '', index: -1 };
  it('plays every take before recycling, without a repeat across refills', () => {
    for (const cue of Object.keys(voiceCues) as Cue[]) {
      const bank = voiceCues[cue];
      for (const lang of ['es', 'en'] as const) {
        assert.ok(bank.length >= 4);
        assert.equal(new Set(bank.map(take => take[lang][0])).size, bank.length);
      }
      let state = initial;
      for (let cycle = 0; cycle < 8; cycle++) {
        const played = new Set<number>();
        for (let n = 0; n < bank.length; n++) {
          const next = selectTake(state, cue, [cue, cycle, n].join(':'));
          assert.notEqual(next.index, state.index);
          assert.ok(bank[next.index]);
          played.add(next.index);
          state = next;
        }
        assert.equal(played.size, bank.length);
      }
    }
  });

  it('does not reroll during a countdown or consume another situation’s lines', () => {
    const first = selectTake(initial, 'hit', 'playing:3');
    assert.equal(selectTake(first, 'hit', 'playing:3'), first);
    const laugh = selectTake(first, 'laugh', 'results');
    assert.equal(laugh.bags.hit, first.bags.hit);
    assert.notEqual(selectTake(laugh, 'hit', 'playing:4').index, first.index);
  });
});
