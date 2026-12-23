'use client';

import type { ReactNode } from 'react';
import { GameState, PlayerState, activePlayerId, hasPendingInsuranceDecision, canDoubleDown as canDD, canSplit, canSurrender as canSurrenderFn } from '@/features/blackjack/lib/blackjack';
import ActionButtons from '@/features/blackjack/components/ActionButtons';
import BettingPanel from '@/features/blackjack/components/BettingPanel';
import type { AutoplayConfig } from '@/features/blackjack/types/autoplay';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { formatCurrency } from '@/shared/lib/format';

interface BottomControlsProps {
  gameState: GameState;
  myPlayer: PlayerState | undefined;
  isSpectator: boolean;
  isHost: boolean;
  balance: number;
  currentBet: number;
  setCurrentBet: (b: number) => void;
  autoplay: AutoplayConfig;
  autoplayRoundActive: boolean;
  canAct: boolean;
  bettingSecondsLeft: number;
  bettingTimeExpired: boolean;
  bettingProgress: number;
  nextRoundProgress: number;
  nextRoundSecondsLeft: number;
  playerActionSecondsLeft: number;
  playerActionProgress: number;
  onHit: () => void;
  onStand: () => void;
  onDouble: () => void;
  onSplit: () => void;
  onSurrender: () => void;
  onConfirmBet: () => void;
  onAllIn: () => void;
  onNewRound: () => void;
  onJoinFromSpectator?: () => void;
}

/** Thin countdown along the top edge of the dock. `progress` is the elapsed share (0..1). */
function TimerBar({ progress, low }: { progress: number; low: boolean }) {
  const value = Math.min(1, Math.max(0, progress));
  return (
    <div className={`timer${low ? ' timer--low' : ''}`} aria-hidden="true">
      <div className="timer__fill" style={{ transform: `scaleX(${1 - value})` }} />
    </div>
  );
}

function Countdown({ seconds, low, children }: { seconds: number; low: boolean; children?: ReactNode }) {
  return (
    <span className={`countdown${low ? ' countdown--low' : ''}`} role="timer">
      {children}
      <span aria-hidden="true">⏱</span>
      {seconds}s
    </span>
  );
}

export default function BottomControls({
  gameState, myPlayer, isSpectator, isHost, balance,
  currentBet, setCurrentBet,
  autoplay, autoplayRoundActive,
  canAct, bettingSecondsLeft, bettingTimeExpired, bettingProgress,
  nextRoundProgress, nextRoundSecondsLeft,
  playerActionSecondsLeft, playerActionProgress,
  onHit, onStand, onDouble, onSplit, onSurrender,
  onConfirmBet, onAllIn, onNewRound, onJoinFromSpectator,
}: BottomControlsProps) {
  const { t } = useLanguage();
  const activeHand = myPlayer?.hands[myPlayer.activeHandIndex];
  const { phase } = gameState;
  const result = myPlayer?.hands.length === 1 ? myPlayer.hands[0].result : undefined;
  const autoRunning = autoplay.enabled && autoplayRoundActive;
  const canBet = phase === 'betting' && !!myPlayer && !myPlayer.ready && !isSpectator && (!autoplay.enabled || autoplay.autoBet === 0);

  let timer: ReactNode = null;
  if (phase === 'betting') timer = <TimerBar progress={bettingProgress} low={bettingSecondsLeft <= 5} />;
  else if (canAct) timer = <TimerBar progress={playerActionProgress} low={playerActionSecondsLeft <= 3} />;
  else if (phase === 'results') timer = <TimerBar progress={nextRoundProgress} low={false} />;

  return (
    <>
      {timer}

      {isSpectator && onJoinFromSpectator && (
        <>
          {phase === 'results' && (
            <div className="status-row status-row--center">
              <span className="status-row__label">{t.controls.nextRoundIn} {nextRoundSecondsLeft}s</span>
            </div>
          )}
          <button type="button" onClick={onJoinFromSpectator} className="cbtn cbtn--primary w-full max-w-xs animate-bounce-in">
            {t.table.joinGame}
          </button>
        </>
      )}

      {phase === 'betting' && !isSpectator && (
        <div className="status-row">
          <span>
            <span className="status-row__label">{t.betting.bet} </span>
            <span className="status-row__value">{formatCurrency(myPlayer?.ready ? (myPlayer.hands[0]?.bet ?? 0) : currentBet)}</span>
          </span>
          <Countdown seconds={bettingTimeExpired ? 0 : bettingSecondsLeft} low={bettingTimeExpired || bettingSecondsLeft <= 5}>
            <span className="hidden sm:inline">{t.betting.closesIn}</span>
          </Countdown>
        </div>
      )}

      {canBet && (
        <BettingPanel
          balance={balance}
          currentBet={currentBet}
          onBetChange={setCurrentBet}
          onConfirmBet={onConfirmBet}
          onAllIn={onAllIn}
          disabled={myPlayer.ready}
          bettingTimeExpired={bettingTimeExpired}
        />
      )}
      {phase === 'betting' && myPlayer?.ready && !isSpectator && (
        <p className="dock-note dock-note--live">{t.controls.waitingForPlayers}</p>
      )}
      {phase === 'betting' && !canBet && !myPlayer?.ready && !isSpectator && autoplay.enabled && (
        <p className="dock-note dock-note--live">{t.autoplay.active}</p>
      )}

      {canAct && (autoRunning ? (
        <p className="dock-note dock-note--live">{t.autoplay.active}</p>
      ) : (
        <>
          <div className="status-row">
            <span className="status-row__label">{t.table.yourHand}</span>
            <Countdown seconds={playerActionSecondsLeft} low={playerActionSecondsLeft <= 3} />
          </div>
          <ActionButtons
            onHit={onHit}
            onStand={onStand}
            onDoubleDown={onDouble}
            canDoubleDown={myPlayer && activeHand ? canDD(activeHand) && myPlayer.balance >= activeHand.bet : false}
            onSplit={onSplit}
            canSplit={myPlayer && activeHand ? canSplit(activeHand, myPlayer.balance, gameState.settings, myPlayer.hands.length) : false}
            disabled={!canAct}
            onSurrender={onSurrender}
            canSurrender={myPlayer && activeHand ? canSurrenderFn(activeHand, gameState.settings.surrenderEnabled, myPlayer.hands.length) : false}
          />
        </>
      ))}

      {(phase === 'playing' || phase === 'dealer-turn') && !canAct && !isSpectator && (
        <p className="dock-note">{hasPendingInsuranceDecision(gameState) ? t.table.insurance
          : phase === 'dealer-turn' || gameState.openingPending ? t.table.dealerTurn
          : gameState.players[activePlayerId(gameState) ?? '']?.name ?? t.table.dealerTurn}…</p>
      )}

      {phase === 'results' && !isSpectator && (
        <div className="round-finale">
          {result && <strong className="round-finale__title" data-result={result}>{t.finale[result]}</strong>}
          <div className="round-finale__controls">
            <div className="status-row status-row--center">
              <span className="status-row__label">{t.controls.nextRoundIn} {nextRoundSecondsLeft}s</span>
            </div>
            {isHost && !autoplay.enabled ? (
              <button type="button" onClick={onNewRound} className="cbtn cbtn--primary w-full max-w-xs">
                {t.controls.newRound}
              </button>
            ) : (
              <p className="dock-note">{autoplay.enabled ? t.autoplay.active : t.controls.waitingForNewRound}</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
