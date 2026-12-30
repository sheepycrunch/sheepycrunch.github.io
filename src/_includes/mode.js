try {
  const mode = localStorage.getItem('sheepycrunch/a');
  if (mode === 'dark' || mode === 'light') document.documentElement.dataset.mode = mode;
} catch {}
