(() => {
  'use strict';
  const workbench = document.querySelector('.monaco-workbench'), panesRoot = document.querySelector('.panes');
  const style = document.getElementById('woodfish-css'), clock = window.__promoClock;
  const scale = window.__PROMO_SCALE ?? 1, born = new WeakMap();
  let last = { palette: null, css: null, panes: [] };
  const paneSig = (p) => `${p.woodfish}|${p.label ?? ''}|${p.className ?? ''}`;

  function createPane(pane) {
    const el = document.createElement('div');
    el.className = `pane ${pane.className ?? ''}`;
    if (pane.label) {
      const label = Object.assign(document.createElement('div'), { className: 'pane-label', textContent: pane.label });
      el.append(label);
    }
    const ed = document.createElement('div');
    ed.className = `${pane.woodfish ? 'editor monaco-editor' : 'editor plain-editor'}${pane.cursor ? ' focused' : ''}`;
    ed.innerHTML = '<textarea class="inputarea" tabindex="0"></textarea><div class="view-lines"></div><div class="cursors-layer"></div>';
    el.append(ed);
    return el;
  }

  function applyPanes(panes) {
    const sigs = panes.map(paneSig);
    if (sigs.length !== last.panes.length || sigs.some((s, i) => s !== last.panes[i]?.signature)) {
      panesRoot.replaceChildren(...panes.map(createPane));
      last.panes = sigs.map((signature) => ({ signature, html: null, typed: null }));
    }
    panes.forEach((pane, i) => {
      const el = panesRoot.children[i], input = el.querySelector('.inputarea'), prev = last.panes[i];
      if (pane.cursor && document.activeElement !== input) input.focus();
      if (pane.cursor && pane.typed !== null && prev.typed !== null && pane.typed > prev.typed) {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      }
      prev.typed = pane.typed;
      if (prev.html !== pane.html) {
        el.querySelector('.view-lines').innerHTML = pane.html;
        prev.html = pane.html;
      }
      const cursors = el.querySelector('.cursors-layer'), want = Boolean(pane.cursor);
      if (want !== (cursors.childElementCount > 0)) cursors.innerHTML = want ? '<div class="cursor"></div>' : '';
      let slot = el.querySelector('.suggest-slot');
      if (pane.suggest && !slot) {
        slot = Object.assign(document.createElement('div'), { className: 'suggest-slot', innerHTML: window.__SUGGEST_HTML });
        el.querySelector('.editor').append(slot);
      } else if (!pane.suggest && slot) {
        slot.remove();
        slot = null;
      }
      if (slot) slot.querySelectorAll('.monaco-list-row').forEach((r, ri) => r.classList.toggle('focused', ri === pane.suggest.selected));
    });
  }

  function placeWidgets() {
    for (const pane of panesRoot.children) {
      const anchor = pane.querySelector('.caret-anchor');
      if (!anchor) continue;
      const box = pane.querySelector('.editor').getBoundingClientRect(), rect = anchor.getBoundingClientRect();
      const cursor = pane.querySelector('.cursor'), suggest = pane.querySelector('.suggest-slot');
      if (cursor) {
        cursor.style.left = `${rect.left - box.left}px`;
        cursor.style.top = `${rect.top - box.top + 6 * scale}px`;
      }
      if (suggest) {
        suggest.style.left = `${rect.left - box.left - 40 * scale}px`;
        suggest.style.top = `${rect.bottom - box.top + 6 * scale}px`;
      }
    }
  }

  const painted = () =>
    [...document.querySelectorAll('.monaco-editor .view-lines span[class*="mtk"]')].every(
      (s) => s.dataset.woodfishOverlayToken === 'true' || s.textContent === ''
    );
  const rectOf = (el) => {
    const b = el?.getBoundingClientRect();
    return b && (b.width || b.height) ? [b.left, b.top, b.width, b.height] : null;
  };

  window.__woodfishPromo = {
    async apply(state) {
      const paletteChanged = state.palette !== last.palette;
      if (paletteChanged) {
        document.documentElement.dataset.palette = workbench.dataset.palette = state.palette;
        workbench.classList.toggle('vs', Boolean(state.light));
        last.palette = state.palette;
      }
      if (state.css !== last.css) {
        style.textContent = window.__WOODFISH_CSS[state.css];
        last.css = state.css;
      }
      applyPanes(state.panes);
      window.__promoEffectsHash = state.effectsHash ?? window.__promoEffectsHash;
      if (paletteChanged) globalThis.__woodfishOverlayController?.refresh();
      await clock.settle();
      placeWidgets();
      await clock.settle();
      clock.advance(state.timeMs);
      clock.frame();
      await clock.settle();
      for (let i = 0; i < 12 && !painted(); i += 1) {
        clock.frame();
        await clock.settle();
      }
      for (const a of document.getAnimations()) {
        if (!born.has(a)) born.set(a, state.timeMs);
        a.pause();
        a.currentTime = Math.max(0, state.timeMs - born.get(a));
      }
      await clock.painted();
      return painted()
        ? { window: [0, 0, innerWidth, innerHeight], cursor: rectOf(document.querySelector('.monaco-editor.focused .cursor')), code: rectOf(panesRoot) }
        : null;
    },
  };
})();
