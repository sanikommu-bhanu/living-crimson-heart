// ============================================================================
// HeartbeatController — produces an asymmetric, cardiac-like pulse curve
// (quick contraction -> strong impact -> slower expansion -> brief rest)
// rather than a plain sine wave, and exposes the current pulse state for
// the physics + renderer to react to (target scaling, trail stretch,
// brightness boost, occasional particle "escape" flares).
// ============================================================================

import {
  HEARTBEAT_INTERVAL,
  HEARTBEAT_DURATION,
  PULSE_STRENGTH_MIN,
  PULSE_STRENGTH_MAX,
  BEAT_ESCAPE_CHANCE
} from './constants.js';

// Four-segment asymmetric envelope, t normalized to [0, 1] across the
// active beat duration (HEARTBEAT_DURATION). Returns a signed value:
// negative = brief inward contraction, positive = outward impact/expansion.
function heartbeatCurve(t) {
  if (t < 0 || t > 1) return 0;

  // Segment boundaries (fractions of the beat duration)
  const CONTRACT_END = 0.10;   // quick contraction
  const IMPACT_END = 0.28;     // strong impact (sharp rise)
  const EXPAND_END = 0.72;     // slower expansion / decay
  // remainder -> brief rest, implicitly returns toward 0

  if (t <= CONTRACT_END) {
    // Quick contraction: ease-out dip to a small negative value.
    const local = t / CONTRACT_END;
    return -0.28 * Math.sin(local * Math.PI * 0.5);
  }

  if (t <= IMPACT_END) {
    // Strong impact: fast rise from the contraction trough up to the peak,
    // using an ease-in-out cubic for a sharp but not linear snap.
    const local = (t - CONTRACT_END) / (IMPACT_END - CONTRACT_END);
    const eased = local < 0.5
      ? 4 * local * local * local
      : 1 - Math.pow(-2 * local + 2, 3) / 2;
    return -0.28 + eased * 1.28; // from -0.28 up to 1.0
  }

  if (t <= EXPAND_END) {
    // Slower expansion: gentle decay from the peak back down, ease-out.
    const local = (t - IMPACT_END) / (EXPAND_END - IMPACT_END);
    const eased = 1 - Math.pow(local, 1.8);
    return eased; // 1.0 decaying toward 0
  }

  // Brief rest: settle smoothly to baseline.
  const local = (t - EXPAND_END) / (1 - EXPAND_END);
  const eased = Math.pow(1 - local, 2);
  return eased * 0.08;
}

export class HeartbeatController {
  constructor() {
    this.pulseStrength = (PULSE_STRENGTH_MIN + PULSE_STRENGTH_MAX) / 2;
    this.lastBeatValue = 0;
    this.peakFiredThisBeat = false;
  }

  // `time` is total elapsed seconds since the heart finished forming.
  // Returns { curveValue, isPeak, beatPhase }.
  update(time) {
    const beatIndex = Math.floor(time / HEARTBEAT_INTERVAL);
    const beatStart = beatIndex * HEARTBEAT_INTERVAL;
    const localTime = time - beatStart;
    const t = localTime / HEARTBEAT_DURATION;

    if (t > 1) {
      this.lastBeatValue = 0;
      this.peakFiredThisBeat = false;
      return { curveValue: 0, isPeak: false, beatPhase: 1 };
    }

    const curveValue = heartbeatCurve(t);

    // Detect the impact peak once per beat (used to trigger "escape"
    // flares on a small subset of beating-layer particles).
    let isPeak = false;
    if (!this.peakFiredThisBeat && curveValue >= 0.94) {
      isPeak = true;
      this.peakFiredThisBeat = true;
    }
    if (t < 0.05) this.peakFiredThisBeat = false;

    this.lastBeatValue = curveValue;
    return { curveValue, isPeak, beatPhase: t };
  }

  // Per-particle effective pulse scale factor, combining the global curve
  // value, global pulse strength, and that particle's individual
  // sensitivity (pulseGain — beating-layer particles respond harder).
  pulseScaleFor(particle, curveValue) {
    return 1 + this.pulseStrength * curveValue * particle.pulseGain * 0.35;
  }

  // Whether a beating-layer particle should get a brief outward "escape"
  // kick this frame (only meaningful right at the impact peak).
  shouldEscape(isPeak, particle) {
    return isPeak && particle.isBeating && Math.random() < BEAT_ESCAPE_CHANCE;
  }
}
