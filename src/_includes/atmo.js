// Low-res textured "02 Ethereal" atmosphere plate rendered on the CPU.
// - Home (/room.html, /404.html): sunlit/moonlit sky above a true perspective-projected
//   3D horizontal sea plane (ray-plane intersection + multi-octave flowing 3D waves,
//   Fresnel reflection, specular sun/moon path, and exponential horizon mist).
// - Blog & subpages (legal.njk): submerged underwater view with the EXACT same 3D
//   water plane vertically inverted overhead (matching perspective receding down to the
//   underwater horizon), plus slanted god-rays and rising pixel micro-bubbles.
(() => {
  const canvas = document.getElementById('atmo');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { sin, cos, exp, sqrt, floor, ceil, max, min, round } = Math;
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

  // Precomputed underwater pixel micro-bubbles (seeded deterministically).
  const bubbles = [];
  for (let i = 0; i < 28; i++) {
    bubbles.push({
      u: hash(i * 13 + 5, 7),
      v0: hash(i * 19 + 3, 17),
      spd: 0.03 + hash(i * 23 + 11, 29) * 0.045,
      drift: 0.008 + hash(i * 31 + 2, 41) * 0.014,
      ph: hash(i * 37 + 9, 53) * 6.283,
      big: i % 5 === 0,
    });
  }

  let W = 0,
    H = 0,
    dark = false,
    ox = 0.5,
    oy = 0.11,
    hy = 0.71,
    waterStart = 0;
  let img = null,
    data = null;
  // Cached static sky RGB on home's horizon transition band so only the 3D sea plane updates!
  let skyR = null,
    skyG = null,
    skyB = null;
  let lastKey = '';
  let animId = 0,
    lastTick = 0,
    t0 = performance.now();
  window.__seaT0 = t0;

  // Shared 3D perspective sea-plane wave field (calm half-speed drift).
  // Used upright for Home's 3D sea floor AND vertically flipped for Underwater's 3D ceiling!
  function waveSample(wx, wz, t) {
    // 4 non-orthogonal traveling wave trains so perspective tiles never form rigid stripes.
    const p1 = wx * 0.58 + wz * 1.12 - t * 0.875;
    const p2 = wx * -0.84 + wz * 1.78 + t * 1.075;
    const p3 = wx * 1.48 + wz * 2.85 - t * 1.475;
    const p4 = wx * -2.15 + wz * 4.15 + t * 1.775;
    const c1 = cos(p1),
      c2 = cos(p2),
      c3 = cos(p3),
      c4 = cos(p4);
    const s1 = sin(p1),
      s2 = sin(p2),
      s3 = sin(p3),
      s4 = sin(p4);
    const dhx = c1 * 0.095 - c2 * 0.088 + c3 * 0.068 - c4 * 0.048;
    const dhz = c1 * 0.185 + c2 * 0.188 + c3 * 0.132 + c4 * 0.094;
    const crest = s1 * 0.34 + s2 * 0.28 + s3 * 0.22 + s4 * 0.16;
    return [dhx, dhz, crest];
  }

  function setupScene() {
    dark = root.dataset.mode === 'dark';
    const vw = max(1, innerWidth),
      vh = max(1, innerHeight);
    const unit = subpage ? max(3, round(vw / 320)) : stage ? max(2, round(stage.offsetWidth / 320)) : vw >= 1680 ? 3 : 2;
    let w = max(160, ceil(vw / unit));
    if (subpage && w > 340) w = 340;
    else if (w > 520) w = 520;
    const h = max(120, round((w * vh) / vw));

    ox = subpage ? 0.56 : 0.5;
    oy = subpage ? 0.06 : 0.11;
    if (orb) {
      const r = orb.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = (r.left + r.width * 0.5) / vw;
        oy = (r.top + r.height * 0.5) / vh;
      }
    }
    const key = `${w}x${h}:${dark ? 1 : 0}:${round(oy * 50)}:${subpage ? 1 : 0}`;
    if (key === lastKey && img) return;
    lastKey = key;

    W = w;
    H = h;
    canvas.width = W;
    canvas.height = H;
    img = ctx.createImageData(W, H);
    data = img.data;
    hy = 0.73;

    if (subpage) {
      skyR = skyG = skyB = null;
      renderUnderwater((performance.now() - t0) * 0.001);
      return;
    }

    // Home: paint static Ethereal sky once; cache sky RGB on rows [waterStart..H-1]
    // so subsequent flowing 3D sea frames only update the bottom sea plane.
    waterStart = max(0, floor((hy - 0.025) * H));
    const stripLen = (H - waterStart) * W;
    skyR = new Float32Array(stripLen);
    skyG = new Float32Array(stripLen);
    skyB = new Float32Array(stripLen);

    const asp = W / H;
    const step = dark ? 5 : 6;
    const grainAmt = dark ? 5.5 : 6.5;

    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      const mh = (v - hy) / 0.088;
      const mistBand = exp(-(mh * mh));
      const scan = y & 1 ? 1.15 : -1.15;
      const byRow = (y & 3) << 2;
      const skyT = min(1, v / max(0.2, hy));
      const inStrip = y >= waterStart;
      const stripRow = (y - waterStart) * W;

      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        const dx = (u - ox) * asp;
        const dy = v - oy;
        const d2 = dx * dx + dy * dy;

        const nCloud = fbm(u * 2.5 * asp + 4.8, v * 4.2 + 1.9);
        const nVeil = fbm(u * 1.5 * asp + v * 0.9 + 9.2, v * 2.2 - u * 0.4 + 6.1);
        const cloud = smooth(0.4, 0.84, nCloud * 0.68 + nVeil * 0.32);

        const coreGlow = exp(-d2 * 8.2);
        const wideGlow = exp(-d2 * 1.85);
        const softBeam = exp(-(dx * dx * 3.2)) * exp(-max(0, dy) * 3.4) * (0.35 + 0.65 * nVeil) * 0.45;

        const cx = (u - 0.5) * asp,
          cy = (v - 0.5) * 1.9;
        const crtCalm = exp(-(cx * cx * 2.1 + cy * cy) * 3.4);

        let sr, sg, sb;
        if (!dark) {
          sr = 112 + 44 * skyT + 46 * skyT * skyT;
          sg = 164 + 34 * skyT + 28 * skyT * skyT;
          sb = 224 + 12 * skyT + 9 * skyT * skyT;

          const cLift = cloud * (1 - 0.45 * crtCalm) * (0.68 - 0.25 * skyT);
          sr += cLift * 50;
          sg += cLift * 44;
          sb += cLift * 30;

          const halo = coreGlow * 0.58 + wideGlow * 0.24;
          const lilac = exp(-d2 * 3.1) * (1 - coreGlow * 0.5) * 0.3;
          sr += halo * 76 + lilac * 44 + softBeam * 22;
          sg += halo * 68 + lilac * 12 + softBeam * 16;
          sb += halo * 48 + lilac * 42 + softBeam * 20;

          sr += mistBand * (228 - sr) * 0.6;
          sg += mistBand * (234 - sg) * 0.54;
          sb += mistBand * (246 - sb) * 0.52;

          sr -= crtCalm * 14;
          sg -= crtCalm * 8;
          sb -= crtCalm * 2;
        } else {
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

        if (inStrip) {
          const si = stripRow + x;
          skyR[si] = sr;
          skyG[si] = sg;
          skyB[si] = sb;
        } else {
          const dither = (bayer4[byRow + (x & 3)] / 16 - 0.5) * step;
          const grain = (hash(x * 3 + 17, y * 5 + 29) - 0.5) * grainAmt + scan;
          const q = dither + grain;
          const idx = (y * W + x) << 2;
          data[idx] = clamp(round((sr + q) / step) * step);
          data[idx + 1] = clamp(round((sg + q) / step) * step);
          data[idx + 2] = clamp(round((sb + q) / step) * step);
          data[idx + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    renderHomeSea3D((performance.now() - t0) * 0.001);
  }

  // Home: true perspective-projected 3D horizontal sea plane (Y = -camH).
  function renderHomeSea3D(t) {
    if (!img || !skyR) return;
    const step = dark ? 5 : 6;
    const grainAmt = dark ? 5.5 : 6.5;
    const horizonY = hy * H;
    const focal = H * 0.92;
    const camH = 2.55;
    const halfW = W * 0.5;
    // Normalized 3D sun/moon direction matching the overhead orb position.
    const lx0 = (ox - 0.5) * 1.4,
      ly0 = 0.28,
      lz0 = 1.0;
    const lInv = 1 / sqrt(lx0 * lx0 + ly0 * ly0 + lz0 * lz0);
    const lx = lx0 * lInv,
      ly = ly0 * lInv,
      lz = lz0 * lInv;
    // Flowing current velocity on the 3D ocean plane (calm half-speed flow).
    const flowX = t * 0.975;
    const flowZ = t * 0.45;
    // Horizon mist color (matches backlit Ethereal sky horizon).
    const hR = dark ? 30 : 218,
      hG = dark ? 48 : 228,
      hB = dark ? 74 : 242;

    for (let y = waterStart; y < H; y++) {
      const dy = y + 0.5 - horizonY;
      const scan = y & 1 ? 1.15 : -1.15;
      const byRow = (y & 3) << 2;
      const stripRow = (y - waterStart) * W;

      if (dy <= 0.15) {
        for (let x = 0; x < W; x++) {
          const si = stripRow + x;
          const dither = (bayer4[byRow + (x & 3)] / 16 - 0.5) * step;
          const grain = (hash(x * 3 + 17, y * 5 + 29) - 0.5) * grainAmt + scan;
          const q = dither + grain;
          const idx = (y * W + x) << 2;
          data[idx] = clamp(round((skyR[si] + q) / step) * step);
          data[idx + 1] = clamp(round((skyG[si] + q) / step) * step);
          data[idx + 2] = clamp(round((skyB[si] + q) / step) * step);
          data[idx + 3] = 255;
        }
        continue;
      }

      // Exact ray-plane intersection with horizontal 3D plane Y = -camH!
      const ry = dy / focal;
      const zWorld = camH / ry;
      const zScale = zWorld / focal;
      // Exponential aerial-perspective fog dissolves the 3D horizon seamlessly into Ethereal mist.
      const vis = 1 - exp(-max(0, dy / (H * 0.032)));
      const fog = exp(-zWorld * 0.02);
      // Attenuate high-frequency wave normal aliasing at extreme far Z.
      const detailAtt = 1 / (1 + zWorld * 0.032);
      const wz = zWorld - flowZ;

      for (let x = 0; x < W; x++) {
        const si = stripRow + x;
        const xWorld = (x + 0.5 - halfW) * zScale;
        const wx = xWorld - flowX;

        const [dhx0, dhz0, crest] = waveSample(wx, wz, t);
        const dhx = dhx0 * detailAtt,
          dhz = dhz0 * detailAtt;
        const nInv = 1 / sqrt(dhx * dhx + 1 + dhz * dhz);
        const nx = -dhx * nInv,
          ny = nInv,
          nz = -dhz * nInv;

        // True 3D view vector from water hit point back to camera (0, camH, 0).
        const vInv = 1 / sqrt(xWorld * xWorld + camH * camH + zWorld * zWorld);
        const vx = -xWorld * vInv,
          vy = camH * vInv,
          vz = -zWorld * vInv;
        const ndotv = max(0, nx * vx + ny * vy + nz * vz);
        const fresnel = 0.16 + 0.84 * (1 - ndotv) * (1 - ndotv) * (1 - ndotv);

        // Blinn-Phong specular sparkle along the 3D perspective sun/moon reflection path.
        const hx = lx + vx,
          hyv = ly + vy,
          hz = lz + vz;
        const hInv = 1 / sqrt(hx * hx + hyv * hyv + hz * hz);
        const ndoth = max(0, (nx * hx + ny * hyv + nz * hz) * hInv);
        const s2 = ndoth * ndoth,
          s4 = s2 * s2,
          s8 = s4 * s4,
          spec = s8 * s8 * s4;
        const broadSpec = s4 * s2;
        const foam = smooth(0.45, 0.92, crest) * detailAtt;

        let wr, wg, wb;
        if (!dark) {
          // Deep shallow-aqua body blended with reflected bright cerulean sky via 3D Fresnel.
          const deepR = 88 + crest * 16 + foam * 24;
          const deepG = 148 + crest * 18 + foam * 26;
          const deepB = 186 + crest * 14 + foam * 22;
          const refR = 194 + broadSpec * 34;
          const refG = 218 + broadSpec * 26;
          const refB = 238 + broadSpec * 18;
          wr = deepR + (refR - deepR) * fresnel + spec * 140;
          wg = deepG + (refG - deepG) * fresnel + spec * 130;
          wb = deepB + (refB - deepB) * fresnel + spec * 110;
        } else {
          // Moonlit deep indigo water + silver-cyan 3D Fresnel sky reflection & moon glitter.
          const deepR = 10 + crest * 6 + foam * 12;
          const deepG = 24 + crest * 10 + foam * 18;
          const deepB = 44 + crest * 14 + foam * 24;
          const refR = 32 + broadSpec * 38;
          const refG = 58 + broadSpec * 54;
          const refB = 92 + broadSpec * 70;
          wr = deepR + (refR - deepR) * fresnel + spec * 165;
          wg = deepG + (refG - deepG) * fresnel + spec * 195;
          wb = deepB + (refB - deepB) * fresnel + spec * 225;
        }

        // Perspective distance fog into horizon mist + clean anti-aliased horizon seam.
        wr = hR + (wr - hR) * fog;
        wg = hG + (wg - hG) * fog;
        wb = hB + (wb - hB) * fog;
        const r = skyR[si] + (wr - skyR[si]) * vis;
        const g = skyG[si] + (wg - skyG[si]) * vis;
        const b = skyB[si] + (wb - skyB[si]) * vis;

        const dither = (bayer4[byRow + (x & 3)] / 16 - 0.5) * step;
        const grain = (hash(x * 3 + 17, y * 5 + 29) - 0.5) * grainAmt + scan;
        const q = dither + grain;
        const idx = (y * W + x) << 2;
        data[idx] = clamp(round((r + q) / step) * step);
        data[idx + 1] = clamp(round((g + q) / step) * step);
        data[idx + 2] = clamp(round((b + q) / step) * step);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0, 0, waterStart, W, H - waterStart);
  }

  // Blog & subpages: UNDERWATER world using the EXACT SAME 3D water plane flipped
  // vertically upside-down! Top edge = close overhead water ceiling (small Z);
  // recedes in matched 3D perspective DOWN toward the underwater horizon (hySub),
  // seamlessly dissolving into sunlit/moonlit depths with god-rays & rising bubbles.
  function renderUnderwater(t) {
    if (!img) return;
    const asp = W / H;
    const step = dark ? 5 : 6;
    const grainAmt = dark ? 5.0 : 6.0;
    const hySub = 0.42;
    const horizonY = hySub * H;
    const focal = H * 0.92;
    const camH = 2.55;
    const halfW = W * 0.5;
    const flowX = t * 0.975;
    const flowZ = t * 0.45;
    const lx0 = (ox - 0.5) * 1.4,
      ly0 = 0.34,
      lz0 = 1.0;
    const lInv = 1 / sqrt(lx0 * lx0 + ly0 * ly0 + lz0 * lz0);
    const lx = lx0 * lInv,
      ly = ly0 * lInv,
      lz = lz0 * lInv;
    // Underwater horizon haze color (where the inverted 3D surface dissolves into depth).
    const mistR = dark ? 14 : 96,
      mistG = dark ? 38 : 168,
      mistB = dark ? 66 : 204;

    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      const scan = y & 1 ? 1.1 : -1.1;
      const byRow = (y & 3) << 2;
      // Vertically inverted ray elevation: positive ABOVE hySub (looking UP at ceiling plane!).
      const dyUp = horizonY - (y + 0.5);
      const isCeiling = dyUp > 0.15;
      const ry = isCeiling ? dyUp / focal : 0;
      const zWorld = isCeiling ? camH / ry : 0;
      const zScale = isCeiling ? zWorld / focal : 0;
      const ceilFog = isCeiling ? exp(-zWorld * 0.022) : 0;
      const ceilBlend = isCeiling ? 1 - exp(-dyUp / (H * 0.036)) : 0;
      const detailAtt = isCeiling ? 1 / (1 + zWorld * 0.032) : 0;
      const wz = zWorld - flowZ;

      const depthT = smooth(hySub - 0.06, 1.0, v);
      const rayDepth = (1 - smooth(0.45, 1.06, v)) * (0.3 + 0.7 * smooth(0.06, 0.24, v));

      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;

        // Slanted volumetric underwater god-rays streaming down from the overhead 3D water surface.
        const rayU = (u - ox) * asp - v * 0.24;
        const rayA = sin(rayU * 11.2 - t * 0.26 + sin(rayU * 4.1 + t * 0.12) * 1.15) * 0.5 + 0.5;
        const rayB = sin(rayU * 18.5 + t * 0.18 - v * 2.0) * 0.5 + 0.5;
        const shaft = smooth(0.55, 0.96, rayA * 0.65 + rayB * 0.35) * rayDepth * exp(-(rayU * rayU) * 1.05);

        // Deep underwater ambient body + subtle submerged caustic glow.
        const cw1 = sin(u * 12.0 * asp - t * 0.31 + v * 6.0) * 0.5 + 0.5;
        const cw2 = sin(u * 17.5 * asp + t * 0.24 - v * 8.2) * 0.5 + 0.5;
        const caustic = smooth(0.74, 0.98, cw1 * 0.55 + cw2 * 0.45) * (0.55 - 0.3 * depthT);

        let br, bg, bb;
        if (!dark) {
          br = mistR - 64 * depthT + shaft * 54 + caustic * 24;
          bg = mistG - 78 * depthT + shaft * 50 + caustic * 24;
          bb = mistB - 66 * depthT + shaft * 36 + caustic * 20;
        } else {
          br = mistR - 10 * depthT + shaft * 30 + caustic * 18;
          bg = mistG - 26 * depthT + shaft * 48 + caustic * 28;
          bb = mistB - 42 * depthT + shaft * 60 + caustic * 38;
        }

        let r = br,
          g = bg,
          b = bb;

        if (isCeiling) {
          // Exact 3D perspective-matched water surface underside (flipped vertically!).
          const xWorld = (x + 0.5 - halfW) * zScale;
          const wx = xWorld - flowX;
          const [dhx0, dhz0, crest] = waveSample(wx, wz, t);
          const dhx = dhx0 * detailAtt,
            dhz = dhz0 * detailAtt;
          const nInv = 1 / sqrt(dhx * dhx + 1 + dhz * dhz);
          // Underside normal points downward; mirror Y against upward view ray for Snell refraction.
          const nx = -dhx * nInv,
            ny = nInv,
            nz = -dhz * nInv;
          const vInv = 1 / sqrt(xWorld * xWorld + camH * camH + zWorld * zWorld);
          const vx = -xWorld * vInv,
            vy = camH * vInv,
            vz = -zWorld * vInv;
          const ndotv = max(0, nx * vx + ny * vy + nz * vz);
          // Snell's window: looking steeply up transmits luminous sky; grazing angles reflect turquoise depths!
          const snell = smooth(0.12, 0.78, ndotv);
          const hx = lx + vx,
            hyv = ly + vy,
            hz = lz + vz;
          const hInv = 1 / sqrt(hx * hx + hyv * hyv + hz * hz);
          const ndoth = max(0, (nx * hx + ny * hyv + nz * hz) * hInv);
          const s2 = ndoth * ndoth,
            s4 = s2 * s2,
            s8 = s4 * s4,
            glint = s8 * s4;
          const rippleHighlight = smooth(0.25, 0.88, crest + ndotv * 0.35) * detailAtt;

          let cr, cg, cb;
          if (!dark) {
            // Bright luminous backlit aqua-pearl ceiling with sunlit refracted 3D ripples!
            const tirR = 68 + crest * 16 + rippleHighlight * 28;
            const tirG = 148 + crest * 22 + rippleHighlight * 34;
            const tirB = 186 + crest * 18 + rippleHighlight * 26;
            const winR = 178 + glint * 80;
            const winG = 232 + glint * 45;
            const winB = 248 + glint * 24;
            cr = tirR + (winR - tirR) * snell + glint * 60;
            cg = tirG + (winG - tirG) * snell + glint * 55;
            cb = tirB + (winB - tirB) * snell + glint * 42;
          } else {
            // Moonlit shimmering silver-teal underside of the 3D ocean surface!
            const tirR = 10 + crest * 6 + rippleHighlight * 14;
            const tirG = 32 + crest * 12 + rippleHighlight * 26;
            const tirB = 56 + crest * 16 + rippleHighlight * 36;
            const winR = 54 + glint * 110;
            const winG = 112 + glint * 130;
            const winB = 154 + glint * 140;
            cr = tirR + (winR - tirR) * snell + glint * 55;
            cg = tirG + (winG - tirG) * snell + glint * 70;
            cb = tirB + (winB - tirB) * snell + glint * 85;
          }
          // Blend inverted 3D surface into underwater horizon haze by perspective depth Z!
          const m = ceilFog * ceilBlend;
          r = br + (cr - br) * m;
          g = bg + (cg - bg) * m;
          b = bb + (cb - bb) * m;
        }

        const dither = (bayer4[byRow + (x & 3)] / 16 - 0.5) * step;
        const grain = (hash(x * 3 + 17, y * 5 + 29) - 0.5) * grainAmt + scan;
        const q = dither + grain;
        const idx = (y * W + x) << 2;
        data[idx] = clamp(round((r + q) / step) * step);
        data[idx + 1] = clamp(round((g + q) / step) * step);
        data[idx + 2] = clamp(round((b + q) / step) * step);
        data[idx + 3] = 255;
      }
    }

    // Gently rising pixelated micro-bubbles drifting up toward the inverted 3D water ceiling.
    const bR = dark ? 174 : 244,
      bG = dark ? 222 : 254,
      bB = dark ? 250 : 255;
    for (let i = 0; i < bubbles.length; i++) {
      const bb = bubbles[i];
      const bv = (((bb.v0 - t * bb.spd) % 1) + 1) % 1;
      if (bv < 0.04) continue;
      const bu = bb.u + sin(t * 1.4 + bb.ph) * bb.drift;
      const px = floor(bu * W),
        py = floor(bv * H);
      if (px < 1 || px >= W - 1 || py < 1 || py >= H - 1) continue;
      const alpha = smooth(0.04, 0.16, bv) * (1 - smooth(0.88, 1.0, bv)) * (dark ? 0.5 : 0.58);
      const blend = (qx, qy, k) => {
        const o = (qy * W + qx) << 2;
        data[o] = clamp(round(data[o] + (bR - data[o]) * k));
        data[o + 1] = clamp(round(data[o + 1] + (bG - data[o + 1]) * k));
        data[o + 2] = clamp(round(data[o + 2] + (bB - data[o + 2]) * k));
      };
      blend(px, py, alpha);
      if (bb.big) {
        blend(px + 1, py, alpha * 0.55);
        blend(px, py + 1, alpha * 0.45);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Paint one compact 96×96 CRT micro-grain PNG for body::before (animated via CSS steps(1) @keyframes).
  try {
    const S = 96;
    const gc = document.createElement('canvas');
    gc.width = gc.height = S;
    const gctx = gc.getContext('2d');
    if (gctx) {
      const gi = gctx.createImageData(S, S);
      const gd = gi.data;
      for (let y = 0; y < S; y++) {
        for (let x = 0; x < S; x++) {
          const n = hash(x * 7 + 3, y * 11 + 5);
          const idx = (y * S + x) << 2;
          const bright = n > 0.5;
          gd[idx] = bright ? 248 : 12;
          gd[idx + 1] = bright ? 250 : 20;
          gd[idx + 2] = bright ? 255 : 42;
          gd[idx + 3] = (Math.abs(n - 0.5) * 58) | 0;
        }
      }
      gctx.putImageData(gi, 0, 0);
      root.style.setProperty('--crt-grain', `url(${gc.toDataURL('image/png')})`);
    }
  } catch {}

  function loop(now) {
    animId = 0;
    if (document.hidden) return;
    animId = requestAnimationFrame(loop);
    // Smooth ~14fps 3D ocean flow with minimal CPU cost (0% GPU).
    if (now - lastTick < 72) return;
    lastTick = now;
    const t = (now - t0) * 0.001;
    if (subpage) renderUnderwater(t);
    else renderHomeSea3D(t);
  }

  setupScene();
  if (!document.hidden) animId = requestAnimationFrame(loop);
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(setupScene, 90);
  });
  new MutationObserver(setupScene).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    } else if (!animId) {
      lastTick = 0;
      animId = requestAnimationFrame(loop);
    }
  });
})();
