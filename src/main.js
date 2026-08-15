// ============================================================================
// main.js — application entry point. Boots the AnimationController on the
// canvas element and starts the render loop.
// ============================================================================

import { AnimationController } from './AnimationController.js';
import './style.css';

function boot() {
  const canvas = document.getElementById('heart-canvas');
  if (!canvas) {
    console.error('Living Crimson Particle Heart: #heart-canvas not found.');
    return;
  }

  const controller = new AnimationController(canvas);
  controller.start();

  // Exposed for debugging / manual control from the browser console.
  window.__crimsonHeart = controller;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
