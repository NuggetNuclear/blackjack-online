'use client';

import { useEffect } from 'react';
import {
  BETTING_TIMEOUT_MS,
  GameState,
  NEXT_ROUND_TIMEOUT_MS,
  PLAYER_ACTION_TIMEOUT_MS,
  activePlayerId,
  finishOpening,
  hasPendingInsuranceDecision,
  autoStandTimedOutPlayers,
  flipDealerHoleCard,
  shouldDealerHit,
  dealerHitOne,
  finalizeDealerHand,
  resolveResults,
  dealInitialCards,
  hasActiveBets,
  restartPhaseTimer,
  addTableMessage,
  restartDraw,
} from '@/features/blackjack/lib/blackjack';
import { isDrawPending } from '@/features/blackjack/lib/fairness';
import { useLanguage } from '@/shared/i18n/useLanguage';

interface UseDealerProgressionParams {
  gameState: GameState;
  gameStateRef: React.RefObject<GameState>;
  isHostRef: React.RefObject<boolean>;
  syncGameState: (next: GameState | ((prev: GameState) => GameState)) => void;
  onResultsTimeout: () => void;
}

const SEED_REVEAL_TIMEOUT_MS = 4_000;

/** Time left until a deadline, never longer than the full duration even if the
 *  host's system clock is moved backwards. */
function msUntil(startedAt: number, duration: number): number {
  return Math.min(duration, Math.max(0, startedAt + duration - Date.now()));
}

function everyoneReady(state: GameState): boolean {
  return hasActiveBets(state) && Object.values(state.players).every((p) => p.ready);
}

/**
 * Host-only timers that move the round forward.
 *
 * Every transition is a state updater that re-checks its own preconditions.
 * `gameStateRef` lags updates that are queued but not committed, so building the
 * next state from it would erase a bet, join or action that arrived just before
 * the timer. The re-check also makes a late or repeated timer a no-op.
 *
 * Effects depend on the specific facts that schedule them, never on the whole
 * state, so peers joining and leaving cannot keep postponing a timer.
 */
export function useDealerProgression({
  gameState, gameStateRef, isHostRef,
  syncGameState, onResultsTimeout,
}: UseDealerProgressionParams) {
  const { t } = useLanguage();
  const { phase, phaseStartedAt, turnStartedAt, tableOpen, tableMessage } = gameState;
  const messageId = tableMessage?.id;
  // Dealing waits for the joint shoe draw, and both deal timers run again after it.
  const pendingDrawId = isDrawPending(gameState.draw) ? gameState.draw?.id : undefined;
  const allReady = phase === 'betting' && everyoneReady(gameState);
  const openingPending = phase === 'playing' && !!gameState.openingPending;
  const insurancePending = hasPendingInsuranceDecision(gameState);
  // Nobody left to act, including when every bettor has left the table.
  const turnsDone = phase === 'playing' && !openingPending && !activePlayerId(gameState);
  const dealerCardCount = gameState.dealer.cards.length;
  const dealerHits = phase === 'dealer-turn' && shouldDealerHit(gameState);

  // Auto-clear transient table messages.
  useEffect(() => {
    if (!tableOpen || !isHostRef.current || messageId === undefined) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => prev.tableMessage?.id === messageId ? { ...prev, tableMessage: undefined } : prev);
    }, 4000);
    return () => clearTimeout(timer);
  }, [tableOpen, messageId, syncGameState, isHostRef]);

  // Deal as soon as everyone is ready.
  useEffect(() => {
    if (!allReady || pendingDrawId || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => prev.tableOpen && prev.phaseStartedAt === phaseStartedAt && everyoneReady(prev)
        ? dealInitialCards(prev) : prev);
    }, 600);
    return () => clearTimeout(timer);
  }, [allReady, pendingDrawId, tableOpen, phaseStartedAt, syncGameState, isHostRef]);

  // Force the betting phase to move after 20s. If nobody bet, restart the counter.
  // Independent of the all-ready timer: whichever runs second is a no-op.
  useEffect(() => {
    if (phase !== 'betting' || pendingDrawId || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => {
        if (!prev.tableOpen || prev.phase !== 'betting' || prev.phaseStartedAt !== phaseStartedAt || isDrawPending(prev.draw)) return prev;
        const dealt = dealInitialCards(prev);
        return dealt !== prev ? dealt : addTableMessage(restartPhaseTimer(prev), t.table.noBetsRestart);
      });
    }, msUntil(phaseStartedAt, BETTING_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [tableOpen, phase, phaseStartedAt, pendingDrawId, syncGameState, isHostRef, t.table.noBetsRestart]);

  // Draw the shoe again without a player that never reveals a seed.
  useEffect(() => {
    if (!pendingDrawId || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => (prev.draw?.id === pendingDrawId ? restartDraw(prev) : prev));
    }, SEED_REVEAL_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingDrawId, syncGameState, isHostRef]);

  // Move results to the next betting window after NEXT_ROUND_TIMEOUT_MS (5s).
  useEffect(() => {
    if (phase !== 'results' || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      if (gameStateRef.current.phase !== 'results') return;
      onResultsTimeout();
    }, msUntil(phaseStartedAt, NEXT_ROUND_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [tableOpen, phase, phaseStartedAt, onResultsTimeout, gameStateRef, isHostRef]);

  // 10-second player action timeout: stand only the current hand.
  // The timer resets whenever turnStartedAt changes (i.e., after any player action).
  useEffect(() => {
    if (phase !== 'playing' || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      // A different turnStartedAt means an action beat the timeout; the turn it
      // opened has its own full deadline.
      syncGameState((prev) => prev.tableOpen && prev.turnStartedAt === turnStartedAt
        ? autoStandTimedOutPlayers(prev) : prev);
    }, msUntil(turnStartedAt, PLAYER_ACTION_TIMEOUT_MS));
    return () => clearTimeout(timer);
  }, [tableOpen, phase, turnStartedAt, syncGameState, isHostRef]);

  // Peek for dealer blackjack. Timing is identical for both outcomes, including insurance.
  useEffect(() => {
    if (!openingPending || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => prev.tableOpen && prev.phaseStartedAt === phaseStartedAt ? finishOpening(prev) : prev);
    }, msUntil(phaseStartedAt, insurancePending ? 6200 : 1200));
    return () => clearTimeout(timer);
  }, [openingPending, insurancePending, tableOpen, phaseStartedAt, syncGameState, isHostRef]);

  // Dealer turn — step 1: flip hole card once nobody can act.
  useEffect(() => {
    if (!turnsDone || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => prev.tableOpen && prev.phase === 'playing' && !prev.openingPending && !activePlayerId(prev)
        ? flipDealerHoleCard(prev) : prev);
    }, msUntil(turnStartedAt, 800));
    return () => clearTimeout(timer);
  }, [turnsDone, tableOpen, turnStartedAt, syncGameState, isHostRef]);

  // Dealer turn — step 2: draw cards one by one, then settle.
  useEffect(() => {
    if (phase !== 'dealer-turn' || !tableOpen || !isHostRef.current) return;
    const timer = setTimeout(() => {
      syncGameState((prev) => {
        // The card count identifies this step, so it can never draw twice.
        if (!prev.tableOpen || prev.phase !== 'dealer-turn' || prev.dealer.cards.length !== dealerCardCount
          || shouldDealerHit(prev) !== dealerHits) return prev;
        // The host's own wallet is persisted from authoritative state by
        // useRoomConnection once this state commits.
        return dealerHits ? dealerHitOne(prev) : resolveResults(finalizeDealerHand(prev));
      });
    }, dealerHits ? 800 : 600);
    return () => clearTimeout(timer);
  }, [phase, tableOpen, phaseStartedAt, dealerCardCount, dealerHits, syncGameState, isHostRef]);
}
