'use client';

import { GameState, PlayerState, dealerShowsAce } from '@/features/blackjack/lib/blackjack';
import { useLanguage } from '@/shared/i18n/useLanguage';
import { formatCurrency } from '@/shared/lib/format';

interface InsurancePromptProps {
  gameState: GameState;
  myPlayer: PlayerState | undefined;
  insurancePromptDismissed: boolean;
  balance: number;
  onInsure: () => void;
  onDecline: () => void;
}

export default function InsurancePrompt({
  gameState, myPlayer, insurancePromptDismissed,
  balance, onInsure, onDecline,
}: InsurancePromptProps) {
  const { t } = useLanguage();

  if (gameState.phase !== 'playing' || !gameState.openingPending) return null;
  if (!gameState.settings.insuranceEnabled) return null;
  if (!dealerShowsAce(gameState)) return null;
  // Match the engine rule: insurance only on the un-acted initial hand.
  if (!myPlayer || myPlayer.hands.length !== 1) return null;
  const firstHand = myPlayer.hands[0];
  if (firstHand.cards.length !== 2) return null;
  if ((firstHand.stood && !firstHand.blackjack) || firstHand.busted || firstHand.surrendered) return null;
  if (firstHand.insuranceBet > 0 || firstHand.insuranceDecided) return null;
  if (insurancePromptDismissed) return null;

  const cost = Math.floor(firstHand.bet / 2);
  if (cost <= 0 || balance < cost) return null;

  return (
    <section className="panel-surface offer" aria-label={t.game.insurancePrompt}>
      <span className="offer__title">{t.game.insurancePrompt}</span>
      <p className="offer__text">{t.game.insuranceCost}<strong className="text-[var(--brass-100)]">{formatCurrency(cost)}</strong></p>
      <div className="offer__actions">
        <button type="button" onClick={onInsure} disabled={balance < cost} className="cbtn cbtn--primary cbtn--sm cbtn--grow">
          {t.game.buyInsurance}
        </button>
        <button type="button" onClick={onDecline} className="cbtn cbtn--ghost cbtn--sm cbtn--grow">
          {t.game.decline}
        </button>
      </div>
    </section>
  );
}
