// ==UserScript==
// @name         NotebookLM 思维导图工具
// @namespace    codex.notebook-mindmap
// @version      1.0.2
// @description  一键展开或收起，预览、复制和下载 Markdown，或下载原生图片。
// @match        https://notebook.google.com/*
// @match        https://notebooklm.google.com/*
// @match        https://*.scf.usercontent.goog/notebooklm-apps/shim.html*
// @run-at       document-idle
// @grant        unsafeWindow
// @grant        GM.setClipboard
// ==/UserScript==

(() => {
  'use strict';

  const notebookOrigins = new Set(['https://notebook.google.com', 'https://notebooklm.google.com']);
  const frameHost = /^(?:[a-z0-9-]+\.)scf\.usercontent\.goog$/;
  const shimPath = '/notebooklm-apps/shim.html';
  const channel = 'notebook-mindmap-tools';
  const helperPrefix = '#notebook-mindmap-helper=';
  const itemSelector = '[role="treeitem"]';
  const svgSelector = 'svg[role="tree"]';
  const core = 'nmtools';
  const normalize = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();
  const textOf = (element) => normalize(element?.textContent);
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function until(read, duration = 3500) {
    const end = Date.now() + duration;
    do {
      const result = read();
      if (result) return result;
      await pause(55);
    } while (Date.now() < end);
    return null;
  }

  function make(doc, tag, className, text) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function button(doc, text, onClick) {
    const element = make(doc, 'button', core + '-button', text);
    element.type = 'button';
    element.addEventListener('click', onClick);
    return element;
  }

  function iconButton(root, icon) {
    return [...root.querySelectorAll('button')].find((element) =>
      textOf(element.querySelector('mat-icon, [role="img"]')) === icon);
  }

  function mapControls(doc) {
    const svg = doc.querySelector(svgSelector);
    if (!svg?.querySelector(itemSelector)) return null;
    const bulk = iconButton(doc, 'expand_all') || iconButton(doc, 'collapse_all') ||
      [...doc.querySelectorAll('button.expand-collapse-all-button-top')].find((b) => !/download/i.test(b.ariaLabel));
    const image = doc.querySelector('button[aria-label="Download mindmap as image"]') || iconButton(doc, 'download');
    return bulk && image ? { svg, bulk, image } : null;
  }

  function treeFromSvg(svg) {
    // The generated SVG groups nodes by level. Each branch exposes its child count in its ARIA label.
    const levels = [];
    for (const element of svg.querySelectorAll(itemSelector)) {
      const level = Number(element.getAttribute('aria-level'));
      const label = element.getAttribute('aria-label') ?? '';
      const name = textOf(element.querySelector('.node-name'));
      const open = element.getAttribute('aria-expanded');
      const suffix = label.startsWith(name) ? label.slice(name.length) : label;
      const count = open === null ? 0 : Number(suffix.match(/,\s*(\d+)\s+child(?:ren)?\s*$/i)?.[1]);
      const offset = Number(element.getAttribute('transform')?.match(
        /translate\(\s*[-+\d.e]+\s*[, ]\s*([-+\d.e]+)\s*\)/i,
      )?.[1]);
      if (!Number.isInteger(level) || level < 1 || level > 200 || !name ||
          !Number.isInteger(count) || (open !== null && count < 1)) return null;
      (levels[level - 1] ??= []).push({ name, count, open: open === 'true', offset, element, children: [] });
    }
    if (levels[0]?.length !== 1) return null;

    for (let index = 0; index < levels.length; index++) {
      const nodes = levels[index];
      if (!nodes) return null;
      const next = levels[index + 1] ?? [];
      // Sort before attaching so nodes expanded in a different DOM order keep their visual order.
      if (next.every((node) => Number.isFinite(node.offset))) {
        next.sort((first, second) => first.offset - second.offset);
      }
      let start = 0;
      for (const node of nodes) {
        if (!node.open) continue;
        node.children = next.slice(start, start + node.count);
        if (node.children.length !== node.count) return null;
        start += node.count;
      }
      if (start !== next.length) return null;
    }
    return levels[0][0];
  }

  function hasClosedBranches(tree) {
    return (tree.count > 0 && !tree.open) || tree.children.some(hasClosedBranches);
  }

  function toggleBranch(node) {
    const disclosure = node.element.querySelector('circle');
    if (!disclosure) throw new Error('找不到分支的展开按钮。');
    disclosure.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  }

  async function settledTree(doc, accept = () => true) {
    let previous = '';
    return until(() => {
      const controls = mapControls(doc);
      if (!controls) return null;
      const tree = treeFromSvg(controls.svg);
      const position = [...controls.svg.querySelectorAll(itemSelector)].map((el) =>
        [el.getAttribute('aria-label'), el.getAttribute('aria-expanded'), el.getAttribute('transform')].join('\t'),
      ).join('\n');
      const stable = position === previous;
      previous = position;
      return stable && tree && accept(tree) ? tree : null;
    });
  }

  async function restoreBranches(doc, original, path = []) {
    const tree = await settledTree(doc);
    if (!tree) throw new Error('无法恢复导图的折叠状态。');
    const node = path.reduce((parent, index) => parent?.children[index], tree);
    if (!node || node.name !== original.name || node.count !== original.count) {
      throw new Error('导图已切换，无法恢复原有分支。');
    }
    if (original.open !== node.open) toggleBranch(node);
    if (!original.open) return;
    for (const [index, child] of original.children.entries()) {
      if (child.open) await restoreBranches(doc, child, [...path, index]);
    }
  }

  async function readFullTree(doc) {
    const original = await settledTree(doc);
    if (!original) throw new Error('无法读取导图的节点层级。');
    if (!hasClosedBranches(original)) return original;
    const { bulk } = mapControls(doc);
    bulk.click();
    try {
      const expanded = await settledTree(doc, (tree) => !hasClosedBranches(tree));
      if (!expanded) throw new Error('导图未完成展开，无法导出完整的树。');
      return expanded;
    } finally {
      const map = mapControls(doc);
      if (map && (iconButton(doc, 'collapse_all') || !map.svg.querySelector('[aria-expanded="false"]'))) {
        map.bulk.click();
        await restoreBranches(doc, original);
      }
    }
  }

  function serializeTree(node) {
    return { name: node.name, children: node.children.map(serializeTree) };
  }

  function outline(tree) {
    const blocks = [{ text: tree.name, level: 1 }];
    function walkChildren(node, path) {
      let leafNumber = 0;
      let list;
      for (const [index, child] of node.children.entries()) {
        if (child.children.length) {
          list = undefined;
          const childPath = [...path, index + 1];
          blocks.push({ text: childPath.join('.') + '. ' + child.name, level: childPath.length + 1 });
          walkChildren(child, childPath);
        } else {
          leafNumber++;
          if (!list) {
            list = { start: leafNumber, items: [] };
            blocks.push(list);
          }
          list.items.push(child.name);
        }
      }
    }
    walkChildren(tree, []);
    return blocks;
  }

  function markdown(tree) {
    const escapeInline = (text) => text.replace(/[\\`*_{}\[\]<>#!|~&]/g, '\\$&');
    return outline(tree).map(({ text, level, start, items }) => {
      if (items) {
        return items.map((item, index) => {
          const literal = escapeInline(item).replace(/^(?:\d+([.)])(?=\s)|([+-]))/, (whole, punctuation) =>
            punctuation ? whole.slice(0, -1) + '\\' + punctuation : '\\' + whole);
          return (start + index) + '. ' + literal;
        }).join('\n');
      }
      const literal = escapeInline(text);
      return level > 6 ? '**' + literal + '**' : '#'.repeat(level) + ' ' + literal;
    }).join('\n\n') + '\n';
  }

  function yamlString(text) {
    return JSON.stringify(text).replace(/[\u0085\u2028\u2029]/g, (character) =>
      '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
  }

  function documentMarkdown(tree, notebookLink, links, abstract) {
    const linkField = links.length > 1 ? ['link:', ...links.map((url) => '  - ' + yamlString(url))] :
      ['link: ' + (links.length ? yamlString(links[0]) : 'null')];
    return [
      '---',
      'notebook_link: ' + yamlString(notebookLink),
      ...linkField,
      'abstract: ' + (abstract ? yamlString(abstract) : 'null'),
      '---',
      '',
      markdown(tree),
    ].join('\n');
  }

  function sourceUrl(raw) {
    try {
      const url = new URL(raw, location.href);
      if (!['https:', 'http:'].includes(url.protocol) || notebookOrigins.has(url.origin)) return null;
      if (url.hostname === 'www.google.com' && url.pathname === '/url') {
        const target = url.searchParams.get('q') || url.searchParams.get('url');
        return target && /^https?:\/\//i.test(target) ? new URL(target).href : null;
      }
      return url.href;
    } catch {
      return null;
    }
  }

  function readSourceLink(viewer) {
    const anchor = viewer.querySelector('.source-title-link[href], a.source-link-button[href]');
    const link = anchor && sourceUrl(anchor.href);
    if (link) return link;
    for (const iframe of viewer.querySelectorAll('iframe[src]')) {
      const url = new URL(iframe.src);
      const id = url.pathname.match(/^\/embed\/([\w-]{11})\/?$/)?.[1];
      if (id && /^(?:www\.)?youtube(?:-nocookie)?\.com$/.test(url.hostname)) {
        return 'https://www.youtube.com/watch?v=' + id;
      }
    }
    const opener = viewer.querySelector('button.source-link-button');
    if (!opener || opener.disabled) return null;

    // This native button opens the original source synchronously. Read the URL without opening a tab.
    const page = typeof unsafeWindow === 'undefined' ? window : unsafeWindow;
    const open = page.open;
    let captured = null;
    const capture = (url) => {
      captured = sourceUrl(url);
      return null;
    };
    try {
      page.open = capture;
      if (page.open === capture) opener.click();
    } catch {
      return null;
    } finally {
      if (page.open === capture) page.open = open;
    }
    return captured;
  }

  function startHelper(topOrigin, token) {
    let boundImage = null;
    let nativeImage = false;
    let busy = false;
    const send = (message) => window.parent.postMessage({ channel, token, ...message }, topOrigin);

    const onDownload = (event) => {
      if (nativeImage || event.currentTarget.disabled) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      send({ action: 'choose-download' });
    };

    window.addEventListener('message', async (event) => {
      const data = event.data;
      if (event.source !== window.parent || event.origin !== topOrigin ||
          data?.channel !== channel || data.token !== token) return;
      const reply = (value) => send({ action: 'reply', id: data.id, value });
      try {
        const target = window.parent.frames[data.frameIndex];
        const href = target?.location.href;
        if (!href?.startsWith('blob:' + location.origin + '/') && !href?.startsWith(location.origin + '/')) {
          if (data.action === 'probe') return;
          throw new Error('当前导图仍在加载。');
        }
        const doc = target.document;
        const map = mapControls(doc);
        if (!map) {
          if (data.action === 'probe') return;
          throw new Error('未找到当前思维导图。');
        }
        if (boundImage !== map.image) {
          boundImage?.removeEventListener('click', onDownload, true);
          boundImage = map.image;
          boundImage.addEventListener('click', onDownload, true);
        }
        if (data.action === 'probe') {
          send({ action: 'ready', expanded: !map.svg.querySelector('[aria-expanded="false"]'), image: !map.image.disabled });
          return;
        }
        if (busy) throw new Error('正在读取思维导图。');
        busy = true;
        try {
          if (data.action === 'toggle') {
            map.bulk.click();
            reply(null);
          } else if (data.action === 'tree') {
            reply(serializeTree(await readFullTree(doc)));
          } else if (data.action === 'image') {
            if (map.image.disabled) throw new Error('Notebook 当前未开放图片下载。');
            nativeImage = true;
            try {
              map.image.click();
            } finally {
              nativeImage = false;
            }
            reply(null);
          }
        } finally {
          busy = false;
        }
      } catch (error) {
        if (data.action !== 'probe') send({ action: 'reply', id: data.id, error: error.message });
      }
    });
  }

  function startNotebook() {
    const css = make(document, 'style');
    css.textContent = `
      .${core}-toolbar { display:inline-flex; align-items:center; justify-content:flex-end; flex:0 0 auto; gap:4px; margin-inline:4px; }
      .${core}-button { font-family:inherit; font-size:12px; font-weight:500; line-height:1.25; white-space:nowrap;
        color:var(--mat-sys-on-surface, CanvasText); background:transparent; border:1px solid currentColor; border-radius:999px; padding:6px 9px; cursor:pointer; }
      .${core}-button:hover { background-color:color-mix(in srgb, currentColor 9%, transparent); }
      .${core}-button:focus-visible { outline:2px solid Highlight; outline-offset:2px; }
      .${core}-button:disabled { opacity:.45; cursor:default; }
      .${core}-toolbar [aria-pressed="true"] { background-color:color-mix(in srgb, currentColor 13%, transparent); }
      .${core}-header { flex-wrap:wrap !important; }
      .${core}-header .artifact-title-form { min-width:0; }
      .${core}-position { position:relative; }
      .${core}-preview { position:absolute; z-index:2; inset:0; overflow:auto; box-sizing:border-box; padding:16px clamp(12px,4%,36px);
        background:var(--mat-sys-surface, Canvas); color:var(--mat-sys-on-surface, CanvasText); }
      .${core}-preview article { max-width:74ch; margin-inline:auto; overflow-wrap:anywhere; line-height:1.6; }
      .${core}-preview h1 { font-size:1.65rem; }
      .${core}-preview h2 { font-size:1.3rem; margin-top:1.4em; }
      .${core}-preview h3, .${core}-preview h4, .${core}-preview h5, .${core}-preview h6 { font-size:1.05rem; }
      .${core}-preview p { margin:0.65em 0; }
      .${core}-preview ol { list-style:decimal outside; margin:0.55em 0 0.95em; padding-inline-start:1.8em; }
      .${core}-preview li + li { margin-block-start:0.2em; }
      .${core}-preview-actions { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:6px; }
      .${core}-dialog { border:1px solid color-mix(in srgb, currentColor 25%, transparent); border-radius:16px; color:var(--mat-sys-on-surface, CanvasText);
        background:var(--mat-sys-surface, Canvas); padding:20px; max-width:calc(100vw - 48px); }
      .${core}-dialog::backdrop { background:#0005; }
      .${core}-dialog h2 { font-size:16px; margin:0 0 14px; }
      .${core}-dialog-actions { display:flex; flex-wrap:wrap; gap:8px; }
      .${core}-status { position:fixed; z-index:2147483647; right:16px; bottom:16px; max-width:min(420px,calc(100vw - 32px));
        padding:10px 14px; border-radius:8px; color:var(--mat-sys-on-surface, CanvasText); background:var(--mat-sys-surface, Canvas);
        box-shadow:0 4px 18px #0004; border:1px solid color-mix(in srgb, currentColor 25%, transparent); }
      .${core}-status:empty { display:none; }
    `;
    document.head.append(css);
    const status = make(document, 'div', core + '-status');
    status.setAttribute('role', 'status');
    document.body.append(status);
    let statusTimer;
    let active = null;
    let serial = 0;

    function notify(message) {
      if (status.textContent !== message) status.textContent = message;
      clearTimeout(statusTimer);
      if (message) statusTimer = setTimeout(() => { status.textContent = ''; }, 6000);
    }

    function findFrame() {
      for (const frame of document.querySelectorAll('artifact-viewer app-viewer iframe[src]')) {
        const url = new URL(frame.src);
        if (url.protocol === 'https:' && frameHost.test(url.hostname) && url.pathname === shimPath &&
            url.searchParams.get('origin') === location.origin && frame.getClientRects().length) return { frame, url };
      }
      return null;
    }

    function post(state, action, id) {
      const frameIndex = Array.from(window.frames).indexOf(state.frame.contentWindow);
      if (frameIndex < 0) throw new Error('思维导图已关闭。');
      state.helper.contentWindow.postMessage({ channel, token: state.token, action, id, frameIndex }, state.origin);
    }

    function request(state, action) {
      return new Promise((resolve, reject) => {
        if (active !== state) return reject(new Error('思维导图已切换。'));
        const id = ++serial;
        const timer = setTimeout(() => {
          state.pending.delete(id);
          reject(new Error('导图响应超时，请重新打开导图后重试。'));
        }, 12000);
        state.pending.set(id, {
          resolve(value) { clearTimeout(timer); resolve(value); },
          reject(error) { clearTimeout(timer); reject(error); },
        });
        try {
          post(state, action, id);
        } catch (error) {
          clearTimeout(timer);
          state.pending.delete(id);
          reject(error);
        }
      });
    }

    function closePreview(state) {
      state.preview?.remove();
      state.preview = null;
      state.previewTree = null;
      state.frame.style.visibility = state.visibility ?? '';
      state.visibility = undefined;
      state.view.textContent = 'Markdown';
      state.view.setAttribute('aria-pressed', 'false');
    }

    function showPreview(state, tree) {
      const container = state.frame.closest('.app-frame-container') || state.frame.parentElement;
      if (getComputedStyle(container).position === 'static') container.classList.add(core + '-position');
      const preview = make(document, 'section', core + '-preview');
      preview.setAttribute('aria-label', 'Markdown 视图');
      preview.tabIndex = 0;
      const actions = make(document, 'div', core + '-preview-actions');
      actions.append(
        button(document, '下载', () => chooseDownload(state)),
        button(document, '复制 Markdown', () => perform(state, () => copyMarkdown(state))),
      );
      const article = make(document, 'article');
      for (const { text, level, start, items } of outline(tree)) {
        if (items) {
          const list = make(document, 'ol');
          if (start > 1) list.start = start;
          list.append(...items.map((item) => make(document, 'li', '', item)));
          article.append(list);
          continue;
        }
        const element = make(document, level <= 6 ? 'h' + level : 'p');
        if (level > 6) element.append(make(document, 'strong', '', text));
        else element.textContent = text;
        article.append(element);
      }
      preview.append(actions, article);
      container.append(preview);
      state.visibility = state.frame.style.visibility;
      state.frame.style.visibility = 'hidden';
      state.preview = preview;
      state.previewTree = tree;
      state.view.textContent = '导图视图';
      state.view.setAttribute('aria-pressed', 'true');
      preview.focus({ preventScroll: true });
    }

    function updateButtons(state) {
      state.toggle.textContent = state.expanded ? '全部收起' : '全部展开';
      state.toggle.disabled = state.busy || Boolean(state.preview);
      state.view.disabled = state.busy;
      state.preview?.querySelectorAll('button').forEach((control) => { control.disabled = state.busy; });
    }

    async function perform(state, action) {
      if (state.busy || active !== state) return;
      state.busy = true;
      updateButtons(state);
      try {
        await action();
      } catch (error) {
        notify(error.message || '操作失败，请重新打开思维导图后重试。');
      } finally {
        state.busy = false;
        updateButtons(state);
      }
    }

    function installToolbar(state) {
      const viewer = state.frame.closest('artifact-viewer');
      const header = viewer.querySelector('.artifact-header');
      if (!header) return;
      if (!state.toolbar) {
        state.toolbar = make(document, 'div', core + '-toolbar');
        state.toolbar.setAttribute('role', 'group');
        state.toolbar.setAttribute('aria-label', '思维导图工具');
        state.toggle = button(document, '全部展开', () => perform(state, () => request(state, 'toggle')));
        state.view = button(document, 'Markdown', () => perform(state, async () => {
          if (state.preview) closePreview(state);
          else showPreview(state, await request(state, 'tree'));
        }));
        state.view.setAttribute('aria-label', '切换 Markdown 视图');
        state.view.setAttribute('aria-pressed', 'false');
        state.toolbar.append(state.toggle, state.view);
      }
      if (state.toolbar.parentElement !== header) {
        header.classList.add(core + '-header');
        const firstAction = header.querySelector(':scope > button');
        header.insertBefore(state.toolbar, firstAction);
      }
      updateButtons(state);
    }

    function notebookSummary() {
      const summary = document.querySelector('chat-panel .notebook-summary .summary-content, chat-panel .notebook-summary');
      if (!summary) return '';
      const paragraphs = [...summary.querySelectorAll('p, li')].map(textOf).filter(Boolean);
      return paragraphs.length ? paragraphs.join('\n\n') : textOf(summary);
    }

    async function sourceLinks(viewer) {
      const attribution = () => viewer.querySelector('.source-attribution-button button');
      const choices = () => [...document.querySelectorAll('source-attribution-panel button.source-chip')];
      const header = viewer.querySelector('.artifact-header');
      const wasExpanded = Boolean(header && iconButton(header, 'collapse_content'));
      const oldSource = document.querySelector('source-viewer');
      const oldTitle = textOf(oldSource?.querySelector('.source-title-link, .source-title-container'));
      const closeSource = () => {
        if (!document.querySelector('source-viewer')) return;
        const sourceHeader = document.querySelector('section.source-panel > .panel-header');
        if (sourceHeader) iconButton(sourceHeader, 'collapse_content')?.click();
      };
      if (!attribution()) return [];
      const urls = [];
      try {
        attribution().click();
        const initial = await until(() => choices().length || null, 1800);
        for (let index = 0; index < (initial ?? 0); index++) {
          if (!choices().length) attribution()?.click();
          const choice = await until(() => choices()[index], 1800);
          if (!choice) break;
          const title = textOf(choice.querySelector('.source-title'));
          choice.click();
          const source = await until(() => {
            const details = document.querySelector('source-viewer');
            const current = textOf(details?.querySelector('.source-title-link, .source-title-container'));
            return details && (!title || current === title) ? details : null;
          }, 1800);
          if (source) {
            const url = readSourceLink(source);
            if (url) urls.push(url);
          }
        }
      } finally {
        if (choices().length) attribution()?.click();
        const currentTitle = textOf(document.querySelector('source-viewer .source-title-link, source-viewer .source-title-container'));
        if (!oldSource || currentTitle !== oldTitle) {
          closeSource();
          if (oldTitle) {
            const oldButton = await until(() => [...document.querySelectorAll('button.source-stretched-button')]
              .find((item) => normalize(item.ariaLabel) === oldTitle || textOf(item) === oldTitle), 650);
            oldButton?.click();
          }
        }
        const currentHeader = viewer.querySelector('.artifact-header');
        if (wasExpanded && currentHeader) iconButton(currentHeader, 'expand_content')?.click();
      }
      return [...new Set(urls)];
    }

    async function prepareMarkdown(state) {
      const currentPath = location.pathname;
      const tree = state.previewTree ?? await request(state, 'tree');
      const viewer = state.frame.closest('artifact-viewer');
      const abstract = notebookSummary();
      const notebookPath = currentPath.match(/^\/(?:u\/\d+\/)?notebook\/[^/]+/)?.[0];
      if (!notebookPath) throw new Error('当前笔记本链接不可用。');
      const notebookLink = location.origin + notebookPath;
      const rawTitle = viewer.querySelector('.artifact-title')?.value || tree.name;
      const filename = rawTitle.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 110) || 'mindmap';
      notify('正在读取笔记本摘要和导图来源…');
      const links = await sourceLinks(viewer);
      if (active !== state || location.pathname !== currentPath) throw new Error('当前思维导图已切换。');
      return { text: documentMarkdown(tree, notebookLink, links, abstract), filename: filename + '.md' };
    }

    async function copyMarkdown(state) {
      const { text } = await prepareMarkdown(state);
      try {
        await GM.setClipboard(text, 'text');
      } catch {
        throw new Error('无法写入剪贴板。');
      }
      notify('已复制 Markdown。');
    }

    async function downloadMarkdown(state) {
      const { text, filename } = await prepareMarkdown(state);
      const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = make(document, 'a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify('已准备 Markdown 下载。');
    }

    function chooseDownload(state) {
      if (!state.toolbar || state.dialog?.open || state.busy) return;
      const dialog = make(document, 'dialog', core + '-dialog');
      dialog.setAttribute('aria-label', '下载思维导图');
      const actions = make(document, 'div', core + '-dialog-actions');
      const choose = (action) => {
        dialog.close();
        void perform(state, action);
      };
      const image = button(document, '下载图片', () => choose(() => request(state, 'image')));
      image.disabled = !state.image;
      actions.append(button(document, '下载 Markdown 树', () => choose(() => downloadMarkdown(state))),
        image, button(document, '取消', () => dialog.close()));
      dialog.append(make(document, 'h2', '', '下载思维导图'), actions);
      dialog.addEventListener('close', () => dialog.remove(), { once: true });
      document.body.append(dialog);
      state.dialog = dialog;
      dialog.showModal();
    }

    window.addEventListener('message', (event) => {
      const state = active;
      const data = event.data;
      if (!state || event.origin !== state.origin || event.source !== state.helper.contentWindow ||
          data?.channel !== channel || data.token !== state.token) return;
      if (data.action === 'ready') {
        state.expanded = data.expanded;
        state.image = data.image;
        installToolbar(state);
      } else if (data.action === 'choose-download') {
        chooseDownload(state);
      } else if (data.action === 'reply') {
        const pending = state.pending.get(data.id);
        state.pending.delete(data.id);
        if (data.error) pending?.reject(new Error(data.error));
        else pending?.resolve(data.value);
      }
    });

    function scan() {
      const match = findFrame();
      if (active && active.frame !== match?.frame) {
        const state = active;
        active = null;
        if (state.preview) closePreview(state);
        state.dialog?.remove();
        state.toolbar?.parentElement?.classList.remove(core + '-header');
        state.toolbar?.remove();
        state.helper.remove();
        state.pending.forEach((pending) => pending.reject(new Error('思维导图已切换。')));
        state.pending.clear();
      }
      if (!match) return;
      if (!active) {
        const { frame, url } = match;
        const helper = make(document, 'iframe');
        const token = crypto.randomUUID();
        // The vendor's HTTPS shim and its blob document share an origin. The helper uses that
        // normal DOM access while leaving the actual iframe sandbox, navigation and CSP in place.
        url.hash = helperPrefix + token;
        helper.hidden = true;
        helper.style.display = 'none';
        helper.title = 'NotebookLM mind map helper';
        helper.setAttribute('sandbox', 'allow-scripts allow-same-origin');
        helper.src = url.href;
        active = { frame, helper, token, origin: url.origin, pending: new Map(), busy: false };
        document.body.append(helper);
      }
      post(active, 'probe');
    }

    scan();
    setInterval(scan, 450);
  }

  if (window === window.top && notebookOrigins.has(location.origin)) {
    startNotebook();
  } else if (window.parent === window.top && frameHost.test(location.hostname) &&
      location.pathname === shimPath && location.hash.startsWith(helperPrefix)) {
    const origin = new URLSearchParams(location.search).get('origin');
    if (notebookOrigins.has(origin)) startHelper(origin, location.hash.slice(helperPrefix.length));
  }
})();
