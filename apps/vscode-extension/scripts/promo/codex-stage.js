(() => {
  'use strict';
  const clock = window.__promoClock;
  const root = document.documentElement;
  const q = (s) => document.querySelector(s);
  const threadsRoot = q('.threads'), title = q('.thread-title'), column = q('.column');
  const editor = q('[data-codex-composer-root] [contenteditable="true"]');
  const floating = q('[data-composer-overlay-floating-ui]');
  const slashItems = [...floating.querySelectorAll('[role="option"]')];
  const timeline = q('[data-app-action-timeline-scroll]'), picture = q('.promo-picture'), send = q('.bg-composer-primary');
  const icons = window.__promoIcons, born = new WeakMap();
  const last = { core: null, threads: null, messages: new Map() };
  let controller = null;

  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const effectsFor = (bg) =>
    window.__promoCodexEffects.map((e) => (e.id === 'background' ? { ...e, values: { ...e.values, enabled: bg } } : e));

  async function waitForBackground() {
    for (let i = 0; i < 2000; i += 1) {
      if (getComputedStyle(root).getPropertyValue('--woodfish-background-image').includes('blob:')) return;
      await clock.settle();
    }
    throw new Error('the background picture never loaded');
  }

  async function applyCore(state) {
    const userCss = state.userCss ?? '', bg = state.background !== false, image = state.backgroundImage ?? 'caiyun';
    const key = JSON.stringify([state.palette, state.light, bg, userCss, image]);
    if (key === last.core) return;
    root.setAttribute('data-theme', state.light ? 'light' : 'dark');
    const settings = {
      palette: { dark: state.light ? 'dark' : state.palette, light: state.light ? state.palette : 'light' },
      backgroundImage: image,
      customCss: [],
    };
    if (controller) controller.update(settings, effectsFor(bg), 0, userCss);
    else controller = window.__promoStartCodex(settings, 'userscript', effectsFor(bg), 0, userCss);
    last.core = key;
    if (bg && image !== 'gradient') await waitForBackground();
  }

  function applyThreads(spec) {
    const key = JSON.stringify(spec.items);
    if (key !== last.threads) {
      threadsRoot.innerHTML = spec.items
        .map((item) => `<div data-app-action-sidebar-thread-row><span class="title">${esc(item)}</span></div>`)
        .join('');
      last.threads = key;
    }
    [...threadsRoot.children].forEach((row, i) => {
      if (i === spec.active) row.setAttribute('data-app-action-sidebar-thread-active', 'true');
      else row.removeAttribute('data-app-action-sidebar-thread-active');
      const spinner = row.querySelector('.motion-safe\\:animate-spin');
      if ((i === spec.running) !== Boolean(spinner)) {
        if (spinner) spinner.remove();
        else row.insertAdjacentHTML('beforeend', '<span class="motion-safe:animate-spin"></span>');
      }
    });
  }

  const lineLen = (line) => line.reduce((s, [t]) => s + t.length, 0) + 1;
  const blockLength = (b) => (b[0] === 'code' ? b[2].reduce((s, l) => s + lineLen(l), 0) : b[1].length);

  function createBlock(block) {
    if (block[0] === 'code') {
      const el = document.createElement('div');
      el.setAttribute('data-code-block', 'true');
      el.setAttribute('data-markdown-copy', 'code-block');
      el.innerHTML = `<div class="head">${icons.code}${esc(block[1])}<span class="tools">${icons.split}${icons.copy}</span></div><pre data-code-block-source="true"><code></code></pre>`;
      return el;
    }
    const el = document.createElement(block[0]);
    el.append(document.createTextNode(''));
    return el;
  }

  function updateCode(el, lines, visible) {
    const code = el.querySelector('code');
    let start = 0, count = 0;
    for (const line of lines) {
      if (start >= visible) break;
      count += 1;
      start += lineLen(line);
    }
    let shown = Number(code.dataset.lines ?? 0);
    for (; shown < count; shown += 1) {
      for (const [text, cls] of lines[shown]) {
        if (cls) {
          const span = document.createElement('span');
          span.className = cls;
          span.textContent = text;
          code.append(span);
        } else code.append(text);
      }
      code.append('\n');
    }
    code.dataset.lines = String(shown);
  }

  function createMessage(msg) {
    const el = document.createElement('div');
    el.className = msg.role === 'user' ? 'turn-user' : 'turn-assistant';
    el.innerHTML =
      msg.role === 'user'
        ? `<div data-user-message-bubble>${esc(msg.text)}</div>`
        : `<div data-markdown-text-style="assistant-message"></div><div class="turn-actions" hidden>${icons.copy}${icons.speaker}${icons.thumb}</div>`;
    return { element: el, blocks: [] };
  }

  function updateAssistant(entry, msg) {
    const md = entry.element.firstElementChild;
    let budget = msg.shown ?? Infinity;
    msg.blocks.forEach((block, i) => {
      const len = blockLength(block), vis = Math.max(0, Math.min(len, budget));
      budget -= len;
      let el = entry.blocks[i];
      if (vis <= 0) {
        el?.remove();
        entry.blocks[i] = null;
        return;
      }
      if (!el) {
        el = createBlock(block);
        md.append(el);
        entry.blocks[i] = el;
      }
      if (block[0] === 'code') updateCode(el, block[2], vis);
      else {
        const text = block[1].slice(0, vis);
        if (el.firstChild.data !== text) el.firstChild.data = text;
      }
    });
    entry.element.lastElementChild.hidden = !msg.actions;
  }

  function applyMessages(messages) {
    const ids = messages.map((m) => m.id);
    if (![...last.messages.keys()].every((id, i) => ids[i] === id)) {
      column.replaceChildren();
      last.messages.clear();
    }
    for (const msg of messages) {
      let entry = last.messages.get(msg.id);
      if (!entry) {
        entry = createMessage(msg);
        column.append(entry.element);
        last.messages.set(msg.id, entry);
      }
      if (msg.role === 'assistant') updateAssistant(entry, msg);
    }
  }

  const paragraph = () => editor.querySelector('p');
  function placeCaret(offset) {
    const line = paragraph();
    const node = line.firstChild?.nodeType === Node.TEXT_NODE ? line.firstChild : line;
    const range = document.createRange();
    range.setStart(node, node === line ? 0 : Math.min(offset, node.length));
    range.collapse(true);
    const sel = document.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
  function applyComposer(spec) {
    const want = spec.text ?? '', have = editor.textContent;
    if (spec.focus && document.activeElement !== editor) editor.focus();
    else if (!spec.focus && document.activeElement === editor) editor.blur();
    if (want !== have) {
      if (spec.focus && want.startsWith(have)) {
        placeCaret(have.length);
        document.execCommand('insertText', false, want.slice(have.length));
      } else {
        editor.innerHTML = '<p data-placeholder="和 Codex 一起工作"></p>';
        paragraph().textContent = want;
        if (!want) paragraph().innerHTML = '<br class="ProseMirror-trailingBreak">';
      }
    }
    const line = paragraph();
    line.classList.toggle('is-empty', line.textContent === '');
    if (spec.focus) {
      const sel = document.getSelection();
      const cur = sel.rangeCount && editor.contains(sel.anchorNode) ? sel.anchorOffset : -1;
      const at = spec.caret ?? want.length;
      if (cur !== at) placeCaret(at);
    }
    send.classList.toggle('idle', want === '');
  }

  const rectOf = (el) => {
    if (!el || el.hidden || el.closest('[hidden]')) return null;
    const b = el.getBoundingClientRect();
    return b.width || b.height ? [b.left, b.top, b.width, b.height] : null;
  };
  function anchors() {
    const replies = column.querySelectorAll('[data-markdown-text-style="assistant-message"]');
    const codes = column.querySelectorAll('[data-code-block="true"]');
    return {
      window: [0, 0, innerWidth, innerHeight],
      stream: rectOf(q('[data-woodfish-stream-cursor]')),
      caret: rectOf(q('[data-woodfish-caret]')),
      composer: rectOf(q('[data-composer-body]')),
      thread: rectOf(q('[data-app-action-sidebar-thread-active="true"]')),
      menu: rectOf(floating.firstElementChild),
      column: rectOf(column),
      reply: rectOf(replies[replies.length - 1]?.lastElementChild),
      code: rectOf(codes[codes.length - 1]),
    };
  }
  function pinAnimations(timeMs) {
    for (const a of document.getAnimations()) {
      if (!born.has(a)) born.set(a, timeMs);
      a.pause();
      a.currentTime = Math.max(0, timeMs - born.get(a));
    }
  }
  async function applyPicture(spec) {
    picture.hidden = !spec;
    if (!spec) return;
    picture.style.objectViewBox = spec.viewBox ?? 'none';
    picture.style.left = spec.left ?? '0px';
    picture.style.width = spec.left ? `calc(100% - ${spec.left})` : '100%';
    picture.style.objectFit = spec.viewBox ? 'contain' : 'cover';
    if (picture.getAttribute('src') !== spec.src) {
      picture.src = spec.src;
      await picture.decode();
    }
  }

  window.__woodfishPromo = {
    async apply(state) {
      await applyCore(state);
      await applyPicture(state.picture);
      applyThreads(state.threads);
      title.textContent = state.title ?? '';
      applyMessages(state.messages ?? []);
      applyComposer(state.composer ?? {});
      timeline.scrollTop = timeline.scrollHeight - timeline.clientHeight - (state.scrollBack ?? 0);
      floating.hidden = state.slash == null;
      slashItems.forEach((item, i) => item.setAttribute('aria-selected', String(i === state.slash)));
      await clock.settle();
      await clock.settle();
      clock.advance(state.timeMs);
      clock.frame();
      await clock.settle();
      pinAnimations(state.timeMs);
      await clock.painted();
      return anchors();
    },
  };
})();
