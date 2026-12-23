import { activePlayerId, handValue, type GameState, type PlayerState } from './blackjack.ts';

// The dealer only reacts to public cards and the local player's actions.
// In particular, never read the rank or value of the hole card here.
export function dealerCue(game: GameState, player: PlayerState | undefined, bet: number) {
  const hands = player?.hands ?? [];
  const hand = hands[player?.activeHandIndex ?? 0] ?? hands.at(-1);
  if (game.phase === 'betting') return player?.ready || bet > 0 ? 'ready' : 'invite';
  if (game.phase === 'results') {
    if (!hands.some(h => h.result)) return game.dealer.busted ? 'bust' : 'finish';
    const wins = hands.some(h => h.result === 'win' || h.result === 'blackjack');
    const losses = hands.some(h => h.result === 'lose');
    if (wins && losses) return 'mixed';
    if (hands.some(h => h.result === 'blackjack')) return 'blackjack';
    if (wins) return game.dealer.busted ? 'bust' : 'beaten';
    if (losses) return hands.every(h => h.surrendered) ? 'fold' : 'laugh';
    return 'tie';
  }
  if (game.phase === 'dealer-turn') {
    if (game.dealer.busted) return 'bust';
    return game.dealer.cards.length > 2 ? 'draw' : 'reveal';
  }
  if (!hand?.cards.length) return 'watch';
  if (hand.busted) return 'over';
  if (hand.blackjack) return 'blackjack';
  if (hand.surrendered) return 'fold';
  if (hand.doubled) return 'double';
  if (hand.stood) return handValue(hand.cards) === 21 ? 'twentyOne' : 'stand';
  if (hand.cards.length > 2) return 'hit';
  if (hands.length > 1) return 'split';
  if (hand.insuranceDecided) return hand.insuranceBet ? 'insured' : 'declined';
  return activePlayerId(game) === player?.id ? 'turn' : 'watch';
}
