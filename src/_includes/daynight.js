// The lamp over the room: a 48×48 flat-shaded sun or crescent moon, rendered on
// the CPU. It turns slowly, faster under the pointer, and flips on a click.
(() => {
  const canvas = document.getElementById('orb');
  const button = document.getElementById('daynight');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { sin, cos, PI, min, max, sqrt, floor, ceil, hypot } = Math;
  const root = document.documentElement;
  const SIZE = 48;
  const frame = ctx.createImageData(SIZE, SIZE);
  const out = frame.data;
  const zbuf = new Float32Array(SIZE * SIZE);

  // Each face: three model-space points, shadow and lit colors, and the hint
  // that orients its normal outwards.
  function face(list, a, b, c, dark, lit, outward) {
    list.push({ p: [a, b, c], dark, lit, outward });
  }
  const mid = (...v) => [0, 1, 2].map((k) => v.reduce((s, p) => s + p[k], 0) / v.length);

  const sunCore = [],
    sunRays = [],
    moon = [];
  const g = (1 + sqrt(5)) / 2;
  const ico = [
    [-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0],
    [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g],
    [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1],
  ].map((v) => v.map((n) => (n * 0.52) / hypot(1, g)));
  [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2,
    10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5,
    2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ].forEach((_, i, list) => {
    if (i % 3) return;
    const [a, b, c] = [ico[list[i]], ico[list[i + 1]], ico[list[i + 2]]];
    face(sunCore, a, b, c, [214, 138, 24], [255, 216, 84], mid(a, b, c));
  });
  // Eight diamond-section rays, alternating long and short.
  for (let i = 0; i < 8; i++) {
    const a = (i * PI) / 4,
      dx = cos(a),
      dy = sin(a),
      tipR = i % 2 ? 0.87 : 1;
    const at = (r, side, z) => [dx * r - dy * side, dy * r + dx * side, z];
    const tip = at(tipR, 0, 0),
      l = at(0.63, 0.14, 0),
      r = at(0.63, -0.14, 0),
      f = at(0.63, 0, 0.13),
      k = at(0.63, 0, -0.13);
    const heart = at(0.72, 0, 0);
    for (const [p, q, s] of [[tip, l, f], [tip, f, r], [tip, r, k], [tip, k, l], [l, f, r], [l, r, k]]) {
      const m = mid(p, q, s);
      face(sunRays, p, q, s, [204, 126, 16], [255, 196, 56], m.map((v, n) => v - heart[n]));
    }
  }
  // Crescent: an outer arc and a bite, joined over a raised ridge on both sides.
  {
    const steps = 9;
    const arc = (cx, cy, r, from, to, t) => {
      const a = from + (to - from) * t;
      return [cx + r * cos(a), cy + r * sin(a)];
    };
    const rows = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const o = arc(0, 0, 0.94, 1.447, 5.801, t);
      const n = arc(0.44, 0.23, 0.773, 2.0, 5.249, t);
      const ridge = 0.34 * sin(PI * t) ** 0.7;
      const m = [(o[0] * 0.55 + n[0] * 0.45), (o[1] * 0.55 + n[1] * 0.45)];
      rows.push([[...o, 0], [...m, ridge], [...n, 0], [...m, -ridge]]);
    }
    for (let i = 0; i < steps; i++) {
      const a = rows[i],
        b = rows[i + 1];
      for (const [p, q, z] of [[0, 1, 1], [1, 2, 1], [2, 3, -1], [3, 0, -1]]) {
        const dark = [96, 112, 148],
          lit = [238, 244, 255];
        face(moon, a[p], b[p], b[q], dark, lit, [0, 0, z]);
        face(moon, a[p], b[q], a[q], dark, lit, [0, 0, z]);
      }
    }
  }

  // Matrix for yaw, then pitch, then roll.
  function turn(yaw, pitch, roll) {
    const cy = cos(yaw), sy = sin(yaw),
      cp = cos(pitch), sp = sin(pitch),
      cr = cos(roll), sr = sin(roll);
    return (p) => {
      const x = p[0] * cr - p[1] * sr,
        y = p[0] * sr + p[1] * cr,
        x2 = x * cy + p[2] * sy,
        z = -x * sy + p[2] * cy;
      return [x2, y * cp - z * sp, y * sp + z * cp];
    };
  }

  // Orthographic z-buffered triangles. The light matches the CRT's: up and left.
  function draw(faces, spin, view, scale, lift) {
    for (const { p, dark, lit, outward } of faces) {
      const [a, b, c] = p.map((v) => view(spin(v)));
      const o = view(spin(outward));
      let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const len = hypot(nx, ny, nz);
      if (len < 1e-6) continue;
      const sign = (nx * o[0] + ny * o[1] + nz * o[2] < 0 ? -1 : 1) / len;
      const facing = max(0, (-0.42 * nx + 0.6 * ny + 0.68 * nz) * sign);
      const k = min(1, 0.1 + facing * 1.02);
      const color = dark.map((d, i) => d + (lit[i] - d) * k);
      const s = SIZE / 2 - 1;
      const [x0, y0, x1, y1, x2, y2] = [a, b, c].flatMap((v) => [
        SIZE / 2 + v[0] * s * scale,
        SIZE / 2 - (v[1] + lift) * s * scale,
      ]);
      const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (area > -0.02 && area < 0.02) continue;
      for (let y = max(0, floor(min(y0, y1, y2))); y < min(SIZE, ceil(max(y0, y1, y2))); y++) {
        for (let x = max(0, floor(min(x0, x1, x2))); x < min(SIZE, ceil(max(x0, x1, x2))); x++) {
          const px = x + 0.5,
            py = y + 0.5;
          const u = ((x1 - px) * (y2 - py) - (y1 - py) * (x2 - px)) / area,
            v = ((x2 - px) * (y0 - py) - (y2 - py) * (x0 - px)) / area,
            w = 1 - u - v;
          if (u < -1e-4 || v < -1e-4 || w < -1e-4) continue;
          const z = u * a[2] + v * b[2] + w * c[2],
            i = y * SIZE + x;
          if (z <= zbuf[i]) continue;
          zbuf[i] = z;
          out.set(color, i * 4);
          out[i * 4 + 3] = 255;
        }
      }
    }
  }

  let dark = root.dataset.mode === 'dark',
    hover = false,
    speed = 1,
    phase = 0.6,
    last = 0,
    popped = 0,
    raf = 0,
    timer = 0;

  function render(night, extra, scale) {
    out.fill(0);
    zbuf.fill(-9);
    if (night) {
      const view = turn(sin(phase * 0.8) * 0.62 + extra, sin(phase * 0.55) * 0.12 - 0.08, -0.12 + sin(phase) * 0.07);
      draw(moon, (p) => p, view, scale * (hover ? 1.04 : 1), sin(phase * 1.4) * 0.04);
    } else {
      const view = turn(sin(phase * 0.5) * 0.42 + extra, -0.26 + sin(phase * 0.8) * 0.08, 0);
      const s = scale * (hover ? 1.02 : 0.98);
      draw(sunCore, turn(phase * 0.9, 0.5, 0.2), view, s, 0);
      draw(sunRays, turn(0, 0, phase * 0.42), view, s, 0);
    }
    ctx.putImageData(frame, 0, 0);
  }

  let inView = true;

  function schedule(fast) {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    timer = raf = 0;
    if (document.hidden || !inView) {
      last = 0;
      return;
    }
    // Keep the idle sky inexpensive. Hover runs faster and the flip gets every frame.
    if (fast) raf = requestAnimationFrame(tick);
    else timer = setTimeout(() => (raf = requestAnimationFrame(tick)), hover ? 30 : 60);
  }

  function tick(now) {
    const dt = last ? max(0, min(0.1, (now - last) / 1000)) : 0;
    last = now;
    speed += ((hover ? 3.4 : 1) - speed) * min(1, dt * 7);
    phase += dt * speed;
    const t = popped ? max(0, (now - popped) / 520) : 1;
    if (t >= 1) popped = 0;
    // One full turn: squash to a small core, swap bodies, then spring back.
    let scale = 1,
      extra = 0;
    if (popped) {
      extra = PI * 2 * (1 - (1 - t) ** 3);
      if (t < 0.3) scale = 1 - 2 * t;
      else {
        const u = (t - 0.3) / 0.7 - 1;
        scale = 0.4 + 0.6 * (1 + 2.6 * u * u * u + 1.6 * u * u);
      }
    }
    render(popped && t < 0.3 ? !dark : dark, extra, scale);
    schedule(!!popped);
  }

  button.setAttribute('aria-pressed', dark);
  button.addEventListener('click', () => {
    dark = root.dataset.mode !== 'dark';
    root.dataset.mode = dark ? 'dark' : 'light';
    button.setAttribute('aria-pressed', dark);
    try {
      localStorage.setItem('sheepycrunch/a', root.dataset.mode);
    } catch {}
    popped = performance.now();
    schedule(true);
  });
  button.addEventListener('pointerenter', (e) => (hover = e.pointerType === 'mouse'));
  button.addEventListener('pointerleave', () => (hover = false));

  render(dark, 0, 1);
  canvas.dataset.ready = '1';
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? true;
      schedule(!!popped);
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', () => schedule(!!popped));
  schedule(false);
})();
