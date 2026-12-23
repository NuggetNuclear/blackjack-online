'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { GameState, PlayerState, activePlayerId } from '@/features/blackjack/lib/blackjack';
import HandDisplay from '@/features/blackjack/components/HandDisplay';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { formatCurrency } from '@/shared/lib/format';
import { useIsMobile } from '@/shared/hooks/useIsMobile';

/** Natural footprint of one desktop seat (cards, bet circle, nameplate). */
const SEAT_WIDTH = 190;
const SEAT_HEIGHT = 250;

/** Shrinks the seat arc so every seat fits the felt, whatever the window size. */
function useSeatScale(count: number, mobile: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = ref.current;
    if (mobile || !element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      const byWidth = (width * 0.92) / (Math.max(count, 1) * SEAT_WIDTH);
      const byHeight = height / SEAT_HEIGHT;
      setScale(Math.max(0.55, Math.min(1, byWidth, byHeight)));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [count, mobile]);
  return { ref, scale };
}

/** Returns true if this hand is still actionable (not resolved). */
function isHandActionable(hand: { stood: boolean; busted: boolean; blackjack: boolean; surrendered: boolean }): boolean {
  return !hand.stood && !hand.busted && !hand.blackjack && !hand.surrendered;
}

interface PlayerSeatsProps {
  gameState: GameState;
  myId: string;
  currentBet?: number;
}

function SeatContent({
  player,
  isMe,
  gameState,
  currentBet,
  compact = false,
}: {
  player: PlayerState;
  isMe: boolean;
  gameState: GameState;
  currentBet?: number;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const joiningNextRound = gameState.phase !== 'betting' && player.hands.every((hand) => hand.cards.length === 0);
  const isSplit = player.hands.length > 1;
  const smallCards = compact || !isMe || player.hands.length >= 3;
  const totalBet = player.hands.reduce((sum, hand) => sum + hand.bet, 0);

  let status: { tone: string; text: string } | null = null;
  if (joiningNextRound) status = { tone: 'next', text: t.seats.joiningNextRound };
  else if (gameState.phase === 'betting') status = player.ready
    ? { tone: 'ready', text: t.seats.ready }
    : { tone: 'betting', text: t.seats.betting };

  return (
    <div data-player={player.id} className={`seat-box${compact ? ' seat-box--compact' : ''}`}>
      <div className={`seat-hands${isSplit ? ' seat-hands--split' : ''}`}>
        {player.hands.map((hand, handIdx) => {
          const active = activePlayerId(gameState) === player.id && handIdx === player.activeHandIndex && isHandActionable(hand);
          const displayHand = isMe && gameState.phase === 'betting' && !player.ready && handIdx === 0 && currentBet !== undefined
            ? { ...hand, bet: currentBet }
            : hand;
          const idle = isSplit && gameState.phase === 'playing' && handIdx !== player.activeHandIndex;

          return (
            <div key={handIdx} className={`seat-hand${idle ? ' seat-hand--idle' : ''}`}>
              <HandDisplay
                hand={displayHand}
                label={isSplit ? `${t.common.split} ${handIdx + 1}` : undefined}
                small={smallCards}
                active={active}
                peer={!isMe}
                showSpot={!compact}
                hideChips={compact}
                result={gameState.phase === 'results' ? (displayHand.result ?? undefined) : undefined}
                payout={gameState.phase === 'results' ? (displayHand.payout ?? undefined) : undefined}
                showValue={gameState.phase !== 'betting'}
              />
            </div>
          );
        })}
      </div>

      <div className={`nameplate${isMe ? ' nameplate--me' : ''}`} title={status?.text}>
        {status && <span className={`nameplate__dot nameplate__dot--${status.tone}`} aria-hidden="true" />}
        <span className="nameplate__name">{player.name}</span>
        <span className="nameplate__balance">{formatCurrency(player.balance)}</span>
        {(compact || isMe) && totalBet > 0 && (
          <span className="nameplate__bet">
            <span className="sr-only">{t.betting.bet} </span>{formatCurrency(totalBet)}
          </span>
        )}
        {status && <span className="sr-only">{status.text}</span>}
      </div>
    </div>
  );
}

function PlayerSeats({ gameState, myId, currentBet }: PlayerSeatsProps) {
  const isMobile = useIsMobile();
  const arc = useSeatScale(Object.keys(gameState.players).length, isMobile);
  const allPlayers = useMemo(() => Object.values(gameState.players), [gameState.players]);
  const myPlayer = gameState.players[myId];
  const otherPlayers = useMemo(() => allPlayers.filter((p) => p.id !== myId), [allPlayers, myId]);

  // Everyone sees their own seat at the centre of the arc, peers fanned either side.
  const seated = useMemo(() => {
    if (!myPlayer) return allPlayers;
    const ordered = [...otherPlayers];
    ordered.splice(Math.floor(ordered.length / 2), 0, myPlayer);
    return ordered;
  }, [allPlayers, otherPlayers, myPlayer]);

  // Seats fan along the curved player edge of the table (desktop).
  const seatPositions = useMemo(() => {
    const count = seated.length;
    const spread = Math.min(64, 18 * (count - 1));
    return seated.map((_, i) => {
      const angle = count > 1 ? -spread + ((2 * spread) / (count - 1)) * i : 0;
      const rad = (angle * Math.PI) / 180;
      return { x: 50 + Math.sin(rad) * 43, y: 98 - (1 - Math.cos(rad)) * 55 };
    });
  }, [seated]);

  return (
    <div className="seats">
      {!isMobile && <div className="seats__arc" ref={arc.ref} style={{ '--seat-scale': seated.length === 1 ? 1 : arc.scale }}>
        {seated.map((player, idx) => {
          const pos = seatPositions[idx];
          const isMe = player.id === myId;
          return (
            <div
              key={player.id}
              className="seat"
              style={{ left: `${pos.x}%`, top: `${pos.y}%`, zIndex: isMe ? 30 : 20 }}
            >
              <SeatContent player={player} isMe={isMe} gameState={gameState} currentBet={currentBet} />
            </div>
          );
        })}
      </div>}

      {isMobile && <div className={`seats__mobile${otherPlayers.length > 0 ? ' seats__mobile--crowded' : ''}`}>
        {otherPlayers.length > 0 ? (
          <div
            className={`seats__peers${otherPlayers.length >= 3 ? ' seats__peers--dense' : ''}`}
            style={{ '--peer-cols': Math.min(otherPlayers.length, 4) }}
          >
            {otherPlayers.map((player) => (
              <SeatContent key={player.id} player={player} isMe={false} gameState={gameState} compact />
            ))}
          </div>
        ) : <span />}
        <div className="seats__me">
          {myPlayer && <SeatContent player={myPlayer} isMe gameState={gameState} currentBet={currentBet} />}
        </div>
      </div>}
    </div>
  );
}

export default memo(PlayerSeats);
