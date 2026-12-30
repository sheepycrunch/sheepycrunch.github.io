// A fixed-camera, 2.5D take on Michael Moroz's R3V for the submerged pages.
// https://michaelmoroz.github.io/Fast-Real-Time-Volumetric-Fog-Caustics-R3V/
// Resolve the folds of the light sheet separately from the much smoother fog.
(() => {
  const root = document.documentElement;
  const canvas = document.getElementById('atmo');
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return;

  const { sin, exp, min, max, abs, round, floor, sqrt, PI } = Math;
  const sat = x => min(1, max(0, x));
  const sq = x => x * x;
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  // Phase lookup keeps trigonometry out of the per-pixel loops.
  const wave = new Float32Array(8192);
  for (let i = 0; i < wave.length; i++) wave[i] = sin(i * 2 * PI / wave.length);
  const swell = phase => wave[(phase * (8192 / (2 * PI))) & 8191];

  let seed = 88881;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const bubbles = Array.from({ length: 26 }, () => ({
    x: random(), y: random(), speed: .04 + .05 * random(),
    drift: .008 + .014 * random(), phase: 2 * PI * random()
  }));

  // The CRT overlay moves this tile independently of the water.
  try {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 96;
    const grain = tile.getContext('2d', { willReadFrequently: true });
    const img = grain.createImageData(96, 96);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = random() - .5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = n > 0 ? 252 : 16;
      img.data[i + 3] = abs(n) * 42;
    }
    grain.putImageData(img, 0, 0);
    root.style.setProperty('--crt-grain', `url(${tile.toDataURL()})`);
  } catch {}

  const palette = new Uint32Array(1024);
  const horizon = .44;
  let paint, mode;

  function setup() {
    if (document.hidden) return;
    const scale = max(6, max(innerWidth, innerHeight) / 96);
    const w = max(48, round(innerWidth / scale));
    const h = max(36, round(innerHeight / scale));
    if (canvas.width === w && canvas.height === h && mode === root.dataset.mode) return;
    mode = root.dataset.mode;
    paint = scene(w, h, mode === 'dark');
    paint(time);
  }

  function scene(w, h, dark) {
    const image = ctx.createImageData(w, h);
    const pixels = new Uint32Array(image.data.buffer);
    const base = new Float32Array(w * h);
    // Light coordinates include the offscreen feet of the tilted shafts.
    const stride = round(w * 1.24 + h * .30);
    const first = floor(h * .61), end = round(h * 1.18);
    const floorLight = new Float32Array(stride * (end - first));
    const beam = new Float32Array(stride), mist = new Float32Array(stride);
    // Sample the softer ceiling at half width, retaining every row of distant ripples.
    const sky = new Float32Array((w >> 1) + 1);
    const tilt = dark ? -.15 : .19;

    // Cache absorption / exposure, depth haze and screen-locked Bayer + grain.
    const rgb = new Uint8ClampedArray(palette.buffer);
    for (let i = 0; i < palette.length; i++) {
      const q = i / 170;
      rgb[i * 4] = dark ? 211 - 206 * exp(-.59 * q * q) : 252 - 235 * exp(-.94 * q * q);
      rgb[i * 4 + 1] = dark ? 234 - 225 * exp(-.82 * q) : 255 - 199 * exp(-1.67 * q);
      rgb[i * 4 + 2] = dark ? 252 - 228 * exp(-1.18 * q) : 255 - 143 * exp(-1.88 * q);
      rgb[i * 4 + 3] = 255;
    }
    seed = 3709;
    for (let y = 0; y < h; y++) {
      const v = y / h, depth = 1 - v;
      for (let x = 0; x < w; x++) {
        const u = (x - w * .5) / h;
        const ambient = .12 + depth * (.28 + depth * .18 + .24 / (1 + 4 * sq(u + tilt * (.9 - v))));
        const dither = (bayer[(y & 3) * 4 + (x & 3)] - 7.5) * .25;
        base[y * w + x] = ambient * (dark ? 62 : 170) + dither + (random() - .5) * 3.4;
      }
    }

    // Solve kx*x + kz*z - phase = 2πn along the two main crests. Project only
    // those near-focus rays, bending them by the slopes of the crossing swells.
    // A subpixel tent conserves each sample's light as the projected line folds.
    function project(t) {
      floorLight.fill(0);
      const focal = h * .94;
      for (let n = 0; n < 2; n++) {
        const kx = n ? -3.4 : 4.8, kz = n ? 5.8 : 2.6;
        const phase = n ? t * 1.82 - 1.93 : t * 1.55;
        const slope = kz / kx, period = 2 * PI / abs(kx);
        // Space the samples by projected size, taking fewer in the distance.
        const step = .64 / (focal * sqrt(1 + slope * slope));
        for (let z = .80; z < 5.5; z += z * step) {
          const shift = slope * z - phase / kx;
          const edge = stride * .5 * z / focal + .6;
          const start = -floor((edge - shift) / period) * period - shift;
          for (let x = start; x < edge; x += period) {
            const a = n ? .053 * swell(4.8 * x + 2.6 * z - t * 1.55) : 0;
            const b = n ? 0 : .045 * swell(-3.4 * x + 5.8 * z - t * 1.82 + 1.93);
            const c = .022 * swell(7.2 * x + 4.1 * z - t * 2.25 + 3.86);
            const d = .018 * swell(-6.5 * x - 4.4 * z - t * 2.48 + 5.79);
            const e = .011 * swell(9.8 * x - 3.2 * z - t * 3.05 + 7.72);
            const f = .010 * swell(-4.2 * x + 10.2 * z - t * 3.22 + 9.65);
            const dx = -.38 * (4.8 * a - 3.4 * b + 7.2 * c - 6.5 * d + 9.8 * e - 4.2 * f)
              + .19 * swell(-2.4 * x + 2.7 * z + t * 1.55 + 32 * f);
            const dz = -.38 * (2.6 * a + 5.8 * b + 4.1 * c - 4.4 * d - 3.2 * e + 10.2 * f)
              + .19 * swell(3.7 * x + 1.3 * z - t * 1.82 + 27 * e);

            const k = focal / (z + dz);
            const py = horizon * h + k * .94, v = py / h;
            const px = stride * .5 + ((x + dx) * k - (v - horizon) * h * tilt) / (1 + .35 * (v - horizon));
            if (py < first || py >= end - 1 || px < 1 || px >= stride - 1) continue;
            const weight = 2.36 * (h / 120) * sat((v - .62) * 4.9) * sat((1.17 - v) * 6.3)
              * (.74 + .38 * swell(3.7 * x + 2.8 * z - t * 1.82 + 3 * n) + e * 20);
            const ix = px | 0, iy = py | 0, u = px - ix, r = py - iy;
            const i = (iy - first) * stride + ix;
            floorLight[i] += weight * (1 - u) * (1 - r);
            floorLight[i + 1] += weight * u * (1 - r);
            floorLight[i + stride] += weight * (1 - u) * r;
            floorLight[i + stride + 1] += weight * u * r;
          }
        }
      }
    }

    function paint(t) {
      project(t);
      beam.fill(0);
      const attenuation = 1 - .4 / h;
      for (let y = end - 1; y >= 0; y--) {
        const row = (y - first) * stride, v = y / h;
        const depth = max(0, 1 - v);
        const diffuse = (.005 + .091 * depth * depth) * h / 200;
        const spread = (30 - 20 * depth) / h;

        // In light coordinates a whole shaft occupies one column. Accumulate
        // upwards from each bright foot, broadening the sharp core with height.
        // Two exponential sweeps give the soft scattering lobe in linear time.
        let prev = 0, fog = 0;
        for (let x = 1; x < stride - 1; x++) {
          const q = beam[x];
          beam[x] = q * attenuation + (prev + beam[x + 1] - 2 * q) * diffuse
            + (row >= 0 ? floorLight[row + x] : 0);
          prev = q;
          fog += (beam[x] - fog) * spread;
          mist[x] = fog;
        }
        if (y >= h) continue;
        const gain = (.2 + .8 * sat(v * 3.7)) * (dark ? 1.07 : .97);
        for (let x = stride - 2; x >= 1; x--) {
          fog += (mist[x] - fog) * spread;
          mist[x] = gain * (1.08 * beam[x] + 2.95 * fog) + (row >= 0 ? floorLight[row + x] * 14 : 0);
        }

        const step = 1 / (1 + .35 * (v - horizon));
        const start = stride * .5 - (w * .5 + (v - horizon) * h * tilt) * step;
        const surface = sat(1 - v / .30);
        if (surface > 0) {
          const z = 1.06 / (.36 - v);
          for (let x = 0; x <= w; x += 2) {
            // Approximate Snell's window with a slope-perturbed aperture.
            const u = (x - w * .5) / h, wx = u * z * .86;
            const a = swell(4.8 * wx + 2.6 * z - 1.55 * t);
            const b = swell(-3.4 * wx + 5.8 * z - 1.82 * t + 1.93);
            const c = swell(7.2 * wx + 4.1 * z - 2.25 * t + 3.86 + .77 * b);
            const d = swell(-6.5 * wx - 4.4 * z - 2.48 * t + 5.79 + .81 * a);
            const fine = swell(9 * wx + 14 * z - 3.05 * t + 2.6 * a + 1.6 * b);
            const ripple = (a + b * .94 + c * .66 + d * .58 + fine * (.29 + .31 * surface)) * .31;
            const rim = .46 - 3 * v - 2.45 * sq(u + .64 * tilt) + ripple * .62;
            const sun = 1 / (1 + 24 * sq(u + tilt * .45 + .12 * ripple));
            sky[x >> 1] = surface * (dark ? 86 : 106) * (.24 * ripple + .60 * sat(rim * 4) - .20
              + .42 / (1 + 168 * rim * rim) + .38 / (1 + 78 * sq(ripple - .45))
              + (1.12 + .74 * ripple + .38 * fine) * sun * surface);
          }
        }
        for (let x = 0; x < w; x++) {
          const pos = start + x * step, k = pos | 0;
          let light = mist[k] + (pos - k) * (mist[k + 1] - mist[k]);
          if (surface > 0) light += .5 * (sky[x >> 1] + sky[(x + 1) >> 1]);
          const i = y * w + x;
          pixels[i] = palette[min(1023, max(0, (base[i] + light) | 0))];
        }
      }

      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        const v = 1 - (b.y + t * b.speed) % 1;
        const x = (b.x + sin(t * 1.4 + b.phase) * b.drift) * w;
        const y = v * h;
        if (x < 1 || x >= w - 1 || y >= h - 1) continue;
        const amount = sat((v - .06) * 8) * sat((1 - v) * 7) * (i % 5 ? .34 : .58);
        const p = (y | 0) * w + (x | 0), u = x % 1, r = y % 1;
        glint(p, amount * (1 - u) * (1 - r));
        glint(p + 1, amount * u * (1 - r));
        glint(p + w, amount * (1 - u) * r);
        glint(p + w + 1, amount * u * r);
      }

      // Change backing size only when a complete new frame is ready.
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      ctx.putImageData(image, 0, 0);
    }

    function glint(p, weight) {
      const d = image.data, i = p * 4;
      d[i] += ((dark ? 178 : 244) - d[i]) * weight;
      d[i + 1] += ((dark ? 224 : 254) - d[i + 1]) * weight;
      d[i + 2] += (255 - d[i + 2]) * weight;
    }

    return paint;
  }

  // One quarter-speed clock for the swells, light and bubbles. Exclude hidden time.
  let time = .42, last, frame = 0;
  function tick(now) {
    if (document.hidden) return;
    frame = requestAnimationFrame(tick);
    if (now - last < 1000 / 12 - 1) return; // ~12 fps, allowing for frame-clock rounding.
    time += (now - last) * .001 * .25;
    last = now;
    paint(time);
  }
  function resume() {
    cancelAnimationFrame(frame);
    if (document.hidden) return;
    setup();
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  addEventListener('resize', setup);
  new MutationObserver(setup).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  document.addEventListener('visibilitychange', resume);
  resume();
})();
