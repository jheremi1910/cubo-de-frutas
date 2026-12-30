import { FruitId } from './types';

class SoundEngine {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private ensureContext(): AudioContext | null {
    if (!this.enabled) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainPeak = 0.14,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoiseBurst(duration: number, cutoffHz = 900, gainPeak = 0.1): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  public uiClick(): void {
    this.playTone(520, 680, 0.06, 'sine', 0.07);
  }

  public jump(): void {
    this.playTone(210, 440, 0.12, 'triangle', 0.09);
  }

  public dash(): void {
    this.playNoiseBurst(0.14, 1600, 0.08);
    this.playTone(360, 150, 0.12, 'sine', 0.07);
  }

  public meleeSwing(): void {
    this.playNoiseBurst(0.09, 1200, 0.08);
    this.playTone(280, 120, 0.08, 'triangle', 0.06);
  }

  public hit(heavy = false): void {
    if (heavy) {
      this.playNoiseBurst(0.18, 600, 0.16);
      this.playTone(170, 52, 0.19, 'sawtooth', 0.13);
    } else {
      this.playNoiseBurst(0.08, 1100, 0.09);
      this.playTone(240, 95, 0.09, 'square', 0.08);
    }
  }

  public block(): void {
    this.playTone(620, 410, 0.08, 'triangle', 0.09);
  }

  public castSkill(fruitId: FruitId): void {
    switch (fruitId) {
      case 'llama':
        this.playNoiseBurst(0.24, 950, 0.14);
        this.playTone(300, 110, 0.22, 'sawtooth', 0.1);
        break;
      case 'hielo':
        this.playTone(980, 1650, 0.18, 'triangle', 0.1);
        this.playTone(720, 1220, 0.22, 'sine', 0.08, 0.04);
        break;
      case 'relampago':
        this.playNoiseBurst(0.14, 2800, 0.14);
        this.playTone(1200, 180, 0.16, 'sawtooth', 0.1);
        break;
      case 'buda':
        this.playTone(150, 68, 0.34, 'triangle', 0.18);
        this.playTone(320, 140, 0.28, 'sine', 0.1, 0.05);
        break;
      case 'magma':
        this.playNoiseBurst(0.32, 420, 0.18);
        this.playTone(130, 55, 0.32, 'sawtooth', 0.12);
        break;
      case 'luz':
        this.playTone(1040, 420, 0.16, 'sine', 0.12);
        this.playTone(1560, 880, 0.12, 'triangle', 0.07, 0.03);
        break;
      case 'arena':
        this.playNoiseBurst(0.28, 720, 0.14);
        this.playTone(220, 95, 0.24, 'triangle', 0.1);
        this.playTone(360, 180, 0.18, 'sine', 0.06, 0.04);
        break;
    }
  }

  public victory(): void {
    this.playTone(523.25, 523.25, 0.14, 'triangle', 0.12, 0.0);
    this.playTone(659.25, 659.25, 0.14, 'triangle', 0.12, 0.11);
    this.playTone(783.99, 783.99, 0.14, 'triangle', 0.12, 0.22);
    this.playTone(1046.5, 1046.5, 0.36, 'triangle', 0.14, 0.34);
  }
}

export const soundEngine = new SoundEngine();
