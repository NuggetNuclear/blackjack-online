import { readStorage, writeStorage } from '@/shared/lib/storage';

export const options = ['sound', 'music', 'effects', 'voice', 'film'] as const;
export type Option = typeof options[number];
export type Presentation = Record<Option, boolean>;
export interface PresentationProps {
  preferences: Presentation;
  toggle: (key: Option) => void;
}

const isEnabled = (key: Option) => readStorage('bj_' + key) !== 'off';

export function readPresentation(): Presentation {
  return {
    sound: isEnabled('sound'), music: isEnabled('music'), effects: isEnabled('effects'),
    voice: isEnabled('voice'), film: isEnabled('film'),
  };
}

export function saveOption(key: Option, enabled: boolean) {
  writeStorage('bj_' + key, enabled ? 'on' : 'off');
}
