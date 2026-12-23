'use client';

import { useRef } from 'react';
import { approximateDecks, SHOE_SIZE, type GameState } from '@/features/blackjack/lib/blackjack';
import type { AuditReport } from '@/features/blackjack/lib/shoeAudit';
import { useLanguage } from '@/shared/i18n/useLanguage';

interface FairnessPanelProps {
  gameState: GameState;
  audit: AuditReport | null;
  isHost: boolean;
  isSpectator: boolean;
  onRequestCut: () => void;
}

function Hash({ label, value }: { label: string; value: string }) {
  return (
    <p className="m-0 mt-2 text-[11px] text-white/60">
      {label}
      <code className="mt-0.5 block select-all break-all font-mono text-white/85">{value}</code>
    </p>
  );
}

export default function FairnessPanel({ gameState, audit, isHost, isSpectator, onRequestCut }: FairnessPanelProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const copy = t.fairness;
  const failure = audit?.failure;
  const last = audit?.last;
  const shoe = audit?.shoe;
  // The check mark needs a clean record: no caution on the last shoe or on this one.
  const caution = !!audit?.seatChanged || !!shoe?.redraws || !!last && (last.redraws > 0 || last.earlyCut || !last.contributed);
  const status = failure ? 'failed' : caution ? 'caution' : last ? 'verified' : 'idle';
  const alone = isHost && Object.keys(gameState.players).every((id) => id === gameState.hostId);
  const hostCommit = isHost ? gameState.draw?.commit : shoe?.commit;

  // Guests never receive the deck, so they rely on what is public: no cards seen between rounds.
  const untouched = isHost ? gameState.deck.length === SHOE_SIZE
    : gameState.phase === 'betting' && approximateDecks(gameState) === 6 && !shoe?.cards;

  const current = alone ? copy.solo
    : isHost ? copy.host
    : !shoe?.commit ? (untouched ? copy.waiting : copy.none)
    : shoe.pending ? copy.pending
    : shoe.contributed ? copy.mine : copy.notMine;
  return (
    <>
      <button type="button" className="shoe-level" data-status={status} aria-haspopup="dialog"
        onClick={() => dialogRef.current?.showModal()}>
        {status === 'verified' && <span aria-hidden="true">✓ </span>}
        {status === 'caution' && <span aria-hidden="true">! </span>}
        {status === 'failed' && <span aria-hidden="true">⚠ </span>}
        {t.table.shoe} #{gameState.shoeNumber ?? 1} · ≈{approximateDecks(gameState)} {t.table.decks}
        <span className="sr-only">. {copy.title}</span>
      </button>
      {failure && <span className="sr-only" role="alert">{copy.failed} {copy.reasons[failure.reason]}</span>}

      {/* Backdrop click is a pointer-only shortcut; Escape closes the native dialog. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog ref={dialogRef} aria-label={copy.title}
        onClick={(event) => { if (event.target === event.currentTarget) dialogRef.current?.close(); }}
        className="m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-md overflow-y-auto rounded-3xl border-2 border-[#d7a359] bg-[#123e3a] p-0 text-white shadow-2xl backdrop:bg-black/75">
        <div className="p-5 text-sm leading-relaxed">
          <div className="flex items-center justify-between gap-3">
            <h2 className="m-0 text-lg font-bold text-[#f3e6b3]">{copy.title}</h2>
            <button type="button" onClick={() => dialogRef.current?.close()} className="hud-btn hud-btn--icon" aria-label={t.common.close}>✕</button>
          </div>

          {failure && (
            <p className="m-0 mt-3 rounded-xl bg-red-900 p-3 font-semibold">
              {copy.failed} {copy.reasons[failure.reason]} ({t.table.shoe} #{failure.shoeNumber})
            </p>
          )}

          {audit?.seatChanged && <p className="m-0 mt-3 text-amber-200">{copy.seatChanged}</p>}

          <h3 className="m-0 mt-4 font-bold text-[#f3e6b3]">{copy.current} #{gameState.shoeNumber ?? 1}</h3>
          <p className="m-0 mt-1 text-white/85">{current}</p>
          {!!shoe?.redraws && <p className="m-0 mt-2 text-amber-200">{copy.redraws}</p>}
          {hostCommit && <Hash label={copy.hostHash} value={hostCommit} />}

          {last && (
            <>
              <h3 className="m-0 mt-4 font-bold text-[#f3e6b3]">{copy.previous} #{last.shoeNumber}</h3>
              <p className="m-0 mt-1 text-emerald-200">
                {last.contributed ? copy.verified : copy.verifiedNotMine} ({last.cards} {copy.cards})
              </p>
              {last.redraws > 0 && <p className="m-0 mt-2 text-amber-200">{copy.redraws}</p>}
              {last.earlyCut && <p className="m-0 mt-2 text-amber-200">{copy.earlyCut}</p>}
              <Hash label={copy.hostHash} value={last.commit} />
              <Hash label={copy.secret} value={last.secret} />
            </>
          )}

          {!alone && !isSpectator && (
            gameState.cutRequested
              ? <p className="m-0 mt-4 text-white/85">{copy.cutPending}</p>
              : <button type="button" onClick={onRequestCut} disabled={untouched} className="cbtn cbtn--primary mt-4 w-full disabled:opacity-50">{copy.cut}</button>
          )}
          {!alone && <p className="m-0 mt-4 text-xs text-white/60">{copy.limit}</p>}
        </div>
      </dialog>
    </>
  );
}
