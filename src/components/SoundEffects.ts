'use client';

class SoundManager {
  private ctx: AudioContext | null = null;
  public enabled = true;

  private getCtx(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    volume = 0.14,
    delaySec = 0,
    endFreq?: number
  ) {
    const ctx = this.getCtx();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + durationSec);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  playMove() {
    this.playTone(230, 0.065, 'triangle', 0.16, 0, 140);
  }

  playCapture() {
    this.playTone(440, 0.11, 'sine', 0.14, 0);
    this.playTone(660, 0.16, 'sine', 0.12, 0.055);
  }

  playWin() {
    this.playTone(523.25, 0.14, 'triangle', 0.14, 0);
    this.playTone(659.25, 0.14, 'triangle', 0.14, 0.09);
    this.playTone(783.99, 0.28, 'triangle', 0.16, 0.18);
  }

  playLoss() {
    this.playTone(310, 0.16, 'sawtooth', 0.08, 0, 220);
    this.playTone(210, 0.25, 'sawtooth', 0.07, 0.14, 150);
  }

  playPuzzleCorrect() {
    this.playTone(587.33, 0.09, 'sine', 0.14, 0);
    this.playTone(880, 0.18, 'sine', 0.14, 0.075);
  }

  playStrike() {
    this.playTone(170, 0.18, 'sawtooth', 0.1, 0, 115);
  }

  playTick() {
    this.playTone(920, 0.03, 'square', 0.04, 0);
  }
}

export const soundFX = new SoundManager();
