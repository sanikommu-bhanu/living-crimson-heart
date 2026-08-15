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

// ============================================================================
// GPU FILAMENT ENGINE — constants for the WebGL volumetric heart.
//
// Everything below drives the GLSL filament shader. Values marked "(GLSL)"
// are injected verbatim into the shader source at compile time by
// shaderChunks.js, so this file stays the single source of truth for the
// simulation numbers even though the math is evaluated on the GPU.
// ============================================================================

// ---- Quality ladder ---------------------------------------------------------
// Each rung trades filament count / resolution for frame time. The controller
// walks down on sustained slow frames and back up when there is headroom.
export const QUALITY_LEVELS = [
  { filaments: 2600, renderScale: 1.00, bloomOctaves: 2, noiseOctaves: 2 },
  { filaments: 2050, renderScale: 0.88, bloomOctaves: 2, noiseOctaves: 2 },
  { filaments: 1500, renderScale: 0.76, bloomOctaves: 1, noiseOctaves: 1 },
  { filaments: 1000, renderScale: 0.66, bloomOctaves: 1, noiseOctaves: 1 }
];
export const QUALITY_START_DESKTOP = 0;
export const QUALITY_START_MOBILE = 2;

// Nodes per filament. Baked into the static geometry, so it is chosen once at
// startup and never changes; filament COUNT is what adapts at runtime.
export const FILAMENT_NODES_DESKTOP = 34;
export const FILAMENT_NODES_MOBILE = 24;

// ---- Heart volume (GLSL) ----------------------------------------------------
// The volume is the 2D parametric heart silhouette lofted along z with a
// thickness profile, giving a plump 3D body rather than a flat cut-out.
export const HEART_DEPTH = 0.62;        // max half-thickness in heart units
export const HEART_TIP_TAPER = 0.34;    // thickness multiplier at the bottom point
export const HEART_GROOVE_DEPTH = 0.42; // front/back cleft between the lobes
export const HEART_BODY_EXPONENT = 0.38;// lower = fuller body, rounder rim

// ---- Camera -----------------------------------------------------------------
export const CAMERA_FOCAL = 4.2;        // perspective focal length in heart units
export const HEART_FIT_HEIGHT = 0.66;   // fraction of viewport height the heart fills
export const HEART_FIT_WIDTH = 0.74;    // fraction of viewport width (whichever binds first)
export const ROTATION_AMPLITUDE = 0.42; // radians of yaw sway
export const ROTATION_PERIOD = 19.0;    // seconds per full yaw sway cycle
export const TILT_AMPLITUDE = 0.11;     // radians of pitch bob
export const TILT_PERIOD = 13.0;

// ---- Living motion (GLSL) ---------------------------------------------------
export const FLOW_SPEED = 0.42;         // traveling-wave speed along each strand
export const FLOW_AMPLITUDE = 0.052;    // amplitude of the along-strand ripple
export const NOISE_AMPLITUDE = 0.075;   // amplitude of volumetric drift noise
export const NOISE_SCALE = 1.9;         // spatial frequency of the drift noise
export const NOISE_TIME_SCALE = 0.22;
export const INTERIOR_FREEDOM = 1.35;   // extra motion allowed to interior fibers

// ---- Beat propagation (GLSL) -----------------------------------------------
export const PULSE_AMPLITUDE = 0.115;   // radial displacement at full beat
export const PULSE_WAVE_DELAY = 0.19;   // seconds of delay per heart-unit of radius
export const PULSE_BRIGHTNESS = 1.25;   // extra emission riding the pulse front
export const BEAT_CURVE = {             // segment boundaries of the cardiac envelope
  contractEnd: 0.10,
  impactEnd: 0.28,
  expandEnd: 0.72,
  contractDepth: 0.28,
  restLevel: 0.08
};

// ---- Formation timeline (seconds, GLSL) -------------------------------------
export const GENESIS_IGNITE_END = 0.45;  // tiny dark-red core burns alone until here
export const GENESIS_BURST_START = 0.42;  // explosive outward fiber motion begins
export const GENESIS_GATHER_START = 1.05; // curved magnetic gathering begins
export const GENESIS_GATHER_END = 3.40;   // filament heart fully assembled
export const GENESIS_BURST_SPEED_MIN = 0.95;
export const GENESIS_BURST_SPEED_MAX = 2.75;
export const GENESIS_BURST_DRAG = 2.35;   // higher = burst decelerates sooner
export const GENESIS_STRETCH_LAG = 0.30;  // per-filament trailing lag -> comet streaks
export const GENESIS_SWIRL = 1.15;        // radians of curvature in the gather arc

// ---- Rendering --------------------------------------------------------------
export const FILAMENT_WIDTH = 1.45;      // base ribbon half-width in device px
export const FILAMENT_WIDTH_MOBILE = 1.15;
export const LINE_ENERGY = 0.115;        // emission per filament fragment
export const CORE_SHARPNESS = 3.4;       // cross-section falloff: higher = sharper
export const DEPTH_FADE = 0.55;          // how much back fibers dim vs front fibers
export const TRAIL_DECAY = 0.885;        // per-frame @60fps persistence of the trail buffer
export const TRAIL_DECAY_BEAT = 0.93;    // trails stretch on the beat impact
export const BLOOM_THRESHOLD = 0.22;
export const BLOOM_STRENGTH = 0.55;
export const EXPOSURE = 1.55;
export const VIGNETTE = 0.34;

// ---- Adaptive performance ----------------------------------------------------
export const QUALITY_SAMPLE_FRAMES = 45;
export const QUALITY_DOWN_FPS = 46;
export const QUALITY_UP_FPS = 58;
export const QUALITY_HOLD_SECONDS = 2.0;
