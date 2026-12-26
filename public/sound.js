/**
 * Lightweight Web Audio API sound synthesizer for BINGO 3D Online.
 * Produces cheerful, tactile 3D arcade game audio with zero external audio assets.
 */

(function () {
  class BingoSound {
    constructor() {
      this.ctx = null;
      this.muted = localStorage.getItem('bingo3d_muted') === '1';
    }

    ensureContext() {
      if (this.muted) return null;
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setMuted(flag) {
      this.muted = Boolean(flag);
      localStorage.setItem('bingo3d_muted', this.muted ? '1' : '0');
    }

    tone(freq, duration, type = 'sine', volume = 0.12, delay = 0) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playPop() {
      this.tone(520, 0.08, 'triangle', 0.12, 0);
      this.tone(760, 0.07, 'sine', 0.08, 0.03);
    }

    playStamp() {
      this.tone(440, 0.07, 'triangle', 0.14, 0);
      this.tone(660, 0.1, 'sine', 0.14, 0.04);
      this.tone(880, 0.14, 'sine', 0.1, 0.09);
    }

    playUnstamp() {
      this.tone(420, 0.08, 'sine', 0.08, 0);
      this.tone(310, 0.09, 'sine', 0.07, 0.04);
    }

    playRouletteTick() {
      this.tone(680 + Math.random() * 180, 0.045, 'square', 0.045, 0);
    }

    playYourTurn() {
      this.tone(587.33, 0.12, 'triangle', 0.14, 0);
      this.tone(880, 0.18, 'triangle', 0.15, 0.11);
    }

    playDrawReveal() {
      this.tone(523.25, 0.1, 'triangle', 0.13, 0);
      this.tone(659.25, 0.1, 'triangle', 0.13, 0.08);
      this.tone(1046.5, 0.22, 'sine', 0.15, 0.16);
    }

    playCountdownTick() {
      this.tone(880, 0.05, 'sine', 0.07, 0);
    }

    playError() {
      this.tone(240, 0.14, 'sawtooth', 0.08, 0);
      this.tone(190, 0.2, 'sawtooth', 0.08, 0.13);
    }

    playBingoFanfare() {
      const notes = [
        [523.25, 0.14, 0],
        [659.25, 0.14, 0.12],
        [783.99, 0.14, 0.24],
        [1046.5, 0.35, 0.36],
        [783.99, 0.14, 0.56],
        [1046.5, 0.5, 0.7],
      ];
      for (const [f, d, t] of notes) {
        this.tone(f, d, 'triangle', 0.16, t);
        this.tone(f * 1.5, d * 0.8, 'sine', 0.06, t + 0.02);
      }
    }
  }

  window.BingoSound = new BingoSound();
})();
