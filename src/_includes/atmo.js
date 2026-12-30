// Low-res textured "02 Ethereal" atmosphere plate rendered on the CPU.
// Matches the pixel granularity of the 320×240 CRT and sleeps at 0% idle CPU.
(() => {
  const canvas = document.getElementById('atmo');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { sin, exp, floor, ceil, max, min, round } = Math;
  const root = document.documentElement;
  const stage = document.querySelector('.stage');
  const orb = document.getElementById('orb');
  const subpage = !stage;

  // Deterministic 2D hash & smooth value noise (zero allocations in hot loop).
  const hash = (x, y) => {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const vnoise = (x, y) => {
    const ix = floor(x),
      iy = floor(y);
    const fx = x - ix,
      fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx),
      uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy),
      b = hash(ix + 1, iy);
    const c = hash(ix, iy + 1),
      d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
  const fbm = (x, y) =>
    vnoise(x, y) * 0.56 +
    vnoise(x * 2.07 + 11.3, y * 2.07 + 4.7) * 0.29 +
    vnoise(x * 4.19 + 23.1, y * 4.19 + 17.9) * 0.15;

  const bayer4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const smooth = (a, b, t) => {
    const x = max(0, min(1, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };

  let lastKey = '';
  function paint() {
    const dark = root.dataset.mode === 'dark';
    const vw = max(1, innerWidth),
      vh = max(1, innerHeight);
    // Lock texel size to the CRT's CSS pixel scale so sky, water & monitor share one resolution.
    const unit = stage ? max(2, round(stage.offsetWidth / 320)) : vw >= 1680 ? 3 : 2;
    let w = max(160, ceil(vw / unit));
    if (w > 640) w = 640;
    const h = max(120, round((w * vh) / vw));

    let ox = subpage ? 0.64 : 0.5,
      oy = subpage ? 0.12 : 0.11;
    if (orb) {
      const r = orb.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = (r.left + r.width * 0.5) / vw;
        oy = (r.top + r.height * 0.5) / vh;
      }
    }
    const key = `${w}x${h}:${dark ? 1 : 0}:${round(oy * 50)}`;
    if (key === lastKey) return;
    lastKey = key;

    canvas.width = w;
    canvas.height = h;
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const asp = w / h;
    const hy = subpage ? 0.28 : 0.72;
    const step = dark ? 5 : 6;
    const grainAmt = dark ? 5.5 : 6.5;

    for (let y = 0; y < h; y++) {
      const v = (y + 0.5) / h;
      const wm = smooth(hy - 0.06, hy + 0.055, v);
      const mh = (v - hy) / 0.088;
      const mistBand = exp(-(mh * mh));
      const scan = (y & 1) ? 1.15 : -1.15;
      const byRow = (y & 3) << 2;
      const dz = max(0.02, v - (hy - 0.048));
      const wy = 0.62 / (dz + 0.048);
      const wt = smooth(hy - 0.02, 1, v);
      const skyT = min(1, v / max(0.2, hy));

      for (let x = 0; x < w; x++) {
        const u = (x + 0.5) / w;
        const dx = (u - ox) * asp;
        const dy = v - oy;
        const d2 = dx * dx + dy * dy;

        // Soft drifting ethereal mist & cumulus layers (balanced symmetrically around upper sky).
        const nCloud = fbm(u * 2.5 * asp + 4.8, v * 4.2 + 1.9);
        const nVeil = fbm(u * 1.5 * asp + v * 0.9 + 9.2, v * 2.2 - u * 0.4 + 6.1);
        const cloud = smooth(0.4, 0.84, nCloud * 0.68 + nVeil * 0.32);

        // Centered backlit optical halation around the Sun/Moon + airy translucent veil.
        const coreGlow = exp(-d2 * 8.2);
        const wideGlow = exp(-d2 * 1.85);
        const softBeam = exp(-(dx * dx * 3.2)) * exp(-max(0, dy) * 3.4) * (0.35 + 0.65 * nVeil) * 0.45;

        // Keep center behind the white CRT gently calm so figure-ground stays crisp.
        const cx = (u - 0.5) * asp,
          cy = (v - 0.5) * 1.9;
        const crtD2 = cx * cx * 2.1 + cy * cy;
        const crtCalm = subpage ? 0 : exp(-crtD2 * 3.4);

        let sr, sg, sb;
        if (!dark) {
          // Luminous sunlit cerulean sky dissolving into pearlescent-lilac backlit mist.
          sr = 112 + 44 * skyT + 46 * skyT * skyT;
          sg = 164 + 34 * skyT + 28 * skyT * skyT;
          sb = 224 + 12 * skyT + 9 * skyT * skyT;

          // Cloud glow (soft pearl tops, airy sky-mist depth).
          const cLift = cloud * (1 - 0.45 * crtCalm) * (0.68 - 0.25 * skyT);
          sr += cLift * 50;
          sg += cLift * 44;
          sb += cLift * 30;

          // Centered sunlit backlit halation + delicate rose-lilac optical mist bloom (zero hard lines).
          const halo = coreGlow * 0.58 + wideGlow * 0.24;
          const lilac = exp(-d2 * 3.1) * (1 - coreGlow * 0.5) * 0.3;
          sr += halo * 76 + lilac * 44 + softBeam * 22;
          sg += halo * 68 + lilac * 12 + softBeam * 16;
          sb += halo * 48 + lilac * 42 + softBeam * 20;

          // Overexposed misty horizon veil with whisper of warm pearl-lilac light.
          sr += mistBand * (228 - sr) * 0.6;
          sg += mistBand * (234 - sg) * 0.54;
          sb += mistBand * (246 - sb) * 0.52;

          // Subtle calm cool veil right behind the bright white CRT.
          sr -= crtCalm * 14;
          sg -= crtCalm * 8;
          sb -= crtCalm * 2;
        } else {
          // Tranquil nocturnal indigo sky with silver-blue moonlight mist & plum twilight hint.
          sr = 11 + 12 * skyT + 10 * skyT * skyT;
          sg = 21 + 20 * skyT + 16 * skyT * skyT;
          sb = 39 + 26 * skyT + 20 * skyT * skyT;

          const cLift = cloud * (0.58 - 0.18 * skyT);
          sr += cLift * 16;
          sg += cLift * 22;
          sb += cLift * 34;

          const halo = coreGlow * 0.62 + wideGlow * 0.26;
          const lilac = exp(-d2 * 2.9) * (1 - coreGlow * 0.48) * 0.26;
          sr += halo * 48 + lilac * 28 + softBeam * 12;
          sg += halo * 66 + lilac * 12 + softBeam * 14;
          sb += halo * 96 + lilac * 42 + softBeam * 22;

          sr += mistBand * (36 - sr) * 0.52;
          sg += mistBand * (58 - sg) * 0.52;
          sb += mistBand * (86 - sb) * 0.5;
        }

        let r = sr,
          g = sg,
          b = sb;

        // Perspective-foreshortened fine shimmering shallow water ripples below the misty horizon.
        if (wm > 0.001) {
          const wx = ((u - 0.5) * asp) / (dz * 1.55 + 0.12);
          const nSwell = fbm(wx * 2.8 + 4.3, wy * 2.6);
          const nFine = vnoise(wx * 7.8 - 2.1, wy * 9.6 + nSwell * 3.1);
          const ripA = sin(wy * 8.4 + nSwell * 5.4 + wx * 1.4) * 0.5 + 0.5;
          const ripB = sin(wy * 16.5 - nFine * 4.2 - wx * 2.2) * 0.5 + 0.5;
          const wave = ripA * 0.55 + ripB * 0.25 + nFine * 0.2;
          const sheen = smooth(0.45, 0.88, wave) * (subpage ? 0.58 : 0.82);
          const px = (u - ox) * asp;
          const path = exp(-(px * px) * (subpage ? 1.8 : 4.8));
          const glint = smooth(0.76, 0.94, ripA * 0.45 + ripB * 0.35 + nFine * 0.2) * (0.18 + 0.82 * path) * (subpage ? 0.55 : 1);

          let wr, wg, wb;
          if (!dark) {
            // Translucent shallow aqua-cerulean water with fine shimmering horizontal glints.
            wr = 178 - 72 * wt + sheen * 30 + path * 18 + glint * 62;
            wg = 208 - 52 * wt + sheen * 28 + path * 16 + glint * 54;
            wb = 225 - 38 * wt + sheen * 20 + path * 14 + glint * 42;
            wr += glint * 10;
            wb += glint * 12;
          } else {
            // Deep moonlit marine water with crisp silver-cyan ripple glints.
            wr = 22 - 12 * wt + sheen * 15 + path * 14 + glint * 82;
            wg = 42 - 19 * wt + sheen * 24 + path * 22 + glint * 104;
            wb = 66 - 27 * wt + sheen * 34 + path * 30 + glint * 124;
          }

          r = sr + (wr - sr) * wm;
          g = sg + (wg - sg) * wm;
          b = sb + (wb - sb) * wm;
        }

        // Low-res digicam texture: 4×4 ordered Bayer dither + organic sensor grain + gentle quantization.
        const dither = (bayer4[byRow + (x & 3)] / 16 - 0.5) * step;
        const grain = (hash(x * 3 + 17, y * 5 + 29) - 0.5) * grainAmt + scan;
        const q = dither + grain;
        const idx = (y * w + x) << 2;
        data[idx] = clamp(round((r + q) / step) * step);
        data[idx + 1] = clamp(round((g + q) / step) * step);
        data[idx + 2] = clamp(round((b + q) / step) * step);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Paint one compact 64×64 fine CRT micro-grain PNG once for body::before (0% idle CPU).
  try {
    const gc = document.createElement('canvas');
    gc.width = gc.height = 64;
    const gctx = gc.getContext('2d');
    if (gctx) {
      const gi = gctx.createImageData(64, 64);
      const gd = gi.data;
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const n = hash(x * 7 + 3, y * 11 + 5);
          const idx = (y * 64 + x) << 2;
          const bright = n > 0.5;
          gd[idx] = bright ? 245 : 14;
          gd[idx + 1] = bright ? 248 : 22;
          gd[idx + 2] = bright ? 255 : 42;
          gd[idx + 3] = (Math.abs(n - 0.5) * 34) | 0;
        }
      }
      gctx.putImageData(gi, 0, 0);
      root.style.setProperty('--crt-grain', `url(${gc.toDataURL('image/png')})`);
    }
  } catch {}

  paint();
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(paint, 90);
  });
  new MutationObserver(paint).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
})();
