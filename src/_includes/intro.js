// Animated color-tinted real analog CRT TV static / RF snow (100% CPU, ~28fps).
// Ethereal palette: luminous sky-blue / pearl snow with subtle drifting lilac-cyan
// chroma bands and horizontal RF analog snow smearing.
(() => {
  const canvas = document.getElementById('signal');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { sin, exp, max, min, round } = Math;
  const dark = document.documentElement.dataset.mode === 'dark';
  const vw = max(1, innerWidth),
    vh = max(1, innerHeight);
  // Square chunky RF static pixels (~256×160 on 1280×800 desktop, ~136×242 on mobile).
  const unit = max(3, round(max(vw, vh) / 256));
  const W = max(112, min(264, round(vw / unit))),
    H = max(112, min(264, round(vh / unit)));
  canvas.width = W;
  canvas.height = H;

  const img = ctx.createImageData(W, H);
  const pix = new Uint32Array(img.data.buffer);
  // Little-endian check (fallback cleanly to byte loop if big-endian).
  pix[0] = 1;
  const little = img.data[0] === 1;
  const out = img.data;

  // Fast xorshift32 PRNG for brisk ~28fps TV snow with zero allocations.
  let seed = (Date.now() ^ 0x9e3779b9) | 1;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) & 255;
  };

  // Precompute subtle vertical ethereal sky-mist glow profile so the snow carries
  // luminous sunlit/moonlit depth while moving briskly like real RF static.
  const rowGlow = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    const d = (v - 0.34) * 1.9;
    rowGlow[y] = exp(-(d * d)) * (dark ? 0.24 : 0.28);
  }

  let frame = 0;
  function tick() {
    const f = frame++;
    const hum1 = (f * 3.1) % H;
    const hum2 = (H - ((f * 1.7) % H)) % H;
    const phase = f * 0.42;

    for (let y = 0; y < H; y++) {
      // Rolling analog CRT hum-bar + occasional horizontal RF chroma burst band.
      const dh1 = min(Math.abs(y - hum1), H - Math.abs(y - hum1)) * 0.085;
      const dh2 = min(Math.abs(y - hum2), H - Math.abs(y - hum2)) * 0.14;
      const hum = exp(-(dh1 * dh1)) * 26 - exp(-(dh2 * dh2)) * 18;
      // Softly shifting lilac-cyan chromatic tint bands across scan rows.
      const cWave = sin(y * 0.095 + phase) * 0.5 + 0.5;
      const burst = rnd() > 246 ? (rnd() & 1 ? 1 : -1) : 0;
      const lift = rowGlow[y] * 48 + hum;

      let prev = rnd();
      const row = y * W;
      for (let x = 0; x < W; x++) {
        const raw = rnd();
        // Slight horizontal analog RF demodulator smear makes static feel authentically CRT.
        const snow = (raw * 184 + prev * 72) >> 8;
        prev = raw;
        const sparkle = raw > 238 ? 38 : raw < 16 ? -24 : 0;
        const n = snow + lift + sparkle;

        // Subtle per-pixel chromatic snow scatter (lilac-rose vs cool aqua-cyan flecks).
        const ch = (rnd() - 128) * 0.16;
        const lilac = cWave * 22 + (burst > 0 ? 20 : 0);
        const cyan = (1 - cWave) * 20 + (burst < 0 ? 18 : 0);

        let r, g, b;
        if (!dark) {
          r = 56 + n * 0.72 + lilac + ch;
          g = 94 + n * 0.7 + cyan * 0.85 - ch * 0.45;
          b = 148 + n * 0.62 + lilac * 0.65 + cyan * 0.55 - ch * 0.3;
        } else {
          r = 10 + n * 0.42 + lilac * 0.75 + ch * 0.7;
          g = 22 + n * 0.48 + cyan * 0.7 - ch * 0.3;
          b = 44 + n * 0.62 + lilac * 0.55 + cyan * 0.45 - ch * 0.2;
        }

        const ri = r < 0 ? 0 : r > 255 ? 255 : r | 0;
        const gi = g < 0 ? 0 : g > 255 ? 255 : g | 0;
        const bi = b < 0 ? 0 : b > 255 ? 255 : b | 0;
        const idx = row + x;
        if (little) {
          pix[idx] = 0xff000000 | (bi << 16) | (gi << 8) | ri;
        } else {
          const p = idx << 2;
          out[p] = ri;
          out[p + 1] = gi;
          out[p + 2] = bi;
          out[p + 3] = 255;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Render 3 distinct frames of live analog TV static (~50ms at 60Hz) so the
  // entry glitch flash is clearly perceived, then redirect immediately regardless
  // of font/asset loading progress.
  tick();
  let gone = false;
  const go = () => {
    if (gone) return;
    gone = true;
    location.replace('/room.html');
  };
  let left = 2;
  function step() {
    if (gone) return;
    if (left-- > 0) {
      tick();
      requestAnimationFrame(step);
    } else {
      requestAnimationFrame(go);
    }
  }
  requestAnimationFrame(step);
  setTimeout(go, 220);
})();
