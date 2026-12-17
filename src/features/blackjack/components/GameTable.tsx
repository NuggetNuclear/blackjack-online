'use client';

import { memo } from 'react';
import { GameState, PlayerState } from '@/features/blackjack/lib/blackjack';
import { MoneyRain, LoseVignette } from '@/features/blackjack/components/Effects';
import HandDisplay from '@/features/blackjack/components/HandDisplay';
import PlayerSeats from '@/features/blackjack/components/PlayerSeats';
import InsurancePrompt from '@/features/blackjack/components/InsurancePrompt';
import BottomControls from '@/features/blackjack/components/BottomControls';
import HistoryPanel from '@/features/blackjack/components/HistoryPanel';
import GameHeader from '@/features/blackjack/components/GameHeader';
import TableSurface from '@/features/blackjack/components/TableSurface';
import { BetRecord } from '@/features/blackjack/lib/history';
import type { AutoplayConfig } from '@/features/blackjack/types/autoplay';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { useIsMobile } from '@/shared/hooks/useIsMobile';

const BOTTOM_OFFSET_OPTIONS = [0, 16, 32] as const;

interface GameTableProps {
  gameState: GameState;
  myId: string;
  myPlayer: PlayerState | undefined;
  isSpectator: boolean;
  isHost: boolean;
  balance: number;
  currentBet: number;
  setCurrentBet: (b: number) => void;
  autoplay: AutoplayConfig;
  onAutoplayChange: (cfg: AutoplayConfig) => void;
  autoplayRoundActive: boolean;
  canAct: boolean;
  bottomOffsetIndex: number;
  setBottomOffsetIndex: (i: number) => void;
  soundOn: boolean;
  setSoundOn: (s: boolean) => void;
  roomCode: string;
  copied: boolean;
  connectionStatus: string;
  localToast?: string;
  leaderName: string;
  showMoneyRain: boolean;
  showLoseVignette: boolean;
  history: BetRecord[];
  insurancePromptDismissed: boolean;
  bettingSecondsLeft: number;
  bettingTimeExpired: boolean;
  bettingProgress: number;
  nextRoundProgress: number;
  nextRoundSecondsLeft: number;
  playerActionSecondsLeft: number;
  playerActionProgress: number;

  // Handlers
  onHit: () => void;
  onStand: () => void;
  onDouble: () => void;
  onSplit: () => void;
  onSurrender: () => void;
  onInsure: () => void;
  onDeclineInsurance: () => void;
  onConfirmBet: () => void;
  onAllIn: () => void;
  onNewRound: () => void;
  onCopyLink: () => void;
  onSwitchToSpectator: () => void;
  onExitRoom: () => void;
  onJoinFromSpectator: () => void;
}

function GameTable({
  gameState, myId, myPlayer, isSpectator, isHost, balance,
  currentBet, setCurrentBet,
  autoplay, onAutoplayChange, autoplayRoundActive,
  canAct, bottomOffsetIndex, setBottomOffsetIndex,
  soundOn, setSoundOn,
  roomCode, copied, connectionStatus, localToast, leaderName,
  showMoneyRain, showLoseVignette,
  history, insurancePromptDismissed,
  bettingSecondsLeft, bettingTimeExpired, bettingProgress, nextRoundProgress, nextRoundSecondsLeft,
  playerActionSecondsLeft, playerActionProgress,
  onHit, onStand, onDouble, onSplit, onSurrender,
  onInsure, onDeclineInsurance,
  onConfirmBet, onAllIn, onNewRound,
  onCopyLink, onSwitchToSpectator, onExitRoom, onJoinFromSpectator,
}: GameTableProps) {
  const { t } = useLanguage();
  const isMobile = useIsMobile();
  const bottomOffset = BOTTOM_OFFSET_OPTIONS[bottomOffsetIndex];
  const hasMultiplePlayers = Object.keys(gameState.players).length > 1;
  const waitingForNextRound = !!myPlayer
    && gameState.phase !== 'betting'
    && myPlayer.hands.every((hand) => hand.cards.length === 0);
  const phaseLabel = {
    betting: t.table.placeBets,
    playing: t.table.playersTurn,
    'dealer-turn': t.table.dealerTurn,
    results: t.table.results,
  }[gameState.phase];

  return (
    <div className="casino-scene game-shell">
      <MoneyRain active={showMoneyRain} />
      <LoseVignette active={showLoseVignette} />

      <GameHeader
        roomCode={roomCode}
        copied={copied}
        isSpectator={isSpectator}
        balance={balance}
        leaderName={leaderName}
        autoplay={autoplay}
        onAutoplayChange={onAutoplayChange}
        soundOn={soundOn}
        setSoundOn={setSoundOn}
        bottomOffsetIndex={bottomOffsetIndex}
        setBottomOffsetIndex={setBottomOffsetIndex}
        onCopyLink={onCopyLink}
        onSwitchToSpectator={onSwitchToSpectator}
        onExitRoom={onExitRoom}
        historySlot={<HistoryPanel history={history} />}
      />

      <main className={`game-stage${isMobile && hasMultiplePlayers ? ' game-stage--crowded' : ''}`}>
        <TableSurface
          furniture
          print={[t.table.blackjackPays, t.table.dealerStands, t.table.insurancePays]}
          printHidden={isMobile && hasMultiplePlayers}
        />

        <div className="game-stage__content">
          <div className="dealer-zone">
            <HandDisplay
              hand={gameState.dealer}
              label={t.game.dealer}
              isDealer
              showValue={gameState.phase === 'results' || gameState.phase === 'dealer-turn'}
            />
            <span className="phase-pill">{phaseLabel}</span>
          </div>

          <PlayerSeats gameState={gameState} myId={myId} currentBet={currentBet} />

          {gameState.tableMessage && (
            <output key={gameState.tableMessage.id} className="table-toast animate-fade-in">
              {gameState.tableMessage.text}
            </output>
          )}
        </div>
      </main>

      <footer className="dock" style={{ '--dock-lift': `${bottomOffset}px` }}>
        <div className="dock__float">
          {connectionStatus && connectionStatus !== 'Connected!' && !waitingForNextRound && (
            <span className="float-pill">{connectionStatus}</span>
          )}
          <InsurancePrompt
            gameState={gameState}
            myPlayer={myPlayer}
            insurancePromptDismissed={insurancePromptDismissed}
            balance={balance}
            onInsure={onInsure}
            onDecline={onDeclineInsurance}
          />
        </div>
        <div className="dock__inner">
          <BottomControls
            gameState={gameState}
            myPlayer={myPlayer}
            isSpectator={isSpectator}
            isHost={isHost}
            balance={balance}
            currentBet={currentBet}
            setCurrentBet={setCurrentBet}
            autoplay={autoplay}
            autoplayRoundActive={autoplayRoundActive}
            canAct={canAct}
            bettingSecondsLeft={bettingSecondsLeft}
            bettingTimeExpired={bettingTimeExpired}
            bettingProgress={bettingProgress}
            nextRoundProgress={nextRoundProgress}
            nextRoundSecondsLeft={nextRoundSecondsLeft}
            playerActionSecondsLeft={playerActionSecondsLeft}
            playerActionProgress={playerActionProgress}
            onHit={onHit}
            onStand={onStand}
            onDouble={onDouble}
            onSplit={onSplit}
            onSurrender={onSurrender}
            onConfirmBet={onConfirmBet}
            onAllIn={onAllIn}
            onNewRound={onNewRound}
            onJoinFromSpectator={onJoinFromSpectator}
          />
        </div>
      </footer>

      {localToast && <output className="toast-chip">{localToast}</output>}
    </div>
  );
}

export default memo(GameTable);
