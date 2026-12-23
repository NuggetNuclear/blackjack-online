import type { GameState } from './blackjack';

export interface Draw {
  player?: string;
  hand: number;
  card: number;
}

// Compare positions, never ranks. Flipping the hole card, rotating a phone or
// reconnecting to an existing round must not trigger a second deal.
export function newCards(before: GameState | undefined, game: GameState): Draw[] {
  if (!before || game.phase === 'betting') return [];
  if (before.phase !== 'betting' && game.roundNumber !== before.roundNumber) return [];
  const draws: Draw[] = [];
  for (const [player, current] of Object.entries(game.players)) {
    const previous = before.players[player];
    if (!previous) continue;
    if (current.hands.length === previous.hands.length + 1) {
      // Existing cards move with their hands. Only new draws should fly.
      const first = previous.activeHandIndex;
      for (let hand = first; hand < current.hands.length; hand++) {
        const oldLength = hand <= first + 1 ? 1 : previous.hands[hand - 1].cards.length;
        for (let card = oldLength; card < current.hands[hand].cards.length; card++) {
          draws.push({ player, hand, card });
        }
      }
      continue;
    }
    current.hands.forEach((h, hand) => {
      for (let card = previous.hands[hand]?.cards.length ?? 0; card < h.cards.length; card++) {
        draws.push({ player, hand, card });
      }
    });
  }
  for (let card = before.dealer.cards.length; card < game.dealer.cards.length; card++) {
    draws.push({ hand: 0, card });
  }
  return before.phase === 'betting' ? draws.toSorted((a, b) => a.card - b.card) : draws;
}

// Letter groups drive discrete mouth drawings, with a short rest between words.
export function mouthFrames(line: string) {
  const frames = ['closed'];
  for (const letter of line.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')) {
    if ('bmp '.includes(letter)) frames.push('closed');
    else if ('ou'.includes(letter)) frames.push('round');
    else if ('ei'.includes(letter)) frames.push('wide');
    else if (letter === 'a') frames.push('open');
    else if (frames.at(-1) !== 'closed') frames.push('closed');
  }
  return [...frames, 'closed'];
}
