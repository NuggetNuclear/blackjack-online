import type { Presentation } from './presentation';
import type { Take } from './dialogue';

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}

type Language = 'es' | 'en';
type SpeechTiming = (delayMs: number, durationMs: number, envelope: number[]) => void;

function createMixer() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  const ctx = new Audio();
  const master = ctx.createGain();
  master.gain.value = .86;
  master.connect(ctx.destination);
  const channel = (level: number) => {
    const gain = ctx.createGain();
    gain.gain.value = level;
    gain.connect(master);
    return gain;
  };
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  return { ctx, master, noise, music: channel(.29), voice: channel(.86), effects: channel(.68) };
}

// Measure the actual spoken syllables in 50 ms windows. Silence closes the jaw.
export function speechEnvelope(pcm: Float32Array, rate: number, offset: number, duration: number) {
  const start = Math.round(offset * rate);
  const end = Math.min(pcm.length, start + Math.round(duration * rate));
  const hop = Math.max(1, Math.round(rate / 20));
  const levels: number[] = [];
  for (let i = start; i < end; i += hop) {
    let energy = 0;
    for (let j = i; j < Math.min(end, i + hop); j++) energy += pcm[j] ** 2;
    levels.push(Math.sqrt(energy / hop));
  }
  return levels;
}

class SoundEngine {
  private mixer?: ReturnType<typeof createMixer>;
  private preferences: Presentation = { sound: true, effects: true, music: true, voice: true, film: true };
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private track?: AudioBufferSourceNode;
  private talking?: AudioBufferSourceNode;
  private utterance = 0;
  private atTable = false;

  // Called from an actual user gesture, including keyboard navigation on iOS.
  unlock = () => {
    if (!this.preferences.sound || typeof window === 'undefined' || document.hidden) return;
    if (!window.AudioContext && !window.webkitAudioContext) return;
    try {
      this.mixer ??= createMixer();
      const { ctx } = this.mixer;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
    } catch { /* Audio is optional on restricted browsers. */ }
  };

  private load(ctx: AudioContext, name: string) {
    const cached = this.buffers.get(name);
    if (cached) return cached;
    const buffer = fetch('/audio/' + name + '.mp3')
      .then(response => {
        if (!response.ok) throw new Error('Audio unavailable');
        return response.arrayBuffer();
      })
      .then(data => ctx.decodeAudioData(data))
      .catch((error: unknown) => { this.buffers.delete(name); throw error; });
    this.buffers.set(name, buffer);
    return buffer;
  }

  setEnabled(sound: boolean) {
    this.configure({ ...this.preferences, sound });
  }

  configure(settings: Presentation) {
    this.preferences = settings;
    if (!settings.sound || !settings.voice) this.stopVoice();
    if (this.mixer) {
      const { ctx, master, effects } = this.mixer;
      master.gain.setTargetAtTime(settings.sound ? .86 : 0, ctx.currentTime, .008);
      effects.gain.setTargetAtTime(settings.effects ? .68 : 0, ctx.currentTime, .008);
    }
    this.updateTrack();
  }

  setTable(active: boolean) {
    this.atTable = active;
    if (!active) this.stopVoice();
    this.updateTrack();
  }

  private updateTrack() {
    if (!this.atTable || !this.preferences.sound || !this.preferences.music) {
      this.track?.stop();
      this.track = undefined;
      return;
    }
    this.unlock();
    if (!this.mixer || this.track) return;
    const { ctx, music } = this.mixer;
    void this.load(ctx, 'velvet-swing').then(buffer => {
      if (this.track || !this.atTable || !this.preferences.sound || !this.preferences.music) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(music);
      source.start();
      this.track = source;
    }).catch(() => {});
  }

  visibility = () => {
    if (document.hidden) {
      this.stopVoice();
      void this.mixer?.ctx.suspend().catch(() => {});
    } else if (this.atTable) this.unlock();
  };

  private stopVoice() {
    this.utterance++;
    this.talking?.stop();
    this.talking = undefined;
    if (!this.mixer) return;
    const { ctx, music } = this.mixer;
    music.gain.cancelScheduledValues(ctx.currentTime);
    music.gain.setTargetAtTime(.29, ctx.currentTime, .11);
  }

  say(clip: Take, language: Language, delayMs: number, sync: SpeechTiming) {
    this.stopVoice();
    if (!this.preferences.sound || !this.preferences.voice) return;
    this.unlock();
    if (!this.mixer || document.hidden) return;
    const { ctx, music, voice } = this.mixer;
    const id = this.utterance;
    const due = ctx.currentTime + delayMs / 1000;
    void this.load(ctx, 'dealer-' + language).then(buffer => {
      if (id !== this.utterance || document.hidden || ctx.currentTime > due + .8) return;
      const [, start, length] = clip;
      const offset = start / 24000;
      const seconds = length / 24000;

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(voice);
      const when = Math.max(due, ctx.currentTime + .009);
      music.gain.setTargetAtTime(.11, Math.max(ctx.currentTime, when - .045), .035);
      music.gain.setTargetAtTime(.29, when + seconds, .15);
      source.start(when, offset, seconds);
      this.talking = source;
      source.addEventListener('ended', () => {
        if (this.talking === source) this.talking = undefined;
      }, { once: true });
      sync((when - ctx.currentTime) * 1000, seconds * 1000,
        speechEnvelope(buffer.getChannelData(0), buffer.sampleRate, offset, seconds));
    }).catch(() => { /* Retain the text animation if a track cannot load. */ });
  }

  // Short pitched glides and filtered paper/brush noise share the audio clock.
  private note(start: number, end: number, seconds: number, level: number,
    delay = 0, type: OscillatorType | 'paper' = 'triangle') {
    if (!this.preferences.sound || !this.preferences.effects || !this.mixer || document.hidden) return;
    const { ctx, noise, effects } = this.mixer;
    const t = ctx.currentTime + delay;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(level, t + .006);
    amp.gain.exponentialRampToValueAtTime(.0001, t + seconds);
    amp.connect(effects);
    if (type === 'paper') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(start, t);
      filter.frequency.exponentialRampToValueAtTime(end, t + seconds);
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.connect(filter).connect(amp);
      src.start(t, Math.random() * .5, seconds);
    } else {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(start, t);
      osc.frequency.exponentialRampToValueAtTime(end, t + seconds * .76);
      osc.connect(amp);
      osc.start(t);
      osc.stop(t + seconds);
    }
  }

  private flourish(notes: number[], gap: number) {
    notes.forEach((f, i) => {
      this.note(f * .965, f * 1.1, .31, .21, gap * i);
      this.note(f * 2, f * 2, .18, .06, gap * i, 'sine');
    });
  }

  cardDeal(delay = 0) {
    this.note(3800, 650, .19, .36, delay, 'paper');
    this.note(340, 114, .095, .17, delay + .14);
    this.note(2400, 3300, .067, .2, delay + .14, 'paper');
  }
  cardFlip() { this.note(570, 2350, .22, .31, 0, 'paper'); this.note(780, 205, .13, .17, .2); }
  chipPlace() { this.note(1530, 1490, .13, .17, 0, 'sine'); this.note(2310, 2200, .12, .11, .032); }
  undo() { this.note(1050, 440, .14, .22); }
  clear() { [0, .045, .09].forEach(t => this.note(2400, 440, .18, .26, t, 'paper')); }
  allIn() { this.flourish([392, 466, 587, 698, 932], .048); }
  hit() { this.note(265, 1190, .24, .28, 0, 'sine'); }
  stand() { this.note(190, 75, .23, .5); this.note(1200, 410, .095, .3, 0, 'paper'); }
  double() { this.note(350, 890, .22, .25); this.note(570, 1400, .25, .25, .105); }
  split() { this.note(610, 140, .27, .2); this.note(610, 1560, .25, .2, .08); }
  surrender() { this.note(770, 200, .42, .19); this.note(533, 148, .38, .16, .085); }
  insure() { this.flourish([698, 932], .088); }
  decline() { this.note(412, 325, .17, .18); }
  blackjack() { this.flourish([466, 587, 698, 932, 1175, 1397, 1865], .094); }
  win() { this.flourish([349, 466, 587, 784, 932], .084); }
  lose() { [349, 330, 294, 233].forEach((n,i) => this.note(n, n * .76, .38, .21, i * .137, 'sawtooth')); }
  push() { this.flourish([440, 440], .15); }
  bet() { this.note(420, 87, .24, .33); this.chipPlace(); }
  newRound() { this.flourish([233, 294, 349, 392], .074); }
}

export const sounds = new SoundEngine();
