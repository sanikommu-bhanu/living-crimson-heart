// ============================================================================
// Renderer — owns the canvas 2D context, device-pixel-ratio handling,
// the persistent trail-fade compositing, and additive glow/filament
// drawing for each particle. No physics or layout logic lives here.
// ============================================================================

import {
  TRAIL_ALPHA_MIN,
  TRAIL_ALPHA_MAX,
  RED_PALETTE_RGB
} from '../constants.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.dpr = 1;
    this.width = 0;  // CSS pixels
    this.height = 0; // CSS pixels
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.width = window.innerWidth;
    this.height = window.innerHeight;

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.canvas.style.width = this.width + 'px';
    this.canvas.style.height = this.height + 'px';

    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Start from a fully black frame so resize never flashes an
    // unpainted (white/transparent) canvas.
    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, this.width, this.height);
  }

  get centerX() {
    return this.width / 2;
  }

  get centerY() {
    return this.height / 2;
  }

  // Persistent fade instead of a hard clear: paints a translucent black
  // rectangle over the whole frame so recent motion leaves soft trails.
  fadeFrame(alpha) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = `rgba(0,0,0,${alpha})`;
    ctx.fillRect(0, 0, this.width, this.height);
  }

  beginAdditive() {
    this.ctx.globalCompositeOperation = 'lighter';
  }

  // Draws one particle: a fading filament trail (from its ring buffer of
  // recent positions), a soft glow, and a sharp bright core — all additive
  // so overlapping crimson fibers intensify toward the bright end of the
  // palette instead of blowing out to white.
  drawParticle(p, trailStretch = 1) {
    const ctx = this.ctx;
    const [r, g, b] = paletteColorFor(p.brightness);

    // ---- Trail (fading filament) ----
    const filled = p.trailFilled;
    if (filled > 1) {
      const len = p.trailX.length;
      ctx.lineWidth = Math.max(0.5, p.size * 0.55);
      ctx.lineCap = 'round';
      let prevIdx = (p.trailHead - filled + 1 + len) % len;
      for (let i = 1; i < filled; i++) {
        const idx = (prevIdx + i) % len;
        const pIdx = (idx - 1 + len) % len;
        const segAlpha = (i / filled) * 0.5 * p.trailLength * trailStretch;
        if (segAlpha <= 0.005) continue;
        ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(0.85, segAlpha)})`;
        ctx.beginPath();
        ctx.moveTo(p.trailX[pIdx], p.trailY[pIdx]);
        ctx.lineTo(p.trailX[idx], p.trailY[idx]);
        ctx.stroke();
      }
    }

    // ---- Soft glow ----
    const glowR = p.glowRadius;
    const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
    gradient.addColorStop(0, `rgba(${r},${g},${b},${0.35 * p.brightness})`);
    gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
    ctx.fill();

    // ---- Bright core ----
    ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(1, 0.75 + p.brightness * 0.25)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draws the faint ignition point used in the first fraction of a second
  // before the explosion begins.
  drawIgnitionPoint(x, y, intensity) {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = 'lighter';
    const [r, g, b] = paletteColorFor(0.5);
    const radius = 2.5 + intensity * 6;
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, `rgba(${r},${g},${b},${0.6 * intensity})`);
    gradient.addColorStop(1, `rgba(${r},${g},${b},0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }
}

// Interpolates within the strict crimson palette by a brightness fraction
// in [0, 1] — this is the ONLY place particle color is derived, guaranteeing
// nothing outside the allowed red palette is ever rendered.
export function paletteColorFor(mix) {
  const clamped = Math.min(1, Math.max(0, mix));
  const scaled = clamped * (RED_PALETTE_RGB.length - 1);
  const i0 = Math.floor(scaled);
  const i1 = Math.min(RED_PALETTE_RGB.length - 1, i0 + 1);
  const f = scaled - i0;
  const c0 = RED_PALETTE_RGB[i0];
  const c1 = RED_PALETTE_RGB[i1];
  return [
    Math.round(c0[0] + (c1[0] - c0[0]) * f),
    Math.round(c0[1] + (c1[1] - c0[1]) * f),
    Math.round(c0[2] + (c1[2] - c0[2]) * f)
  ];
}

export { TRAIL_ALPHA_MIN, TRAIL_ALPHA_MAX };
