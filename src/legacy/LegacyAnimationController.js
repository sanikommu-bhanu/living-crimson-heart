// ============================================================================
// AnimationController — the conductor. Owns the RAF loop, the lifecycle
// state machine (dormant -> explosion -> gathering -> formed/heartbeat ->
// [optional dissolve -> loop]), adaptive performance scaling, and wiring
// between ParticleSystem, PhysicsEngine, HeartbeatController and Renderer.
// ============================================================================

import { ParticleSystem } from './ParticleSystem.js';
import { PhysicsEngine } from './PhysicsEngine.js';
import { HeartbeatController } from '../HeartbeatController.js';
import { Renderer } from './Renderer.js';
import {
  PARTICLE_COUNT_DESKTOP,
  PARTICLE_COUNT_MOBILE,
  MIN_PARTICLE_COUNT,
  HEART_HEIGHT_RATIO,
  HEART_WIDTH_RATIO,
  EXPLOSION_IGNITION_DELAY,
  EXPLOSION_DURATION,
  TRANSITION_START_TIME,
  TRANSITION_END_TIME,
  TRAIL_ALPHA_MIN,
  TRAIL_ALPHA_MAX,
  LOOP_ENABLED,
  STEADY_STATE_DURATION,
  DISSOLVE_DURATION,
  RESET_HOLD_DURATION,
  FPS_SAMPLE_WINDOW,
  FPS_DEGRADE_THRESHOLD,
  FPS_RECOVER_THRESHOLD,
  PARTICLE_STEP
} from '../constants.js';

const MAX_DT = 1 / 20; // clamp large gaps (tab-switch, devtools pause, etc.)
const DISSOLVE_START = TRANSITION_END_TIME + STEADY_STATE_DURATION;
const CYCLE_LENGTH = DISSOLVE_START + DISSOLVE_DURATION + RESET_HOLD_DURATION;

function isMobileViewport() {
  return Math.min(window.innerWidth, window.innerHeight) < 640 || /Mobi|Android/i.test(navigator.userAgent);
}

export class LegacyAnimationController {
  constructor(canvas) {
    this.renderer = new Renderer(canvas);
    this.physics = new PhysicsEngine();
    this.heartbeat = new HeartbeatController();

    this.targetParticleCount = isMobileViewport() ? PARTICLE_COUNT_MOBILE : PARTICLE_COUNT_DESKTOP;
    this.currentParticleCount = this.targetParticleCount;
    this.particleSystem = new ParticleSystem(this.currentParticleCount);

    this.cycleTime = 0;       // seconds elapsed within the current explosion->heartbeat->dissolve cycle
    this.formedTime = 0;      // seconds elapsed since the heart finished forming (drives heartbeat + living motion)
    this.lastTimestamp = null;
    this.running = false;

    // Rolling FPS measurement for adaptive particle scaling.
    this._frameDurations = [];
    this._lastAdaptCheck = 0;

    this._layoutHeart();
    this.particleSystem.resetToExplosion(this.renderer.centerX, this.renderer.centerY);

    this._onResize = this._handleResize.bind(this);
    this._onVisibility = this._handleVisibility.bind(this);
    window.addEventListener('resize', this._onResize, { passive: true });
    window.addEventListener('orientationchange', this._onResize, { passive: true });
    document.addEventListener('visibilitychange', this._onVisibility);

    this._frame = this._frame.bind(this);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = null;
    requestAnimationFrame(this._frame);
  }

  stop() {
    this.running = false;
  }

  destroy() {
    this.stop();
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }

  // ---------------------------------------------------------------------
  // Layout
  // ---------------------------------------------------------------------

  _layoutHeart() {
    const { width, height, centerX, centerY } = this.renderer;
    const heartHeightPx = Math.min(height * HEART_HEIGHT_RATIO, width * (HEART_HEIGHT_RATIO / HEART_WIDTH_RATIO) * HEART_WIDTH_RATIO);
    const heartWidthPx = Math.min(width * HEART_WIDTH_RATIO, height * (HEART_WIDTH_RATIO / HEART_HEIGHT_RATIO) * HEART_HEIGHT_RATIO);

    this._layout = {
      centerX,
      centerY,
      width: Math.max(80, heartWidthPx || width * HEART_WIDTH_RATIO),
      height: Math.max(80, heartHeightPx || height * HEART_HEIGHT_RATIO)
    };

    this.particleSystem.layoutTargets(
      this._layout.centerX,
      this._layout.centerY,
      this._layout.width,
      this._layout.height
    );
  }

  _handleResize() {
    this.renderer.resize();
    this._layoutHeart();

    const wantsMobile = isMobileViewport();
    const desired = wantsMobile ? PARTICLE_COUNT_MOBILE : PARTICLE_COUNT_DESKTOP;
    if (desired !== this.targetParticleCount) {
      this.targetParticleCount = desired;
    }
  }

  _handleVisibility() {
    if (document.hidden) {
      this.stop();
    } else {
      this.start();
    }
  }

  // ---------------------------------------------------------------------
  // Main loop
  // ---------------------------------------------------------------------

  _frame(now) {
    if (!this.running) return;

    if (this.lastTimestamp === null) this.lastTimestamp = now;
    const rawDt = (now - this.lastTimestamp) / 1000;
    const dt = Math.min(Math.max(rawDt, 0), MAX_DT);
    this.lastTimestamp = now;

    this._trackFps(rawDt);
    this._update(dt);
    this._render(dt);

    requestAnimationFrame(this._frame);
  }

  _trackFps(rawDt) {
    if (rawDt <= 0) return;
    this._frameDurations.push(rawDt);
    if (this._frameDurations.length > FPS_SAMPLE_WINDOW) this._frameDurations.shift();

    this._lastAdaptCheck += rawDt;
    if (this._lastAdaptCheck < 1.5 || this._frameDurations.length < FPS_SAMPLE_WINDOW) return;
    this._lastAdaptCheck = 0;

    const avgDt = this._frameDurations.reduce((a, b) => a + b, 0) / this._frameDurations.length;
    const avgFps = 1 / avgDt;

    if (avgFps < FPS_DEGRADE_THRESHOLD && this.currentParticleCount > MIN_PARTICLE_COUNT) {
      const next = Math.max(MIN_PARTICLE_COUNT, this.currentParticleCount - PARTICLE_STEP);
      this.particleSystem.shrink(this.currentParticleCount - next);
      this.currentParticleCount = next;
    } else if (avgFps > FPS_RECOVER_THRESHOLD && this.currentParticleCount < this.targetParticleCount) {
      const next = Math.min(this.targetParticleCount, this.currentParticleCount + PARTICLE_STEP);
      this.particleSystem.grow(next - this.currentParticleCount, this._layout);
      this.currentParticleCount = next;
    }
  }

  _update(dt) {
    this.cycleTime += dt;

    const explosionActive = this.cycleTime >= EXPLOSION_IGNITION_DELAY && this.cycleTime < EXPLOSION_DURATION;
    const springFactorRaw = clamp01(
      (this.cycleTime - TRANSITION_START_TIME) / (TRANSITION_END_TIME - TRANSITION_START_TIME)
    );
    const formed = this.cycleTime >= TRANSITION_END_TIME;

    let dissolving = false;
    let dissolveFactor = 0;
    if (LOOP_ENABLED && this.cycleTime >= DISSOLVE_START) {
      dissolving = true;
      dissolveFactor = clamp01((this.cycleTime - DISSOLVE_START) / DISSOLVE_DURATION);
    }

    if (formed && !dissolving) {
      this.formedTime += dt;
    }

    const springFactor = dissolving ? springFactorRaw * (1 - dissolveFactor) : springFactorRaw;

    let beat = { curveValue: 0, isPeak: false, beatPhase: 0 };
    if (formed && !dissolving) {
      beat = this.heartbeat.update(this.formedTime);
    }
    this._lastBeat = beat;

    const { centerX, centerY } = this._layout;
    const particles = this.particleSystem.particles;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];

      if (this.cycleTime < EXPLOSION_IGNITION_DELAY) {
        // Dormant: sit exactly at the ignition point.
        continue;
      }

      if (!p.ignited) {
        this.physics.ignite(p);
        p.ignited = true;
      }

      if (explosionActive) {
        this.physics.stepExplosion(p, dt);
      }

      if (springFactor > 0 || formed) {
        let anchorX = p.baseTargetX;
        let anchorY = p.baseTargetY;

        if (formed && !dissolving) {
          const pulseScale = this.heartbeat.pulseScaleFor(p, beat.curveValue);
          anchorX = centerX + (p.baseTargetX - centerX) * pulseScale;
          anchorY = centerY + (p.baseTargetY - centerY) * pulseScale;

          if (this.heartbeat.shouldEscape(beat.isPeak, p)) {
            const escapeDx = p.baseTargetX - centerX;
            const escapeDy = p.baseTargetY - centerY;
            const escapeLen = Math.hypot(escapeDx, escapeDy) || 1;
            p.vx += (escapeDx / escapeLen) * 1.4;
            p.vy += (escapeDy / escapeLen) * 1.4;
          }
        }

        const orbitScale = formed ? 1 : 0.15; // suppress living jitter while still gathering
        this.physics.stepLivingMotion(p, dt, this.cycleTime, anchorX, anchorY, orbitScale);
        this.physics.stepGather(p, dt, springFactor, centerX, centerY, this.cycleTime);
      }

      if (dissolving) {
        this.physics.stepDissolve(p, dt, dissolveFactor);
      }

      this.physics.recordTrail(p);
    }

    // Loop reset.
    if (LOOP_ENABLED && this.cycleTime >= CYCLE_LENGTH) {
      this.cycleTime = 0;
      this.formedTime = 0;
      this.particleSystem.resetToExplosion(centerX, centerY);
      for (const p of this.particleSystem.particles) p.ignited = false;
    }
  }

  _render() {
    const ctx = this.renderer.ctx;
    const beat = this._lastBeat || { curveValue: 0, isPeak: false };

    // Trail persistence tuned per-phase: crisper during explosion/gather,
    // lusher once formed, and briefly longer right at heartbeat impact.
    let alpha;
    if (this.cycleTime < TRANSITION_END_TIME) {
      alpha = TRAIL_ALPHA_MAX;
    } else {
      const impactRelief = Math.max(0, beat.curveValue) * 0.045;
      alpha = clampRange(TRAIL_ALPHA_MIN + 0.02 - impactRelief, TRAIL_ALPHA_MIN * 0.7, TRAIL_ALPHA_MAX);
    }
    this.renderer.fadeFrame(alpha);

    if (this.cycleTime < EXPLOSION_IGNITION_DELAY) {
      const intensity = clamp01(this.cycleTime / EXPLOSION_IGNITION_DELAY);
      this.renderer.drawIgnitionPoint(this._layout.centerX, this._layout.centerY, intensity);
      return;
    }

    this.renderer.beginAdditive();
    const trailStretch = 1 + Math.max(0, beat.curveValue) * 0.6;
    const particles = this.particleSystem.particles;
    for (let i = 0; i < particles.length; i++) {
      this.renderer.drawParticle(particles[i], trailStretch);
    }
  }
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampRange(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
