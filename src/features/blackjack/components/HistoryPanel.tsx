'use client';

import { useEffect, useState } from 'react';
import { BetRecord } from '@/features/blackjack/lib/history';
import { formatCurrency } from '@/shared/lib/format';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { IconHistory } from '@/features/blackjack/components/Icons';

interface HistoryPanelProps {
  history: BetRecord[];
}

function netOf(record: BetRecord): number {
  if (record.result === 'lose') return -record.bet;
  if (record.result === 'push') return 0;
  return record.payout - record.bet;
}

export default function HistoryPanel({ history }: HistoryPanelProps) {
  const [historyOpen, setHistoryOpen] = useState(false);
  const { t } = useLanguage();

  useEffect(() => {
    if (!historyOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setHistoryOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [historyOpen]);

  const session = history.reduce((sum, record) => sum + netOf(record), 0);
  const recent = history.slice(-12);

  return (
    <>
      <button
        type="button"
        onClick={() => setHistoryOpen(!historyOpen)}
        className={`hud-btn hud-btn--icon relative${historyOpen ? ' hud-btn--on' : ''}`}
        aria-expanded={historyOpen}
        aria-label={t.history.title}
        title={t.history.title}
      >
        <IconHistory />
        {history.length > 0 && (
          <span className="hud-btn__badge absolute -right-1.5 -top-1.5 tabular-nums">{history.length}</span>
        )}
      </button>
      {historyOpen && (
        <>
          <div className="fixed inset-0 z-[65] bg-black/45" onClick={() => setHistoryOpen(false)} aria-hidden="true" />
          <dialog
            open
            className="panel-surface fixed left-auto right-2 top-[60px] z-[70] m-0 w-[min(94vw,340px)] max-w-none overflow-hidden p-0 text-inherit shadow-2xl animate-fade-in"
            aria-label={t.history.title}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 pb-3 pt-4">
              <span className="sheet-title">{t.history.title}</span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="hud-btn hud-btn--icon !min-h-[32px] !w-8 text-sm"
                aria-label={t.common.close}
              >
                ✕
              </button>
            </div>

            {history.length > 0 && (
              <div className="flex items-center justify-between gap-3 px-4 pt-3">
                <div className="flex flex-wrap gap-1" aria-hidden="true">
                  {recent.map((r) => {
                    const net = netOf(r);
                    return (
                      <span
                        key={`${r.round}-${r.timestamp}`}
                        className={`h-2.5 w-2.5 rounded-full ${net > 0 ? 'bg-emerald-400' : net < 0 ? 'bg-red-400' : 'bg-slate-400'}`}
                      />
                    );
                  })}
                </div>
                <span className={`text-sm font-extrabold tabular-nums ${session > 0 ? 'text-emerald-300' : session < 0 ? 'text-red-300' : 'text-white/70'}`}>
                  {session > 0 ? '+' : session < 0 ? '−' : ''}{formatCurrency(Math.abs(session))}
                </span>
              </div>
            )}

            <div className="max-h-[min(60dvh,340px)] overflow-y-auto px-4 pb-3 pt-1">
              {history.length === 0 && (
                <p className="py-6 text-center text-[13px] font-medium text-white/45">{t.history.empty}</p>
              )}
              <ul className="m-0 list-none divide-y divide-white/10 p-0">
                {history.toReversed().map((r) => {
                  const net = netOf(r);
                  const netStr = net > 0 ? `+${formatCurrency(net)}` : net < 0 ? `−${formatCurrency(-net)}` : formatCurrency(0);
                  const netColor = net > 0
                    ? 'text-emerald-300 bg-emerald-500/12 border-emerald-400/30'
                    : net < 0
                      ? 'text-red-300 bg-red-500/12 border-red-400/30'
                      : 'text-white/70 bg-white/5 border-white/15';
                  return (
                    <li key={`${r.round}-${r.timestamp}`} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
                          <span className="tabular-nums text-[var(--brass-300)]">#{r.round}</span>
                          <span className="uppercase tracking-wide text-white/70">{t.results[r.result]}</span>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-white/50 tabular-nums">
                          {t.betting.bet} {formatCurrency(r.bet)} · {t.common.balance} {formatCurrency(r.balanceAfter)}
                        </div>
                      </div>
                      <span className={`shrink-0 rounded-lg border px-2 py-1 text-[12px] font-bold tabular-nums ${netColor}`}>{netStr}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </dialog>
        </>
      )}
    </>
  );
}
