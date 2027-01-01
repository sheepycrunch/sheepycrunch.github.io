// Unified 320px CPU atmosphere + continuous 3D sea-surface dive + R3V underwater
// seabed + sunken CRT (receiving live god-rays, kicking up silt dust, settling
// half-buried in sand), finished through one shared physical NTSC vhs_post.wasm pass.
(() => {
  const canvas = document.getElementById('atmo');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return;

  const { sin, cos, exp, sqrt, floor, ceil, max, min, round, abs, PI } = Math;
  const root = document.documentElement;
  const orb = document.getElementById('orb');

  const clamp255 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const sat = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
  const sq = (x) => x * x;
  const smooth = (a, b, t) => {
    const x = sat((t - a) / (b - a));
    return x * x * (3 - 2 * x);
  };

  // Fast sine LUT for R3V underwater waves & caustics.
  const waveLut = new Float32Array(8192);
  for (let i = 0; i < 8192; i++) waveLut[i] = sin((i * 2 * PI) / 8192);
  const swell = (phase) => waveLut[(phase * (8192 / (2 * PI))) & 8191];

  let rngSeed = 88881;
  const rand = () => ((rngSeed = (Math.imul(rngSeed, 1664525) + 1013904223) >>> 0) / 4294967296);

  const bubbles = Array.from({ length: 28 }, () => ({
    x: rand(),
    y: rand(),
    speed: 0.038 + 0.048 * rand(),
    drift: 0.008 + 0.014 * rand(),
    phase: 2 * PI * rand(),
  }));

  // ---- Shared dimensions & buffers -----------------------------------------
  // W x H is one viewport in render pixels. The canvas extends by the
  // distance from the sky's top to the horizon. viewportH is in CSS pixels.
  let W = 0,
    H = 0,
    viewportH = 0,
    horizonRow = 0,
    firstRow = 0,
    dark = false;
  let ox = 0.5,
    oy = 0.11;
  let outImg = null,
    cleanImg = null,
    cleanBytes = null,
    cleanU32 = null;
  let uwBase = null,
    rayBuf = null,
    floorLight = null,
    beam = null,
    mist = null,
    skyStrip = null,
    sandY = null,
    sandGrain = null;
  let uwStride = 0,
    uwFirst = 0,
    uwEnd = 0;
  const uwPalette = new Uint32Array(1024);

  // Above-water clean photographic cumulonimbus panorama.
  const cloudImg = new Image();
  cloudImg.decoding = 'async';
  let cloudReady = false,
    cloudBuf = null,
    cloudW = 0,
    cloudH = 0,
    paintedCloudOffset = null;
  const cloudOff = document.createElement('canvas');
  const cloudCtx = cloudOff.getContext('2d');

  // Shared physical NTSC VHS Wasm instance.
  let vhs = null,
    vhsPtr = 0,
    vhsW = 0,
    vhsH = 0;
  let vhsFrame = ((Date.now() & 0xffff) ^ 0x5648) >>> 0;

  function ensureVhs() {
    if (!vhs || W < 2 || H < 2) return false;
    if (vhsW !== W || vhsH !== canvas.height || !vhsPtr) {
      vhsPtr = vhs.vhs_prepare(W, canvas.height, 1, 0x5648_5301); // Preset::VhsSp (1)
      vhs.vhs_set_effects(255); // Effects::ALL matching toy_backrooms
      vhsW = W;
      vhsH = canvas.height;
    }
    return !!vhsPtr;
  }

  // ---- Scroll progress s in [0..1] (0 = Home sky, 1 = Underwater seabed) ---
  const crossingStart = 0.38, crossingEnd = 0.62;
  let scrollS = 0;
  window.__getDiveEnd = () => dive.end;
  window.__getDiveHeight = () => viewportH;
  window.__getScrollS = () => scrollS;

  // ---- Sunken CRT state (active ONLY after user rips cord & drops it into Home sea) ---
  function qMul(a, b) {
    return [
      a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
      a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
      a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
      a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
    ];
  }
  function qNorm(q) {
    const l = sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
  function qFromEuler(yaw, pitch, roll) {
    const cy = cos(yaw * 0.5),
      sy = sin(yaw * 0.5),
      cp = cos(pitch * 0.5),
      sp = sin(pitch * 0.5),
      cr = cos(roll * 0.5),
      sr = sin(roll * 0.5);
    return qNorm([
      cy * cp * cr + sy * sp * sr,
      cy * sp * cr + sy * cp * sr,
      sy * cp * cr - cy * sp * sr,
      cy * cp * sr - sy * sp * cr,
    ]);
  }
  function qNlerp(a, b, t) {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    const s = dot < 0 ? -1 : 1;
    return qNorm([
      a[0] + (b[0] * s - a[0]) * t,
      a[1] + (b[1] * s - a[1]) * t,
      a[2] + (b[2] * s - a[2]) * t,
      a[3] + (b[3] * s - a[3]) * t,
    ]);
  }

  const sunken = {
    active: false,
    phase: 'idle', // 'piercing' | 'sinking' | 'buried'
    xNorm: 0.56,
    yNorm: -0.5,
    crtHNorm: 0.35,
    vx: 0,
    vy: 0,
    q: [1, 0, 0, 0],
    ax: -0.24,
    ay: 0.82,
    az: 0.52,
    omega: 0.34,
    plumeSpawned: false,
    burial: 0,
    swayT: 0,
    cachedPose: null,
    entryBurstDone: false,
    pinchBurstDone: false,
    pierceEmitAcc: 0,
    ventEmitAcc: 0,
    sinkAge: 0,
    dust: [], // 3D world-space sand particles around impact crater: (wx, wy, wz)
    plungeBubbles: [], // Physically simulated underwater air-entrainment & wake bubbles
    cavityMist: [], // Turbulent silvery aerated water-entry cavity & pinch-off veil
  };

  function emitPlungeBubble(x, y, vx, vy, r, wz, kind) {
    if (sunken.plungeBubbles.length >= 210) return;
    sunken.plungeBubbles.push({
      x,
      y,
      vx,
      vy,
      r,
      wz, // <0 behind CRT, >=0 in front of CRT
      kind, // 0 = micro fizz, 1 = mid wake bubble, 2 = hero oblate air pocket
      life: 0,
      maxLife: kind === 2 ? 3.2 + rand() * 2.2 : kind === 1 ? 2.8 + rand() * 2.6 : 2.2 + rand() * 2.4,
      wobbleFreq: (kind === 2 ? 7.5 : 5.2) + rand() * 4.5,
      wobblePhase: rand() * 6.28,
      zigFreq: 2.2 + rand() * 2.8,
      zigAmp: (kind === 2 ? 12 : kind === 1 ? 8 : 3.5) + rand() * 6,
      buoyancy: kind === 2 ? 42 + rand() * 18 : kind === 1 ? 24 + rand() * 14 : 9 + rand() * 8,
    });
  }

  function emitCavityMist(x, y, vx, vy, r, wz, alpha) {
    if (sunken.cavityMist.length >= 84) return;
    sunken.cavityMist.push({
      x,
      y,
      vx,
      vy,
      r,
      wz,
      alpha,
      grow: 2.2 + rand() * 2.6,
      life: 0,
      maxLife: 1.5 + rand() * 1.4,
      phase: rand() * 6.28,
    });
  }

  function spawnPlungeEntryBurst(cx, crtW, crtH) {
    // Initial water-entry air-cavity sheet + dense bubble splash dragged beneath the surface.
    const halfW = crtW * 0.44;
    for (let i = 0; i < 22; i++) {
      const u = (rand() - 0.5) * 2;
      const wz = (rand() - 0.5) * 2;
      emitCavityMist(
        cx + u * halfW * 0.85,
        2 + rand() * 12,
        u * (14 + rand() * 18),
        18 + rand() * 28,
        4.5 + rand() * 5.0,
        wz,
        0.22 + rand() * 0.14,
      );
    }
    for (let i = 0; i < 14; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW * 0.9,
        2 + rand() * 10,
        u * (16 + rand() * 22),
        14 + rand() * 24,
        2.5 + rand() * 2.0,
        (rand() - 0.5) * 2,
        2,
      );
    }
    for (let i = 0; i < 34; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW,
        1 + rand() * 14,
        u * (12 + rand() * 24),
        16 + rand() * 32,
        1.2 + rand() * 1.2,
        (rand() - 0.5) * 2,
        1,
      );
    }
    for (let i = 0; i < 42; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW * 1.08,
        1 + rand() * 16,
        u * (10 + rand() * 22),
        10 + rand() * 28,
        0.7 + rand() * 0.6,
        (rand() - 0.5) * 2,
        0,
      );
    }
  }

  function spawnPinchOffBurst(cx, cy, crtW, crtH) {
    // Hydrostatic cavity pinch-off right behind the freshly submerged CRT top!
    const topY = max(4, cy - crtH * 0.28);
    const halfW = crtW * 0.36;
    for (let i = 0; i < 18; i++) {
      const u = (rand() - 0.5) * 2;
      emitCavityMist(
        cx + u * halfW,
        topY + (rand() - 0.5) * 14,
        u * (9 + rand() * 12),
        -4 + rand() * 16,
        4.2 + rand() * 4.5,
        (rand() - 0.5) * 2,
        0.2 + rand() * 0.14,
      );
    }
    // Classic pinch-off cluster of wobbling hero air pockets + swirling wake fizz.
    for (let i = 0; i < 14; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW * 0.85,
        topY + (rand() - 0.5) * 14,
        u * (10 + rand() * 14),
        -6 + rand() * 18,
        2.7 + rand() * 2.1,
        (rand() - 0.5) * 2,
        2,
      );
    }
    for (let i = 0; i < 28; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW * 1.05,
        topY + (rand() - 0.5) * 18,
        u * (12 + rand() * 16),
        -2 + rand() * 20,
        1.2 + rand() * 1.3,
        (rand() - 0.5) * 2,
        1,
      );
    }
    for (let i = 0; i < 36; i++) {
      const u = (rand() - 0.5) * 2;
      emitPlungeBubble(
        cx + u * halfW * 1.15,
        topY + (rand() - 0.5) * 22,
        u * (8 + rand() * 15),
        2 + rand() * 16,
        0.7 + rand() * 0.6,
        (rand() - 0.5) * 2,
        0,
      );
    }
  }

  function spawnSandPlume(cx, floorY, crtW, crtH) {
    sunken.dust.length = 0;
    const footR = crtW * 0.32;
    // 1) 3D toroidal ring-vortex billowing silt clouds (curl UPWARD as they expand radially in 3D!).
    for (let i = 0; i < 88; i++) {
      const th = (i / 88) * PI * 2 + (rand() - 0.5) * 0.32;
      const rad = footR * (0.28 + rand() * 0.72);
      const speedR = 5.5 + rand() * 14.5;
      const lobe = rand() < 0.45 ? 1.35 : 0.9;
      sunken.dust.push({
        cx,
        floorY,
        wx: cos(th) * rad,
        wy: 0.5 + rand() * 4.5,
        wz: sin(th) * rad * 0.88,
        vx: cos(th) * speedR,
        vy: (6.5 + rand() * 13.5) * lobe, // Strong initial upward curl for 3D billowing dome!
        vz: sin(th) * speedR * 0.88,
        r: 2.6 + rand() * 3.8,
        grow: 2.4 + rand() * 2.8,
        life: 0,
        maxLife: 4.4 + rand() * 2.6,
        alpha: 0.32 + rand() * 0.22,
        curl: 10.5 + rand() * 8.5, // Ring-vortex buoyant lift during early expansion
        heavy: false,
        phase: rand() * 6.28,
      });
    }
    // 2) Rising hydrodynamic wake plumes pulled up behind the tilted CRT corners.
    for (let i = 0; i < 24; i++) {
      const th = rand() * PI * 2;
      const rad = footR * (0.15 + rand() * 0.55);
      sunken.dust.push({
        cx,
        floorY,
        wx: cos(th) * rad,
        wy: 3 + rand() * (crtH * 0.22),
        wz: -abs(sin(th)) * rad * 0.75,
        vx: (rand() - 0.5) * 5.5,
        vy: 5.0 + rand() * 8.5,
        vz: -(1.0 + rand() * 3.5),
        r: 3.0 + rand() * 3.6,
        grow: 2.0 + rand() * 2.2,
        life: 0,
        maxLife: 5.0 + rand() * 2.4,
        alpha: 0.24 + rand() * 0.16,
        curl: 6.0 + rand() * 5.0,
        heavy: false,
        phase: rand() * 6.28,
      });
    }
    // 3) Denser sand grains arcing in 3D & landing back at their own perspective depth (wy = 0).
    for (let i = 0; i < 34; i++) {
      const th = rand() * PI * 2;
      const rad = footR * (0.3 + rand() * 0.65);
      const speedR = 8.0 + rand() * 16.5;
      sunken.dust.push({
        cx,
        floorY,
        wx: cos(th) * rad,
        wy: 0.8 + rand() * 2.5,
        wz: sin(th) * rad * 0.9,
        vx: cos(th) * speedR,
        vy: 11.0 + rand() * 16.0,
        vz: sin(th) * speedR * 0.9,
        r: 1.2 + rand() * 1.5,
        grow: 0.6 + rand() * 0.8,
        life: 0,
        maxLife: 1.4 + rand() * 1.1,
        alpha: 0.52 + rand() * 0.26,
        curl: 0,
        heavy: true,
        phase: rand() * 6.28,
      });
    }
  }

  function baseFloorNormAt(xNorm) {
    const u = sat(xNorm);
    return 0.825 + 0.012 * sin(u * 8.2 + 0.6) + 0.007 * cos(u * 17.5 - 0.9);
  }

  function applySyncedQuat(tumb) {
    if (tumb && Array.isArray(tumb.q) && tumb.q.length === 4) {
      sunken.q = qNorm(tumb.q);
      const al = sqrt(tumb.ax * tumb.ax + tumb.ay * tumb.ay + tumb.az * tumb.az) || 1;
      sunken.ax = tumb.ax / al;
      sunken.ay = tumb.ay / al;
      sunken.az = tumb.az / al;
      if (Number.isFinite(tumb.omega)) sunken.omega = tumb.omega;
      return true;
    }
    return false;
  }

  // Live 1:1 sync while the CRT is still piercing the 3D ocean waves in room.js:
  // exactly the submerged fraction pokes smoothly down from the underwater sea surface!
  window.__syncCrtPlunge = (info) => {
    if (!info) return;
    const isFresh = !sunken.active;
    sunken.active = true;
    sunken.phase = 'piercing';
    if (isFresh) {
      sunken.entryBurstDone = false;
      sunken.pinchBurstDone = false;
      sunken.pierceEmitAcc = 0;
      sunken.ventEmitAcc = 0;
      sunken.sinkAge = 0;
      sunken.plungeBubbles.length = 0;
      sunken.cavityMist.length = 0;
    }
    if (Number.isFinite(info.xNorm)) sunken.xNorm = max(0.12, min(0.88, info.xNorm));
    if (Number.isFinite(info.submergeNorm)) sunken.yNorm = info.submergeNorm;
    if (Number.isFinite(info.crtHNorm)) sunken.crtHNorm = max(0.18, min(0.65, info.crtHNorm));
    if (Number.isFinite(info.vyNorm)) sunken.vy = max(0.02, min(0.28, info.vyNorm));
    applySyncedQuat(info.tumb);
    sunken.plumeSpawned = false;
    sunken.burial = 0;
    sunken.cachedPose = null;
  };

  window.__onCrtPlunged = (arg, legacyTumb) => {
    const isObj = arg && typeof arg === 'object';
    const xNorm = isObj ? arg.xNorm : arg;
    const tumb = isObj ? arg.tumb : legacyTumb;
    const wasPiercing = sunken.active && sunken.phase === 'piercing';

    sunken.active = true;
    // Immediately continue sinking in real time from the exact synced submerged position — ZERO pop-in!
    sunken.phase = 'sinking';
    const rawX = Number.isFinite(xNorm) ? xNorm : sunken.xNorm;
    sunken.xNorm = max(0.12, min(0.88, rawX));
    if (isObj && Number.isFinite(arg.submergeNorm)) {
      sunken.yNorm = arg.submergeNorm;
    } else if (!wasPiercing) {
      // Fallback if triggered directly: start completely above sea surface (-crtHNorm/2) so it enters cleanly!
      sunken.yNorm = -sunken.crtHNorm * 0.52;
    }
    if (isObj && Number.isFinite(arg.crtHNorm)) {
      sunken.crtHNorm = max(0.18, min(0.65, arg.crtHNorm));
    }
    sunken.vx = (sunken.xNorm < 0.5 ? -1 : 1) * 0.003;
    // Carry entry downward velocity smoothly, then water drag brakes it down to 1/8× (0.0256/s).
    sunken.vy = isObj && Number.isFinite(arg.vyNorm) ? max(0.032, min(0.18, arg.vyNorm * 0.72)) : 0.032;
    if (!applySyncedQuat(tumb) && !wasPiercing) {
      sunken.q = qFromEuler(0.28, 0.35, -0.24);
      sunken.ax = -0.24;
      sunken.ay = 0.82;
      sunken.az = 0.52;
    }
    sunken.omega = isObj && tumb && Number.isFinite(tumb.omega) ? max(0.18, min(0.95, tumb.omega * 0.32)) : 0.34;
    sunken.plumeSpawned = false;
    sunken.burial = 0;
    sunken.swayT = 0;
    sunken.sinkAge = 0;
    sunken.cachedPose = null;
    sunken.dust.length = 0;
    if (!wasPiercing) {
      sunken.entryBurstDone = false;
      sunken.pinchBurstDone = false;
      sunken.plungeBubbles.length = 0;
      sunken.cavityMist.length = 0;
    }
    if (!sunken.pinchBurstDone && W > 1 && H > 1) {
      sunken.pinchBurstDone = true;
      const crtH = max(44, round(H * sunken.crtHNorm));
      spawnPinchOffBurst(sunken.xNorm * W, sunken.yNorm * H, round((crtH * 4) / 3), crtH);
    }
  };
  window.__sunkenCrt = sunken;

  function updatePlungeBubbles(dt) {
    const crtH = max(44, round(H * sunken.crtHNorm));
    const crtW = round((crtH * 4) / 3);
    const cx = sunken.xNorm * W;
    const cy = sunken.yNorm * H;
    const halfH = crtH * 0.5;
    const bottomY = cy + halfH;

    // 1) Continuous air entrainment while the CRT pierces the sea surface!
    if (sunken.phase === 'piercing' && bottomY > 1) {
      if (!sunken.entryBurstDone) {
        sunken.entryBurstDone = true;
        spawnPlungeEntryBurst(cx, crtW, crtH);
      }
      sunken.pierceEmitAcc += dt * 78;
      while (sunken.pierceEmitAcc >= 1) {
        sunken.pierceEmitAcc -= 1;
        const side = rand() < 0.5 ? -1 : 1;
        const edgeX = cx + side * crtW * (0.14 + rand() * 0.34);
        const spawnY = max(1, min(bottomY - 2, 2 + rand() * min(crtH * 0.55, bottomY)));
        const rPick = rand();
        if (rPick < 0.16) {
          emitPlungeBubble(edgeX, spawnY, side * (8 + rand() * 14), 8 + rand() * 18, 2.3 + rand() * 1.9, (rand() - 0.5) * 2, 2);
        } else if (rPick < 0.52) {
          emitPlungeBubble(edgeX, spawnY, side * (6 + rand() * 15), 10 + rand() * 20, 1.2 + rand() * 1.1, (rand() - 0.5) * 2, 1);
        } else {
          emitPlungeBubble(edgeX, spawnY, side * (4 + rand() * 12), 6 + rand() * 18, 0.7 + rand() * 0.55, (rand() - 0.5) * 2, 0);
        }
        if (rand() < 0.24) {
          emitCavityMist(edgeX, spawnY, side * (7 + rand() * 10), 6 + rand() * 14, 3.6 + rand() * 4.2, (rand() - 0.5) * 2, 0.16 + rand() * 0.12);
        }
      }
    }

    // 2) Escaping "보글보글" air pockets streaming out of the hollow CRT rear vents/seams while sinking!
    if (sunken.phase === 'sinking') {
      sunken.sinkAge += dt;
      if (sunken.sinkAge < 5.5) {
        const rate = 24 * exp(-sunken.sinkAge * 0.42);
        sunken.ventEmitAcc += dt * rate;
        while (sunken.ventEmitAcc >= 1) {
          sunken.ventEmitAcc -= 1;
          const u = (rand() - 0.5) * 2;
          const bx = cx + u * crtW * 0.34;
          const by = max(2, cy - crtH * (0.08 + rand() * 0.26));
          const kind = rand() < 0.22 ? 2 : rand() < 0.62 ? 1 : 0;
          const r = kind === 2 ? 2.2 + rand() * 1.7 : kind === 1 ? 1.15 + rand() * 1.05 : 0.7 + rand() * 0.5;
          emitPlungeBubble(bx, by, u * (5 + rand() * 9), -4 + rand() * 10, r, (rand() - 0.5) * 2, kind);
        }
      }
    }

    // 3) Advance turbulent aerated cavity mist (billows outward & rises gently to dissolve).
    const driftX = dark ? -2.2 : 2.8;
    for (let i = sunken.cavityMist.length - 1; i >= 0; i--) {
      const m = sunken.cavityMist[i];
      m.life += dt;
      if (m.life >= m.maxLife || m.y < -6) {
        sunken.cavityMist.splice(i, 1);
        continue;
      }
      m.vx = m.vx * exp(-1.9 * dt) + driftX * dt * 0.5;
      // Downward plunge drag reverses smoothly into gentle upward buoyant rise.
      m.vy = m.vy * exp(-2.3 * dt) - 10.5 * dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.r += m.grow * dt * (1 - (m.life / m.maxLife) * 0.6);
    }

    // 4) Advance physical underwater bubbles (wake drag -> buoyant helical/zig-zag rise -> pop at surface!).
    for (let i = sunken.plungeBubbles.length - 1; i >= 0; i--) {
      const b = sunken.plungeBubbles[i];
      b.life += dt;
      if (b.life >= b.maxLife || b.y < -2) {
        sunken.plungeBubbles.splice(i, 1);
        continue;
      }
      // Hydrodynamic drag damps initial downward plunge velocity, while buoyancy pulls upward (-y).
      b.vx = b.vx * exp(-2.1 * dt) + driftX * dt * 0.45;
      b.vy = b.vy * exp(-2.6 * dt) - b.buoyancy * dt;
      const maxRise = -(b.buoyancy * 1.15);
      if (b.vy < maxRise) b.vy = maxRise;
      const zig = sin(b.life * b.zigFreq + b.wobblePhase) * b.zigAmp;
      b.x += (b.vx + zig) * dt;
      b.y += b.vy * dt;
    }
  }

  function updateSunken(dt) {
    if (!sunken.active || W < 2 || H < 2) return;
    updatePlungeBubbles(dt);
    if (sunken.phase === 'piercing') return;
    sunken.swayT += dt;

    const spinQuat = (wRate) => {
      if (abs(wRate) < 1e-5) return;
      const half = 0.5 * wRate * dt;
      const sh = sin(half),
        ch = cos(half);
      sunken.q = qNorm(qMul([ch, sunken.ax * sh, sunken.ay * sh, sunken.az * sh], sunken.q));
    };

    // True seabed elevation in world coordinates (independent of scroll/camera bedLift!).
    // Keep exact 1:1 Home CRT scale (sunken.crtHNorm) unchanged all the way to the seabed!
    const floorNorm = baseFloorNormAt(sunken.xNorm);
    const crtDrawH = max(46, round(H * sunken.crtHNorm));
    // First sand contact (bottom edge kisses sand) -> natural 1/4 burial stop depth (no hard clamp!).
    const touchYNorm = floorNorm - (crtDrawH * 0.305) / H;
    const maxRestYNorm = floorNorm - (crtDrawH * 0.22) / H;
    const burySpan = max(0.02, maxRestYNorm - touchYNorm);

    if (sunken.phase === 'sinking') {
      if (sunken.yNorm < touchYNorm) {
        // Open water: brake plunge momentum smoothly down to ultra-slow 1/8× deep-sea drift (0.0256/s).
        sunken.vy += (0.0256 - sunken.vy) * min(1, dt * 2.2);
        const flutter = sin(sunken.swayT * 0.85) * 0.0045;
        sunken.xNorm = max(0.14, min(0.86, sunken.xNorm + (sunken.vx + flutter) * dt));
        sunken.vx *= exp(-0.6 * dt);
        sunken.yNorm += sunken.vy * dt;
        sunken.omega += (0.18 - sunken.omega) * min(1, dt * 1.1);
        spinQuat(sunken.omega);
      } else {
        // Continuous sand resistance: BOTH vy and omega smoothly decelerate to 0 (NO abrupt stop or snap!).
        const pen = sat((sunken.yNorm - touchYNorm) / burySpan);
        if (!sunken.plumeSpawned) {
          sunken.plumeSpawned = true;
          const impX = sunken.xNorm * W;
          const impY = floorNorm * H;
          spawnSandPlume(impX, impY, round(crtDrawH * (4 / 3)), crtDrawH);
        }
        // Calibrated granular sand drag so vy & omega ease organically to 0 right at ~1/4 burial!
        const linDrag = 0.72 + 1.45 * pen;
        const rotDrag = 0.78 + 1.35 * pen;
        sunken.vy *= exp(-linDrag * dt);
        sunken.vx *= exp(-3.2 * dt);
        sunken.omega *= exp(-rotDrag * dt);

        sunken.xNorm = max(0.14, min(0.86, sunken.xNorm + sunken.vx * dt));
        sunken.yNorm = min(maxRestYNorm, sunken.yNorm + sunken.vy * dt);
        spinQuat(sunken.omega);

        // Smooth burial mound growth tracks actual penetration depth (up to 1/4 burial).
        sunken.burial = max(sunken.burial, sat((sunken.yNorm - touchYNorm) / (burySpan * 0.78)));

        // Only lock to cached buried state once BOTH linear velocity and angular velocity naturally reach ~0!
        if (sunken.vy < 0.00035 && abs(sunken.omega) < 0.0035) {
          sunken.vy = 0;
          sunken.vx = 0;
          sunken.omega = 0;
          sunken.burial = max(0.75, sunken.burial);
          sunken.phase = 'buried';
        }
      }
    } else if (sunken.phase === 'buried') {
      // Keep resting at its exact natural settled depth relative to seabed on resize.
      sunken.yNorm = min(maxRestYNorm, max(touchYNorm + burySpan * 0.6, sunken.yNorm));
    }

    // Advance 3D seabed silt & sand-grain particles in true (wx, wy, wz) space!
    const currentX = dark ? -2.8 : 3.6;
    for (let i = sunken.dust.length - 1; i >= 0; i--) {
      const p = sunken.dust[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        sunken.dust.splice(i, 1);
        continue;
      }
      const u = p.life / p.maxLife;
      if (p.heavy) {
        p.vx *= exp(-1.9 * dt);
        p.vz *= exp(-1.9 * dt);
        p.vy -= 26 * dt; // Gravity pulls grains back toward wy = 0
      } else {
        // Early toroidal ring-vortex roll-up lifts clouds upward, then buoyant stall + gentle water current!
        const lift = p.curl * exp(-p.life * 1.85);
        p.vx = p.vx * exp(-1.1 * dt) + (currentX + sin(sunken.swayT * 1.3 + p.phase) * 2.4) * dt * 0.42;
        p.vz = p.vz * exp(-1.1 * dt) + cos(sunken.swayT * 1.1 + p.phase) * 1.2 * dt * 0.35;
        p.vy = p.vy * exp(-1.25 * dt) + (lift - 2.6 * u) * dt;
      }
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.wz += p.vz * dt;
      p.r += p.grow * dt * (1 - u * 0.75);
      // Clamp to 3D seabed plane wy = 0 (each particle rests at its own perspective depth wz!).
      if (p.wy < 0) {
        p.wy = 0;
        p.vy *= -0.08;
        p.vx *= 0.6;
        p.vz *= 0.6;
      }
    }
  }

  // ---- Above-water 3D ocean waves (exact sync with room.js seaWaveY) -------
  function waveSample(wx, wz, t) {
    const p1 = wx * 0.58 + wz * 1.12 - t * 0.875;
    const p2 = wx * -0.84 + wz * 1.78 + t * 1.075;
    const p3 = wx * 1.48 + wz * 2.85 - t * 1.475;
    const p4 = wx * -2.15 + wz * 4.15 + t * 1.775;
    const c1 = swell(p1 + PI / 2),
      c2 = swell(p2 + PI / 2),
      c3 = swell(p3 + PI / 2),
      c4 = swell(p4 + PI / 2);
    const s1 = swell(p1),
      s2 = swell(p2),
      s3 = swell(p3),
      s4 = swell(p4);
    const dhx = c1 * 0.095 - c2 * 0.088 + c3 * 0.068 - c4 * 0.048;
    const dhz = c1 * 0.185 + c2 * 0.188 + c3 * 0.132 + c4 * 0.094;
    const crest = s1 * 0.34 + s2 * 0.28 + s3 * 0.22 + s4 * 0.16;
    return [dhx, dhz, crest];
  }

  function bakeCloudBuffer() {
    paintedCloudOffset = null;
    if (!cloudReady || !cloudCtx || W < 2 || H < 2) {
      cloudBuf = null;
      return;
    }
    const padX = max(12, round(W * 0.055));
    const iw = cloudImg.naturalWidth,
      ih = cloudImg.naturalHeight;
    let cw = W + padX * 2;
    let ch = round((cw * ih) / iw);
    const maxH = round(horizonRow * 0.88);
    const minH = round(horizonRow * 0.56);
    if (ch > maxH) {
      ch = maxH;
      cw = max(W + padX * 2, round((ch * iw) / ih));
    } else if (ch < minH) {
      ch = minH;
      cw = max(W + padX * 2, round((ch * iw) / ih));
    }
    cloudW = cw;
    cloudH = ch;
    cloudOff.width = cw;
    cloudOff.height = ch;
    cloudCtx.clearRect(0, 0, cw, ch);
    cloudCtx.imageSmoothingEnabled = true;
    cloudCtx.drawImage(cloudImg, 0, 0, cw, ch);
    cloudBuf = cloudCtx.getImageData(0, 0, cw, ch).data;
  }

  function setupScene() {
    dive.resize();
    const rect = canvas.getBoundingClientRect();
    const lead = -parseFloat(getComputedStyle(canvas).top);
    const vw = max(1, rect.width),
      vh = max(1, round(rect.height - lead));
    // Bound the cost of the extra ocean on tall phones to about one
    // original portrait frame, independent of the device pixel ratio.
    const w = vw >= vh ? 320 : max(160, min(260, round(vw / 2), round(sqrt(128000 * vw / rect.height))));
    const h = max(140, round((w * vh) / vw));
    const rows = h + round((h * lead) / vh);
    const night = root.dataset.mode === 'dark';
    if (W === w && H === h && canvas.height === rows && dark === night && vh === viewportH) return;
    dark = night;
    viewportH = vh;
    horizonRow = rows - h;

    ox = 0.5;
    oy = 0.11;
    if (orb) {
      const r = orb.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        ox = (r.left + r.width * 0.5) / vw;
        oy = max(0.04, min(0.35, (r.top + window.scrollY + r.height * 0.5) / vh));
      }
    }

    W = w;
    H = h;
    canvas.width = W;
    canvas.height = rows;
    // A fling can expose the entire sticky runway before the next JS frame.
    outImg = ctx.createImageData(W, rows);
    cleanImg = ctx.createImageData(W, rows);
    cleanBytes = new Uint8Array(cleanImg.data.buffer);
    cleanU32 = new Uint32Array(cleanImg.data.buffer);

    // Underwater R3V buffers.
    uwBase = new Float32Array(W * H);
    rayBuf = new Float32Array(W * H);
    uwStride = round(W * 1.24 + H * 0.3);
    uwFirst = floor(H * 0.61);
    uwEnd = round(H * 1.18);
    floorLight = new Float32Array(uwStride * (uwEnd - uwFirst));
    beam = new Float32Array(uwStride);
    mist = new Float32Array(uwStride);
    skyStrip = new Float32Array((W >> 1) + 1);
    sandY = new Float32Array(W);
    sandGrain = new Float32Array(W * H);

    // Underwater palette harmonized directly with Home's cobalt-azure summer sea (Light)
    // and moonlit marine indigo sea (Dark) filtered through physical water depth absorption.
    const rgb = new Uint8ClampedArray(uwPalette.buffer);
    for (let i = 0; i < uwPalette.length; i++) {
      const q = i / 170;
      if (!dark) {
        rgb[i * 4] = clamp255(round(248 - 234 * exp(-0.88 * q * q)));
        rgb[i * 4 + 1] = clamp255(round(252 - 202 * exp(-1.26 * q)));
        rgb[i * 4 + 2] = clamp255(round(255 - 118 * exp(-1.62 * q)));
      } else {
        rgb[i * 4] = clamp255(round(204 - 198 * exp(-0.56 * q * q)));
        rgb[i * 4 + 1] = clamp255(round(224 - 210 * exp(-0.78 * q)));
        rgb[i * 4 + 2] = clamp255(round(252 - 214 * exp(-1.14 * q)));
      }
      rgb[i * 4 + 3] = 255;
    }

    const tilt = dark ? -0.15 : 0.19;
    let gSeed = 4099;
    for (let y = 0; y < H; y++) {
      const v = y / H,
        depth = 1 - v;
      for (let x = 0; x < W; x++) {
        const u = (x - W * 0.5) / H;
        const ambient = 0.12 + depth * (0.28 + depth * 0.18 + 0.24 / (1 + 4 * sq(u + tilt * (0.9 - v))));
        uwBase[y * W + x] = ambient * (dark ? 62 : 170);
        gSeed = (Math.imul(gSeed, 1664525) + 1013904223) >>> 0;
        sandGrain[y * W + x] = ((gSeed >>> 24) / 255 - 0.5) * 14;
      }
    }

    sunken.cachedPose = null;
    bakeCloudBuffer();
    return true;
  }

  // ---- Render above-water sky, clouds & tilted 3D sea into [0..yLimit(x)] --
  function renderAboveWater(t, uDive, wlArr) {
    // The horizon stays on the same *canvas* row until sticky pins it.
    // The change in camera height still tilts the water during that travel.
    const shift = firstRow / H;
    const horizonY = horizonRow - firstRow;
    const hy = horizonY / H;
    const camH = 2.55 * (1 - uDive) ** 1.55 + 0.08;
    const focal = H * 0.92;
    const halfW = W * 0.5;
    const asp = W / H;

    const driftAmp = cloudW > W ? min(10, floor((cloudW - W) * 0.42)) : 0;
    const shiftPx = driftAmp > 0 ? round(sin(t * 0.065) * driftAmp) : 0;
    const baseOff = cloudBuf ? floor((cloudW - W) * 0.5) + shiftPx : 0;
    const cloudTop = horizonY - cloudH + 2;
    const tr = dark ? 0.34 : 1.0,
      tg = dark ? 0.43 : 1.0,
      tb = dark ? 0.6 : 1.0,
      cOp = dark ? 0.9 : 1.0;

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

    const waterStart = max(0, floor((hy - 0.025) * H));

    // Above the horizon only the slow, integer cloud drift changes. VHS
    // works on a copy, so those rows survive a moving camera verbatim.
    const reuseSky = !wlArr && paintedCloudOffset === shiftPx;
    paintedCloudOffset = wlArr ? null : shiftPx;
    const rows = wlArr ? min(H, ceil(max(...wlArr))) : cleanImg.height;
    for (let y = reuseSky ? waterStart : 0; y < rows; y++) {
      const v = (y + 0.5) / H;
      const mh = (v - hy) / 0.09;
      const mistBand = exp(-(mh * mh));
      const skyT = sat((y + firstRow + 0.5) / horizonRow);

      const dy = y + 0.5 - horizonY;
      const hasWater = y >= waterStart && dy > 0.15;
      let ry = 0,
        zWorld = 0,
        zScale = 0,
        vis = 0,
        fog = 0,
        detailAtt = 0,
        wz = 0;
      if (hasWater) {
        ry = dy / focal;
        zWorld = camH / ry;
        zScale = zWorld / focal;
        vis = 1 - exp(-max(0, dy / (H * 0.032)));
        fog = exp(-zWorld * 0.02);
        detailAtt = 1 / (1 + zWorld * 0.032);
        wz = zWorld - flowZ;
      }

      const inCloudY = cloudBuf && y >= cloudTop && y < horizonY + 2;
      const cRow = inCloudY ? (y - cloudTop) * cloudW : 0;
      const hFade = inCloudY && y > horizonY - 4 ? sat((horizonY + 2 - y) / 6) : 1;

      for (let x = 0; x < W; x++) {
        if (wlArr && y >= wlArr[x]) continue;

        const u = (x + 0.5) / W;
        const dx = (u - ox) * asp;
        const sdy = v - (oy - shift);
        const d2 = dx * dx + sdy * sdy;
        const coreGlow = exp(-d2 * 8.4);
        const wideGlow = exp(-d2 * 1.9);

        let sr, sg, sb;
        if (!dark) {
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

        if (inCloudY) {
          const cx = max(0, min(cloudW - 1, x + baseOff));
          const ci = (cRow + cx) << 2;
          const a0 = cloudBuf[ci + 3];
          if (a0 >= 2) {
            const a = (a0 / 255) * cOp * hFade;
            const inv = 1 - a;
            sr = sr * inv + cloudBuf[ci] * tr * a;
            sg = sg * inv + cloudBuf[ci + 1] * tg * a;
            sb = sb * inv + cloudBuf[ci + 2] * tb * a;
          }
        }

        let r = sr,
          g = sg,
          b = sb;
        if (hasWater) {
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
          const grazing = 1 - ndotv;
          const fresnel = 0.16 + 0.84 * grazing * grazing * grazing;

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
          r = sr + (wr - sr) * vis;
          g = sg + (wg - sg) * vis;
          b = sb + (wb - sb) * vis;
        }

        const idx = (y * W + x) << 2;
        cleanBytes[idx] = clamp255(round(r));
        cleanBytes[idx + 1] = clamp255(round(g));
        cleanBytes[idx + 2] = clamp255(round(b));
        cleanBytes[idx + 3] = 255;
      }
    }
  }

  // ---- Render underwater R3V rays, underside waves, seabed & sunken CRT ----
  function renderUnderwater(uwT, dDive, wlArr) {
    paintedCloudOffset = null;
    // Surface underside angle tilts up as camera descends deeper (dDive 0->1).
    const horizon = 0.56 - 0.12 * dDive;
    const surfaceBand = 0.46 - 0.16 * dDive;
    const tilt = dark ? -0.15 : 0.19;

    // Update CRT landing floor height curve (~0.82H foreground-midground resting depth on the 3D seabed).
    const bedLift = (1 - smooth(0.15, 1.0, dDive)) * H * 0.28;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      sandY[x] =
        H * (0.825 + 0.012 * sin(u * 8.2 + 0.6) + 0.007 * cos(u * 17.5 - 0.9)) + bedLift;
    }

    // Infinite 3D perspective seabed horizon: smoothly rises into view as camera dives,
    // stretching back into deep turquoise water haze with ZERO hard cutoff edge!
    const bedHorizonY = H * (0.49 + (1 - smooth(0.1, 1.0, dDive)) * 0.36);
    const bedCamH = 2.05;
    const bedFocal = H * 0.94;
    const bedHalfW = W * 0.5;
    const sandSample = (px, py, lightVal, i) => {
      const dy = py + 0.5 - bedHorizonY;
      if (dy <= 0.5) return null;
      const wz = (bedCamH * bedFocal) / dy;
      // Smooth physical underwater absorption haze: vanishes seamlessly into the deep water!
      const vis = exp(-wz * (dark ? 0.175 : 0.155)) * smooth(0.5, H * 0.075, dy);
      if (vis < 0.012) return null;
      const wx = (px + 0.5 - bedHalfW) * (wz / bedFocal);

      // Organic non-uniform 3D seabed: domain-warped ripples + macro sandbars + mottled silt pockets.
      const warpA =
        0.55 * swell(wx * 0.42 + wz * 0.31 + 0.7) +
        0.35 * swell(wx * -0.29 + wz * 0.53 - 1.3) +
        0.22 * swell(wx * 0.85 - wz * 0.62 + 2.1);
      const warpB =
        0.48 * swell(wx * -0.37 - wz * 0.44 + 1.9) +
        0.28 * swell(wx * 0.67 + wz * -0.38 - 0.5);

      // Macro sandbar slopes & uneven darker silt hollows (breaks up any uniformity!).
      const dune =
        0.52 * swell(wx * 0.27 + wz * 0.21 + warpA * 0.9) +
        0.34 * swell(wx * -0.49 + wz * 0.36 + warpB * 0.8) +
        0.18 * swell(wx * 0.91 + wz * 0.74 - 0.6);
      const siltPatch = smooth(-0.35, 0.55, 0.6 * swell(wx * 0.58 - wz * 0.41 + warpB * 1.3) + 0.4 * swell(wx * 1.25 + wz * 0.95));

      // Perspective-attenuated asymmetric current ripples (only strong in sandy patches, fading in silt).
      const ripAtt = (1 / (1 + wz * 0.26)) * (0.35 + 0.65 * siltPatch);
      const rPhase = wz * 3.1 + wx * 0.55 + warpA * 2.1 + 0.45 * swell(wx * 1.4 - wz * 0.9);
      const ripRaw = swell(rPhase) + 0.38 * swell(rPhase * 2.0 + 0.9);
      const ripple = ripRaw * ripAtt;

      // Fine foreground pebble/grain breakup (also fades with distance).
      const nearGrain = (sandGrain[i] * (0.6 + 0.4 * siltPatch)) / (1 + wz * 0.14);
      const caust = sat(lightVal / (dark ? 115 : 155));

      let sr, sg, sb;
      if (!dark) {
        // Cobalt-lit sandy crests vs cool azure-slate silt troughs (harmonized with Home ocean).
        sr = 74 + siltPatch * 30 + dune * 16 + ripple * 11 + nearGrain + caust * 116;
        sg = 114 + siltPatch * 22 + dune * 13 + ripple * 10 + nearGrain * 0.9 + caust * 114;
        sb = 160 + siltPatch * 12 + dune * 10 + ripple * 8 + nearGrain * 0.7 + caust * 92;
      } else {
        sr = 10 + siltPatch * 7 + dune * 4 + ripple * 3 + nearGrain * 0.3 + caust * 52;
        sg = 24 + siltPatch * 10 + dune * 6 + ripple * 4.5 + nearGrain * 0.4 + caust * 76;
        sb = 52 + siltPatch * 10 + dune * 8 + ripple * 5.5 + nearGrain * 0.45 + caust * 104;
      }
      return [sr, sg, sb, vis];
    };

    // 1) Project refracted caustic bundles onto floorLight.
    floorLight.fill(0);
    const focal = H * 0.94;
    for (let n = 0; n < 2; n++) {
      const kx = n ? -3.4 : 4.8,
        kz = n ? 5.8 : 2.6;
      const phase = n ? uwT * 1.82 - 1.93 : uwT * 1.55;
      const slope = kz / kx,
        period = (2 * PI) / abs(kx);
      const step = 0.64 / (focal * sqrt(1 + slope * slope));
      for (let z = 0.8; z < 5.5; z += z * step) {
        const shift = slope * z - phase / kx;
        const edge = (uwStride * 0.5 * z) / focal + 0.6;
        const start = -floor((edge - shift) / period) * period - shift;
        for (let x = start; x < edge; x += period) {
          const a = n ? 0.053 * swell(4.8 * x + 2.6 * z - uwT * 1.55) : 0;
          const b = n ? 0 : 0.045 * swell(-3.4 * x + 5.8 * z - uwT * 1.82 + 1.93);
          const c = 0.022 * swell(7.2 * x + 4.1 * z - uwT * 2.25 + 3.86);
          const d = 0.018 * swell(-6.5 * x - 4.4 * z - uwT * 2.48 + 5.79);
          const e = 0.011 * swell(9.8 * x - 3.2 * z - uwT * 3.05 + 7.72);
          const f = 0.01 * swell(-4.2 * x + 10.2 * z - uwT * 3.22 + 9.65);
          const dx =
            -0.38 * (4.8 * a - 3.4 * b + 7.2 * c - 6.5 * d + 9.8 * e - 4.2 * f) +
            0.19 * swell(-2.4 * x + 2.7 * z + uwT * 1.55 + 32 * f);
          const dz =
            -0.38 * (2.6 * a + 5.8 * b + 4.1 * c - 4.4 * d - 3.2 * e + 10.2 * f) +
            0.19 * swell(3.7 * x + 1.3 * z - uwT * 1.82 + 27 * e);

          const k = focal / (z + dz);
          const py = horizon * H + k * 0.94,
            v = py / H;
          const px = uwStride * 0.5 + ((x + dx) * k - (v - horizon) * H * tilt) / (1 + 0.35 * (v - horizon));
          if (py < uwFirst || py >= uwEnd - 1 || px < 1 || px >= uwStride - 1) continue;
          const weight =
            2.36 *
            (H / 120) *
            sat((v - 0.62) * 4.9) *
            sat((1.17 - v) * 6.3) *
            (0.74 + 0.38 * swell(3.7 * x + 2.8 * z - uwT * 1.82 + 3 * n) + e * 20);
          const ix = px | 0,
            iy = py | 0,
            u = px - ix,
            r = py - iy;
          const i = (iy - uwFirst) * uwStride + ix;
          floorLight[i] += weight * (1 - u) * (1 - r);
          floorLight[i + 1] += weight * u * (1 - r);
          floorLight[i + uwStride] += weight * (1 - u) * r;
          floorLight[i + uwStride + 1] += weight * u * r;
        }
      }
    }

    // 2) March volumetric R3V shafts & paint water column + sunlit sand seabed.
    beam.fill(0);
    const attenuation = 1 - 0.4 / H;
    // Shafts march upwards. Stop once every column is hidden by the sky.
    const topRow = wlArr ? max(0, ceil(min(...wlArr))) : 0;
    for (let y = uwEnd - 1; y >= topRow; y--) {
      const row = (y - uwFirst) * uwStride,
        v = y / H;
      const depth = max(0, 1 - v);
      const diffuse = ((0.005 + 0.091 * depth * depth) * H) / 200;
      const spread = (30 - 20 * depth) / H;

      let prev = 0,
        fog = 0;
      for (let x = 1; x < uwStride - 1; x++) {
        const q = beam[x];
        beam[x] = q * attenuation + (prev + beam[x + 1] - 2 * q) * diffuse + (row >= 0 ? floorLight[row + x] : 0);
        prev = q;
        fog += (beam[x] - fog) * spread;
        mist[x] = fog;
      }
      if (y >= H) continue;
      const gain = (0.2 + 0.8 * sat(v * 3.7)) * (dark ? 1.07 : 0.97);
      for (let x = uwStride - 2; x >= 1; x--) {
        fog += (mist[x] - fog) * spread;
        mist[x] = gain * (1.08 * beam[x] + 2.95 * fog) + (row >= 0 ? floorLight[row + x] * 14 : 0);
      }

      const step = 1 / (1 + 0.35 * (v - horizon));
      const start = uwStride * 0.5 - (W * 0.5 + (v - horizon) * H * tilt) * step;
      const surface = sat(1 - v / surfaceBand);
      if (surface > 0) {
        const z = 1.06 / (surfaceBand + 0.06 - v);
        for (let x = 0; x <= W; x += 2) {
          const u = (x - W * 0.5) / H,
            wx = u * z * 0.86;
          const a = swell(4.8 * wx + 2.6 * z - 1.55 * uwT);
          const b = swell(-3.4 * wx + 5.8 * z - 1.82 * uwT + 1.93);
          const c = swell(7.2 * wx + 4.1 * z - 2.25 * uwT + 3.86 + 0.77 * b);
          const d = swell(-6.5 * wx - 4.4 * z - 2.48 * uwT + 5.79 + 0.81 * a);
          const fine = swell(9 * wx + 14 * z - 3.05 * uwT + 2.6 * a + 1.6 * b);
          const ripple = (a + b * 0.94 + c * 0.66 + d * 0.58 + fine * (0.29 + 0.31 * surface)) * 0.31;
          const rim = 0.46 - 3 * v - 2.45 * sq(u + 0.64 * tilt) + ripple * 0.62;
          const sun = 1 / (1 + 24 * sq(u + tilt * 0.45 + 0.12 * ripple));
          skyStrip[x >> 1] =
            surface *
            (dark ? 86 : 106) *
            (0.24 * ripple +
              0.6 * sat(rim * 4) -
              0.2 +
              0.42 / (1 + 168 * rim * rim) +
              0.38 / (1 + 78 * sq(ripple - 0.45)) +
              (1.12 + 0.74 * ripple + 0.38 * fine) * sun * surface);
        }
      }

      for (let x = 0; x < W; x++) {
        if (wlArr && y < wlArr[x]) continue;
        const pos = start + x * step,
          k = pos | 0;
        let light = mist[k] + (pos - k) * (mist[k + 1] - mist[k]);
        const i = y * W + x;
        rayBuf[i] = light;

        const waterLight = surface > 0 ? light + 0.5 * (skyStrip[x >> 1] + skyStrip[(x + 1) >> 1]) : light;
        const waterCol = uwPalette[min(1023, max(0, (uwBase[i] + waterLight) | 0))];
        const bed = y > bedHorizonY ? sandSample(x, y, light, i) : null;
        if (bed) {
          const wr = waterCol & 255,
            wg = (waterCol >> 8) & 255,
            wb = (waterCol >> 16) & 255;
          const v = bed[3];
          const idx = i << 2;
          cleanBytes[idx] = clamp255(round(wr + (bed[0] - wr) * v));
          cleanBytes[idx + 1] = clamp255(round(wg + (bed[1] - wg) * v));
          cleanBytes[idx + 2] = clamp255(round(wb + (bed[2] - wb) * v));
          cleanBytes[idx + 3] = 255;
        } else {
          cleanU32[i] = waterCol;
        }
      }
    }

    // 3) Rising ambient bubbles.
    for (let i = 0; i < bubbles.length; i++) {
      const b = bubbles[i];
      const v = 1 - ((b.y + uwT * b.speed) % 1);
      const bx = (b.x + sin(uwT * 1.4 + b.phase) * b.drift) * W;
      const by = v * H;
      if (bx < 1 || bx >= W - 1 || by < 1 || by >= H - 1) continue;
      if (wlArr && by < wlArr[bx | 0] + 2) continue;
      if (by > sandY[bx | 0] - 2) continue;
      const amount = sat((v - 0.06) * 8) * sat((1 - v) * 7) * (i % 5 ? 0.34 : 0.58);
      const p = (by | 0) * W + (bx | 0),
        u = bx % 1,
        r = by % 1;
      glintPx(p, amount * (1 - u) * (1 - r));
      glintPx(p + 1, amount * u * (1 - r));
      glintPx(p + W, amount * (1 - u) * r);
      glintPx(p + W + 1, amount * u * r);
    }

    // 4) Sunken CRT (live-synced as it pierces the waves -> receiving live R3V rays, shadow, burial & silt!).
    if (sunken.active) {
      renderSunkenCrt(wlArr, sandSample, bedLift);
    }
  }

  function glintPx(p, weight) {
    const i = p << 2;
    cleanBytes[i] += ((dark ? 178 : 244) - cleanBytes[i]) * weight;
    cleanBytes[i + 1] += ((dark ? 224 : 254) - cleanBytes[i + 1]) * weight;
    cleanBytes[i + 2] += (255 - cleanBytes[i + 2]) * weight;
  }

  function drawDustLayer(wlArr, behindCrt, bedLift) {
    for (let i = 0; i < sunken.dust.length; i++) {
      const p = sunken.dust[i];
      if (behindCrt ? p.wz >= 0 : p.wz < 0) continue;
      const u = p.life / p.maxLife;
      const env = smooth(0, 0.14, u) * (1 - smooth(0.32, 1.0, u));
      const aBase = p.alpha * env;
      if (aBase < 0.015) continue;

      // 3D perspective projection onto tilted seabed plane (locked to seabed camera shift bedLift!).
      const pScale = 1 + p.wz * 0.008;
      const sx = p.cx + p.wx * pScale;
      const sy = p.floorY + bedLift + p.wz * 0.44 - p.wy * pScale;
      const rad = max(1.1, p.r * pScale);
      const rInt = ceil(rad);
      const r2 = rad * rad;
      const xMin = max(0, floor(sx - rInt)),
        xMax = min(W - 1, ceil(sx + rInt));
      const yMin = max(0, floor(sy - rInt)),
        yMax = min(H - 1, ceil(sy + rInt));
      for (let py = yMin; py <= yMax; py++) {
        const ny = (py - sy) / rad; // -1 at sunlit top of puff, +1 at shadowed bottom
        for (let px = xMin; px <= xMax; px++) {
          if (wlArr && py < wlArr[px]) continue;
          const dx = px - sx,
            dy = py - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= r2) continue;
          const idxP = py * W + px;
          // Organic billowing density modulated by sandGrain turbulence (no sterile flat discs!).
          const turb = 0.84 + sandGrain[idxP] * 0.022;
          const falloff = max(0, 1 - d2 / r2) * turb;
          const a = min(0.85, aBase * falloff * falloff);
          const rayI = sat(rayBuf[idxP] / (dark ? 115 : 155));
          // Volumetric puff self-shading: warm sunlit upper crest, deeper cool underside.
          const topLit = sat(0.58 - ny * 0.42);
          const dr = (dark ? 20 : 94) + topLit * (dark ? 12 : 34) + rayI * (dark ? 54 : 102);
          const dg = (dark ? 38 : 132) + topLit * (dark ? 16 : 30) + rayI * (dark ? 80 : 94);
          const db = (dark ? 68 : 170) + topLit * (dark ? 22 : 26) + rayI * (dark ? 106 : 82);
          const idx = idxP << 2;
          const inv = 1 - a;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] * inv + dr * a));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] * inv + dg * a));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] * inv + db * a));
        }
      }
    }
  }

  function drawPlungeBubblesLayer(wlArr, behindCrt) {
    const cxSurf = round(sunken.xNorm * W);
    const surfShift = wlArr ? wlArr[max(0, min(W - 1, cxSurf))] : 0;

    // 1) Silvery aerated cavity mist veil (turbulent air-water entrainment cloud).
    for (let i = 0; i < sunken.cavityMist.length; i++) {
      const m = sunken.cavityMist[i];
      if (behindCrt ? m.wz >= 0 : m.wz < 0) continue;
      const u = m.life / m.maxLife;
      const env = smooth(0, 0.12, u) * (1 - smooth(0.35, 1.0, u));
      const aBase = m.alpha * env;
      if (aBase < 0.012) continue;
      const sx = m.x;
      const sy = m.y + surfShift;
      const rad = m.r;
      const rInt = ceil(rad);
      const r2 = rad * rad;
      const xMin = max(0, floor(sx - rInt)),
        xMax = min(W - 1, ceil(sx + rInt));
      const yMin = max(0, floor(sy - rInt)),
        yMax = min(H - 1, ceil(sy + rInt));
      for (let py = yMin; py <= yMax; py++) {
        for (let px = xMin; px <= xMax; px++) {
          if (wlArr && py < wlArr[px]) continue;
          const dx = px - sx,
            dy = py - sy;
          const d2 = dx * dx + dy * dy;
          if (d2 >= r2) continue;
          const idxP = py * W + px;
          const turb = 0.8 + sandGrain[idxP] * 0.028;
          const fall = max(0, 1 - d2 / r2) * turb;
          const a = min(0.62, aBase * fall * fall);
          const rayI = sat(rayBuf[idxP] / (dark ? 115 : 155));
          const mr = (dark ? 115 : 210) + rayI * (dark ? 65 : 42);
          const mg = (dark ? 168 : 240) + rayI * (dark ? 62 : 15);
          const mb = (dark ? 215 : 252) + rayI * (dark ? 38 : 3);
          const idx = idxP << 2;
          const inv = 1 - a;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] * inv + mr * a));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] * inv + mg * a));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] * inv + mb * a));
        }
      }
    }

    // 2) Wobbling Fresnel air bubbles (oblate spheroids, hollow center, bright sunlit rim + specular glint!).
    for (let i = 0; i < sunken.plungeBubbles.length; i++) {
      const b = sunken.plungeBubbles[i];
      if (behindCrt ? b.wz >= 0 : b.wz < 0) continue;
      const u = b.life / b.maxLife;
      const fade = smooth(0, 0.06, u) * (1 - smooth(0.82, 1.0, u));
      if (fade < 0.02) continue;
      const sx = b.x;
      const sy = b.y + surfShift;
      if (sx < -6 || sx > W + 6 || sy < -6 || sy > H + 6) continue;

      if (b.kind === 0) {
        // Shimmering micro-bubble fizz speck (bright backlit air point).
        const px = round(sx),
          py = round(sy);
        if (px < 0 || px >= W || py < 0 || py >= H) continue;
        if (wlArr && py < wlArr[px]) continue;
        glintPx(py * W + px, (0.42 + 0.3 * b.r) * fade);
        continue;
      }

      // Oblate wobbling ellipse for mid & hero bubbles (real rising air pockets flatten vertically!).
      const wob = sin(b.life * b.wobbleFreq + b.wobblePhase);
      const rx = b.r * (b.kind === 2 ? 1.2 + 0.14 * wob : 1.1 + 0.08 * wob);
      const ry = b.r * (b.kind === 2 ? 0.82 - 0.1 * wob : 0.9 - 0.06 * wob);
      const xMin = max(0, floor(sx - rx - 1)),
        xMax = min(W - 1, ceil(sx + rx + 1));
      const yMin = max(0, floor(sy - ry - 1)),
        yMax = min(H - 1, ceil(sy + ry + 1));
      const invRx = 1 / max(0.5, rx),
        invRy = 1 / max(0.5, ry);

      for (let py = yMin; py <= yMax; py++) {
        const ny = (py - sy) * invRy;
        const ny2 = ny * ny;
        if (ny2 > 1.05) continue;
        for (let px = xMin; px <= xMax; px++) {
          if (wlArr && py < wlArr[px]) continue;
          const nx = (px - sx) * invRx;
          const d2 = nx * nx + ny2;
          if (d2 >= 1) continue;
          const rNorm = sqrt(d2);
          const idxP = py * W + px;
          const rayI = sat(rayBuf[idxP] / (dark ? 115 : 155));

          // Fresnel bright rim + crisp upper-left specular glint + subtle dark underside meniscus!
          const rim = smooth(0.42, 0.96, rNorm) * (1 - smooth(0.92, 1.0, rNorm) * 0.35);
          const gx = nx + 0.36,
            gy = ny + 0.38;
          const spec = exp(-(gx * gx + gy * gy) * 9.5);
          const innerTint = (1 - rNorm * rNorm) * 0.14;
          const shadeBot = max(0, ny - 0.25) * rim * 0.28;

          const a = min(0.92, (rim * (0.64 + 0.22 * rayI) + spec * 0.92 + innerTint) * fade);
          if (a < 0.02) continue;

          const br = (dark ? 168 : 232) + spec * 23 - shadeBot * 90;
          const bg = (dark ? 214 : 248) + spec * 7 - shadeBot * 60;
          const bb = 255 - shadeBot * 30;
          const idx = idxP << 2;
          const inv = 1 - a;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] * inv + br * a));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] * inv + bg * a));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] * inv + bb * a));
        }
      }
    }
  }

  function renderSunkenCrt(wlArr, sandSample, bedLift) {
    const mon = document.getElementById('monitor3d');
    if (!mon || typeof mon.renderDeadQuat !== 'function') return;

    const crtH = max(44, round(H * sunken.crtHNorm));
    const crtW = round((crtH * 4) / 3);
    const cx = round(sunken.xNorm * W);
    const floorNorm = baseFloorNormAt(sunken.xNorm);
    const surfY = wlArr ? wlArr[max(0, min(W - 1, cx))] : 0;
    const surfAnchor = surfY + sunken.yNorm * H;
    const bedAnchor = sunken.yNorm * H + bedLift;
    const cy = round(
      sunken.yNorm <= 0
        ? surfAnchor
        : surfAnchor + (bedAnchor - surfAnchor) * sat(sunken.yNorm / max(0.01, floorNorm)),
    );
    const x0 = cx - (crtW >> 1);
    const y0 = cy - (crtH >> 1);
    const hasBubbles = sunken.plungeBubbles.length > 0 || sunken.cavityMist.length > 0;
    // Still completely above water (0% submerged) and no bubbles -> draw nothing underwater!
    if (y0 + crtH <= (wlArr ? surfY - 8 : 0)) {
      if (hasBubbles) {
        drawPlungeBubblesLayer(wlArr, true);
        drawPlungeBubblesLayer(wlArr, false);
      }
      return;
    }

    // Rasterize dead CRT quaternion pose (cached once settled & buried so steady-state cost is 0ms).
    let src;
    if (sunken.phase === 'buried' && sunken.cachedPose) {
      src = sunken.cachedPose;
    } else {
      src = mon.renderDeadQuat(sunken.q[0], sunken.q[1], sunken.q[2], sunken.q[3]);
      if (sunken.phase === 'buried' && src) {
        sunken.cachedPose = new Uint32Array(src);
      }
    }
    if (!src) return;

    const burial = sunken.burial;
    const fogR = dark ? 10 : 34,
      fogG = dark ? 24 : 112,
      fogB = dark ? 56 : 192;
    const fogMix = dark ? 0.38 : 0.28;

    // 4a) Soft dark contact shadow on the sand right beneath the resting monitor.
    if (burial > 0.02) {
      const floorC = sandY[max(0, min(W - 1, cx))];
      const shRx = crtW * 0.42;
      const shRy = max(4, crtH * 0.1);
      for (let py = max(0, floor(floorC - shRy)); py < min(H, ceil(floorC + shRy * 1.6)); py++) {
        for (let px = max(0, floor(cx - shRx)); px < min(W, ceil(cx + shRx)); px++) {
          if (wlArr && py < wlArr[px]) continue;
          if (py < sandY[px] - 1) continue;
          const nx = (px - cx) / shRx;
          const ny = (py - (floorC + 2)) / shRy;
          const d2 = nx * nx + ny * ny;
          if (d2 >= 1) continue;
          const k = 1 - (1 - d2) * 0.38 * burial;
          const idx = (py * W + px) << 2;
          cleanBytes[idx] = round(cleanBytes[idx] * k);
          cleanBytes[idx + 1] = round(cleanBytes[idx + 1] * k);
          cleanBytes[idx + 2] = round(cleanBytes[idx + 2] * k);
        }
      }
    }

    // 4a-2) Back-hemisphere 3D sand silt plumes & plunging air bubbles (wz < 0, BEHIND the CRT!).
    if (sunken.dust.length > 0) drawDustLayer(wlArr, true, bedLift);
    if (hasBubbles) drawPlungeBubblesLayer(wlArr, true);

    // 4b) Composite the sunken CRT pixels, shaded by underwater absorption + live R3V god-rays!
    for (let dy = 0; dy < crtH; dy++) {
      const py = y0 + dy;
      if (py < 0 || py >= H) continue;
      const sy = ((dy * 240) / crtH) | 0;
      const sRow = sy * 320;
      for (let dx = 0; dx < crtW; dx++) {
        const px = x0 + dx;
        if (px < 0 || px >= W) continue;
        if (wlArr && py < wlArr[px]) continue;

        // Shallow 1/4 burial line: only bottom ~25% of CRT rests inside the sand drift!
        if (burial > 0.01) {
          const uX = (px - cx) / max(1, crtW * 0.48);
          const sideBell = max(0, 1 - uX * uX);
          const mound =
            burial *
            sideBell *
            sideBell *
            (crtH * 0.088 + 1.4 * sin(px * 0.21 + 0.8) + 0.8 * cos(px * 0.43));
          const buryLine = sandY[px] - mound;
          if (py > buryLine) continue;
        }

        const sx = ((dx * 320) / crtW) | 0;
        const p = src[sRow + sx];
        const a = p >>> 24;
        if (a < 24) continue;

        let cr = p & 255,
          cg = (p >> 8) & 255,
          cb = (p >> 16) & 255;

        // Physical underwater wavelength attenuation (red drops fastest with depth).
        cr *= dark ? 0.34 : 0.66;
        cg *= dark ? 0.54 : 0.88;
        cb *= dark ? 0.72 : 0.98;
        cr += (fogR - cr) * fogMix;
        cg += (fogG - cg) * fogMix;
        cb += (fogB - cb) * fogMix;

        // Live R3V god-ray & caustic illumination directly from rayBuf!
        const rayI = rayBuf[py * W + px];
        const rayNorm = sat(rayI / (dark ? 110 : 150));
        // Subtle dancing underwater caustic web modulated across CRT casing & dead glass.
        const caustWave = 0.5 + 0.5 * swell(px * 0.23 + py * 0.14 - uwTime * 1.65) * swell(px * -0.17 + py * 0.27 + uwTime * 1.25);
        const lum = (cr * 0.3 + cg * 0.55 + cb * 0.15) / 255;
        const rayLift = rayNorm * (0.56 + 0.72 * lum) + rayNorm * caustWave * 0.34;
        if (!dark) {
          cr += rayLift * 108;
          cg += rayLift * 142;
          cb += rayLift * 136;
        } else {
          cr += rayLift * 48;
          cg += rayLift * 88;
          cb += rayLift * 118;
        }

        const idx = (py * W + px) << 2;
        if (a >= 245) {
          cleanBytes[idx] = clamp255(round(cr));
          cleanBytes[idx + 1] = clamp255(round(cg));
          cleanBytes[idx + 2] = clamp255(round(cb));
        } else {
          const af = a / 255,
            inv = 1 - af;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] * inv + cr * af));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] * inv + cg * af));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] * inv + cb * af));
        }
      }
    }

    // 4c) Seamless shallow sand drift hugging the bottom 1/4 rim of the CRT (exact 3D seabed sample!).
    if (burial > 0.05) {
      const halfSpan = round(crtW * 0.48);
      for (let px = max(0, cx - halfSpan); px <= min(W - 1, cx + halfSpan); px++) {
        const uX = (px - cx) / max(1, crtW * 0.48);
        const sideBell = max(0, 1 - uX * uX);
        const mound =
          burial *
          sideBell *
          sideBell *
          (crtH * 0.068 + 1.3 * sin(px * 0.21 + 0.8) + 0.8 * cos(px * 0.43));
        if (mound < 0.7) continue;
        const sy = sandY[px];
        const yTop = max(0, floor(sy - mound));
        const yBot = min(H - 1, ceil(sy + 4));
        for (let py = yTop; py <= yBot; py++) {
          if (wlArr && py < wlArr[px]) continue;
          const topFade = smooth(0, 2.2, py - yTop);
          const botFade = py > sy ? 1 - smooth(0, 4.0, py - sy) : 1;
          const k = topFade * botFade * burial * smooth(0, 0.25, sideBell);
          if (k < 0.02) continue;
          const i = py * W + px;
          // Sample the exact 3D seabed slightly shifted upward so the heaped sand matches surrounding floor seamlessly!
          const bed = sandSample ? sandSample(px, min(H - 1, round(sy + (py - yTop) * 0.5)), rayBuf[i], i) : null;
          if (!bed) continue;
          const waterCol = uwPalette[min(1023, max(0, (uwBase[i] + rayBuf[i]) | 0))];
          const wr = waterCol & 255,
            wg = (waterCol >> 8) & 255,
            wb = (waterCol >> 16) & 255;
          const v = bed[3];
          const sr = wr + (bed[0] - wr) * v;
          const sg = wg + (bed[1] - wg) * v;
          const sb = wb + (bed[2] - wb) * v;
          const idx = i << 2;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] * (1 - k) + sr * k));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] * (1 - k) + sg * k));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] * (1 - k) + sb * k));
        }
      }
    }

    // 4d) Front-hemisphere 3D sand silt plumes & plunging Fresnel bubbles (wz >= 0, wrapping OVER the CRT!).
    if (sunken.dust.length > 0) drawDustLayer(wlArr, false, bedLift);
    if (hasBubbles) drawPlungeBubblesLayer(wlArr, false);
  }

  // ---- Composite frame for current scroll progress s in [0..1] -------------
  let t0 = performance.now();
  window.__seaT0 = t0;
  let uwTime = 0.42;
  let lastSceneTick = 0,
    lastVhsTick = 0,
    animId = 0;

  function renderScene(now, progress = sat(window.scrollY / dive.end)) {
    if (!cleanImg) return;
    const dt = lastSceneTick ? min(0.08, (now - lastSceneTick) * 0.001) : 1 / 15;
    lastSceneTick = now;
    const t = (now - t0) * 0.001;
    uwTime += dt * 0.25; // Serene 0.25x underwater R3V clock
    scrollS = progress;
    // Project the waterline and seabed into the visible rows. Keeping the
    // sky on the same VHS scanlines avoids a small jump at the crossing.
    firstRow = scrollS <= crossingStart ? 0 : min(horizonRow, round(scrollS * dive.end * H / viewportH));
    const offset = firstRow * W * 4;
    if (cleanBytes.byteOffset !== offset) {
      cleanBytes = new Uint8Array(cleanImg.data.buffer, offset);
      cleanU32 = new Uint32Array(cleanImg.data.buffer, offset);
    }
    updateSunken(dt, sat((scrollS - 0.5) / 0.5));

    if (scrollS <= crossingStart) {
      // Pure above-water sky, clouds & tilting 3D ocean surface.
      renderAboveWater(t, scrollS / 0.5, null);
    } else if (scrollS >= crossingEnd) {
      // Pure underwater R3V rays, underside waves, sunlit sand seabed & sunken CRT.
      renderUnderwater(uwTime, sat((scrollS - 0.5) / 0.5), null);
    } else {
      // Live waterline crossing! Water surface rises across the lens as you dive down.
      const wProg = smooth(crossingStart, crossingEnd, scrollS);
      const wlArr = new Float32Array(W);
      const baseWl = H * (1.06 - 1.12 * wProg);
      for (let x = 0; x < W; x++) {
        wlArr[x] =
          baseWl +
          sin(x * 0.038 - t * 1.15) * (H * 0.015) +
          cos(x * 0.089 + t * 1.65) * (H * 0.009) +
          sin(x * 0.173 - t * 2.1) * (H * 0.004);
      }
      renderAboveWater(t, min(0.98, scrollS / 0.5), wlArr);
      renderUnderwater(uwTime, sat((scrollS - 0.5) / 0.5), wlArr);

      // Luminous surface-tension meniscus highlight right along the wave crossing!
      for (let x = 0; x < W; x++) {
        const wy = wlArr[x];
        const y0 = max(0, floor(wy - 3));
        const y1 = min(H - 1, ceil(wy + 3));
        for (let y = y0; y <= y1; y++) {
          const band = exp(-sq((y - wy) / 1.9));
          const idx = (y * W + x) << 2;
          cleanBytes[idx] = clamp255(round(cleanBytes[idx] + band * (dark ? 42 : 76)));
          cleanBytes[idx + 1] = clamp255(round(cleanBytes[idx + 1] + band * (dark ? 78 : 98)));
          cleanBytes[idx + 2] = clamp255(round(cleanBytes[idx + 2] + band * (dark ? 105 : 108)));
        }
      }
    }

    // Direct article loads start pinned. Seed the hidden rows for flings
    // that cross the whole sky before the next main-thread frame.
    if (offset && !cleanImg.data[3]) cleanImg.data.copyWithin(0, offset, offset * 2);
    presentVhs();
  }

  function presentVhs() {
    const frame = cleanImg.data;
    // Filter the whole scrollable image so a fling never reveals a seam.
    if (ensureVhs()) {
      const mem = new Uint8Array(vhs.memory.buffer, vhsPtr, frame.length);
      mem.set(frame);
      vhs.vhs_apply_rgba(W, canvas.height, vhsFrame++, 1001 / 30000);
      outImg.data.set(new Uint8Array(vhs.memory.buffer, vhsPtr, frame.length));
    } else {
      outImg.data.set(frame);
    }
    ctx.putImageData(outImg, 0, 0);
  }

  cloudImg.onload = () => {
    cloudReady = true;
    bakeCloudBuffer();
    if (cleanImg) renderScene(performance.now());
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
      if (cleanImg) presentVhs();
    })
    .catch(() => {});

  function loop(now) {
    animId = 0;
    if (document.hidden) return;
    animId = requestAnimationFrame(loop);
    const progress = dive.tick(now);
    const moving = progress !== scrollS;
    if (now - lastVhsTick < 33.3 && !moving) return;
    lastVhsTick = now;
    // Update scene at ~15fps (or immediately during scroll / active CRT sinking, bubbles & dust plume!).
    const activeMotion =
      moving ||
      (sunken.active &&
        (sunken.phase !== 'buried' ||
          sunken.dust.length > 0 ||
          sunken.plungeBubbles.length > 0 ||
          sunken.cavityMist.length > 0));
    if (activeMotion || now - lastSceneTick >= 66) {
      renderScene(now, progress);
    } else {
      presentVhs();
    }
  }

  function refresh() {
    if (setupScene()) renderScene(performance.now());
  }
  refresh();
  if (!document.hidden) animId = requestAnimationFrame(loop);
  addEventListener('resize', refresh);
  new MutationObserver(refresh).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animId) {
        cancelAnimationFrame(animId);
        animId = 0;
      }
    } else if (!animId) {
      lastVhsTick = 0;
      lastSceneTick = performance.now();
      animId = requestAnimationFrame(loop);
    }
  });
})();
