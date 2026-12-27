(() => {
  const root = document.documentElement;
  const panel = document.querySelector('.screen');
  const button = document.querySelector('#monitor');
  const objects = [...document.querySelectorAll('.object')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const runs = new WeakMap();
  let lidReady = false;

  // Measure the active grid, since the monospace font varies by platform.
  function fit(el) {
    const grid = [...el.querySelectorAll('pre')].find(pre => pre.offsetWidth);
    if (!grid) return;
    const width = parseFloat(getComputedStyle(grid).width);
    el.style.setProperty('--advance', el.getBoundingClientRect().width / width);
  }

  const observer = new ResizeObserver(entries => entries.forEach(entry => fit(entry.target)));
  for (const el of objects) {
    fit(el);
    observer.observe(el);
  }

  function progress(el, percent) {
    el.style.setProperty('--shown', percent + '%');
    el.dataset.progress = percent.toFixed(3);
  }

  function cached(img) {
    const records = performance.getEntriesByName(img.currentSrc || img.src, 'resource');
    const last = records[records.length - 1];
    return last && last.transferSize === 0 && last.decodedBodySize > 0;
  }

  async function reveal(el, order = 0, switched = false) {
    // A second toggle can finish decoding before the previous one.
    const run = {};
    runs.set(el, run);
    const current = () => runs.get(el) === run;
    const layer = root.dataset.mode === 'dark' ? '.night' : '.day';
    const img = el.querySelector(el === panel ? '.photo ' + layer : '.photo img');

    el.classList.remove('can-blink');
    el.dataset.state = 'waiting';
    progress(el, 0);
    if (img.loading === 'lazy') img.loading = 'eager';
    try {
      await img.decode();
      if (img.naturalWidth !== 320 || img.naturalHeight !== 240) throw new Error();
    } catch {
      if (current()) el.dataset.state = 'fallback';
      return;
    }
    if (!current()) return;

    if (!reduced.matches) {
      const hot = !switched && cached(img);
      const delay = order * (hot ? 12 : 90);
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      if (!current()) return;
      const duration = hot ? 134 : el === panel ? 555 : 510;
      const rows = el.getBoundingClientRect().width <= 256 ? 24 : 30;
      const start = await frame();
      if (!current()) return;
      el.dataset.state = 'scanning';
      let previous = 0;
      while (!reduced.matches) {
        const now = await frame();
        if (!current()) return;
        const row = Math.floor((now - start) * rows / duration);
        if (row >= rows) break;
        if (row !== previous) progress(el, row * 100 / rows);
        previous = row;
      }
    }

    progress(el, 100);
    el.dataset.state = 'complete';
    if (el === panel && lidReady) el.classList.add('can-blink');
  }

  function syncButton() {
    button.setAttribute('aria-pressed', String(root.dataset.mode === 'dark'));
  }

  syncButton();
  button.addEventListener('click', () => {
    root.dataset.mode = root.dataset.mode === 'dark' ? 'light' : 'dark';
    syncButton();
    try { localStorage.setItem('sheepycrunch/a', root.dataset.mode); } catch {}
    reveal(panel, 0, true);
  });

  panel.querySelector('.lid').decode().then(() => {
    lidReady = true;
    if (panel.dataset.state === 'complete') panel.classList.add('can-blink');
  }).catch(() => {});

  objects.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
  objects.forEach((el, order) => reveal(el, order));
})();
