import { voiceCues } from './voiceCues.ts';

export type Cue = keyof typeof voiceCues;
export type Take = readonly [subtitle: string, start: number, length: number];

type Bag = { remaining: number[]; last: number };
export type Dialogue = {
  seed: number;
  bags: Partial<Record<Cue, Bag>>;
  event: string;
  index: number;
};

// A separate shuffle bag for each reaction. Keep the shuffle independent of
// card randomness and deterministic across React render retries.
export function selectTake(previous: Dialogue, cue: Cue, event: string): Dialogue {
  if (previous.event === event) return previous;
  const bag = previous.bags[cue];
  const remaining = bag?.remaining.length ? [...bag.remaining] : voiceCues[cue].map((_, i) => i);
  const seed = (Math.imul(previous.seed, 1664525) + 1013904223) >>> 0;
  const choices = remaining.filter(i => i !== bag?.last);
  const index = choices[Math.floor(seed / 4294967296 * choices.length)] ?? remaining[0];
  remaining.splice(remaining.indexOf(index), 1);
  return { seed, event, index, bags: { ...previous.bags, [cue]: { remaining, last: index } } };
}
