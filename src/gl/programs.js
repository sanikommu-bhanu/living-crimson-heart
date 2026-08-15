// ============================================================================
// programs — GLSL sources for every pass.
//
// Pass order per frame:
//   1. filament  -> additive scalar ENERGY into an HDR buffer (no color yet)
//   2. trail     -> energy blended into a persistent feedback buffer
//   3. bloom     -> threshold + separable blur at 1/4 and 1/8 resolution
//   4. composite -> the only pass that assigns color, through a crimson ramp
//
// Keeping color out of the accumulation passes is what makes the strict
// palette provable rather than hopeful: overlapping filaments add *energy*,
// and energy can only ever climb the red ramp. There is no code path by which
// additive blending can push the image toward white.
// ============================================================================

import { COMMON_CHUNK, GLSL_NUM as f } from './shaderChunks.js';
import {
  CAMERA_FOCAL,
  LINE_ENERGY,
  CORE_SHARPNESS,
  DEPTH_FADE,
  PULSE_AMPLITUDE,
  PULSE_WAVE_DELAY,
  PULSE_BRIGHTNESS,
  GENESIS_IGNITE_END,
  GENESIS_BURST_START,
  BLOOM_THRESHOLD,
  VIGNETTE
} from '../constants.js';

const PRECISION = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
`;

// ---------------------------------------------------------------------------
// Pass 1 — filaments
// ---------------------------------------------------------------------------

export const FILAMENT_VERT = /* glsl */ `
precision highp float;

attribute float a_fid;   // filament index
attribute float a_s;     // arc position along the filament, 0..1
attribute float a_side;  // ribbon expansion side, -1 or +1

uniform vec2  u_resolution;   // drawing buffer size, device px
uniform float u_scale;        // device px per heart unit
uniform mat3  u_rotation;
uniform float u_time;         // seconds since genesis started
uniform float u_beatTime;     // seconds on the beat clock (<0 before forming)
uniform float u_ds;           // arc step to the next node
uniform float u_width;        // base ribbon half-width, device px
uniform float u_noiseOctaves;
uniform float u_energy;       // global emission scale

varying float v_edge;
varying float v_energy;
varying float v_nearness;

${COMMON_CHUNK}

// Full evaluation of one filament node in heart space.
vec3 fiberPosition(float fid, float s, vec4 h0, vec4 h1, float t, out float rOut, out float beatOut) {
  float th, r, u;
  filamentCoords(h0, h1, s, th, r, u);
  rOut = r;

  vec3 target = heartVolume(th, r, u);
  target += filamentDrift(target, fid, s, r, t, u_noiseOctaves);

  // --- beat, propagating outward from the core ---
  float beat = 0.0;
  if (u_beatTime >= 0.0) {
    float radius = length(target);
    beat = beatEnvelopeAt(u_beatTime - radius * ${f(PULSE_WAVE_DELAY)});
    vec3 outward = normalize(target + vec3(0.0, 0.0, 1e-5));
    target += outward * beat * ${f(PULSE_AMPLITUDE)} * (0.35 + 0.65 * radius);
    // Squash slightly along y on the contraction, the way a ventricle does.
    target.y *= 1.0 - beat * 0.022;
  }
  beatOut = beat;

  // --- genesis ---
  float w = genesisProgress(t);
  if (w < 0.9995) {
    vec3 burst = genesisBurst(h0, h1, s, t, w);
    // Before the burst begins everything is compressed into a tiny core.
    float ignite = smoothstep(${f(GENESIS_BURST_START)} - 0.32, ${f(GENESIS_BURST_START)} + 0.10, t);
    burst *= ignite;
    burst += normalize(target + vec3(0.0, 0.0, 1e-5)) * mix(0.012, 0.0, ignite);
    target = genesisGather(burst, target, w, h1.z);
  }

  return target;
}

// Screen projection. A manual perspective divide (rather than a full matrix)
// keeps the heart's on-screen size exactly controllable at any aspect ratio,
// while still giving true near/far scaling.
vec3 project(vec3 q) {
  float persp = ${f(CAMERA_FOCAL)} / max(0.35, ${f(CAMERA_FOCAL)} - q.z);
  return vec3(q.xy * u_scale * persp, persp);
}

void main() {
  vec4 h0 = hash41(a_fid * 1.7 + 3.1);
  vec4 h1 = hash41(a_fid * 2.3 + 91.7);

  float t = u_time;
  float r0, r1, beat, beatN;

  vec3 p0 = fiberPosition(a_fid, a_s, h0, h1, t, r0, beat);
  vec3 p1 = fiberPosition(a_fid, a_s + u_ds, h0, h1, t, r1, beatN);

  vec3 q0 = u_rotation * p0;
  vec3 q1 = u_rotation * p1;

  vec3 s0 = project(q0);
  vec3 s1 = project(q1);

  // Expand the segment into a screen-space ribbon. Vertices are shared
  // between adjacent segments, so the ribbon stays continuous along the
  // whole filament.
  vec2 dir = s1.xy - s0.xy;
  float dirLen = length(dir);
  dir = dirLen > 1e-5 ? dir / dirLen : vec2(1.0, 0.0);
  vec2 normal = vec2(-dir.y, dir.x);

  // Depth cues: nearer fibers are wider and brighter, far fibers sink into
  // deep red. This, plus the perspective scale, is what reads as volume.
  float nearness = clamp(q0.z * 0.8 + 0.5, 0.0, 1.0);
  float depthDim = mix(1.0 - ${f(DEPTH_FADE)}, 1.0, nearness);

  // Width follows the perspective factor, so near fibers are visibly thicker.
  float halfWidth = u_width * clamp(s0.z, 0.6, 1.6) * mix(0.92, 1.12, r0);
  halfWidth = max(0.55, halfWidth);

  vec2 screen = s0.xy + normal * a_side * halfWidth;
  gl_Position = vec4(screen / (u_resolution * 0.5), 0.0, 1.0);

  // --- emission ---
  float e = ${f(LINE_ENERGY)} * u_energy * depthDim;

  // Interior fibers carry a touch more emission so the heart never reads as
  // a hollow shell; rim fibers stay sharp but slightly cooler.
  e *= mix(1.22, 0.86, r0);

  // The pulse front glows as it passes through the volume.
  e *= 1.0 + max(beat, 0.0) * ${f(PULSE_BRIGHTNESS)};

  // Genesis brightness: a dim ember, a bright burst, then a settled body.
  float ignite = smoothstep(0.0, ${f(GENESIS_IGNITE_END)}, t);
  float burstFlash = 1.0 + 1.35 * exp(-max(0.0, t - ${f(GENESIS_BURST_START)}) * 2.6) *
                     step(${f(GENESIS_BURST_START)}, t);
  e *= mix(0.22, 1.0, ignite) * burstFlash;

  // Stretched filaments should not also get brighter, so normalize a little
  // against segment length in screen space.
  e *= mix(1.0, 0.72, clamp(dirLen / 90.0, 0.0, 1.0));

  v_edge = a_side;
  v_energy = e;
  // Nearness rides along so the composite can bias hue by depth without ever
  // needing a color decision in this pass.
  v_nearness = nearness;
}
`;

export const FILAMENT_FRAG = /* glsl */ `
${PRECISION}

varying float v_edge;
varying float v_energy;
varying float v_nearness;

uniform float u_sharpness;
uniform float u_energyScale;

void main() {
  // Cross-section profile: a sharp core with a soft shoulder. This is what
  // gives every filament a crisp line and its own small halo without any
  // extra geometry.
  float d = abs(v_edge);
  float core = exp(-u_sharpness * d * d);
  float shoulder = exp(-1.15 * d * d) * 0.30;
  float e = v_energy * (core + shoulder);

  // R: total energy. G: energy weighted by depth, used later to pick between
  // the deep and hot ends of the crimson ramp. No color is decided here.
  gl_FragColor = vec4(e, e * v_nearness, 0.0, 1.0) * u_energyScale;
}
`;

// ---------------------------------------------------------------------------
// Fullscreen post passes
// ---------------------------------------------------------------------------

export const QUAD_VERT = /* glsl */ `
precision highp float;
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

// Persistent trails: the feedback buffer decays a little each frame and the
// new filament energy is added on top, so moving fibers leave streaks and
// crossings stay lit for a while after the strands have moved on.
export const TRAIL_FRAG = /* glsl */ `
${PRECISION}
varying vec2 v_uv;
uniform sampler2D u_previous;
uniform sampler2D u_current;
uniform float u_decay;

void main() {
  vec4 prev = texture2D(u_previous, v_uv);
  vec4 cur = texture2D(u_current, v_uv);
  gl_FragColor = vec4(prev.rgb * u_decay + cur.rgb, 1.0);
}
`;

export const BRIGHT_FRAG = /* glsl */ `
${PRECISION}
varying vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_texel;
uniform float u_threshold;

void main() {
  // 4-tap box downsample, then a soft knee above the threshold.
  vec3 s = texture2D(u_source, v_uv + u_texel * vec2(-0.5, -0.5)).rgb;
  s += texture2D(u_source, v_uv + u_texel * vec2( 0.5, -0.5)).rgb;
  s += texture2D(u_source, v_uv + u_texel * vec2(-0.5,  0.5)).rgb;
  s += texture2D(u_source, v_uv + u_texel * vec2( 0.5,  0.5)).rgb;
  s *= 0.25;
  gl_FragColor = vec4(max(s - u_threshold, 0.0), 1.0);
}
`;

export const BLUR_FRAG = /* glsl */ `
${PRECISION}
varying vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_direction; // texel-sized step, horizontal or vertical

void main() {
  // 9-tap gaussian collapsed to 5 linearly-filtered samples.
  vec3 sum = texture2D(u_source, v_uv).rgb * 0.227027;
  vec2 o1 = u_direction * 1.3846153846;
  vec2 o2 = u_direction * 3.2307692308;
  sum += texture2D(u_source, v_uv + o1).rgb * 0.3162162162;
  sum += texture2D(u_source, v_uv - o1).rgb * 0.3162162162;
  sum += texture2D(u_source, v_uv + o2).rgb * 0.0702702703;
  sum += texture2D(u_source, v_uv - o2).rgb * 0.0702702703;
  gl_FragColor = vec4(sum, 1.0);
}
`;

// The single place in the entire engine where color exists.
export const COMPOSITE_FRAG = /* glsl */ `
${PRECISION}
varying vec2 v_uv;

uniform sampler2D u_trail;
uniform sampler2D u_bloom0;
uniform sampler2D u_bloom1;
uniform float u_exposure;
uniform float u_bloomStrength;
uniform float u_bloomOctaves;
uniform float u_energyScale;
uniform float u_vignette;

vec3 gradient4(vec3 a, vec3 b, vec3 c, vec3 d, float x) {
  vec3 col = mix(a, b, smoothstep(0.0, 0.35, x));
  col = mix(col, c, smoothstep(0.35, 0.70, x));
  col = mix(col, d, smoothstep(0.70, 1.0, x));
  return col;
}

void main() {
  vec3 energy = texture2D(u_trail, v_uv).rgb;
  vec3 bloom = texture2D(u_bloom0, v_uv).rgb;
  if (u_bloomOctaves > 1.5) bloom += texture2D(u_bloom1, v_uv).rgb * 0.75;

  float total = (energy.r + bloom.r * u_bloomStrength) * u_energyScale;
  // Depth mix: how much of this pixel's energy came from near-camera fibers.
  float nearMix = clamp(energy.g / max(energy.r, 1e-4), 0.0, 1.0);

  // Tone map into 0..1 without ever clipping to white, because the ramp
  // below — not the tone map — decides the output color.
  float x = 1.0 - exp(-total * u_exposure);

  // Deep ramp: far fibers, dark red -> crimson.
  vec3 deep = gradient4(
    vec3(0.020, 0.000, 0.000),
    vec3(0.170, 0.004, 0.004),
    vec3(0.420, 0.012, 0.010),
    vec3(0.680, 0.030, 0.022), x);

  // Hot ramp: near fibers and dense crossings, crimson -> intense red.
  vec3 hot = gradient4(
    vec3(0.060, 0.000, 0.000),
    vec3(0.360, 0.008, 0.006),
    vec3(0.780, 0.040, 0.028),
    vec3(1.000, 0.140, 0.095), x);

  vec3 col = mix(deep, hot, smoothstep(0.15, 0.85, nearMix));

  // Vignette, in black only.
  vec2 d = (v_uv - 0.5) * vec2(1.0, 1.0);
  col *= 1.0 - u_vignette * dot(d, d) * 1.6;

  // Hard guarantee: green and blue can never rise far enough relative to red
  // for the result to read as white, pink or orange, no matter how much
  // energy accumulated at this pixel.
  col.g = min(col.g, col.r * 0.20);
  col.b = min(col.b, col.r * 0.14);
  col = max(col, vec3(0.0));

  // Ordered dither: at these very low blue/green levels, 8-bit quantization
  // would otherwise band visibly across the dark falloff.
  float dither = fract(sin(dot(v_uv, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += dither * (1.0 / 255.0);

  gl_FragColor = vec4(col, 1.0);
}
`;

export const POST_DEFAULTS = {
  bloomThreshold: BLOOM_THRESHOLD,
  vignette: VIGNETTE
};
