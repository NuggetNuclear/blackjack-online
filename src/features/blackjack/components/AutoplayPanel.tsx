'use client';

import { useEffect, useState } from 'react';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { IconAuto } from '@/features/blackjack/components/Icons';
import type { AutoplayConfig } from '@/features/blackjack/types/autoplay';

interface AutoplayPanelProps {
  config: AutoplayConfig;
  onChange: (config: AutoplayConfig) => void;
  compact?: boolean;
}

const STAND_OPTIONS = [15, 16, 17, 18, 19];

export default function AutoplayPanel({ config, onChange, compact = false }: AutoplayPanelProps) {
  const [open, setOpen] = useState(false);
  const { t } = useLanguage();

  const toggleEnabled = () => onChange({ ...config, enabled: !config.enabled });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const betOptions: { value: number; label: string }[] = [
    { value: 0, label: t.autoplay.manual },
    { value: 25, label: '$25' },
    { value: 50, label: '$50' },
    { value: 100, label: '$100' },
    { value: 500, label: '$500' },
    { value: -1, label: t.autoplay.allIn },
  ];
  const activeBetLabel = betOptions.find((o) => o.value === config.autoBet)?.label ?? `$${config.autoBet}`;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={t.autoplay.title}
        title={t.autoplay.title}
        className={`hud-btn${compact ? ' hud-btn--icon' : ''}${config.enabled ? ' hud-btn--on' : ''}`}
      >
        <IconAuto />
        {!compact && <span>{config.enabled ? t.autoplay.on : t.autoplay.off}</span>}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-[65] bg-black/45" aria-hidden="true" onClick={() => setOpen(false)} />
          <dialog
            open
            aria-label={t.autoplay.title}
            className="panel-surface fixed left-auto right-2 m-0 max-w-none p-0 top-[60px] z-[70] w-[min(94vw,300px)] max-h-[calc(var(--app-height,100dvh)-5rem)] overflow-y-auto animate-fade-in"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 pb-3 pt-4">
              <span className="sheet-title">{t.autoplay.title}</span>
              <button
                type="button"
                onClick={toggleEnabled}
                aria-label={t.autoplay.title}
                aria-pressed={config.enabled}
                className="switch"
              />
            </div>

            <div className={`space-y-4 px-4 py-4 ${!config.enabled ? 'pointer-events-none opacity-45' : ''}`}>
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a8a292]">{t.autoplay.autoBet}</div>
                <div className="seg grid-cols-3">
                  {betOptions.map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      disabled={!config.enabled}
                      aria-pressed={config.autoBet === value}
                      onClick={() => onChange({ ...config, autoBet: value })}
                      className={value === -1 ? 'seg--danger' : undefined}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a8a292]">{t.autoplay.standOn}</div>
                <div className="seg grid-cols-5">
                  {STAND_OPTIONS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      disabled={!config.enabled}
                      aria-pressed={config.standOn === val}
                      onClick={() => onChange({ ...config, standOn: val })}
                    >
                      {val}+
                    </button>
                  ))}
                </div>
              </div>

              {config.enabled && (
                <p className="m-0 rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[12px] text-white/75 tabular-nums">
                  {t.autoplay.bettingLabel} <strong className="text-[var(--brass-100)]">{activeBetLabel}</strong> · {t.autoplay.standingAt} <strong className="text-[var(--brass-100)]">{config.standOn}+</strong>
                </p>
              )}
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}
