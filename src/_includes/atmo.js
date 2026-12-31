// "02 Ethereal" CPU atmosphere — clean photographic cumulonimbus sky + flowing
// 3D perspective sea plane, unified through the physical NTSC vhs_post.wasm pass.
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

  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const smooth = (a, b, t) => {
    const x = max(0, min(1, (t - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };

  let W = 0,
    H = 0,
    dark = false,
    ox = 0.5,
    oy = 0.11,
    hy = 0.73,
    waterStart = 0;
  let img = null,
    clean = null,
    skyPure = null,
    skyComp = null;
  let skyR = null,
    skyG = null,
    skyB = null;
  let lastKey = '';
  let lastCloudShift = 1e9;
  let animId = 0,
    lastTick = 0,
    t0 = performance.now();
  window.__seaT0 = t0;

  // Clean photographic cumulonimbus horizon plate (decoded once at target sky size).
  const cloudImg = new Image();
  cloudImg.decoding = 'async';
  let cloudReady = false;
  let cloudBuf = null,
    cloudW = 0,
    cloudH = 0,
    cloudTop = 0;
  const cloudOff = document.createElement('canvas');
  const cloudCtx = cloudOff.getContext('2d');

  // Shared physical NTSC VHS/camcorder Wasm filter (same vhs_post.rs as toy_backrooms).
  let vhs = null,
    vhsPtr = 0,
    vhsW = 0,
    vhsH = 0;
  let vhsFrame = ((Date.now() & 0xffff) ^ 0x5648) >>> 0;

  function ensureVhs() {
    if (!vhs || W < 2 || H < 2) return false;
    if (vhsW !== W || vhsH !== H || !vhsPtr) {
      vhsPtr = vhs.vhs_prepare(W, H, 1, 0x5648_5301); // Preset::VhsSp (1)
      // Full physical NTSC stack (Effects::ALL = 255) matching toy_backrooms.
      vhs.vhs_set_effects(255);
      vhsW = W;
      vhsH = H;
    }
    return !!vhsPtr;
  }

  function waveSample(wx, wz, t) {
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

  function bakeCloudBuffer() {
    if (!cloudReady || !cloudCtx || W < 2 || H < 2) {
      cloudBuf = null;
      return;
    }
    const horizonY = round(hy * H);
    // Size the cloud panorama slightly wider than W (+10%) so it drifts gently without edge gaps.
    const padX = max(12, round(W * 0.055));
    const iw = cloudImg.naturalWidth,
      ih = cloudImg.naturalHeight;
    let cw = W + padX * 2;
    let ch = round((cw * ih) / iw);
    const maxH = round(horizonY * 0.88);
    const minH = round(horizonY * 0.56);
    if (ch > maxH) {
      ch = maxH;
      cw = max(W + padX * 2, round((ch * iw) / ih));
    } else if (ch < minH) {
      ch = minH;
      cw = max(W + padX * 2, round((ch * iw) / ih));
    }
    cloudW = cw;
    cloudH = ch;
    cloudTop = max(0, horizonY - ch + 2);
    cloudOff.width = cw;
    cloudOff.height = ch;
    cloudCtx.clearRect(0, 0, cw, ch);
    cloudCtx.imageSmoothingEnabled = true;
    cloudCtx.drawImage(cloudImg, 0, 0, cw, ch);
    cloudBuf = cloudCtx.getImageData(0, 0, cw, ch).data;
    lastCloudShift = 1e9;
  }

  function compositeSky(shiftPx) {
    if (!skyPure || !skyComp) return;
    if (shiftPx === lastCloudShift) return;
    lastCloudShift = shiftPx;
    skyComp.set(skyPure);

    if (cloudBuf && cloudW > 0 && cloudH > 0) {
      const horizonY = round(hy * H);
      const yEnd = min(H, min(horizonY + 2, cloudTop + cloudH));
      const baseOff = floor((cloudW - W) * 0.5) + shiftPx;
      const tr = dark ? 0.34 : 1.0;
      const tg = dark ? 0.43 : 1.0;
      const tb = dark ? 0.6 : 1.0;
      const cOp = dark ? 0.9 : 1.0;

      for (let y = cloudTop; y < yEnd; y++) {
        const cy = y - cloudTop;
        const cRow = cy * cloudW;
        const dRow = y * W;
        // Softly kiss horizon mist only on the final 4 pixels where water begins.
        const hFade = y > horizonY - 4 ? clamp((horizonY + 2 - y) / 6) : 1;
        for (let x = 0; x < W; x++) {
          const cx = max(0, min(cloudW - 1, x + baseOff));
          const ci = (cRow + cx) << 2;
          const a0 = cloudBuf[ci + 3];
          if (a0 < 2) continue;
          const a = (a0 / 255) * cOp * hFade;
          const inv = 1 - a;
          const di = (dRow + x) << 2;
          skyComp[di] = clamp(round(skyComp[di] * inv + cloudBuf[ci] * tr * a));
          skyComp[di + 1] = clamp(round(skyComp[di + 1] * inv + cloudBuf[ci + 1] * tg * a));
          skyComp[di + 2] = clamp(round(skyComp[di + 2] * inv + cloudBuf[ci + 2] * tb * a));
        }
      }
    }

    // Refresh cached horizon sky RGB strip so the 3D ocean merges smoothly into the live clouds.
    if (skyR) {
      for (let y = waterStart; y < H; y++) {
        const stripRow = (y - waterStart) * W;
        const pRow = y * W;
        for (let x = 0; x < W; x++) {
          const si = stripRow + x;
          const di = (pRow + x) << 2;
          skyR[si] = skyComp[di];
          skyG[si] = skyComp[di + 1];
          skyB[si] = skyComp[di + 2];
        }
      }
    }
  }

  function setupScene() {
    if (subpage) return;
    dark = root.dataset.mode === 'dark';
    const vw = max(1, innerWidth),
      vh = max(1, innerHeight);
    // Match toy_backrooms's exact 320px NTSC horizontal aperture so MTF & chroma lag read identically.
    const w = vw >= vh ? 320 : max(180, min(260, round(vw / 1.6)));
    const h = max(140, round((w * vh) / vw));

    ox = 0.5;
    oy = 0.11;
    if (orb) {
      const r = orb.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = (r.left + r.width * 0.5) / vw;
        oy = (r.top + r.height * 0.5) / vh;
      }
    }
    const key = `${w}x${h}:${dark ? 1 : 0}:${round(oy * 50)}`;
    if (key === lastKey && img) return;
    lastKey = key;

    W = w;
    H = h;
    canvas.width = W;
    canvas.height = H;
    img = ctx.createImageData(W, H);
    clean = new Uint8Array(W * H * 4);
    skyPure = new Uint8Array(W * H * 4);
    skyComp = new Uint8Array(W * H * 4);
    hy = 0.73;

    waterStart = max(0, floor((hy - 0.025) * H));
    const stripLen = (H - waterStart) * W;
    skyR = new Float32Array(stripLen);
    skyG = new Float32Array(stripLen);
    skyB = new Float32Array(stripLen);

    const asp = W / H;
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      const mh = (v - hy) / 0.09;
      const mistBand = exp(-(mh * mh));
      const skyT = min(1, v / max(0.2, hy));

      for (let x = 0; x < W; x++) {
        const u = (x + 0.5) / W;
        const dx = (u - ox) * asp;
        const dy = v - oy;
        const d2 = dx * dx + dy * dy;
        const coreGlow = exp(-d2 * 8.4);
        const wideGlow = exp(-d2 * 1.9);

        let sr, sg, sb;
        if (!dark) {
          // Deep nostalgic early-2000s cobalt-to-azure summer sky (high contrast for white cumulonimbus).
          sr = 16 + 52 * skyT + 78 * skyT * skyT;
          sg = 84 + 68 * skyT + 58 * skyT * skyT;
          sb = 198 + 30 * skyT + 18 * skyT * skyT;

          const halo = coreGlow * 0.54 + wideGlow * 0.2;
          sr += halo * 86;
          sg += halo * 74;
          sb += halo * 46;

          sr += mistBand * (198 - sr) * 0.44;
          sg += mistBand * (222 - sg) * 0.42;
          sb += mistBand * (246 - sb) * 0.4;
        } else {
          sr = 10 + 11 * skyT + 10 * skyT * skyT;
          sg = 19 + 19 * skyT + 16 * skyT * skyT;
          sb = 38 + 26 * skyT + 22 * skyT * skyT;

          const halo = coreGlow * 0.62 + wideGlow * 0.26;
          const lilac = exp(-d2 * 2.9) * (1 - coreGlow * 0.48) * 0.24;
          sr += halo * 48 + lilac * 26;
          sg += halo * 66 + lilac * 12;
          sb += halo * 96 + lilac * 40;

          sr += mistBand * (34 - sr) * 0.48;
          sg += mistBand * (56 - sg) * 0.48;
          sb += mistBand * (86 - sb) * 0.46;
        }

        const idx = (y * W + x) << 2;
        skyPure[idx] = clamp(round(sr));
        skyPure[idx + 1] = clamp(round(sg));
        skyPure[idx + 2] = clamp(round(sb));
        skyPure[idx + 3] = 255;
      }
    }

    bakeCloudBuffer();
    compositeSky(0);
    renderHomeFrame((performance.now() - t0) * 0.001);
  }

  function presentVhs() {
    if (!img || !clean) return;
    if (ensureVhs()) {
      const mem = new Uint8Array(vhs.memory.buffer, vhsPtr, W * H * 4);
      mem.set(clean);
      vhs.vhs_apply_rgba(W, H, vhsFrame++, 1001 / 30000);
      img.data.set(new Uint8Array(vhs.memory.buffer, vhsPtr, W * H * 4));
    } else {
      img.data.set(clean);
    }
    ctx.putImageData(img, 0, 0);
  }

  function renderHomeFrame(t) {
    if (!img || !clean || !skyComp || !skyR) return;
    // Serene slow cloud drift (integer pixel shift changes only every ~1.2s).
    const driftAmp = cloudW > W ? min(10, floor((cloudW - W) * 0.42)) : 0;
    const shiftPx = driftAmp > 0 ? round(sin(t * 0.065) * driftAmp) : 0;
    if (shiftPx !== lastCloudShift) compositeSky(shiftPx);

    clean.set(skyComp);

    const horizonY = hy * H;
    const focal = H * 0.92;
    const camH = 2.55;
    const halfW = W * 0.5;
    const lx0 = (ox - 0.5) * 1.4,
      ly0 = 0.28,
      lz0 = 1.0;
    const lInv = 1 / sqrt(lx0 * lx0 + ly0 * ly0 + lz0 * lz0);
    const lx = lx0 * lInv,
      ly = ly0 * lInv,
      lz = lz0 * lInv;
    const flowX = t * 0.975;
    const flowZ = t * 0.45;
    const hR = dark ? 30 : 184,
      hG = dark ? 48 : 214,
      hB = dark ? 76 : 240;

    for (let y = waterStart; y < H; y++) {
      const dy = y + 0.5 - horizonY;
      if (dy <= 0.15) continue;
      const stripRow = (y - waterStart) * W;
      const ry = dy / focal;
      const zWorld = camH / ry;
      const zScale = zWorld / focal;
      const vis = 1 - exp(-max(0, dy / (H * 0.032)));
      const fog = exp(-zWorld * 0.02);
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

        const vInv = 1 / sqrt(xWorld * xWorld + camH * camH + zWorld * zWorld);
        const vx = -xWorld * vInv,
          vy = camH * vInv,
          vz = -zWorld * vInv;
        const ndotv = max(0, nx * vx + ny * vy + nz * vz);
        const fresnel = 0.16 + 0.84 * (1 - ndotv) * (1 - ndotv) * (1 - ndotv);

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
          const deepR = 44 + crest * 16 + foam * 24;
          const deepG = 112 + crest * 18 + foam * 26;
          const deepB = 186 + crest * 14 + foam * 22;
          const refR = 166 + broadSpec * 38;
          const refG = 204 + broadSpec * 30;
          const refB = 240 + broadSpec * 16;
          wr = deepR + (refR - deepR) * fresnel + spec * 145;
          wg = deepG + (refG - deepG) * fresnel + spec * 135;
          wb = deepB + (refB - deepB) * fresnel + spec * 115;
        } else {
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

        wr = hR + (wr - hR) * fog;
        wg = hG + (wg - hG) * fog;
        wb = hB + (wb - hB) * fog;
        const r = skyR[si] + (wr - skyR[si]) * vis;
        const g = skyG[si] + (wg - skyG[si]) * vis;
        const b = skyB[si] + (wb - skyB[si]) * vis;

        const idx = (y * W + x) << 2;
        clean[idx] = clamp(round(r));
        clean[idx + 1] = clamp(round(g));
        clean[idx + 2] = clamp(round(b));
        clean[idx + 3] = 255;
      }
    }

    presentVhs();
  }

  cloudImg.onload = () => {
    cloudReady = true;
    bakeCloudBuffer();
    if (img) renderHomeFrame((performance.now() - t0) * 0.001);
  };
  cloudImg.src = '/images/clouds.webp';

  window.__vhsModPromise ||= fetch('/wasm/vhs_post.wasm')
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((buf) => (buf ? WebAssembly.compile(buf) : null))
    .catch(() => null);
  window.__vhsModPromise
    .then((mod) => (mod ? WebAssembly.instantiate(mod, {}) : null))
    .then((inst) => {
      if (!inst) return;
      vhs = inst.exports;
      if (img) presentVhs();
    })
    .catch(() => {});

  let lastSeaTick = 0;
  function loop(now) {
    animId = 0;
    if (document.hidden) return;
    animId = requestAnimationFrame(loop);
    // Exact NTSC 29.97fps VHS tape cadence; ocean geometry updates at ~15fps into clean buffer.
    if (now - lastTick < 33.3) return;
    lastTick = now;
    if (now - lastSeaTick >= 66) {
      lastSeaTick = now;
      renderHomeFrame((now - t0) * 0.001);
    } else {
      presentVhs();
    }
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
