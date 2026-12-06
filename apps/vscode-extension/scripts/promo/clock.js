(() => {
  'use strict';
  const realRaf = window.requestAnimationFrame.bind(window);
  const realSetTimeout = window.setTimeout.bind(window);
  const EPOCH = Date.UTC(2026, 10, 14, 12);
  let now = 0, nextId = 1, seed = 0x5eed, frames = new Map();
  const timers = new Map();

  performance.now = () => now;
  Date.now = () => EPOCH + now;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
  window.requestAnimationFrame = (cb) => {
    const id = nextId++;
    frames.set(id, cb);
    return id;
  };
  window.cancelAnimationFrame = (id) => frames.delete(id);
  const addTimer = (callback, ms, args, repeat) => {
    const id = nextId++;
    if (typeof callback === 'function') {
      const delay = Math.max(repeat ? 1 : 0, Number(ms) || 0);
      timers.set(id, { at: now + delay, callback, args, every: repeat ? delay : 0 });
    }
    return id;
  };
  window.setTimeout = (cb, ms, ...args) => addTimer(cb, ms, args, false);
  window.setInterval = (cb, ms, ...args) => addTimer(cb, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => timers.delete(id);

  const run = (cb, args) => {
    try {
      cb(...args);
    } catch (e) {
      console.error(e);
    }
  };
  function advance(until) {
    for (;;) {
      let next = null;
      for (const [id, t] of timers) if (t.at <= until && (!next || t.at < next[1].at)) next = [id, t];
      if (!next) break;
      const [id, t] = next;
      now = Math.max(now, t.at);
      if (t.every) t.at += t.every;
      else timers.delete(id);
      run(t.callback, t.args);
    }
    now = Math.max(now, until);
  }
  function frame() {
    const due = frames;
    frames = new Map();
    for (const cb of due.values()) run(cb, [now]);
    return frames.size;
  }

  window.__promoClock = {
    advance, frame, now: () => now,
    painted: () => new Promise((r) => realRaf(() => r())),
    settle: () => new Promise((r) => realSetTimeout(r, 0)),
  };
})();
