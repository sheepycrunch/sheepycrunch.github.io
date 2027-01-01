// The room behind the monitor:
// - Retractable low-res textured power cable hidden completely behind the CRT at rest.
// - Drag aside to reveal the cracked wall hole; releasing while connected gently reels home.
// - Pulling to maxDist (~1.5× casing width) triggers rubbery resistance, trembling,
//   the COEIROINK plea line, and a 1.0s post-line countdown to snap.
// - Releasing after a snap drops the dead CRT into the Ethereal sea with a pixelated
//   "풍덩!" splash, cleanly sinking and disappearing to leave the hole permanently exposed.
(() => {
  const button = document.getElementById('monitor');
  const panel = button.parentElement;
  const stage = panel.parentElement;
  const holeEl = stage.querySelector('.hole');
  const canvas = document.getElementById('monitor3d');
  const room = document.getElementById('home-zone') || document.querySelector('main');
  const behind = room.querySelector('.cord.behind');
  const ahead = room.querySelector('.cord.ahead');
  const ctxB = behind?.getContext('2d');
  const ctxA = ahead?.getContext('2d');
  const ctxMon = canvas?.getContext('2d');
  if (!ctxB || !ctxA) return;

  const root = document.documentElement;
  const { max, min, abs, hypot, random, cos, sin, sqrt, atan2, floor, ceil, round, PI } = Math;

  // Where the casing rests inside the 320×240 frame, aligned with the raster hole.
  const HOME_X = 0.496,
    HOME_Y = 0.508;
  let x = 0,
    y = 0,
    jx = 0,
    jy = 0,
    grab = null,
    dragged = false,
    reelV = 0;

  // Strain / resistance / plea countdown state.
  let strainState = 'idle', // 'idle' | 'loading' | 'counting'
    strainStart = 0,
    snapDue = 0,
    snapTimer = 0,
    rawPull = 0;

  // Post-snap sea drop / splash / sink / delayed stub retraction state.
  let falling = false,
    splashed = false,
    bubbled = false,
    splashAt = 0,
    sunk = false,
    stubRetractAt = 0,
    stubOrigSeg = 0,
    stubRemain = 1,
    stubGone = false,
    fallVx = 0,
    fallVy = 0,
    fallRot = 0,
    fallSpin = 0,
    lastDragVx = 0,
    lastDragVy = 0,
    lastMoveAt = 0;

  function applyTransform() {
    panel.style.translate = x + jx + 'px ' + (y + jy) + 'px';
  }

  function cancelStrain() {
    if (strainState === 'idle') return;
    strainState = 'idle';
    clearTimeout(snapTimer);
    snapTimer = 0;
    jx = jy = 0;
    canvas.tremble?.(0, 0);
    canvas.stopPlea?.();
    applyTransform();
  }

  // ---- dragging constrained strictly by real max cord length ----------------

  function place(nx, ny, fromDrag) {
    if (falling || sunk) return;
    const m = room.getBoundingClientRect(),
      s = stage.getBoundingClientRect(),
      cx = s.left + s.width * HOME_X,
      cy = s.top + s.height * HOME_Y;
    // Keep part of the casing within viewport bounds.
    let bx = max(m.left + 24 - cx, min(m.right - 24 - cx, nx));
    let by = max(m.top + 24 - cy, min(m.bottom - 24 - cy, ny));

    if (!cut && geo) {
      // Measure true physical cord length from wall hole center to the CRT rear power port.
      const cdx = geo.plugBase.x + bx - geo.hole.x;
      const cdy = geo.plugBase.y + by - geo.hole.y;
      const cordDist = hypot(cdx, cdy);
      rawPull = cordDist;
      const maxLen = geo.maxCord;
      if (cordDist > maxLen) {
        // Hard taut cable ceiling: caps tightly at maxCord + <=4px elastic shudder so
        // max pull distance is strictly governed by cord length and never touches the sea.
        const ex = cordDist - maxLen;
        const clamped = maxLen + (4 * ex) / (ex + 45);
        const sc = clamped / cordDist;
        bx = geo.hole.x + cdx * sc - geo.plugBase.x;
        by = geo.hole.y + cdy * sc - geo.plugBase.y;
      }
      if (fromDrag && grab) {
        if (cordDist >= maxLen - 1) {
          if (strainState === 'idle') beginStrain();
        } else if (cordDist < maxLen - 14 && strainState !== 'idle') {
          cancelStrain();
        }
      }
    } else {
      rawPull = hypot(bx, by);
    }

    canvas.sway?.((bx - x) / s.width, (by - y) / s.height);
    x = bx;
    y = by;
    applyTransform();
    wake();
  }

  function beginStrain() {
    if (cut || strainState !== 'idle') return;
    strainState = 'loading';
    const arm = (snapMs) => {
      if (strainState !== 'loading' || cut || !grab) return;
      strainState = 'counting';
      strainStart = performance.now();
      const wait = snapMs;
      snapDue = strainStart + wait;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => {
        if (strainState === 'counting' && grab && !cut) tear();
      }, wait);
      wake();
    };
    if (canvas.plea) canvas.plea(arm);
    else arm(4694);
    wake();
  }

  button.addEventListener('pointerdown', (e) => {
    if (e.button || falling || sunk) return;
    reelV = 0;
    lastDragVx = lastDragVy = 0;
    lastMoveAt = performance.now();
    grab = { id: e.pointerId, px: e.clientX, py: e.clientY, x, y };
    dragged = false;
    button.setPointerCapture(e.pointerId);
  });
  button.addEventListener('pointermove', (e) => {
    if (!grab || e.pointerId !== grab.id || falling || sunk) return;
    const dx = e.clientX - grab.px,
      dy = e.clientY - grab.py;
    if (!dragged && hypot(dx, dy) <= 6) return;
    const now = performance.now();
    const dt = max(0.008, (now - lastMoveAt) / 1000);
    const prevX = x,
      prevY = y;
    dragged = true;
    panel.classList.add('dragging');
    place(grab.x + dx, grab.y + dy, true);
    lastDragVx = max(-420, min(420, (x - prevX) / dt));
    lastDragVy = max(-240, min(380, (y - prevY) / dt));
    lastMoveAt = now;
  });
  function release(e) {
    if (!grab || e.pointerId !== grab.id) return;
    grab = null;
    rawPull = hypot(x, y);
    panel.classList.remove('dragging');
    cancelStrain();
    if (cut && !falling && !sunk) startFall();
    else if (!cut && hypot(x, y) > 0.6) {
      reelV = 0;
      wake();
    }
    setTimeout(() => (dragged = false));
  }
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
  button.addEventListener(
    'click',
    (e) => {
      if (dragged) e.stopImmediatePropagation();
      dragged = false;
    },
    true,
  );

  // ---- post-snap drop into the Ethereal sea (true 3D rigid-body tumble!) ----

  function startFall(fx, fy, fz) {
    if (falling || sunk) return;
    falling = true;
    splashed = false;
    panel.style.pointerEvents = 'none';
    button.style.pointerEvents = 'none';
    button.disabled = true;
    const stale = performance.now() - lastMoveAt > 120;
    const dir = x < 0 ? -1 : 1;
    // Crisp recoil pop off the snapped cord + true 3D torque tumble inside monitor3d.js!
    fallVx = stale ? dir * 68 : max(-260, min(260, lastDragVx * 0.25 + dir * 58));
    fallVy = -95;
    fallRot = 0;
    fallSpin = 0;
    canvas.style.rotate = '';
    const baseSpin = 8.7 + random() * 3.6;
    canvas.startTumble?.(fx ?? dir, fy ?? 0, fz ?? 0.35, baseSpin);
    wake();
  }

  // ---- low-res pixel buffer setup -------------------------------------------

  const bayer2 = [0, 2, 3, 1];
  const pack = (r, g, b, a = 255) => ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
  const palLight = [
    pack(16, 20, 31),
    pack(30, 37, 53),
    pack(50, 61, 84),
    pack(81, 96, 127),
    pack(138, 156, 186),
  ];
  const palDark = [
    pack(9, 13, 23),
    pack(24, 34, 52),
    pack(48, 63, 92),
    pack(88, 112, 154),
    pack(158, 186, 228),
  ];
  const bootLight = [
    pack(24, 29, 41),
    pack(44, 52, 70),
    pack(70, 82, 106),
    pack(106, 121, 150),
    pack(156, 173, 200),
  ];
  const bootDark = [
    pack(14, 20, 33),
    pack(34, 46, 68),
    pack(64, 82, 114),
    pack(108, 132, 172),
    pack(172, 198, 236),
  ];
  const copper = [pack(146, 78, 24), pack(204, 124, 42), pack(242, 184, 88), pack(255, 224, 146)];
  const wireBrown = pack(124, 72, 42),
    wireBlue = pack(54, 98, 154);

  let cw = 0,
    ch = 0,
    unit = 2;
  let imgB, pixB, imgA, pixA;
  let behindHasInk = true,
    aheadHasInk = true;

  function syncBuffers(mw, mh, sw) {
    unit = max(1, sw / 320);
    const nw = max(1, ceil(mw / unit)),
      nh = max(1, ceil(mh / unit));
    if (nw === cw && nh === ch && imgB) return;
    cw = nw;
    ch = nh;
    behind.width = ahead.width = cw;
    behind.height = ahead.height = ch;
    imgB = ctxB.createImageData(cw, ch);
    pixB = new Uint32Array(imgB.data.buffer);
    imgA = ctxA.createImageData(cw, ch);
    pixA = new Uint32Array(imgA.data.buffer);
    behindHasInk = aheadHasInk = true;
  }

  // ---- Verlet cable physics + sparks + sea splash ---------------------------

  const N = 28;
  const point = (px, py) => ({ x: px, y: py, ox: px, oy: py });
  let ropes,
    cut = false,
    queued = false,
    still = 0,
    before = 0,
    spare = 0,
    geo;
  let sparkFx = null,
    splashFx = null;

  function measure() {
    const m = room.getBoundingClientRect(),
      s = stage.getBoundingClientRect(),
      port = canvas.port || { x: 160, y: 152 };
    syncBuffers(m.width, m.height, s.width);
    const hr = holeEl?.getBoundingClientRect();
    const hole =
      hr && hr.width > 0
        ? { x: hr.left + hr.width * 0.5 - m.left, y: hr.top + hr.height * 0.5 - m.top }
        : { x: s.left - m.left + s.width * HOME_X, y: s.top - m.top + s.height * HOME_Y };
    const plugBase = {
      x: s.left - m.left + (port.x / 320) * s.width,
      y: s.top - m.top + (port.y / 240) * s.height,
    };
    const waterY = m.height * 0.8;
    // Cap max cord length so pulling straight down NEVER lets the CRT or twintails touch
    // the ocean (even as cordPull tilts the rear port upward), while sideways pull still
    // cleanly exposes the wall hole behind the CRT.
    const monBottomRest = s.top - m.top + s.height * 0.785;
    const seaSafeCord = max(s.width * 0.25, m.height * 0.745 - monBottomRest);
    const maxReach = hypot(max(120, m.width * 0.5 - 24), max(120, m.height * 0.5 - 24)) * 0.84;
    const maxCord = min(s.width * 0.62, seaSafeCord, maxReach);
    geo = {
      w: s.width,
      sh: s.height,
      sLeft: s.left,
      sTop: s.top,
      mLeft: m.left,
      mTop: m.top,
      mw: m.width,
      mh: m.height,
      waterY,
      hole,
      plugBase,
      plug: {
        x: plugBase.x + x + jx,
        y: plugBase.y + y + jy,
      },
      maxCord,
      snap: maxCord,
    };
  }

  // Exact 3D sea-plane surface height at screen X, synced to atmo.js half-speed waves.
  function seaWaveY(sx, now) {
    const t = (now - (window.__seaT0 || 0)) * 0.001;
    const hy = geo.mh * 0.73;
    const focal = geo.mh * 0.92;
    const dy = max(8, geo.waterY - hy);
    const zW = 2.55 / (dy / focal);
    const xW = ((sx - geo.mw * 0.5) / focal) * zW;
    const wx = xW - t * 0.975;
    const wz = zW - t * 0.45;
    const crest =
      sin(wx * 0.58 + wz * 1.12 - t * 0.875) * 0.34 +
      sin(wx * -0.84 + wz * 1.78 + t * 1.075) * 0.28 +
      sin(wx * 1.48 + wz * 2.85 - t * 1.475) * 0.22 +
      sin(wx * -2.15 + wz * 4.15 + t * 1.775) * 0.16;
    return geo.waterY + crest * 5.2 + sin(sx * 0.05 - t * 1.9) * 1.4;
  }

  function lay() {
    const { hole, plug } = geo;
    const span = hypot(plug.x - hole.x, plug.y - hole.y);
    const points = [];
    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      points.push(point(hole.x + (plug.x - hole.x) * t, hole.y + (plug.y - hole.y) * t));
    }
    ropes = [{ points, a: 'hole', b: 'plug', seg: max(0.5, span) / (N - 1), strain: 0 }];
  }

  function step(h, now) {
    const { hole, maxCord, w, waterY } = geo;

    // 1. Gentle spring reel-back when released while still connected.
    if (!cut && !grab) {
      const pull = hypot(x, y);
      if (pull > 0.6) {
        // Unhurried, relaxed spring reel (~105 px/s on 640px desktop) so the hole
        // stays comfortably visible and clickable before the CRT glides home.
        const cruise = w * 0.165;
        const targetV = min(cruise, pull * 2.1);
        reelV += (targetV - reelV) * min(1, h * 3.4);
        const move = min(pull, reelV * h);
        const nx = x - (x / pull) * move,
          ny = y - (y / pull) * move;
        canvas.sway?.((nx - x) / w, (ny - y) / w);
        x = nx;
        y = ny;
        applyTransform();
        measure();
      } else if (x !== 0 || y !== 0) {
        x = y = jx = jy = reelV = 0;
        applyTransform();
        measure();
      }
    }

    // 1b. Enforce hard cord ceiling even as 3D CRT pose rotation shifts the rear plug.
    if (!cut && grab) {
      const cdx = geo.plugBase.x + x - hole.x;
      const cdy = geo.plugBase.y + y - hole.y;
      const cd = hypot(cdx, cdy);
      if (cd > maxCord + 4) {
        const sc = (maxCord + 4) / cd;
        x = hole.x + cdx * sc - geo.plugBase.x;
        y = hole.y + cdy * sc - geo.plugBase.y;
        applyTransform();
        measure();
      }
    }

    // 2. Trembling & CRT face RF static crackle while at max-cord strain (no red screen).
    let strainProg = 0;
    if (strainState !== 'idle' && !cut && grab) {
      strainProg =
        strainState === 'counting' && snapDue > strainStart
          ? max(0, min(1, (now - strainStart) / (snapDue - strainStart)))
          : 0.08;
      const amp = 3.8 + strainProg * 4.8;
      jx = (random() - 0.5) * amp;
      jy = (random() - 0.5) * amp;
      applyTransform();
      canvas.tremble?.(0.45 + strainProg * 0.55, strainProg);
      canvas.setStrainGain?.(strainProg);
      measure();
    } else if (jx || jy) {
      jx = jy = 0;
      applyTransform();
      canvas.tremble?.(0, 0);
    }

    // 2b. Apply physical cord-tension torque ONLY when actually dragged away from home (0 at rest!).
    const dragDist = hypot(x, y);
    if (!cut && !falling && !sunk && dragDist > 8) {
      const cdx = geo.plug.x - hole.x,
        cdy = geo.plug.y - hole.y,
        cd = hypot(cdx, cdy) || 1;
      const baseT = max(0, min(1, (dragDist - maxCord * 0.18) / (maxCord * 0.82)));
      const tension = strainState !== 'idle' ? 1 : baseT * baseT * (3 - 2 * baseT);
      canvas.cordPull?.(-cdx / cd, -cdy / cd, tension);
    } else {
      canvas.cordPull?.(0, 0, 0);
    }

    // 3. Post-snap gravity drop -> 3D sea-plane intersection & "풍덩!" splash -> bubbles -> sink.
    if (falling && !sunk) {
      const monBottom = geo.sTop - geo.mTop + y + geo.sh * 0.78;
      const inWater = monBottom >= waterY;
      if (inWater && !splashed) {
        splashed = true;
        splashAt = now;
        const splashX = geo.sLeft - geo.mLeft + x + geo.w * HOME_X;
        spawnSplash(splashX, waterY);
        canvas.setWaterDrag?.(true);
        canvas.dispatchEvent(new Event('splash'));
      }
      if (splashed && !bubbled && now - splashAt >= 150) {
        bubbled = true;
        canvas.dispatchEvent(new Event('bubble'));
      }
      if (!inWater) {
        fallVy += 1380 * h;
        fallVx *= 0.992;
      } else {
        // Water drag slows the plunge into a steady sink timed with the underwater bubble SFX.
        fallVy += (182 - fallVy) * min(1, h * 5.2);
        fallVx *= 0.94;
      }
      x += fallVx * h;
      y += fallVy * h;
      applyTransform();
      // Live 17-point wavy 3D ocean-plane polygon clip (follows the moving 3D waves in atmo.js!).
      if (geo.sTop - geo.mTop + y + geo.sh * 0.9 >= waterY - 14) {
        const panelLeft = geo.sLeft - geo.mLeft + x;
        const panelTop = geo.sTop - geo.mTop + y;
        const pad = 160;
        const steps = 16;
        const poly = [`${-pad}px ${-pad}px`, `${(geo.w + pad).toFixed(1)}px ${-pad}px`];
        for (let i = steps; i >= 0; i--) {
          const lx = -pad + ((geo.w + pad * 2) * i) / steps;
          const wy = seaWaveY(panelLeft + lx, now) - panelTop;
          poly.push(`${lx.toFixed(1)}px ${max(-pad, wy).toFixed(1)}px`);
        }
        panel.style.clipPath = `polygon(${poly.join(',')})`;
      }
      measure();
      // Live 1:1 single-model sync across the sea surface: the exact submerged portion enters
      // the underwater view pixel-by-pixel with the same 3D quaternion as it pierces the waves!
      const pLeft = geo.sLeft - geo.mLeft + x;
      const pTop = geo.sTop - geo.mTop + y;
      const cxCss = pLeft + geo.w * 0.5;
      const cyCss = pTop + geo.sh * 0.5;
      const wyCenter = seaWaveY(cxCss, now);
      const vh = max(1, window.__getDiveHeight?.() || innerHeight);
      const syncData = {
        xNorm: cxCss / max(1, geo.mw),
        submergeNorm: (cyCss - wyCenter) / vh,
        crtHNorm: geo.sh / vh,
        vyNorm: fallVy / vh,
        tumb: canvas.getTumble?.(),
      };
      window.__syncCrtPlunge?.(syncData);
      // Fully submerged & underwater refracted ghost dissolved -> hide above-water CRT & seamlessly hand off physics!
      if (pTop + geo.sh * 0.08 > waterY + 26 * unit) {
        sunk = true;
        falling = false;
        canvas.stopTumble?.();
        panel.style.visibility = 'hidden';
        panel.setAttribute('aria-hidden', 'true');
        window.__onCrtPlunged?.(syncData);
        if (ropes.length > 1) ropes = [ropes[0]];
        stubRetractAt = now + 1000;
        stubOrigSeg = ropes[0]?.seg || 0;
        stubRemain = 1;
        stubGone = false;
      }
    }

    // 3b. 1.0s after CRT disappears into the sea, slowly reel the long dangling stub into the hole.
    if (cut && sunk && !stubGone && ropes[0]) {
      if (now >= stubRetractAt) {
        const p = min(1, (now - stubRetractAt) / 2600);
        const ease = p * p * (3 - 2 * p);
        stubRemain = 1 - ease;
        ropes[0].seg = stubOrigSeg * stubRemain;
        const pullK = min(1, h * (2.2 + 9.5 * ease));
        for (let i = 1; i < ropes[0].points.length; i++) {
          const q = ropes[0].points[i];
          q.x += (hole.x - q.x) * pullK;
          q.y += (hole.y - q.y) * pullK;
          q.ox += (hole.x - q.ox) * pullK;
          q.oy += (hole.y - q.oy) * pullK;
        }
        if (p >= 1) {
          stubRemain = 0;
          stubGone = true;
          ropes = [];
        }
      }
    }

    // 4. Verlet cable dynamics (razor-taut at max length; drooping stubs when cut).
    let span = 0,
      taut = 0;
    if (!cut && ropes[0]) {
      span = hypot(geo.plug.x - hole.x, geo.plug.y - hole.y);
      taut = smoothstep(0.55, 0.96, span / maxCord);
      // Zero hanging loop at rest; gentle catenary mid-drag; ZERO slack at full stretch!
      const slack = min(w * 0.055, span * 0.1) * (1 - taut);
      ropes[0].seg = max(0.4, min(maxCord, span + slack)) / (N - 1);
      ropes[0].strain = strainState !== 'idle' ? 1 : taut;
    }

    const retractingStub = cut && sunk && !stubGone && now >= stubRetractAt;
    for (const rope of ropes) {
      const p = rope.points;
      const isLive = !cut && rope === ropes[0];
      const grav = isLive ? 1850 * (1 - taut * 0.985) : retractingStub ? 1850 * stubRemain : 1850;
      const damp = retractingStub ? 0.9 : 0.982;
      for (let i = 0; i < p.length; i++) {
        const q = p[i];
        const vx = (q.x - q.ox) * damp,
          vy = (q.y - q.oy) * damp;
        q.ox = q.x;
        q.oy = q.y;
        q.x += vx;
        q.y += vy + grav * h * h;
      }
      const first = rope.a && (rope.a === 'hole' ? hole : geo.plug),
        final = rope.b && (rope.b === 'hole' ? hole : geo.plug);
      for (let pass = 0; pass < 16; pass++) {
        if (first) (p[0].x = first.x), (p[0].y = first.y);
        if (final) (p[p.length - 1].x = final.x), (p[p.length - 1].y = final.y);
        for (let i = 1; i < p.length; i++) {
          const a = p[i - 1],
            b = p[i],
            dx = b.x - a.x,
            dy = b.y - a.y,
            d = hypot(dx, dy) || 1,
            over = (d - rope.seg) / d;
          const fixedA = first && i === 1,
            fixedB = final && i === p.length - 1;
          const share = fixedA || fixedB ? 1 : 0.5;
          if (!fixedA) (a.x += dx * over * share), (a.y += dy * over * share);
          if (!fixedB) (b.x -= dx * over * share), (b.y -= dy * over * share);
        }
      }
      // Pull interior nodes onto the dead-straight taut line hole -> plug as cord approaches max length,
      // adding only subtle perpendicular guitar-string tremor while straining!
      if (isLive && (taut > 0.72 || strainState !== 'idle')) {
        const lineK = strainState !== 'idle' || span >= maxCord - 2 ? 1 : smoothstep(0.72, 0.98, taut);
        const dx = geo.plug.x - hole.x,
          dy = geo.plug.y - hole.y,
          len = hypot(dx, dy) || 1;
        const nx = -dy / len,
          ny = dx / len;
        const vibAmp = strainState !== 'idle' ? 0.8 + strainProg * 1.15 : 0;
        for (let i = 1; i < p.length - 1; i++) {
          const frac = i / (p.length - 1);
          const vib = vibAmp ? (random() - 0.5) * 2 * vibAmp * sin(frac * PI) : 0;
          const tx = hole.x + dx * frac + nx * vib;
          const ty = hole.y + dy * frac + ny * vib;
          p[i].x += (tx - p[i].x) * lineK;
          p[i].y += (ty - p[i].y) * lineK;
          if (lineK >= 0.99) (p[i].ox = p[i].x), (p[i].oy = p[i].y);
        }
      }
    }
  }

  // The break: immediately releases drag and sends the dead CRT spinning down into the sea!
  function tear() {
    if (cut) return;
    cut = true;
    strainState = 'idle';
    clearTimeout(snapTimer);
    snapTimer = 0;
    jx = jy = 0;
    if (grab) {
      try {
        button.releasePointerCapture(grab.id);
      } catch {}
      grab = null;
    }
    dragged = false;
    panel.classList.remove('dragging');
    applyTransform();
    canvas.tremble?.(0, 0);
    canvas.cordPull?.(0, 0, 0);

    const p = ropes[0].points,
      at = N - 3,
      seg = (geo.maxCord * 1.05) / (N - 1),
      where = p[at];
    ropes = [
      { points: p.slice(0, at), a: 'hole', b: null, seg, strain: 0 },
      { points: p.slice(at).map((q) => point(q.x, q.y)), a: null, b: 'plug', seg, strain: 0 },
    ];
    const dx = where.x - geo.hole.x,
      dy = where.y - geo.hole.y,
      d = hypot(dx, dy) || 1;
    for (const q of [p[at - 1], p[at - 2]]) (q.ox = q.x + (dx / d) * 7), (q.oy = q.y + (dy / d) * 7 + 3);
    for (const q of ropes[1].points.slice(0, 3)) (q.ox = q.x - (dx / d) * 8), (q.oy = q.y - (dy / d) * 8);
    // True 3D pull-direction recoil vector (hole -> plug in screen space, +Z out of back wall).
    const cdx = geo.plug.x - geo.hole.x,
      cdy = geo.plug.y - geo.hole.y,
      cd = hypot(cdx, cdy) || 1;
    const fx = cdx / cd,
      fy = -cdy / cd,
      fz = 0.35;
    spawnSparks(where.x, where.y);
    canvas.dispatchEvent(new Event('zap'));
    startFall(fx, fy, fz);
    wake();
  }

  function spawnSparks(px, py) {
    const bolts = [],
      embers = [];
    const vx0 = px / unit,
      vy0 = py / unit;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2 + (random() - 0.5) * 0.55;
      const r = 7 + random() * 14;
      const midA = a + (random() - 0.5) * 1.05;
      bolts.push({ a, midA, r, tint: i % 3 });
    }
    for (let i = 0; i < 18; i++) {
      const a = random() * PI * 2;
      const spd = 28 + random() * 78;
      embers.push({
        x: vx0 + cos(a) * 2,
        y: vy0 + sin(a) * 2,
        vx: cos(a) * spd,
        vy: sin(a) * spd - 16,
        life: 0.2 + random() * 0.22,
        big: i < 6,
        tint: i % 4,
      });
    }
    sparkFx = { x: vx0, y: vy0, t0: performance.now(), bolts, embers };
  }

  function spawnSplash(px, py) {
    ensureOotTextures();
    const vx0 = px / unit,
      vy0 = py / unit;
    const now = performance.now();
    // OpenCV-measured inverted open frustum water crown (top/bot ~2.0:1 flare, ~4.2x radial
    // spread, 0.60s parabolic ballistic rise [0..52%] -> gravity plunge back into sea [52..100%])
    // + 3 staggered 64×64 I8 sea ripples depth-split strictly behind/below the plunging CRT.
    const baseScale = max(56, min(86, (geo.w * 0.245) / unit));
    splashFx = {
      x: vx0,
      y: vy0,
      t0: now,
      scale: baseScale,
      // Primary wide inverted frustum + secondary inner taller frustum (double-layer OoT plume).
      cones: [
        {
          delay: 0,
          dur: 0.62,
          rBot0: baseScale * 0.36,
          rBot1: baseScale * 1.18,
          rTop0: baseScale * 0.75, // ~2.08x bottom ring (OpenCV measured 2.09x!)
          rTop1: baseScale * 2.15,
          hPeak: baseScale * 1.25,
          sinkDrop: baseScale * 0.56,
          uSpin: 0.1,
          seed: 1,
          alpha: 1.0,
        },
        {
          delay: 0.08,
          dur: 0.54,
          rBot0: baseScale * 0.22,
          rBot1: baseScale * 0.76,
          rTop0: baseScale * 0.46,
          rTop1: baseScale * 1.42,
          hPeak: baseScale * 1.62,
          sinkDrop: baseScale * 0.7,
          uSpin: -0.14,
          seed: 29,
          alpha: 0.94,
        },
      ],
      ripples: [
        { x: vx0, y: vy0 + 1, delay: 0.04, dur: 1.5, r: baseScale * 0.54, rMax: baseScale * 2.65, alpha: 0.9 },
        { x: vx0, y: vy0 + 1, delay: 0.22, dur: 1.45, r: baseScale * 0.42, rMax: baseScale * 2.18, alpha: 0.74 },
        { x: vx0, y: vy0 + 1, delay: 0.42, dur: 1.4, r: baseScale * 0.32, rMax: baseScale * 1.74, alpha: 0.58 },
      ],
    };
  }

  // ---- N64 I8 seamless splash-curtain (64×32) & ripple (64×64) textures -----

  let ootCrown = null,
    ootRipple = null;

  function ootHash(x, y, z) {
    let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 2147483647)) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  }
  function ootNoise(x, y, z) {
    const ix = floor(x),
      iy = floor(y);
    const fx = x - ix,
      fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx),
      uy = fy * fy * (3 - 2 * fy);
    const a = ootHash(ix, iy, z),
      b = ootHash(ix + 1, iy, z),
      c = ootHash(ix, iy + 1, z),
      d = ootHash(ix + 1, iy + 1, z);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  // Horizontally periodic noise (wraps seamlessly over period px around the 360° cone).
  function ootWrapNoise(x, y, px, z) {
    const x0 = floor(x),
      y0 = floor(y);
    const fx = x - x0,
      fy = y - y0;
    const ux = fx * fx * (3 - 2 * fx),
      uy = fy * fy * (3 - 2 * fy);
    const ix0 = ((x0 % px) + px) % px,
      ix1 = (ix0 + 1) % px;
    const a = ootHash(ix0, y0, z),
      b = ootHash(ix1, y0, z),
      c = ootHash(ix0, y0 + 1, z),
      d = ootHash(ix1, y0 + 1, z);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }
  function ootWrapFbm(u, y, z) {
    return (
      ootWrapNoise(u * 8, y * 4, 8, z) * 0.52 +
      ootWrapNoise(u * 16 + 3.1, y * 8 + 2.7, 16, z + 11) * 0.3 +
      ootWrapNoise(u * 32 + 7.4, y * 16 + 5.3, 32, z + 23) * 0.18
    );
  }
  function smoothstep(a, b, t) {
    const u = max(0, min(1, (t - a) / (b - a)));
    return u * u * (3 - 2 * u);
  }

  function ensureOotTextures() {
    if (ootCrown) return;
    // 1. Build 64×32 horizontally seamless I8 frothy water-crown curtain texture:
    //    deep ragged liquid splash peaks & droplets along v=0..0.48 (STRICTLY 0 alpha at v=0!),
    //    lacy foaming spray curtains in mid-body, soft waterline foam at v=0.8..1.0.
    const CW = 64,
      CH = 32;
    ootCrown = new Uint8Array(CW * CH);
    for (let py = 0; py < CH; py++) {
      const v = (py + 0.5) / CH; // 0 = top open rim, 1 = waterline base
      for (let px = 0; px < CW; px++) {
        const u = (px + 0.5) / CW; // 0..1 wraps 360° seamlessly
        const nBig = ootWrapFbm(u, v * 1.15, 3);
        const nLace = ootWrapFbm(u + 0.23, v * 2.3 + 1.4, 19);
        const nFine = ootWrapNoise(u * 32, v * 22, 32, 41);

        // Deep dramatic ragged splash crown peaks & troughs (zero straight rim line!).
        const peakWave =
          0.34 +
          0.2 * sin(u * PI * 2 * 3 + 0.5) +
          0.14 * sin(u * PI * 2 * 5 - 1.2) +
          0.09 * sin(u * PI * 2 * 8 + 2.1) +
          (nBig - 0.5) * 0.28;
        const crestV = max(0.09, min(0.68, peakWave));
        const topMask = smoothstep(crestV - 0.05, crestV + 0.2, v);
        // Hard-zero safety feather ONLY at top open rim (v=0..0.11); keep waterline root solid to v=1.0!
        const safeTop = smoothstep(0.03, 0.11, v);

        // Streaky aerated spray ribbons & lacy watery gaps inside the rising curtain.
        const streaks = ootWrapNoise(u * 16, v * 3.0, 16, 61);
        const lace = 0.22 + 0.78 * smoothstep(0.24, 0.78, nLace * 0.56 + streaks * 0.3 + nFine * 0.14);
        // Bright frothy white foam ridge right along the ragged curling crest.
        const lipDist = (v - (crestV + 0.09)) / 0.1;
        const foamLip = Math.exp(-(lipDist * lipDist)) * (0.45 + 0.55 * nFine) * 0.68;
        // Dense churning foamy waterline root collar grounded directly into the 3D sea surface.
        const baseDist = (v - 0.94) / 0.18;
        const baseFoam = Math.exp(-(baseDist * baseDist)) * (0.62 + 0.38 * nLace) * 0.95;
        // Detached airborne spray droplets hovering above the ragged peaks.
        let drops = 0;
        if (v < crestV + 0.04 && v > 0.05) {
          const dNoise = ootWrapNoise(u * 32, v * 26, 32, 89);
          if (dNoise > 0.74) drops = smoothstep(0.74, 0.92, dNoise) * smoothstep(0.04, 0.12, v) * 0.95;
        }

        const body = topMask * (0.34 + 0.66 * nBig) * lace;
        const raw = (body + foamLip + baseFoam) * safeTop + drops * safeTop;
        const mapped = (raw / (0.52 + raw)) * 1.46;
        ootCrown[py * CW + px] = round(max(0, min(1, mapped)) * 255);
      }
    }

    // 2. Build 64×64 I8 concentric soft-ring water ripple texture (gEffWaterRippleTex style).
    const RW = 64;
    ootRipple = new Uint8Array(RW * RW);
    for (let py = 0; py < RW; py++) {
      const dy = (py + 0.5 - 32) / 31;
      for (let px = 0; px < RW; px++) {
        const dx = (px + 0.5 - 32) / 31;
        const r = hypot(dx, dy);
        if (r >= 0.97) continue;
        const ang = atan2(dy, dx);
        const wob = 0.005 * sin(ang * 7 + 0.6) + 0.004 * cos(ang * 11 - 1.2);
        const rr = r + wob;
        const outer = Math.exp(-(((rr - 0.79) / 0.11) ** 2));
        const inner = Math.exp(-(((rr - 0.5) / 0.095) ** 2)) * 0.48;
        const sheen = Math.exp(-(((rr - 0.65) / 0.22) ** 2)) * 0.14;
        const mod = 0.88 + 0.12 * sin(ang * 6 + rr * 14) + 0.08 * (ootNoise(px * 0.24, py * 0.24, 71) - 0.5);
        const edge = smoothstep(0.97, 0.89, r);
        const val = max(0, min(1, (outer + inner + sheen) * mod)) * edge;
        ootRipple[py * RW + px] = round(val * 255);
      }
    }
    canvas.ootTex = { crown: ootCrown, ripple: ootRipple };
  }

  // N64 RDP alpha-over pixel blend.
  function blendOver(buf, idx, r, g, b, a) {
    if (a <= 0) return;
    const dst = buf[idx];
    const da = dst >>> 24;
    if (a >= 254 || da === 0) {
      buf[idx] = ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
      return;
    }
    const dr = dst & 255,
      dg = (dst >>> 8) & 255,
      db = (dst >>> 16) & 255;
    const sa = a / 255,
      daF = da / 255;
    const outA = sa + daF * (1 - sa);
    if (outA <= 0.001) return;
    const inv = 1 / outA;
    const or = (r * sa + dr * daF * (1 - sa)) * inv;
    const og = (g * sa + dg * daF * (1 - sa)) * inv;
    const ob = (b * sa + db * daF * (1 - sa)) * inv;
    buf[idx] =
      ((min(255, round(outA * 255)) & 255) << 24) |
      ((min(255, round(ob)) & 255) << 16) |
      ((min(255, round(og)) & 255) << 8) |
      (min(255, round(or)) & 255);
  }

  // Bilinear sample from an I8 Uint8Array texture (wrapX for 360° frustum curtain).
  function sampleI8(tex, tw, th, u, v, wrapX = false) {
    const fx = wrapX ? (((u % 1) + 1) % 1) * tw : u * (tw - 1);
    const fy = max(0, min(1, v)) * (th - 1);
    const x0 = wrapX ? floor(fx) % tw : max(0, min(tw - 1, floor(fx)));
    const x1 = wrapX ? (x0 + 1) % tw : min(tw - 1, x0 + 1);
    const y0 = max(0, min(th - 1, floor(fy)));
    const y1 = min(th - 1, y0 + 1);
    const tx = fx - floor(fx),
      ty = fy - y0;
    const r0 = y0 * tw,
      r1 = y1 * tw;
    const top = tex[r0 + x0] + (tex[r0 + x1] - tex[r0 + x0]) * tx;
    const bot = tex[r1 + x0] + (tex[r1 + x1] - tex[r1 + x0]) * tx;
    return top + (bot - top) * ty;
  }

  // Rasterize one textured 3D triangle of the inverted frustum splash onto pixB (back) or pixA (front).
  // Uses strict non-overlapping top-left tie-break + mesh-space top/bottom feather so NO internal
  // triangle seams or hard glass-cup rim lines ever appear!
  function rasterSplashTri(
    buf,
    x0,
    y0,
    u0,
    v0,
    x1,
    y1,
    u1,
    v1,
    x2,
    y2,
    u2,
    v2,
    prim,
    env,
    alphaScale,
    erode,
    vScroll,
    clipY,
    seed,
  ) {
    let area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    if (abs(area) < 0.08) return;
    // Normalize winding to positive area so edge tie-breaks are consistent across shared edges.
    if (area < 0) {
      let t = x1;
      x1 = x2;
      x2 = t;
      t = y1;
      y1 = y2;
      y2 = t;
      t = u1;
      u1 = u2;
      u2 = t;
      t = v1;
      v1 = v2;
      v2 = t;
      area = -area;
    }
    const invA = 1 / area;
    const minX = max(0, floor(min(x0, x1, x2))),
      maxX = min(cw - 1, ceil(max(x0, x1, x2)));
    const minY = max(0, floor(min(y0, y1, y2))),
      maxY = min(min(ch - 1, floor(clipY)), ceil(max(y0, y1, y2)));
    if (minX > maxX || minY > maxY) return;

    // Top-left fill convention: strictly excludes shared right/bottom edges so alpha never double-blends!
    const tl0 = y1 > y2 || (y1 === y2 && x1 < x2);
    const tl1 = y2 > y0 || (y2 === y0 && x2 < x0);
    const tl2 = y0 > y1 || (y0 === y1 && x0 < x1);

    for (let py = minY; py <= maxY; py++) {
      const cy = py + 0.5;
      const row = py * cw;
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const e0 = (x1 - cx) * (y2 - cy) - (y1 - cy) * (x2 - cx);
        if (tl0 ? e0 < 0 : e0 <= 0) continue;
        const e1 = (x2 - cx) * (y0 - cy) - (y2 - cy) * (x0 - cx);
        if (tl1 ? e1 < 0 : e1 <= 0) continue;
        const e2 = (x0 - cx) * (y1 - cy) - (y0 - cy) * (x1 - cx);
        if (tl2 ? e2 < 0 : e2 <= 0) continue;

        const w0 = e0 * invA,
          w1 = e1 * invA,
          w2 = 1 - w0 - w1;
        const u = w0 * u0 + w1 * u1 + w2 * u2;
        const vMesh = w0 * v0 + w1 * v1 + w2 * v2;
        // Feather ONLY the ragged open top rim; keep the waterline root solid right into the sea!
        const edgeFeather = smoothstep(0.0, 0.14, vMesh);
        if (edgeFeather <= 0.01) continue;
        const vTex = max(0, min(0.99, vMesh + vScroll));
        const rawI8 = sampleI8(ootCrown, 64, 32, u, vTex, true) * edgeFeather;
        if (rawI8 < 4) continue;
        const i8 = max(0, (rawI8 - erode) / max(0.25, 1 - erode / 255));
        if (i8 < 4) continue;
        const nNoise = ootHash(px, py, seed) - 0.5;
        const a = max(0, min(255, round(i8 * alphaScale + nNoise * 16)));
        if (a < 6) continue;
        const k = min(1, (i8 / 255) * 1.18);
        const cd = nNoise * 10;
        const r = max(0, min(255, round(env[0] + (prim[0] - env[0]) * k + cd)));
        const g = max(0, min(255, round(env[1] + (prim[1] - env[1]) * k + cd)));
        const b = max(0, min(255, round(env[2] + (prim[2] - env[2]) * k + cd)));
        blendOver(buf, row + px, r, g, b, a);
      }
    }
  }

  // Render an open-ended inverted truncated cone (frustum) shell rising STRICTLY
  // PERPENDICULAR (+Y normal) from the horizontal Y=0 3D sea plane, projected with
  // the exact perspective camera from atmo.js (camH=2.55, focal=0.92*ch, horizon=0.73*ch).
  function drawInvertedFrustum(buf, cone, t, cx, wy, prim, env, layer, seed) {
    const ct = t - cone.delay;
    if (ct < 0 || ct >= cone.dur) return false;
    const p = ct / cone.dur; // 0..1
    const rEase = 1 - Math.pow(1 - p, 1.55);
    const rBotPx = cone.rBot0 + (cone.rBot1 - cone.rBot0) * rEase;
    const rTopPx = cone.rTop0 + (cone.rTop1 - cone.rTop0) * rEase;

    const rise = sin(min(1, p * 1.04) * PI * 0.94);
    const fallSink = smoothstep(0.48, 1.0, p) * cone.sinkDrop;
    // Root the frustum skirt slightly into the 3D sea plane from frame 0 so it sits flush with zero gap!
    const embed = cone.hPeak * 0.14;
    const yBotPx = -embed - fallSink;
    const yTopPx = max(yBotPx + 6, cone.hPeak * (0.14 + 0.86 * rise) - embed * 0.4 - fallSink * 0.72);
    const rMidPx = rBotPx + (rTopPx - rBotPx) * 0.56;
    const yMidPx = yBotPx + (yTopPx - yBotPx) * 0.52;

    const fadeIn = smoothstep(0, 0.09, p);
    const fadeOut = 1 - smoothstep(0.54, 1.0, p);
    const aScale = cone.alpha * fadeIn * fadeOut * (layer === 'back' ? 0.82 : 1.0);
    if (aScale <= 0.02) return true;
    const erode = smoothstep(0.42, 0.96, p) * 165;
    const vScroll = 0.12 * sin(p * PI) - 0.14 * smoothstep(0.5, 1.0, p);
    const uOff = p * cone.uSpin;

    const usePrim = layer === 'back' ? prim.map((c) => round(c * 0.86)) : prim;
    const useEnv = layer === 'back' ? env.map((c) => round(c * 0.8)) : env;

    // Exact 3D camera parameters shared with atmo.js's 3D horizontal sea plane.
    const horizonV = ch * 0.73;
    const focalV = ch * 0.92;
    const halfWV = cw * 0.5;
    const camH = 2.55;
    const dySea = max(4, wy - horizonV);
    const czW = camH / (dySea / focalV);
    const cxW = (cx - halfWV) * (czW / focalV);
    const worldPerPx = czW / focalV;
    const maxRadW = czW * 0.62;

    const rBotW = min(maxRadW, rBotPx * worldPerPx);
    const rMidW = min(maxRadW, rMidPx * worldPerPx);
    const rTopW = min(maxRadW, rTopPx * worldPerPx);
    const yBotW = yBotPx * worldPerPx;
    const yMidW = yMidPx * worldPerPx;
    const yTopW = yTopPx * worldPerPx;

    // Project (wx, wy, wz) where Y=0 is the 3D sea plane and +Y is strictly vertical (normal to sea).
    const proj = (ang, radW, yW, topWob) => {
      const wMul = topWob ? 0.9 + 0.14 * sin(ang * 5 + cone.seed) + 0.08 * cos(ang * 8 - cone.seed) : 1;
      const hMul = topWob ? 0.88 + 0.18 * cos(ang * 4 + cone.seed * 0.7) + 0.08 * sin(ang * 7) : 1;
      const wx = cxW + cos(ang) * radW * wMul;
      const wz = max(1.8, czW + sin(ang) * radW * wMul);
      const wy3 = yW * hMul;
      return [halfWV + (wx / wz) * focalV, horizonV + ((camH - wy3) / wz) * focalV];
    };

    const SEG = 20;
    const rings = [
      [rTopW, yTopW, 0.0, true],
      [rMidW, yMidW, 0.5, false],
      [rBotW, yBotW, 1.0, false],
    ];
    for (let i = 0; i < SEG; i++) {
      const a0 = (i / SEG) * PI * 2;
      const a1 = ((i + 1) / SEG) * PI * 2;
      // +Z points away from camera toward horizon -> sin(ang) > 0 is FAR (back), sin(ang) < 0 is NEAR (front).
      const zMid = sin((a0 + a1) * 0.5);
      if ((layer === 'back') !== (zMid > 0)) continue;
      const u0 = (i / SEG) * 2 + uOff;
      const u1 = ((i + 1) / SEG) * 2 + uOff;
      const wzBase = max(1.8, czW + zMid * rBotW);
      const seaLineY = horizonV + (camH / wzBase) * focalV + 5.5;
      for (let b = 0; b < 2; b++) {
        const [rA, yA, vA, wA] = rings[b];
        const [rB, yB, vB, wB] = rings[b + 1];
        const [x00, y00] = proj(a0, rA, yA, wA);
        const [x10, y10] = proj(a1, rA, yA, wA);
        const [x01, y01] = proj(a0, rB, yB, wB);
        const [x11, y11] = proj(a1, rB, yB, wB);
        rasterSplashTri(buf, x00, y00, u0, vA, x10, y10, u1, vA, x11, y11, u1, vB, usePrim, useEnv, aScale, erode, vScroll, seaLineY, seed);
        rasterSplashTri(buf, x00, y00, u0, vA, x11, y11, u1, vB, x01, y01, u0, vB, usePrim, useEnv, aScale, erode, vScroll, seaLineY, seed);
      }
    }
    return true;
  }

  // True 3D perspective sea-plane ripple (lying flat on Y=0, perpendicular to the +Y splash):
  // inverse-projects each pixel directly onto atmo.js's exact 3D ocean plane so near arcs widen
  // and far arcs foreshorten into the horizon! Depth-split: wz > czW behind CRT, wz <= czW ahead.
  function blitOotRipple(buf, tex, cx, cy, rxPx, prim, env, alphaScale, frameSeed, yMinBound, yMaxBound) {
    const horizonV = ch * 0.73;
    const focalV = ch * 0.92;
    const halfWV = cw * 0.5;
    const camH = 2.55;
    const dySea = max(4, cy - horizonV);
    const czW = camH / (dySea / focalV);
    const cxW = (cx - halfWV) * (czW / focalV);
    const rW = min(czW * 0.68, rxPx * (czW / focalV));
    if (rW <= 0.1) return;

    const zFar = czW + rW;
    const zNear = max(2.2, czW - rW);
    const yFar = horizonV + (camH / zFar) * focalV;
    const yNear = horizonV + (camH / zNear) * focalV;
    const y0 = max(yMinBound, max(ceil(horizonV + 1), floor(yFar)));
    const y1 = min(yMaxBound, min(ch - 1, ceil(yNear)));
    if (y0 > y1) return;

    const inv2R = 0.5 / rW;
    for (let py = y0; py <= y1; py++) {
      const ry = (py + 0.5 - horizonV) / focalV;
      if (ry <= 0.002) continue;
      const wz = camH / ry;
      const v = (wz - czW) * inv2R + 0.5;
      if (v < 0 || v > 1) continue;
      const zScale = wz / focalV;
      // Exact horizontal screen span where |wx - cxW| <= rW on this scanline!
      const sxMin = halfWV + ((cxW - rW) / wz) * focalV;
      const sxMax = halfWV + ((cxW + rW) / wz) * focalV;
      const x0 = max(0, floor(sxMin));
      const x1 = min(cw - 1, ceil(sxMax));
      if (x0 > x1) continue;
      const row = py * cw;
      for (let px = x0; px <= x1; px++) {
        const wx = (px + 0.5 - halfWV) * zScale;
        const u = (wx - cxW) * inv2R + 0.5;
        if (u < 0 || u > 1) continue;
        const i8 = sampleI8(tex, 64, 64, u, v, false);
        if (i8 < 3) continue;
        const nNoise = ootHash(px, py, frameSeed) - 0.5;
        const a = max(0, min(255, round(i8 * alphaScale + nNoise * 22)));
        if (a < 8) continue;
        const k = min(1, (i8 / 255) * 1.12);
        const cd = nNoise * 12;
        const r = max(0, min(255, round(env[0] + (prim[0] - env[0]) * k + cd)));
        const g = max(0, min(255, round(env[1] + (prim[1] - env[1]) * k + cd)));
        const b = max(0, min(255, round(env[2] + (prim[2] - env[2]) * k + cd)));
        blendOver(buf, row + px, r, g, b, a);
      }
    }
  }

  // ---- pixelated software rasterizer ----------------------------------------

  function plot(buf, px, py, color, clipY = 1e9) {
    if (px < 0 || py < 0 || px >= cw || py >= ch || py > clipY) return;
    buf[py * cw + px] = color;
  }

  function drawPixelLine(buf, x0, y0, x1, y1, color, clipY = 1e9) {
    let ix0 = floor(x0),
      iy0 = floor(y0),
      ix1 = floor(x1),
      iy1 = floor(y1);
    const dx = abs(ix1 - ix0),
      dy = -abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1,
      sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;
    for (let s = 0; s < 96; s++) {
      plot(buf, ix0, iy0, color, clipY);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = err << 1;
      if (e2 >= dy) (err += dy), (ix0 += sx);
      if (e2 <= dx) (err += dx), (iy0 += sy);
    }
  }

  function sampleSpline(pts) {
    const out = [];
    const n = pts.length;
    if (n < 2) return out;
    const toV = (p) => [p.x / unit, p.y / unit];
    const pushSeg = (ax, ay, bx, by, cx, cy) => {
      const len = hypot(bx - ax, by - ay) + hypot(cx - bx, cy - by);
      const steps = max(2, ceil(len / 0.65));
      for (let s = 0; s < steps; s++) {
        const t = s / steps,
          mt = 1 - t;
        out.push([mt * mt * ax + 2 * mt * t * bx + t * t * cx, mt * mt * ay + 2 * mt * t * by + t * t * cy]);
      }
    };
    const [p0x, p0y] = toV(pts[0]);
    if (n === 2) {
      const [p1x, p1y] = toV(pts[1]);
      pushSeg(p0x, p0y, (p0x + p1x) * 0.5, (p0y + p1y) * 0.5, p1x, p1y);
      out.push([p1x, p1y]);
      return out;
    }
    let sx = p0x,
      sy = p0y;
    for (let i = 1; i < n - 1; i++) {
      const [cx, cy] = toV(pts[i]);
      const [nx, ny] = toV(pts[i + 1]);
      const mx = (cx + nx) * 0.5,
        my = (cy + ny) * 0.5;
      pushSeg(sx, sy, cx, cy, mx, my);
      sx = mx;
      sy = my;
    }
    const [ex, ey] = toV(pts[n - 1]);
    pushSeg(sx, sy, (sx + ex) * 0.5, (sy + ey) * 0.5, ex, ey);
    out.push([ex, ey]);
    return out;
  }

  function stampCord(buf, cx, cy, tx, ty, r, arc, pal, clipY = 1e9) {
    const nx = -ty,
      ny = tx;
    const x0 = max(0, floor(cx - r - 0.5)),
      x1 = min(cw - 1, ceil(cx + r + 0.5));
    const y0 = max(0, floor(cy - r - 0.5)),
      y1 = min(min(ch - 1, floor(clipY)), ceil(cy + r + 0.5));
    if (y0 > y1) return;
    const rib = sin(arc * 1.65) * 0.095;
    const r2 = r * r;
    for (let py = y0; py <= y1; py++) {
      const dy = py + 0.5 - cy;
      const row = py * cw;
      const by = (py & 1) << 1;
      for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - cx;
        if (dx * dx + dy * dy > r2) continue;
        const u = max(-1, min(1, (dx * nx + dy * ny) / r));
        const nz = sqrt(max(0, 1 - u * u));
        const n3x = u * nx,
          n3y = u * ny;
        const diff = max(0, n3x * -0.44 + n3y * -0.6 + nz * 0.67);
        const rim = max(0, n3x * 0.45 + n3y * 0.35 + nz * 0.25) * 0.16;
        const sdot = max(0, n3x * -0.3 + n3y * -0.52 + nz * 0.8);
        const spec = sdot * sdot * sdot * sdot * sdot * sdot * 0.65;
        const speck = (((px * 37) ^ (py * 17)) & 7) * 0.008 - 0.028;
        const dither = (bayer2[by | (px & 1)] / 4 - 0.375) * 0.18;
        let shade = diff * 0.72 + rim + spec + rib + speck + dither;
        if (abs(u) > 0.78 && diff < 0.38) shade *= 0.45;
        const idx = shade < 0.22 ? 0 : shade < 0.44 ? 1 : shade < 0.66 ? 2 : shade < 0.86 ? 3 : 4;
        buf[row + px] = pal[idx];
      }
    }
  }

  function drawRope(buf, pts, strain, hasPlug, dark, clipY = 1e9) {
    const samples = sampleSpline(pts);
    const len = samples.length;
    if (len < 2) return;
    const pal = dark ? palDark : palLight;
    const bootPal = dark ? bootDark : bootLight;
    const baseR = 2.25 * (1 - 0.25 * (strain || 0));
    const dist = new Float32Array(len);
    for (let i = 1; i < len; i++) {
      dist[i] = dist[i - 1] + hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]);
    }
    const total = dist[len - 1];
    for (let i = 0; i < len; i++) {
      const prev = samples[max(0, i - 1)],
        next = samples[min(len - 1, i + 1)];
      let tx = next[0] - prev[0],
        ty = next[1] - prev[1];
      const tl = hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      let r = baseR,
        usePal = pal;
      const toEnd = total - dist[i];
      if (hasPlug && toEnd < 8.5) {
        usePal = bootPal;
        if (toEnd < 2.6) r = baseR * 1.85;
        else {
          const t = (toEnd - 2.6) / 5.9;
          r = baseR * (1.15 + 0.42 * (1 - t) + (sin(toEnd * 3.2) > 0 ? 0.22 : -0.1));
        }
      }
      stampCord(buf, samples[i][0], samples[i][1], tx, ty, r, dist[i], usePal, clipY);
    }
  }

  function drawFray(buf, endPt, prevPt, dark, clipY = 1e9) {
    const ex = endPt.x / unit,
      ey = endPt.y / unit;
    if (ey > clipY + 4) return;
    const px = prevPt.x / unit,
      py = prevPt.y / unit;
    const ang = atan2(ey - py, ex - px);
    const pal = dark ? palDark : palLight;
    stampCord(buf, ex, ey, cos(ang), sin(ang), 2.5, 0, pal, clipY);
    drawPixelLine(buf, ex, ey, ex + cos(ang - 0.35) * 3.2, ey + sin(ang - 0.35) * 3.2, wireBrown, clipY);
    drawPixelLine(buf, ex, ey, ex + cos(ang + 0.32) * 3.0, ey + sin(ang + 0.32) * 3.0, wireBlue, clipY);
    const strands = [
      [-0.62, 5.8, -0.35, 1],
      [-0.18, 7.2, 0.25, 2],
      [0.24, 6.4, -0.2, 3],
      [0.64, 5.2, 0.4, 0],
    ];
    for (const [off, len, kink, cIdx] of strands) {
      const a1 = ang + off;
      const mx = ex + cos(a1) * len * 0.52,
        my = ey + sin(a1) * len * 0.52;
      const tx = mx + cos(a1 + kink) * len * 0.5,
        ty = my + sin(a1 + kink) * len * 0.5;
      drawPixelLine(buf, ex + cos(a1) * 1.4, ey + sin(a1) * 1.4, mx, my, copper[cIdx], clipY);
      drawPixelLine(buf, mx, my, tx, ty, copper[min(3, cIdx + 1)], clipY);
    }
  }

  function drawSparks(buf, now) {
    if (!sparkFx) return false;
    const t = (now - sparkFx.t0) * 0.001;
    if (t > 0.42) {
      sparkFx = null;
      return false;
    }
    const cWhite = pack(255, 255, 255),
      cCyan = pack(136, 224, 255),
      cLilac = pack(228, 168, 255),
      cGold = pack(255, 232, 146);
    const boltCols = [cWhite, cCyan, cLilac];
    const emberCols = [cWhite, cGold, cCyan, cLilac];
    if (t < 0.24) {
      const scale = 1 - (t / 0.24) * 0.45;
      const stepFlicker = floor(t * 24);
      for (let i = 0; i < sparkFx.bolts.length; i++) {
        if ((i + stepFlicker) % 3 === 0 && t > 0.08) continue;
        const b = sparkFx.bolts[i];
        const r1 = b.r * 0.52 * scale,
          r2 = b.r * scale;
        const x1 = sparkFx.x + cos(b.a) * 2,
          y1 = sparkFx.y + sin(b.a) * 2;
        const xm = sparkFx.x + cos(b.midA) * r1,
          ym = sparkFx.y + sin(b.midA) * r1;
        const x2 = sparkFx.x + cos(b.a) * r2,
          y2 = sparkFx.y + sin(b.a) * r2;
        const col = t < 0.07 ? cWhite : boltCols[b.tint];
        drawPixelLine(buf, x1, y1, xm, ym, col);
        drawPixelLine(buf, xm, ym, x2, y2, col);
      }
      if (t < 0.08) {
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++)
            if (dx * dx + dy * dy <= 5) plot(buf, floor(sparkFx.x) + dx, floor(sparkFx.y) + dy, cWhite);
      }
    }
    for (const e of sparkFx.embers) {
      if (t > e.life) continue;
      const ex = floor(e.x + e.vx * t),
        ey = floor(e.y + e.vy * t + 115 * t * t);
      const col = emberCols[e.tint];
      plot(buf, ex, ey, col);
      if (e.big && t < e.life * 0.55) {
        plot(buf, ex + 1, ey, col);
        plot(buf, ex, ey + 1, col);
      }
    }
    return true;
  }

  // Render depth-split 3D inverted-frustum water crown + expanding sea ripples:
  // - layer 'back'  (pixB, z-index 1, BEHIND CRT): far semicircle of ripples + back inner wall of frustums
  // - layer 'front' (pixA, z-index 3, AHEAD CRT):  near semicircle of ripples (below waterY) + front outer wall of frustums
  function drawSplashLayer(buf, now, dark, layer) {
    if (!splashFx || !ootCrown) return false;
    const t = (now - splashFx.t0) * 0.001;
    const splashPrim = dark ? [226, 240, 255] : [252, 255, 255];
    const splashEnv = dark ? [54, 92, 146] : [116, 194, 222];
    const cone2Env = dark ? [72, 106, 162] : [146, 200, 236];
    const ripPrim = dark ? [210, 232, 255] : [250, 254, 255];
    const ripEnv = dark ? [64, 108, 166] : [156, 214, 234];
    const seed20 = floor(t * 20) + 1;
    const splitY = floor(splashFx.y);

    let alive = false;

    // 1. Expanding 64×64 I8 sea ripples: strictly behind CRT for py < splitY, in front only for py >= splitY!
    const yMin = layer === 'back' ? 0 : splitY;
    const yMax = layer === 'back' ? splitY - 1 : ch - 1;
    for (let i = 0; i < splashFx.ripples.length; i++) {
      const rp = splashFx.ripples[i];
      const rt = t - rp.delay;
      if (rt < 0) {
        alive = true;
        continue;
      }
      if (rt >= rp.dur) continue;
      alive = true;
      const ease = 1 - Math.pow(0.8, rt * 20);
      const rx = rp.r + (rp.rMax - rp.r) * ease;
      const prog = rt / rp.dur;
      const aScale = rp.alpha * (1 - prog * prog);
      blitOotRipple(buf, ootRipple, rp.x, rp.y, rx, ripPrim, ripEnv, aScale, seed20 + i * 31, yMin, yMax);
    }

    // 2. 3D open-ended inverted frustums (outer wide crown + inner rising crown).
    //    Back half draws outer->inner (far to near); front half draws inner->outer (far to near).
    const order = layer === 'back' ? [0, 1] : [1, 0];
    for (const idx of order) {
      const cone = splashFx.cones[idx];
      const env = idx === 0 ? splashEnv : cone2Env;
      if (drawInvertedFrustum(buf, cone, t, splashFx.x, splashFx.y + 3, splashPrim, env, layer, seed20 + cone.seed)) {
        alive = true;
      } else if (t < cone.delay) {
        alive = true;
      }
    }

    if (layer === 'front' && !alive) {
      splashFx = null;
      return false;
    }
    return alive;
  }

  // Pixel-exact 3D ocean-plane intersection meniscus foam + refracted underwater CRT submersion.
  // Renders right on .cord.ahead (pixA) BEFORE the front OoT water crown so the CRT visibly
  // slices into the 3D sea plane with foaming surface contact and depth-absorbed underwater fade!
  function drawWaterIntersection(buf, now, dark) {
    if (!falling || sunk || !ctxMon) return false;
    if (geo.sTop - geo.mTop + y + geo.sh * 0.9 < geo.waterY - 14) return false;
    let monData;
    try {
      monData = ctxMon.getImageData(0, 0, 320, 240).data;
    } catch {
      return false;
    }
    const panelLeft = geo.sLeft - geo.mLeft + x;
    const panelTop = geo.sTop - geo.mTop + y;
    const cxCss = panelLeft + geo.w * 0.5;
    const cyCss = panelTop + geo.sh * 0.5;
    const rCss = hypot(geo.w * 0.44, geo.sh * 0.46);
    const px0 = max(0, floor((cxCss - rCss) / unit));
    const px1 = min(cw - 1, ceil((cxCss + rCss) / unit));
    const py0 = max(0, floor((geo.waterY - 16) / unit));
    const py1 = min(ch - 1, ceil((geo.waterY + 32 * unit) / unit));
    if (px0 > px1 || py0 > py1) return false;

    const cR = cos(fallRot),
      sR = sin(fallRot);
    const invW = 320 / geo.w,
      invH = 240 / geo.sh;
    const t = (now - (window.__seaT0 || 0)) * 0.001;
    const seed20 = floor(t * 20) + 17;
    const bright = dark ? 0.93 : 1.05;
    const wR = dark ? 18 : 74,
      wG = dark ? 42 : 144,
      wB = dark ? 74 : 186;
    const fR = dark ? 190 : 246,
      fG = dark ? 224 : 254,
      fB = dark ? 250 : 255;

    let drew = false;
    for (let px = px0; px <= px1; px++) {
      const sx = (px + 0.5) * unit;
      const wyCss = seaWaveY(sx, now);
      const yMinPx = max(py0, floor((wyCss - 4.5 * unit) / unit));
      const yMaxPx = min(py1, ceil((wyCss + 28 * unit) / unit));
      for (let py = yMinPx; py <= yMaxPx; py++) {
        const sy = (py + 0.5) * unit;
        const depV = (sy - wyCss) / unit; // 0 = exact 3D ocean surface, >0 = submerged
        // Horizontal wave refraction below the ocean plane.
        const refr = depV > 0 ? sin(py * 0.55 + t * 4.2 + px * 0.14) * min(2.0, depV * 0.14) * unit : 0;
        const dx = sx + refr - cxCss;
        const dy = sy - cyCss;
        const lx = dx * cR + dy * sR;
        const ly = -dx * sR + dy * cR;
        const mx = floor(lx * invW + 160);
        const my = floor(ly * invH + 120);
        if (mx < 0 || mx >= 320 || my < 0 || my >= 240) continue;
        const mi = (my * 320 + mx) << 2;
        if (monData[mi + 3] < 120) continue;

        const outIdx = py * cw + px;
        // 1. Submerged CRT body just beneath the 3D ocean plane (turquoise depth absorption).
        if (depV > 0 && depV < 27) {
          const vis = Math.exp(-depV / 10.5) * (1 - depV / 27) * 0.66;
          if (vis > 0.02) {
            const mix = min(0.84, 0.34 + depV * 0.024);
            const mr = min(255, monData[mi] * bright);
            const mg = min(255, monData[mi + 1] * bright);
            const mb = min(255, monData[mi + 2] * bright);
            const rr = round(mr * (1 - mix) + wR * mix);
            const gg = round(mg * (1 - mix) + wG * mix);
            const bb = round(mb * (1 - mix) + wB * mix);
            blendOver(buf, outIdx, rr, gg, bb, round(vis * 255));
            drew = true;
          }
        }
        // 2. Frothy waterline meniscus collar right where the solid CRT pierces the waves.
        const ad = abs(depV);
        if (ad <= 2.65) {
          const n = 0.66 + 0.34 * ootHash(px, py, seed20);
          const foam = max(0, 1 - ad / 2.7) * n;
          if (foam > 0.08) {
            blendOver(buf, outIdx, fR, fG, fB, round(min(1, foam) * 246));
            drew = true;
          }
        } else if (depV < -2.65 && depV >= -4.2) {
          // Subtle dark wet water-line lip right above the foam collar.
          blendOver(buf, outIdx, wR, wG, wB, 62);
          drew = true;
        }
      }
    }
    return drew;
  }

  function draw(now = performance.now()) {
    const dark = root.dataset.mode === 'dark';
    const pull = hypot(x, y);
    // Retracted completely out of sight behind the CRT when at rest (or after stub vanished).
    const hideAtRest = (!cut && !grab && pull < 3.5 && !canvas.port?.rear && !splashFx) || (cut && stubGone && !splashFx && !sparkFx);
    const waterClipV = falling || sunk ? geo.waterY / unit : 1e9;

    if (hideAtRest) {
      if (behindHasInk) {
        pixB.fill(0);
        ctxB.putImageData(imgB, 0, 0);
        behindHasInk = false;
      }
    } else {
      pixB.fill(0);
      for (const rope of ropes) {
        const clip = rope.b === 'plug' ? waterClipV : 1e9;
        drawRope(pixB, rope.points, rope.strain, rope.b === 'plug', dark, clip);
      }
      if (cut && !stubGone && ropes[0]) {
        const stub = ropes[0].points;
        if (stubRemain > 0.14) drawFray(pixB, stub[stub.length - 1], stub[stub.length - 2], dark);
        if (ropes[1]) drawFray(pixB, ropes[1].points[0], ropes[1].points[1], dark, waterClipV);
      }
      // Back half of ripples & back inner wall of 3D inverted frustum render BEHIND the CRT.
      drawSplashLayer(pixB, now, dark, 'back');
      ctxB.putImageData(imgB, 0, 0);
      behindHasInk = true;
    }

    const tail = ropes[ropes.length - 1];
    const showNear = !hideAtRest && !sunk && !!(canvas.port?.rear && tail?.b === 'plug');
    const showWaterCut = falling && !sunk && geo.sTop - geo.mTop + y + geo.sh * 0.9 >= geo.waterY - 14;
    const needAhead = showNear || showWaterCut || !!sparkFx || !!splashFx;
    if (needAhead) {
      pixA.fill(0);
      if (showNear) drawRope(pixA, tail.points.slice(-6), tail.strain, true, dark, waterClipV);
      if (showWaterCut) drawWaterIntersection(pixA, now, dark);
      drawSparks(pixA, now);
      // Front half of ripples (below waterY) & front outer wall of 3D inverted frustum.
      drawSplashLayer(pixA, now, dark, 'front');
      ctxA.putImageData(imgA, 0, 0);
      aheadHasInk = true;
    } else if (aheadHasInk) {
      pixA.fill(0);
      ctxA.putImageData(imgA, 0, 0);
      aheadHasInk = false;
    }
  }

  // Runs only while moving, reeling, straining, falling, retracting stub, or playing sparks/splash.
  function frame(now) {
    queued = false;
    const was = geo;
    measure();
    spare += before ? min(0.05, (now - before) / 1000) : 1 / 60;
    before = now;
    while (spare >= 1 / 90) {
      step(1 / 90, now);
      spare -= 1 / 90;
    }
    draw(now);
    let motion = hypot(geo.plug.x - was.plug.x, geo.plug.y - was.plug.y);
    for (const rope of ropes) for (const q of rope.points) motion = max(motion, hypot(q.x - q.ox, q.y - q.oy));
    const active =
      motion > 0.04 ||
      !!grab ||
      (!cut && hypot(x, y) > 0.5) ||
      strainState !== 'idle' ||
      falling ||
      (cut && sunk && !stubGone) ||
      !!sparkFx ||
      !!splashFx;
    still = active ? 0 : still + 1;
    if (still < 24) wake(true);
    else before = 0;
  }
  function wake(running) {
    if (!running) still = 0;
    if (queued) return;
    queued = true;
    requestAnimationFrame(frame);
  }

  function settle() {
    ensureOotTextures();
    measure();
    lay();
    draw();
  }
  settle();
  canvas.onpose = () => wake();
  new MutationObserver(() => draw()).observe(root, { attributes: true, attributeFilter: ['data-mode'] });
  addEventListener('resize', () => {
    if (!falling && !sunk) place(x, y, false);
    measure();
    if (!cut && hypot(x, y) < 1) lay();
    draw();
    wake();
  });
})();
