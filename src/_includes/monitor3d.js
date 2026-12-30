// 320×240 software CRT. Sleeps at rest. After a blowout only the smoke moves,
// until a click warms the tube back up.
(() => {
  const canvas = document.getElementById('monitor3d');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const { sqrt, min, max, abs, cos, sin, atan2, exp, ceil, hypot } = Math;
  const frame = ctx.createImageData(320, 240);
  const pixels = new Uint32Array(frame.data.buffer);
  // The palette uses little-endian RGBA packing. Fall back to the still elsewhere.
  pixels[0] = 1;
  if (frame.data[0] !== 1) return;

  // One byte per texel. Interpolate brightness, then look up the packed RGBA color.
  const plastic = new Uint32Array(256),
    glass = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    const white = i & 254;
    plastic[i] = 0xff000000 | white | (white << 8) | (min(255, white + 3) << 16);
    glass[i] = 0xff000000 | i | ((i + (i - 68) / 38 + 0.5) << 8) | ((i - 10 - (i - 68) / 77 + 0.5) << 16);
  }

  const glassArt = glass.slice();

  // Exact 1-bit 128×96 mask of the new drawing. Alternate ink/gap lengths from
  // pixel 3503. Subtract ASCII 40 from each code. Zero runs extend long gaps.
  const runs =
    '*B-~(.,E.~/F1w1G+,.o-Z/f-~(~(~(~(~(~(~(7/~(,-C3w3C:0+O.38AB+-I--D?-.;*+H).E)+<))-3**4M<0+-+8+*-1+00I31*0+0)6*.,/+4/E.))6*/+I,.*7,G*,)6)0+J,.*6*))F*++5*/+L,-*6*M)7*/*N+-*6*L*6*/*P*.*5*M)6*/)R).*5*M)6*a0/)N)0/b9M9~(~(~(~(~(2)t)U)+)-)K)A)+*+*T***,)?),+,*@***+*U)+),*?2)*@*+),*U)**,)B,+,@***+*|).)@*+),)}).)~(J).)~(J*-)~(K)-)~(K)-)~(L)+*~(L)';
  function texture(w, h, sample) {
    const data = new Uint8Array(w * h);
    for (let i = 0; i < data.length; i++) data[i] = sample(i % w, (i / w) | 0);
    return data;
  }
  const face = texture(128, 96, (x, y) => {
    const u = (x - 64) / 64,
      v = (y - 48) / 48;
    return 222 * (1 - 0.06 * (u * u + v * v));
  });
  for (let i = 0, p = 3503; i < runs.length; i++) {
    const end = p + runs.charCodeAt(i) - 40;
    if (!(i & 1)) face.fill(68, p, end);
    p = end;
  }
  const faceArt = face.slice();
  const chin = texture(128, 24, (x, y) => {
    if (y < 3) return 188;
    const ring = max(abs(x - 10), abs(y - 10));
    if (ring === 2 || ring === 3) return 96;
    if (y >= 11 && y <= 17 && x >= 82 && x < 118 && (x - 82) % 6 < 4) return 132;
    return 222;
  });
  const louver = (y) => (y % 4 < 2 ? 109 : 243);
  const cap = texture(120, 96, (x, y) => {
    const u = abs(x - 59.5),
      v = abs(y - 47.5);
    return u > 2 && u < 39 && v > 2 && v < 39 ? louver(y) : 230;
  });
  const vents = texture(88, 145, (x, y) => {
    if (x >= 11 && x < 85 && y >= 48 && y < 84) return louver(y);
    if (x >= 4 && x < 85 && y >= 105 && y < 117) return louver(y);
    return 227;
  });
  const side = texture(68, 128, (x, y) => {
    if (x === 16 || x === 17) return 209;
    if (x > 25 && x < 65 && y >= 48 && y < 92 && x % 4 < 2 && y % 4 < 2) return 183;
    return 236;
  });
  const top = texture(128, 80, (x, y) => (x > 10 && x < 118 && x % 4 < 2 && y > 5 && y < 18 ? 148 : 233));
  // Material 7 is the thin inner rim. It only varies along the v axis.
  const textures = [null, face, chin, cap, vents, side, top];
  const widths = [0, 128, 128, 120, 88, 68, 128, 2];

  // Front box 1.66 × 1.28 × .68, taper .86 deep, chin .17 × .66.
  // Side silhouette 1.54 / 1.45 = 1.062. The rear slope starts flush at y = .64.
  const length = (x, y, z) => sqrt(x * x + y * y + z * z);
  const doubles = (size) => new Float64Array(size);
  const point = doubles(36 * 3);
  let next = 0;
  function ring(left, right, bottom, top, z) {
    point.set([left, bottom, z, right, bottom, z, right, top, z, left, top, z], next);
    next += 12;
  }
  ring(-0.83, 0.83, -0.64, 0.64, 0.46);
  ring(-0.83, 0.83, -0.64, 0.64, -0.22);
  ring(-0.7, 0.65, -0.5, 0.5, 0.46);
  ring(-0.7, 0.65, -0.5, 0.5, 0.415);
  ring(-0.7968, 0.7968, -0.81, 0.64, -0.22);
  ring(-0.5976, 0.5976, -0.61, 0.35, -1.08);
  ring(-0.7, 0.7, -0.81, -0.64, 0.44);
  ring(-0.7968, 0.7968, -0.81, -0.64, -0.22);

  // Centers of the side louvers and two banks of roof vents in model space.
  point.set([-0.697, 0.02, -0.65, 0.697, 0.02, -0.65, -0.38, 0.39, -0.96, 0.38, 0.39, -0.96], next);

  // CRT topology: 24 indexed quads (48 triangles). Only textured quads need
  // an ABC + ACD split during rasterization. Last fields: tint, texture.
  // The inset screen is occluded by the inner lip and bezel, in that order.
  // prettier-ignore
  const body = new Uint8Array([
    12,13,14,15,100,1, 8,9,13,12,78,0, 9,10,14,13,78,0,
    10,11,15,14,78,0, 11,8,12,15,78,0, 0,1,9,8,101,7,
    1,2,10,9,101,7, 2,3,11,10,101,7, 3,0,8,11,101,7,
    5,4,7,6,96,0, 3,2,6,7,103,0, 4,5,1,0,92,0,
    4,0,3,7,99,5, 1,5,6,2,99,5
  ]);
  // prettier-ignore
  const rear = new Uint8Array([
    21,20,23,22,98,3, 19,18,22,23,102,6, 20,21,17,16,90,0,
    20,16,19,23,96,4, 17,21,22,18,96,4
  ]);
  // prettier-ignore
  const base = new Uint8Array([
    24,25,26,27,100,2, 29,28,31,30,94,0, 28,29,25,24,88,0,
    28,24,27,31,96,0, 25,29,30,26,96,0
  ]);
  // One thin, rigid triangular plate per side. Each has just one pivot.
  // A duplicate last index lets the flat spans handle both triangles and quads.
  // prettier-ignore
  const plate = new Uint8Array([
    36,37,38,38,105,0, 41,40,39,39,105,0,
    36,39,40,37,92,0, 37,40,41,38,94,0, 38,41,39,36,100,0
  ]);
  const world = doubles(126),
    x = doubles(42),
    y = doubles(42),
    iz = doubles(42);
  function project(i, a, b, c) {
    world[3 * i] = a;
    world[3 * i + 1] = b;
    world[3 * i + 2] = c;
    const inv = (iz[i] = 1 / (4.45 - c));
    x[i] = 160 + a * 304 * inv;
    y[i] = 120 - b * 304 * inv;
  }

  // One pair of integer span limits per row. Flat quads need no split.
  const edge = new Uint16Array(480);
  let zbuf;
  function raster(a, b, c, d, second, mat, shade, color) {
    const ax = x[a],
      ay = y[a],
      bx = x[b],
      by = y[b],
      cx = x[c],
      cy = y[c];
    const ux = bx - ax,
      uy = by - ay,
      vx = cx - ax,
      vy = cy - ay;
    const area = ux * vy - uy * vx;
    if (area >= -0.05) return;

    const tex = textures[mat],
      palette = mat === 1 ? glass : plastic,
      w = widths[mat],
      z = iz[a];
    let u0, v0, zx, zy, tx, ty, sx, sy;
    if (mat || zbuf) {
      const r = 1 / area,
        dz = iz[b] - z,
        ez = iz[c] - z;
      zx = (dz * vy - ez * uy) * r;
      zy = (ez * ux - dz * vx) * r;
      if (mat) {
        // 1/z, u/z and v/z are affine. Anchor vents to model height, so the
        // slats stay straight across the diagonal of each tapered side.
        // Stay just inside the last texel so the four taps need no clamping.
        const width = w - 1.00000001,
          height = mat === 7 ? 15 : tex.length / w - 1.00000001;
        const flip = a === 4 || a === 20;
        u0 = flip ? z * width : 0;
        v0 = z * height * (mat === 4 ? (0.64 - point[3 * a + 1]) / 1.45 : 1);
        const du = (flip ? 0 : iz[b] * width) - u0;
        const eu = (flip === second ? iz[c] * width : 0) - u0;
        const dv = iz[b] * height * (mat === 4 ? (0.64 - point[3 * b + 1]) / 1.45 : second ? 0 : 1) - v0;
        const ev = (mat === 4 ? (iz[c] * height * (0.64 - point[3 * c + 1])) / 1.45 : 0) - v0;
        tx = (du * vy - eu * uy) * r;
        ty = (eu * ux - du * vx) * r;
        sx = (dv * vy - ev * uy) * r;
        sy = (ev * ux - dv * vx) * r;
      }
    }
    // Enumerate an oriented perimeter, clipping rows at pixel centers.
    let firstRow = 240,
      stop = 0,
      from = mat ? c : d;
    for (let k = 0; k < (mat ? 3 : 4); k++) {
      let l = from,
        h = (from = k === 0 ? a : k === 1 ? b : k === 2 ? c : d);
      const dir = y[l] > y[h] ? 240 : 0;
      if (dir) {
        const t = l;
        l = h;
        h = t;
      }
      const first = ceil(y[l] - 0.5),
        end = ceil(y[h] - 0.5);
      firstRow = min(firstRow, first);
      stop = max(stop, end);
      const slope = (x[h] - x[l]) / (y[h] - y[l]);
      for (let row = first; row < end; row++) edge[dir + row] = x[l] + 0.5 + (row + 0.5 - y[l]) * slope;
    }
    for (let row = firstRow; row < stop; row++) {
      const first = edge[row],
        end = 320 * row + edge[row + 240];
      let i = 320 * row + first;
      if (!mat) {
        if (zbuf) {
          let depth = z + zx * (first + 0.5 - ax) + zy * (row + 0.5 - ay);
          for (; i < end; i++, depth += zx) {
            pixels[i] = color;
            zbuf[i] = depth;
          }
        } else while (i < end) pixels[i++] = color;
        continue;
      }
      const dx = first + 0.5 - ax,
        dy = row + 0.5 - ay;
      let depth = z + zx * dx + zy * dy,
        u = u0 + tx * dx + ty * dy,
        v = v0 + sx * dx + sy * dy;
      if (mat === 7) {
        for (; i < end; i++, depth += zx, v += sx) {
          pixels[i] = v >= 2 * depth ? color : palette[((84 + 152 * max(0, v / depth - 1)) * shade) | 0];
          if (zbuf) zbuf[i] = depth;
        }
        continue;
      }
      for (; i < end; i++, depth += zx, u += tx, v += sx) {
        const inv = 1 / depth,
          fx = u * inv,
          fy = v * inv;
        const ix = fx | 0,
          iy = fy | 0,
          f = fx - ix,
          p = iy * w + ix;
        const top = tex[p] + f * (tex[p + 1] - tex[p]);
        const bottom = tex[p + w] + f * (tex[p + w + 1] - tex[p + w]);
        pixels[i] = palette[((top + (fy - iy) * (bottom - top)) * shade) | 0];
        if (zbuf) zbuf[i] = depth;
      }
    }
  }

  function draw(faces) {
    for (let i = 0; i < faces.length; i += 6) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2],
        d = faces[i + 3],
        mat = faces[i + 5];
      if ((x[b] - x[a]) * (y[c] - y[a]) >= (x[c] - x[a]) * (y[b] - y[a])) continue;
      const j = 3 * a,
        k = 3 * b,
        l = 3 * c;
      const u = world[k] - world[j],
        v = world[k + 1] - world[j + 1],
        w = world[k + 2] - world[j + 2];
      const r = world[l] - world[j],
        s = world[l + 1] - world[j + 1],
        t = world[l + 2] - world[j + 2];
      const nx = v * t - w * s,
        ny = w * r - u * t,
        nz = u * s - v * r,
        inv = 1 / length(nx, ny, nz);
      const dot = max(0, (-0.42 * nx + 0.6 * ny + 0.68 * nz) * inv);
      const shade =
        mat === 1 ? 0.93 + 0.08 * dot : ((0.755 + 0.08 * ny * inv + 0.245 * dot) * faces[i + 4]) / 100;
      const color = plastic[min(255, (236 * shade) | 0)];
      raster(a, b, c, d, false, mat, shade, color);
      if (mat) raster(a, c, d, d, true, mat, shade, color);
    }
  }

  // One two-axis spring pendulum for each floating plate. A moving pivot
  // imparts the opposite change of velocity in the yaw-aligned swing plane.
  function pendulum() {
    return { roll: 0, pitch: 0, vr: 0, vp: 0, x: 0, z: 0, vx: 0, vz: 0 };
  }
  const left = pendulum(),
    right = pendulum();
  function blade(p, side, ax, ay, az, cy, sy, pitch, dt) {
    if (dt) {
      const vx = (ax - p.x) / dt,
        vz = (az - p.z) / dt;
      const dx = vx - p.vx,
        dz = vz - p.vz;
      p.vr -= side * (dx * cy - dz * sy) * 0.4;
      p.vp -= (dx * sy + dz * cy) * 0.36;
      p.vx = vx;
      p.vz = vz;
      // Integrate at <=10 ms, including on slow displays. Limit the arc to
      // keep the blade clear of the glass and inside the 320 × 240 aperture.
      const steps = ceil(dt * 100),
        h = dt / steps;
      for (let i = 0; i < steps; i++) {
        p.vr -= (128 * sin(p.roll) + 9 * p.vr) * h;
        p.vp -= (100 * sin(p.pitch) + 9 * p.vp) * h;
        p.roll = max(-0.095, min(0.33, p.roll + p.vr * h));
        p.pitch = max(-0.37, min(0.19, p.pitch + p.vp * h));
      }
    } else p.roll = p.pitch = p.vr = p.vp = p.vx = p.vz = 0;
    p.x = ax;
    p.z = az;

    // The inner edge rests six degrees off vertical (droops slightly inward when unplugged).
    const roll = Math.PI / 30 + p.roll - (unplugged ? 0.045 * cutEase : 0),
      sweep = p.pitch - 0.06 - pitch * 0.48;
    const cr = cos(roll),
      sr = sin(roll),
      cp = cos(sweep),
      sp = sin(sweep);
    for (let i = 0; i < 6; i++) {
      const corner = i % 3;
      const along = corner === 0 ? -0.35 : corner === 1 ? 0.94 : 1.49;
      const across = corner === 2 ? 0.35 : 0;
      const thickness = side * (i < 3 ? 0.025 : -0.025);
      const u = side * (along * sr + across * cr),
        v = along * cr - across * sr;
      const w = v * sp + thickness * cp;
      project(36 + i, ax + cy * u + sy * w, ay - v * cp + thickness * sp, az - sy * u + cy * w);
    }
    draw(plate);
    return max(abs(p.roll), abs(p.pitch), abs(p.vr), abs(p.vp));
  }

  // Where the power cable leaves the rear cap, in canvas pixels.
  const port = (canvas.port = { x: 160, y: 190, rear: false });
  let curYaw = -0.55,
    curPitch = -0.09,
    curRoll = 0;
  function renderPose(yaw, pitch, roll, dt = 1 / 60) {
    curYaw = yaw;
    curPitch = pitch;
    curRoll = roll;
    const cy = cos(yaw),
      sy = sin(yaw),
      cp = cos(pitch),
      sp = sin(pitch);
    const cr = cos(roll),
      sr = sin(roll);
    const xx = cy * cr + sy * (sp * sr),
      xy = -cy * sr + sy * (sp * cr),
      xz = sy * cp;
    const yx = cp * sr,
      yy = cp * cr,
      yz = -sp;
    const zx = -sy * cr + cy * (sp * sr),
      zy = sy * sr + cy * (sp * cr),
      zz = cy * cp;
    for (let i = 0, j = 0; i < (burnt ? 36 : 32); i++, j += 3) {
      const a = point[j],
        b = point[j + 1],
        c = point[j + 2];
      project(i, xx * a + xy * b + xz * c, yx * a + yy * b + yz * c, zx * a + zy * b + zz * c);
    }

    // The case meets the rear at z = -.22 and the chin at y = -.64. The
    // side planes separate the floating blades, so no depth buffer is needed.
    pixels.fill(0);
    if (zbuf) zbuf.fill(0);
    const below = 4.45 * zy < -0.64,
      behind = 4.45 * zz < -0.22;
    // The plates trail the case a little while it looks around, yet line up
    // with it again once it has turned fully away (the lag is zero at ±π).
    const lag = yaw - 0.15 * sin(yaw),
      bladeCos = cos(lag),
      bladeSin = sin(lag);
    let motion = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let side = -1; side <= 1; side += 2) {
        const inFront = side * 4.45 * zx > 0.83;
        if (inFront === !!pass) {
          const u = side * 0.955;
          const a = u * xx + 0.55 * xy + 0.2 * xz,
            b = u * yx + 0.55 * yy + 0.2 * yz,
            c = u * zx + 0.55 * zy + 0.2 * zz;
          motion = max(motion, blade(side < 0 ? left : right, side, a, b, c, bladeCos, bladeSin, pitch, dt));
        }
      }
      if (!pass) {
        if (!behind) draw(rear);
        if (!below) draw(base);
        draw(body);
        if (below) draw(base);
        if (behind) draw(rear);
      }
    }
    // Rear power inlet at bottom-right when viewed from behind (-x, -y on the rear cap z = -1.08).
    const px = -0.44,
      py = -0.48,
      pz = -1.08;
    const pa = xx * px + xy * py + xz * pz,
      pb = yx * px + yy * py + yz * pz,
      pi = 1 / (4.45 - (zx * px + zy * py + zz * pz));
    port.x = 160 + pa * 304 * pi;
    port.y = 120 - pb * 304 * pi;
    port.rear = zz < -0.15;
    if (port.rear) {
      block(port.x, port.y, 5, 0xff77726e);
      block(port.x, port.y, 3, 0xff2a2220);
    }
    if (!burnt) ctx.putImageData(frame, 0, 0);
    canvas.onpose?.();
    return motion > 0.002;
  }

  const homeYaw = -0.55,
    homePitch = -0.09;
  let targetYaw = homeYaw,
    targetPitch = homePitch,
    targetRoll = 0;
  let yaw = homeYaw,
    pitch = homePitch,
    roll = 0;
  let active = false,
    queued = false,
    last = 0,
    away = false,
    awayAt = 0,
    rhythmMix = 0,
    pointer,
    seen,
    shiver = 0,
    strainProg = 0,
    faceDirty = false,
    pullDx = 0,
    pullDy = 0,
    pullTension = 0,
    pullYaw = 0,
    pullPitch = 0,
    pullRoll = 0;

  // The last frame of the case is cached after the flyback flash. Only the
  // wisps need repainting after that, at 12 Hz. Unplugging cuts power cleanly
  // with zero fire/smoke and permanently locks the tube off.
  let burnt = false,
    unplugged = false,
    cutAt = 0,
    cutLit = false,
    cutYaw = 0,
    cutPitch = 0,
    cutRoll = 0,
    cutEase = 0,
    boot = null,
    timer,
    start,
    still,
    burst;
  function block(cx, cy, r, color) {
    const left = max(0, (cx - r) | 0),
      right = min(320, (cx + r) | 0);
    for (let j = max(0, (cy - r) | 0); j < min(240, (cy + r) | 0); j++) {
      for (let i = 320 * j + left; i < 320 * j + right; i++) if (!still || !still[i]) pixels[i] = color;
    }
  }
  function fillTriZ(ax, ay, az, bx, by, bz, cx, cy, cz, color) {
    const ux = bx - ax,
      uy = by - ay,
      vx = cx - ax,
      vy = cy - ay;
    const area = ux * vy - uy * vx;
    if (abs(area) < 0.05) return;
    const invA = 1 / area,
      dz = bz - az,
      ez = cz - az;
    const zx = (dz * vy - ez * uy) * invA,
      zy = (ez * ux - dz * vx) * invA;
    const oax = ax,
      oay = ay,
      oaz = az;
    if (ay > by) {
      let t = ax;
      ax = bx;
      bx = t;
      t = ay;
      ay = by;
      by = t;
    }
    if (by > cy) {
      let t = bx;
      bx = cx;
      cx = t;
      t = by;
      by = cy;
      cy = t;
    }
    if (ay > by) {
      let t = ax;
      ax = bx;
      bx = t;
      t = ay;
      ay = by;
      by = t;
    }
    const spanY = cy - ay;
    if (spanY < 0.5) return;
    const top = max(0, ceil(ay - 0.5)),
      bot = min(240, ceil(cy - 0.5)),
      mid = by;
    const invLong = (cx - ax) / spanY,
      invTop = by - ay > 1e-4 ? (bx - ax) / (by - ay) : 0,
      invBot = cy - by > 1e-4 ? (cx - bx) / (cy - by) : 0;
    for (let row = top; row < bot; row++) {
      const py = row + 0.5;
      let l = ax + (py - ay) * invLong,
        r = py < mid ? ax + (py - ay) * invTop : bx + (py - by) * invBot;
      if (l > r) {
        const t = l;
        l = r;
        r = t;
      }
      const x0 = max(0, ceil(l - 0.5)),
        x1 = min(320, ceil(r - 0.5));
      let depth = oaz + zx * (x0 + 0.5 - oax) + zy * (py - oay);
      for (let i = 320 * row + x0, end = 320 * row + x1; i < end; i++, depth += zx) {
        if (depth > zbuf[i]) {
          zbuf[i] = depth;
          pixels[i] = color;
        }
      }
    }
  }
  // 11-pointed concave 3D hit-spark anchored inside the CRT core so spikes
  // pierce outward through the casing: spread spikes with 2× (±0.8 sector)
  // sorted angle jitter, ±0.25 distance jitter, and ±0.4 thickness jitter.
  function makeBurst() {
    const n = 11,
      tau = Math.PI * 2,
      step = tau / n,
      spin = Math.random() * tau;
    const ang = doubles(n),
      dist = doubles(n),
      thick = doubles(n),
      vAng = doubles(n),
      vDist = doubles(n),
      tilt = doubles(n);
    for (let i = 0; i < n; i++) {
      const a = (i + (Math.random() * 2 - 1) * 0.8) * step;
      ang[i] = ((a % tau) + tau) % tau;
      dist[i] = 1 + (Math.random() * 2 - 1) * 0.25;
      thick[i] = 1 + (Math.random() * 2 - 1) * 0.4;
      tilt[i] = -0.34 + Math.random() * 0.78;
    }
    ang.sort();
    for (let i = 0; i < n; i++) ang[i] += spin;
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      const gap = (next ? ang[next] : ang[0] + tau) - ang[i];
      const frac = max(0.18, min(0.82, 0.5 + (thick[i] - thick[next]) * 0.2));
      vAng[i] = ang[i] + gap * frac;
      vDist[i] = 0.5 * (thick[i] + thick[next]);
    }
    return { ang, dist, vAng, vDist, tilt };
  }
  function proj3(wx, wy, wz) {
    const inv = 1 / (4.45 - wz);
    return [160 + wx * 304 * inv, 120 - wy * 304 * inv, inv];
  }
  function drawStar3D(cx, cy, cz, outerR, innerR, color) {
    const { ang, dist, vAng, vDist, tilt } = burst;
    const [sx0, sy0, sz0] = proj3(cx, cy, cz);
    for (let i = 0; i < 11; i++) {
      const prev = (i + 10) % 11;
      const tr = outerR * dist[i],
        tx = cx + cos(ang[i]) * tr,
        ty = cy + sin(ang[i]) * tr,
        tz = cz + tilt[i] * tr;
      const lr = innerR * vDist[prev],
        lx = cx + cos(vAng[prev]) * lr,
        ly = cy + sin(vAng[prev]) * lr,
        lz = cz + tilt[prev] * lr * 0.4;
      const rr = innerR * vDist[i],
        rx = cx + cos(vAng[i]) * rr,
        ry = cy + sin(vAng[i]) * rr,
        rz = cz + tilt[i] * rr * 0.4;
      // Pull side midpoints inward in 3D for razor-sharp concave curved spikes.
      const lmx = cx + (tx + lx - 2 * cx) * 0.4,
        lmy = cy + (ty + ly - 2 * cy) * 0.4,
        lmz = cz + (tz + lz - 2 * cz) * 0.4;
      const rmx = cx + (tx + rx - 2 * cx) * 0.4,
        rmy = cy + (ty + ry - 2 * cy) * 0.4,
        rmz = cz + (tz + rz - 2 * cz) * 0.4;
      const [tlx, tly, tlz] = proj3(lx, ly, lz),
        [mlax, mlay, mlaz] = proj3(lmx, lmy, lmz),
        [ttx, tty, ttz] = proj3(tx, ty, tz),
        [mrax, mray, mraz] = proj3(rmx, rmy, rmz),
        [trx, try_, trz] = proj3(rx, ry, rz);
      fillTriZ(sx0, sy0, sz0, tlx, tly, tlz, mlax, mlay, mlaz, color);
      fillTriZ(sx0, sy0, sz0, mlax, mlay, mlaz, ttx, tty, ttz, color);
      fillTriZ(sx0, sy0, sz0, ttx, tty, ttz, mrax, mray, mraz, color);
      fillTriZ(sx0, sy0, sz0, mrax, mray, mraz, trx, try_, trz, color);
    }
  }
  function blowout(now) {
    start ??= now;
    burst ??= makeBurst();
    const t = (now - start) * 0.001;
    if (!still) {
      if (t < 0.4) {
        for (let i = 0; i < face.length; i++) face[i] = 28 + Math.random() * 212;
        const bar = (((t * 430) % 96) | 0) * 128;
        face.fill(45, bar, bar + 640);
      } else {
        glass.fill(0xff211f1e, 0, 27);
        face.fill(25);
        if (t < 0.54) {
          const band = max(1, ceil(48 * max(0, 1 - (t - 0.4) * 10) ** 2));
          face.fill(247, (48 - band) * 128, (48 + band) * 128);
        }
      }
      zbuf = t < 0.34 ? (zbuf || new Float32Array(76800)) : null;
      const jolt = t < 0.54 ? 0.15 * cos(65 * t) * exp(-10 * t) : 0;
      // As the jolt dies the head goes limp and sags forward, and stays there.
      const u = max(0, min(1, (t - 0.12) / 0.42));
      const sag = (0.4 - pitch) * u * u * (3 - 2 * u);
      renderPose(
        yaw,
        pitch + sag + jolt * 0.48,
        roll + jolt,
        t < 0.54 ? (t && last ? min(0.05, (now - last) * 0.001) : 1 / 60) : 0,
      );
      last = now;
      if (t >= 0.54) still = pixels.slice();
    }
    if (still) {
      pixels.set(still);
      smoke(t, 1);
    } else if (t < 0.32 && zbuf) {
      // Anchor inside the 3D CRT cavity (midpoint of front & rear casing rings)
      // so the 11 concave fire spikes physically pierce outward through the body.
      const cx = (world[0] + world[18]) * 0.5,
        cy = (world[1] + world[19]) * 0.5,
        cz = (world[2] + world[20]) * 0.5;
      const pop = t < 0.045 ? 0.58 + (t / 0.045) * 0.52 : max(0, 1.1 * (1 - ((t - 0.045) / 0.275) ** 1.35));
      const pinch = max(0.32, 1 - (t / 0.32) * 0.68);
      if (pop > 0.03) {
        drawStar3D(cx, cy, cz, 1.56 * pop, 0.7 * pop * pinch, 0xff1638ff);
        if (t < 0.27) drawStar3D(cx, cy, cz + 0.03, 1.34 * pop, 0.6 * pop * pinch, 0xff18b8ff);
        if (t < 0.2) drawStar3D(cx, cy, cz + 0.06, 1.08 * pop, 0.48 * pop * pinch, 0xffcef9ff);
      }
    }
    ctx.putImageData(frame, 0, 0);
    if (still) timer = setTimeout(schedule, 80);
    else schedule();
  }
  function smoke(t, strength) {
    for (let i = 0; i < 112; i++) {
      const k = i % 4,
        h = (i / 112 + (t - 0.54) * 0.3) % 1;
      if (h > (t - 0.54) * 0.7 + 0.24) continue;
      const drift = (2 + 9 * h) * sin(11 * h - t * 2 + k * 2) + (k - 1.5) * 7 * h;
      const row = y[32 + k] - 112 * h;
      const alpha = max(0, min(1, row / 22)) * (1 - h * h) * (145 + 50 * sin(h * 19 + k - t * 3));
      block(x[32 + k] + drift, row, 1.65 + 2.2 * h, ((alpha * strength) << 24) | 0x8b8886);
    }
  }

  // Revival: the glass runs a power-on and self-test in a 3×5 face (one octal
  // digit per row) while the head lifts. The drawn face returns at 5 s.
  const glyphs = {
    A: '25755', B: '65656', E: '74647', H: '55755', I: '72227', K: '55655', L: '44447',
    M: '57755', O: '25552', P: '65644', R: '65655', S: '34216', T: '72222', X: '55255',
    Y: '55222', 0: '75557', 2: '61247', 4: '55711', 6: '34652', '.': '00002', '+': '02720',
  };
  const lines = ['SHEEPY BIOS 2.6', 'RAM 640K .... OK', 'TAILS L+R ... OK', 'HEART ....... OK', 'SASS ....... MAX'];
  function rect(left, top, w, h, v) {
    for (let j = max(0, top); j < min(96, top + h); j++)
      face.fill(v, j * 128 + max(0, left), j * 128 + min(128, left + w));
  }
  function paint(t) {
    face.fill(24);
    if (t < 0.36) {
      // A dot, stretched into a line, opening to the whole field.
      const w = min(64, 1 + (t / 0.14) * 63) | 0,
        h = max(1, ((t - 0.14) / 0.22) * 48) | 0;
      rect(64 - w, 48 - h, w * 2, h * 2, t < 0.14 ? 250 : max(60, 250 - (t - 0.14) * 860) | 0);
    } else if (t < 4.3) {
      for (let y = 1; y < 96; y += 3) rect(0, y, 128, 1, 34);
      if (t < 0.95) {
        const y = (((t - 0.36) / 0.59) * 96) | 0;
        rect(0, y - 5, 128, 5, 72);
        rect(0, y, 128, 2, 196);
        return;
      }
      for (let n = 0; n < lines.length && t >= 0.95 + n * 0.5; n++) {
        let x = 6;
        for (const ch of lines[n]) {
          const g = glyphs[ch];
          if (g)
            for (let j = 0; j < 5; j++)
              for (let i = 0; i < 3; i++) if ((g[j] >> (2 - i)) & 1) rect(x + i * 2, 6 + n * 13 + j * 2, 2, 2, 214);
          x += 7;
        }
        // The cursor rests after the newest line.
        const newest = n === lines.length - 1 || t < 0.95 + (n + 1) * 0.5;
        if (newest && (t * 3) % 1 < 0.6) rect(x, 6 + n * 13, 4, 10, 214);
      }
      rect(8, 79, 112, 11, 128);
      rect(10, 81, 108, 7, 28);
      rect(10, 81, (108 * min(1, (t - 0.95) / 3.25)) | 0, 7, 222);
    } else if (t < 4.85) {
      // Degauss: bands run down the glass and die away.
      const a = (4.85 - t) / 0.55;
      for (let y = 0; y < 96; y++) rect(0, y, 128, 1, (58 + 130 * a * max(0, sin(y * 0.3 - t * 38))) | 0);
    } else face.fill(58);
  }
  function warmup(now) {
    const t = max(0, (now - boot) * 0.001);
    if (t >= 5) return rise(now);
    paint(t);
    zbuf = null;
    // Lock monitor angle straight-on & fixed throughout the entire 5s boot sequence.
    renderPose(0, 0, 0, 0);
    last = now;
    if (t < 0.9) {
      still = pixels.slice();
      smoke((now - start) * 0.001, 1 - t / 0.9);
      still = null;
    }
    ctx.putImageData(frame, 0, 0);
    schedule();
  }
  function rise(now) {
    face.set(faceArt);
    glass.set(glassArt);
    faceDirty = false;
    boot = null;
    burnt = false;
    still = start = burst = undefined;
    yaw = targetYaw = 0;
    pitch = targetPitch = 0;
    roll = targetRoll = 0;
    // Awake: returns to forward rhythm if mouse is outside, or snaps straight to cursor.
    if (away) {
      awayAt = now;
      rhythmMix = 0;
      targetYaw = targetPitch = targetRoll = 0;
    } else pointer = seen;
    left.vr = right.vr = 8;
    left.vp = right.vp = -2.4;
    active = true;
    last = 0;
    tick(now);
  }

  function powercut(now) {
    cutAt ||= now;
    const t = (now - cutAt) * 0.001;
    const dt = last ? min(0.05, (now - last) * 0.001) : 1 / 60;
    last = now;
    glass.fill(0xff1e1d1c, 0, 27);
    face.fill(22);
    // Clean CRT power-cut phosphor collapse (horizontal line -> bright dot -> off).
    if (cutLit && t < 0.16) {
      if (t < 0.09) {
        const band = max(1, ceil(38 * (1 - t / 0.09) ** 2));
        rect(0, 48 - band, 128, band * 2, 246);
      } else {
        const halfW = max(1, ceil(56 * (1 - (t - 0.09) / 0.07) ** 2));
        rect(64 - halfW, 47, halfW * 2, 2, 248);
      }
    }
    const u = max(0, min(1, t / 0.44));
    cutEase = u * u * (3 - 2 * u);
    const shudder = t < 0.28 ? 0.04 * sin(36 * t) * exp(-12 * t) : 0;
    const targetDeadRoll = cutYaw < 0 ? 0.035 : -0.035;
    const moving = renderPose(
      cutYaw,
      cutPitch + (0.42 - cutPitch) * cutEase + shudder * 0.35,
      cutRoll + (targetDeadRoll - cutRoll) * cutEase + shudder,
      t < 0.48 ? dt : 0,
    );
    if (t < 0.48 || moving) schedule();
    else {
      active = false;
      last = 0;
    }
  }

  function tick(now) {
    queued = false;
    if (unplugged) return powercut(now);
    if (boot !== null) return warmup(now);
    if (burnt) return blowout(now);
    // Coalesce pointer events into at most one layout read per animation frame.
    if (pointer) {
      const rect = canvas.getBoundingClientRect();
      const dx = pointer.clientX - rect.left - rect.width / 2;
      const dy = pointer.clientY - rect.top - rect.height / 2;
      const dz = max(260, min(innerWidth, innerHeight) * 0.52);
      targetYaw = max(-0.88, min(0.88, atan2(dx, dz)));
      targetPitch = max(-0.5, min(0.5, atan2(dy, hypot(dx, dz))));
      targetRoll = -targetYaw * targetPitch * 0.14;
      pointer = null;
    }
    const dt = last ? min(0.05, (now - last) * 0.001) : 1 / 60;
    if (away) {
      rhythmMix = min(1, rhythmMix + dt * 2.8);
      // Face forward and groove rhythmically with 3D head tilt (roll), nod (pitch), and slight yaw sway.
      const beat = ((now - awayAt) * 0.001 * Math.PI * 2) / 1.04; // ~115 BPM groove cycle
      const s = sin(beat);
      targetYaw = sin(beat + 0.35) * 0.12 * rhythmMix;
      targetPitch = (0.015 - abs(s) * 0.075 + cos(beat * 2) * 0.042) * rhythmMix;
      targetRoll = s * 0.155 * rhythmMix;
    } else {
      rhythmMix = max(0, rhythmMix - dt * 6);
    }
    const k = 1 - exp((away ? -6.5 : -11) * dt);
    yaw += (targetYaw - yaw) * k;
    pitch += (targetPitch - pitch) * k;
    roll += (targetRoll - roll) * k;

    // Physical power-cord tension torque: rear-bottom port gets yanked toward the hole,
    // visibly tilting & turning the monitor proportionally to cord pull tension.
    const pk = 1 - exp(-14 * dt);
    const gPullYaw = -pullDx * 0.46 * pullTension;
    const gPullPitch = -pullDy * 0.36 * pullTension;
    const gPullRoll = -pullDx * 0.32 * pullTension;
    pullYaw += (gPullYaw - pullYaw) * pk;
    pullPitch += (gPullPitch - pullPitch) * pk;
    pullRoll += (gPullRoll - pullRoll) * pk;

    const jRoll = shiver ? (Math.random() - 0.5) * 0.1 * shiver : 0;
    const jPitch = shiver ? (Math.random() - 0.5) * 0.065 * shiver : 0;
    if (shiver) {
      left.vr += (Math.random() - 0.5) * 2.6 * shiver;
      right.vr += (Math.random() - 0.5) * 2.6 * shiver;
    }

    // Escalating CRT crackling RF static ("치직 치지직") + progressive crimson danger screen tint!
    if (shiver > 0.01 || strainProg > 0.01) {
      faceDirty = true;
      face.set(faceArt);
      const p = max(0.08, strainProg);
      const pulse = 0.5 + 0.5 * sin(now * 0.036);
      const burst = Math.random() < 0.28 + p * 0.48;
      // Horizontal sync-tear & RF snow bands across the 128×96 CRT face.
      const bands = 2 + ((p * 6 + (burst ? 4 : 0)) | 0);
      for (let b = 0; b < bands; b++) {
        const y0 = (Math.random() * 94) | 0;
        const bh = 1 + ((Math.random() * (2 + p * 5)) | 0);
        const shift = ((Math.random() - 0.5) * (8 + p * 28)) | 0;
        const crackle = Math.random() < 0.45 + p * 0.35;
        for (let row = y0; row < min(96, y0 + bh); row++) {
          const base = row * 128;
          if (crackle) {
            for (let col = 0; col < 128; col++) {
              const r = Math.random();
              if (r < 0.35 + p * 0.5) face[base + col] = r < 0.18 + p * 0.25 ? 248 : 34;
            }
          } else if (shift) {
            for (let col = 0; col < 128; col++) {
              const src = (col + shift + 128) & 127;
              face[base + col] = faceArt[base + src];
            }
          }
        }
      }
      // Fine crackling static flecks across the glass.
      const flecks = (80 + p * 680) | 0;
      for (let f = 0; f < flecks; f++) {
        const idx = (Math.random() * face.length) | 0;
        face[idx] = Math.random() > 0.42 ? 250 : 28;
      }
      // Progressively redden the CRT screen phosphor LUT as snap approaches.
      const red = min(1, 0.14 + p * 0.8 + pulse * 0.08 * p);
      for (let i = 0; i < 256; i++) {
        const orig = glassArt[i];
        const r0 = orig & 255,
          g0 = (orig >>> 8) & 255,
          b0 = (orig >>> 16) & 255;
        const rn = min(255, (r0 + red * (252 - r0) * 0.66) | 0);
        const gn = max(0, (g0 * (1 - red * 0.72)) | 0);
        const bn = max(0, (b0 * (1 - red * 0.8)) | 0);
        glass[i] = 0xff000000 | (bn << 16) | (gn << 8) | rn;
      }
    } else if (faceDirty) {
      face.set(faceArt);
      glass.set(glassArt);
      faceDirty = false;
    }

    const lookScale = 1 - pullTension * 0.42;
    const finalYaw = yaw * lookScale + pullYaw;
    const finalPitch = pitch * lookScale + pullPitch + jPitch;
    const finalRoll = roll * lookScale + pullRoll + jRoll;
    const pullSettling = abs(pullYaw - gPullYaw) + abs(pullPitch - gPullPitch) + abs(pullRoll - gPullRoll) > 0.0008;
    active =
      renderPose(finalYaw, finalPitch, finalRoll, dt) ||
      away ||
      shiver > 0.01 ||
      strainProg > 0.01 ||
      pullSettling ||
      abs(targetYaw - yaw) + abs(targetPitch - pitch) + abs(targetRoll - roll) > 0.0008;
    if (!active) renderPose((yaw = targetYaw), (pitch = targetPitch), (roll = targetRoll), 0);
    last = active ? now : 0;
    if (active) schedule();
  }

  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(tick);
  }

  function aim(event) {
    const leaving = event.type === 'mouseleave';
    if (leaving && !away) {
      awayAt = performance.now();
      rhythmMix = 0;
    }
    away = leaving;
    seen = away ? null : event;
    if (unplugged || burnt) return;
    pointer = seen;
    if (away) {
      targetYaw = 0;
      targetPitch = 0;
      targetRoll = 0;
    }
    wake();
  }

  function wake() {
    if (!active) {
      active = true;
      schedule();
    }
  }

  canvas.kick = (off) => {
    if (unplugged || burnt) return;
    if (faceDirty) {
      face.set(faceArt);
      glass.set(glassArt);
      faceDirty = false;
    }
    burnt = off;
    if (off) {
      pointer = null;
      shiver = strainProg = 0;
    }
    left.vr = right.vr = off ? 9 : 6;
    left.vp = right.vp = off ? -3 : 1.5;
    wake();
  };

  canvas.revive = () => {
    if (unplugged || !burnt || boot !== null) return;
    clearTimeout(timer);
    glass.set(glassArt);
    boot = performance.now();
    last = 0;
    schedule();
  };

  canvas.unplug = () => {
    if (unplugged) return;
    // Only flash the phosphor collapse if the tube was actually powered/lit.
    cutLit = !burnt || boot !== null || !still;
    unplugged = true;
    shiver = strainProg = 0;
    pullDx = pullDy = pullTension = pullYaw = pullPitch = pullRoll = 0;
    faceDirty = false;
    glass.set(glassArt);
    burnt = false;
    boot = null;
    pointer = null;
    zbuf = null;
    clearTimeout(timer);
    still = start = burst = undefined;
    cutYaw = curYaw;
    cutPitch = curPitch;
    cutRoll = curRoll;
    cutAt = 0;
    cutEase = cutLit ? 0 : 1;
    // Gentle limp sag impulse rather than an energetic overload kick.
    left.vr *= 0.25;
    right.vr *= 0.25;
    left.vp = right.vp = 0.8;
    last = 0;
    active = true;
    schedule();
  };

  // Rapid shiver/tremble + CRT RF crackle static + progressive crimson reddening during cord strain.
  canvas.tremble = (level, prog = 0) => {
    shiver = unplugged || burnt ? 0 : max(0, min(1, level || 0));
    strainProg = unplugged || burnt ? 0 : max(0, min(1, prog || 0));
    if (shiver > 0 || strainProg > 0 || faceDirty) wake();
  };

  // Physical cord-tension torque vector (dx, dy pointing from monitor toward hole; tension 0..1).
  canvas.cordPull = (dx, dy, tension) => {
    if (unplugged || burnt) return;
    pullDx = dx || 0;
    pullDy = dy || 0;
    pullTension = max(0, min(1, tension || 0));
    if (pullTension > 0.005 || abs(pullYaw) + abs(pullPitch) + abs(pullRoll) > 0.001) wake();
  };

  // Dragged about, the floating plates lag behind the case and swing back.
  canvas.sway = (dx, dy) => {
    if (unplugged || burnt) return;
    const flare = max(0, dy) * 10;
    left.vr = max(-3, min(5, left.vr + dx * 16 + flare));
    right.vr = max(-3, min(5, right.vr - dx * 16 + flare));
    wake();
  };

  renderPose(yaw, pitch, roll, 0);
  canvas.dataset.ready = '1';
  canvas.closest('.stage')?.classList.add('ready');
  window.addEventListener('pointermove', aim, { passive: true });
  window.addEventListener('pointerdown', aim, { passive: true });
  document.addEventListener('mouseleave', aim);
})();
