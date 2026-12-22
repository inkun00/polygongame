// Synthesized Web Audio sound effects (no external audio assets required)

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.14,
    delay = 0,
    slideTo?: number
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playClick() {
    this.playTone(540, 0.06, 'sine', 0.09, 0, 680);
  }

  public playSnap() {
    this.playTone(420, 0.08, 'triangle', 0.13, 0, 740);
    this.playTone(840, 0.07, 'sine', 0.08, 0.02);
  }

  public playLaser() {
    this.playTone(760, 0.14, 'sawtooth', 0.06, 0, 1180);
    this.playTone(520, 0.11, 'sine', 0.08, 0.02, 880);
  }

  public playSnip() {
    this.playTone(900, 0.06, 'square', 0.05, 0, 320);
    this.playTone(1200, 0.05, 'triangle', 0.07, 0.04, 480);
  }

  public playError() {
    this.playTone(210, 0.16, 'sawtooth', 0.09, 0, 145);
    this.playTone(160, 0.22, 'sawtooth', 0.08, 0.09, 110);
  }

  public playRescue(combo = 1) {
    const boost = Math.min(combo - 1, 4) * 35;
    this.playTone(523.25 + boost, 0.14, 'triangle', 0.14, 0);
    this.playTone(659.25 + boost, 0.14, 'triangle', 0.14, 0.07);
    this.playTone(783.99 + boost, 0.18, 'triangle', 0.15, 0.14);
    this.playTone(1046.5 + boost, 0.3, 'sine', 0.13, 0.21);
  }

  public playDangerTick() {
    this.playTone(280, 0.08, 'square', 0.04, 0, 220);
  }

  public playCombo(streak: number) {
    const base = 587.33 + Math.min(streak - 2, 6) * 65;
    this.playTone(base, 0.09, 'triangle', 0.14, 0, base * 1.25);
    this.playTone(base * 1.5, 0.16, 'sine', 0.13, 0.06);
  }

  public playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1046.5];
    const delays = [0, 0.1, 0.2, 0.32, 0.48, 0.6];
    notes.forEach((n, i) => {
      this.playTone(n, i === notes.length - 1 ? 0.55 : 0.16, 'triangle', 0.15, delays[i]);
    });
  }

  public playDefeat() {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((n, i) => {
      this.playTone(n, 0.28, 'sawtooth', 0.08, i * 0.16, n * 0.92);
    });
  }
}

export const sound = new SoundEngine();
