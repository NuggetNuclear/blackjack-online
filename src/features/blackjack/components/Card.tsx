'use client';

import { memo } from 'react';
import { type Card as CardType, suitSymbol } from '@/features/blackjack/lib/blackjack';

// Each pip is positioned in a 100 × 140 card. Lower pips face the other player.
const corners = [[35, 31], [65, 31], [35, 109], [65, 109]];
const six = [...corners, [32, 70], [68, 70]];
const eight = [...corners, [32, 56], [68, 56], [32, 84], [68, 84]];
const pips: Record<number, number[][]> = {
  2: [[50, 34], [50, 106]],
  3: [[50, 29], [50, 70], [50, 111]],
  4: corners,
  5: [...corners, [50, 70]],
  6: six,
  7: [...six, [50, 49]],
  8: [...six, [50, 49], [50, 91]],
  9: [...eight, [50, 70]],
  10: [...eight, [50, 42], [50, 98]],
};

function Card({ card, index = 0 }: { card: CardType; index?: number }) {
  if (!card.faceUp) {
    return <div className="pcard pcard--back" style={{ zIndex: index }} />;
  }

  const { rank, suit } = card;
  const symbol = suitSymbol(suit);
  const red = suit === 'diamonds' || suit === 'hearts';
  const spots = pips[Number(rank)];
  const corner = <>{rank}<span>{symbol}</span></>;
  return (
    <div className={`pcard pcard--face pcard--${red ? 'red' : 'black'}`} style={{ zIndex: index }}>
      <span className="sr-only">{rank}{symbol}</span>
      <span className="pcard__corner pcard__corner--tl" aria-hidden>{corner}</span>
      {spots ? (
        <svg viewBox="0 0 100 140" className="pcard__pips" aria-hidden>
          {spots.map(([x, y]) => (
            <text key={x + '-' + y} transform={`translate(${x} ${y}) rotate(${y > 70 ? 180 : 0})`}
              y="8" fontSize={spots.length <= 3 ? 34 : 22}>{symbol}</text>
          ))}
        </svg>
      ) : rank === 'A' && suit !== 'spades' ? (
        <span className="pcard__ace" aria-hidden>{symbol}</span>
      ) : (
        <span className="pcard__royal" data-rank={rank} aria-hidden />
      )}
      <span className="pcard__corner pcard__corner--br" aria-hidden>{corner}</span>
    </div>
  );
}

export default memo(Card);
