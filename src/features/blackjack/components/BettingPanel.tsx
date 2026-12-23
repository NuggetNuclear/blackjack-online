'use client';

import { useRef, useState } from 'react';
import Chip from './Chip';
import { sounds } from '@/features/blackjack/lib/sounds';
import { useLanguage } from '@/shared/i18n/useLanguage';

interface BettingPanelProps {
  balance: number;
  currentBet: number;
  onBetChange: (amount: number) => void;
  onConfirmBet: () => void;
  onAllIn: () => void;
  disabled?: boolean;
  /** Hard-disables betting once the countdown expires, before the host's phase change lands. */
  bettingTimeExpired: boolean;
}

const CHIP_VALUES = [5, 25, 100, 500, 5000];

export default function BettingPanel({
  balance,
  currentBet,
  onBetChange,
  onConfirmBet,
  onAllIn,
  disabled,
  bettingTimeExpired,
}: BettingPanelProps) {
  const { t } = useLanguage();
  const [clickLocked, setClickLocked] = useState(false);
  // Chips added this round, so "undo" can take back exactly the last one.
  const placed = useRef<number[]>([]);

  const isLocked = disabled || bettingTimeExpired || clickLocked;

  const lockBriefly = (fn: () => void) => {
    if (isLocked) return;
    setClickLocked(true);
    fn();
    setTimeout(() => setClickLocked(false), 350);
  };

  const addChip = (value: number) => {
    if (isLocked || currentBet + value > balance) return;
    sounds.chipPlace();
    if (currentBet === 0) placed.current = [];
    placed.current.push(value);
    onBetChange(currentBet + value);
  };

  const undo = () => {
    if (isLocked) return;
    sounds.undo();
    const last = placed.current.pop();
    onBetChange(last !== undefined && currentBet - last >= 0 ? currentBet - last : 0);
  };

  return (
    <div className={`bet-layout animate-fade-in${bettingTimeExpired ? ' opacity-50' : ''}`}>
      <fieldset className="chip-rail" aria-label={t.game.betting}>
        {CHIP_VALUES.map((value) => (
          <Chip
            key={value}
            value={value}
            onClick={() => addChip(value)}
            disabled={isLocked || currentBet + value > balance}
          />
        ))}
      </fieldset>

      <div className="bet-row">
        <button
          type="button"
          onClick={undo}
          disabled={isLocked || currentBet <= 0}
          className="cbtn cbtn--ghost cbtn--sm cbtn--square"
          aria-label={t.betting.undo}
          title={t.betting.undo}
        >
          <span className="cbtn__glyph" aria-hidden="true">↶</span>
        </button>
        <button
          type="button"
          onClick={() => { if (!isLocked) { sounds.clear(); onBetChange(0); } }}
          disabled={isLocked || currentBet <= 0}
          className="cbtn cbtn--ghost cbtn--sm"
        >
          {t.betting.clear}
        </button>
        <button
          type="button"
          onClick={() => lockBriefly(() => { sounds.allIn(); placed.current = []; onAllIn(); })}
          disabled={isLocked || balance <= 0}
          className="cbtn cbtn--danger cbtn--sm cbtn--fire"
        >
          {t.betting.allIn}
        </button>
        <button
          type="button"
          onClick={() => lockBriefly(onConfirmBet)}
          disabled={isLocked || currentBet <= 0 || currentBet > balance}
          className="cbtn cbtn--primary cbtn--grow"
        >
          {t.betting.deal}
        </button>
      </div>
    </div>
  );
}
