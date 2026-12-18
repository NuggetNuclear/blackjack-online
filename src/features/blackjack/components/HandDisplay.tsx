'use client';

import { memo } from 'react';
import CardComponent from './Card';
import { ChipStack } from './Chip';
import { Hand, handValue } from '@/features/blackjack/lib/blackjack';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { formatCurrency } from '@/shared/lib/format';

type HandResult = 'win' | 'lose' | 'push' | 'blackjack';

interface HandDisplayProps {
  hand: Hand;
  label?: string;
  isDealer?: boolean;
  result?: HandResult;
  payout?: number;
  showValue?: boolean;
  small?: boolean;
  active?: boolean;
  peer?: boolean;
  /** Draw the betting circle even before chips are placed. */
  showSpot?: boolean;
  /** Skip the chip pile entirely (compact peer seats show the wager in text). */
  hideChips?: boolean;
}

function HandDisplay({
  hand,
  label,
  isDealer = false,
  result,
  payout,
  showValue = true,
  small = false,
  active = false,
  peer = false,
  showSpot = false,
  hideChips = false,
}: HandDisplayProps) {
  const { t } = useLanguage();
  const visibleCards = hand.cards.filter((c) => c.faceUp);
  const value = handValue(visibleCards);
  const hasFaceDown = hand.cards.some((c) => !c.faceUp);
  const shouldShowValue = hand.cards.length > 0 && (isDealer || showValue);

  const resultLabels: Record<HandResult, string> = {
    win: t.results.win,
    lose: t.results.lose,
    push: t.results.push,
    blackjack: t.results.blackjack,
  };

  let valueTone = '';
  let valueTag = '';
  if (!hasFaceDown && hand.busted) {
    valueTone = ' hand-value--bust';
    valueTag = t.results.bust;
  } else if (!hasFaceDown && hand.blackjack) {
    valueTone = ' hand-value--bj';
    valueTag = t.results.bj;
  } else if (!hasFaceDown && value === 21) {
    valueTone = ' hand-value--21';
  }

  const classes = ['hand'];
  if (small) classes.push('hand--sm');
  if (isDealer) classes.push('hand--dealer');
  if (active) classes.push('hand--active');
  if (peer) classes.push('hand--peer');
  if (result === 'lose') classes.push('hand--lost');

  const showChips = !isDealer && !hideChips && (hand.bet > 0 || showSpot);
  const net = payout !== undefined && result && result !== 'lose' ? payout - hand.bet : 0;

  return (
    <div className={classes.join(' ')}>
      {(label || shouldShowValue || result) && (
        <div className="hand__head">
          {label && <span className="hand__label">{label}</span>}
          {shouldShowValue && (
            <span className={`hand-value${valueTone}`}>
              {hand.blackjack && !hasFaceDown ? valueTag : value}
              {valueTag && !hand.blackjack && <span className="hand-value__tag">{valueTag}</span>}
            </span>
          )}
          {result && (
            <output className={`hand-outcome hand-outcome--${result}`}>
              {resultLabels[result]}
              {net > 0 && <span className="hand-outcome__amount">+{formatCurrency(net)}</span>}
            </output>
          )}
        </div>
      )}

      <div className="hand__cards">
        {hand.cards.map((card, i) => (
          <CardComponent
            key={`${card.rank}-${card.suit}-${i}`}
            card={card}
            index={i}
          />
        ))}
        {hand.cards.length === 0 && <div className="hand-slot" />}
      </div>

      {showChips && <ChipStack total={hand.bet} small={small} />}
    </div>
  );
}

export default memo(HandDisplay);
