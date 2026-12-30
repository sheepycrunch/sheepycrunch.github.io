(() => {
  const { sin, cos, exp, random } = Math;
  const root = document.documentElement;
  const button = document.getElementById('monitor');
  const panel = button.parentElement;
  const canvas = document.getElementById('monitor3d');
  let bounce;

  // One AAC sprite, fetched and decoded only on first use. During a cold load
  // only the latest click is allowed to start a sound.
  // Timestamps come from src/_data/voice.json (written by pack_zako_sprite.py).
  const lines = {{ voice.lines | dump | safe }};
  // What it says on coming back to life (やーばっ！しぬっとおもーったー！), the
  // seventh take in the same sprite: [start, length] in seconds.
  const reviveLine = {{ voice.reviveLine | dump | safe }};
  // What it pleads when pulled to max cord strain (死ぬ〜 マジで死んじゃう〜):
  // the eighth take in the same sprite: [start, length] in seconds.
  const pleaLine = {{ voice.pleaLine | dump | safe }};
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
    clicks = 0,
    zaps = 0,
    reviveGen = 0,
    pleaGen = 0,
    pleaPlaying = false,
    deadTimer = 0,
    ariaTimer = 0,
    unlockTimer = 0;
  function stopVoice() {
    pleaPlaying = false;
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
  function load() {
    return (recording ||= fetch('/audio/zako.m4a')
      .then((r) => r.arrayBuffer())
      .then((b) => audio.decodeAudioData(b))
      .then((b) => (decoded = b)));
  }
  async function sound(id, boom) {
    // Release the audio device at rest. A stopped take must never suspend
    // the next one, even if both ended events arrive in the same frame.
    function idle() {
      if (audio && id === clicks && !zaps) audio.suspend().catch(() => {});
    }
    try {
      audio ||= new AudioContext();
      stopVoice();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      let data = boom ? pop() : decoded;
      if (!data) {
        data = await load();
        if (id !== clicks || life === 'unplugged') return;
        stopVoice();
      }
      if (id !== clicks || life === 'unplugged') return;
      const next = audio.createBufferSource();
      next.buffer = data;
      next.onended = () => {
        if (voice === next) voice = null;
        idle();
      };
      next.connect(audio.destination);
      voice = next;
      if (boom) next.start();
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

  // The comeback line is booked on the audio clock while the click is still a
  // user gesture, so it lands with the face even if timers are throttled.
  async function comeback(wait) {
    const due = performance.now() + wait;
    const gen = ++reviveGen;
    try {
      audio ||= new AudioContext();
      stopVoice();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const buffer = decoded || (await load());
      if (gen !== reviveGen || life !== 'reviving') return;
      const next = audio.createBufferSource();
      next.buffer = buffer;
      next.onended = () => {
        if (voice === next) voice = null;
        if (!voice && !zaps) audio.suspend().catch(() => {});
      };
      next.connect(audio.destination);
      voice = next;
      next.start(audio.currentTime + Math.max(0, due - performance.now()) / 1000, ...reviveLine);
    } catch {}
  }

  // Cord-pull plea voice: cancels any prior click voice, decodes if cold, plays
  // pleaLine when alive, and calls onStarted(durationMs) at exact playback start.
  canvas.plea = async (onStarted) => {
    const gen = ++pleaGen;
    clicks++;
    const durMs = pleaLine[1] * 1000;
    if (life === 'unplugged') return;
    // If the monitor is already off/overheated or mid-reboot, count without speaking.
    if (life !== 'alive') {
      onStarted?.(durMs);
      return;
    }
    try {
      audio ||= new AudioContext();
      stopVoice();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const buffer = decoded || (await load());
      if (gen !== pleaGen || life !== 'alive') return;
      stopVoice();
      const next = audio.createBufferSource();
      next.buffer = buffer;
      pleaPlaying = true;
      next.onended = () => {
        if (voice === next) {
          voice = null;
          pleaPlaying = false;
        }
        if (!voice && !zaps) audio.suspend().catch(() => {});
      };
      next.connect(audio.destination);
      voice = next;
      next.start(0, ...pleaLine);
      onStarted?.(durMs);
    } catch {
      if (gen === pleaGen && life !== 'unplugged') onStarted?.(durMs);
    }
  };
  canvas.stopPlea = () => {
    pleaGen++;
    if (pleaPlaying) {
      stopVoice();
      if (audio && !voice && !zaps) audio.suspend().catch(() => {});
    }
  };

  // Procedural Web Audio "풍덩!" sea splash: hollow plunge thump + rising
  // Minnaert water-bubble chirp + bubbly spray burst + secondary droplets.
  canvas.addEventListener('splash', () => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    try {
      audio ||= new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const sr = 24000,
        len = Math.floor(sr * 0.68);
      const buffer = audio.createBuffer(1, len, sr);
      const samples = buffer.getChannelData(0);
      let lp = 0,
        phPlop = 0,
        phBub = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        // 1. Hollow plunge thump ("풍-").
        const fPlop = 195 * exp(-18 * t) + 74;
        phPlop += (Math.PI * 2 * fPlop) / sr;
        const plop = 0.48 * exp(-13 * t) * sin(phPlop);
        // 2. Classic rising bubble chirp ("-덩!") peaking around 45-130ms.
        const bt = Math.max(0, t - 0.032);
        const fBub = 175 + 460 * (1 - exp(-22 * bt));
        phBub += (Math.PI * 2 * fBub) / sr;
        const bubble = t > 0.032 ? 0.36 * exp(-16 * bt) * (1 - exp(-120 * bt)) * sin(phBub) : 0;
        // 3. Bubbly filtered splash spray.
        const white = random() * 2 - 1;
        lp += 0.24 * (white - lp);
        const sprayEnv = t < 0.02 ? t / 0.02 : exp(-5.6 * (t - 0.02));
        const mod = 0.68 + 0.32 * sin(t * 95 + sin(t * 31) * 2.5);
        const spray = lp * sprayEnv * mod * 0.52;
        // 4. Tiny trailing water droplet blips.
        let drops = 0;
        for (const [dt0, df] of [
          [0.16, 780],
          [0.24, 1080],
          [0.33, 640],
          [0.43, 940],
        ]) {
          const d = t - dt0;
          if (d > 0 && d < 0.045) drops += 0.11 * exp(-65 * d) * sin(Math.PI * 2 * (df + 380 * d) * d);
        }
        samples[i] = Math.max(-0.98, Math.min(0.98, plop + bubble + spray + drops));
      }
      const src = audio.createBufferSource();
      src.buffer = buffer;
      src.connect(audio.destination);
      zaps++;
      src.onended = () => {
        if (!--zaps && !voice) audio.suspend().catch(() => {});
      };
      src.start();
    } catch {}
  });

  // A torn power cable permanently cuts power (silencing voice, timers, effects
  // and revival) and spits a fifth of a second of electrical crackle.
  canvas.addEventListener('zap', () => {
    be('unplugged');
    clicks++;
    reviveGen++;
    pleaGen++;
    recent = [];
    clearTimeout(deadTimer);
    clearTimeout(ariaTimer);
    clearTimeout(unlockTimer);
    cancelAnimationFrame(panel.scanFrame);
    panel.dataset.state = 'complete';
    panel.style.removeProperty('--shown');
    panel.classList.add('off');
    stopVoice();
    stopEffects();
    canvas.setAttribute('aria-label', '전원이 끊긴 CRT 모니터');
    button.setAttribute('aria-label', '전원이 끊긴 CRT 모니터');
    canvas.unplug?.();
    if (navigator.userActivation?.hasBeenActive === false) return;
    try {
      audio ||= new AudioContext();
      if (audio.state === 'suspended') audio.resume().catch(() => {});
      const buffer = audio.createBuffer(1, 4800, 24000);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < samples.length; i++) {
        const t = i / 24000;
        const spark = (random() - 0.5) * (sin(700 * t) * sin(1900 * t) > 0.1 ? 0.8 : 0.08);
        samples[i] = spark * exp(-19 * t) + 0.22 * exp(-60 * t) * sin(2600 * t);
      }
      const spit = audio.createBufferSource();
      spit.buffer = buffer;
      spit.connect(audio.destination);
      zaps++;
      spit.onended = () => {
        if (!--zaps && !voice) audio.suspend().catch(() => {});
      };
      spit.start();
    } catch {}
  });

  // Each code packs one horizontal and one vertical pixel run (-4…4).
  // The contour follows all 1,945 ink pixels of the original heart mask.
  let outline;
  function burst() {
    if (!panel.animate) return;
    // Read the monitor center before starting or restarting the bounce.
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

  function hold(el) {
    el.style.setProperty('--shown', '0%');
    el.dataset.state = 'waiting';
  }

  function reveal(el) {
    if (el.scanFrame) cancelAnimationFrame(el.scanFrame);
    const duration = 555;
    let start,
      previous = -1;

    function finish() {
      el.dataset.state = 'complete';
      el.style.removeProperty('--shown');
      el.scanFrame = 0;
    }
    function scan(now) {
      start ??= now;
      const row = Math.floor(((now - start) * rows) / duration);
      if (row >= rows) return finish();
      if (row >= 0 && row !== previous) {
        if (previous < 0) el.dataset.state = 'scanning';
        el.style.setProperty('--shown', (row * 100) / rows + '%');
        previous = row;
      }
      el.scanFrame = requestAnimationFrame(scan);
    }
    hold(el);
    el.scanFrame = requestAnimationFrame(scan);
  }

  // alive → (ten clicks inside a second) dying → dead → (click) reviving → alive.
  // Pulling the power cord snaps straight into permanent 'unplugged' from any state.
  let life,
    recent = [];
  const be = (next) => (life = panel.dataset.life = next);
  be('alive');
  function revive() {
    if (life !== 'dead' || !canvas.revive) return;
    be('reviving');
    canvas.revive();
    comeback(5000);
    clearTimeout(ariaTimer);
    clearTimeout(unlockTimer);
    ariaTimer = setTimeout(() => {
      if (life !== 'reviving') return;
      panel.classList.remove('off');
      canvas.setAttribute('aria-label', '표정이 그려진 흰색 CRT 모니터');
      button.setAttribute('aria-label', 'CRT 모니터');
    }, 5000);
    // Clicks stay locked for eight seconds, then the count starts over.
    unlockTimer = setTimeout(() => {
      if (life !== 'reviving') return;
      recent = [];
      last = -1;
      be('alive');
    }, 8000);
  }

  button.addEventListener('click', () => {
    if (life === 'unplugged') return;
    if (life === 'dead') return revive();
    if (life !== 'alive') return;
    // The tube overloads when this click is the tenth within the last second.
    const now = performance.now();
    recent = recent.filter((t) => now - t <= 1000);
    const boom = recent.push(now) >= 10;
    sound(++clicks, boom);
    canvas.kick?.(boom);
    if (boom) {
      recent = [];
      be('dying');
      panel.classList.add('off');
      canvas.setAttribute('aria-label', '전원이 꺼진 CRT 모니터');
      stopEffects();
      cancelAnimationFrame(panel.scanFrame);
      panel.dataset.state = 'complete';
      panel.style.removeProperty('--shown');
      // Clicks still flying from the frenzy must not wake it straight back up.
      clearTimeout(deadTimer);
      deadTimer = setTimeout(() => {
        if (life !== 'dying') return;
        be('dead');
        button.setAttribute('aria-label', '꺼진 CRT 모니터 다시 켜기');
      }, 700);
      return;
    }
    burst();
  });

  fit();
  if (window.ResizeObserver) new ResizeObserver(fit).observe(panel);
  else addEventListener('resize', fit);

  // Frame zero is already resident. Don't tie it to an unrelated image decode.
  if (canvas.dataset.ready) reveal(panel);
})();
