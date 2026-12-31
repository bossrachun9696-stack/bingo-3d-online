/**
 * BINGO 3D Online — 60fps On-Demand Canvas FX Engine
 * Zero idle CPU/battery usage: requestAnimationFrame runs ONLY while active
 * particles or golden comet ribbons exist, then stops cleanly.
 *
 * Effects:
 *  1. playWaveComet(frameEl) — Dual golden comet ribbons + shooting star head +
 *     4-point gold sparkles sweeping across the 5x5 board on auto-fill shuffle.
 *  2. playTileBurst(frameEl, tileEl, theme) — Radiant white-gold core flash,
 *     expanding shockwave ring, and 4-point star + gold flake burst on stamp/place.
 */
(function () {
  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const instances = new WeakMap();

  function getOrCreateLayer(frameEl) {
    if (!frameEl) return null;
    let inst = instances.get(frameEl);
    if (inst && inst.canvas.isConnected) return inst;

    const canvas = document.createElement('canvas');
    canvas.className = 'bingo-fx-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    frameEl.appendChild(canvas);

    inst = {
      frameEl,
      canvas,
      ctx: canvas.getContext('2d'),
      particles: [],
      comets: [],
      flashes: [],
      rafId: null,
      lastTime: 0,
      pad: 26,
      width: 0,
      height: 0,
      dpr: 1,
    };
    instances.set(frameEl, inst);
    resizeCanvas(inst);
    return inst;
  }

  function resizeCanvas(inst) {
    const rect = inst.frameEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.ceil(rect.width + inst.pad * 2);
    const h = Math.ceil(rect.height + inst.pad * 2);
    if (inst.width !== w || inst.height !== h || inst.dpr !== dpr) {
      inst.width = w;
      inst.height = h;
      inst.dpr = dpr;
      inst.canvas.width = Math.round(w * dpr);
      inst.canvas.height = Math.round(h * dpr);
      inst.canvas.style.width = `${w}px`;
      inst.canvas.style.height = `${h}px`;
    }
  }

  function drawFourPointStar(ctx, x, y, r, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = color;
    ctx.beginPath();
    const inner = r * 0.28;
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r : inner;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawFivePointStar(ctx, x, y, r, rot, color, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.fillStyle = color;
    ctx.shadowColor = '#fde047';
    ctx.shadowBlur = r * 1.4;
    ctx.beginPath();
    const inner = r * 0.44;
    for (let i = 0; i < 10; i++) {
      const ang = (i * Math.PI) / 5 - Math.PI / 2;
      const rad = i % 2 === 0 ? r : inner;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function cubicBezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const tt = t * t;
    const uu = u * u;
    const uuu = uu * u;
    const ttt = tt * t;
    return {
      x: uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x,
      y: uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y,
    };
  }

  function spawnSparkle(inst, x, y, opts = {}) {
    const ang = opts.angle ?? Math.random() * Math.PI * 2;
    const spd = opts.speed ?? 45 + Math.random() * 145;
    const colors = opts.colors || ['#ffffff', '#fff8c2', '#fde047', '#fbbf24', '#f59e0b'];
    const kinds = opts.kinds || ['star4', 'star5', 'dot', 'flake'];
    inst.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd + (opts.vyBias || 0),
      gravity: opts.gravity ?? 85,
      drag: opts.drag ?? 0.94,
      size: opts.size ?? 3.5 + Math.random() * 7.5,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 7,
      age: 0,
      life: opts.life ?? 0.48 + Math.random() * 0.42,
      color: colors[Math.floor(Math.random() * colors.length)],
      kind: kinds[Math.floor(Math.random() * kinds.length)],
    });
  }

  function ensureRunning(inst) {
    if (inst.rafId) return;
    inst.lastTime = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - inst.lastTime) / 1000));
      inst.lastTime = now;
      renderFrame(inst, dt);
      if (inst.particles.length > 0 || inst.comets.length > 0 || inst.flashes.length > 0) {
        inst.rafId = requestAnimationFrame(step);
      } else {
        inst.ctx.clearRect(0, 0, inst.canvas.width, inst.canvas.height);
        inst.rafId = null;
      }
    };
    inst.rafId = requestAnimationFrame(step);
  }

  function renderFrame(inst, dt) {
    const ctx = inst.ctx;
    ctx.save();
    ctx.setTransform(inst.dpr, 0, 0, inst.dpr, 0, 0);
    ctx.clearRect(0, 0, inst.width, inst.height);

    // 1. Core Flashes & Expanding Shockwave Rings
    for (let i = inst.flashes.length - 1; i >= 0; i--) {
      const f = inst.flashes[i];
      f.age += dt;
      if (f.age >= f.life) {
        inst.flashes.splice(i, 1);
        continue;
      }
      const p = f.age / f.life;
      const easeOut = 1 - Math.pow(1 - p, 3);

      // Soft warm golden radial core flash
      const rad = f.maxRadius * (0.35 + 0.65 * easeOut);
      const alpha = (1 - p) * f.alpha;
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, rad);
      grad.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
      grad.addColorStop(0.32, `rgba(254, 240, 138, ${alpha * 0.85})`);
      grad.addColorStop(0.68, `rgba(245, 158, 11, ${alpha * 0.32})`);
      grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(f.x, f.y, rad, 0, Math.PI * 2);
      ctx.fill();

      // Expanding crisp golden ring
      const ringR = f.ringMax * easeOut;
      ctx.save();
      ctx.globalAlpha = Math.max(0, (1 - p) * 0.85);
      ctx.strokeStyle = f.ringColor || '#fde047';
      ctx.lineWidth = Math.max(1, 3.5 * (1 - p));
      ctx.shadowColor = f.ringColor || '#f59e0b';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(f.x, f.y, ringR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Golden Star Comet Ribbons (for 3D Wave Shuffle)
    for (let i = inst.comets.length - 1; i >= 0; i--) {
      const c = inst.comets[i];
      c.age += dt;
      if (c.age < c.delay) continue;
      const localAge = c.age - c.delay;
      if (localAge >= c.life) {
        inst.comets.splice(i, 1);
        continue;
      }
      const p = localAge / c.life;
      const headT = Math.min(1, p * 1.15);
      const tailT = Math.max(0, headT - 0.42);
      const fade = p > 0.72 ? (1 - p) / 0.28 : Math.min(1, p / 0.14);

      // Draw tapered glowing golden ribbon along Bezier curve
      const steps = 26;
      const pts = [];
      for (let s = 0; s <= steps; s++) {
        const t = tailT + (headT - tailT) * (s / steps);
        pts.push(cubicBezier(c.p0, c.p1, c.p2, c.p3, t));
      }

      if (pts.length >= 2) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let s = 1; s < pts.length; s++) {
          const frac = s / pts.length;
          // Outer warm golden glow stroke
          ctx.strokeStyle = `rgba(251, 191, 36, ${fade * frac * 0.45})`;
          ctx.lineWidth = 10 * frac;
          ctx.beginPath();
          ctx.moveTo(pts[s - 1].x, pts[s - 1].y);
          ctx.lineTo(pts[s].x, pts[s].y);
          ctx.stroke();

          // Bright white-gold core ribbon
          ctx.strokeStyle = `rgba(255, 251, 224, ${fade * frac * 0.92})`;
          ctx.lineWidth = 3.2 * frac;
          ctx.beginPath();
          ctx.moveTo(pts[s - 1].x, pts[s - 1].y);
          ctx.lineTo(pts[s].x, pts[s].y);
          ctx.stroke();
        }
        ctx.restore();

        const head = pts[pts.length - 1];
        // Bright 5-point shooting star head
        drawFivePointStar(ctx, head.x, head.y, c.starSize * (0.75 + 0.35 * fade), localAge * 4.5, '#fff9c4', fade);

        // Emit subtle stardust trail along comet path
        c.emitAcc = (c.emitAcc || 0) + dt;
        if (c.emitAcc >= 0.022 && p < 0.85) {
          c.emitAcc = 0;
          spawnSparkle(inst, head.x + (Math.random() - 0.5) * 10, head.y + (Math.random() - 0.5) * 10, {
            speed: 18 + Math.random() * 48,
            gravity: 20,
            size: 2.5 + Math.random() * 5.5,
            life: 0.38 + Math.random() * 0.35,
            kinds: ['star4', 'dot', 'star4'],
          });
        }
      }
    }

    // 3. Sparkles, Stars & Golden Confetti Flakes
    for (let i = inst.particles.length - 1; i >= 0; i--) {
      const pt = inst.particles[i];
      pt.age += dt;
      if (pt.age >= pt.life) {
        inst.particles.splice(i, 1);
        continue;
      }
      pt.vx *= Math.pow(pt.drag, dt * 60);
      pt.vy = pt.vy * Math.pow(pt.drag, dt * 60) + pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vrot * dt;

      const progress = pt.age / pt.life;
      const alpha = progress < 0.15 ? progress / 0.15 : 1 - (progress - 0.15) / 0.85;
      const scale = progress < 0.2 ? 0.6 + (progress / 0.2) * 0.55 : 1.15 - progress * 0.45;
      const r = Math.max(1.2, pt.size * scale);

      if (pt.kind === 'star4') {
        drawFourPointStar(ctx, pt.x, pt.y, r, pt.rot, pt.color, alpha);
      } else if (pt.kind === 'star5') {
        drawFivePointStar(ctx, pt.x, pt.y, r * 0.85, pt.rot, pt.color, alpha);
      } else if (pt.kind === 'flake') {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot);
        ctx.globalAlpha = Math.max(0, alpha * 0.9);
        ctx.fillStyle = pt.color;
        ctx.fillRect(-r * 0.55, -r * 0.32, r * 1.1, r * 0.64);
        ctx.restore();
      } else {
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha * 0.92);
        ctx.fillStyle = pt.color;
        ctx.shadowColor = '#fde047';
        ctx.shadowBlur = r * 2;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  function playWaveComet(frameEl) {
    if (prefersReducedMotion()) return;
    const inst = getOrCreateLayer(frameEl);
    if (!inst) return;
    resizeCanvas(inst);

    const w = inst.width;
    const h = inst.height;
    const p = inst.pad;
    const bw = w - p * 2;
    const bh = h - p * 2;

    // Upper sweeping golden arc (like photo-1.jpg top-center arc!)
    inst.comets.push({
      p0: { x: p + bw * 0.14, y: p + bh * 0.44 },
      p1: { x: p + bw * 0.32, y: p + bh * 0.18 },
      p2: { x: p + bw * 0.68, y: p + bh * 0.16 },
      p3: { x: p + bw * 0.84, y: p + bh * 0.44 },
      starSize: 12,
      delay: 0.04,
      age: 0,
      life: 0.68,
    });

    // Lower sweeping golden arc with big shooting star (like photo-1.jpg bottom arc!)
    inst.comets.push({
      p0: { x: p + bw * 0.86, y: p + bh * 0.68 },
      p1: { x: p + bw * 0.66, y: p + bh * 0.88 },
      p2: { x: p + bw * 0.42, y: p + bh * 0.86 },
      p3: { x: p + bw * 0.28, y: p + bh * 0.72 },
      starSize: 14,
      delay: 0.22,
      age: 0,
      life: 0.68,
    });

    // Ambient twinkling stardust burst sprinkled across the whole board
    for (let i = 0; i < 26; i++) {
      spawnSparkle(inst, p + bw * (0.08 + Math.random() * 0.84), p + bh * (0.14 + Math.random() * 0.78), {
        speed: 12 + Math.random() * 40,
        gravity: -12,
        size: 3 + Math.random() * 6.5,
        life: 0.55 + Math.random() * 0.5,
        kinds: ['star4', 'dot', 'star5'],
      });
    }

    ensureRunning(inst);
  }

  function playTileBurst(frameEl, tileEl, variant = 'gold') {
    if (prefersReducedMotion()) return;
    const inst = getOrCreateLayer(frameEl);
    if (!inst || !tileEl) return;
    resizeCanvas(inst);

    const frameRect = frameEl.getBoundingClientRect();
    const tileRect = tileEl.getBoundingClientRect();
    const cx = tileRect.left - frameRect.left + tileRect.width / 2 + inst.pad;
    const cy = tileRect.top - frameRect.top + tileRect.height / 2 + inst.pad;
    const baseR = Math.max(tileRect.width, tileRect.height);

    const isCyan = variant === 'cyan';
    const colors = isCyan
      ? ['#ffffff', '#e0f2fe', '#7dd3fc', '#fde047', '#38bdf8']
      : ['#ffffff', '#fff8c2', '#fde047', '#fbbf24', '#f59e0b'];

    // Radiant core flash + expanding shockwave ring
    inst.flashes.push({
      x: cx,
      y: cy,
      maxRadius: baseR * 1.45,
      ringMax: baseR * 1.35,
      ringColor: isCyan ? '#7dd3fc' : '#fde047',
      alpha: 0.92,
      age: 0,
      life: 0.46,
    });

    // Burst of 4-point & 5-point golden stars + gold confetti flakes (like photo-2.jpg!)
    const count = isCyan ? 18 : 26;
    for (let i = 0; i < count; i++) {
      const baseAngle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 65 + Math.random() * 145;
      spawnSparkle(inst, cx + (Math.random() - 0.5) * (baseR * 0.35), cy + (Math.random() - 0.5) * (baseR * 0.35), {
        angle: baseAngle,
        speed: spd,
        gravity: 95,
        drag: 0.91,
        size: 4 + Math.random() * 8.5,
        life: 0.48 + Math.random() * 0.38,
        colors,
        kinds: ['star5', 'star4', 'flake', 'dot'],
      });
    }

    ensureRunning(inst);
  }

  function playVictoryShow(containerEl) {
    if (prefersReducedMotion()) return;
    const inst = getOrCreateLayer(containerEl);
    if (!inst) return;
    resizeCanvas(inst);

    const p = inst.pad;
    const bw = inst.width - p * 2;
    const bh = inst.height - p * 2;

    const paletteGold = ['#ffffff', '#fff8c2', '#fde047', '#fbbf24', '#f59e0b'];
    const paletteFestive = ['#ffffff', '#fde047', '#ff6b9d', '#38bdf8', '#4ade80', '#c084fc'];

    // Launch 2 celebratory golden star comets framing the winner card!
    inst.comets.push({
      p0: { x: p + bw * 0.08, y: p + bh * 0.34 },
      p1: { x: p + bw * 0.3, y: p + bh * 0.05 },
      p2: { x: p + bw * 0.72, y: p + bh * 0.05 },
      p3: { x: p + bw * 0.92, y: p + bh * 0.34 },
      starSize: 15,
      delay: 0.05,
      age: 0,
      life: 0.85,
    });
    inst.comets.push({
      p0: { x: p + bw * 0.9, y: p + bh * 0.72 },
      p1: { x: p + bw * 0.68, y: p + bh * 0.92 },
      p2: { x: p + bw * 0.32, y: p + bh * 0.92 },
      p3: { x: p + bw * 0.1, y: p + bh * 0.72 },
      starSize: 13,
      delay: 0.32,
      age: 0,
      life: 0.85,
    });

    const launchFirework = (rx, ry, colors, count = 28) => {
      if (!inst.canvas.isConnected) return;
      resizeCanvas(inst);
      const fx = p + bw * rx;
      const fy = p + bh * ry;
      inst.flashes.push({
        x: fx,
        y: fy,
        maxRadius: 95,
        ringMax: 85,
        ringColor: colors[1] || '#fde047',
        alpha: 0.9,
        age: 0,
        life: 0.52,
      });
      for (let i = 0; i < count; i++) {
        const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        spawnSparkle(inst, fx, fy, {
          angle: ang,
          speed: 75 + Math.random() * 175,
          gravity: 115,
          drag: 0.92,
          size: 4.5 + Math.random() * 8.5,
          life: 0.65 + Math.random() * 0.55,
          colors,
          kinds: ['star5', 'star4', 'flake', 'dot'],
        });
      }
      ensureRunning(inst);
    };

    // Wave 1: Center-top golden explosion right behind the 3D trophy
    launchFirework(0.5, 0.2, paletteGold, 32);
    // Wave 2: Twin festive side fireworks
    setTimeout(() => launchFirework(0.2, 0.36, paletteFestive, 26), 340);
    setTimeout(() => launchFirework(0.8, 0.36, paletteFestive, 26), 540);
    // Wave 3: Grand golden finale over the winning mini board
    setTimeout(() => launchFirework(0.5, 0.55, paletteGold, 30), 920);
  }

  window.BingoFX3D = {
    playWaveComet,
    playTileBurst,
    playVictoryShow,
  };
})();
