// ============================================================================
// shaderChunks — the GLSL simulation library.
//
// The entire filament simulation is evaluated analytically on the GPU: given
// a filament id, an arc position along that filament and the clock, the shader
// returns a 3D point inside the beating heart volume. Nothing is stored
// between frames, which is what makes tens of thousands of moving nodes free.
//
// Numeric constants are injected from constants.js so the JS side and the
// shader can never drift apart.
// ============================================================================

import {
  HEART_DEPTH,
  HEART_TIP_TAPER,
  HEART_GROOVE_DEPTH,
  HEART_BODY_EXPONENT,
  FLOW_SPEED,
  FLOW_AMPLITUDE,
  NOISE_AMPLITUDE,
  NOISE_SCALE,
  NOISE_TIME_SCALE,
  INTERIOR_FREEDOM,
  PULSE_AMPLITUDE,
  PULSE_WAVE_DELAY,
  PULSE_BRIGHTNESS,
  BEAT_CURVE,
  HEARTBEAT_INTERVAL,
  HEARTBEAT_DURATION,
  GENESIS_IGNITE_END,
  GENESIS_BURST_START,
  GENESIS_GATHER_START,
  GENESIS_GATHER_END,
  GENESIS_BURST_SPEED_MIN,
  GENESIS_BURST_SPEED_MAX,
  GENESIS_BURST_DRAG,
  GENESIS_STRETCH_LAG,
  GENESIS_SWIRL
} from '../constants.js';

// Formats a JS number as a GLSL float literal (GLSL 1.00 has no implicit
// int->float promotion, so "1" would be a type error where "1.0" is not).
const f = (n) => {
  const s = Number(n).toFixed(6).replace(/0+$/, '');
  return s.endsWith('.') ? s + '0' : s;
};

// ---------------------------------------------------------------------------
// Hashing and noise
// ---------------------------------------------------------------------------

export const NOISE_CHUNK = /* glsl */ `
const float PI  = 3.14159265359;
const float TAU = 6.28318530718;

// Hoskins-style hash: four decorrelated randoms from one scalar seed.
vec4 hash41(float p) {
  vec4 p4 = fract(vec4(p) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p4 += dot(p4, p4.wzxy + 33.33);
  return fract((p4.xxyz + p4.yzzw) * p4.zywx);
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

// Smooth trilinear value noise. Cheaper than gradient noise and, at the
// amplitudes used here, indistinguishable once it is driving soft drift.
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 fr = fract(x);
  fr = fr * fr * (3.0 - 2.0 * fr);

  float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

  return mix(
    mix(mix(n000, n100, fr.x), mix(n010, n110, fr.x), fr.y),
    mix(mix(n001, n101, fr.x), mix(n011, n111, fr.x), fr.y),
    fr.z) * 2.0 - 1.0;
}

// Signed 3D drift field. Not divergence-free, but the amplitude is small
// enough that fibers wander without collapsing into clumps.
vec3 vnoise3(vec3 p) {
  return vec3(
    vnoise(p),
    vnoise(p + vec3(19.7, 4.3, 11.1)),
    vnoise(p - vec3(7.3, 13.9, 2.7)));
}

// Rotate v around an arbitrary unit axis (Rodrigues). Used to bend the
// gathering trajectories into arcs instead of straight lines.
vec3 rotateAxis(vec3 v, vec3 axis, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}
`;

// ---------------------------------------------------------------------------
// Heart volume
// ---------------------------------------------------------------------------

export const HEART_CHUNK = /* glsl */ `
// Classic parametric heart, normalized so x and y both span about [-1, 1]
// with the tip at y = -1 and the lobes at y = +1.
vec2 heartSilhouette(float th) {
  float st = sin(th);
  float x = 16.0 * st * st * st;
  float y = 13.0 * cos(th) - 5.0 * cos(2.0 * th) - 2.0 * cos(3.0 * th) - cos(4.0 * th);
  return vec2(x * 0.0625, (y + 2.5) * 0.06897);
}

// Half-thickness of the body at a point. The silhouette is lofted along z by
// this profile, which is what turns a flat cut-out into a plump 3D organ:
//   - the body falls off toward the rim so the surface closes smoothly,
//   - the bottom point tapers to a thin tip,
//   - a groove is carved down the middle so the two lobes read separately.
float heartHalfThickness(vec2 p, float r) {
  float tip = mix(${f(HEART_TIP_TAPER)}, 1.0, smoothstep(-1.02, -0.12, p.y));
  float gx = p.x / 0.17;
  float groove = 1.0 - ${f(HEART_GROOVE_DEPTH)} * exp(-gx * gx) * smoothstep(0.02, 0.55, p.y);
  float body = pow(max(0.0, 1.0 - r * r), ${f(HEART_BODY_EXPONENT)});
  return ${f(HEART_DEPTH)} * tip * groove * body;
}

// A point inside the volume in heart-space.
//   th : angle around the silhouette      [0, TAU)
//   r  : radial fill, 0 = core, 1 = rim   [0, 1]
//   u  : depth fill, -1 = back, +1 = front
vec3 heartVolume(float th, float r, float u) {
  vec2 p = heartSilhouette(th) * r;
  return vec3(p, heartHalfThickness(p, r) * u);
}
`;

// ---------------------------------------------------------------------------
// Cardiac beat envelope (mirrors HeartbeatController.js on the CPU)
// ---------------------------------------------------------------------------

export const BEAT_CHUNK = /* glsl */ `
// Asymmetric cardiac envelope over one beat: quick inward contraction,
// sharp outward impact, slow expansion, brief rest. x is normalized to the
// beat duration; anything outside [0,1] is the quiet gap between beats.
float beatCurve(float x) {
  if (x < 0.0 || x > 1.0) return 0.0;

  const float C_END = ${f(BEAT_CURVE.contractEnd)};
  const float I_END = ${f(BEAT_CURVE.impactEnd)};
  const float E_END = ${f(BEAT_CURVE.expandEnd)};
  const float DEPTH = ${f(BEAT_CURVE.contractDepth)};

  if (x <= C_END) {
    return -DEPTH * sin((x / C_END) * (PI * 0.5));
  }
  if (x <= I_END) {
    float l = (x - C_END) / (I_END - C_END);
    float e = l < 0.5 ? 4.0 * l * l * l : 1.0 - pow(-2.0 * l + 2.0, 3.0) * 0.5;
    return -DEPTH + e * (1.0 + DEPTH);
  }
  if (x <= E_END) {
    float l = (x - I_END) / (E_END - I_END);
    return 1.0 - pow(l, 1.8);
  }
  float l = (x - E_END) / (1.0 - E_END);
  return pow(1.0 - l, 2.0) * ${f(BEAT_CURVE.restLevel)};
}

// The envelope sampled at an absolute time on the beat clock. Nodes far from
// the core sample this at a delayed time, so the contraction visibly races
// outward through the filament volume instead of scaling everything at once.
float beatEnvelopeAt(float timeSec) {
  if (timeSec < 0.0) return 0.0;
  float phase = fract(timeSec / ${f(HEARTBEAT_INTERVAL)}) * ${f(HEARTBEAT_INTERVAL)};
  return beatCurve(phase / ${f(HEARTBEAT_DURATION)});
}
`;

// ---------------------------------------------------------------------------
// Filament paths
// ---------------------------------------------------------------------------

export const FILAMENT_CHUNK = /* glsl */ `
// Maps a filament id + arc position onto volume coordinates. Four archetypes
// are mixed through the population so the heart is woven rather than layered:
//
//   0  meridian  - dives in from the surface, through the core, out the far side
//   1  ring      - orbits the body at a roughly constant radius, tilting in depth
//   2  helix     - spirals through the volume, crossing everything else
//   3  sheath    - hugs the front or back skin, defining the surface
//
// Every archetype sweeps r and u along its length, so no filament sits in a
// single depth layer and crossings happen everywhere.
void filamentCoords(vec4 h0, vec4 h1, float s, out float th, out float r, out float u) {
  float kind = h0.w;
  float th0 = h0.x * TAU;
  float r0  = h0.y;
  float u0  = h0.z * 2.0 - 1.0;

  if (kind < 0.30) {
    // Meridian: r traces surface -> core -> surface across the strand.
    float bend = mix(0.25, 1.40, h1.x);
    th = th0 + (s - 0.5) * bend + 0.14 * sin(s * TAU + h1.y * TAU);
    r  = mix(0.05, 1.0, pow(abs(2.0 * s - 1.0), mix(0.70, 1.60, h1.z)));
    u  = mix(-1.0, 1.0, s) * mix(0.35, 1.0, h1.w);
  } else if (kind < 0.56) {
    // Ring: long arcs that wrap the silhouette, tilted through depth.
    float span = mix(1.30, TAU, h1.x);
    th = th0 + span * s;
    r  = clamp(r0 * 0.92 + 0.13 * sin(s * PI * mix(2.0, 6.0, h1.y) + h1.z * TAU), 0.05, 1.0);
    u  = u0 * cos(s * PI * mix(0.5, 2.0, h1.w));
  } else if (kind < 0.80) {
    // Helix: the primary source of visible weaving and crossings.
    float turns = mix(1.0, 4.0, h1.x);
    th = th0 + mix(0.60, 3.00, h1.y) * s;
    r  = mix(0.12, 0.99, 0.5 + 0.5 * sin(s * TAU * turns + h1.z * TAU));
    u  = sin(s * TAU * turns * mix(0.7, 1.3, h1.w) + h1.z * TAU);
  } else {
    // Sheath: runs out along the skin and back, |u| near 1.
    float side = u0 >= 0.0 ? 1.0 : -1.0;
    th = th0 + mix(0.50, 2.50, h1.x) * (s - 0.5);
    r  = 0.16 + 0.82 * sin(PI * clamp(s, 0.0, 1.0));
    u  = side * (0.84 + 0.16 * sin(s * PI * mix(1.0, 3.0, h1.y) + h1.z * TAU));
  }
}

// Continuous living motion: a wave traveling along the strand plus volumetric
// drift. The along-strand phase lag is what makes filaments whip like threads
// rather than wobble as rigid wires.
vec3 filamentDrift(vec3 p, float fid, float s, float r, float t, float octaves) {
  float freeMotion = 1.0 + ${f(INTERIOR_FREEDOM)} * (1.0 - r);

  float phase = t * ${f(FLOW_SPEED)} * TAU + fid * 0.0173 + s * mix(2.0, 7.0, fract(fid * 0.3721));
  vec3 wave = vec3(
    sin(phase * 1.00 + p.y * 3.10),
    sin(phase * 0.87 + p.z * 2.70 + 1.70),
    sin(phase * 1.13 + p.x * 3.40 + 3.10));

  vec3 d = wave * ${f(FLOW_AMPLITUDE)};

  if (octaves > 0.5) {
    vec3 q = p * ${f(NOISE_SCALE)} + vec3(0.0, 0.0, t * ${f(NOISE_TIME_SCALE)});
    d += vnoise3(q) * ${f(NOISE_AMPLITUDE)};
    if (octaves > 1.5) {
      d += vnoise3(q * 2.30 + vec3(t * ${f(NOISE_TIME_SCALE)} * 1.7, 0.0, 0.0)) * (${f(NOISE_AMPLITUDE)} * 0.45);
    }
  }

  return d * freeMotion;
}
`;

// ---------------------------------------------------------------------------
// Genesis: ignition -> burst -> curved gathering -> living heart
// ---------------------------------------------------------------------------

export const GENESIS_CHUNK = /* glsl */ `
// How assembled the heart is at time t. Smooth on both ends so filaments
// never snap between phases.
float genesisProgress(float t) {
  float w = smoothstep(${f(GENESIS_GATHER_START)}, ${f(GENESIS_GATHER_END)}, t);
  return w * w * (3.0 - 2.0 * w);
}

// Where a filament node is during the outward burst. Each filament flies
// along its own 3D direction and decelerates against drag; nodes further
// along the strand lag behind, stretching each filament into a comet streak.
vec3 genesisBurst(vec4 h0, vec4 h1, float s, float t, float gathered) {
  // Uniformly distributed direction on the sphere.
  float z = h1.x * 2.0 - 1.0;
  float a = h1.y * TAU;
  float rxy = sqrt(max(0.0, 1.0 - z * z));
  vec3 dir = vec3(rxy * cos(a), rxy * sin(a), z);

  float speed = mix(${f(GENESIS_BURST_SPEED_MIN)}, ${f(GENESIS_BURST_SPEED_MAX)}, h0.y);
  float lag = s * ${f(GENESIS_STRETCH_LAG)} * (1.0 - gathered);
  float te = max(0.0, t - ${f(GENESIS_BURST_START)} - lag);

  // Integrated velocity under linear drag: distance saturates instead of
  // running away, so the burst decelerates the way ejected matter would.
  float dist = speed * (1.0 - exp(-te * ${f(GENESIS_BURST_DRAG)})) / ${f(GENESIS_BURST_DRAG)};

  // A little tangential swirl so the burst spirals rather than radiating flat.
  vec3 tangent = normalize(cross(dir, vec3(0.0, 0.0, 1.0)) + vec3(0.001, 0.0, 0.0));
  dist = max(dist, 0.0);
  return dir * dist + tangent * sin(te * 2.2 + h1.z * TAU) * dist * 0.22 * h1.w;
}

// Blends burst position into the volume target along a curved, magnetic path.
// The interpolation happens in polar terms (direction slerped, radius eased)
// and is bent around the axis between the two directions, so filaments sweep
// in on arcs. At w = 1 this returns the target exactly.
vec3 genesisGather(vec3 burst, vec3 target, float w, float seed) {
  if (w >= 0.9995) return target;

  vec3 da = normalize(burst + vec3(0.0, 0.0, 1e-4));
  vec3 db = normalize(target + vec3(0.0, 0.0, 1e-4));

  vec3 blended = mix(da, db, w);
  if (dot(blended, blended) < 1e-6) blended = db;
  vec3 dm = normalize(blended);

  vec3 axis = cross(da, db);
  float axisLen = length(axis);
  if (axisLen > 1e-4) {
    axis /= axisLen;
    float swirlDir = seed < 0.5 ? -1.0 : 1.0;
    dm = rotateAxis(dm, axis, ${f(GENESIS_SWIRL)} * sin(PI * w) * swirlDir);
  }

  float la = length(burst);
  float lb = length(target);
  // Ease with a slight overshoot so filaments settle onto the body with a
  // spring-like recoil rather than arriving dead.
  float we = 1.0 - pow(1.0 - w, 3.0);
  float overshoot = 1.0 + 0.085 * sin(PI * w) * (1.0 - w);
  return dm * mix(la, lb, we) * overshoot;
}
`;

export const COMMON_CHUNK = NOISE_CHUNK + HEART_CHUNK + BEAT_CHUNK + FILAMENT_CHUNK + GENESIS_CHUNK;

export const GENESIS_TIMES = {
  igniteEnd: GENESIS_IGNITE_END,
  burstStart: GENESIS_BURST_START,
  gatherStart: GENESIS_GATHER_START,
  gatherEnd: GENESIS_GATHER_END
};

export const GLSL_NUM = f;
export const PULSE_GLSL = {
  amplitude: PULSE_AMPLITUDE,
  waveDelay: PULSE_WAVE_DELAY,
  brightness: PULSE_BRIGHTNESS
};
