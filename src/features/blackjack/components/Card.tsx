'use client';

import { memo, useLayoutEffect, useRef } from 'react';
import { type Card as CardType, suitSymbol, suitColor } from '@/features/blackjack/lib/blackjack';

interface CardProps {
  card: CardType;
  index?: number;
  animated?: boolean;
  animationType?: 'slide' | 'drop';
}

const COURT_RANKS = new Set(['J', 'Q', 'K']);

function Card({ card, index = 0, animated = true, animationType = 'slide' }: CardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const animatedOnceRef = useRef(false);

  useLayoutEffect(() => {
    const element = cardRef.current;
    if (!animated || !element || animatedOnceRef.current) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (typeof element.animate !== 'function') return;
    animatedOnceRef.current = true;

    if (animationType === 'drop') {
      const drop = element.animate([
        { transform: 'translateY(-26px) scale(1.12) rotate(-3deg)', opacity: 0.6 },
        { transform: 'translateY(0) scale(1) rotate(0)', opacity: 1 },
      ], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
      return () => drop.cancel();
    }

    // Deal from the shoe: measure the exact vector between shoe and resting slot.
    const shoe = document.getElementById('card-shoe');
    if (!shoe) return;
    const from = shoe.getBoundingClientRect();
    const to = element.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);

    const deal = element.animate([
      { transform: `translate(${dx}px, ${dy}px) rotate(24deg) scale(0.55)`, opacity: 0 },
      { opacity: 1, offset: 0.15 },
      { transform: 'translate(0, 0) rotate(-1.5deg) scale(1.03)', offset: 0.85 },
      { transform: 'translate(0, 0) rotate(0deg) scale(1)', opacity: 1 },
    ], {
      duration: 420,
      delay: index * 90,
      easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
      fill: 'both',
    });
    return () => deal.cancel();
  }, [animated, index, animationType]);

  if (!card.faceUp) {
    return <div ref={cardRef} className="pcard pcard--back" style={{ zIndex: index }} />;
  }

  const symbol = suitSymbol(card.suit);
  const tone = suitColor(card.suit) === '#ef4444' ? 'pcard--red' : 'pcard--black';
  const isCourt = COURT_RANKS.has(card.rank);
  const isAce = card.rank === 'A';

  return (
    <div
      ref={cardRef}
      className={`pcard pcard--face ${tone}`}
      style={{ zIndex: index }}
    >
      <span className="sr-only">{card.rank}{symbol}</span>
      <span className="pcard__corner pcard__corner--tl" aria-hidden="true">{card.rank}<span>{symbol}</span></span>
      {isCourt ? (
        <span className="pcard__pip pcard__pip--court" aria-hidden="true">{card.rank}<small>{symbol}</small></span>
      ) : (
        <span className={`pcard__pip${isAce ? ' pcard__pip--ace' : ''}`} aria-hidden="true">{symbol}</span>
      )}
      <span className="pcard__corner pcard__corner--br" aria-hidden="true">{card.rank}<span>{symbol}</span></span>
    </div>
  );
}

export default memo(Card);
