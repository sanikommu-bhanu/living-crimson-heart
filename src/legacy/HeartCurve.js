// ============================================================================
// HeartCurve — classic parametric heart, normalized + organic sampling utils
// ============================================================================
//
//   x(t) = 16 sin^3(t)
//   y(t) = 13 cos(t) - 5 cos(2t) - 2 cos(3t) - cos(4t)
//
// The raw curve is only the mathematical skeleton. This module exposes
// helpers to sample it non-uniformly, jitter it into fibers, and bias
// sample density toward specific anatomical regions (lobes, indentation,
// center mass, lower point) so the final heart does not look like evenly
// spaced dots on a formula.

import { DENSITY_ZONES } from '../constants.js';

// Raw parametric heart position at parameter t (t in [0, 2*PI]).
// Returned in "math units" — un-scaled, y is NOT yet flipped for canvas space.
export function heartRaw(t) {
  const x = 16 * Math.pow(Math.sin(t), 3);
  const y =
    13 * Math.cos(t) -
    5 * Math.cos(2 * t) -
    2 * Math.cos(3 * t) -
    Math.cos(4 * t);
  return { x, y };
}

// Precomputed normalization bounds for the raw curve so callers can map
// into arbitrary pixel rectangles without re-deriving extents every call.
const RAW_BOUNDS = (() => {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const STEPS = 2000;
  for (let i = 0; i <= STEPS; i++) {
    const t = (i / STEPS) * Math.PI * 2;
    const { x, y } = heartRaw(t);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
})();

// Maps a raw heart-space point into device pixel space, centered at
// (centerX, centerY), scaled to fit the given pixel width/height while
// preserving aspect ratio, with the y-axis flipped (math-up -> screen-down).
export function heartToPixel(rawX, rawY, centerX, centerY, pixelWidth, pixelHeight) {
  const scaleX = pixelWidth / RAW_BOUNDS.width;
  const scaleY = pixelHeight / RAW_BOUNDS.height;
  const scale = Math.min(scaleX, scaleY);

  const nx = rawX - (RAW_BOUNDS.minX + RAW_BOUNDS.width / 2);
  const ny = rawY - (RAW_BOUNDS.minY + RAW_BOUNDS.height / 2);

  return {
    x: centerX + nx * scale,
    y: centerY - ny * scale // flip: heart math is y-up, canvas is y-down
  };
}

// Returns a density weight in [~0.5, ~2.0] for a parameter t, biasing
// sampling toward the lobes, central indentation, lower point, etc.
// This is used both for probability-of-keep during sampling and for
// deciding how many "child" fiber points to scatter around a base point.
export function densityWeightForT(t) {
  const twoPi = Math.PI * 2;
  const tn = ((t % twoPi) + twoPi) % twoPi; // normalize to [0, 2PI)

  // Rough anatomical regions along t (empirically tuned against the curve
  // shape: t=0 is the bottom point, t=PI is the top indentation area).
  const bottomPoint = gaussianBump(tn, 0, 0.35, DENSITY_ZONES.lowerPoint) +
                        gaussianBump(tn, twoPi, 0.35, DENSITY_ZONES.lowerPoint);
  const leftLobe = gaussianBump(tn, Math.PI * 0.62, 0.5, DENSITY_ZONES.upperLobes);
  const rightLobe = gaussianBump(tn, Math.PI * 1.38, 0.5, DENSITY_ZONES.upperLobes);
  const indentation = gaussianBump(tn, Math.PI, 0.28, DENSITY_ZONES.indentation);

  const base = 0.75;
  return base + bottomPoint + leftLobe + rightLobe + indentation;
}

function gaussianBump(t, center, width, amplitude) {
  const d = t - center;
  return amplitude * Math.exp(-(d * d) / (2 * width * width));
}

// Radial density falloff used for Layer 2 (inner fibers): points sampled
// at radial fraction r in [0,1] (0 = center of mass, 1 = on the curve).
export function radialDensityWeight(r) {
  // Strong bias toward the center, tapering toward the boundary.
  return DENSITY_ZONES.center * (1 - r) + DENSITY_ZONES.outerEdge * r;
}

export const HEART_RAW_BOUNDS = RAW_BOUNDS;
