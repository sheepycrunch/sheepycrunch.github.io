(() => {
  const { sin, cos, random, max, min } = Math;
  const button = document.getElementById('monitor');
  const canvas = document.getElementById('monitor3d');
  if (!button || !canvas) return;
  const panel = button.parentElement;
  const volWrap = document.querySelector('.vol');
  const muteBtn = document.getElementById('mute');
  const muteIcon = document.getElementById('muteIcon');
  const volSlider = document.getElementById('volume');
  let bounce;

  // Content-hashed AAC sprite URLs prevent stale browser caches.
  const audioUrl = '/audio/zako.m4a?v={{ audioHash }}';
  const sfxUrl = '/audio/sfx.m4a?v={{ sfxHash }}';
  // Voice timestamps from src/_data/voice.json; real SFX slices from src/_data/sfx.json.
  const lines = {{ voice.lines | dump | safe }};
  const reviveLine = {{ voice.reviveLine | dump | safe }};
  const pleaLine = {{ voice.pleaLine | dump | safe }};
  const pleaSnap = {{ voice.pleaSnap | dump | safe }};
  const sfx = {{ sfx | dump | safe }};

  // ---- Shared top-right volume bar + pixel speaker mute button --------------
  const VOL_KEY = 'sheepycrunch:vol';
  const MUTE_KEY = 'sheepycrunch:muted';
  let vol = 1,
    muted = false,
    lastNonZero = 0.7;
  try {
    const savedV = parseFloat(localStorage.getItem(VOL_KEY));
    if (Number.isFinite(savedV)) vol = max(0, min(1, savedV));
    if (vol > 0.01) lastNonZero = vol;
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch {}

  const effectiveGain = () => (muted ? 0 : vol);

  function drawMuteIcon() {
    if (!muteIcon) return;
    const ctx = muteIcon.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, 12, 12);
    const col = getComputedStyle(muteBtn || document.documentElement).color || '#14306e';
    ctx.fillStyle = col;
    const px = (x, y, w = 1, h = 1) => ctx.fillRect(x, y, w, h);
    px(1, 4, 2, 4);
    px(3, 3, 1, 6);
    px(4, 2, 1, 8);
    px(5, 1, 1, 10);
    const g = effectiveGain();
    if (g <= 0.001) {
      px(7, 4); px(10, 4);
      px(8, 5); px(9, 5);
      px(8, 6); px(9, 6);
      px(7, 7); px(10, 7);
    } else {
      px(7, 4); px(8, 5, 1, 2); px(7, 7);
      if (g > 0.45) {
        px(9, 2); px(10, 3); px(10, 4, 1, 4); px(10, 8); px(9, 9);
      }
    }
  }

  let audio,
    master,
    recording,
    decoded,
    sfxLoading,
    sfxDecoded,
    voice,
    voiceGain,
    strainSrc,
    strainGainNode,
    last = -1,
    clicks = 0,
    zaps = 0,
    reviveGen = 0,
    pleaGen = 0,
    pleaPlaying = false,
    pendingRevive = false,
    reviveTimer = 0,
    suspendTimer = 0,
    deadTimer = 0,
    ariaTimer = 0,
    unlockTimer = 0;

  function syncVolumeUI() {
    const silent = effectiveGain() <= 0.001;
    if (volSlider) volSlider.value = String(Math.round(vol * 100));
    if (muteBtn) {
      muteBtn.setAttribute('aria-pressed', String(silent));
      muteBtn.setAttribute('aria-label', silent ? '음소거 해제' : '음소거');
      muteBtn.title = silent ? '음소거 해제' : '음소거';
    }
    if (volWrap) volWrap.classList.toggle('muted', silent);
    if (master && audio) master.gain.setValueAtTime(effectiveGain(), audio.currentTime);
    drawMuteIcon();
  }
  function saveVolume() {
    try {
      localStorage.setItem(VOL_KEY, String(vol));
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {}
  }

  if (volSlider) {
    volSlider.addEventListener('input', () => {
      vol = max(0, min(1, Number(volSlider.value) / 100));
      if (vol > 0.01) {
        lastNonZero = vol;
        muted = false;
      }
      syncVolumeUI();
      saveVolume();
    });
  }
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      if (muted || vol <= 0.001) {
        muted = false;
        if (vol <= 0.001) vol = lastNonZero || 0.7;
      } else {
        muted = true;
      }
      syncVolumeUI();
      saveVolume();
    });
  }
  syncVolumeUI();
  new MutationObserver(drawMuteIcon).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-mode'],
  });

  // ---- Web Audio engine (preloaded voice + real recorded SFX sprites) -------

  function getAudio() {
    if (!audio) {
      audio = new AudioContext();
      master = audio.createGain();
      master.gain.value = effectiveGain();
      master.connect(audio.destination);
    }
    return audio;
  }

  async function ensureAudio() {
    const ctx = getAudio();
    clearTimeout(suspendTimer);
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {}
    }
    return ctx;
  }

  function scheduleSuspend() {
    clearTimeout(suspendTimer);
    if (!audio || voice || strainSrc || zaps || pendingRevive || pleaPlaying) return;
    suspendTimer = setTimeout(() => {
      if (audio && !voice && !strainSrc && !zaps && !pendingRevive && !pleaPlaying && audio.state === 'running') {
        audio.suspend().catch(() => {});
      }
    }, 2500);
  }

  // Eagerly fetch both AAC byte buffers on page load (zero user gesture required!).
  let rawVoiceBytes = null;
  let rawSfxBytes = null;
  function fetchVoiceBytes() {
    return (rawVoiceBytes ||= fetch(audioUrl)
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .catch((err) => {
        rawVoiceBytes = null;
        throw err;
      }));
  }
  function fetchSfxBytes() {
    return (rawSfxBytes ||= fetch(sfxUrl)
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .catch((err) => {
        rawSfxBytes = null;
        throw err;
      }));
  }
  fetchVoiceBytes().catch(() => {});
  fetchSfxBytes().catch(() => {});

  function loadVoice() {
    const ctx = getAudio();
    return (recording ||= fetchVoiceBytes()
      .then((b) => ctx.decodeAudioData(b.slice(0)))
      .then((b) => (decoded = b))
      .catch((err) => {
        recording = null;
        throw err;
      }));
  }
  function loadSfx() {
    const ctx = getAudio();
    return (sfxLoading ||= fetchSfxBytes()
      .then((b) => ctx.decodeAudioData(b.slice(0)))
      .then((b) => (sfxDecoded = b))
      .catch((err) => {
        sfxLoading = null;
        throw err;
      }));
  }

  function warmAudio() {
    try {
      const ctx = getAudio();
      clearTimeout(suspendTimer);
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (!decoded) loadVoice().catch(() => {});
      if (!sfxDecoded) loadSfx().catch(() => {});
    } catch {}
  }
  button.addEventListener('pointerdown', warmAudio, { passive: true });

  function stopVoice() {
    pleaPlaying = false;
    if (!voice) return;
    const oldSrc = voice;
    const oldGain = voiceGain;
    voice = null;
    voiceGain = null;
    oldSrc.onended = null;
    if (oldGain && audio && audio.state === 'running') {
      const now = audio.currentTime;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(oldGain.gain.value, now);
        oldGain.gain.linearRampToValueAtTime(0, now + 0.015);
        oldSrc.stop(now + 0.02);
        setTimeout(() => {
          try { oldSrc.disconnect(); } catch {}
          try { oldGain.disconnect(); } catch {}
        }, 50);
        return;
      } catch {}
    }
    try { oldSrc.stop(); } catch {}
    try { oldSrc.disconnect(); } catch {}
    try { oldGain?.disconnect(); } catch {}
  }

  // Wrap every voice playback in a dedicated GainNode with 5ms attack & 6ms tail
  // de-click envelopes so rapid clicking or mid-word stops NEVER pop or click!
  function playVoiceSlice(ctx, buffer, offset, dur, rateRamp = null) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const g = ctx.createGain();
    const nowA = ctx.currentTime;
    const playDur = rateRamp ? dur / ((rateRamp.r0 + rateRamp.r1) * 0.5) : dur;
    g.gain.setValueAtTime(0, nowA);
    g.gain.linearRampToValueAtTime(1, nowA + 0.005);
    if (playDur > 0.02) {
      g.gain.setValueAtTime(1, nowA + playDur - 0.006);
      g.gain.linearRampToValueAtTime(0, nowA + playDur);
    }
    if (rateRamp) {
      src.playbackRate.setValueAtTime(rateRamp.r0, nowA);
      src.playbackRate.linearRampToValueAtTime(rateRamp.r1, nowA + rateRamp.sec);
    }
    src.connect(g);
    g.connect(master);
    voice = src;
    voiceGain = g;
    src.start(nowA, offset, dur);
    return src;
  }

  function stopStrainNoise() {
    if (!strainSrc) return;
    const oldSrc = strainSrc;
    const oldGain = strainGainNode;
    strainSrc = null;
    strainGainNode = null;
    if (oldGain && audio && audio.state === 'running') {
      const now = audio.currentTime;
      try {
        oldGain.gain.cancelScheduledValues(now);
        oldGain.gain.setValueAtTime(oldGain.gain.value, now);
        oldGain.gain.linearRampToValueAtTime(0, now + 0.012);
        oldSrc.stop(now + 0.016);
        setTimeout(() => {
          try { oldSrc.disconnect(); } catch {}
          try { oldGain.disconnect(); } catch {}
        }, 45);
        return;
      } catch {}
    }
    try { oldSrc.stop(); } catch {}
    try { oldSrc.disconnect(); } catch {}
    try { oldGain?.disconnect(); } catch {}
  }

  async function startStrainNoise(gen) {
    try {
      const ctx = await ensureAudio();
      const buf = sfxDecoded || (await loadSfx());
      if (gen !== pleaGen || life !== 'alive') return;
      stopStrainNoise();
      const [start, dur] = sfx.strain;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.loopStart = start;
      src.loopEnd = start + dur;
      const g = ctx.createGain();
      g.gain.value = 0.11;
      src.connect(g);
      g.connect(master);
      strainSrc = src;
      strainGainNode = g;
      src.start(0, start);
    } catch {}
  }

  canvas.setStrainGain = (prog) => {
    if (strainGainNode && audio) {
      const level = 0.11 + max(0, min(1, prog || 0)) * 0.13;
      strainGainNode.gain.setTargetAtTime(level, audio.currentTime, 0.04);
    }
  };

  async function playSfx(name, gain = 1) {
    const slice = sfx[name];
    if (!slice) return;
    try {
      const ctx = await ensureAudio();
      const buf = sfxDecoded || (await loadSfx());
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = gain;
      src.connect(g);
      g.connect(master);
      zaps++;
      src.onended = () => {
        if (!--zaps) scheduleSuspend();
      };
      src.start(0, slice[0], slice[1]);
    } catch {
      scheduleSuspend();
    }
  }

  async function sound(id, boom) {
    if (boom) {
      stopVoice();
      stopStrainNoise();
      playSfx('boom', 0.36);
      return;
    }
    try {
      const ctx = await ensureAudio();
      stopVoice();
      let data = decoded;
      if (!data) {
        data = await loadVoice();
        if (id !== clicks || life === 'unplugged') return;
        stopVoice();
      }
      if (id !== clicks || life === 'unplugged') return;
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      const n = lines.length;
      last = (last + 1 + ((random() * (last < 0 ? n : n - 1)) | 0)) % n;
      const [off, dur] = lines[last];
      const next = playVoiceSlice(ctx, data, off, dur);
      next.onended = () => {
        if (voice === next) {
          voice = null;
          voiceGain = null;
        }
        scheduleSuspend();
      };
    } catch {
      scheduleSuspend();
    }
  }

  // Revival voice (やーばっ！しぬっとおもーったー！): keep AudioContext awake
  // throughout the 5s BIOS warmup so audio.suspend() can never freeze or drop it.
  async function comeback(wait) {
    const due = performance.now() + wait;
    const gen = ++reviveGen;
    clearTimeout(reviveTimer);
    pendingRevive = true;
    playSfx('boot', 0.48);
    try {
      const ctx = await ensureAudio();
      stopVoice();
      const buffer = decoded || (await loadVoice());
      if (gen !== reviveGen || life !== 'reviving') {
        pendingRevive = false;
        scheduleSuspend();
        return;
      }
      const delay = max(0, due - performance.now());
      reviveTimer = setTimeout(async () => {
        if (gen !== reviveGen || life !== 'reviving') {
          pendingRevive = false;
          scheduleSuspend();
          return;
        }
        try {
          if (ctx.state === 'suspended') await ctx.resume();
          if (gen !== reviveGen || life !== 'reviving') return;
          stopVoice();
          const next = playVoiceSlice(ctx, buffer, reviveLine[0], reviveLine[1]);
          next.onended = () => {
            if (voice === next) {
              voice = null;
              voiceGain = null;
            }
            pendingRevive = false;
            scheduleSuspend();
          };
        } catch {
          pendingRevive = false;
          scheduleSuspend();
        }
      }, delay);
    } catch {
      pendingRevive = false;
      scheduleSuspend();
    }
  }

  // Cord-pull plea voice + real TV/electrical crackling static loop (half volume).
  // Smoothly ramps playbackRate 1.00x -> 1.38x (mean 1.19x) so snapSec hits the
  // exact 4/5 point of the sustained 'う~~~~' while accelerating in panic!
  canvas.plea = async (onStarted) => {
    const gen = ++pleaGen;
    clicks++;
    const r0 = 1.0,
      r1 = 1.38;
    const snapSec = pleaSnap / ((r0 + r1) * 0.5);
    const snapMs = snapSec * 1000;
    if (life === 'unplugged') return;
    if (life !== 'alive') {
      onStarted?.(snapMs);
      return;
    }
    startStrainNoise(gen);
    try {
      const ctx = await ensureAudio();
      stopVoice();
      const buffer = decoded || (await loadVoice());
      if (gen !== pleaGen || life !== 'alive') return;
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      if (gen !== pleaGen || life !== 'alive') return;
      stopVoice();
      pleaPlaying = true;
      const next = playVoiceSlice(ctx, buffer, pleaLine[0], pleaLine[1], { r0, r1, sec: snapSec });
      next.onended = () => {
        if (voice === next) {
          voice = null;
          voiceGain = null;
          pleaPlaying = false;
        }
        scheduleSuspend();
      };
      onStarted?.(snapMs);
    } catch {
      if (gen === pleaGen && life !== 'unplugged') onStarted?.(snapMs);
    }
  };
  canvas.stopPlea = () => {
    pleaGen++;
    stopStrainNoise();
    if (pleaPlaying) {
      stopVoice();
    }
    scheduleSuspend();
  };

  // Real recorded heavy-object water plunge & gentle underwater sinking bubbles SFX.
  canvas.addEventListener('splash', () => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    playSfx('splash', 0.62);
  });
  canvas.addEventListener('bubble', () => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    playSfx('bubble', 0.26);
  });

  // Real recorded electrical arc zap SFX + permanent unplugged state on cord snap.
  canvas.addEventListener('zap', () => {
    be('unplugged');
    clicks++;
    reviveGen++;
    pleaGen++;
    pendingRevive = false;
    recent = [];
    clearTimeout(reviveTimer);
    clearTimeout(deadTimer);
    clearTimeout(ariaTimer);
    clearTimeout(unlockTimer);
    panel.classList.add('off');
    stopVoice();
    stopStrainNoise();
    stopEffects();
    canvas.setAttribute('aria-label', '전원이 끊긴 CRT 모니터');
    button.setAttribute('aria-label', '전원이 끊긴 CRT 모니터');
    canvas.unplug?.();
    if (navigator.userActivation?.hasBeenActive === false) return;
    playSfx('zap', 0.58);
  });

  // Each code packs one horizontal and one vertical pixel run (-4…4).
  let outline;
  function burst() {
    if (!panel.animate) return;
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

  // alive → (eight clicks inside a second) dying → dead → (click) reviving → alive.
  // Pulling the power cord snaps straight into permanent 'unplugged' from any state.
  let life,
    recent = [];
  const be = (next) => (life = panel.dataset.life = next);
  be('alive');
  function revive() {
    if (life !== 'dead' || !canvas.revive) return;
    be('reviving');
    canvas.revive();
    comeback(3600);
    clearTimeout(ariaTimer);
    clearTimeout(unlockTimer);
    ariaTimer = setTimeout(() => {
      if (life !== 'reviving') return;
      panel.classList.remove('off');
      canvas.setAttribute('aria-label', '표정이 그려진 흰색 CRT 모니터');
      button.setAttribute('aria-label', 'CRT 모니터');
    }, 3600);
    unlockTimer = setTimeout(() => {
      if (life !== 'reviving') return;
      recent = [];
      last = -1;
      be('alive');
    }, 6600);
  }

  button.addEventListener('click', () => {
    if (life === 'unplugged') return;
    if (life === 'dead') return revive();
    if (life !== 'alive') return;
    // The tube overloads when this click is the eighth within the last second (8 CPS).
    const now = performance.now();
    recent = recent.filter((t) => now - t <= 1000);
    const boom = recent.push(now) >= 8;
    sound(++clicks, boom);
    canvas.kick?.(boom);
    if (boom) {
      recent = [];
      be('dying');
      panel.classList.add('off');
      canvas.setAttribute('aria-label', '전원이 꺼진 CRT 모니터');
      stopEffects();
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
})();
