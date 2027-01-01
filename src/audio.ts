import type { AudioEventType } from './types';

export class SoundFX {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastPlayedAt: Partial<Record<AudioEventType, number>> = {};

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (!this.muted) {
      this.play('cash');
    }
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public play(event: AudioEventType): void {
    if (this.muted) return;
    const nowMs = Date.now();
    const minCooldown = event === 'cash' ? 140 : event === 'zap' ? 55 : 90;
    const prev = this.lastPlayedAt[event] ?? 0;
    if (nowMs - prev < minCooldown) return;
    this.lastPlayedAt[event] = nowMs;

    switch (event) {
      case 'zap':
        this.playTone(920, 260, 0.09, 'sawtooth', 0.06);
        break;
      case 'cash':
        this.playTone(740, 1180, 0.09, 'sine', 0.045);
        break;
      case 'deploy':
        this.playTone(320, 640, 0.12, 'triangle', 0.08);
        this.playTone(640, 880, 0.1, 'sine', 0.05, 0.07);
        break;
      case 'upgrade':
        this.playTone(440, 660, 0.1, 'triangle', 0.07);
        this.playTone(660, 990, 0.14, 'triangle', 0.07, 0.08);
        break;
      case 'sell':
        this.playTone(520, 280, 0.12, 'sine', 0.06);
        break;
      case 'breach':
        this.playTone(180, 75, 0.22, 'sawtooth', 0.1);
        break;
      case 'alert':
        this.playTone(620, 440, 0.16, 'square', 0.07);
        this.playTone(620, 440, 0.16, 'square', 0.07, 0.2);
        break;
      case 'boss_win':
        this.playTone(523.25, 523.25, 0.12, 'triangle', 0.08, 0);
        this.playTone(659.25, 659.25, 0.12, 'triangle', 0.08, 0.11);
        this.playTone(783.99, 783.99, 0.16, 'triangle', 0.09, 0.22);
        this.playTone(1046.5, 1046.5, 0.28, 'sine', 0.09, 0.34);
        break;
      case 'tech':
        this.playTone(480, 960, 0.15, 'sine', 0.07);
        this.playTone(720, 1440, 0.18, 'triangle', 0.06, 0.1);
        break;
      case 'ipo':
        this.playTone(440, 554, 0.14, 'triangle', 0.09, 0);
        this.playTone(554, 659, 0.14, 'triangle', 0.09, 0.12);
        this.playTone(659, 880, 0.18, 'triangle', 0.1, 0.24);
        this.playTone(880, 1318, 0.35, 'sine', 0.1, 0.38);
        break;
    }
  }
}
