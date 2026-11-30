(() => {
  'use strict';

  const GLYPHS = ['.', '·', '*', '+', '✦'];
  const PARTICLE_COUNT = 42;

  function random(seed) {
    const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
    return value - Math.floor(value);
  }

  function createParticles(width, height) {
    const count = Math.max(16, Math.min(PARTICLE_COUNT, Math.round(width * height / 19000)));
    return Array.from({ length: count }, (_, i) => ({
      x: random(i * 4.7 + 1),
      y: random(i * 8.1 + 2),
      phase: random(i * 6.3 + 3) * Math.PI * 2,
      speed: 0.12 + random(i * 3.9 + 4) * 0.18,
      drift: 2.5 + random(i * 2.7 + 5) * 5,
      glyph: GLYPHS[Math.floor(random(i * 5.1 + 6) * GLYPHS.length)],
      size: 7 + random(i * 7.3 + 7) * 3.5,
      blink: random(i * 9.7 + 8) > 0.82
    }));
  }

  let width = 0;
  let height = 0;
  let particles = [];

  window.ASCIIStarfield = {
    draw(ctx, viewWidth, viewHeight, elapsed, protectedRect, dpr) {
      if (viewWidth !== width || viewHeight !== height) {
        width = viewWidth;
        height = viewHeight;
        particles = createParticles(width, height);
      }

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#c8c6c2';

      for (let i = 0; i < particles.length; i++) {
        const star = particles[i];
        const angle = elapsed * star.speed + star.phase;
        const x = star.x * width + Math.sin(angle * 0.43) * star.drift;
        const y = star.y * height + Math.cos(angle * 0.37) * star.drift * 0.55;

        // The protected rectangle includes a generous margin around the portrait.
        if (protectedRect && x >= protectedRect.left && x <= protectedRect.right
          && y >= protectedRect.top && y <= protectedRect.bottom) continue;

        let opacity = 0.12 + (0.12 * (0.5 + 0.5 * Math.sin(angle)));
        if (star.blink) {
          const blink = Math.max(0, Math.sin(elapsed * 0.42 + star.phase * 1.7));
          opacity *= 0.35 + blink * 0.65;
        }
        ctx.globalAlpha = opacity;
        ctx.font = `${star.size.toFixed(1)}px "SF Mono", "Menlo", "Consolas", monospace`;
        ctx.fillText(star.glyph, x, y);
      }

      ctx.restore();
    }
  };
})();
