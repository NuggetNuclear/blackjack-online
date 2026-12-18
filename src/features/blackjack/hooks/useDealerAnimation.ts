import { useLayoutEffect, useRef, type RefObject } from 'react';
import type { GameState } from '../lib/blackjack';
import { sounds } from '../lib/sounds';
import type { Cue, Take } from '../lib/dialogue';
import type { Language } from '@/shared/i18n/useLanguage';
import { mouthFrames, newCards, type Draw } from '../lib/dealerFrames';

const poses = ['0% 0%', '50% 0%', '100% 0%', '0% 100%', '50% 100%', '100% 100%'];
const dealFrames = poses.map((backgroundPosition, i) => ({
  backgroundPosition, offset: i / poses.length, easing: 'step-end', opacity: 1,
}));

function targets(stage: Element, draws: Draw[]) {
  const seats = [...stage.querySelectorAll<HTMLElement>('[data-player]')];
  return draws.flatMap(({ player, hand, card }) => {
    const slot = player === undefined ? stage.querySelector('.hand--dealer')
      : seats.find(seat => seat.dataset.player === player)?.querySelectorAll('.seat-hand')[hand];
    const target = slot?.querySelectorAll<HTMLElement>('.pcard')[card];
    return target ? [target] : [];
  });
}

function fly(card: HTMLElement, glove: DOMRect, delay: number) {
  const box = card.getBoundingClientRect();
  if (!box.width || !box.height) return;
  // Centre of the red card in drawing four. Account for scaled multiplayer seats.
  const x = (glove.left + glove.width * .43 - box.left - box.width / 2) * card.offsetWidth / box.width;
  const y = (glove.top + glove.height * .85 - box.top - box.height / 2) * card.offsetHeight / box.height;
  const scale = glove.width * .28 / box.width;
  card.animate([
    { transform: `translate(${x}px,${y}px) rotate(-12deg) scale(${scale})`, opacity: 0 },
    { opacity: 1, offset: .07 },
    { transform: `translate(${x * .26}px,${y * .35}px) rotate(6deg) scale(1.03)`, offset: .56 },
    { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
  ], { delay, duration: 240, easing: 'ease-out', fill: 'backwards' });
}

// The reveal is a turn in place, never another draw. The face is already public.
function flip(stage: Element, index: number) {
  const card = stage.querySelectorAll<HTMLElement>('.hand--dealer .pcard')[index];
  if (!card) return;
  const back = document.createElement('span');
  back.className = 'hole-cover';
  back.ariaHidden = 'true';
  card.append(back);
  const motion = card.animate([
    { transform: 'perspective(480px) rotateY(-180deg) scaleX(-1)' },
    { transform: 'perspective(480px) translateY(-10%) rotateY(-90deg) scaleX(-1)', offset: .49 },
    { transform: 'perspective(480px) translateY(-10%) rotateY(90deg)', offset: .5 },
    { transform: 'perspective(480px) rotateY(-5deg) scale(1.04)', offset: .85 },
    { transform: 'none' },
  ], { duration: 420, easing: 'ease-in-out' });
  back.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 210, easing: 'step-end', fill: 'forwards' });
  const cleanUp = () => back.remove();
  motion.addEventListener('finish', cleanUp, { once: true });
  motion.addEventListener('cancel', cleanUp, { once: true });
  card.closest('.hand')?.querySelector('.hand-value')?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 210 });
}

function animateMouth(actor: HTMLElement, frames: string[], delay: number, duration: number) {
  for (const cel of actor.querySelectorAll<SVGElement>('[data-mouth]')) {
    for (const old of cel.getAnimations()) old.cancel();
    cel.animate(frames.map(frame => ({
      opacity: Number(frame === cel.dataset.mouth), easing: 'step-end',
    })), { delay, duration });
  }
}

function speak(actor: HTMLElement, cue: Cue, language: Language, clip: Take | null, delay: number, motion: boolean) {
  if (!clip) return;
  const frames = mouthFrames(clip[0]);
  if (motion) animateMouth(actor, frames, delay, Math.min(1520, frames.length * 96));
  sounds.say(clip, language, delay, (wait, duration, levels) => {
    if (!motion || !actor.isConnected) return;
    const vowels = frames.filter(frame => frame !== 'closed');
    const peak = Math.max(...levels, .01);
    if (cue === 'laugh') {
      // Drive the shoulders from each recorded chuckle, including the breaths.
      const art = actor.querySelector<HTMLElement>('.croupier__art');
      if (art) art.style.animation = 'none';
      const beats = levels.map(level => {
        const lift = Math.min(1, level / peak * 1.35);
        return { translate: '0 ' + (-3.9 * lift) + '%', rotate: (2.8 * lift) + 'deg' };
      });
      art?.animate(beats, { delay: wait, duration });
    }
    const timed = levels.map((level, index) => {
      if (level < peak * .13) return 'closed';
      const vowel = vowels[Math.floor(index * vowels.length / levels.length)] ?? 'open';
      return level > peak * .68 ? 'open' : vowel;
    });
    animateMouth(actor, [...timed, 'closed'], wait, duration);
  });
}

export function useDealerAnimation(ref: RefObject<HTMLDivElement | null>, game: GameState,
  clip: Take | null, cue: Cue, language: Language) {
  const previous = useRef<GameState | undefined>(undefined);
  const lastTake = useRef<Take | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    const stage = root?.closest('.game-stage');
    const actor = root?.querySelector<HTMLElement>('.croupier__actor');
    const hands = root?.querySelector<HTMLElement>('.croupier__hands');
    const before = previous.current;
    previous.current = game;
    if (!actor || !stage || !hands) return;
    const motion = typeof actor.animate === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    before?.dealer.cards.forEach((card, index) => {
      if (!card.faceUp && game.dealer.cards[index]?.faceUp) {
        sounds.cardFlip();
        if (motion) flip(stage, index);
      }
    });
    const draws = newCards(before, game);
    if (!draws.length && lastTake.current === clip) return;
    const changed = lastTake.current !== clip;
    lastTake.current = clip;

    const cards = targets(stage, draws);
    // Fan out simultaneous peer cards in large rooms to keep the turn timer usable.
    const throws = Math.min(cards.length, 6);
    const fast = cue === 'twentyOne' || cue === 'over' || cue === 'double' || cue === 'draw';
    const cycle = Math.min(fast ? 240 : 390, 960 / Math.max(throws, 1));
    const duration = throws * cycle;
    if (!motion) {
      if (throws) sounds.cardDeal();
      if (changed) speak(actor, cue, language, clip, 0, false);
      return;
    }
    for (const animation of [...actor.getAnimations(), ...hands.getAnimations()]) {
      if (animation.id === 'deal') animation.cancel();
    }
    if (throws) {
      hands.animate(dealFrames, { id: 'deal', duration: cycle, iterations: throws });
      actor.animate([{ opacity: 0 }, { opacity: 0 }], { id: 'deal', duration });
      const glove = hands.getBoundingClientRect();
      for (let i = 0; i < throws; i++) sounds.cardDeal((i + 4 / poses.length) * cycle / 1000);
      const scores = new Map<Element, number>();
      cards.forEach((card, i) => {
        const release = (Math.floor(i * throws / cards.length) + 4 / poses.length) * cycle;
        fly(card, glove, release);
        const score = card.closest('.hand')?.querySelector('.hand-value');
        if (score && !card.classList.contains('pcard--back')) scores.set(score, release);
      });
      for (const [score, release] of scores) {
        score.animate([{ opacity: 0 }, { opacity: 0 }], { duration: release + 150 });
      }
    }
    actor.style.setProperty('--speech-delay', duration + 'ms');
    if (changed) speak(actor, cue, language, clip, duration, true);
  }, [ref, game, clip, cue, language]);
}
