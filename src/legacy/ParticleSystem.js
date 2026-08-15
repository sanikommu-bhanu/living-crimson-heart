// ============================================================================
// ParticleSystem — owns the particle population: creation, per-layer target
// layout on the heart curve, and adaptive resizing of the population for
// performance. Physics stepping itself lives in PhysicsEngine.
// ============================================================================

import {
  LAYER_WEIGHTS,
  SPRING_STRENGTH_MIN, SPRING_STRENGTH_MAX,
  DAMPING_MIN, DAMPING_MAX,
  TANGENTIAL_FORCE_MIN, TANGENTIAL_FORCE_MAX,
  ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX,
  RADIAL_OSCILLATION_MIN, RADIAL_OSCILLATION_MAX,
  TRAIL_ALPHA_MIN,
  CORE_SIZE_MIN, CORE_SIZE_MAX,
  GLOW_RADIUS_MIN, GLOW_RADIUS_MAX,
  BEATING_LAYER_EXTRA_PULSE,
  RED_PALETTE_RGB
} from '../constants.js';
import { heartRaw, heartToPixel, densityWeightForT, radialDensityWeight } from './HeartCurve.js';

let particleIdCounter = 0;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function pickWeightedT() {
  // Rejection-sample t in [0, 2*PI) using densityWeightForT as the
  // acceptance probability envelope. This concentrates points in the
  // lobes / indentation / lower point without ever looking evenly spaced.
  const maxWeight = 2.4; // slightly above the theoretical max of densityWeightForT
  for (let attempts = 0; attempts < 24; attempts++) {
    const t = Math.random() * Math.PI * 2;
    const w = densityWeightForT(t);
    if (Math.random() * maxWeight <= w) return t;
  }
  return Math.random() * Math.PI * 2;
}

// Builds a single particle's static "identity" properties (the ones that
// don't change with layout/resize): everything about how it individually
// moves, trails, and glows.
function createIdentity(layer) {
  particleIdCounter += 1;

  const isBeating = layer === 'beating';
  const isEdge = layer === 'edge';
  const isInner = layer === 'inner';

  const speed = rand(0.55, 1.6) * (isEdge ? 1.25 : 1);
  const brightness = isEdge
    ? rand(0.35, 0.62)
    : isInner
      ? rand(0.45, 0.78)
      : rand(0.55, 1.0);

  const trailLength = isEdge
    ? rand(0.65, 1.0)
    : isBeating
      ? rand(0.4, 0.85)
      : rand(0.25, 0.7);

  return {
    id: particleIdCounter,
    layer,
    isBeating,

    // Kinematics — populated with real values by resetToExplosion()
    x: 0, y: 0, vx: 0, vy: 0,
    targetX: 0, targetY: 0,
    baseTargetX: 0, baseTargetY: 0,

    // Rendering identity
    size: layer === 'primary'
      ? rand(CORE_SIZE_MIN + 0.4, CORE_SIZE_MAX)
      : rand(CORE_SIZE_MIN, CORE_SIZE_MAX * 0.75),
    brightness,
    speed,
    trailLength,
    glowRadius: rand(GLOW_RADIUS_MIN, isEdge ? GLOW_RADIUS_MAX * 0.75 : GLOW_RADIUS_MAX),
    colorMix: Math.min(1, Math.max(0, brightness + rand(-0.12, 0.12))),

    // Oscillation identity (never-fully-static living motion)
    phase: rand(0, Math.PI * 2),
    frequency: rand(0.35, 1.15),
    orbitRadius: rand(ORBIT_RADIUS_MIN, ORBIT_RADIUS_MAX) * (isEdge ? 1.4 : 1),
    orbitSpeed: rand(0.3, 1.3) * (Math.random() < 0.5 ? 1 : -1),
    radialOscAmp: rand(RADIAL_OSCILLATION_MIN, RADIAL_OSCILLATION_MAX),
    randomOffset: rand(0, 1000),

    // Physics individuality
    springStrength: rand(SPRING_STRENGTH_MIN, SPRING_STRENGTH_MAX) * (isBeating ? 0.9 : 1),
    damping: rand(DAMPING_MIN, DAMPING_MAX),
    tangentialForce: rand(TANGENTIAL_FORCE_MIN, TANGENTIAL_FORCE_MAX) * (isEdge ? 1.6 : 1),
    rotationSign: Math.random() < 0.5 ? 1 : -1,

    // Explosion identity
    explosionAngle: rand(0, Math.PI * 2),
    explosionSpeed: 0, // assigned at explosion reset time (depends on distance profile)
    explosionSpin: rand(-1, 1),

    // Heartbeat response
    pulseGain: isBeating ? BEATING_LAYER_EXTRA_PULSE : rand(0.55, 1.0),
    escapeTimer: 0,

    // Trail history buffer (ring buffer of recent positions for filament rendering)
    trailX: new Float32Array(6),
    trailY: new Float32Array(6),
    trailHead: 0,
    trailFilled: 0
  };
}

export class ParticleSystem {
  constructor(totalCount) {
    this.particles = [];
    this.setPopulation(totalCount);
  }

  // Rebuilds the full particle array to match `totalCount`, distributing
  // across the four behavioral layers per LAYER_WEIGHTS.
  setPopulation(totalCount) {
    const counts = this._layerCounts(totalCount);
    const particles = [];
    for (const layer of Object.keys(counts)) {
      for (let i = 0; i < counts[layer]; i++) {
        particles.push(createIdentity(layer));
      }
    }
    this.particles = particles;
  }

  // Adds `n` new particles (used by adaptive performance scaling), roughly
  // preserving the existing layer proportions.
  grow(n, layout) {
    const layers = Object.keys(LAYER_WEIGHTS);
    for (let i = 0; i < n; i++) {
      const layer = layers[i % layers.length];
      const p = createIdentity(layer);
      this.particles.push(p);
    }
    if (layout) this.layoutTargets(layout.centerX, layout.centerY, layout.width, layout.height);
  }

  // Removes `n` particles (adaptive performance scaling), preferring to
  // remove from the edge/inner layers first since they're least critical
  // to silhouette recognizability.
  shrink(n) {
    const priority = { edge: 0, inner: 1, beating: 2, primary: 3 };
    this.particles.sort((a, b) => priority[a.layer] - priority[b.layer]);
    this.particles.splice(0, Math.min(n, Math.max(0, this.particles.length - 120)));
  }

  _layerCounts(totalCount) {
    const counts = {};
    let assigned = 0;
    const keys = Object.keys(LAYER_WEIGHTS);
    keys.forEach((key, idx) => {
      if (idx === keys.length - 1) {
        counts[key] = totalCount - assigned;
      } else {
        const c = Math.round(totalCount * LAYER_WEIGHTS[key]);
        counts[key] = c;
        assigned += c;
      }
    });
    return counts;
  }

  // Computes baseTargetX/Y (and initializes targetX/Y to match) for every
  // particle given the current viewport layout. Called on init and resize.
  layoutTargets(centerX, centerY, width, height) {
    for (const p of this.particles) {
      const target = this._targetForParticle(p, centerX, centerY, width, height);
      p.baseTargetX = target.x;
      p.baseTargetY = target.y;
      p.targetX = target.x;
      p.targetY = target.y;
    }
  }

  _targetForParticle(p, centerX, centerY, width, height) {
    if (p.layer === 'primary' || p.layer === 'beating') {
      const t = pickWeightedT();
      const raw = heartRaw(t);
      // slight perpendicular jitter so the silhouette reads as a bundle
      // of fibers rather than a single infinitely-thin line
      const jitterAmount = rand(-0.35, 0.35);
      const jt = t + 0.01;
      const rawNext = heartRaw(jt);
      const dx = rawNext.x - raw.x;
      const dy = rawNext.y - raw.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const jittered = {
        x: raw.x + nx * jitterAmount,
        y: raw.y + ny * jitterAmount
      };
      return heartToPixel(jittered.x, jittered.y, centerX, centerY, width, height);
    }

    if (p.layer === 'inner') {
      const t = pickWeightedT();
      const raw = heartRaw(t);
      // Pull the point toward the geometric center by a random radial
      // fraction, biased toward the interior via radialDensityWeight.
      let r = Math.random();
      r = 1 - Math.pow(1 - r, 1.6 + radialDensityWeight(r) * 0.15);
      const innerX = raw.x * (1 - r) * rand(0.15, 0.55);
      const innerY = raw.y * (1 - r) * rand(0.15, 0.55);
      return heartToPixel(innerX, innerY, centerX, centerY, width, height);
    }

    // edge layer: sample the curve and push slightly outward along the
    // local normal for a wispier, looser boundary
    const t = pickWeightedT();
    const raw = heartRaw(t);
    const jt = t + 0.01;
    const rawNext = heartRaw(jt);
    const dx = rawNext.x - raw.x;
    const dy = rawNext.y - raw.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const push = rand(0.4, 1.4);
    const outward = {
      x: raw.x + nx * push,
      y: raw.y + ny * push
    };
    return heartToPixel(outward.x, outward.y, centerX, centerY, width, height);
  }

  // Resets every particle to the pre-explosion center point, ready to
  // launch outward in the explosion phase. Assigns per-particle explosion
  // velocity profiles so trajectories vary (spiral / near-straight / short).
  resetToExplosion(centerX, centerY) {
    for (const p of this.particles) {
      p.x = centerX;
      p.y = centerY;
      p.vx = 0;
      p.vy = 0;
      p.explosionAngle = rand(0, Math.PI * 2);
      p.explosionSpin = rand(-1, 1);
      p.escapeTimer = 0;
      p.trailFilled = 0;
      p.trailHead = 0;
    }
  }

  colorForBrightness(mix) {
    const idx = Math.min(
      RED_PALETTE_RGB.length - 1,
      Math.max(0, Math.round(mix * (RED_PALETTE_RGB.length - 1)))
    );
    return RED_PALETTE_RGB[idx];
  }
}
