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
  const room = document.querySelector('main');
  const behind = room.querySelector('.cord.behind');
  const ahead = room.querySelector('.cord.ahead');
  const ctxB = behind?.getContext('2d');
  const ctxA = ahead?.getContext('2d');
  if (!ctxB || !ctxA) return;

  const root = document.documentElement;
  const { max, min, abs, hypot, random, cos, sin, sqrt, atan2, floor, ceil, PI } = Math;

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

  // Post-snap sea drop / splash / sink state.
  let falling = false,
    splashed = false,
    sunk = false,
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
    canvas.tremble?.(0);
    canvas.stopPlea?.();
    applyTransform();
  }

  // ---- dragging & max-distance rubbery resistance ---------------------------

  function place(nx, ny, fromDrag) {
    if (falling || sunk) return;
    const m = room.getBoundingClientRect(),
      s = stage.getBoundingClientRect(),
      cx = s.left + s.width * HOME_X,
      cy = s.top + s.height * HOME_Y;
    // Keep part of the casing within viewport bounds.
    let bx = max(m.left + 24 - cx, min(m.right - 24 - cx, nx));
    let by = max(m.top + 24 - cy, min(m.bottom - 24 - cy, ny));
    rawPull = hypot(bx, by);

    if (!cut && geo) {
      const md = geo.snap;
      if (rawPull > md) {
        // Strong rubbery resistance past maxDist: asymptotically caps at md + ~18px.
        const ex = rawPull - md;
        const resist = md + (22 * ex) / (ex + 95);
        const sc = resist / rawPull;
        bx *= sc;
        by *= sc;
      }
      if (fromDrag && grab) {
        if (rawPull >= md) {
          if (strainState === 'idle') beginStrain();
        } else if (rawPull < md - 12 && strainState !== 'idle') {
          cancelStrain();
        }
      }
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
    const arm = (durMs) => {
      if (strainState !== 'loading' || cut || !grab) return;
      strainState = 'counting';
      strainStart = performance.now();
      const wait = durMs + 1000;
      snapDue = strainStart + wait;
      clearTimeout(snapTimer);
      snapTimer = setTimeout(() => {
        if (strainState === 'counting' && grab && !cut) tear();
      }, wait);
      wake();
    };
    if (canvas.plea) canvas.plea(arm);
    else arm(2367);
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

  // ---- post-snap drop into the Ethereal sea ---------------------------------

  function startFall() {
    if (falling || sunk) return;
    falling = true;
    splashed = false;
    panel.style.pointerEvents = 'none';
    button.style.pointerEvents = 'none';
    button.disabled = true;
    const stale = performance.now() - lastMoveAt > 120;
    fallVx = stale ? 0 : lastDragVx * 0.28;
    fallVy = stale ? 35 : max(20, lastDragVy * 0.25);
    fallRot = 0;
    fallSpin = (x < 0 ? -1 : 1) * (0.42 + random() * 0.28);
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
      port = canvas.port || { x: 160, y: 180 };
    syncBuffers(m.width, m.height, s.width);
    const idealSnap = s.width * 0.645;
    const maxReach = hypot(max(120, m.width * 0.5 - 24), max(120, m.height * 0.5 - 24)) * 0.86;
    const hr = holeEl?.getBoundingClientRect();
    const hole =
      hr && hr.width > 0
        ? { x: hr.left + hr.width * 0.5 - m.left, y: hr.top + hr.height * 0.5 - m.top }
        : { x: s.left - m.left + s.width * HOME_X, y: s.top - m.top + s.height * HOME_Y };
    geo = {
      w: s.width,
      sh: s.height,
      sLeft: s.left,
      sTop: s.top,
      mLeft: m.left,
      mTop: m.top,
      mw: m.width,
      mh: m.height,
      waterY: m.height * 0.77,
      hole,
      plug: {
        x: s.left - m.left + x + jx + (port.x / 320) * s.width,
        y: s.top - m.top + y + jy + (port.y / 240) * s.height,
      },
      snap: min(idealSnap, max(s.width * 0.5, maxReach)),
    };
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
    const { hole, plug, snap, w, waterY } = geo;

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

    // 2. Trembling & escalating panic shiver while held at max-distance strain.
    if (strainState !== 'idle' && !cut && grab) {
      const prog =
        strainState === 'counting' && snapDue > strainStart
          ? max(0, min(1, (now - strainStart) / (snapDue - strainStart)))
          : 0.18;
      const amp = 3.6 + prog * 4.4;
      jx = (random() - 0.5) * amp;
      jy = (random() - 0.5) * amp;
      applyTransform();
      canvas.tremble?.(0.45 + prog * 0.55);
      measure();
    } else if (jx || jy) {
      jx = jy = 0;
      applyTransform();
      canvas.tremble?.(0);
    }

    // 3. Post-snap gravity drop -> "풍덩!" sea splash -> sink & disappear.
    if (falling && !sunk) {
      const monBottom = geo.sTop - geo.mTop + y + geo.sh * 0.78;
      const inWater = monBottom >= waterY;
      if (inWater && !splashed) {
        splashed = true;
        const splashX = geo.sLeft - geo.mLeft + x + geo.w * HOME_X;
        spawnSplash(splashX, waterY);
        canvas.dispatchEvent(new Event('splash'));
      }
      if (!inWater) {
        fallVy += 1380 * h;
        fallVx *= 0.992;
      } else {
        // Water drag slows the plunge into a steady serene sink.
        fallVy += (145 - fallVy) * min(1, h * 5.2);
        fallVx *= 0.94;
        fallSpin *= 0.96;
      }
      x += fallVx * h;
      y += fallVy * h;
      fallRot += fallSpin * h;
      applyTransform();
      canvas.style.rotate = fallRot.toFixed(4) + 'rad';
      const clipB = max(0, geo.sTop - geo.mTop + y + geo.sh - waterY);
      if (clipB > 0) panel.style.clipPath = `inset(-120px -120px ${clipB.toFixed(1)}px -120px)`;
      measure();
      // Fully submerged below the water surface -> hide CRT (keeping .stage height intact!)
      // and drop the sunken cord tail, leaving only the exposed wall hole & short stub.
      if (geo.sTop - geo.mTop + y + geo.sh * 0.14 > waterY) {
        sunk = true;
        falling = false;
        panel.style.visibility = 'hidden';
        panel.setAttribute('aria-hidden', 'true');
        if (ropes.length > 1) ropes = [ropes[0]];
      }
    }

    // 4. Verlet cable dynamics (retractable while connected; dangling stubs when cut).
    const pull = hypot(x, y);
    if (!cut) {
      const span = hypot(geo.plug.x - hole.x, geo.plug.y - hole.y);
      const taut = max(0, min(1, (pull - snap * 0.62) / (snap * 0.38)));
      const k = taut * taut * (3 - 2 * taut);
      // Zero hanging loop at rest; pays out gracefully with slight catenary as dragged.
      const slack = min(w * 0.085, pull * 0.14) * (1 - k);
      ropes[0].seg = max(0.4, span + slack) / (N - 1);
      ropes[0].strain = strainState !== 'idle' ? 1 : k;
    }

    for (const rope of ropes) {
      const p = rope.points;
      const vib = !cut && strainState !== 'idle' ? 1.35 : 0;
      for (let i = 0; i < p.length; i++) {
        const q = p[i];
        const vx = (q.x - q.ox) * 0.982,
          vy = (q.y - q.oy) * 0.982;
        q.ox = q.x;
        q.oy = q.y;
        q.x += vx + (vib && i > 1 && i < p.length - 2 ? (random() - 0.5) * vib : 0);
        q.y += vy + 1850 * h * h + (vib && i > 1 && i < p.length - 2 ? (random() - 0.5) * vib : 0);
      }
      const first = rope.a && (rope.a === 'hole' ? hole : geo.plug),
        final = rope.b && (rope.b === 'hole' ? hole : geo.plug);
      for (let pass = 0; pass < 14; pass++) {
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
    }
  }

  // The break: short frayed stub stays in the hole, torn tail leaves with the dead CRT.
  function tear() {
    if (cut) return;
    cut = true;
    strainState = 'idle';
    clearTimeout(snapTimer);
    snapTimer = 0;
    jx = jy = 0;
    applyTransform();
    canvas.tremble?.(0);

    const p = ropes[0].points,
      at = 8,
      seg = (geo.w * 0.42) / (N - 1),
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
    spawnSparks(where.x, where.y);
    canvas.dispatchEvent(new Event('zap'));
    if (!grab) startFall();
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
    const vx0 = px / unit,
      vy0 = py / unit;
    const drops = [];
    // Fan of chunky splash globs + wide arcing droplets + fine spray.
    for (let i = 0; i < 56; i++) {
      const spread = (i / 55) * 2 - 1;
      const angle = -PI * 0.5 + spread * 1.12 + (random() - 0.5) * 0.22;
      const spd = (i < 18 ? 92 + random() * 72 : i < 38 ? 55 + random() * 64 : 30 + random() * 44) * (1 - abs(spread) * 0.2);
      drops.push({
        x: vx0 + spread * 34 + (random() - 0.5) * 12,
        y: vy0 - 2 - random() * 4,
        vx: cos(angle) * spd,
        vy: sin(angle) * spd,
        size: i < 14 ? 4 : i < 32 ? 3 : i < 46 ? 2 : 1,
        life: 0.42 + random() * 0.54,
        tint: i % 4,
      });
    }
    const plumes = [
      { dir: -1.15, h: 46, spread: 42, r0: 6.2, delay: 0 },
      { dir: -0.58, h: 64, spread: 28, r0: 7.4, delay: 0.02 },
      { dir: 0.05, h: 56, spread: 14, r0: 6.8, delay: 0.01 },
      { dir: 0.62, h: 62, spread: 30, r0: 7.2, delay: 0.025 },
      { dir: 1.18, h: 44, spread: 44, r0: 6.0, delay: 0 },
    ];
    splashFx = { x: vx0, y: vy0, t0: performance.now(), drops, plumes };
  }

  function fillDisc(buf, cx, cy, r, colHi, colMid, colLo, clipY = 1e9) {
    const x0 = max(0, floor(cx - r)),
      x1 = min(cw - 1, ceil(cx + r));
    const y0 = max(0, floor(cy - r)),
      y1 = min(min(ch - 1, floor(clipY)), ceil(cy + r));
    const r2 = r * r;
    for (let py = y0; py <= y1; py++) {
      const dy = py + 0.5 - cy;
      const row = py * cw;
      const by = (py & 1) << 1;
      for (let px = x0; px <= x1; px++) {
        const dx = px + 0.5 - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const edge = d2 / r2;
        if (edge > 0.72 && bayer2[by | (px & 1)] < 2) continue;
        buf[row + px] = dy < -r * 0.15 ? colHi : edge > 0.45 ? colLo : colMid;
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

  // Pixelated "풍덩!" water splash: chunky frothy pixel foam plumes, wide entry collar,
  // arcing pixel droplets & concentric perspective-foreshortened elliptical sea ripples.
  function drawSplash(buf, now, dark) {
    if (!splashFx) return false;
    const t = (now - splashFx.t0) * 0.001;
    if (t > 1.65) {
      splashFx = null;
      return false;
    }
    const cols = dark
      ? [pack(238, 248, 255), pack(162, 212, 246), pack(94, 152, 204), pack(206, 224, 252)]
      : [pack(254, 255, 255), pack(208, 240, 250), pack(132, 198, 220), pack(242, 232, 254)];
    const waterLine = splashFx.y + 2;

    // 1. Expanding perspective-foreshortened elliptical water ripples (3 rings).
    for (let ring = 0; ring < 3; ring++) {
      const rt = t - ring * 0.15;
      if (rt <= 0 || rt > 1.3) continue;
      const prog = rt / 1.3;
      const rx = 24 + prog * 116;
      const ry = rx * 0.21;
      const steps = max(32, floor(rx * 2.4));
      const fadeSkip = prog > 0.75 ? 3 : prog > 0.48 ? 2 : 1;
      const cMain = cols[prog > 0.58 ? 2 : ring === 0 ? 0 : 1];
      for (let i = 0; i < steps; i += fadeSkip) {
        const a = (i / steps) * PI * 2;
        const px = floor(splashFx.x + cos(a) * rx);
        const py = floor(splashFx.y + sin(a) * ry);
        plot(buf, px, py, cMain);
        if (prog < 0.46) plot(buf, px, py + 1, cols[1]);
      }
    }

    // 2. Churning chunky foam collar along the waterline while the CRT submerges.
    if (t < 0.92) {
      const env = t < 0.1 ? t / 0.1 : 1 - (t - 0.1) / 0.82;
      const fw = 48 * (0.65 + 0.45 * min(1, t * 2.5));
      for (let k = -9; k <= 9; k++) {
        const f = k / 9;
        const fx = splashFx.x + f * fw;
        const fy = splashFx.y - 1.5 + sin(k * 1.4 + t * 14) * 2.2;
        const r = (3.8 + 2.4 * (1 - abs(f))) * max(0.3, env);
        fillDisc(buf, fx, fy, r, cols[0], cols[1], cols[2], waterLine + 3);
      }
    }

    // 3. Billowing pixelated water plume arcs ("풍덩!" foam columns, 0..0.52s).
    for (const pl of splashFx.plumes) {
      const pt = t - pl.delay;
      if (pt <= 0 || pt > 0.52) continue;
      const u = pt / 0.52;
      const rise = sin(u * PI);
      const outReach = u * pl.spread * (pl.dir < 0 ? -1 : 1);
      const baseOff = pl.dir * 16;
      const segs = 7;
      for (let s = 0; s < segs; s++) {
        const sf = s / (segs - 1);
        const px = splashFx.x + baseOff + outReach * sf;
        const py = splashFx.y - rise * pl.h * (0.28 + 0.72 * sf) + sf * sf * 14 * u;
        const rad = pl.r0 * (1.08 - 0.55 * sf) * (0.5 + 0.65 * rise);
        if (rad >= 1.2) fillDisc(buf, px, py, rad, cols[0], cols[1], cols[2], waterLine);
      }
    }

    // 4. Parabolic flying pixelated water globs & droplets.
    for (const d of splashFx.drops) {
      if (t > d.life) continue;
      const dx = floor(d.x + d.vx * t);
      const dy = floor(d.y + d.vy * t + 280 * t * t);
      if (dy > waterLine + 2) continue;
      const sz = t > d.life * 0.68 ? 1 : max(1, floor(d.size * (1 - t / (d.life * 1.4))));
      if (sz >= 3) {
        fillDisc(buf, dx, dy, sz * 0.65, cols[0], cols[d.tint], cols[2], waterLine + 2);
      } else {
        const col = cols[d.tint];
        for (let oy = 0; oy < sz; oy++) for (let ox = 0; ox < sz; ox++) plot(buf, dx + ox, dy + oy, col, waterLine + 2);
      }
    }
    return true;
  }

  function draw(now = performance.now()) {
    const dark = root.dataset.mode === 'dark';
    const pull = hypot(x, y);
    // Retracted completely out of sight behind the CRT when at rest (no hanging loop!).
    const hideAtRest = !cut && !grab && pull < 3.5 && !canvas.port?.rear;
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
      if (cut) {
        const stub = ropes[0].points;
        drawFray(pixB, stub[stub.length - 1], stub[stub.length - 2], dark);
        if (ropes[1]) drawFray(pixB, ropes[1].points[0], ropes[1].points[1], dark, waterClipV);
      }
      ctxB.putImageData(imgB, 0, 0);
      behindHasInk = true;
    }

    const tail = ropes[ropes.length - 1];
    const showNear = !hideAtRest && !sunk && !!(canvas.port?.rear && tail?.b === 'plug');
    const needAhead = showNear || !!sparkFx || !!splashFx;
    if (needAhead) {
      pixA.fill(0);
      if (showNear) drawRope(pixA, tail.points.slice(-6), tail.strain, true, dark, waterClipV);
      drawSparks(pixA, now);
      drawSplash(pixA, now, dark);
      ctxA.putImageData(imgA, 0, 0);
      aheadHasInk = true;
    } else if (aheadHasInk) {
      pixA.fill(0);
      ctxA.putImageData(imgA, 0, 0);
      aheadHasInk = false;
    }
  }

  // Runs only while moving, reeling, straining, falling, or playing sparks/splash.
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
