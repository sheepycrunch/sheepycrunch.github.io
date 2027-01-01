// Only the runway between Home and the first line of the archive snaps.
// Advance it in the atmosphere's rAF, before projecting that same frame.
const dive = (() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;
  let end = uwZone.offsetTop;
  let last = window.scrollY;
  let origin = last >= end ? 1 : 0;
  let motion = null;
  let touching = false;
  let firstTouch;
  let releasedAt = -Infinity;
  let interruptedAt = null;
  let settleAt = 0;
  let paging = false;

  const threshold = () => Math.min(100, Math.max(48, end * 0.09));

  function go(y) {
    window.scrollTo({ top: y, behavior: 'instant' });
    last = window.scrollY;
  }

  function stop() {
    if (!motion) return;
    motion = null;
    root.classList.remove('diving');
  }

  // Explicit navigation owns the viewport, including during a return stroke.
  function jump(side) {
    stop();
    interruptedAt = null;
    origin = side;
    end = uwZone.offsetTop;
    go(side * end);
  }

  function resize() {
    const next = uwZone.offsetTop;
    if (next === end) return;
    const landed = Math.abs(last - end) < 1;
    end = next;
    if (landed) jump(1);
    else if (motion) start(motion.side, motion.returning);
  }

  function start(side, returning = false) {
    interruptedAt = null;
    if (reduced.matches || !window.__getScrollS) return jump(side);
    const from = window.scrollY;
    const distance = Math.abs(side * end - from) / end;
    const time = performance.now();
    // The compositor can keep flinging past the camera and into a long post.
    // Stop that gesture only after it commits, and release at the endpoint.
    if (!returning && (touching || (from > 0 && from < end && time - releasedAt < 300))) {
      root.classList.add('diving');
    }
    motion = { side, from, returning, elapsed: 0, time, duration: 145 + 350 * distance };
  }

  function tick(now) {
    const y = window.scrollY;
    // No blocking wheel listener and no camera writes while reading.
    if (paging !== (y <= end)) {
      paging = y <= end;
      if (paging) {
        addEventListener('wheel', wheel, { passive: false });
        addEventListener('keydown', pageKey);
      } else {
        removeEventListener('wheel', wheel);
        removeEventListener('keydown', pageKey);
      }
    }
    if (y !== last) {
      settleAt = now + 110;
      last = y;
      if (motion?.returning) stop();
      if (y <= 0 || y > end - 1) {
        origin = y > end - 1 ? 1 : 0;
        stop();
        interruptedAt = null;
      } else if (interruptedAt !== null) {
        if (Math.abs(y - interruptedAt) >= 24) start(y > interruptedAt ? 1 : 0);
      } else if (!motion && Math.abs(y - origin * end) >= threshold()) {
        start(1 - origin);
      }
    }
    if (!motion && y > 0 && y <= end - 1 && !touching && now >= settleAt) start(origin, true);

    if (motion) {
      const m = motion;
      // Keep a slow frame from skipping the wave as it passes over the lens.
      m.elapsed += Math.max(0, Math.min(24, now - m.time));
      m.time = now;
      const t = reduced.matches ? 1 : Math.min(1, m.elapsed / m.duration);
      const ease = m.returning ? 1 - (1 - t) ** 3 : t + t * t * (1 - t);
      const next = m.from + (m.side * end - m.from) * ease;
      // A continuing swipe can get ahead of the tween. Never pull it back.
      if (m.side ? y > next + 1 : y < next - 1) start(m.side);
      else go(next);
      if (t === 1 || last === m.side * end) {
        origin = m.side;
        stop();
      }
    }
    return Math.min(1, Math.max(0, last / end));
  }

  function commit(e, dy) {
    if (!e.cancelable || e.defaultPrevented) return;
    const y = window.scrollY;
    if (y > end || (dy > 0 ? y >= end : y <= 0)) return;
    e.preventDefault();
    const side = dy > 0 ? 1 : 0;
    if (!motion || motion.side !== side || motion.returning) start(side);
  }

  // A single coalesced move can skip the whole waterline. Only inspect the
  // first sample, while it's cancelable. Small drags keep native scrolling.
  function firstMove(e) {
    if (e.touches.length !== 1) return;
    const dy = firstTouch.clientY - e.touches[0].clientY;
    if (Math.abs(dy) < threshold() || Math.abs(dy) <= Math.abs(firstTouch.clientX - e.touches[0].clientX)) return;
    commit(e, dy);
  }

  addEventListener('touchstart', (e) => {
    touching = true;
    const y = window.scrollY;
    if (y <= end && e.touches.length === 1 && !e.target.closest?.('#monitor, .vol')) {
      firstTouch = e.touches[0];
      addEventListener('touchmove', firstMove, { passive: false, once: true });
    }
    if (motion) {
      interruptedAt = y > 0 && y < end ? y : null;
      origin = y < end / 2 ? 0 : 1;
      stop();
    }
  }, { passive: true });
  function release(e) {
    removeEventListener('touchmove', firstMove);
    firstTouch = null;
    touching = e.touches.length > 0;
    if (!touching) {
      releasedAt = performance.now();
      settleAt = releasedAt + 40;
    }
  }
  addEventListener('touchend', release, { passive: true });
  addEventListener('touchcancel', release, { passive: true });

  // Leave small trackpad deltas native. A large wheel notch can otherwise
  // jump across the whole ocean before the first animation frame.
  function wheel(e) {
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1);
    if (motion?.returning) stop();
    if (motion || Math.abs(dy) >= threshold()) commit(e, dy);
  }

  // Native page steps are large enough to skip the entire crossing.
  function pageKey(e) {
    const space = e.key === ' ';
    if (!space && e.key !== 'PageUp' && e.key !== 'PageDown') return;
    if (e.ctrlKey || e.metaKey || e.altKey || (e.shiftKey && !space)) return;
    if (e.target.isContentEditable || e.target.closest?.('input, select, textarea, button, [role="button"]')) return;
    commit(e, e.key === 'PageUp' || e.shiftKey ? -1 : 1);
  }

  return { tick, start, jump, resize, get end() { return end; } };
})();
