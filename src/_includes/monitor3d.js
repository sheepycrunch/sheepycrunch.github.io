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

  // Shared physical NTSC VHS pass for #monitor3d so the foreground CRT shares the
  // exact same MTF, chroma lag and live 29.97fps grain as the backdrop & toy_backrooms.
  const vhsOut = ctx.createImageData(320, 240);
  const vhsOutU32 = new Uint32Array(vhsOut.data.buffer);
  const rawSaved = new Uint32Array(320 * 240);
  let hasRaw = false;
  let mVhs = null,
    mVhsPtr = 0,
    mVhsFrame = ((Date.now() & 0xffff) ^ 0x3344) >>> 0,
    vhsRaf = 0,
    vhsLast = 0;
  const rootEl = document.documentElement;

  function flushVhs() {
    if (!hasRaw) return;
    if (mVhs && mVhsPtr) {
      const dark = rootEl.dataset.mode === 'dark';
      const fallback = dark ? 0xff9a9694 : 0xffe4e6e8;
      const memU32 = new Uint32Array(mVhs.memory.buffer, mVhsPtr, 320 * 240);
      // Extend each row's nearest opaque CRT edge pixel outward into transparent space so
      // the horizontal VHS FIR never bleeds a foreign background hue onto the white wings/bezel.
      for (let row = 0; row < 240; row++) {
        const base = row * 320;
        let first = -1,
          last = -1;
        for (let x = 0; x < 320; x++) {
          if (rawSaved[base + x] >>> 24) {
            if (first < 0) first = x;
            last = x;
          }
        }
        if (first < 0) {
          memU32.fill(fallback, base, base + 320);
          continue;
        }
        const leftEdge = rawSaved[base + first];
        const rightEdge = rawSaved[base + last];
        memU32.fill(leftEdge, base, base + first);
        let hold = leftEdge;
        for (let x = first; x <= last; x++) {
          const p = rawSaved[base + x];
          if (p >>> 24) {
            hold = p;
            memU32[base + x] = p;
          } else {
            memU32[base + x] = hold;
          }
        }
        memU32.fill(rightEdge, base + last + 1, base + 320);
      }
      mVhs.vhs_apply_rgba(320, 240, mVhsFrame++, 1001 / 30000);
      const outU32 = new Uint32Array(mVhs.memory.buffer, mVhsPtr, 320 * 240);
      for (let i = 0; i < 76800; i++) {
        const a = rawSaved[i] & 0xff000000;
        vhsOutU32[i] = a ? (outU32[i] & 0x00ffffff) | a : 0;
      }
      ctx.putImageData(vhsOut, 0, 0);
    } else {
      ctx.putImageData(frame, 0, 0);
    }
  }

  function present() {
    rawSaved.set(pixels);
    hasRaw = true;
    flushVhs();
  }

  function vhsLoop(now) {
    vhsRaf = 0;
    if (document.hidden || !inView || !mVhs) return;
    vhsRaf = requestAnimationFrame(vhsLoop);
    if (now - vhsLast < 33.3) return;
    vhsLast = now;
    if (!queued && hasRaw) flushVhs();
  }

  function kickVhsLoop() {
    if (!vhsRaf && mVhs && inView && !document.hidden) {
      vhsLast = 0;
      vhsRaf = requestAnimationFrame(vhsLoop);
    }
  }

  window.__vhsModPromise ||= fetch('/wasm/vhs_post.wasm')
    .then((r) => (r.ok ? r.arrayBuffer() : null))
    .then((buf) => (buf ? WebAssembly.compile(buf) : null))
    .catch(() => null);
  window.__vhsModPromise
    .then((mod) => (mod ? WebAssembly.instantiate(mod, {}) : null))
    .then((inst) => {
      if (!inst) return;
      mVhs = inst.exports;
      mVhsPtr = mVhs.vhs_prepare(320, 240, 1, 0x4d33_4401); // Preset::VhsSp (1)
      mVhs.vhs_set_effects(239); // All physical stages except head-switch (backdrop owns screen bottom)
      if (hasRaw) flushVhs();
      kickVhsLoop();
    })
    .catch(() => {});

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
      const first = max(0, ceil(y[l] - 0.5)),
        end = min(240, ceil(y[h] - 0.5));
      firstRow = min(firstRow, first);
      stop = max(stop, end);
      const slope = (x[h] - x[l]) / (y[h] - y[l]);
      for (let row = first; row < end; row++)
        edge[dir + row] = max(0, min(320, x[l] + 0.5 + (row + 0.5 - y[l]) * slope));
    }
    for (let row = firstRow; row < stop; row++) {
      const first = edge[row],
        right = edge[row + 240];
      if (first >= right) continue;
      const end = 320 * row + right;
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
      if (mat === 1 && faceColor) {
        const sy = scanBarY;
        for (; i < end; i++, depth += zx, u += tx, v += sx) {
          const inv = 1 / depth;
          const ix = max(0, min(63, (u * inv * 0.5039) | 0));
          const iy = max(0, min(47, (v * inv * 0.5052) | 0));
          let c = faceColor[(iy << 6) + ix];
          if (sy >= 0) {
            const dy = sy - iy;
            if (dy >= 0 && dy < 4) {
              const boost = dy < 1.25 ? 175 : 58;
              const r = min(255, (c & 255) + boost);
              const g = min(255, ((c >> 8) & 255) + boost);
              const b = min(255, ((c >> 16) & 255) + boost);
              c = 0xff000000 | r | (g << 8) | (b << 16);
            }
          }
          pixels[i] = c;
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
  function blade(p, side, ax, ay, az, cy, sy, pitch, dt, mat) {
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
    const roll = Math.PI / 30 + p.roll - (unplugged && !mat ? 0.045 * cutEase : 0),
      sweep = p.pitch - 0.06 - (mat ? 0 : pitch * 0.48);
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
      if (mat) {
        const ly = -v * cp + thickness * sp;
        project(
          36 + i,
          ax + mat[0] * u + mat[1] * ly + mat[2] * w,
          ay + mat[3] * u + mat[4] * ly + mat[5] * w,
          az + mat[6] * u + mat[7] * ly + mat[8] * w,
        );
      } else {
        project(36 + i, ax + cy * u + sy * w, ay - v * cp + thickness * sp, az - sy * u + cy * w);
      }
    }
    draw(plate);
    return max(abs(p.roll), abs(p.pitch), abs(p.vr), abs(p.vp));
  }

  // Where the power cable leaves the rear cap, in canvas pixels.
  const port = (canvas.port = { x: 160, y: 190, rear: false });
  let curYaw = -0.55,
    curPitch = -0.09,
    curRoll = 0;
  const curMat = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);

  function renderMatrix(xx, xy, xz, yx, yy, yz, zx, zy, zz, dt = 1 / 60, rigidBlades = false, yawRef = 0, pitchRef = 0) {
    curMat[0] = xx; curMat[1] = xy; curMat[2] = xz;
    curMat[3] = yx; curMat[4] = yy; curMat[5] = yz;
    curMat[6] = zx; curMat[7] = zy; curMat[8] = zz;
    for (let i = 0, j = 0; i < (burnt ? 36 : 32); i++, j += 3) {
      const a = point[j],
        b = point[j + 1],
        c = point[j + 2];
      project(i, xx * a + xy * b + xz * c, yx * a + yy * b + yz * c, zx * a + zy * b + zz * c);
    }

    // Exact separating-plane painter's sort valid for ANY 3D rotation matrix in SO(3).
    pixels.fill(0);
    if (zbuf) zbuf.fill(0);
    const below = 4.45 * zy < -0.64,
      behind = 4.45 * zz < -0.22;
    const lag = yawRef - 0.15 * sin(yawRef),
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
          motion = max(
            motion,
            blade(side < 0 ? left : right, side, a, b, c, bladeCos, bladeSin, pitchRef, dt, rigidBlades ? curMat : null),
          );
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
    if (!burnt && !silentOffscreen) present();
    if (!silentOffscreen) canvas.onpose?.();
    return motion > 0.002;
  }

  let silentOffscreen = false;
  const deadFrameOut = new Uint32Array(320 * 240);
  canvas.getPose = () => ({ yaw: curYaw, pitch: curPitch, roll: curRoll });
  canvas.getTumble = () =>
    tumble
      ? { q: tumble.q.slice(), ax: tumble.ax, ay: tumble.ay, az: tumble.az, omega: tumble.lastOmega || 0.34 }
      : { q: eulerToQuat(curYaw, curPitch, curRoll), ax: -0.25, ay: 0.82, az: 0.51, omega: 0.34 };
  canvas.renderDeadQuat = (qw, qx, qy, qz) => {
    const prevFace = face.slice();
    const prevFaceColor = faceColor;
    const prevGlass = glass.slice();
    const prevUnplugged = unplugged;
    const prevCutEase = cutEase;
    silentOffscreen = true;
    faceColor = null;
    unplugged = true;
    cutEase = 1;
    glass.fill(0xff1e1d1c, 0, 27);
    face.fill(22);
    const xx = 1 - 2 * (qy * qy + qz * qz),
      xy = 2 * (qx * qy - qw * qz),
      xz = 2 * (qx * qz + qw * qy);
    const yx = 2 * (qx * qy + qw * qz),
      yy = 1 - 2 * (qx * qx + qz * qz),
      yz = 2 * (qy * qz - qw * qx);
    const zx = 2 * (qx * qz - qw * qy),
      zy = 2 * (qy * qz + qw * qx),
      zz = 1 - 2 * (qx * qx + qy * qy);
    renderMatrix(xx, xy, xz, yx, yy, yz, zx, zy, zz, 0, true);
    deadFrameOut.set(pixels);
    face.set(prevFace);
    faceColor = prevFaceColor;
    glass.set(prevGlass);
    unplugged = prevUnplugged;
    cutEase = prevCutEase;
    silentOffscreen = false;
    return deadFrameOut;
  };
  canvas.renderDeadFrame = (dyaw, dpitch, droll) => {
    const q = eulerToQuat(dyaw, dpitch, droll);
    return canvas.renderDeadQuat(q[0], q[1], q[2], q[3]);
  };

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
    return renderMatrix(
      cy * cr + sy * (sp * sr),
      -cy * sr + sy * (sp * cr),
      sy * cp,
      cp * sr,
      cp * cr,
      -sp,
      -sy * cr + cy * (sp * sr),
      sy * sr + cy * (sp * cr),
      cy * cp,
      dt,
      false,
      yaw,
      pitch,
    );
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
    tumble = null,
    boot = null,
    bootYaw = 0,
    bootPitch = 0,
    bootRoll = 0,
    reviveGrooveAt = 0,
    reviveGrooveUntil = 0,
    wasRevivingGroove = false,
    timer,
    start,
    still,
    burst;

  // Exact unit quaternion helpers for gimbal-lock-free 3D rigid-body tumbling.
  const qMul = (a, b) => [
    a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
    a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
    a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
    a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
  ];
  function eulerToQuat(yaw, pitch, roll) {
    const qy = [cos(yaw * 0.5), 0, sin(yaw * 0.5), 0];
    const qx = [cos(pitch * 0.5), sin(pitch * 0.5), 0, 0];
    const qz = [cos(roll * 0.5), 0, 0, sin(roll * 0.5)];
    return qMul(qMul(qy, qx), qz);
  }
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
    present();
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

  // Revival: full-screen white CRT power-on flash (0..0.38s), then 64 progressive-thickness
  // low-res (64×48) heart-pareidolia landscape frames at 40 ms each (0.38..2.94s = 2.56s)
  // with the descending white CRT scanline overlaid on top, followed by degauss (2.94..3.48s).
  let faceColor = null;
  let scanBarY = -99;
  let bootFrames = null;
  let bootLoading = false;
  const bootFallback = new Uint32Array(64 * 48);

  function loadBootAtlas() {
    if (bootFrames || bootLoading) return;
    bootLoading = true;
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const oc = document.createElement('canvas');
        oc.width = 512;
        oc.height = 384;
        const octx = oc.getContext('2d', { willReadFrequently: true });
        octx.imageSmoothingEnabled = false;
        octx.drawImage(img, 0, 0, 512, 384);
        const raw = octx.getImageData(0, 0, 512, 384).data;
        const frames = new Array(64);
        for (let idx = 0; idx < 64; idx++) {
          const buf = new Uint32Array(64 * 48);
          const ox = (idx & 7) * 64;
          const oy = (idx >> 3) * 48;
          for (let py = 0; py < 48; py++) {
            const scan = py & 1 ? 0.91 : 1.0;
            const ny = (py - 23.5) / 24;
            const rowOff = ((oy + py) * 512 + ox) * 4;
            for (let px = 0; px < 64; px++) {
              const nx = (px - 31.5) / 32;
              const vig = scan * (1 - 0.08 * (nx * nx + ny * ny));
              const p = rowOff + px * 4;
              const r = min(255, (raw[p] * vig) | 0);
              const g = min(255, (raw[p + 1] * vig) | 0);
              const b = min(255, (raw[p + 2] * vig) | 0);
              buf[(py << 6) + px] = 0xff000000 | r | (g << 8) | (b << 16);
            }
          }
          frames[idx] = buf;
        }
        bootFrames = frames;
      } catch {}
    };
    img.onerror = () => {
      bootLoading = false;
    };
    img.src = '/images/boot-hearts.webp';
  }
  if (document.readyState === 'complete') loadBootAtlas();
  else addEventListener('load', loadBootAtlas, { once: true });

  function fillFallbackHeart(idx) {
    const h = (idx * 137.508) % 360;
    const rad = (h * Math.PI) / 180;
    const r = (155 + 95 * cos(rad)) | 0;
    const g = (155 + 95 * cos(rad - 2.094)) | 0;
    const b = (155 + 95 * cos(rad + 2.094)) | 0;
    const fg = 0xff000000 | r | (g << 8) | (b << 16);
    const bg = 0xff000000 | ((r * 0.14) | 0) | (((g * 0.14) | 0) << 8) | (((b * 0.14) | 0) << 16);
    for (let py = 0; py < 48; py++) {
      const ny = -(py - 25.5) / 17.5;
      for (let px = 0; px < 64; px++) {
        const nx = (px - 32) / 19.5;
        const a = nx * nx + ny * ny - 1;
        bootFallback[(py << 6) + px] = a * a * a - nx * nx * ny * ny * ny <= 0 ? fg : bg;
      }
    }
    return bootFallback;
  }

  function rect(left, top, w, h, v) {
    for (let j = max(0, top); j < min(96, top + h); j++)
      face.fill(v, j * 128 + max(0, left), j * 128 + min(128, left + w));
  }
  function paint(t) {
    faceColor = null;
    scanBarY = -99;
    face.fill(24);
    if (t < 0.38) {
      // Dot -> horizontal line -> expands vertically to fill 100% of the CRT screen bright white (zero bottom gap).
      if (t < 0.14) {
        const w = min(64, max(1, (1 + (t / 0.14) * 63) | 0));
        rect(64 - w, 47, w * 2, 2, 250);
      } else if (t < 0.3) {
        const u = (t - 0.14) / 0.16;
        const h = min(48, max(1, ceil(u * 48)));
        rect(0, 48 - h, 128, h * 2, 250);
      } else {
        // Hold full-screen white edge-to-edge (all 128×96 pixels filled, no bottom gap) before entering frame 0.
        const fade = (t - 0.3) / 0.08;
        face.fill((250 - fade * 26) | 0);
      }
    } else if (t < 2.94) {
      // 64 progressive-thickness heart-silhouette landscapes, 40 ms/frame (2.56 s total),
      // with the descending white CRT scanline bar drawn directly on top of the images.
      const mt = t - 0.38;
      const idx = min(63, (mt / 0.04) | 0);
      faceColor = bootFrames ? bootFrames[idx] : fillFallbackHeart(idx);
      scanBarY = ((mt / 0.64) % 1) * 48;
    } else if (t < 3.48) {
      // Degauss: bands run down the glass and die away.
      const a = (3.48 - t) / 0.54;
      for (let y = 0; y < 96; y++) rect(0, y, 128, 1, (58 + 130 * a * max(0, sin(y * 0.3 - t * 38))) | 0);
    } else face.fill(58);
  }
  function warmup(now) {
    const t = max(0, (now - boot) * 0.001);
    if (t >= 3.6) return rise(now);
    paint(t);
    zbuf = null;
    // Keep the monitor's existing dead angle fixed throughout boot (no snap to straight-on).
    renderPose(bootYaw, bootPitch, bootRoll, 0);
    last = now;
    if (t < 0.8) {
      still = pixels.slice();
      smoke((now - start) * 0.001, 1 - t / 0.8);
      still = null;
    }
    present();
    schedule();
  }
  function rise(now) {
    faceColor = null;
    scanBarY = -99;
    face.set(faceArt);
    glass.set(glassArt);
    faceDirty = false;
    boot = null;
    burnt = false;
    still = start = burst = undefined;
    // Preserve current angle instead of snapping straight-on, and groove rhythmically
    // without following the mouse during the 3s revival speech.
    yaw = targetYaw = bootYaw;
    pitch = targetPitch = bootPitch;
    roll = targetRoll = bootRoll;
    pointer = null;
    reviveGrooveAt = now;
    reviveGrooveUntil = now + 3000;
    wasRevivingGroove = true;
    rhythmMix = 0;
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
    if (tumble) {
      const tt = max(0, (now - tumble.t0) * 0.001);
      // Starts at 2.0× base angular velocity at snap, smoothly easing to 1.0× over 0.5s!
      const u = min(1, tt / 0.5);
      const speedMul = 1 + (1 - u) * (1 - u);
      if (tumble.inWater) tumble.waterDrag *= exp(-2.2 * dt);
      const omega = tumble.baseSpeed * speedMul * tumble.waterDrag;
      const half = 0.5 * omega * dt;
      const sh = sin(half),
        ch = cos(half);
      const q = qMul([ch, tumble.ax * sh, tumble.ay * sh, tumble.az * sh], tumble.q);
      const invL = 1 / (sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]) || 1);
      tumble.q = [q[0] * invL, q[1] * invL, q[2] * invL, q[3] * invL];
      const [qw, qx, qy, qz] = tumble.q;
      const xx = 1 - 2 * (qy * qy + qz * qz),
        xy = 2 * (qx * qy - qw * qz),
        xz = 2 * (qx * qz + qw * qy);
      const yx = 2 * (qx * qy + qw * qz),
        yy = 1 - 2 * (qx * qx + qz * qz),
        yz = 2 * (qy * qz - qw * qx);
      const zx = 2 * (qx * qz - qw * qy),
        zy = 2 * (qy * qz + qw * qx),
        zz = 1 - 2 * (qx * qx + qy * qy);
      renderMatrix(xx, xy, xz, yx, yy, yz, zx, zy, zz, dt, true);
      tumble.lastOmega = omega;
      tumble.lastMul = speedMul;
      if (port.rear) tumble.sawRear = true;
      canvas.tumbleState = {
        active: true,
        t: tt,
        speedMul,
        omega,
        axis: [tumble.ax, tumble.ay, tumble.az],
        sawRear: tumble.sawRear,
      };
      if (tumble.running) schedule();
      else {
        active = false;
        last = 0;
      }
      return;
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
    const revivingGroove = now < reviveGrooveUntil;
    if (revivingGroove) {
      pointer = null;
    } else if (wasRevivingGroove) {
      wasRevivingGroove = false;
      if (away) {
        awayAt = now;
      } else if (seen) {
        pointer = seen;
      }
    }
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
    if (revivingGroove) {
      rhythmMix = min(1, rhythmMix + dt * 4.2);
      // Groove rhythmically around current heading without following the cursor during revival speech!
      const beat = ((now - reviveGrooveAt) * 0.001 * Math.PI * 2) / 0.86;
      const s = sin(beat);
      targetYaw = bootYaw + sin(beat + 0.35) * 0.14 * rhythmMix;
      targetPitch = (0.01 - abs(s) * 0.095 + cos(beat * 2) * 0.048) * rhythmMix;
      targetRoll = s * 0.185 * rhythmMix;
    } else if (away) {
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
    const k = 1 - exp((revivingGroove || away ? -6.5 : -11) * dt);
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

    // Escalating CRT crackling RF static ("치직 치지직") on the face (NO red tint!).
    if (shiver > 0.01 || strainProg > 0.01) {
      faceDirty = true;
      face.set(faceArt);
      const p = max(0.08, strainProg);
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
    } else if (faceDirty) {
      face.set(faceArt);
      faceDirty = false;
    }

    const lookScale = 1 - pullTension * 0.42;
    const finalYaw = yaw * lookScale + pullYaw;
    const finalPitch = pitch * lookScale + pullPitch + jPitch;
    const finalRoll = roll * lookScale + pullRoll + jRoll;
    const pullSettling = abs(pullYaw - gPullYaw) + abs(pullPitch - gPullPitch) + abs(pullRoll - gPullRoll) > 0.0008;
    active =
      renderPose(finalYaw, finalPitch, finalRoll, dt) ||
      revivingGroove ||
      away ||
      shiver > 0.01 ||
      strainProg > 0.01 ||
      pullSettling ||
      abs(targetYaw - yaw) + abs(targetPitch - pitch) + abs(targetRoll - roll) > 0.0008;
    if (!active) {
      yaw = targetYaw;
      pitch = targetPitch;
      roll = targetRoll;
      pullYaw = gPullYaw;
      pullPitch = gPullPitch;
      pullRoll = gPullRoll;
      renderPose(yaw * lookScale + pullYaw, pitch * lookScale + pullPitch, roll * lookScale + pullRoll, 0);
    }
    last = active ? now : 0;
    if (active) schedule();
  }

  let inView = true;

  function schedule() {
    if (queued) return;
    if (document.hidden || (!inView && !tumble?.running)) {
      last = 0;
      return;
    }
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
    loadBootAtlas();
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
    loadBootAtlas();
    clearTimeout(timer);
    glass.set(glassArt);
    bootYaw = curYaw;
    bootPitch = curPitch;
    bootRoll = curRoll;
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
    faceColor = null;
    scanBarY = -99;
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

  // True 3D rigid-body tumble launched by cord-snap torque: tau = r_port(world) × F_snap.
  // Starts at 2.0× baseSpeed at snap and smoothly decelerates to 1.0× over 0.5s.
  canvas.startTumble = (fx, fy, fz, baseSpeed = 10.5) => {
    const q0 = eulerToQuat(curYaw, curPitch, curRoll);
    // Lever arm from CRT CoM (0, -0.05, -0.10) to rear bottom-right power port (-0.44, -0.48, -1.08) in world space.
    const rx0 = -0.44,
      ry0 = -0.43,
      rz0 = -0.98;
    const rwx = curMat[0] * rx0 + curMat[1] * ry0 + curMat[2] * rz0;
    const rwy = curMat[3] * rx0 + curMat[4] * ry0 + curMat[5] * rz0;
    const rwz = curMat[6] * rx0 + curMat[7] * ry0 + curMat[8] * rz0;
    // Exact 3D cross-product torque tau = r_world × F_snap, weighted by CRT principal inertia.
    let tx = (rwy * fz - rwz * fy) / 1.0;
    let ty = (rwz * fx - rwx * fz) / 1.05;
    let tz = (rwx * fy - rwy * fx) / 0.92;
    let tl = length(tx, ty, tz);
    if (tl < 0.05) {
      tx = -0.35;
      ty = fx >= 0 ? -0.82 : 0.82;
      tz = fx >= 0 ? 0.45 : -0.45;
      tl = length(tx, ty, tz);
    }
    tumble = {
      q: q0,
      ax: tx / tl,
      ay: ty / tl,
      az: tz / tl,
      baseSpeed,
      t0: performance.now(),
      inWater: false,
      waterDrag: 1,
      running: true,
      sawRear: !!port.rear,
      lastOmega: baseSpeed * 2,
      lastMul: 2,
    };
    canvas.tumbleState = {
      active: true,
      t: 0,
      speedMul: 2,
      omega: baseSpeed * 2,
      axis: [tumble.ax, tumble.ay, tumble.az],
      sawRear: tumble.sawRear,
    };
    last = 0;
    active = true;
    schedule();
  };
  canvas.setWaterDrag = (inWater) => {
    if (tumble) tumble.inWater = !!inWater;
  };
  canvas.stopTumble = () => {
    if (tumble) tumble.running = false;
  };

  // Rapid shiver/tremble + CRT RF crackle static during cord strain.
  canvas.tremble = (level, prog = 0) => {
    shiver = unplugged || burnt ? 0 : max(0, min(1, level || 0));
    strainProg = unplugged || burnt ? 0 : max(0, min(1, prog || 0));
    if (shiver > 0 || strainProg > 0 || faceDirty) wake();
  };

  // Physical cord-tension torque vector (dx, dy pointing from monitor toward hole; tension 0..1).
  canvas.cordPull = (dx, dy, tension) => {
    if (unplugged || burnt) return;
    const nextDx = dx || 0;
    const nextDy = dy || 0;
    const nextT = max(0, min(1, tension || 0));
    if (
      abs(nextDx - pullDx) < 0.0005 &&
      abs(nextDy - pullDy) < 0.0005 &&
      abs(nextT - pullTension) < 0.0005 &&
      nextT < 0.005 &&
      abs(pullYaw) + abs(pullPitch) + abs(pullRoll) < 0.001
    ) {
      return;
    }
    pullDx = nextDx;
    pullDy = nextDy;
    pullTension = nextT;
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
  const syncVis = () => {
    if (document.hidden || (!inView && !tumble?.running)) {
      last = 0;
      if (vhsRaf) {
        cancelAnimationFrame(vhsRaf);
        vhsRaf = 0;
      }
      return;
    }
    if (inView) kickVhsLoop();
    if (active || away || pointer || tumble?.running || boot !== null || shiver > 0.01 || strainProg > 0.01) {
      schedule();
    }
  };
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? true;
      syncVis();
    }).observe(canvas);
  }
  document.addEventListener('visibilitychange', syncVis);
  window.addEventListener('pointermove', aim, { passive: true });
  window.addEventListener('pointerdown', aim, { passive: true });
  document.addEventListener('mouseleave', aim);
})();
