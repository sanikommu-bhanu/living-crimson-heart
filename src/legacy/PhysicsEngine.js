// ============================================================================
// PhysicsEngine — per-particle force integration for every lifecycle phase:
// explosion launch, magnetic spring+tangential gathering, continuous living
// motion once formed, and the optional dissolve back to center for looping.
// ============================================================================

import {
  FRICTION,
  EXPLOSION_SPEED_MIN, EXPLOSION_SPEED_MAX,
  EXPLOSION_TANGENTIAL_MIN, EXPLOSION_TANGENTIAL_MAX,
  EXPLOSION_ROTATIONAL_FORCE,
  ORBIT_STRENGTH,
  NOISE_STRENGTH
} from '../constants.js';

// Cheap deterministic pseudo-noise (no allocations, no Math.random inside
// the hot loop) used to keep formed particles subtly alive without a full
// simplex-noise dependency.
function pseudoNoise(seed, t) {
  const s = Math.sin(seed * 12.9898 + t * 4.32) * 43758.5453;
  return s - Math.floor(s); // [0, 1)
}

export class PhysicsEngine {
  // Assigns launch velocity for a single particle at the moment of ignition.
  // Mixes radial + tangential components with per-particle spin so some
  // particles spiral, some shoot nearly straight, some stay close in.
  ignite(p) {
    const radialSpeed =
      EXPLOSION_SPEED_MIN +
      Math.pow(Math.random(), 1.6) * (EXPLOSION_SPEED_MAX - EXPLOSION_SPEED_MIN);
    const tangentialSpeed =
      EXPLOSION_TANGENTIAL_MIN +
      Math.random() * (EXPLOSION_TANGENTIAL_MAX - EXPLOSION_TANGENTIAL_MIN);

    const angle = p.explosionAngle;
    const rx = Math.cos(angle);
    const ry = Math.sin(angle);
    const tx = -ry;
    const ty = rx;

    p.vx = rx * radialSpeed * p.speed + tx * tangentialSpeed;
    p.vy = ry * radialSpeed * p.speed + ty * tangentialSpeed;
  }

  // Explosion phase: free-flight ballistic motion with friction and a
  // gentle rotational force so trajectories curve rather than shoot
  // perfectly straight.
  stepExplosion(p, dt) {
    // Rotational force: perpendicular acceleration proportional to spin.
    const speedMag = Math.hypot(p.vx, p.vy) || 0.0001;
    const perpX = -p.vy / speedMag;
    const perpY = p.vx / speedMag;
    const rot = EXPLOSION_ROTATIONAL_FORCE * p.explosionSpin * dt * 60;

    p.vx += perpX * rot * 0.02;
    p.vy += perpY * rot * 0.02;

    p.vx *= Math.pow(FRICTION, dt * 60);
    p.vy *= Math.pow(FRICTION, dt * 60);

    p.x += p.vx * dt * 60;
    p.y += p.vy * dt * 60;
  }

  // Gathering / formed phase: spring toward the (pulse-adjusted) target
  // with a tangential "magnetic field" component so particles curve and
  // settle into orbit rather than beelining straight to their spot.
  stepGather(p, dt, springFactor, centerX, centerY, time) {
    const dx = p.targetX - p.x;
    const dy = p.targetY - p.y;

    const spring = p.springStrength * springFactor;
    p.vx += dx * spring;
    p.vy += dy * spring;

    // Tangential magnetic field — perpendicular to the vector from the
    // heart's center, so particles sweep around rather than travel
    // radially straight in.
    const rcx = p.x - centerX;
    const rcy = p.y - centerY;
    const dist = Math.hypot(rcx, rcy) || 1;
    const tanX = -rcy / dist;
    const tanY = rcx / dist;
    const tangentialPull = p.tangentialForce * p.rotationSign * springFactor;
    p.vx += tanX * tangentialPull;
    p.vy += tanY * tangentialPull;

    p.vx *= Math.pow(p.damping, dt * 60);
    p.vy *= Math.pow(p.damping, dt * 60);

    p.x += p.vx * dt * 60;
    p.y += p.vy * dt * 60;
  }

  // Continuous "living" jitter applied on top of the spring pull once the
  // heart is essentially formed: orbital drift + subtle noise + radial
  // breathing, all individualized per particle so nothing reads as
  // mechanically synchronized.
  // `anchorX/anchorY` is the pulse-adjusted base target (computed by the
  // HeartbeatController upstream) rather than the raw baseTargetX/Y, so the
  // living jitter rides on top of the current heartbeat displacement.
  stepLivingMotion(p, dt, time, anchorX, anchorY, orbitStrengthScale = 1) {
    const orbitAngle = time * p.orbitSpeed * 0.6 + p.randomOffset;
    const orbitX = Math.cos(orbitAngle) * p.orbitRadius * ORBIT_STRENGTH * orbitStrengthScale;
    const orbitY = Math.sin(orbitAngle) * p.orbitRadius * ORBIT_STRENGTH * orbitStrengthScale;

    const n1 = pseudoNoise(p.randomOffset, time * p.frequency) - 0.5;
    const n2 = pseudoNoise(p.randomOffset + 91.7, time * p.frequency * 0.83) - 0.5;

    const radial = Math.sin(time * p.frequency + p.phase) * p.radialOscAmp * 0.5;

    p.targetX = anchorX + orbitX + n1 * NOISE_STRENGTH + radial * 0.15;
    p.targetY = anchorY + orbitY + n2 * NOISE_STRENGTH + radial * 0.15;
  }

  // Dissolve phase (looping only): gently release particles from their
  // spring so they drift and fade back toward re-ignition, avoiding a hard
  // visual cut between cycles.
  stepDissolve(p, dt, dissolveFactor) {
    p.vx *= Math.pow(0.965, dt * 60);
    p.vy *= Math.pow(0.965, dt * 60);
    p.vx += (Math.random() - 0.5) * 0.06 * dissolveFactor;
    p.vy += (Math.random() - 0.5) * 0.06 * dissolveFactor - 0.02 * dissolveFactor;
    p.x += p.vx * dt * 60;
    p.y += p.vy * dt * 60;
  }

  // Records the particle's current position into its small ring-buffer
  // trail history, used by the Renderer to draw fading filament strokes.
  recordTrail(p) {
    const len = p.trailX.length;
    p.trailHead = (p.trailHead + 1) % len;
    p.trailX[p.trailHead] = p.x;
    p.trailY[p.trailHead] = p.y;
    if (p.trailFilled < len) p.trailFilled++;
  }
}

