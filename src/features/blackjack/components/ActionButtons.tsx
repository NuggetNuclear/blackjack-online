'use client';

import { useState, useCallback, useEffect } from 'react';
import { sounds } from '@/features/blackjack/lib/sounds';
import { useLanguage } from '@/shared/i18n/useLanguage';

interface ActionButtonsProps {
  onHit: () => void;
  onStand: () => void;
  onDoubleDown: () => void;
  canDoubleDown: boolean;
  disabled: boolean;
  onSurrender?: () => void;
  canSurrender?: boolean;
  onSplit?: () => void;
  canSplit?: boolean;
}

/** Keyboard shortcuts for desktop players: H, S, D, P (split), R (surrender). */
const SHORTCUTS: Record<string, 'hit' | 'stand' | 'double' | 'split' | 'surrender'> = {
  h: 'hit', s: 'stand', d: 'double', p: 'split', r: 'surrender',
};

export default function ActionButtons({
  onHit,
  onStand,
  onDoubleDown,
  canDoubleDown,
  disabled,
  onSurrender,
  canSurrender,
  onSplit,
  canSplit,
}: ActionButtonsProps) {
  const { t } = useLanguage();
  const [locked, setLocked] = useState(false);

  const triggerAction = useCallback(
    (actionFn: () => void) => {
      if (disabled || locked) return;
      setLocked(true);
      actionFn();
      setTimeout(() => setLocked(false), 350);
    },
    [disabled, locked]
  );

  const isActionBlocked = disabled || locked;
  const doubleDisabled = isActionBlocked || !canDoubleDown;
  const showSplit = !!(canSplit && onSplit);
  const showSurrender = !!(canSurrender && onSurrender);

  const hit = useCallback(() => triggerAction(() => { sounds.hit(); onHit(); }), [triggerAction, onHit]);
  const stand = useCallback(() => triggerAction(() => { sounds.stand(); onStand(); }), [triggerAction, onStand]);
  const double = useCallback(() => { if (!doubleDisabled) triggerAction(() => { sounds.hit(); onDoubleDown(); }); }, [doubleDisabled, triggerAction, onDoubleDown]);
  const split = useCallback(() => { if (showSplit && onSplit) triggerAction(() => { sounds.hit(); onSplit(); }); }, [showSplit, triggerAction, onSplit]);
  const surrender = useCallback(() => { if (showSurrender && onSurrender) triggerAction(() => { sounds.stand(); onSurrender(); }); }, [showSurrender, triggerAction, onSurrender]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, dialog')) return;
      const action = SHORTCUTS[event.key.toLowerCase()];
      if (!action) return;
      event.preventDefault();
      ({ hit, stand, double, split, surrender })[action]();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [hit, stand, double, split, surrender]);

  return (
    <div className="actions animate-fade-in">
      <div className="actions__main">
        <button type="button" onClick={hit} disabled={isActionBlocked} className="cbtn cbtn--hit" aria-keyshortcuts="H">
          <span className="cbtn__glyph" aria-hidden="true">＋</span>
          {t.common.hit}
        </button>
        <button type="button" onClick={stand} disabled={isActionBlocked} className="cbtn cbtn--stand" aria-keyshortcuts="S">
          <span className="cbtn__glyph" aria-hidden="true">✋</span>
          {t.common.stand}
        </button>
      </div>
      <div className="actions__extra">
        <button type="button" onClick={double} disabled={doubleDisabled} className="cbtn cbtn--double" aria-keyshortcuts="D">
          <span className="cbtn__glyph" aria-hidden="true">×2</span>
          {t.common.double}
        </button>
        {showSplit && (
          <button type="button" onClick={split} disabled={isActionBlocked} className="cbtn cbtn--split" aria-keyshortcuts="P">
            <span className="cbtn__glyph" aria-hidden="true">⇆</span>
            {t.common.split}
          </button>
        )}
        {showSurrender && (
          <button type="button" onClick={surrender} disabled={isActionBlocked} className="cbtn cbtn--surrender" aria-keyshortcuts="R">
            <span className="cbtn__glyph" aria-hidden="true">⚑</span>
            {t.common.surrender}
          </button>
        )}
      </div>
    </div>
  );
}
