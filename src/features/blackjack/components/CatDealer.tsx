import { useRef, useState } from 'react';
import DealerFace, { type DealerPose } from './DealerFace';
import { useDealerAnimation } from '../hooks/useDealerAnimation';
import { shouldDealerHit, type GameState, type PlayerState } from '../lib/blackjack';
import { dealerCue } from '../lib/dealerCue';
import { selectTake, type Cue } from '../lib/dialogue';
import { voiceCues } from '../lib/voiceCues';
import { useLanguage } from '@/shared/i18n/useLanguage';

const poses: Record<Cue, DealerPose> = {
  invite: 'deal', ready: 'wink', turn: 'think', watch: 'think', hit: 'nervous',
  double: 'shock', split: 'shock', stand: 'wink', fold: 'deal', over: 'laugh',
  reveal: 'think', draw: 'nervous', bust: 'shock', blackjack: 'shock',
  beaten: 'nervous', laugh: 'laugh', tie: 'think', mixed: 'wink', finish: 'wink',
  insured: 'wink', declined: 'think', twentyOne: 'shock',
};

function useTake(cue: Cue, event: string) {
  const [dialogue, setDialogue] = useState(() => selectTake({
    bags: {}, index: -1, event: '', seed: Math.floor(Math.random() * 4294967296),
  }, cue, event));
  const next = selectTake(dialogue, cue, event);
  if (next !== dialogue) setDialogue(next);
  return voiceCues[cue][next.index];
}

export default function CatDealer({ game, player, bet }: {
  game: GameState; player?: PlayerState; bet: number;
}) {
  const { language } = useLanguage();
  const cue = dealerCue(game, player, bet);
  const root = useRef<HTMLDivElement>(null);
  // Consecutive hits get fresh lines. Clock updates, changes of language and
  // other players drawing don't consume another take for the local hand.
  const count = game.phase === 'dealer-turn' ? game.dealer.cards.length
    : player?.hands.reduce((sum, h) => sum + h.cards.length, 0);
  const event = [game.roundNumber, game.phase, cue, count, player?.activeHandIndex].join(':');
  const take = useTake(cue, event);
  const finalDraw = game.phase === 'dealer-turn' && game.dealer.cards.length > 2 && !shouldDealerHit(game);
  const clip = finalDraw ? null : take[language];
  useDealerAnimation(root, game, clip, cue, language);
  return (
    <div className="croupier" ref={root}>
      <div className="croupier__hands" aria-hidden />
      <div className="croupier__actor" key={event + language}>
        <div className="croupier__art" data-pose={poses[cue]} aria-hidden>
          <DealerFace pose={poses[cue]} />
        </div>
        {clip && <span className="croupier__line">{clip[0]}</span>}
      </div>
    </div>
  );
}
