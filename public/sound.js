/**
 * Enhanced Web Audio API 3D Arcade Sound Synthesizer for BINGO 3D Online.
 * Produces rich, tactile, zero-latency audio effects with zero external audio assets:
 *  - Tile 3D flip chime (playTileFlip)
 *  - 24-tile wave shuffle harp cascade + comet whoosh (playWaveShuffle)
 *  - Golden star burst stamp thump + sparkle chime (playStamp)
 *  - Grand 3D BINGO Victory Fanfare + firework pops + sparkle chimes (playBingoFanfare)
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

    tone(freq, duration, type = 'sine', volume = 0.12, delay = 0, slideTo = null) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + Math.min(0.016, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.025);
    }

    noiseBurst(duration, volume = 0.06, delay = 0, freqStart = 1200, freqEnd = 3600) {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / sampleCount, 1.4);
      }
      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.setValueAtTime(1.6, now);
      filter.frequency.setValueAtTime(freqStart, now);
      filter.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(volume, now + Math.min(0.02, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + duration + 0.02);
    }

    playPop() {
      this.tone(540, 0.065, 'triangle', 0.11, 0, 740);
      this.tone(860, 0.055, 'sine', 0.06, 0.02);
    }

    playTileFlip() {
      this.noiseBurst(0.08, 0.045, 0, 900, 2600);
      this.tone(523.25, 0.09, 'triangle', 0.13, 0, 783.99);
      this.tone(1046.5, 0.16, 'sine', 0.09, 0.045);
      this.tone(1567.98, 0.18, 'sine', 0.055, 0.085);
    }

    playWaveShuffle() {
      // Sweeping golden comet whoosh + shimmering 8-note harp arpeggio
      this.noiseBurst(0.42, 0.065, 0, 600, 3400);
      this.noiseBurst(0.32, 0.05, 0.28, 1000, 4200);
      const scale = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98, 2093.0];
      scale.forEach((f, idx) => {
        const t = idx * 0.062;
        this.tone(f, 0.18, 'triangle', 0.1, t);
        this.tone(f * 2, 0.14, 'sine', 0.035, t + 0.015);
      });
    }

    playStamp() {
      // Tactile metallic coin impact + radiant golden star-burst sparkle!
      this.tone(190, 0.09, 'sine', 0.18, 0, 95);
      this.noiseBurst(0.07, 0.05, 0.01, 1600, 4800);
      this.tone(587.33, 0.1, 'triangle', 0.14, 0.01);
      this.tone(880, 0.14, 'triangle', 0.13, 0.05);
      this.tone(1174.66, 0.2, 'sine', 0.11, 0.095);
      this.tone(1760, 0.24, 'sine', 0.07, 0.14);
    }

    playUnstamp() {
      this.tone(440, 0.08, 'sine', 0.08, 0, 290);
      this.tone(310, 0.09, 'triangle', 0.06, 0.04);
    }

    playRouletteTick() {
      this.tone(680 + Math.random() * 180, 0.045, 'square', 0.045, 0);
    }

    playYourTurn() {
      this.tone(587.33, 0.12, 'triangle', 0.14, 0);
      this.tone(880, 0.18, 'triangle', 0.15, 0.11);
      this.tone(1174.66, 0.22, 'sine', 0.08, 0.2);
    }

    playDrawReveal() {
      this.tone(523.25, 0.1, 'triangle', 0.13, 0);
      this.tone(659.25, 0.1, 'triangle', 0.13, 0.08);
      this.tone(1046.5, 0.24, 'sine', 0.15, 0.16);
    }

    playCountdownTick() {
      this.tone(880, 0.05, 'sine', 0.07, 0);
    }

    playError() {
      this.tone(240, 0.14, 'sawtooth', 0.08, 0);
      this.tone(190, 0.2, 'sawtooth', 0.08, 0.13);
    }

    playBingoFanfare() {
      // Grand 3D Victory Brass Fanfare + Firework Pops + Golden Sparkle Cascade!
      const fanfare = [
        [523.25, 0.14, 0.0],
        [659.25, 0.14, 0.11],
        [783.99, 0.15, 0.22],
        [1046.5, 0.34, 0.34],
        [783.99, 0.14, 0.58],
        [987.77, 0.15, 0.7],
        [1046.5, 0.65, 0.84],
      ];
      for (const [f, d, t] of fanfare) {
        this.tone(f, d, 'triangle', 0.16, t);
        this.tone(f * 0.5, d * 0.9, 'sine', 0.09, t);
        this.tone(f * 1.5, d * 0.75, 'sine', 0.055, t + 0.02);
      }

      // Final grand major chord sustain
      [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f) => {
        this.tone(f, 0.75, 'sine', 0.06, 0.85);
      });

      // Firework whooshes & pops synced with 3D fireworks
      this.noiseBurst(0.22, 0.07, 0.3, 900, 3800);
      this.noiseBurst(0.24, 0.08, 0.82, 1100, 4400);
      this.noiseBurst(0.2, 0.06, 1.32, 1200, 4600);

      // Shimmering stardust sparkle chimes at the peak
      const chimes = [1567.98, 2093.0, 2637.02, 2093.0, 3135.96];
      chimes.forEach((f, idx) => {
        this.tone(f, 0.22, 'sine', 0.045, 0.95 + idx * 0.085);
      });
    }
  }

  window.BingoSound = new BingoSound();
})();
