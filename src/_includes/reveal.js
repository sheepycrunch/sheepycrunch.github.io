(() => {
  const { sin, cos, exp, random } = Math;
  const root = document.documentElement;
  const button = document.getElementById('monitor');
  const panel = button.parentElement;
  const canvas = document.getElementById('monitor3d');
  const actor = document.querySelector('.actor');
  const img = actor?.querySelector('img');
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reduced = motion?.matches ?? true,
    bounce;

  // One AAC sprite, fetched and decoded only on first use. During a cold load
  // only the latest click is allowed to start a sound.
  const lines = [
    [0.02, 0.982],
    [1.082, 0.6],
    [1.762, 1.195],
    [3.037, 1.132],
    [4.249, 0.655],
    [4.985, 0.858],
  ];
  // A dry pressure pulse, arcing transients and a falling flyback whine.
  // Synthesize only once, directly into a short mono Web Audio buffer.
  function pop() {
    const buffer = audio.createBuffer(1, 14400, 24000);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      const t = i / 24000;
      const thump = 0.53 * exp(-18 * t) * sin(350 * t + 28 * (1 - exp(-55 * t)));
      const spark = (random() - 0.5) * (0.48 * exp(-29 * t) + 0.32 * exp(-10 * t - 245 * (t % 0.057)));
      samples[i] = thump + spark + 0.055 * exp(-7 * t) * sin(3350 * (1 - exp(-8 * t)));
    }
    return buffer;
  }
  let audio,
    recording,
    decoded,
    voice,
    last = -1,
    clicks = 0;
  function stopVoice() {
    if (!voice) return;
    voice.onended = null;
    try {
      voice.stop();
    } catch {}
    try {
      voice.disconnect();
    } catch {}
    voice = null;
  }
  async function sound(id) {
    // Release the audio device at rest. A stopped take must never suspend
    // the next one, even if both ended events arrive in the same frame.
    function idle() {
      if (audio && id === clicks) audio.suspend().catch(() => {});
    }
    try {
      audio ||= new AudioContext();
      stopVoice();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      let data = id === 100 ? pop() : decoded;
      if (!data) {
        recording ||= fetch('/audio/zako.m4a')
          .then((r) => r.arrayBuffer())
          .then((b) => audio.decodeAudioData(b))
          .then((b) => (decoded = b));
        data = await recording;
        if (id !== clicks) return;
        stopVoice();
      }
      const next = audio.createBufferSource();
      next.buffer = data;
      next.onended = () => {
        if (voice === next) voice = null;
        idle();
      };
      next.connect(audio.destination);
      voice = next;
      if (id === 100) next.start();
      else {
        const n = lines.length;
        last = (last + 1 + ((random() * (last < 0 ? n : n - 1)) | 0)) % n;
        next.start(0, ...lines[last]);
      }
    } catch {
      // Visual feedback works independently of Web Audio and AAC availability.
      idle();
    }
  }

  // Each code packs one horizontal and one vertical pixel run (-4…4).
  // The contour follows all 1,945 ink pixels of the original heart mask.
  let outline;
  function burst() {
    if (reduced || !panel.animate) return;
    // Read the current center before changing styles or cancelling an in-flight bounce.
    const box = panel.getBoundingClientRect();
    outline ??=
      'path("M110 10' +
      'FFEFFF==+,-,H6???H?HHHHI@IHHJHEEEFFE==F4=+,=,,,6-6HHHHHIJIJKKTTTS][[[[ZZ[ZZZZZZZdcZZcZcZccZclclluulc_F==+4=4====F==FF=FF=FFFFFFFFEFFEEFDDCNFUMUVVXWWXXaXjtttltZZlcZc[Z[[[Z[[[t^UVXXWW`XXXXXaXaajsulZcZZZ[[\\]Q]TSKQJJJIJHIJI@IHHIHHHHI?HHI?HH?HH??H???-JltjaaaXaXaXXaXXXXXXXXXXXWXXWWXXWVXWVWVVVUNULLLCNDD'.replace(
        /./g,
        (c) => {
          const n = c.charCodeAt(0) - 40;
          return 'h' + (((n / 9) | 0) - 4) + 'v' + ((n % 9) - 4);
        },
      ) +
      'Z")';
    bounce?.cancel();
    bounce = panel.animate(
      {
        transform: ['none', 'scale(.9,1.1)', 'scale(1.05,.95)', 'none'],
        offset: [0, 0.2, 0.4, 1],
        easing: 'cubic-bezier(.2,.75,.25,1)',
      },
      400,
    );

    // The radial cubic brakes to zero speed at 320 ms. Its inverse velocity
    // curve grows one heart to full size at 90% of that interval, then holds.
    const heart = document.createElement('i');
    heart.className = 'heart';
    heart.style.clipPath = outline;
    heart.setAttribute('aria-hidden', 'true');
    heart.style.left = box.left + box.width / 2 + 'px';
    heart.style.top = box.top + box.height / 2 + 'px';
    heart.style.rotate = random() - 0.5 + 'rad';
    document.body.append(heart);
    const angle = random() * Math.PI * 2;
    const at = (r, dy = 0) => r * cos(angle) + 'px ' + (r * 0.8 * sin(angle) + dy) + 'px';
    const end = box.width * (0.36 + 0.1 * random());
    heart.animate(
      {
        translate: [at(box.width * 0.08), at(end), at(end, -80)],
        offset: [0, 0.32, 1],
        easing: ['cubic-bezier(.333,1,.667,1)', 'cubic-bezier(.333,0,.667,.333)'],
      },
      1000,
    );
    heart.animate(
      { scale: [0.045, 0.24 + 0.04 * random()] },
      { duration: 288, easing: 'cubic-bezier(.333,.667,.667,1)', fill: 'forwards' },
    );
    heart.animate({ opacity: [1, 0] }, 1000).onfinish = () => heart.remove();
  }

  function stopEffects() {
    bounce?.cancel();
    document.querySelectorAll('.heart').forEach((node) => node.remove());
  }
  motion?.addEventListener?.('change', (event) => {
    reduced = event.matches;
    if (reduced) stopEffects();
  });

  // An ASCII row is allowed to end early. Measure the full 80ch / 64ch box,
  // never the longest nonblank line. Both objects have the same size and font.
  // Keep the alphabet and six run lengths in sync with Eleventy's scanGrid.
  const grids = document.querySelectorAll('pre');
  let rows;
  function fit() {
    const width = panel.offsetWidth;
    const count = width <= 256 ? 24 : 30;
    if (rows !== count) {
      rows = count;
      for (const pre of grids) {
        pre.className = rows === 24 ? 'grid64' : 'grid80';
        pre.textContent = pre.dataset.scan
          .split('/')
          [rows === 24 ? 1 : 0].replace(/(\d*)(.)/g, (_, groups, c) => {
            const token = c.charCodeAt(0) - 61;
            return '@ .:-%=+*#\n'[(token / 6) | 0].repeat(1 + (token % 6) + groups * 6);
          });
      }
    }
    const advance = parseFloat(getComputedStyle(grids[0]).width);
    if (advance) root.style.setProperty('--advance', width / advance);
  }

  function wait(el) {
    el.style.setProperty('--shown', '0%');
    el.dataset.state = 'waiting';
  }

  function reveal(el, initial = false) {
    if (el.scanFrame) cancelAnimationFrame(el.scanFrame);
    const record =
      initial && img && performance.getEntriesByName?.(img.currentSrc || img.src, 'resource').at(-1);
    const hot = record && !record.transferSize && record.decodedBodySize;
    // A warm scan reveals the physical click rebound before its 160ms peak.
    const duration = !initial || hot ? 134 : el === panel ? 555 : 510;
    const delay = initial && img && el === panel ? (hot ? 12 : 90) : 0;
    let start,
      previous = -1;

    function finish() {
      el.dataset.state = 'complete';
      el.style.removeProperty('--shown');
      el.scanFrame = 0;
    }
    function scan(now) {
      start ??= now + delay;
      const row = Math.floor(((now - start) * rows) / duration);
      if (row >= rows || reduced) return finish();
      if (row >= 0 && row !== previous) {
        if (previous < 0) el.dataset.state = 'scanning';
        el.style.setProperty('--shown', (row * 100) / rows + '%');
        previous = row;
      }
      el.scanFrame = requestAnimationFrame(scan);
    }
    if (reduced) return finish();
    wait(el);
    el.scanFrame = requestAnimationFrame(scan);
  }

  const sync = () => button.setAttribute('aria-pressed', root.dataset.mode === 'dark');
  sync();
  button.addEventListener('click', () => {
    if (button.disabled) return;
    sound(++clicks);
    canvas.kick?.(clicks === 100);
    if (clicks === 100) {
      button.disabled = true;
      panel.classList.add('off');
      canvas.setAttribute('aria-label', '전원이 꺼진 CRT 모니터');
      stopEffects();
      cancelAnimationFrame(panel.scanFrame);
      panel.dataset.state = 'complete';
      panel.style.removeProperty('--shown');
      return;
    }
    burst();
    root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
    sync();
    try {
      localStorage.setItem('sheepycrunch/a', root.dataset.mode);
    } catch {}
    reveal(panel);
  });

  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(panel);
  else addEventListener('resize', fit);

  // Frame zero is already resident. Don't tie it to an unrelated image decode.
  if (canvas.dataset.ready) reveal(panel, true);
  if (!reduced && img?.decode) wait(actor);
  if (img?.decode)
    img.decode().then(
      () => reveal(actor, true),
      () => {
        wait(actor);
        actor.dataset.state = 'fallback';
      },
    );
})();
