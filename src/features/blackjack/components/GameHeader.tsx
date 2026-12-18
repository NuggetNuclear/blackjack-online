'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import AutoplayPanel from '@/features/blackjack/components/AutoplayPanel';
import CasinoBrand from '@/features/blackjack/components/CasinoBrand';
import LanguageToggle from '@/features/blackjack/components/LanguageToggle';
import { IconCrown, IconExit, IconEye, IconGear, IconLink } from '@/features/blackjack/components/Icons';
import type { AutoplayConfig } from '@/features/blackjack/types/autoplay';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { useIsMobile } from '@/shared/hooks/useIsMobile';
import { formatCurrency } from '@/shared/lib/format';

import { options, type PresentationProps } from '../lib/presentation';

const BOTTOM_OFFSET_OPTIONS = [0, 16, 32] as const;

interface GameHeaderProps extends PresentationProps {
  roomCode: string;
  copied: boolean;
  isSpectator: boolean;
  balance: number;
  leaderName: string;
  autoplay: AutoplayConfig;
  onAutoplayChange: (cfg: AutoplayConfig) => void;
  bottomOffsetIndex: number;
  setBottomOffsetIndex: (i: number) => void;
  onCopyLink: () => void;
  onSwitchToSpectator: () => void;
  onExitRoom: () => void;
  historySlot?: ReactNode;
}

/** Pulses the balance whenever it changes, so wins and bets register at a glance. */
function useFlashOnChange(value: number) {
  const [flashKey, setFlashKey] = useState(0);
  const previous = useRef(value);
  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    const id = window.setTimeout(() => setFlashKey((key) => key + 1), 0);
    return () => window.clearTimeout(id);
  }, [value]);
  return flashKey;
}

export default function GameHeader({
  roomCode,
  copied,
  isSpectator,
  balance,
  leaderName,
  autoplay,
  onAutoplayChange,
  preferences,
  toggle,
  bottomOffsetIndex,
  setBottomOffsetIndex,
  onCopyLink,
  onSwitchToSpectator,
  onExitRoom,
  historySlot,
}: GameHeaderProps) {
  const isMobile = useIsMobile();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { t, language, setLanguage } = useLanguage();
  const bottomOffsetLabels = [t.header.edgeOff, t.header.edgeMid, t.header.edgeHigh] as const;
  const toggleLanguage = () => setLanguage(language === 'en' ? 'es' : 'en');
  const flashKey = useFlashOnChange(balance);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen]);

  return (
    <header className="hud">
      <div className="hud__group">
        <CasinoBrand compact />
        {roomCode && !isMobile && (
          <button type="button" onClick={onCopyLink} className="hud-pill hud-pill--room" title={t.entry.copyLink}>
            <IconLink width={14} height={14} />
            {copied ? t.header.copied : <>{t.header.room} <strong>{roomCode}</strong></>}
          </button>
        )}
        {!isMobile && (
          <span className="hud-pill">
            <IconCrown width={14} height={14} className="text-[var(--brass-300)]" />
            <strong className="max-w-[120px] truncate">{leaderName}</strong>
          </span>
        )}
        {isSpectator && <span className="hud-pill hud-pill--warn">{t.header.spectating}</span>}
      </div>

      <div className="hud__group hud__group--end">
        {!isSpectator && (
          <div key={flashKey} className={`hud-balance${flashKey > 0 ? ' hud-balance--flash' : ''}`} aria-live="polite">
            <span className="hud-balance__chip" aria-hidden="true" />
            <span>
              <span className="hud-balance__label">{t.common.balance}</span>
              <span className="hud-balance__value">{formatCurrency(balance)}</span>
            </span>
          </div>
        )}

        {historySlot}
        {!isSpectator && <AutoplayPanel config={autoplay} onChange={onAutoplayChange} compact={isMobile} />}

        {!isMobile && !isSpectator && (
          <button type="button" onClick={onSwitchToSpectator} className="hud-btn" title={t.header.spectate}>
            <IconEye />
            <span className="hidden lg:inline">{t.header.spectate}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSettingsOpen((open) => !open)}
          className={`hud-btn hud-btn--icon${settingsOpen ? ' hud-btn--on' : ''}`}
          aria-label={t.header.settings}
          title={t.header.settings}
          aria-expanded={settingsOpen}
        >
          <IconGear />
        </button>

        {!isMobile && (
          <button type="button" onClick={onExitRoom} className="hud-btn hud-btn--danger" title={t.header.exit}>
            <IconExit />
            <span className="hidden lg:inline">{t.header.exit}</span>
          </button>
        )}
      </div>

      {settingsOpen && (
        <>
          <div className="fixed inset-0 z-[65] bg-black/45" aria-hidden="true" onClick={() => setSettingsOpen(false)} />
          <dialog
            open
            aria-label={t.header.settings}
            className="panel-surface fixed left-auto right-2 m-0 max-w-none top-[60px] z-[70] w-[min(94vw,300px)] max-h-[calc(var(--app-height,100dvh)-5rem)] overflow-y-auto animate-fade-in p-4"
          >
            <div className="mb-3 flex items-center justify-between gap-3 border-b border-white/10 pb-3">
              <span className="sheet-title">{t.header.settings}</span>
              <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-white/65">
                <IconCrown width={13} height={13} className="shrink-0 text-[var(--brass-300)]" />
                <strong className="truncate text-white">{leaderName}</strong>
              </span>
            </div>

            <div className="space-y-4">
              {roomCode && isMobile && (
                <button type="button" onClick={onCopyLink} className="hud-btn w-full justify-between">
                  <span className="flex items-center gap-2"><IconLink />{t.header.room}</span>
                  <strong className="tracking-[0.12em] text-[var(--brass-100)]">{copied ? t.header.copied : roomCode}</strong>
                </button>
              )}

              <div className="media-options">
                {options.map(key => (
                  <button key={key} type="button" role="switch"
                    aria-checked={preferences[key]}
                    disabled={!preferences.sound && key !== 'sound' && key !== 'film'}
                    onClick={() => toggle(key)}>
                    {t.header[key]}
                    <span className="switch" aria-hidden />
                  </button>
                ))}
              </div>
              <div className="flex min-h-[40px] items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-white/90">EN / ES</span>
                <LanguageToggle language={language} onToggle={toggleLanguage} className="hud-btn" />
              </div>

              <div>
                <span className="mb-2 block text-[13px] font-semibold text-white/90">{t.header.edgeOffset}</span>
                <div className="seg grid-cols-3">
                  {BOTTOM_OFFSET_OPTIONS.map((offset, index) => (
                    <button
                      key={offset}
                      type="button"
                      aria-pressed={index === bottomOffsetIndex}
                      onClick={() => setBottomOffsetIndex(index)}
                    >
                      {bottomOffsetLabels[index]}
                    </button>
                  ))}
                </div>
              </div>

              {isMobile && (
                <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-4">
                  {!isSpectator && (
                    <button
                      type="button"
                      onClick={() => { setSettingsOpen(false); onSwitchToSpectator(); }}
                      className="hud-btn"
                    >
                      <IconEye />{t.header.spectate}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => { setSettingsOpen(false); onExitRoom(); }}
                    className={`hud-btn hud-btn--danger${isSpectator ? ' col-span-2' : ''}`}
                  >
                    <IconExit />{t.header.exit}
                  </button>
                </div>
              )}
            </div>
          </dialog>
        </>
      )}
    </header>
  );
}
