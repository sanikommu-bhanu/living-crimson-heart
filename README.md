# Living Crimson Particle Heart

A cinematic, full-screen, real-time particle/filament simulation of a living,
beating heart — rendered entirely on HTML5 Canvas from first-principles
physics. No SVG heart, no static image, no video, no CSS-only tricks: the
shape you see is the emergent result of ~400–650 individually-simulated
particles being pulled into formation by a spring + tangential "magnetic"
field, then kept alive with continuous orbital motion and an asymmetric
cardiac heartbeat pulse.

Pure black background. Strict crimson-only palette. Nothing else.

## Quick start

```bash
npm install
npm run dev
```

Then open the printed local URL (defaults to `http://localhost:5173`).

### Production build

```bash
npm run build
npm run preview
```

`npm run build` outputs a static, deployable bundle to `dist/` — drop it on
any static host (Vercel, Netlify, GitHub Pages, S3, etc.).

## What you're looking at

1. **Ignition (0.0s–0.1s)** — a tiny dark-red point appears at dead center.
2. **Explosion (0.1s–1.2s)** — particles launch outward with individually
   randomized radial speed, tangential speed, and rotational spin, so
   trajectories spiral, curve, and vary in reach instead of forming a
   uniform firework burst.
3. **Magnetic gathering (1.1s–2.5s)** — an invisible per-particle spring
   pulls each particle toward its designated heart-curve target, blended
   with a tangential "field" force so particles sweep and curve into place
   rather than beelining straight in.
4. **Living heart (2.5s onward)** — the heart never freezes. Every particle
   keeps drifting in a small individual orbit, with subtle pseudo-noise and
   radial breathing layered on top, all at different frequencies and
   phases so nothing looks synchronized or mechanical.
5. **Heartbeat** — a hand-authored asymmetric pulse curve (quick
   contraction → sharp impact → slower expansion → brief rest — *not* a sine
   wave) recomputes every particle's target position every frame, so the
   heart physically contracts and releases rather than just being scaled as
   an image.
6. **Loop** — after a steady-state beating period, the structure gently
   dissolves and re-ignites for a seamless, endless loop (toggle via
   `LOOP_ENABLED` in `src/constants.js`).

## Architecture

```
src/
├── constants.js           All tunable simulation values (single source of truth)
├── HeartCurve.js           Parametric heart math + organic/weighted sampling
├── ParticleSystem.js       Particle population, per-layer target layout
├── PhysicsEngine.js        Explosion / spring+tangential gather / living motion / dissolve
├── HeartbeatController.js  Asymmetric cardiac pulse curve + per-particle response
├── Renderer.js             Canvas 2D setup, DPR handling, additive glow/trail drawing
├── AnimationController.js  RAF loop, lifecycle state machine, adaptive performance
├── main.js                 Boot entry point
└── style.css                Full-bleed black canvas styling
```

Each module has a single responsibility, so you can, for example, swap
`HeartCurve.js` for a different silhouette, or replace `Renderer.js` with a
WebGL renderer, without touching physics or lifecycle logic.

### The four particle layers

| Layer      | Role                                              | Behavior                                   |
|------------|----------------------------------------------------|---------------------------------------------|
| `primary`  | The recognizable silhouette                       | Tight to the heart curve, denser, brighter  |
| `inner`    | Internal fiber network                            | Pulled toward the interior, crossing paths  |
| `edge`     | Loose, wispy outer boundary                       | Longer trails, lower brightness, more drift |
| `beating`  | Heartbeat-reactive accent particles                | Strongest pulse response, occasional flares |

### Tuning

Nearly every constant that shapes the simulation lives in
`src/constants.js` — particle counts, spring strength, damping, tangential
force, trail alpha range, glow radius, pulse strength/duration, orbit
strength, noise strength, density-zone weighting, and adaptive-performance
thresholds. Change a value there and the whole system rebalances; no other
file needs to be touched for basic re-tuning.

### Adaptive performance

`AnimationController` keeps a rolling average of real frame times. If the
average FPS drops below `FPS_DEGRADE_THRESHOLD`, particles are shed
(preferring the least structurally-important layers first) down to
`MIN_PARTICLE_COUNT`. If FPS recovers above `FPS_RECOVER_THRESHOLD`,
particles are added back up to the device-appropriate target
(`PARTICLE_COUNT_DESKTOP` / `PARTICLE_COUNT_MOBILE`).

### Color safety

All particle color is derived through a single function,
`paletteColorFor()` in `Renderer.js`, which interpolates strictly within
`RED_PALETTE_RGB` (defined in `constants.js`). There is no code path that
can introduce white, orange, yellow, or any non-red hue — even at full
additive overlap brightness, the result saturates toward the brightest
palette entry (`#FF1A1A`), never toward white.

## Browser support

Built with standard Canvas 2D APIs (`requestAnimationFrame`,
`CanvasRenderingContext2D`, radial gradients, `globalCompositeOperation =
"lighter"`), all broadly supported in current Chrome, Edge, Safari, and
Firefox, including mobile browsers. `devicePixelRatio` is handled and
capped at 2.5x to keep high-DPI mobile devices performant. Resize and
orientation-change events trigger a full re-layout so the heart stays
centered and correctly proportioned at any viewport size.

## Requirements

- Node.js 18+ (for the Vite dev/build tooling)
- Any modern browser to view the result

## License

MIT
