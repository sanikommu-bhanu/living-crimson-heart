// ============================================================================
// CONSTANTS — Living Crimson Particle Heart
// All tunable simulation values live here so the entire piece can be
// re-balanced without touching engine logic.
// ============================================================================

// ---- Strict crimson-only palette (never deviate from this set) ----------
export const RED_PALETTE = [
  '#120000',
  '#250000',
  '#400000',
  '#5C0000',
  '#780000',
  '#960000',
  '#B00000',
  '#CC0000',
  '#E00000',
  '#F00000',
  '#FF1A1A'
];

// Palette expressed as RGB triples for fast interpolation without
// re-parsing hex strings inside the animation loop.
export const RED_PALETTE_RGB = [
  [18, 0, 0],
  [37, 0, 0],
  [64, 0, 0],
  [92, 0, 0],
  [120, 0, 0],
  [150, 0, 0],
  [176, 0, 0],
  [204, 0, 0],
  [224, 0, 0],
  [240, 0, 0],
  [255, 26, 26]
];

// ---- Particle population ---------------------------------------------------
export const PARTICLE_COUNT_DESKTOP = 560;
export const PARTICLE_COUNT_MOBILE = 420;
export const MIN_PARTICLE_COUNT = 260; // adaptive performance floor

// Layer distribution (fractions of total particle count, must sum to 1)
export const LAYER_WEIGHTS = {
  primary: 0.46,   // Layer 1 — primary filaments (the silhouette)
  inner: 0.28,     // Layer 2 — inner fibers
  edge: 0.16,      // Layer 3 — edge filaments
  beating: 0.10    // Layer 4 — beating particles
};

// ---- Heart geometry ---------------------------------------------------------
// Fraction of the smaller viewport dimension the heart should occupy.
export const HEART_HEIGHT_RATIO = 0.60; // 55-65% viewport height target
export const HEART_WIDTH_RATIO = 0.50;  // 45-55% viewport width target

// ---- Explosion (formation genesis) ------------------------------------------
export const EXPLOSION_START_TIME = 0.0;
export const EXPLOSION_DURATION = 1.2;      // seconds, 0.1s - 1.2s spec window
export const EXPLOSION_IGNITION_DELAY = 0.1; // tiny center point before burst
export const EXPLOSION_SPEED_MIN = 2.2;
export const EXPLOSION_SPEED_MAX = 9.5;
export const EXPLOSION_TANGENTIAL_MIN = -3.2;
export const EXPLOSION_TANGENTIAL_MAX = 3.2;
export const EXPLOSION_ROTATIONAL_FORCE = 0.55;

// ---- Transition into heart formation ----------------------------------------
export const TRANSITION_START_TIME = 1.1;
export const TRANSITION_END_TIME = 2.5;
export const SPRING_STRENGTH_MIN = 0.028;
export const SPRING_STRENGTH_MAX = 0.062;
export const DAMPING_MIN = 0.90;
export const DAMPING_MAX = 0.955;
export const FRICTION = 0.985; // applied pre-spring during free flight

// ---- Organic magnetic / tangential field ------------------------------------
export const TANGENTIAL_FORCE_MIN = 0.012;
export const TANGENTIAL_FORCE_MAX = 0.05;
export const ORBIT_STRENGTH = 0.6; // scales continuous post-formation orbit

// ---- Post-formation living motion -------------------------------------------
export const NOISE_STRENGTH = 0.35;
export const RADIAL_OSCILLATION_MIN = 0.6;
export const RADIAL_OSCILLATION_MAX = 2.4;
export const ORBIT_RADIUS_MIN = 0.6;
export const ORBIT_RADIUS_MAX = 3.4;

// ---- Heartbeat --------------------------------------------------------------
export const HEARTBEAT_INTERVAL = 1.05;      // seconds between beat onsets
export const HEARTBEAT_DURATION = 0.62;      // seconds a single beat lasts
export const PULSE_STRENGTH_MIN = 0.10;
export const PULSE_STRENGTH_MAX = 0.16;
export const BEATING_LAYER_EXTRA_PULSE = 1.8; // multiplier for Layer 4
export const BEAT_ESCAPE_CHANCE = 0.06;        // chance a beating particle briefly flares outward

// ---- Trails & rendering ------------------------------------------------------
export const TRAIL_ALPHA_MIN = 0.12;
export const TRAIL_ALPHA_MAX = 0.20;
export const GLOW_RADIUS_MIN = 2.5;
export const GLOW_RADIUS_MAX = 7.5;
export const CORE_SIZE_MIN = 0.7;
export const CORE_SIZE_MAX = 2.6;

// ---- Loop / lifecycle ---------------------------------------------------------
export const LOOP_ENABLED = false;
export const STEADY_STATE_DURATION = 26; // seconds of beating heart before optional dissolve
export const DISSOLVE_DURATION = 1.4;
export const RESET_HOLD_DURATION = 0.35;

// ---- Performance ---------------------------------------------------------------
export const TARGET_FPS = 60;
export const FPS_SAMPLE_WINDOW = 40; // frames used to compute rolling average
export const FPS_DEGRADE_THRESHOLD = 48; // below this, shed particles
export const FPS_RECOVER_THRESHOLD = 57; // above this, allow regrowth
export const PARTICLE_STEP = 24; // particles added/removed per adaptation step

// ---- Density shaping (heart regions, in parametric t-space & radial bias) -----
export const DENSITY_ZONES = {
  upperLobes: 1.15,
  indentation: 1.55,
  center: 1.9,
  lowerPoint: 1.35,
  outerEdge: 0.55
};
