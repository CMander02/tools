// ==UserScript==
// @name         聚合媒体下载
// @namespace    https://github.com/CMander02/tools
// @version      1.8.0
// @description  下载 X、B 站动态与评论、小红书、微博、Pixiv 和 Discord 的媒体。支持分站目录、设备命名、图片元数据和 WebDAV 后台上传。
//
// @homepageURL  https://github.com/CMander02/tools/tree/main/tampermonkey
// @downloadURL  https://raw.githubusercontent.com/CMander02/tools/main/tampermonkey/media-downloader.user.js
// @updateURL    https://raw.githubusercontent.com/CMander02/tools/main/tampermonkey/media-downloader.user.js
//
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://www.bilibili.com/*
// @match        https://space.bilibili.com/*
// @match        https://t.bilibili.com/*
// @match        https://www.xiaohongshu.com/*
// @match        https://weibo.com/*
// @match        https://www.weibo.com/*
// @match        https://s.weibo.com/*
// @match        https://www.pixiv.net/*
// @match        https://discord.com/*
// @match        https://ptb.discord.com/*
// @match        https://canary.discord.com/*
//
// @run-at       document-start
// @sandbox      raw
//
// @grant        unsafeWindow
// @grant        GM_info
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_registerMenuCommand
// @grant        GM_getTab
// @grant        GM_saveTab
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @grant        GM_download
//
// @connect      x.com
// @connect      twitter.com
// @connect      t.co
// @connect      pbs.twimg.com
// @connect      video.twimg.com
// @connect      cdn.syndication.twimg.com
// @connect      hdslb.com
// @connect      bilibili.com
// @connect      b23.tv
// @connect      xhscdn.com
// @connect      xiaohongshu.com
// @connect      xhslink.com
// @connect      weibo.com
// @connect      sinaimg.cn
// @connect      weibocdn.com
// @connect      miaopai.com
// @connect      pximg.net
// @connect      cdn.discordapp.com
// @connect      media.discordapp.net
// @connect      images-ext-1.discordapp.net
// @connect      images-ext-2.discordapp.net
// @connect      *
// ==/UserScript==

// 使用「Chrome 下载目录」时，在 Tampermonkey 管理面板的「设置 → 下载 BETA」配置下载模式和文件扩展名白名单。

(() => {
  'use strict';

  const page = unsafeWindow;
  const site = location.hostname.endsWith('.bilibili.com') ? 'bili'
    : location.hostname.endsWith('.xiaohongshu.com') ? 'xhs'
      : ['weibo.com', 'www.weibo.com', 's.weibo.com'].includes(location.hostname) ? 'weibo'
        : location.hostname === 'www.pixiv.net' ? 'pixiv'
          : /^(?:(?:ptb|canary)\.)?discord\.com$/.test(location.hostname) ? 'discord' : 'x';
  const topLevel = window.top === window;
  if (!topLevel && !(site === 'bili' &&
    (location.hostname === 't.bilibili.com' || /^\/(?:opus|dynamic)\//.test(location.pathname)))) return;
  const outerOrigin = location.ancestorOrigins?.[location.ancestorOrigins.length - 1];
  const biliTabOwner = !topLevel && site === 'bili' && (!outerOrigin ||
    ['https://www.bilibili.com', 'https://t.bilibili.com', 'https://space.bilibili.com'].includes(outerOrigin));
  const siteNames = { x: 'X', bili: 'B 站', xhs: '小红书', weibo: '微博', pixiv: 'Pixiv', discord: 'Discord' };
  // X wraps timeline posts in [role="article"] with presentational articles inside.
  // The main post on a detail page is a plain article.
  const ARTICLE = '[role="article"],article:not([role="none"]),article[data-testid="tweet"]';
  const VIEWER = '[role="dialog"],[aria-modal="true"]';
  const MEDIA_ROUTE = /\/status\/\d+\/(?:photo|video)\/(\d+)\/?$/;
  const NAME = '[data-testid="User-Name"],[data-anchor-to-hovered-child]';
  const BODY = '[data-testid="tweetText"],div[dir="auto"][lang]';
  const SHARE = 'M12 2.59l5.7';
  const QUOTE = '[data-testid="quoteTweet"],[role="link"][tabindex],a[href*="/status/"]';
  const BUTTON = 'xmd-download';
  const SETTINGS = site === 'x' ? 'settings-v1' : 'settings-v1:' + site;
  const REMOTE_SETTINGS = 'webdav-settings-v1';
  const REMOTE_DEVICE = 'webdav-device-v1';
  const REMOTE_UPLOAD = 'webdav-background-v1';
  const remoteDefaults = { endpoint: '', username: '', password: '' };
  const discordHosts = ['cdn.discordapp.com', 'media.discordapp.net', 'images-ext-1.discordapp.net', 'images-ext-2.discordapp.net'];
  const mediaHosts = ['x.com', 'twitter.com', 't.co', 'pbs.twimg.com', 'video.twimg.com', 'cdn.syndication.twimg.com',
    'hdslb.com', 'bilibili.com', 'b23.tv', 'xhscdn.com', 'xiaohongshu.com', 'xhslink.com',
    'weibo.com', 'sinaimg.cn', 'weibocdn.com', 'miaopai.com', 'pximg.net', ...discordHosts];
  const BILI_DOWNLOAD_REQUEST = 'bili-download-request:';
  const BILI_DIRECTORY_SETTINGS = '#xmd-directory-settings';
  const BILI_TAB_REQUEST = 'bili-tab-request:';
  const MAX_CACHE = 1200;
  const cache = new Map();
  const active = new Set();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const encodeText = encoder.encode.bind(encoder);
  const encodeBase64 = btoa.bind(window);
  const bytesToString = String.fromCharCode;

  const defaultMetadata = {
    platform: '%platform%',
    paired_photo: '%pairedphoto%',
    title: '%postname% (%index%/%total%)',
    creator: '%author%',
    description: '%posttext%',
    source: '%sourceurl%',
    identifier: '%postid%',
    created: '%published%',
    media_name: '%medianame%',
    filename: '%filename%',
    media_type: '%type%',
    index: '%index%',
    total: '%total%',
    photo_index: '%photoindex%',
    photo_total: '%photototal%',
    media_index: '%mediaindex%',
    media_total: '%mediatotal%',
    author_handle: '%at%',
    author_id: '%authorid%',
    source_author: '%sourceauthor%',
    source_handle: '%sourceat%',
    source_author_id: '%sourceauthorid%',
    source_post_id: '%sourceid%',
    source_published: '%sourcepublished%',
    source_text: '%sourcetext%',
    source_layer: '%layer%',
    outer_post: '%outerurl%',
    outer_author: '%outerat%',
    outer_author_id: '%outerauthorid%',
    outer_text: '%outertext%',
    reposted_by: '%repostedby%',
    media_url: '%mediaurl%',
    alt_text: '%alt%',
    fields_missing: '%missing%',
  };

  const defaults = {
    destination: site === 'pixiv' && typeof page.showDirectoryPicker === 'function' ? 'directory' : 'browser',
    folder: site === 'bili' ? 'Bilibili' : siteNames[site], directoryFolder: '',
    remoteFolder: '%platform%',
    saveAs: false, conflict: 'uniquify',
    photo: true, video: true, gif: true, live: true, videoJson: false, original: true, quality: 'best',
    novel: true, novelFormat: 'epub',
    quoteDepth: 3, attribution: 'source', lookup: true, button: 'media',
    filename: {
      x: '%date%_%handle%_%postid%_%type%-%index%of%total%.%ext%',
      bili: '%date%_%author%_%postid%_%type%-%index%of%total%.%ext%',
      xhs: '%date%_%author%_%postid%_%postname%_%type%-%assetindex%.%ext%',
      weibo: '%date%_%author%_%postid%_%type%-%index%of%total%.%ext%',
      pixiv: '%date%_%author%_%postid%_%type%-%index%of%total%.%ext%',
      discord: '%date%_%author%_%postid%_%type%-%index%of%total%.%ext%',
    }[site],
    timezone: 'local', titleLength: 70, missing: '',
    metadataMode: 'auto',
    metadata: site === 'pixiv' ? { ...defaultMetadata, title: '%worktitle%', tags: '%tags%',
      work_type: '%worktype%', image_role: '%imagerole%' } : defaultMetadata,
    feedback: true,
  };

  const oldFilenameTemplates = {
    bili: '%date%_%author%_%postid%_%postname%_%type%-%assetindex%.%ext%',
    pixiv: '%medianame%_%postname%.%ext%',
  };
  const options = () => {
    const settings = { ...defaults, ...GM_getValue(SETTINGS, {}) };
    const device = GM_getValue(REMOTE_DEVICE, '');
    settings.device = typeof device === 'string' ? device.trim() : '';
    settings.backgroundUpload = GM_getValue(REMOTE_UPLOAD, false) === true;
    if (!settings.browserFolderVersion) {
      const [root, ...rest] = settings.folder.split('/');
      const legacy = root === 'Chrome' && [defaults.folder, siteNames[site], '%platform%'].includes(rest[0]);
      if (legacy) settings.folder = [defaults.folder, ...rest.slice(1)].join('/');
      if ((site === 'x' && !settings.folder) || settings.folder === '%platform%') settings.folder = defaults.folder;
    }
    if (!settings.filenameTemplateVersion && settings.filename === oldFilenameTemplates[site]) {
      settings.filename = defaults.filename;
    }
    return settings;
  };
  let directory;
  let directoryRestore;
  let directoryAccess;
  let directorySaveFailed = false;
  let queue = Promise.resolve();
  let uploadQueue = Promise.resolve();
  let settingsDialog;
  let pendingBiliDownload = '';

  function asUrl(value) {
    try { return new URL(value, location.origin); }
    catch { return null; }
  }

  function status(value) {
    const url = asUrl(value);
    if (!url || !['x.com', 'twitter.com'].includes(url.hostname)) return null;
    const match = url.pathname.match(/^\/(i\/web|i|[\w]{1,15})\/status\/(\d+)(?:\/|$)/);
    return match ? { id: match[2], handle: match[1].includes('/') || match[1] === 'i' ? '' : match[1] } : null;
  }

  function numeric(...values) {
    for (const value of values) {
      if ((typeof value === 'string' || Number.isSafeInteger(value)) && /^\d+$/.test(value)) return String(value);
    }
    return '';
  }

  function published(...values) {
    for (const value of values) {
      const date = value ? new Date(value) : null;
      if (date && Number.isFinite(date.valueOf())) return date.toISOString();
    }
    return '';
  }

  function snowflakeTime(id) {
    return id && id.length >= 16 ? published(Number((BigInt(id) >> 22n) + 1288834974657n)) : '';
  }

  function photoUrl(value) {
    const url = asUrl(value);
    return url?.protocol === 'https:' && url.hostname === 'pbs.twimg.com' &&
      /^\/media\/[\w-]+(?:\.(?:jpe?g|png|webp|gif|avif))?$/i.test(url.pathname) ? url : null;
  }

  function videoUrl(value) {
    const url = asUrl(value);
    return url?.protocol === 'https:' && url.hostname === 'video.twimg.com' &&
      /\.mp4$/i.test(url.pathname) ? url.href : '';
  }

  function variants(items) {
    return [...new Map((items || []).map(item => {
      const url = videoUrl(item?.url || item?.src || item);
      const dimension = url.match(/\/(\d+)x(\d+)\//);
      return [url, { url, bitrate: Number(item?.bitrate || item?.bit_rate) || 0,
        pixels: dimension ? Number(dimension[1]) * Number(dimension[2]) : 0 }];
    }).filter(([url]) => url)).values()];
  }

  function mediaFrom(item) {
    const raw = item?.media_info || item;
    if (!raw) return null;
    const type = raw.type || item.type;
    const preview = raw.media_url_https || raw.media_url || raw.preview_image_url || raw.poster || raw.url;
    const candidates = raw.video_info?.variants || raw.variants;
    const urls = variants([...(Array.isArray(candidates) ? candidates : []), raw.mp4]);
    const photo = photoUrl(preview);
    if (!type && !urls.length && !photo) return null;
    const kind = ['animated_gif', 'gif'].includes(type) ? 'gif' : type === 'video' || urls.length ? 'video' : 'photo';
    if (kind === 'photo' && !photo) return null;
    return {
      kind, photo: photo?.href || '', preview: String(preview || ''),
      id: numeric(raw.id_str, item.id_str, raw.id) || raw.media_key || item.media_key || '',
      alt: raw.ext_alt_text || raw.alt_text || raw.alt || '', variants: urls,
    };
  }

  function mediaKeys(item) {
    if (item.kind === 'photo') return ['p:' + photoUrl(item.photo).pathname.replace(/\.[^.]+$/, '')];
    const keys = [];
    if (item.id) keys.push('v:' + item.id);
    const preview = asUrl(item.preview);
    if (preview?.hostname === 'pbs.twimg.com') {
      keys.push('t:' + preview.pathname.replace(/\.(?:jpe?g|png|webp)$/i, ''));
      const id = preview.pathname.match(/(?:ext_tw_video_thumb|amplify_video_thumb)\/(\d+)/)?.[1];
      if (id) keys.push('m:' + id);
    }
    for (const itemVariant of item.variants) {
      const url = new URL(itemVariant.url);
      keys.push('u:' + url.pathname);
      const id = url.pathname.match(/(?:ext_tw_video|amplify_video)\/(\d+)/)?.[1];
      if (id) keys.push('m:' + id);
    }
    return keys;
  }

  function mergeMedia(primary = [], secondary = []) {
    const merged = [];
    for (const item of [...primary, ...secondary]) {
      if (!item) continue;
      const keys = mediaKeys(item);
      const index = merged.findIndex(other => mediaKeys(other).some(key => keys.includes(key)));
      if (index < 0) {
        merged.push(item);
        continue;
      }
      const other = merged[index];
      const byUrl = new Map(other.variants.map(variant => [variant.url, variant]));
      for (const variant of item.variants) {
        if (!byUrl.has(variant.url) || variant.bitrate > byUrl.get(variant.url).bitrate) byUrl.set(variant.url, variant);
      }
      merged[index] = { ...other, id: other.id || item.id, alt: other.alt || item.alt,
        preview: other.preview || item.preview, variants: [...byUrl.values()] };
    }
    return merged;
  }

  function mergePost(primary, fallback) {
    if (!primary) return fallback;
    if (!fallback) return primary;
    // DOM video placeholders sometimes expose neither a poster nor an MP4.
    // When the structured list already covers every video, keep its identities and ordering.
    const structuredVideos = primary.media.filter(item => item.kind !== 'photo').length;
    const fallbackVideos = fallback.media.filter(item => item.kind !== 'photo').length;
    const fallbackMedia = structuredVideos && structuredVideos >= fallbackVideos
      ? fallback.media.filter(item => item.kind === 'photo' || item.variants.length || mediaKeys(item).length)
      : fallback.media;
    return {
      id: primary.id, handle: primary.handle || fallback.handle, author: primary.author || fallback.author,
      authorId: primary.authorId || fallback.authorId, time: primary.time || fallback.time,
      text: primary.textComplete ? primary.text : fallback.textComplete ? fallback.text : primary.text || fallback.text,
      textComplete: Boolean(primary.textComplete || fallback.textComplete),
      quoteId: primary.quoteId || fallback.quoteId, repostedBy: primary.repostedBy || fallback.repostedBy || '',
      media: mergeMedia(primary.media, fallbackMedia),
    };
  }

  function remember(post) {
    const current = mergePost(post, cache.get(post.id));
    cache.delete(post.id);
    cache.set(post.id, current);
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value);
    return current;
  }

  function captureTweet(node) {
    const legacy = node.legacy || {};
    const id = numeric(node.rest_id, legacy.id_str);
    if (!id || !(node.__typename === 'Tweet' || node.core?.user_results)) return;
    const user = node.core?.user_results?.result || {};
    const note = node.note_tweet?.note_tweet_results?.result;
    const text = node.details?.full_text ?? legacy.full_text;
    const quote = node.quoted_status_result?.result;
    const quoted = quote?.tweet || quote;
    const media = node.media_entities2?.length ? node.media_entities2
      : legacy.extended_entities?.media || legacy.entities?.media || node.mediaDetails || node.media_details || [];
    remember({
      id, handle: user.core?.screen_name || user.legacy?.screen_name || '',
      author: user.core?.name || user.legacy?.name || '',
      authorId: numeric(user.rest_id, user.legacy?.id_str, legacy.user_id_str),
      time: published(Number(node.details?.created_at_ms), legacy.created_at),
      text: note?.text ?? text ?? legacy.text ?? '',
      textComplete: typeof note?.text === 'string' ||
        (typeof text === 'string' && !node.note_tweet && !legacy.truncated),
      quoteId: numeric(quoted?.rest_id, quoted?.legacy?.id_str, legacy.quoted_status_id_str),
      media: Array.isArray(media) ? media.map(mediaFrom).filter(Boolean) : [],
    });
  }

  function captureJson(json) {
    if (!json || typeof json !== 'object') return;
    const todo = [json];
    while (todo.length) {
      const entry = todo.pop();
      if (!entry || typeof entry !== 'object') continue;
      if (!Array.isArray(entry)) captureTweet(entry);
      for (const value of Object.values(entry)) {
        if (value && typeof value === 'object') todo.push(value);
      }
    }
    scheduleScan();
  }

  function xApi(value) {
    const url = asUrl(value?.url || value);
    return url && ['x.com', 'twitter.com', 'api.x.com', 'api.twitter.com'].includes(url.hostname) &&
      /^\/(?:i\/api\/)?(?:graphql|2)\//.test(url.pathname);
  }

  // X embeds initial GraphQL results as JSON strings in transient inline scripts.
  // Decode the values only, without evaluating page code.
  function captureXPageData(source) {
    if (!source.includes('media_entities2')) return;
    for (const match of source.matchAll(/\bvalue:\s*("(?:[^"\\]|\\.)*")/g)) {
      if (!match[1].includes('media_entities2')) continue;
      try { captureJson(JSON.parse(JSON.parse(match[1]))); } catch {}
    }
  }

  function watchInitialXData() {
    const read = node => {
      if (node.nodeName === 'SCRIPT' && !node.src) captureXPageData(node.textContent);
    };
    for (const script of document.scripts) read(script);
    if (document.readyState !== 'loading') return;
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) read(node);
    });
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener('DOMContentLoaded', () => observer.disconnect(), { once: true });
  }

  function watchPageResponses(matches, capture) {
    const originalFetch = page.fetch;
    if (typeof originalFetch === 'function') {
      page.fetch = function (...args) {
        const request = Reflect.apply(originalFetch, this, args);
        if (matches(args[0])) request.then(response => {
          if (response.ok && response.headers.get('content-type')?.includes('json')) {
            return response.clone().json().then(data => capture(data, response.url));
          }
        }).catch(() => {});
        return request;
      };
    }
    const xhr = page.XMLHttpRequest?.prototype;
    if (!xhr) return;
    const originalOpen = xhr.open;
    const originalSend = xhr.send;
    const tracked = new WeakSet();
    xhr.open = function (...args) {
      tracked.delete(this);
      if (matches(args[1])) tracked.add(this);
      return Reflect.apply(originalOpen, this, args);
    };
    xhr.send = function (...args) {
      if (tracked.has(this)) {
        const read = () => {
          try {
            if (this.status < 200 || this.status >= 300) return;
            if (this.responseType === 'json') capture(this.response, this.responseURL);
            else if (!this.responseType || this.responseType === 'text') capture(JSON.parse(this.responseText), this.responseURL);
          } catch {}
        };
        this.addEventListener('loadend', read, { once: true });
      }
      return Reflect.apply(originalSend, this, args);
    };
  }

  function request(url, responseType, timeout = 20000, headers, anonymous = true) {
    const host = asUrl(url)?.hostname;
    if (!host || !mediaHosts.some(domain => host === domain || host.endsWith('.' + domain))) {
      return Promise.reject(new Error('媒体地址不在脚本支持的域名内'));
    }
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, responseType, timeout, anonymous, headers,
        onload: result => result.status >= 200 && result.status < 300
          ? resolve(result.response) : reject(new Error('HTTP ' + result.status)),
        onerror: () => reject(new Error('网络请求失败')),
        ontimeout: () => reject(new Error('网络请求超时')),
        onabort: () => reject(new Error('网络请求取消')),
      });
    });
  }

  function embeddedPost(json) {
    const id = numeric(json?.id_str);
    if (!id) return null;
    const quoted = embeddedPost(json.quoted_tweet);
    if (quoted) remember(quoted);
    const photos = (json.photos || []).map(item => mediaFrom({ ...item, type: 'photo' }));
    const details = (json.mediaDetails || []).map(mediaFrom).filter(Boolean);
    if (json.video && !details.some(item => item.kind !== 'photo')) {
      details.push(mediaFrom({ ...json.video, type: 'video' }));
    }
    return {
      id, handle: json.user?.screen_name || '', author: json.user?.name || '',
      authorId: numeric(json.user?.id_str, json.user?.id), time: published(json.created_at),
      text: json.note_tweet?.text ?? json.full_text ?? json.text ?? '',
      textComplete: !json.truncated && typeof (json.note_tweet?.text ?? json.full_text ?? json.text) === 'string',
      quoteId: quoted?.id || numeric(json.quoted_status_id_str, json.quoted_tweet?.id_str),
      media: mergeMedia(details, photos),
    };
  }

  async function lookup(id) {
    // A late userscript start can miss the initial data. Recover it on demand.
    if (location.hostname === 'x.com') {
      try {
        const response = await page.fetch('/i/status/' + id, { credentials: 'same-origin', signal: AbortSignal.timeout(8000) });
        if (response.ok) {
          const previous = cache.get(id);
          captureXPageData(await response.text());
          const post = cache.get(id);
          if (post !== previous && post?.media.length &&
            post.media.every(item => item.kind === 'photo' || item.variants.length)) return post;
        }
      } catch {}
    }
    // The public embed request format is also used by Vercel's react-tweet.
    const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/[0.]/g, '');
    const url = new URL('https://cdn.syndication.twimg.com/tweet-result');
    url.search = new URLSearchParams({ id, lang: 'en', token });
    try {
      const post = embeddedPost(await request(url.href, 'json', 8000));
      if (post?.id === id) return remember(mergePost(cache.get(id), post));
    } catch {}
    return cache.get(id);
  }

  function domStatus(root, exclude = () => false) {
    const direct = root.dataset.href && status(root.dataset.href);
    if (direct) return direct;
    for (const time of root.querySelectorAll('time')) {
      if (exclude(time)) continue;
      const match = status(time.closest('a[href]')?.href);
      if (match) return match;
    }
    for (const link of root.querySelectorAll('a[href*="/status/"]')) {
      if (exclude(link) || !/\/status\/\d+(?:\/photo\/\d+|\/video\/\d+)?\/?$/.test(link.pathname)) continue;
      const match = status(link.href);
      if (match && !link.closest(BODY)) return match;
    }
    for (const link of root.querySelectorAll('a[href*="/status/"][href$="/analytics"]')) {
      const match = !exclude(link) && status(link.href);
      if (match) return match;
    }
    return null;
  }

  function quoteContainer(article) {
    const explicit = article.querySelector('[data-slot="embedded-tweet-frame"],[data-testid="quoteTweet"],article[data-testid="tweet"]');
    if (explicit) return explicit;
    return [...article.querySelectorAll(QUOTE)].find(node => {
      if (node.closest(BODY) || node.closest('[data-testid="tweetPhoto"],[data-testid="videoPlayer"]')) return false;
      if (node.tagName === 'A' && /\/(?:photo|video)\//.test(node.pathname)) return false;
      return node.querySelector(NAME) && (node.querySelector(BODY + ',time,[data-testid="tweetPhoto"]') || status(node.href));
    }) || null;
  }

  function domMedia(root, exclude) {
    const media = [];
    const playerSelector = '[data-testid="videoPlayer"],[data-testid="videoComponent"],video';
    const seenPlayers = new Set();
    for (const element of root.querySelectorAll('img,' + playerSelector)) {
      if (exclude(element)) continue;
      const player = element.closest(playerSelector);
      if (player) {
        const owner = player.closest('[data-testid="videoPlayer"]') || player.closest('[data-testid="videoComponent"]') || player;
        if (seenPlayers.has(owner)) continue;
        seenPlayers.add(owner);
        const video = owner.matches('video') ? owner : owner.querySelector('video');
        const sources = [...(video?.querySelectorAll('source[src]') || [])].map(node => node.src);
        const preview = video?.poster || owner.querySelector('img')?.src || '';
        media.push({ kind: 'video', photo: '', preview, id: '', alt: '',
          variants: variants([video?.currentSrc, video?.src, ...sources]) });
      } else if (element.matches('img')) {
        const photo = photoUrl(element.currentSrc || element.src);
        if (!photo || element.closest('[data-testid="card.wrapper"]')) continue;
        const alt = element.getAttribute('alt') || '';
        media.push({ kind: 'photo', photo: photo.href, preview: photo.href, id: '',
          alt: /^(image|photo|图片|图像|圖片|照片)$/i.test(alt) ? '' : alt, variants: [] });
      }
    }
    return mergeMedia(media);
  }

  function domPost(root, match, quote, media, repostedBy = '') {
    const skip = node => quote?.contains(node);
    const first = selector => [...root.querySelectorAll(selector)].find(node => !skip(node));
    const name = first(NAME);
    const text = first(BODY);
    const profile = [...(name?.querySelectorAll('a[href]') || [])]
      .map(link => link.pathname.match(/^\/([a-zA-Z0-9_]{1,15})\/?$/)?.[1]).find(Boolean);
    const handle = match.handle || profile || name?.textContent.match(/@([A-Za-z0-9_]{1,15})\b/)?.[1] || '';
    const authorLink = [...(name?.querySelectorAll('a[href]') || [])].find(link =>
      link.pathname.toLowerCase() === '/' + handle.toLowerCase() && !link.textContent.trim().startsWith('@'));
    const nameText = [...(name?.querySelectorAll('[dir]') || [])]
      .map(node => node.innerText?.trim()).find(value => value && !value.startsWith('@'));
    return {
      id: match.id, handle, author: authorLink?.innerText.trim() || nameText || '',
      authorId: numeric(name?.dataset.userId),
      time: published(first('time')?.dateTime) || snowflakeTime(match.id),
      text: text?.innerText || text?.textContent || '', textComplete: false,
      quoteId: '', media, repostedBy,
    };
  }

  function inspect(root) {
    const modal = root.closest(VIEWER);
    const pageStatus = status(location.href);
    const slide = modal && pageStatus && location.pathname.match(MEDIA_ROUTE);
    const articleStatus = article => {
      const quote = quoteContainer(article);
      return domStatus(article, node => quote?.contains(node));
    };
    let article = root.matches(ARTICLE) ? root : null;
    if (!article && slide) {
      const articles = [...modal.querySelectorAll(ARTICLE)].filter(node => node.closest(VIEWER) === modal);
      article = articles.find(node => articleStatus(node)?.id === pageStatus.id) ||
        (articles.length && !articleStatus(articles[0]) ? articles[0] : null);
    }
    const quote = article && quoteContainer(article);
    const permalink = article && domStatus(article, node => quote?.contains(node));
    const gallery = Boolean(slide && (!article || permalink?.id === pageStatus.id ||
      (!permalink && modal.querySelector(ARTICLE) === article)));
    const primaryColumn = article?.closest('[data-testid="primaryColumn"]');
    const mainPost = primaryColumn?.querySelector(ARTICLE) === article;
    const match = (gallery && pageStatus) || permalink || (mainPost ? pageStatus : null);
    if (!match) return null;
    const quoteStatus = quote && (domStatus(quote) || status(quote.href) ||
      status(quote.querySelector('a[href*="/status/"]')?.href));
    const context = article?.querySelector('[data-testid="socialContext"]');
    const reposter = context?.closest('a[href]')?.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1] ||
      context?.querySelector('a[href]')?.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/?$/)?.[1];
    const outer = article
      ? domPost(article, match, quote, domMedia(article, node => quote?.contains(node)), reposter ? '@' + reposter : '')
      : { ...match, author: '', authorId: '', time: snowflakeTime(match.id), text: '', textComplete: false, media: [] };
    if (gallery) {
      outer.media = mergeMedia(outer.media, domMedia(modal, node => node.closest(ARTICLE) || node.closest(VIEWER) !== modal));
    }
    const quoted = quote && quoteStatus?.id !== outer.id
      ? domPost(quote, quoteStatus || { id: '', handle: '' }, null, domMedia(quote, () => false)) : null;
    outer.quoteId = quoted?.id || '';
    return { outer, quoted, hasQuote: Boolean(quote), gallery, slideNumber: gallery ? Number(slide[1]) : 0 };
  }

  function needsDetails(post, gallery) {
    return !post?.authorId || !post.textComplete || !post.handle || !post.author ||
      !post.time || (gallery && !post.media.length) ||
      post.media.some(item => item.kind !== 'photo' && !item.variants.length);
  }

  async function resolvePosts(snapshot, settings, gallery) {
    const { outer, quoted, hasQuote } = snapshot;
    const useLookup = settings.lookup;
    const warnings = [];
    let current = mergePost(cache.get(outer.id), outer);
    const album = cache.get(outer.id)?.media;
    const incompleteAlbum = gallery && (!album?.length || snapshot.slideNumber > album.length);
    if (useLookup && (needsDetails(current, gallery) || incompleteAlbum || (hasQuote && !current.quoteId && settings.quoteDepth))) {
      current = mergePost(await lookup(outer.id), current);
    }
    const posts = [current];
    const visited = new Set([current.id]);
    for (let depth = 1; depth <= settings.quoteDepth; depth++) {
      const id = current.quoteId;
      if (!id || visited.has(id)) {
        if (!id && depth === 1 && hasQuote) {
          if (quoted?.media.length) posts.push(quoted);
          warnings.push(quoted?.media.length
            ? '引用帖链接未能识别，已处理引用卡片中显示的媒体'
            : '引用帖链接未能识别');
        }
        break;
      }
      visited.add(id);
      const visible = depth === 1 && quoted && (!quoted.id || quoted.id === id) ? { ...quoted, id } : null;
      let post = mergePost(cache.get(id), visible);
      if (useLookup && (!post || needsDetails(post, false) || (!post.media.length && visible))) {
        post = mergePost(await lookup(id), post);
      }
      if (!post) {
        warnings.push('未能读取引用帖 ' + id);
        break;
      }
      if (!post.media.length && visible && !cache.has(id)) warnings.push('引用帖仅取得页面中可见的信息');
      posts.push(post);
      current = post;
    }
    if (gallery && !cache.get(outer.id)?.media.length &&
      posts[0].media.some(item => item.kind === 'photo' || item.variants.length)) {
      warnings.push('未取得完整媒体列表，仅处理查看器中已加载的媒体');
    }
    return { posts, warnings };
  }

  const fields = {
    ext: '扩展名（不带点）', filename: '保存的文件名（仅供元数据模板使用）', medianame: '平台提供的媒体文件名（不带扩展名）',
    platform: '平台名称', device: '本机设备名', pairedphoto: '实况视频对应的静态图片序号',
    assetindex: '图片或实况的图片序号，其他视频使用同类型序号',
    mediaid: '媒体 ID', type: '媒体类型',
    index: '同类型序号', total: '同类型总数', index2: '补零后的同类型序号',
    photoindex: '图片序号（视频为空）', photototal: '图片总数',
    mediaindex: '所有媒体中的序号', mediatotal: '所有媒体总数',
    author: '命名所用作者的显示名', handle: '命名所用作者的用户名（不含 @）', at: '命名所用作者的 @用户名',
    authorid: '命名所用作者的数字 ID', postid: '命名所用帖子的 ID',
    date: '命名所用帖子的发布日期', time: '命名所用帖子的发布时间（时分秒）',
    published: '命名所用帖子的发布时间（ISO 8601 UTC）', postname: '命名所用帖子的正文首行（限长）',
    posttext: '命名所用帖子的正文', posturl: '命名所用帖子的链接',
    sourceid: '媒体所属帖子的 ID', sourceurl: '媒体所属帖子的链接',
    sourceauthor: '媒体所属帖子的作者', sourcehandle: '媒体所属帖子的用户名（不含 @）',
    sourceat: '媒体所属帖子的 @用户名', sourceauthorid: '媒体所属帖子的作者数字 ID',
    sourcepublished: '媒体所属帖子的发布时间（ISO 8601 UTC）', sourcetext: '媒体所属帖子的正文',
    outerid: '外层帖子数字 ID', outerurl: '外层帖链接', outerauthor: '外层作者显示名',
    outerat: '外层作者的 @用户名', outerauthorid: '外层作者的数字 ID', outertext: '外层帖正文',
    outerpublished: '外层帖发布时间（ISO 8601 UTC）', layer: '引用深度（0 为外层）',
    repostedby: '界面显示的转发账号（如有）', mediaurl: '媒体文件地址', alt: '图片替代文字',
    missing: '缺失或未确认的元数据字段',
    ...(site === 'pixiv' ? { tags: 'Pixiv 标签（每行一个）', worktitle: 'Pixiv 作品完整标题',
      worktype: 'Pixiv 作品类型', imagerole: '小说图片用途' } : {}),
  };

  const string = value => value == null ? '' : String(value);
  const truncate = (value, count) => [...value].slice(0, count).join('');
  const at = handle => handle ? '@' + handle : '';
  const postUrl = post => post.platform ? post.url || ''
    : post.id ? 'https://x.com/' + (post.handle || 'i') + '/status/' + post.id : '';

  function dateParts(iso, timezone) {
    if (!iso) return { date: '', time: '' };
    const date = new Date(iso);
    if (timezone === 'utc') return { date: iso.slice(0, 10), time: iso.slice(11, 19).replaceAll(':', '') };
    const parts = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23', ...(timezone === 'china' ? { timeZone: 'Asia/Shanghai' } : {}),
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return { date: values.year + '-' + values.month + '-' + values.day,
      time: values.hour + values.minute + values.second };
  }

  function photoSource(value, original) {
    const url = photoUrl(value);
    const extension = url.pathname.match(/\.([a-z]+)$/i)?.[1];
    const requested = (url.searchParams.get('format') || extension || 'jpg').toLowerCase();
    const format = /^(jpe?g|png|webp|gif|avif)$/.test(requested) ? requested : 'jpg';
    if (original) {
      url.pathname = url.pathname.replace(/\.[^.]+$/, '');
      url.search = new URLSearchParams({ format, name: 'orig' });
    }
    return { url: url.href, ext: format === 'jpeg' ? 'jpg' : format };
  }

  function videoSource(item, quality) {
    const order = (a, b) => b.bitrate - a.bitrate || b.pixels - a.pixels;
    const available = [...item.variants].sort(order);
    let variant = available[0];
    if (quality === 'small') {
      const ranked = available.filter(entry => entry.bitrate || entry.pixels);
      variant = ranked.at(-1) || variant;
    }
    if (quality === '720') {
      const ranked = available.filter(entry => entry.pixels);
      variant = ranked.find(entry => entry.pixels <= 1280 * 720) || ranked.at(-1) || variant;
    }
    return variant && { url: variant.url, ext: variant.ext || 'mp4' };
  }

  function contextFor(post, outer, layer, item, source, position, settings) {
    const owner = settings.attribution === 'outer' ? outer : post;
    const { date, time } = dateParts(owner.time, settings.timezone);
    const photoCount = post.media.filter(entry => entry.kind === 'photo').length;
    const siblings = post.media.filter(entry => entry.kind === item.kind);
    const index = siblings.indexOf(item) + 1;
    const missing = [];
    if (!post.id) missing.push('source_post_id');
    if (!post.authorId) missing.push('source_author_id');
    if (!post.handle && !post.platform) missing.push('source_handle');
    if (!post.author) missing.push('source_author');
    if (!post.time) missing.push('source_published');
    if (!post.textComplete) missing.push('source_text_completeness');
    if (owner !== post) {
      if (!owner.authorId) missing.push('author_id');
      if (!owner.textComplete) missing.push('post_text_completeness');
    }
    return {
      ext: source.ext, medianame: item.mediaName || (post.platform && item.id) ||
        new URL(source.url).pathname.split('/').at(-1).replace(/\.[^.]+$/, ''),
      platform: siteNames[post.platform || 'x'], device: settings.device || settings.remote?.device, pairedphoto: item.pairedPhoto || '',
      assetindex: item.pairedPhoto || item.photoNumber || index,
      mediaid: item.id, type: item.kind, index, total: siblings.length, index2: String(index).padStart(2, '0'),
      photoindex: item.kind === 'photo' ? item.photoNumber || index : '', photototal: photoCount,
      mediaindex: position + 1, mediatotal: post.media.length,
      author: owner.author, handle: owner.handle, at: at(owner.handle), authorid: owner.authorId,
      postid: owner.id, date, time, published: owner.time,
      postname: truncate(owner.title || owner.text.split(/\r?\n/).map(line => line.trim()).find(Boolean) || '', settings.titleLength),
      posttext: owner.text, posturl: postUrl(owner),
      sourceid: post.id, sourceurl: postUrl(post), sourceauthor: post.author, sourcehandle: post.handle,
      sourceat: at(post.handle), sourceauthorid: post.authorId, sourcepublished: post.time, sourcetext: post.text,
      outerid: outer.id, outerurl: postUrl(outer), outerauthor: outer.author, outerat: at(outer.handle),
      outerauthorid: outer.authorId, outertext: outer.text, outerpublished: outer.time, layer,
      repostedby: outer.repostedBy, mediaurl: post.platform === 'discord' ? source.url.split('?')[0] : source.url,
      alt: item.alt, missing: missing.join(', '),
      tags: owner.tags?.join('\n'), worktitle: owner.title, worktype: owner.workType, imagerole: item.imageRole,
    };
  }

  function render(template, values, missing, forPath = false) {
    return template.replace(/%%|%([a-z][a-z0-9_]*)%/gi, (token, key) => {
      if (!key) return '%';
      if (!Object.hasOwn(fields, key.toLowerCase())) return token;
      const value = string(values[key.toLowerCase()]) || missing;
      return forPath ? value.replace(/[\\/]/g, '_') : value;
    });
  }

  function safePart(value, maxBytes = 200) {
    let clean = value.normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, '_')
      .replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '');
    if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(clean)) clean = '_' + clean;
    if (encoder.encode(clean).length <= maxBytes) return clean;
    let bytes = 0;
    let end = 0;
    for (const char of clean) {
      const code = char.codePointAt(0);
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
      if (bytes > maxBytes) break;
      end += char.length;
    }
    return clean.slice(0, end).replace(/[. ]+$/g, '');
  }

  function filePath(values, settings) {
    const template = { directory: settings.directoryFolder, remote: settings.remoteFolder }[settings.destination] ?? settings.folder;
    const folder = template.split('/').filter(Boolean).map(part => safePart(render(part, values, settings.missing, true), 100))
      .filter(Boolean).join('/');
    const output = render(settings.filename, values, settings.missing, true);
    const suffix = '.' + values.ext;
    const stem = output.toLowerCase().endsWith(suffix) ? output.slice(0, -suffix.length) : output;
    const device = /%device%/i.test(settings.filename) ? '' : safePart(values.device || '', 80);
    const prefix = device ? device + '_' : '';
    const name = prefix + (safePart(stem, 175 - encoder.encode(prefix).length) ||
      (values.sourceid || values.outerid) + '_' + values.mediaindex) + suffix;
    return folder ? folder + '/' + name : name;
  }

  function uniquePath(path, exists) {
    if (!exists(path)) return path;
    const dot = path.lastIndexOf('.');
    let index = 2;
    while (exists(path.slice(0, dot) + ' (' + index + ')' + path.slice(dot))) index++;
    return path.slice(0, dot) + ' (' + index + ')' + path.slice(dot);
  }

  const rdf = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
  const dc = 'http://purl.org/dc/elements/1.1/';
  const xmp = 'http://ns.adobe.com/xap/1.0/';
  const custom = 'urn:local:x-media-downloader:1.0';
  const pixivXmp = 'urn:local:x-media-downloader:pixiv:1.0';
  const jpegXmp = 'http://ns.adobe.com/xap/1.0/\0';
  const jpegExtendedXmp = 'http://ns.adobe.com/xmp/extension/\0';
  const pngXmp = 'XML:com.adobe.xmp';
  const xmlSafe = value => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udfff]/gu, '\ufffd');
  const escapeXml = value => xmlSafe(string(value)).replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
  const ascii = (bytes, offset, length) => String.fromCharCode(...bytes.subarray(offset, offset + length));

  function xmpPacket(metadata, previous = '', preserve = false) {
    const doc = new DOMParser().parseFromString(previous ||
      '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="' + rdf + '"/></x:xmpmeta>', 'application/xml');
    const container = doc.getElementsByTagNameNS(rdf, 'RDF')[0];
    if (!container || doc.querySelector('parsererror')) throw new Error('无法读取图片已有的 XMP');
    const descriptions = [...container.children].filter(node => node.namespaceURI === rdf &&
      node.localName === 'Description' && !node.getAttributeNS(rdf, 'about'));
    const record = doc.createElementNS(rdf, 'rdf:Description');
    record.setAttributeNS(rdf, 'rdf:about', '');
    container.append(record);

    function add(namespace, prefix, key, value, collection) {
      const hasProperty = description => description.hasAttributeNS(namespace, key) ||
        [...description.children].some(node => node.namespaceURI === namespace && node.localName === key);
      if (preserve && namespace !== pixivXmp && descriptions.some(hasProperty)) return;
      for (const description of descriptions) {
        description.removeAttributeNS(namespace, key);
        for (const property of [...description.children]) {
          if (property.namespaceURI === namespace && property.localName === key) property.remove();
        }
      }
      const property = doc.createElementNS(namespace, prefix + ':' + key);
      record.append(property);
      if (!collection) {
        property.textContent = xmlSafe(value);
        return;
      }
      const list = doc.createElementNS(rdf, 'rdf:' + collection);
      for (const text of collection === 'Bag' ? value.split('\n').filter(Boolean) : [value]) {
        const entry = doc.createElementNS(rdf, 'rdf:li');
        if (collection === 'Alt') entry.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:lang', 'x-default');
        entry.textContent = xmlSafe(text);
        list.append(entry);
      }
      property.append(list);
    }

    const standard = {
      title: [dc, 'dc', 'title', 'Alt'], creator: [dc, 'dc', 'creator', 'Seq'],
      description: [dc, 'dc', 'description', 'Alt'], source: [dc, 'dc', 'source'],
      identifier: [dc, 'dc', 'identifier'], created: [xmp, 'xmp', 'CreateDate'],
    };
    for (const [key, value] of Object.entries(metadata)) {
      if (!value) continue;
      const mapping = preserve && key === 'tags' ? [dc, 'dc', 'subject', 'Bag']
        : Object.hasOwn(standard, key) ? standard[key] : null;
      if (mapping && (key !== 'created' || /^\d{4}-\d{2}-\d{2}T/.test(value))) {
        const [namespace, prefix, property, collection] = mapping;
        add(namespace, prefix, property, value, collection);
      }
      add(preserve ? pixivXmp : custom, preserve ? 'pixiv' : 'xmd', key, value);
    }
    return encoder.encode(new XMLSerializer().serializeToString(doc));
  }

  function jpegWithXmp(bytes, metadata, preserve) {
    const view = new DataView(bytes.buffer);
    let offset = 2;
    let insert = 2;
    let replace = null;
    let previous = '';
    while (offset + 3 < bytes.length && bytes[offset] === 255) {
      const start = offset++;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (offset + 2 > bytes.length) throw new Error('JPEG 段长度无效');
      const size = view.getUint16(offset);
      const end = offset + size;
      if (size < 2 || end > bytes.length) throw new Error('JPEG 段长度无效');
      if (marker === 0xe0 && start === insert) insert = end;
      if (marker === 0xe1 && ascii(bytes, offset + 2, jpegExtendedXmp.length) === jpegExtendedXmp) {
        throw new Error('图片已有扩展 XMP');
      }
      if (marker === 0xe1 && ascii(bytes, offset + 2, jpegXmp.length) === jpegXmp) {
        if (replace) throw new Error('图片含多个 XMP 段');
        replace = [start, end];
        // Some JPEG encoders include a NUL terminator after the XMP packet.
        previous = decoder.decode(bytes.subarray(offset + 2 + jpegXmp.length, end)).replace(/\0+$/, '');
      }
      offset = end;
    }
    const payload = xmpPacket(metadata, previous, preserve);
    const header = encoder.encode(jpegXmp);
    const size = 2 + header.length + payload.length;
    if (size > 65535) throw new Error('XMP 超过 JPEG APP1 容量');
    const marker = new Uint8Array([255, 225, size >> 8, size & 255]);
    const [start, end] = replace || [insert, insert];
    return new Blob([bytes.subarray(0, start), marker, header, payload, bytes.subarray(end)], { type: 'image/jpeg' });
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
    let crc = byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    return crc;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
    return crc ^ 0xffffffff;
  }

  function pngChunk(type, data) {
    const chunk = new Uint8Array(data.length + 12);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    chunk.set(encoder.encode(type), 4);
    chunk.set(data, 8);
    view.setUint32(chunk.length - 4, crc32(chunk.subarray(4, -4)));
    return chunk;
  }

  async function readPngXmp(data) {
    let position = pngXmp.length + 1;
    const flag = data[position++];
    const method = data[position++];
    for (let index = 0; index < 2; index++) {
      const end = data.indexOf(0, position);
      if (end === -1) throw new Error('PNG XMP 文本头无效');
      position = end + 1;
    }
    const content = data.subarray(position);
    if (flag === 0) return decoder.decode(content);
    if (flag !== 1 || method !== 0) throw new Error('PNG XMP 压缩方式不受支持');
    const stream = new Blob([content]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Response(stream).text();
  }

  async function pngWithXmp(bytes, metadata, preserve) {
    const view = new DataView(bytes.buffer);
    let offset = 8;
    let firstIdat;
    let previous = '';
    let replace = null;
    while (offset + 12 <= bytes.length) {
      const size = view.getUint32(offset);
      const type = ascii(bytes, offset + 4, 4);
      const end = offset + size + 12;
      if (end > bytes.length) break;
      if (type === 'IDAT') firstIdat ??= offset;
      if (type === 'IEND') {
        if (firstIdat === undefined) throw new Error('PNG 缺少 IDAT 数据段');
        const header = encoder.encode(pngXmp + '\0\0\0\0\0');
        const xml = xmpPacket(metadata, previous, preserve);
        const content = new Uint8Array(header.length + xml.length);
        content.set(header, 0);
        content.set(xml, header.length);
        const chunk = pngChunk('iTXt', content);
        // Some readers stop scanning for metadata at the first image data chunk.
        const [start, finish] = replace || [firstIdat, firstIdat];
        const insert = Math.min(start, firstIdat);
        return new Blob([bytes.subarray(0, insert), chunk, bytes.subarray(insert, start), bytes.subarray(finish)],
          { type: 'image/png' });
      }
      const hasXmpKeyword = size > pngXmp.length && ['iTXt', 'tEXt', 'zTXt'].includes(type) &&
        ascii(bytes, offset + 8, pngXmp.length + 1) === pngXmp + '\0';
      if (preserve && hasXmpKeyword && (type !== 'iTXt' || size <= pngXmp.length + 4)) {
        throw new Error('PNG 已有非标准 XMP 文本块');
      }
      if (type === 'iTXt' && hasXmpKeyword && size > pngXmp.length + 4) {
        if (replace) throw new Error('图片含多个 XMP 段');
        replace = [offset, end];
        previous = await readPngXmp(bytes.subarray(offset + 8, end - 4));
      }
      offset = end;
    }
    throw new Error('PNG 缺少 IEND 数据段');
  }

  function webpChunk(type, data) {
    const chunk = new Uint8Array(8 + data.length + (data.length % 2));
    chunk.set(encoder.encode(type));
    new DataView(chunk.buffer).setUint32(4, data.length, true);
    chunk.set(data, 8);
    return chunk;
  }

  function webpWithXmp(bytes, metadata, preserve) {
    const view = new DataView(bytes.buffer);
    const limit = view.getUint32(4, true) + 8;
    if (limit !== bytes.length) throw new Error('WebP RIFF 长度无效');
    const chunks = [];
    let extended;
    let dimensions;
    let previous = '';
    let hasXmp = false;
    let offset = 12;
    for (; offset + 8 <= limit;) {
      const type = ascii(bytes, offset, 4);
      const length = view.getUint32(offset + 4, true);
      const start = offset + 8;
      const end = start + length + (length % 2);
      if (end > limit) throw new Error('WebP 数据段长度无效');
      if (type === 'VP8X') {
        if (length !== 10 || extended) throw new Error('WebP 扩展头无效');
        extended = bytes.slice(start, start + length);
      } else if (type === 'XMP ') {
        if (hasXmp) throw new Error('图片含多个 XMP 段');
        hasXmp = true;
        previous = decoder.decode(bytes.subarray(start, start + length));
      } else {
        chunks.push(bytes.subarray(offset, end));
        if (type === 'VP8 ' && length >= 10 && bytes[start + 3] === 157 &&
            bytes[start + 4] === 1 && bytes[start + 5] === 42) {
          dimensions = [view.getUint16(start + 6, true) & 16383, view.getUint16(start + 8, true) & 16383, false];
        }
        if (type === 'VP8L' && length >= 5 && bytes[start] === 47) {
          const packed = view.getUint32(start + 1, true);
          dimensions = [(packed & 16383) + 1, ((packed >>> 14) & 16383) + 1, Boolean(packed & (1 << 28))];
        }
      }
      offset = end;
    }
    if (offset !== limit) throw new Error('WebP 数据段不完整');
    if (!extended) {
      if (!dimensions?.[0] || !dimensions[1]) throw new Error('无法读取 WebP 尺寸');
      extended = new Uint8Array(10);
      const [width, height, alpha] = dimensions;
      const size = new DataView(extended.buffer);
      size.setUint32(3, width - 1, true);
      size.setUint16(6, height - 1, true);
      if (alpha) extended[0] |= 0x10;
    }
    extended[0] |= 0x04;
    const parts = [webpChunk('VP8X', extended), ...chunks, webpChunk('XMP ', xmpPacket(metadata, previous, preserve))];
    const header = bytes.slice(0, 12);
    new DataView(header.buffer).setUint32(4, 4 + parts.reduce((total, part) => total + part.length, 0), true);
    return new Blob([header, ...parts], { type: 'image/webp' });
  }

  function imageFormat(bytes) {
    return bytes[0] === 255 && bytes[1] === 216 ? 'jpg'
      : bytes[0] === 137 && ascii(bytes, 1, 7) === 'PNG\r\n\x1a\n' ? 'png'
        : ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP' ? 'webp'
          : /^GIF8[79]a$/.test(ascii(bytes, 0, 6)) ? 'gif'
            : ascii(bytes, 4, 4) === 'ftyp' && ['avif', 'avis'].includes(ascii(bytes, 8, 4)) ? 'avif' : '';
  }

  async function preparePhoto(item, source) {
    const urls = new Set([source.url, item.renderedPhoto, item.alternative, item.photo].filter(Boolean));
    let failure;
    for (const url of urls) {
      try {
        const blob = await request(url, 'blob', 60000, item.headers);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const format = imageFormat(bytes);
        if (!format) throw new Error('媒体服务器未返回可识别的图片');
        const mime = format === 'jpg' ? 'image/jpeg' : 'image/' + format;
        return { source: { url, ext: format }, bytes, blob: blob.slice(0, blob.size, mime) };
      } catch (error) {
        failure = error;
      }
    }
    throw failure || new Error('没有可用的图片地址');
  }

  async function embedPhoto(photo, metadata, preserve) {
    switch (photo.source.ext) {
      case 'jpg': return jpegWithXmp(photo.bytes, metadata, preserve);
      case 'png': return pngWithXmp(photo.bytes, metadata, preserve);
      case 'webp': return webpWithXmp(photo.bytes, metadata, preserve);
      default: throw new Error('此图片格式使用 JSON 元数据');
    }
  }

  const downloadSettingsPath = 'Tampermonkey 管理面板 → 设置 → 下载 BETA';
  const advancedSettingsHelp = '若看不到「下载 BETA」，先将「配置模式」切换为「高级」。';
  const browserDownloadHelp = '请在「' + downloadSettingsPath + '」将「下载模式」设为「浏览器 API」，保存并授予 Chrome 下载权限。' +
    advancedSettingsHelp;
  const downloadErrors = {
    not_enabled: browserDownloadHelp,
    not_permitted: 'Tampermonkey 缺少 Chrome 下载权限。' + browserDownloadHelp,
    not_supported: '当前 Tampermonkey 不支持此下载方式',
    not_succeeded: '下载失败或已取消',
  };
  const whitelistSetting = downloadSettingsPath + ' → 文件扩展名白名单';

  function gmDownload(payload, path, settings) {
    return new Promise((resolve, reject) => {
      GM_download({
        url: payload, name: path, saveAs: settings.saveAs, conflictAction: settings.conflict,
        onload: () => resolve('saved'),
        onerror: ({ error }) => {
          const suffix = '.' + path.split('.').at(-1);
          const message = error === 'not_whitelisted'
            ? 'Tampermonkey 拦截了 ' + suffix + ' 文件。请在「' + whitelistSetting + '」另起一行添加 ' + suffix +
              ' 并保存。' + advancedSettingsHelp + '也可在脚本设置中改用手动选择本地文件夹。'
            : downloadErrors[error] || error || '下载失败';
          reject(new Error(message));
        },
        ontimeout: () => reject(new Error('下载超时')),
      });
    });
  }

  function anchorDownload(blob, filename) {
    const anchor = document.createElement('a');
    const url = URL.createObjectURL(blob);
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = 'none';
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'requested';
  }

  async function writeFile(handle, payload, path, conflict) {
    const [filename, ...subfolders] = path.split('/').reverse();
    for (const name of subfolders.reverse()) handle = await handle.getDirectoryHandle(name, { create: true });
    const blob = typeof payload === 'string' ? await request(payload, 'blob', 300000) : payload;
    const write = async () => {
      let name = filename;
      if (conflict !== 'overwrite') {
        const dot = filename.lastIndexOf('.');
        let index = 2;
        while (true) {
          try {
            await handle.getFileHandle(name);
          } catch (error) {
            if (error.name === 'NotFoundError') break;
            if (error.name !== 'TypeMismatchError') throw error;
          }
          name = filename.slice(0, dot) + ' (' + index++ + ')' + filename.slice(dot);
        }
      }
      const file = await handle.getFileHandle(name, { create: true });
      const stream = await file.createWritable();
      try {
        await stream.write(blob);
        await stream.close();
      } catch (error) {
        await stream.abort().catch(() => {});
        throw error;
      }
      return { state: 'saved', path: [...subfolders, name].join('/') };
    };
    return navigator.locks ? navigator.locks.request('media-downloader:directory', write) : write();
  }

  function remoteConfig({ endpoint, username, password, device }) {
    let url;
    try { url = new URL(endpoint.trim()); } catch {
      throw new Error('请填写 WebDAV 目录的完整地址');
    }
    if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) ||
        url.username || url.password || url.search || url.hash) {
      throw new Error('请使用 HTTPS WebDAV 目录地址，并在单独的字段中填写账号和密码');
    }
    username = username.trim();
    if (username.includes(':') || (!username && password)) throw new Error('请填写有效的 WebDAV 用户名');
    device = device.trim();
    if (!device) throw new Error('请填写本机设备名');
    url.pathname = url.pathname.replace(/\/+$/, '') + '/';
    const headers = username ? {
      Authorization: 'Basic ' + encodeBase64(bytesToString(...encodeText(username + ':' + password))),
    } : {};
    return { url: url.href, headers, device, folders: new Set() };
  }

  function configuredWebdav(device = GM_getValue(REMOTE_DEVICE, '')) {
    return remoteConfig({ ...remoteDefaults, ...GM_getValue(REMOTE_SETTINGS, {}), device });
  }

  function webdavUrl(config, path) {
    return config.url + path.split('/').map(part => encodeURIComponent(part.toWellFormed())).join('/');
  }

  function webdav(config, method, path = '', headers = {}, data) {
    const url = webdavUrl(config, path);
    return new Promise((resolve, reject) => {
      const connectionError = new Error('无法连接 WebDAV。请检查地址、网络和 Tampermonkey 的访问权限');
      let request;
      const timer = setTimeout(() => {
        request?.abort();
        reject(new Error('WebDAV 请求超时'));
      }, data ? 300000 : 20000);
      try {
        request = GM_xmlhttpRequest({
          method, url, data, headers: { ...config.headers, ...headers }, anonymous: true, redirect: 'error',
          onload: response => { clearTimeout(timer); resolve(response.status); },
          onerror: () => {
            clearTimeout(timer);
            reject(connectionError);
          },
        });
      } catch {
        clearTimeout(timer);
        reject(connectionError);
      }
    });
  }

  function webdavError(action, status) {
    const reason = status === 401 ? '请核对用户名和密码' : status === 403 ? '请检查目录权限' :
      status === 404 ? '请核对远程目录地址' : status === 409 ? '请确认远程上级目录已存在' :
      status === 413 ? '文件超过服务器允许的大小' : '';
    return new Error(action + '失败（HTTP ' + status + '）' + (reason ? '。' + reason : ''));
  }

  async function checkWebdav(config, folder = '') {
    const status = await webdav(config, 'PROPFIND', folder, { Depth: '0' });
    if (status !== 207) throw webdavError('检查 WebDAV 目录', status);
  }

  async function saveRemoteFile(payload, path, config, exactPath = false) {
    const parts = path.split('/');
    const filename = parts.pop();
    let folder = '';
    for (const part of parts) {
      folder += part + '/';
      if (config.folders.has(folder)) continue;
      const status = await webdav(config, 'MKCOL', folder);
      if (status === 405) await checkWebdav(config, folder);
      else if (status !== 201) throw webdavError('创建远程子文件夹', status);
      config.folders.add(folder);
    }
    if (typeof payload === 'string') payload = await request(payload, 'blob', 300000);
    const staging = folder + '.upload-' + crypto.randomUUID() + '.part';
    const dot = filename.lastIndexOf('.');
    try {
      let staged;
      for (let index = 1; index <= 1000; index++) {
        const name = index === 1 ? filename : filename.slice(0, dot) + ' (' + index + ')' + filename.slice(dot);
        const target = folder + name;
        const blob = typeof payload === 'function' ? await payload(name) : payload;
        if (blob !== staged) {
          const sent = await webdav(config, 'PUT', staging, { 'Content-Type': blob.type || 'application/octet-stream' }, blob);
          if (sent !== 201 && sent !== 204) throw webdavError('上传文件', sent);
          staged = blob;
        }
        const status = await webdav(config, 'MOVE', staging, { Destination: webdavUrl(config, target), Overwrite: 'F' });
        if (status === 201 || status === 204) return { state: 'saved', path: target };
        if (status !== 412 || exactPath) throw webdavError('保存远程文件', status);
      }
      throw new Error('远程文件重名次数超过上限');
    } catch (error) {
      await webdav(config, 'DELETE', staging).catch(() => {});
      throw error;
    }
  }

  async function saveFile(payload, path, settings, handle) {
    if (settings.destination === 'remote') return saveRemoteFile(payload, path, settings.remote);
    if (handle) return writeFile(handle, payload, path, settings.conflict);
    if (GM_info.downloadMode === 'browser') {
      return { state: await gmDownload(payload, path, settings), path };
    }
    if (path.includes('/') || settings.saveAs || settings.conflict !== 'uniquify') {
      throw new Error(downloadErrors.not_enabled);
    }
    const blob = typeof payload === 'string' ? await request(payload, 'blob', 300000) : payload;
    return { state: anchorDownload(blob, path), path };
  }

  const filenameOf = path => path.split('/').at(-1);

  function renderMetadata(values, settings) {
    const metadata = Object.fromEntries(Object.entries(settings.metadata).map(([key, value]) =>
      [key, render(value, values, settings.missing)]));
    if (values.type === 'photo' && values.device) metadata.device_name ??= values.device;
    return metadata;
  }

  async function photoOutput(photo, values, settings) {
    const mode = settings.metadataMode;
    const sidecar = ['json', 'both'].includes(mode);
    if (!['auto', 'both'].includes(mode)) return { payload: photo.blob, sidecar };
    try {
      const metadata = renderMetadata(values, settings);
      const payload = await embedPhoto(photo, metadata, values.platform === 'Pixiv');
      return { payload, sidecar, embedded: metadata };
    } catch (error) {
      return { payload: photo.blob, sidecar: true, reason: error.message };
    }
  }

  const metadataBlob = metadata => new Blob([JSON.stringify(metadata, null, 2) + '\n'], { type: 'application/json' });

  function saveMetadata(metadata, path, settings, handle) {
    if (settings.destination === 'remote') {
      const remoteMetadata = { ...metadata, filename: filenameOf(path), device_name: settings.remote.device };
      return saveRemoteFile(metadataBlob(remoteMetadata), path + '.json', settings.remote, true);
    }
    return saveFile(metadataBlob(metadata), path + '.json', settings, handle);
  }

  function mediaPath(values, settings, paths) {
    const path = uniquePath(filePath(values, settings), candidate => paths.has(candidate.toLowerCase()));
    paths.add(path.toLowerCase());
    return path;
  }

  async function saveMedia(job, outer, settings, handle, paths, mirror) {
    const { post, layer, item, position } = job;
    if (item.kind === 'novel') return savePixivNovel(post, settings, handle, mirror);
    let source = item.kind === 'photo'
      ? item.source ? settings.original ? item.source : { ...item.source, url: item.photo }
        : photoSource(item.photo, settings.original)
      : item.ugoira ? item.source : videoSource(item, settings.quality);
    if (!source) throw new Error('未取得可下载的视频文件地址');
    const photo = item.kind === 'photo' ? await preparePhoto(item, source) : null;
    if (photo) source = photo.source;
    const values = contextFor(post, outer, layer, item, source, position, settings);
    const path = mediaPath(values, settings, paths);
    values.filename = filenameOf(path);
    const output = photo ? await photoOutput(photo, values, settings) : {
      payload: item.ugoira ? await request(source.url, 'blob', 300000, item.headers) : source.url,
      sidecar: settings.videoJson || item.ugoira, frames: item.ugoira,
    };
    if (item.ugoira && ascii(new Uint8Array(await output.payload.slice(0, 4).arrayBuffer()), 0, 4) !== 'PK\x03\x04') {
      throw new Error('Pixiv 未返回有效的动图 ZIP');
    }
    let metadataNotice = '';
    if (output.reason && !['gif', 'avif'].includes(source.ext)) {
      metadataNotice = values.filename + ' 的 XMP 已改存 JSON（' + output.reason + '）';
    }
    const saved = await savePreparedMedia(output, path, values, settings, handle);
    if (mirror) {
      const remotePath = mediaPath(values, mirror.settings, mirror.paths);
      mirror.enqueue(path, () => savePreparedMedia(output, remotePath, values, mirror.settings, null));
    }
    return { state: saved.state, warning: saved.warning || metadataNotice };
  }

  async function savePreparedMedia({ payload, sidecar, frames, embedded }, path, values, settings, handle) {
    const remote = settings.destination === 'remote';
    let embeddedName = embedded?.filename;
    // A failed MOVE can change the final name. Only rebuild XMP for the new candidate.
    async function namedPhoto(name) {
      embeddedName = embedded.filename;
      if (name === embeddedName) return payload;
      try {
        const photo = { bytes: new Uint8Array(await payload.arrayBuffer()), source: { ext: values.ext } };
        const renamed = await embedPhoto(photo, { filename: name }, site === 'pixiv');
        embeddedName = name;
        return renamed;
      } catch {
        return payload;
      }
    }
    const file = remote && embeddedName && embeddedName === values.filename ? namedPhoto : payload;
    const saved = await saveFile(file, path, settings, handle);
    const filename = filenameOf(saved.path);
    const xPhoto = site === 'x' && values.type === 'photo';
    const needsReceipt = remote && !xPhoto && (embeddedName !== filename || embedded?.device_name !== settings.remote.device);
    if (sidecar || needsReceipt) {
      const metadata = sidecar ? renderMetadata({ ...values, filename }, settings) : {};
      if (frames) metadata.frames = frames;
      try {
        await saveMetadata(metadata, saved.path, settings, handle);
      } catch (error) {
        return { ...saved, warning: filename + ' 的 JSON 元数据保存失败（' + error.message + '）' };
      }
    }
    if (remote && xPhoto && !sidecar && embeddedName === values.filename && embeddedName !== filename) {
      return { ...saved, warning: filename + ' 已上传，但图片内的文件名未能更新' };
    }
    return saved;
  }

  let style;
  function ensureStyles() {
    if (style?.isConnected) return;
    style = document.createElement('style');
    style.textContent = [
      '.xmd-download{display:inline-flex;flex:0 0 auto;align-self:center;align-items:center;justify-content:center;width:28px;height:28px;border:0;border-radius:50%;padding:4px;margin:0;margin-inline-start:10px;color:var(--xmd-color,#536471);background:transparent;cursor:pointer}',
      '.xmd-share-actions{display:inline-flex!important;flex-direction:row!important;align-items:center}',
      '.xmd-download.xmd-floating-download{pointer-events:auto;width:var(--xmd-native-action-size,28px);height:var(--xmd-native-action-size,28px);padding:0;margin-inline-start:clamp(10px,4vw,22px)}',
      '[data-engagement-action="share"]+.xmd-download{margin-inline-start:0;width:36px;height:36px}',
      '.xmd-post-actions{container-type:inline-size}',
      '.xmd-post-actions:has(>.xmd-floating-download){padding-inline:0;gap:0}',
      '@container (max-width:400px){',
      '.xmd-post-actions .x-engagement-pill{padding-inline:0;min-width:28px}',
      '.xmd-post-actions>[data-engagement-action]{flex:auto}',
      '.xmd-post-actions .xmd-download{width:28px;height:28px;margin-inline-start:0}}',
      '@container (max-width:340px){.xmd-post-actions .x-animated-count-visual{font-size:11px}}',
      '.xmd-download svg{width:1.18em;height:1.18em;flex:none;fill:currentColor}',
      '.xmd-download:hover,.xmd-download:focus-visible{color:#1d9bf0;background:rgba(29,155,240,.12)}',
      '.xmd-download:disabled{cursor:progress;opacity:.55}',
      '.xmd-download.xmd-pixiv-download{position:fixed;right:16px;bottom:24px;z-index:9990;width:40px;height:40px;color:#0075c2;background:#fff;box-shadow:0 1px 6px #0003}',
      '.xmd-download.xmd-pixiv-download:hover,.xmd-download.xmd-pixiv-download:focus-visible{background:#e8f6ff}',
      '.xmd-dialog,.xmd-toast{box-sizing:border-box;font:14px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:#0f1419;background:#fff;border:1px solid #cfd9de;border-radius:16px}',
      '.xmd-dark{background:#15202b;color:#f7f9f9;border-color:#536471;color-scheme:dark}',
      '.xmd-dialog{width:min(680px,calc(100vw - 28px));max-height:calc(100vh - 40px);padding:0;overscroll-behavior:contain}',
      '.xmd-dialog::backdrop{background:rgba(0,0,0,.56)}',
      '.xmd-dialog form{margin:0;padding:20px 22px}',
      '.xmd-dialog h2{font-size:21px;margin:0 0 14px}',
      '.xmd-dialog header{position:sticky;top:0;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 22px;background:#fff;border-bottom:1px solid #cfd9de}',
      '.xmd-dark header{background:#15202b;border-color:#536471}',
      '.xmd-dialog header h2{font-size:18px;margin:0}',
      '.xmd-dialog header button{flex:none}',
      '.xmd-dialog .xmd-formats{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px}',
      '.xmd-formats code{font-size:12px;font-weight:700;padding:2px 7px;border:1px solid #8899a6;border-radius:5px}',
      '.xmd-dialog fieldset{border:1px solid #cfd9de;border-radius:10px;padding:10px 12px;margin:0 0 14px;min-width:0}',
      '.xmd-dark fieldset{border-color:#536471}',
      '.xmd-dialog legend{padding:0 5px;font-weight:700}',
      '.xmd-dialog label{display:block;margin:7px 0}',
      '.xmd-dialog input:not([type=checkbox]),.xmd-dialog select,.xmd-dialog textarea{display:block;box-sizing:border-box;width:100%;font:inherit;color:inherit;background:transparent;border:1px solid #8899a6;border-radius:7px;padding:6px 8px;margin-top:3px}',
      '.xmd-dialog textarea,.xmd-dialog code{font-family:ui-monospace,SFMono-Regular,monospace;overflow-wrap:anywhere}',
      '.xmd-dialog output{display:block;overflow-wrap:anywhere;margin:6px 0}',
      '.xmd-dialog small{display:block;margin:5px 0;opacity:.83}',
      '.xmd-dialog button,.xmd-toast button{font:inherit;color:inherit;border:1px solid #8899a6;border-radius:18px;padding:5px 11px;background:transparent;cursor:pointer}',
      '.xmd-dialog button[type=submit]{background:#0866a9;color:white;border-color:transparent;font-weight:700}',
      '.xmd-dialog footer{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end}',
      '.xmd-dialog [hidden]{display:none!important}',
      '.xmd-settings{width:min(900px,calc(100vw - 28px));max-height:calc(100dvh - 28px);overflow:hidden}',
      '.xmd-settings[open]{display:flex;flex-direction:column;box-shadow:0 16px 64px #0003}',
      '.xmd-settings header,.xmd-settings footer{flex:none}',
      '.xmd-dialog.xmd-settings form{display:flex;flex-direction:column;min-height:0;padding:0}',
      '.xmd-settings-body>div{min-width:0}',
      '.xmd-settings output{padding:10px 12px;background:#1681c51a;border-radius:8px;font-size:13px}',
      '.xmd-settings button:hover{background-color:#1681c523}',
      '.xmd-settings button[type=submit]:hover{background:#07558d}',
      '.xmd-settings :focus-visible{outline:2px solid #2196db;outline-offset:2px}',
      '.xmd-settings label small[role=status]{color:#bd3621;opacity:1}',
      '.xmd-settings.xmd-dark label small[role=status]{color:#ffb4a9}',
      '@media(max-width:420px){.xmd-settings header{padding:10px 12px}.xmd-settings footer button{font-size:12px;padding:6px 8px}.xmd-settings footer{gap:5px}}',
      '.xmd-settings-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;padding:16px 20px;overflow:auto;scrollbar-gutter:stable}',
      '.xmd-settings fieldset{border-color:#dce3ea;padding:10px 12px}',
      '.xmd-settings fieldset fieldset{margin:8px 0;padding:6px 9px}',
      '.xmd-settings.xmd-dark fieldset,.xmd-settings.xmd-dark footer{border-color:#536471}',
      '.xmd-settings label{margin:9px 0}',
      '.xmd-folder-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;margin:2px 0 12px}',
      '.xmd-folder-controls small{flex:1 1 140px;margin:0;font-size:13px;opacity:1}',
      '.xmd-settings label:has(input[type=checkbox]){display:flex;align-items:center;justify-content:space-between;flex-direction:row-reverse;gap:10px}',
      '.xmd-settings input[type=checkbox]{appearance:none;position:relative;flex:none;width:34px;height:20px;border:1px solid #8899a6;border-radius:12px;background:#708290;cursor:pointer}',
      '.xmd-settings input[type=checkbox]::after{content:"";position:absolute;inset:2px auto auto 2px;width:14px;height:14px;border-radius:50%;background:white}',
      '.xmd-settings input[type=checkbox]:checked{background:#0866a9;border-color:#0866a9}',
      '.xmd-settings input[type=checkbox]:checked::after{transform:translateX(14px)}',
      '.xmd-settings .xmd-template-parts{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 10px}',
      '.xmd-settings .xmd-template-parts button{font-size:12px;padding:2px 7px}',
      '.xmd-settings pre,.xmd-settings small{overflow-wrap:anywhere;white-space:pre-wrap}',
      '.xmd-settings footer{border-top:1px solid #dce3ea;padding:12px 20px;align-items:center}',
      '.xmd-settings footer .xmd-reset{margin-inline-end:auto}',
      '.xmd-settings footer [role=alert]{flex:0 0 100%;color:#b42318}',
      '.xmd-settings.xmd-dark footer [role=alert]{color:#ffb4a9}',
      '@media(max-width:650px){.xmd-settings .xmd-settings-body{grid-template-columns:minmax(0,1fr);gap:0;padding:12px}.xmd-settings footer{padding:9px 12px}}',
      '.xmd-dialog dl{display:grid;grid-template-columns:max-content 1fr;gap:3px 9px}',
      '.xmd-dialog dd{margin:0}.xmd-dialog summary,.xmd-toast summary{cursor:pointer}',
      '.xmd-toast{position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:min(430px,calc(100vw - 32px));max-height:46vh;overflow:auto;padding:12px 14px;box-shadow:0 3px 16px #0003;overflow-wrap:anywhere}',
      '.xmd-toast button{margin:0 0 4px 8px;float:right}.xmd-toast details{margin-top:4px}.xmd-toast ul{padding-left:21px}',
      '@media(max-width:480px){.xmd-download:not(.xmd-floating-download){width:23px;height:26px;padding:3px;margin-inline-start:8px}.xmd-dialog form{padding:12px}}',
    ].join('\n') + (site === 'x' ? '' : '\n' + nativeButtonStyles);
    document.documentElement.append(style);
  }

  function element(tag, text = '') {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  }

  function darkMode() {
    if (!document.body) return false;
    if (site === 'weibo' && document.documentElement.dataset.theme === 'dark') return true;
    if (site === 'discord' && document.documentElement.matches('.theme-dark,.theme-darker,.theme-midnight')) return true;
    const channels = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g)?.map(Number);
    return Boolean(channels && channels.slice(0, 3).every(value => value < 90) && channels[3] !== 0);
  }

  let previousToast;
  function notify(message, notes = [], persistent = false) {
    previousToast?.remove();
    ensureStyles();
    const toast = element('aside');
    toast.className = 'xmd-toast' + (darkMode() ? ' xmd-dark' : '');
    const dismiss = element('button', '关闭');
    dismiss.type = 'button';
    dismiss.addEventListener('click', () => toast.remove());
    const status = element('div', message);
    status.setAttribute('role', 'status');
    toast.append(dismiss, status);
    if (notes.length) {
      const details = element('details');
      const list = element('ul');
      for (const note of notes) list.append(element('li', note));
      details.append(element('summary', '查看详情（' + notes.length + ' 项）'), list);
      toast.append(details);
    }
    document.body.append(toast);
    previousToast = toast;
    if (!persistent && !notes.length) setTimeout(() => toast.remove(), 5000);
  }

  const viewerArrow = 'M12 16l5.7-5.7-1.41-1.42L13 12.18V2.59h-2v9.59l-3.3-3.3-1.41 1.42L12 16z';
  const postArrow = 'M12 17.25l5.7-5.7-1.41-1.42L13 13.43V2.59h-2v10.84l-3.3-3.3-1.41 1.42L12 17.25z';
  const tray = 'M21 15l-.02 3.51c0 1.38-1.12 2.49-2.5 2.49H5.5C4.11 21 3 19.88 3 18.5V15h2v3.5c0 .28.22.5.5.5h12.98c.28 0 .5-.22.5-.5L19 15h2z';
  const menu = '聚合媒体下载设置（' + siteNames[site] + '）';

  function syncButtonAppearance(button, share, floating) {
    const svg = share.querySelector('svg');
    const path = svg?.querySelector('path');
    if (!share.matches(':hover') || !button.style.getPropertyValue('--xmd-color')) {
      const fill = path && getComputedStyle(path).fill;
      const color = [fill, svg && getComputedStyle(svg).color]
        .find(value => value?.startsWith('rgb') && value !== 'rgb(29, 155, 240)') ||
        (floating ? '#fff' : darkMode() ? '#71767a' : '#536471');
      // X uses 123 for the blue channel on some dark-theme controls.
      const matched = color === 'rgb(113, 118, 123)' ? 'rgb(113, 118, 122)' : color;
      if (button.style.getPropertyValue('--xmd-color') !== matched) button.style.setProperty('--xmd-color', matched);
    }
    const width = svg?.getBoundingClientRect().width;
    const size = (width || 18) / 1.18 + 'px';
    if (button.style.fontSize !== size) button.style.fontSize = size;
    if (floating && width) button.style.setProperty('--xmd-native-action-size', width + 'px');
  }

  function makeButton(root) {
    const button = element('button');
    button.className = BUTTON;
    button.type = 'button';
    button.title = '下载此帖媒体（右键打开设置）';
    button.setAttribute('aria-label', '下载此帖媒体');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const arrowPath = document.createElementNS(svg.namespaceURI, 'path');
    const inViewer = root.closest(VIEWER) && MEDIA_ROUTE.test(location.pathname);
    arrowPath.setAttribute('d', inViewer ? viewerArrow : postArrow);
    arrowPath.setAttribute('transform', 'translate(0 -1.6)');
    const trayPath = document.createElementNS(svg.namespaceURI, 'path');
    trayPath.setAttribute('d', tray);
    svg.append(arrowPath, trayPath);
    button.append(svg);
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      // A reused row can move between the gallery and a post as X renders the sidebar.
      const current = button.closest(ARTICLE) || button.closest(VIEWER);
      if (current) startDownload(current, button);
    });
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      event.stopPropagation();
      openSettings();
    });
    return button;
  }

  async function directoryRecord(mode, handle) {
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open('media-downloader', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('directories');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction('directories', mode);
        const store = transaction.objectStore('directories');
        const request = handle ? store.put(handle, 'selected') : store.get('selected');
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }

  function restoreDirectory() {
    if (directory) return Promise.resolve();
    directoryRestore ??= directoryRecord('readonly').then(handle => { directory ??= handle; }, () => {})
      .finally(() => { directoryRestore = undefined; });
    return directoryRestore;
  }

  function chooseDirectory() {
    if (typeof page.showDirectoryPicker !== 'function') throw new Error('当前浏览器不支持本地文件夹选择');
    return page.showDirectoryPicker({ id: 'media-downloader', mode: 'readwrite', startIn: 'downloads' });
  }

  async function rememberDirectory(handle) {
    directory = handle;
    try {
      await directoryRecord('readwrite', handle);
      directorySaveFailed = false;
    } catch {
      directorySaveFailed = true;
    }
    return handle;
  }

  function showIsolatedDialog(dialog) {
    const host = element('div');
    host.attachShadow({ mode: 'open' }).append(style.cloneNode(true), dialog);
    // Discord handles Escape at the window and jumps to the latest message.
    if (site === 'discord') dialog.addEventListener('keydown', event => event.stopPropagation());
    dialog.addEventListener('close', () => host.remove(), { once: true });
    document.body.append(host);
    dialog.showModal();
  }

  function withFolderGesture(label, action) {
    if (navigator.userActivation?.isActive !== false) return action();
    return new Promise((resolve, reject) => {
      ensureStyles();
      const dialog = element('dialog');
      dialog.className = 'xmd-dialog' + (darkMode() ? ' xmd-dark' : '');
      dialog.setAttribute('aria-label', '本地文件夹权限');
      const form = element('form');
      const heading = element('h2', '本地文件夹权限');
      const cancel = element('button', '取消');
      cancel.type = 'button';
      cancel.addEventListener('click', () => dialog.close());
      const submit = element('button', label);
      submit.type = 'submit';
      const footer = element('footer');
      footer.append(cancel, submit);
      form.append(heading, footer);
      form.addEventListener('submit', event => {
        event.preventDefault();
        const result = action();
        resolve(result);
        dialog.close();
      }, { once: true });
      dialog.addEventListener('close', () => {
        reject(new DOMException('已取消文件夹授权', 'AbortError'));
      }, { once: true });
      dialog.append(form);
      showIsolatedDialog(dialog);
    });
  }

  async function accessDirectory() {
    await restoreDirectory();
    if (!directory) {
      return withFolderGesture('选择文件夹并下载', async () => rememberDirectory(await chooseDirectory()));
    }
    const handle = directory;
    const permission = { mode: 'readwrite' };
    if (await handle.queryPermission(permission) !== 'granted') {
      const granted = await withFolderGesture('授权当前文件夹并下载', async () => handle.requestPermission(permission));
      if (granted !== 'granted') throw new Error('Chrome 未授予所选文件夹的写入权限');
    }
    return handle;
  }

  async function selectedDirectory(settings) {
    if (settings.destination !== 'directory') return null;
    directoryAccess ??= accessDirectory().finally(() => { directoryAccess = undefined; });
    return directoryAccess;
  }

  function startDownload(root, button) {
    const settings = options();
    const snapshot = inspect(root);
    if (!snapshot) {
      notify('未能识别当前帖子的链接');
      return;
    }
    enqueueDownload(snapshot.outer.id, button, settings, () => resolvePosts(snapshot, settings, snapshot.gallery));
  }

  function enqueueDownload(id, button, settings, resolve) {
    if (active.has(id)) {
      notify('此帖已在下载队列中');
      return;
    }
    if (settings.destination === 'browser' && settings.folder && GM_info.downloadMode !== 'browser') {
      notify('子文件夹需要 Tampermonkey 的浏览器 API 下载模式',
        [browserDownloadHelp, '也可在脚本设置中改用手动选择本地文件夹。']);
      return;
    }
    const remote = settings.destination === 'remote';
    let uploadSettings;
    let uploadError;
    if (remote || settings.backgroundUpload) {
      try {
        uploadSettings = { ...settings, destination: 'remote', remote: configuredWebdav(settings.device) };
        if (remote) settings = uploadSettings;
      } catch (error) {
        if (remote) {
          notify('上传未开始', [error.message]);
          return;
        }
        uploadError = error.message;
      }
    }
    active.add(id);
    if (button) {
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
    }
    const directoryPromise = selectedDirectory(settings).then(handle => ({ handle }), error => ({ error }));
    queue = queue.then(async () => {
      const { handle, error } = await directoryPromise;
      if (error) throw error;
      if (settings.feedback) notify(site === 'pixiv' ? '正在读取 Pixiv 作品…' : '正在读取帖子媒体…', [], true);
      const { posts, warnings, only, independent } = await resolve();
      if (uploadError) warnings.push('WebDAV 后台上传未开始：' + uploadError);
      if (handle && directorySaveFailed) warnings.push('浏览器未能记住所选文件夹，重新打开页面后需再选。');
      const jobs = posts.flatMap((post, layer) => post.media.map((item, position) =>
        ({ post, layer: independent ? 0 : layer, item, position }))
        .filter(({ item }) => settings[item.kind] && (!only || item === only)));
      if (!jobs.length) {
        notify(site === 'pixiv' ? '未找到符合设置的 Pixiv 作品' : '未找到符合设置的图片或视频', warnings);
        return;
      }
      let saved = 0;
      let requested = 0;
      let failures = 0;
      const paths = new Set();
      const uploads = [];
      const mirror = !remote && uploadSettings && {
        settings: uploadSettings,
        paths: new Set(),
        enqueue(path, upload) {
          const result = uploadQueue.then(async () => {
            try {
              const saved = await upload();
              return { saved: true, warning: saved.warning };
            } catch (error) {
              return { saved: false, warning: filenameOf(path) + '：' + error.message };
            }
          });
          uploadQueue = result;
          uploads.push(result);
        },
      };
      for (const [index, job] of jobs.entries()) {
        if (settings.feedback) notify('正在处理 ' + (index + 1) + '/' + jobs.length + ' 项媒体…', [], true);
        try {
          const result = await saveMedia(job, independent ? job.post : posts[0], settings, handle, paths, mirror);
          if (result.state === 'saved') saved++;
          else requested++;
          if (result.warning) warnings.push(result.warning);
        } catch (error) {
          failures++;
          const label = job.item.kind === 'novel' ? '小说' : '媒体 ' + (job.position + 1);
          warnings.push([at(job.post.handle), job.post.id || '引用帖', label].filter(Boolean).join(' / ') + '：' + error.message);
        }
      }
      const parts = [];
      if (saved) parts.push((remote ? '已上传 ' : '已保存 ') + saved + ' 项媒体');
      if (requested) parts.push('已提交 ' + requested + ' 项，请查看 Chrome 下载记录');
      if (failures) parts.push(failures + ' 项失败');
      if (uploads.length) {
        parts.push('已排队上传 ' + uploads.length + ' 项');
        void Promise.all(uploads).then(results => {
          const uploaded = results.filter(result => result.saved).length;
          const notes = results.map(result => result.warning).filter(Boolean);
          const summary = 'WebDAV 已上传 ' + uploaded + '/' + results.length + ' 项';
          if (settings.feedback || notes.length) notify(summary, notes);
        });
      }
      if (settings.feedback || warnings.length) notify(parts.join('，'), warnings);
    }).catch(error => {
      if (error.name !== 'AbortError') notify(remote ? '上传未开始' : '下载未开始', [error.message]);
    }).finally(() => {
      active.delete(id);
      if (button) {
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }
    });
  }

  function shareButton(group) {
    const candidates = [...group.querySelectorAll('button,[role="button"]')]
      .filter(button => button.closest('[role="group"]') === group);
    const share = candidates.find(button => button.dataset.engagementAction === 'share' || button.dataset.testid === 'share');
    return share || candidates.find(button =>
      button.querySelector('[data-testid="share"],use[href="#icon-share-ios"]') ||
      /^(share(?: this (?:post|tweet))?|分享(?:此帖|帖子|推文)?|分享貼文|共有(?:する)?|compartir|partager)$/i.test(button.getAttribute('aria-label') || '') ||
      [...button.querySelectorAll('svg path')].some(path => path.getAttribute('d')?.startsWith(SHARE)));
  }

  function cachedMedia(id, depth) {
    const post = cache.get(id);
    return Boolean(post?.media.length || (depth > 0 && post?.quoteId && cachedMedia(post.quoteId, depth - 1)));
  }

  function attach(group, root, settings) {
    const share = shareButton(group);
    const existing = [...group.querySelectorAll('.' + BUTTON)].find(button => button.closest('[role="group"]') === group);
    const removeButton = () => {
      group.classList.toggle('xmd-post-actions', false);
      existing?.parentElement.classList.remove('xmd-share-actions');
      existing?.remove();
    };
    if (!share) {
      removeButton();
      return;
    }
    const snapshot = inspect(root);
    const show = snapshot && (settings.button === 'all' ||
      snapshot.outer.media.length || (snapshot.hasQuote && settings.quoteDepth > 0) ||
      cachedMedia(snapshot.outer.id, settings.quoteDepth) ||
      snapshot.gallery);
    if (!show) {
      removeButton();
      return;
    }
    const button = existing || makeButton(root);
    const floating = snapshot.gallery && root.matches(VIEWER);
    group.classList.toggle('xmd-post-actions', share.dataset.engagementAction === 'share');
    button.classList.toggle('xmd-floating-download', floating);
    syncButtonAppearance(button, share, floating);
    if (floating) {
      let slot = share;
      while (slot.parentElement !== group) slot = slot.parentElement;
      if (slot.nextElementSibling !== button) slot.after(button);
      return;
    }
    const row = share.parentElement;
    if (row !== group && row.childElementCount === 1) row.classList.add('xmd-share-actions');
    if (share.nextElementSibling !== button) share.after(button);
  }

  let scanFrame = 0;
  function scheduleScan() {
    if (scanFrame || !document.body) return;
    scanFrame = requestAnimationFrame(() => {
      scanFrame = 0;
      if (site === 'pixiv') {
        scanPixiv();
        return;
      }
      if (site === 'discord') {
        scanDiscord();
        return;
      }
      const settings = options();
      if (site !== 'x') {
        scanOtherSite();
        return;
      }
      const gallery = MEDIA_ROUTE.test(location.pathname);
      for (const group of document.querySelectorAll('[role="group"]')) {
        const root = group.closest(ARTICLE) || (gallery && group.closest(VIEWER));
        if (root) attach(group, root, settings);
      }
    });
  }

  function optionGroup(parent, title) {
    const group = element('fieldset');
    group.append(element('legend', title));
    parent.append(group);
    return group;
  }

  function openSettings() {
    if (settingsDialog?.open) return;
    ensureStyles();
    const settings = options();
    let pickedDirectory;
    const dialog = element('dialog');
    dialog.className = 'xmd-dialog xmd-settings' + (darkMode() ? ' xmd-dark' : '');
    dialog.setAttribute('aria-labelledby', 'xmd-settings-title');
    const form = element('form');
    form.noValidate = true;
    const body = element('div');
    body.className = 'xmd-settings-body';
    const left = element('div');
    const right = element('div');
    body.append(left, right);
    const heading = element('h2', menu);
    heading.id = 'xmd-settings-title';
    const header = element('header');
    const close = element('button', '关闭 ✕');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭设置');
    close.addEventListener('click', () => dialog.close());
    header.append(heading, close);
    const controls = {};

    function field(parent, key, labelText, type = 'text', choices) {
      const label = element('label');
      const labelTitle = element('span', labelText);
      const input = element(type === 'select' ? 'select' : type === 'textarea' ? 'textarea' : 'input');
      if (type === 'select') {
        for (const [value, name] of choices) {
          const option = element('option', name);
          option.value = value;
          input.append(option);
        }
      } else if (type === 'textarea') {
        input.rows = key === 'filename' ? 3 : 9;
        input.spellcheck = false;
      } else {
        input.type = type;
      }
      if (type === 'checkbox') {
        input.checked = settings[key];
        label.append(input, ' ', labelTitle);
      } else {
        input.value = key === 'metadata' ? JSON.stringify(settings[key], null, 2) : settings[key];
        label.append(labelTitle, input);
      }
      const error = element('small');
      error.setAttribute('role', 'status');
      error.hidden = true;
      label.append(error);
      parent.append(label);
      controls[key] = { input, label, type, error };
      return input;
    }

    const locationGroup = optionGroup(left, '保存位置');
    const destination = field(locationGroup, 'destination', '下载方式', 'select', [
      ['browser', 'Chrome 下载目录'], ['directory', '手动选择本地文件夹'], ['remote', '上传到 WebDAV'],
    ]);
    const folder = field(locationGroup, 'folder', 'Chrome 子文件夹模板（相对于 Chrome 下载目录）');
    folder.placeholder = '留空直接保存到 Chrome 下载目录';
    folder.maxLength = 320;
    const folderControls = element('div');
    folderControls.className = 'xmd-folder-controls';
    const chosen = element('small');
    chosen.setAttribute('role', 'status');
    const pick = element('button', '选择文件夹…');
    pick.type = 'button';
    folderControls.append(pick, chosen);
    locationGroup.append(folderControls);
    const directoryFolder = field(locationGroup, 'directoryFolder', '本地子文件夹模板（相对于所选文件夹）');
    directoryFolder.placeholder = '留空直接保存到所选文件夹';
    directoryFolder.maxLength = 320;
    field(locationGroup, 'saveAs', '每个文件下载时询问保存位置', 'checkbox');
    const conflict = field(locationGroup, 'conflict', '文件名重复时', 'select', [
      ['uniquify', '自动追加序号'], ['overwrite', '覆盖已有文件'], ['prompt', '由 Chrome 询问'],
    ]);
    const locationHelp = element('small');
    const downloadMode = element('small');
    const browserApi = GM_info.downloadMode === 'browser';
    downloadMode.textContent = (browserApi ? '当前使用 Tampermonkey 的浏览器 API 下载模式。'
      : '子文件夹、询问保存位置和重名处理需要浏览器 API 下载模式。' + browserDownloadHelp) +
      ' 若提示扩展名受限，请在「' + whitelistSetting + '」添加对应扩展名并保存。';
    const preview = element('output');
    locationGroup.append(locationHelp, preview);
    const warning = element('small', '如果下载目录本身叫 Chrome，请去掉模板开头的 Chrome/。');
    warning.setAttribute('role', 'status');
    const help = element('details');
    help.append(element('summary', 'Tampermonkey 下载设置'), downloadMode);
    help.open = !browserApi;
    controls.folder.label.after(warning, help);
    const device = field(locationGroup, 'device', '本机设备名（各站点共用）');
    device.placeholder = '例如 desktop-windows';
    device.maxLength = 80;
    locationGroup.append(element('small', '设备名会加在文件名前。也可用 %device% 指定位置。'));
    const backgroundUpload = field(locationGroup, 'backgroundUpload', '本地保存后上传到 WebDAV（各站点共用）', 'checkbox');
    const remote = optionGroup(locationGroup, 'WebDAV');
    const remoteFolder = field(remote, 'remoteFolder', '远程子文件夹模板');
    remoteFolder.placeholder = defaults.remoteFolder;
    remoteFolder.maxLength = 320;
    const uploadHelp = element('small', '后台上传在当前标签页运行。请等上传结束后再关闭或刷新页面。');
    const remotePreview = element('output');
    remote.append(remotePreview, uploadHelp);
    const check = element('button', '检查连接');
    check.type = 'button';
    const connection = element('small');
    connection.setAttribute('role', 'status');
    check.addEventListener('click', async () => {
      check.disabled = true;
      connection.textContent = '正在连接…';
      try {
        await checkWebdav(configuredWebdav(device.value));
        connection.textContent = '远程目录可以访问。上传时会检查写入权限。';
      } catch (error) {
        connection.textContent = error.message;
      } finally {
        check.disabled = false;
      }
    });
    remote.append(check, connection);
    let restorePrompt = false;
    const updateDirectory = () => {
      const custom = destination.value === 'directory';
      const uploading = destination.value === 'remote';
      const browser = destination.value === 'browser';
      controls.folder.label.hidden = !browser;
      controls.directoryFolder.label.hidden = !custom;
      controls.saveAs.label.hidden = help.hidden = !browser;
      folderControls.hidden = !custom;
      controls.backgroundUpload.label.hidden = uploading;
      remote.hidden = !uploading && !backgroundUpload.checked;
      remotePreview.hidden = uploadHelp.hidden = uploading || !backgroundUpload.checked;
      controls.conflict.label.hidden = uploading;
      conflict.querySelector('option[value="prompt"]').disabled = custom;
      if (custom && conflict.value === 'prompt') {
        restorePrompt = true;
        conflict.value = 'uniquify';
      } else if (browser && restorePrompt) {
        conflict.value = 'prompt';
        restorePrompt = false;
      }
      pick.textContent = pickedDirectory || directory ? '更改文件夹…' : '选择文件夹…';
      chosen.textContent = pickedDirectory ? '待保存的文件夹：' + pickedDirectory.name
        : directory ? '当前文件夹：' + directory.name + (directorySaveFailed ? '（仅本页可用）' : '')
        : '尚未选择文件夹。点击下载时会提示选择。';
      locationHelp.textContent = custom
        ? '用 / 分隔子文件夹，下载时自动创建。浏览器按站点记住所选文件夹。'
        : uploading
        ? '上传时自动创建子文件夹，重名时追加序号。每个媒体文件旁都会保存包含设备名的 JSON。'
        : '只填下载目录下的相对路径，例如 ' + defaults.folder + '/%author%。留空直接保存到下载目录。';
    };
    pick.addEventListener('click', async () => {
      try {
        pickedDirectory = await chooseDirectory();
        updateDirectory();
        refreshPreview();
      } catch (error) {
        if (error.name !== 'AbortError') chosen.textContent = '无法选择文件夹：' + error.message;
      }
    });
    updateDirectory();

    const media = optionGroup(right, '下载范围');
    media.append(element('small', '格式由平台提供的媒体决定，脚本保留实际格式，不转换文件。'));
    function mediaGroup(title, key, label, formats) {
      const group = optionGroup(media, title);
      field(group, key, label, 'checkbox');
      const badges = element('div');
      badges.className = 'xmd-formats';
      badges.setAttribute('aria-label', title + '常见格式');
      badges.append(...formats.map(format => element('code', format)));
      group.append(badges);
      return group;
    }
    const photos = mediaGroup('图片', 'photo', '下载图片', ['JPG / JPEG', 'PNG', 'WebP', 'AVIF', 'GIF']);
    field(photos, 'original', '优先下载平台提供的原尺寸图片', 'checkbox');
    const mode = field(photos, 'metadataMode', '图片元数据', 'select', [
      ['auto', '图片写入 XMP，无法内嵌时保存 JSON'],
      ['both', '图片写入 XMP，同时保存图片 JSON'],
      ['json', '仅保存图片 JSON'], ['off', '关闭图片元数据'],
    ]);
    photos.append(element('small', site === 'x'
      ? '自动模式下，图片写入 XMP 后直接保存。WebDAV 不额外生成图片信息文件。'
      : '图片写入 XMP 时会附上已设置的设备名。自动模式下，文件名和设备名已写入图片时，WebDAV 不再另存 JSON。'));
    if (site === 'pixiv') {
      const animation = mediaGroup('动图', 'gif', '下载 Pixiv 动图', ['ZIP', 'JSON']);
      animation.append(element('small', '下载 Pixiv 提供的帧文件 ZIP 和记录每帧时长的 JSON。'));
      const novels = mediaGroup('小说', 'novel', '下载 Pixiv 小说', ['EPUB', 'TXT']);
      field(novels, 'novelFormat', '小说格式', 'select', [['epub', 'EPUB'], ['txt', 'TXT（UTF-8）']]);
      novels.append(element('small', '通过 Chrome 下载 EPUB 时，请在「' + whitelistSetting + '」添加 .epub。手动选择本地文件夹时可直接保存。'));
    } else if (site === 'discord') {
      media.append(element('small', '仅下载已加载消息中的图片。连发按同一人相邻的消息分组。'));
    } else if (site !== 'bili') {
      const videos = mediaGroup('视频', 'video', '下载视频', ['MP4']);
      if (site === 'x') {
        const gifs = mediaGroup('动图', 'gif', '下载 X 动图', ['MP4']);
        gifs.append(element('small', 'X 动图保存为平台提供的 MP4 文件。图片中的 GIF 按图片设置下载。'));
      }
      if (site === 'xhs') {
        const live = mediaGroup('实况照片', 'live', '下载实况照片的动态部分', ['MP4']);
        live.append(element('small', '静态照片由「图片」设置控制。动态部分单独保存为 MP4。'));
      }
      field(videos, 'quality', { x: '画质（视频和动图共用）', xhs: '画质（视频和实况片段共用）' }[site] || '视频画质', 'select', [
        ['best', '优先最高码率'], ['720', '优先约 720p 或更低'], ['small', '优先较小的版本'],
      ]);
      field(videos, 'videoJson', { x: '为视频和动图另存 JSON', xhs: '为视频和实况片段另存 JSON' }[site] || '为视频另存 JSON', 'checkbox');
    } else {
      media.append(element('small', 'B 站当前支持动态和图文中的图片。视频稿件下载不在当前支持范围内。'));
    }
    if (site === 'x' || site === 'weibo') {
      const quotes = optionGroup(right, site === 'x' ? 'X 引用帖' : '微博转发');
      field(quotes, 'quoteDepth', (site === 'x' ? '引用' : '转发') + '深度（0 仅下载当前帖）', 'number').min = 0;
      controls.quoteDepth.input.max = 5;
      controls.quoteDepth.input.required = true;
      field(quotes, 'attribution', (site === 'x' ? '引用' : '转发') + '媒体的命名及通用元数据', 'select', [
        ['source', '使用媒体所属帖的信息'], ['outer', '使用外层帖的信息，同时保留来源字段'],
      ]);
      field(quotes, 'lookup', site === 'x' ? '页面数据不完整时读取 X 帖子页或公开嵌入服务' : '下载时读取微博正文数据', 'checkbox');
    }
    const naming = optionGroup(left, '文件名');
    const template = field(naming, 'filename', '文件名模板', 'textarea');
    template.addEventListener('input', () => {
      if (template.value.includes('\n')) template.value = template.value.replace(/\n/g, '');
    });
    template.required = true;
    template.maxLength = 420;
    const parts = element('div');
    parts.className = 'xmd-template-parts';
    for (const key of ['device', 'date', site === 'x' ? 'handle' : 'author', 'postid', 'index', 'ext']) {
      const part = element('button', '%' + key + '%');
      part.type = 'button';
      part.title = '插入' + fields[key];
      part.addEventListener('click', () => {
        template.setRangeText(part.textContent, template.selectionStart, template.selectionEnd, 'end');
        template.focus();
        refreshPreview();
      });
      parts.append(part);
    }
    naming.append(parts);
    field(naming, 'timezone', '%date% 和 %time% 使用的时区', 'select', [
      ['local', '浏览器本地时区'], ['china', '北京时间'], ['utc', 'UTC'],
    ]);
    field(naming, 'titleLength', '%postname% 最大字符数', 'number').min = 1;
    controls.titleLength.input.max = 250;
    controls.titleLength.input.required = true;
    field(naming, 'missing', '缺失字段的替代文字（可留空）').maxLength = 80;

    const metadata = optionGroup(left, '元数据字段与模板');
    field(metadata, 'metadata', '字段模板（JSON）', 'textarea');
    metadata.append(element('small', '每行设置字段名与模板，例如 "description": "%posttext%"。可删除或新增字段。title、creator、description、source、identifier、created 同时映射到标准 XMP 字段。'));
    if (site === 'pixiv') metadata.append(element('small', 'Pixiv 字段写入独立的 XMP 命名空间。仅在缺少对应标准字段时补写，包括标签字段。'));
    const reference = element('details');
    const legend = element('dl');
    for (const [key, description] of Object.entries(fields)) {
      const term = element('dt');
      term.append(element('code', '%' + key + '%'));
      legend.append(term, element('dd', description));
    }
    reference.append(element('summary', '查看全部模板字段'), legend, element('small', '用 %% 输出一个百分号。'));
    metadata.append(reference);

    const ui = optionGroup(right, siteNames[site] + ' 的按钮与提示');
    ui.append(element('small', {
      x: '时间线和图片查看器：下载按钮位于分享按钮旁。右键下载按钮可打开设置。',
      bili: '在动态操作栏、详情页侧栏或带图评论的「回复」旁下载整组图片。大图预览时可点右上角「下载全部」。右键下载按钮可打开设置。',
      xhs: '笔记详情：下载按钮位于分享按钮旁。图片预览：带 all 标记的按钮下载整篇笔记。右键下载按钮可打开设置。',
      weibo: '帖子和视频的操作栏均有下载按钮。展开图片后，带 all 标记的按钮可下载整条微博。右键下载按钮可打开设置。',
      pixiv: '作品和小说详情页：下载按钮位于页面右下角。右键下载按钮可打开设置。',
      discord: '鼠标移到图片上或打开大图。箭头下载单张，「合集」下载本条消息的图片，「连发」下载同一人这组消息的图片。右键打开设置。',
    }[site]));
    if (site === 'x') field(ui, 'button', '显示下载按钮', 'select', [
      ['media', '媒体帖、引用帖和图片查看器'], ['all', '所有可识别的帖子'],
    ]);
    field(ui, 'feedback', '显示下载进度和成功提示', 'checkbox');

    function readSetting(key, { input, type }) {
      if (!input.validity.valid) throw new Error(input.validationMessage);
      if (type === 'checkbox') return input.checked;
      if (type === 'number') return input.valueAsNumber;
      const value = input.value;
      if (['folder', 'directoryFolder', 'remoteFolder'].includes(key) &&
          (/^[~/\\]|^[A-Za-z]:|\\/.test(value) || value.split('/').some(part => /^\.\.?$/.test(part.trim())))) {
        throw new Error('子文件夹模板需要相对路径。绝对位置请使用文件夹选择器。');
      }
      if (key !== 'metadata') return value;
      const parsed = JSON.parse(value);
      if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object' ||
          Object.entries(parsed).some(([name, text]) => !/^[a-z][a-z0-9_]{0,63}$/i.test(name) ||
            typeof text !== 'string' || ['constructor', 'prototype'].includes(name))) {
        throw new Error('元数据模板须为 JSON 对象。字段名以英文字母开头，值使用字符串。');
      }
      return parsed;
    }

    function saveSettings({ device, backgroundUpload, ...values }) {
      if (Object.hasOwn(values, 'folder')) values.browserFolderVersion = 1;
      if (oldFilenameTemplates[site] && Object.hasOwn(values, 'filename')) values.filenameTemplateVersion = 1;
      GM_setValue(SETTINGS, { ...GM_getValue(SETTINGS, {}), ...values });
      if (device !== settings.device) GM_setValue(REMOTE_DEVICE, device);
      if (backgroundUpload !== settings.backgroundUpload) GM_setValue(REMOTE_UPLOAD, backgroundUpload);
      scheduleScan();
    }

    function refreshPreview() {
      const current = {
        ...settings, destination: destination.value, filename: template.value, folder: folder.value,
        directoryFolder: directoryFolder.value, remoteFolder: remoteFolder.value,
        saveAs: controls.saveAs.input.checked, conflict: conflict.value, missing: controls.missing.input.value,
        novelFormat: controls.novelFormat?.input.value,
      };
      controls.metadata.label.hidden = mode.value === 'off' && !controls.videoJson?.input.checked &&
        !(site === 'pixiv' && controls.gif.input.checked);
      const demo = { ...Object.fromEntries(Object.keys(fields).map(key => [key, ''])),
        date: '2026-11-10', time: '164000', handle: 'labrin', at: '@labrin', author: 'Labrin',
        postid: '1987654321000000000', sourceid: '1987654321000000000', medianame: 'ExampleImage',
        postname: '示例帖子正文首行', type: 'photo', index: 2, index2: '02', total: 4,
        photoindex: 2, photototal: 4, mediaindex: 2, mediatotal: 4, layer: 0, ext: 'jpg', platform: siteNames[site], assetindex: 2,
        device: device.value.trim() };
      if (site === 'pixiv' && pixivRoute(new URL(location.href))?.type === 'novel') {
        Object.assign(demo, { type: 'novel', ext: current.novelFormat, postname: '示例小说标题',
          index: 1, index2: '01', total: 1, photoindex: '', photototal: 0, mediaindex: 1, mediatotal: 1, assetindex: 1 });
      }
      const base = current.destination === 'remote' ? 'WebDAV 目录'
        : current.destination === 'directory' ? ((pickedDirectory || directory)?.name || '尚未选择的文件夹')
        : 'Chrome 下载目录';
      warning.hidden = current.destination !== 'browser' || !/^Chrome\//i.test(folder.value);
      preview.textContent = '示例保存位置：' + base + '/' + filePath(demo, current);
      if (!remotePreview.hidden) {
        remotePreview.textContent = '后台上传示例：WebDAV 目录/' + filePath(demo, { ...current, destination: 'remote' });
      }
      if (current.destination === 'browser' && (current.saveAs || current.conflict === 'prompt')) {
        preview.textContent += '（保存对话框中可更改最终位置）';
      }
    }
    const footer = element('footer');
    const status = element('small');
    status.setAttribute('role', 'alert');
    status.hidden = true;
    const reset = element('button', '恢复本站默认值');
    reset.className = 'xmd-reset';
    reset.type = 'button';
    const cancel = element('button', '取消');
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const save = element('button', '保存设置');
    save.type = 'submit';
    for (const [key, control] of Object.entries(controls)) {
      control.input.addEventListener('input', () => {
        control.error.hidden = status.hidden = true;
        if (key === 'destination' || key === 'backgroundUpload') updateDirectory();
        if (key === 'conflict') restorePrompt = false;
        if (key === 'device') connection.textContent = '';
        refreshPreview();
      });
    }
    refreshPreview();
    reset.addEventListener('click', () => {
      for (const [key, { input, type, error }] of Object.entries(controls)) {
        if (key === 'device' || key === 'backgroundUpload') continue;
        if (type === 'checkbox') input.checked = defaults[key];
        else input.value = key === 'metadata' ? JSON.stringify(defaults.metadata, null, 2) : defaults[key];
        error.hidden = true;
      }
      pickedDirectory = undefined;
      restorePrompt = false;
      connection.textContent = '';
      status.hidden = true;
      updateDirectory();
      refreshPreview();
    });
    footer.append(status, reset, cancel, save);
    form.append(body, footer);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (save.disabled) return;
      const values = {};
      for (const [key, control] of Object.entries(controls)) {
        try { values[key] = readSetting(key, control); } catch (error) {
          if (control.label.closest('[hidden]')) continue;
          control.error.textContent = error.message;
          control.error.hidden = false;
          control.input.focus();
          return;
        }
      }
      values.device = values.device.trim();
      if (values.destination === 'remote' || values.backgroundUpload) {
        try { configuredWebdav(values.device); } catch (error) {
          status.textContent = error.message;
          status.hidden = false;
          return;
        }
      }
      save.disabled = true;
      if (values.destination === 'directory' && pickedDirectory) await rememberDirectory(pickedDirectory);
      saveSettings(values);
      dialog.close();
    });

    dialog.append(header, form);
    settingsDialog = dialog;
    showIsolatedDialog(dialog);
    restoreDirectory().then(() => {
      if (!dialog.open) return;
      updateDirectory();
      refreshPreview();
    });
  }

  const biliCards = '.bili-dyn-item,.moment-card,.moment-card-shell';
  const biliCommentRows = 'bili-comment-renderer,bili-comment-reply-renderer';
  const biliCommentHosts = 'bili-comments,bili-comments-popup,bili-comment-thread-renderer,bili-comment-replies-renderer,' +
    biliCommentRows;
  let biliPreviewComment;
  const biliPictureLink = ':is(.bili-rich-text-viewpic,[data-type="viewpic"]):not(.bili-dyn-item__interaction *)';
  const biliPictureApi = '/x/polymer/web-dynamic/v1/detail/pic';
  const biliPictures = [
    '.bili-album__preview img',
    '.opus-para-pic .bili-album img',
    '.moment-card__gallery img',
    '.moment-card__forward-gallery img',
    '.bili-dyn-gallery__track .bili-dyn-gallery__image img',
    '.opus-module-top__album .horizontal-scroll-album__indicator__thumbnail img',
    '.opus-module-top__album .horizontal-scroll-album:not(:has(.horizontal-scroll-album__indicator__thumbnail img)) .horizontal-scroll-album__pic__img img',
  ].join(',');
  const xhsNotes = '#noteContainer,.note-container';
  const otherPosts = new Map();
  const postsByPhoto = new Map();
  let initialState;
  let lastXhsNote;
  const observedShadows = new WeakSet();

  const inDomain = (host, domain) => host === domain || host.endsWith('.' + domain);
  const noteId = path => path?.match(/\/(?:explore|discovery\/item|user\/profile\/[a-f0-9]{24})\/([a-f0-9]{24})(?:\/|$)/i)?.[1] || '';
  const biliOpusUrl = id => 'https://www.bilibili.com/opus/' + id;

  const pixivOrigin = 'https://www.pixiv.net';
  const pixivHeaders = { Referer: pixivOrigin + '/' };
  const pixivUrl = (type, id) => pixivOrigin + (type === 'novel' ? '/novel/show.php?id=' : '/artworks/') + id;
  function pixivRoute(url) {
    if (url.hostname !== 'www.pixiv.net') return null;
    const artwork = url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?artworks\/([0-9]+)\/?$/i);
    if (artwork) return { type: 'illust', id: artwork[1] };
    const id = url.searchParams.get('id') || '';
    return url.pathname === '/novel/show.php' && /^[0-9]+$/.test(id) ? { type: 'novel', id } : null;
  }

  async function pixivData(type, id, endpoint = '') {
    const response = await page.fetch('/ajax/' + type + '/' + id + endpoint, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('Pixiv HTTP ' + response.status);
    const data = await response.json();
    if (data.error || !data.body) throw new Error(data.message || 'Pixiv 未返回作品数据');
    return data.body;
  }

  function pixivPhoto(urls, alt = '', imageRole = '') {
    const original = allowedAsset(urls?.original, 'pximg.net');
    const regular = allowedAsset(urls?.regular, 'pximg.net');
    const url = original || regular;
    if (!url) throw new Error('Pixiv 未提供图片地址');
    const [id, ext] = url.pathname.split('/').at(-1).match(/^(.+)\.([a-z0-9]+)$/i)?.slice(1) || [];
    if (!id) throw new Error('Pixiv 图片文件名无效');
    return { kind: 'photo', id, photo: (regular || url).href, source: { url: url.href, ext },
      alt, imageRole, headers: pixivHeaders };
  }

  async function resolvePixiv({ id, type }, settings) {
    const data = await pixivData(type, id);
    const description = new DOMParser().parseFromString(string(data.description).replace(/<br\s*\/?>/gi, '\n'), 'text/html');
    const post = {
      id, platform: 'pixiv', url: pixivUrl(type, id), author: string(data.userName), authorId: string(data.userId),
      handle: string(data.userAccount), title: string(data.title), text: description.body.textContent.trim(),
      textComplete: true, time: published(data.createDate),
      tags: [...new Set((data.tags?.tags || []).map(entry => entry.tag).filter(Boolean))],
      workType: type === 'novel' ? 'novel' : Number(data.illustType) === 2 ? 'ugoira'
        : Number(data.illustType) === 1 ? 'manga' : 'illustration',
      media: [],
    };
    if (type === 'novel') {
      if (typeof data.content !== 'string' || !data.content.trim()) throw new Error('Pixiv 未返回小说正文');
      post.novel = data;
      post.media = [{ kind: 'novel', id: 'novel-' + id }];
    } else if (post.workType === 'ugoira') {
      if (settings.gif) {
        const animation = await pixivData(type, id, '/ugoira_meta');
        const url = allowedAsset(animation.originalSrc, 'pximg.net') || allowedAsset(animation.src, 'pximg.net');
        if (!url || !/\.zip$/i.test(url.pathname) || !Array.isArray(animation.frames) || !animation.frames.length ||
            animation.frames.some(frame => typeof frame.file !== 'string' || !Number.isFinite(frame.delay))) {
          throw new Error('Pixiv 未提供完整的动图帧或帧时长');
        }
        post.media = [{ kind: 'gif', id: url.pathname.split('/').at(-1).slice(0, -4), source: { url: url.href, ext: 'zip' },
          ugoira: animation.frames.map(({ file, delay }) => ({ file, delay })), headers: pixivHeaders }];
      }
    } else if (settings.photo) {
      const pages = Number(data.pageCount) > 1 ? await pixivData(type, id, '/pages') : [data];
      if (!Array.isArray(pages) || !pages.length) throw new Error('Pixiv 未提供作品图片');
      post.media = pages.map((entry, index) => pixivPhoto(entry.urls, index === 0 ? string(data.alt) : ''));
    }
    return { posts: [post], warnings: [] };
  }

  function novelTokens(content) {
    const pattern = /\[(?:(uploadedimage|pixivimage|chapter|jump|b|i):([^\]\n]+)|(newpage))\]|\[\[(rb|jumpuri|emphasismark):([^\]\n]+?)\s*>\s*([^\]\n]+)\]\]/g;
    const result = [];
    let offset = 0;
    for (const match of content.matchAll(pattern)) {
      if (offset < match.index) result.push({ type: 'text', value: content.slice(offset, match.index) });
      result.push({ type: match[1] || match[3] || match[4], value: match[2] || match[5] || '', extra: match[6] || '' });
      offset = match.index + match[0].length;
    }
    if (offset < content.length) result.push({ type: 'text', value: content.slice(offset) });
    return result;
  }

  function novelBody(tokens, images, asHtml) {
    const chapters = [];
    const pageCount = 1 + tokens.filter(token => token.type === 'newpage').length;
    let pageNumber = 1;
    const paragraphs = [];
    let paragraph = '';
    const flush = () => {
      if (paragraph.trim()) paragraphs.push('<p>' + paragraph + '</p>');
      paragraph = '';
    };
    const text = [];
    for (const { type, value, extra } of tokens) {
      const words = escapeXml(value);
      if (type === 'text') {
        if (asHtml) {
          const lines = words.split(/\r?\n/);
          paragraph += lines[0];
          for (const line of lines.slice(1)) {
            flush();
            paragraph = line;
          }
        } else text.push(value);
      } else if (type === 'chapter' || type === 'newpage') {
        if (asHtml) {
          flush();
          if (type === 'chapter') {
            const id = 'chapter-' + (chapters.length + 1);
            chapters.push({ id, title: value });
            paragraphs.push('<h2 id="' + id + '">' + words + '</h2>');
          } else paragraphs.push('<div class="newpage" id="page-' + ++pageNumber + '"></div>');
        } else text.push(type === 'chapter' ? '\n\n' + value + '\n' : '\n\n');
      } else if (type === 'uploadedimage' || type === 'pixivimage') {
        const image = images.get(type + ':' + value);
        const label = '插图 ' + value;
        if (asHtml) {
          flush();
          paragraphs.push(image ? '<figure><img src="' + escapeXml(image) + '" alt="' + escapeXml(label) + '"/></figure>'
            : '<p>' + escapeXml(label + '（未取得）') + '</p>');
        } else text.push('\n[' + label + '：' + (image || '未取得') + ']\n');
      } else if (type === 'jumpuri') {
        let url;
        try { url = new URL(extra.trim()); } catch { /* Keep the link text. */ }
        if (url && !['https:', 'http:'].includes(url.protocol)) url = null;
        if (asHtml) paragraph += url ? '<a href="' + escapeXml(url.href) + '">' + words + '</a>' : words;
        else text.push(value + (url ? ' (' + url.href + ')' : ''));
      } else if (type === 'jump') {
        const number = Number(value);
        const label = '第 ' + value + ' 页';
        if (asHtml) paragraph += Number.isInteger(number) && number >= 1 && number <= pageCount ?
          '<a href="#page-' + number + '">' + escapeXml(label) + '</a>' : escapeXml(label);
        else text.push(label);
      } else if (type === 'rb') {
        if (asHtml) paragraph += '<ruby>' + words + '<rp>（</rp><rt>' + escapeXml(extra) + '</rt><rp>）</rp></ruby>';
        else text.push(value + '（' + extra + '）');
      } else {
        if (asHtml) paragraph += type === 'b' ? '<strong>' + words + '</strong>'
          : type === 'i' ? '<em>' + words + '</em>'
            : '<span style="text-emphasis-style:&quot;' + escapeXml(extra.trim().slice(0, 2).replace(/["\\;]/g, '')) +
              '&quot;">' + words + '</span>';
        else text.push(value);
      }
    }
    flush();
    return { chapters, content: asHtml ? paragraphs.join('\n') : text.join('') };
  }

  // EPUB requires the first ZIP entry to be stored without compression or extra fields.
  async function epubZip(entries) {
    const files = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const [path, payload] of entries) {
      const name = encoder.encode(path);
      const bytes = typeof payload === 'string' ? encoder.encode(payload) : new Uint8Array(await payload.arrayBuffer());
      const local = new Uint8Array(30 + name.length);
      const header = new DataView(local.buffer);
      header.setUint32(0, 0x04034b50, true);
      header.setUint16(4, 20, true);
      header.setUint16(6, 0x0800, true);
      header.setUint16(12, 33, true);
      header.setUint32(14, crc32(bytes), true);
      header.setUint32(18, bytes.length, true);
      header.setUint32(22, bytes.length, true);
      header.setUint16(26, name.length, true);
      local.set(name, 30);
      const central = new Uint8Array(46 + name.length);
      const record = new DataView(central.buffer);
      record.setUint32(0, 0x02014b50, true);
      record.setUint16(4, 20, true);
      central.set(local.subarray(4, 30), 6);
      record.setUint32(42, offset, true);
      central.set(name, 46);
      files.push(local, bytes);
      directory.push(central);
      offset += local.length + bytes.length;
      directorySize += central.length;
    }
    if (directory.length >= 65535 || offset + directorySize >= 0xffffffff) throw new Error('EPUB 超出 ZIP 容量');
    const end = new Uint8Array(22);
    const footer = new DataView(end.buffer);
    footer.setUint32(0, 0x06054b50, true);
    footer.setUint16(8, directory.length, true);
    footer.setUint16(10, directory.length, true);
    footer.setUint32(12, directorySize, true);
    footer.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end], { type: 'application/epub+zip' });
  }

  function pixivEpub(post, tokens, images, assets, cover) {
    const { content, chapters } = novelBody(tokens, images, true);
    const title = escapeXml(post.title);
    const language = escapeXml(post.novel.language || 'und');
    const xhtml = (body, style = '') => '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="' + language +
      '" lang="' + language + '"><head><title>' + title + '</title>' + style + '</head><body>' + body + '</body></html>';
    const nav = chapters.length ? chapters : [{ id: 'page-1', title: post.title }];
    const metadata = [['title', post.title], ['creator', post.author], ['description', post.text],
      ['source', post.url], ['date', post.time], ...post.tags.map(tag => ['subject', tag])]
      .filter(([, value]) => value).map(([key, value]) => '<dc:' + key + '>' + escapeXml(value) + '</dc:' + key + '>').join('');
    const modified = (published(post.novel.uploadDate) || post.time || new Date().toISOString()).replace(/\.\d+Z$/, 'Z');
    const manifest = assets.map(({ path, mime }, index) => '<item id="image-' + (index + 1) + '" href="' + escapeXml(path) +
      '" media-type="' + mime + '"' + (path === cover ? ' properties="cover-image"' : '') + '/>').join('');
    return epubZip([
      ['mimetype', 'application/epub+zip'],
      ['META-INF/container.xml', '<?xml version="1.0" encoding="UTF-8"?>' +
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles>' +
        '<rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
      ['EPUB/book.opf', '<?xml version="1.0" encoding="UTF-8"?>' +
        '<package xmlns="http://www.idpf.org/2007/opf" unique-identifier="book-id" version="3.0">' +
        '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book-id">' + escapeXml(post.url) +
        '</dc:identifier><dc:language>' + language + '</dc:language>' + metadata +
        '<meta property="dcterms:modified">' + modified + '</meta></metadata><manifest>' +
        '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
        '<item id="story" href="story.xhtml" media-type="application/xhtml+xml"/>' + manifest +
        '</manifest><spine><itemref idref="story"/></spine></package>'],
      ['EPUB/nav.xhtml', xhtml('<nav epub:type="toc" id="toc"><h1>' + title + '</h1><ol>' +
        nav.map(entry => '<li><a href="story.xhtml#' + entry.id + '">' + escapeXml(entry.title) + '</a></li>').join('') +
        '</ol></nav>')],
      ['EPUB/story.xhtml', xhtml((cover ? '<figure><img src="' + escapeXml(cover) + '" alt="封面"/></figure>' : '') +
        '<h1 id="page-1">' + title + '</h1>' + content,
        '<style>img{max-width:100%;height:auto}p{white-space:pre-wrap}.newpage{break-before:page;page-break-before:always}</style>')],
      ...assets.flatMap(asset => [['EPUB/' + asset.path, asset.payload], ...(asset.sidecar
        ? [['META-INF/pixiv/' + asset.path.split('/').at(-1) + '.json', metadataBlob(asset.metadata)]] : [])]),
    ]);
  }

  async function savePixivNovel(post, settings, handle, mirror) {
    const format = settings.novelFormat === 'txt' ? 'txt' : 'epub';
    const ebook = format === 'epub';
    const novel = post.novel;
    const tokens = novelTokens(novel.content);
    const references = new Map();
    if (novel.coverUrl) references.set('cover', { type: 'cover', value: '' });
    for (const token of tokens) {
      if (token.type === 'uploadedimage' || token.type === 'pixivimage') {
        references.set(token.type + ':' + token.value, token);
      }
    }
    const source = { url: post.url, ext: format };
    const values = contextFor(post, post, 0, post.media[0], source, 0, settings);
    const path = filePath(values, settings);
    const images = new Map();
    const assets = [];
    const mirrorImages = [];
    const warnings = [];
    const artworkPages = new Map();
    let index = 0;
    for (const [key, { type, value }] of references) {
      index++;
      try {
        let urls;
        if (type === 'cover') urls = { regular: novel.coverUrl };
        else if (type === 'uploadedimage' && /^\d+$/.test(value)) urls = novel.textEmbeddedImages?.[value]?.urls;
        else if (type === 'pixivimage') {
          const match = value.match(/^(\d+)(?:-([1-9]\d*))?$/);
          if (match) {
            const [, id, pageNumber = '1'] = match;
            if (!artworkPages.has(id)) artworkPages.set(id, pixivData('illust', id, '/pages'));
            const pages = await artworkPages.get(id);
            urls = pages[Number(pageNumber) - 1]?.urls;
          }
        }
        const item = pixivPhoto(urls, '', type === 'cover' ? 'cover' : 'illustration');
        const photo = await preparePhoto(item, settings.original ? item.source : { ...item.source, url: item.photo });
        const metadataValues = contextFor({ ...post, media: [item] }, post, 0, item, photo.source, 0, settings);
        Object.assign(metadataValues, { index, assetindex: index, mediaindex: index, photoindex: index, total: references.size,
          mediatotal: references.size, photototal: references.size, index2: String(index).padStart(2, '0') });
        const imageSuffix = '_' + item.imageRole + '-' + index + '.' + photo.source.ext;
        const imagePath = ebook ? 'images/' + index + '.' + photo.source.ext : path.slice(0, -4) + imageSuffix;
        metadataValues.filename = filenameOf(imagePath);
        const output = await photoOutput(photo, metadataValues, settings);
        if (ebook && !['jpg', 'png', 'gif', 'webp'].includes(photo.source.ext)) throw new Error('EPUB 不支持此图片格式');
        if (ebook) {
          assets.push({ path: imagePath, payload: output.payload, mime: photo.blob.type,
            sidecar: output.sidecar, metadata: renderMetadata(metadataValues, settings) });
          images.set(key, imagePath);
        } else {
          const saved = await savePreparedMedia(output, imagePath, metadataValues, settings, handle);
          metadataValues.filename = filenameOf(saved.path);
          images.set(key, metadataValues.filename);
          if (mirror) mirrorImages.push({ key, imageSuffix, output, metadataValues });
          if (saved.warning) warnings.push(saved.warning);
        }
        if (output.reason) warnings.push(key + ' 的 XMP 已改存 JSON（' + output.reason + '）');
      } catch (error) {
        warnings.push(key + '：' + error.message);
      }
    }
    const textFile = (imageNames) => {
      const cover = imageNames.get('cover');
      return new Blob([[post.title, '作者：' + post.author, '来源：' + post.url,
        ...(post.time ? ['发布日期：' + post.time] : []),
        ...(post.tags.length ? ['标签：' + post.tags.join('、')] : []),
        ...(cover ? ['封面：' + cover] : []), ...(post.text ? ['', post.text] : []),
        '', novelBody(tokens, imageNames, false).content].join('\n') + '\n'], { type: 'text/plain;charset=utf-8' });
    };
    const payload = ebook ? await pixivEpub(post, tokens, images, assets, images.get('cover')) : textFile(images);
    const saved = await saveFile(payload, path, settings, handle);
    if (mirror) {
      const remotePath = mediaPath(values, mirror.settings, mirror.paths);
      mirror.enqueue(path, async () => {
        const remoteImages = new Map();
        const remoteWarnings = [];
        for (const { key, imageSuffix, output, metadataValues } of mirrorImages) {
          const image = await savePreparedMedia(output, remotePath.slice(0, -4) + imageSuffix,
            metadataValues, mirror.settings, null);
          remoteImages.set(key, filenameOf(image.path));
          if (image.warning) remoteWarnings.push(image.warning);
        }
        const book = await savePreparedMedia({ payload: ebook ? payload : textFile(remoteImages) }, remotePath,
          values, mirror.settings, null);
        if (book.warning) remoteWarnings.push(book.warning);
        return { warning: remoteWarnings.join('\n') };
      });
    }
    if (settings.destination === 'remote') {
      try {
        await saveMetadata({}, saved.path, settings, handle);
      } catch (error) {
        warnings.push('小说已上传，设备信息保存失败（' + error.message + '）');
      }
    }
    return { state: saved.state, warning: warnings.join('\n') };
  }

  function scanPixiv() {
    const route = pixivRoute(new URL(location.href));
    const existing = document.querySelector('.xmd-pixiv-download');
    if (!route) {
      existing?.remove();
      return;
    }
    const key = route.type + ':' + route.id;
    if (existing?.dataset.work === key) return;
    existing?.remove();
    const button = element('button');
    button.type = 'button';
    button.className = BUTTON + ' xmd-pixiv-download';
    button.dataset.work = key;
    const label = route.type === 'novel' ? '下载 Pixiv 小说' : '下载 Pixiv 作品';
    button.title = label + '（右键打开设置）';
    button.setAttribute('aria-label', label);
    button.append(downloadIcon(viewerArrow + tray));
    button.addEventListener('click', () => {
      const settings = options();
      enqueueDownload('pixiv:' + key, button, settings, () => resolvePixiv(route, settings));
    });
    button.addEventListener('contextmenu', event => {
      event.preventDefault();
      openSettings();
    });
    document.body.append(button);
  }
  const biliId = url => {
    const parsed = asUrl(url);
    if (!parsed || !inDomain(parsed.hostname, 'bilibili.com')) return '';
    const match = parsed.pathname.match(/^\/(?:opus|dynamic)\/(\d{10,24})(?:\/|$)/);
    return match?.[1] || (parsed.hostname === 't.bilibili.com' ? parsed.pathname.match(/^\/(\d{10,24})\/?$/)?.[1] : '') || '';
  };

  function cleanLink(value, forNavigation = false) {
    const url = asUrl(value);
    if (url?.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const pixiv = pixivRoute(url);
    if (pixiv) return new URL(pixivUrl(pixiv.type, pixiv.id));
    const weibo = weiboRoute(url);
    if (weibo) return new URL(weibo.url);
    const weiboVideo = weiboVideoId(url);
    if (weiboVideo) return new URL('/tv/show/' + weiboVideo, 'https://weibo.com');
    if (['weibo.com', 'www.weibo.com'].includes(url.hostname) && /^\/u\/\d+\/?$/.test(url.pathname)) {
      return new URL(url.pathname.replace(/\/$/, ''), 'https://weibo.com');
    }
    if (url.hostname === 's.weibo.com' && url.pathname === '/weibo' && url.searchParams.get('q')) {
      const result = new URL('/weibo', url.origin);
      for (const key of ['q', 'type', 'xsort', 'timescope']) {
        if (url.searchParams.has(key)) result.searchParams.set(key, url.searchParams.get(key));
      }
      return result;
    }
    if (inDomain(url.hostname, 'xiaohongshu.com')) {
      const id = noteId(url.pathname);
      if (!id && !/^\/(?:explore|search_result|user\/profile\/[a-f0-9]{24})\/?$/i.test(url.pathname)) return null;
      const keep = id ? forNavigation ? ['xsec_token', 'xsec_source'] : [] : ['keyword', 'type'];
      const result = new URL(id ? '/explore/' + id : url.pathname, 'https://www.xiaohongshu.com');
      for (const key of keep) {
        const value = url.searchParams.get(key);
        if (value) result.searchParams.set(key, value);
      }
      return result;
    }
    if (inDomain(url.hostname, 'bilibili.com')) {
      const id = biliId(url.href);
      if (id) return new URL(biliOpusUrl(id));
      if (url.hostname === 'space.bilibili.com' && /^\/\d+(?:\/dynamic)?\/?$/.test(url.pathname)) {
        return new URL(url.pathname, url.origin);
      }
      if (url.hostname === 't.bilibili.com' && url.pathname === '/') return new URL(url.origin);
      if (url.hostname === 'www.bilibili.com' && url.pathname === '/' && url.searchParams.get('page') === 'Moments') {
        return new URL('https://www.bilibili.com/?page=Moments');
      }
      if (url.hostname === 'www.bilibili.com' && /^\/video\/(?:BV[\w]+|av\d+)\/?$/.test(url.pathname)) {
        const result = new URL(url.pathname, url.origin);
        if (/^\d+$/.test(url.searchParams.get('p') || '')) result.searchParams.set('p', url.searchParams.get('p'));
        return result;
      }
    }
    const x = status(url.href);
    return x && new URL('https://x.com/' + (x.handle || 'i') + '/status/' + x.id);
  }

  function shareUrl(text) {
    text = text.replace(/\\([:/\.])/g, '$1');
    for (const candidate of text.match(/https?:\/\/[^\s<>"“”【】]+/gi) || []) {
      const url = asUrl(candidate.replace(/[。！？），、]+$/, ''));
      if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port) continue;
      url.protocol = 'https:';
      if (['b23.tv', 'xhslink.com', 'www.xhslink.com', 't.co'].includes(url.hostname) || cleanLink(url.href, true)) return url;
    }
    return null;
  }

  function followShare(url) {
    if (!['b23.tv', 'xhslink.com', 'www.xhslink.com', 't.co'].includes(url.hostname)) return Promise.resolve(url);
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url: url.href, anonymous: true, timeout: 12000,
        onload: result => {
          const target = asUrl(result.finalUrl);
          if (target && cleanLink(target.href, true)) resolve(target);
          else reject(new Error('短链接没有跳转到支持的帖子。'));
        },
        onerror: () => reject(new Error('无法解析这个短链接。')),
        ontimeout: () => reject(new Error('短链接请求超时。')),
        onabort: () => reject(new Error('短链接请求已取消。')),
      });
    });
  }

  function openLinkTools() {
    if (document.querySelector('.xmd-link-tools')) return;
    ensureStyles();
    const dialog = element('dialog');
    dialog.className = 'xmd-dialog xmd-link-tools' + (darkMode() ? ' xmd-dark' : '');
    const form = element('form');
    form.append(element('h2', '清理或打开分享链接'));
    const label = element('label', '帖子链接或整段分享文案');
    const input = element('textarea');
    input.rows = 3;
    input.value = cleanLink(location.href, true)?.href || '';
    label.append(input);
    const output = element('output');
    output.setAttribute('role', 'status');
    const result = element('input');
    result.readOnly = true;
    result.hidden = true;
    result.setAttribute('aria-label', '清理后的链接');
    const footer = element('footer');
    const cancel = element('button', '关闭');
    cancel.type = 'button';
    cancel.addEventListener('click', () => dialog.close());
    const open = element('a', '打开链接');
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.hidden = true;
    const submit = element('button', '清理链接');
    submit.type = 'submit';
    footer.append(cancel, open, submit);
    form.append(label, output, result, footer);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      result.hidden = open.hidden = true;
      try {
        const pasted = shareUrl(input.value);
        if (!pasted) throw new Error('没有找到可识别的分享链接。');
        submit.disabled = true;
        const url = await followShare(pasted);
        const cleaned = cleanLink(url.href, true);
        if (!cleaned) throw new Error('未找到可打开的帖子链接。');
        result.value = cleaned.href;
        open.href = cleaned.href;
        result.hidden = open.hidden = false;
        output.textContent = '已去除统计参数。';
        result.select();
      } catch (error) {
        output.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    dialog.append(form);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function allowedAsset(value, domain) {
    const url = asUrl(value);
    if (typeof value !== 'string' || !value || !url || !['http:', 'https:'].includes(url.protocol) ||
        url.username || url.password || url.port || !inDomain(url.hostname, domain)) return null;
    url.protocol = 'https:';
    url.hash = '';
    return url;
  }

  function biliImage(value) {
    const url = allowedAsset(value, 'hdslb.com');
    if (!url || !url.pathname.startsWith('/bfs/')) return null;
    const preview = url.href;
    url.pathname = url.pathname.split('@')[0];
    url.search = '';
    const id = url.pathname.split('/').at(-1).replace(/\.[^.]+$/, '');
    return { kind: 'photo', id, photo: preview, source: { url: url.href, ext: 'jpg' } };
  }

  function biliPhotos(pics) {
    return Array.isArray(pics) ? pics.map(pic => biliImage(pic?.url || pic?.src || pic?.img_src)).filter(Boolean) : [];
  }

  function biliLinkPhotos(link) {
    try { return biliPhotos(JSON.parse(link.dataset.pics)); }
    catch { return []; }
  }

  function xhsImage(value, original = value, fileId = '') {
    const url = allowedAsset(value, 'xhscdn.com');
    const originalKey = typeof fileId === 'string' && /^[a-z0-9_/-]+$/i.test(fileId) && fileId;
    const full = originalKey ? new URL('https://sns-img-bd.xhscdn.com/' + originalKey.replace(/^\/+/, ''))
      : allowedAsset(original, 'xhscdn.com') || url;
    if (!full || /avatar|emoji|icon/.test(full.hostname) || /\/(?:avatar|emoji)\//.test(full.pathname)) return null;
    const id = full.pathname.split('/').at(-1).split('!')[0].replace(/\.(?:jpe?g|png|webp|gif|avif)$/i, '');
    return { kind: 'photo', id, photo: (url || full).href, source: { url: full.href, ext: 'jpg' },
      alternative: allowedAsset(original, 'xhscdn.com')?.href };
  }

  function uniqueAssets(items) {
    const seen = new Set();
    return items.filter(item => {
      if (!item) return false;
      const key = item.kind + ':' + (item.photoNumber || item.pairedPhoto || item.id || item.source?.url || item.variants?.[0]?.url);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function mediaTime(value) {
    const parsed = Number(value);
    return parsed > 0 ? published(parsed < 1e12 ? parsed * 1000 : parsed) : '';
  }

  function domTime(element) {
    const raw = element?.getAttribute('datetime') || element?.getAttribute('title') || element?.textContent?.trim() || '';
    if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) return published(raw);
    const match = raw.match(/^(\d{4})[年/-](\d{1,2})[月/-](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (!match) return '';
    const [, year, month, day, hour, minute, second] = match;
    if (!hour) return '';
    return published(year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0') +
      'T' + hour.padStart(2, '0') + ':' + minute + ':' + (second || '00') + '+08:00');
  }

  function biliPost(data) {
    const id = numeric(data?.id_str, data?.id);
    const modules = Array.isArray(data?.modules)
      ? Object.assign({}, ...data.modules.map(module => Object.fromEntries(Object.entries(module).filter(([, v]) => v != null))))
      : data?.modules;
    const dynamic = modules?.module_dynamic;
    const author = modules?.module_author;
    const paragraphs = modules?.module_content?.paragraphs;
    if (!id || !author || (!dynamic && !Array.isArray(paragraphs))) return null;
    const opus = dynamic?.major?.opus;
    const pics = opus?.pics || dynamic?.major?.draw?.items ||
      (paragraphs || []).flatMap(paragraph => paragraph.pic?.pics || []);
    const topPics = modules?.module_top?.display?.album?.pics || [];
    const linked = [
      ...(dynamic?.desc?.rich_text_nodes || []), ...(opus?.summary?.rich_text_nodes || []),
      ...(paragraphs || []).flatMap(paragraph => paragraph.text?.nodes?.map(node => node.rich) || []),
    ].flatMap(node => node?.type === 'RICH_TEXT_NODE_TYPE_VIEW_PICTURE' ? biliPhotos(node.pics) : []);
    const paragraphText = (paragraphs || []).flatMap(paragraph => paragraph.text?.nodes
      ?.map(node => node.word?.words || node.rich?.text || node.user?.name || '') || []).join('\n');
    const text = string(opus?.summary?.text ?? dynamic?.desc?.text ?? paragraphText);
    return {
      platform: 'bili', id, url: biliOpusUrl(id),
      author: author.name || '', authorId: numeric(author.mid), time: mediaTime(author.pub_ts),
      title: opus?.title || modules?.module_title?.text || '', text,
      textComplete: Boolean(opus?.summary || dynamic?.desc || paragraphs),
      media: uniqueAssets([...biliPhotos(topPics), ...biliPhotos(pics), ...linked]),
      original: biliPost(data.orig),
    };
  }

  function xhsVariants(stream, direct) {
    const fromList = entries => (Array.isArray(entries) ? entries : []).flatMap(entry => {
      if (!entry || typeof entry !== 'object') return [];
      const backups = entry.backupUrls || entry.backup_urls;
      const urls = [entry.masterUrl || entry.master_url, ...(Array.isArray(backups) ? backups : [])];
      return urls.map(value => ({
        value, bitrate: Number(entry.avgBitrate || entry.videoBitrate || entry.video_bitrate) || 0,
        pixels: (Number(entry.width) * Number(entry.height)) || 0,
      }));
    });
    const playable = candidates => [...new Map(candidates.flatMap(item => {
      const url = allowedAsset(item.value, 'xhscdn.com');
      const ext = url?.pathname.match(/\.(mp4|mov|m4v)$/i)?.[1]?.toLowerCase();
      return ext ? [[url.href, { url: url.href, ext, bitrate: item.bitrate || 0, pixels: item.pixels || 0 }]] : [];
    })).values()];
    const preferred = playable([...fromList(stream?.h264), ...fromList(stream?.EF4)]);
    const other = preferred.length ? preferred : playable(
      ['h265', 'av1', 'EF5', 'EF6', 'EF7'].flatMap(codec => fromList(stream?.[codec])));
    return other.length ? other : playable([{ value: direct }]);
  }

  function xhsVideo(data) {
    let extra = data?.mediaV2 || data?.media_v2;
    if (typeof extra === 'string') {
      try { extra = JSON.parse(extra); } catch { extra = null; }
    }
    const key = data?.consumer?.originVideoKey || extra?.consumer?.originVideoKey;
    const direct = data?.url || data?.masterUrl || (typeof key === 'string' &&
      /^[a-z0-9_/-]+\.(mp4|mov|m4v)$/i.test(key) ? 'https://sns-video-bd.xhscdn.com/' + key.replace(/^\/+/, '') : '');
    return xhsVariants(data?.media?.stream || data?.stream || extra?.media?.stream || extra?.stream, direct);
  }

  function xhsPost(data, idHint = '') {
    const id = String(data?.noteId || data?.note_id || idHint);
    const pics = data?.imageList || data?.image_list;
    if (!/^[a-f0-9]{24}$/i.test(id) || (!Array.isArray(pics) && !data?.video)) return null;
    const user = data.user || {};
    const videoNote = ['video', 'video_note'].includes(data.type) || Boolean(data.video && !data.type);
    const media = [];
    if (videoNote) media.push({ kind: 'video', id, variants: xhsVideo(data.video) });
    else for (const [index, item] of (pics || []).entries()) {
      const known = item.infoList || item.info_list || [];
      const defaultUrl = known.find(entry => /^(?:WB_DFT|ORIGIN)$/.test(entry.imageScene || entry.image_scene))?.url;
      const still = xhsImage(item.urlPre || item.url_pre || item.url || item.urlDefault || item.url_default || defaultUrl,
        item.urlDefault || item.url_default || defaultUrl || item.url, item.fileId || item.file_id);
      if (still) media.push({ ...still, photoNumber: index + 1 });
      const stream = item.stream || item.livePhoto?.stream || item.live_photo?.stream;
      if (item.livePhoto || item.live_photo || stream) {
        const clip = xhsVariants(stream, item.videoUrl || item.video_url);
        if (clip.length) media.push({ kind: 'live', id: still?.id || id + '-' + index, pairedPhoto: index + 1, variants: clip });
      }
    }
    return {
      platform: 'xhs', id, url: 'https://www.xiaohongshu.com/explore/' + id,
      author: user.nickname || user.nickName || user.nick_name || '',
      authorId: user.userId || user.user_id || '', time: mediaTime(data.time || data.createTime || data.create_time),
      title: string(data.title), text: string(data.desc), textComplete: typeof data.desc === 'string',
      media: uniqueAssets(media),
    };
  }

  function rememberOther(post) {
    if (!post) return;
    if (post.original) rememberOther(post.original);
    const previous = otherPosts.get(post.id);
    // An unloaded note card can contain just one cover. Keep the fuller detail response.
    if (previous && previous.media.length > post.media.length) return;
    otherPosts.delete(post.id);
    otherPosts.set(post.id, post);
    for (const item of post.media) {
      if (item.kind !== 'photo') continue;
      const ids = postsByPhoto.get(item.id) || new Set();
      ids.add(post.id);
      postsByPhoto.set(item.id, ids);
    }
    if (otherPosts.size <= 450) return;
    const first = otherPosts.keys().next().value;
    const removed = otherPosts.get(first);
    otherPosts.delete(first);
    for (const item of removed.media) {
      const ids = postsByPhoto.get(item.id);
      ids?.delete(first);
      if (ids && !ids.size) postsByPhoto.delete(item.id);
    }
  }

  function otherApi(value) {
    const url = asUrl(value?.url || value);
    if (!url || !/^https:$/.test(url.protocol)) return false;
    if (site === 'weibo') {
      return ['weibo.com', 'www.weibo.com'].includes(url.hostname) &&
        /^\/ajax\/(?:feed\/(?:unreadfriendstimeline|friendstimeline|groupstimeline)|statuses\/(?:mymblog|show))$/.test(url.pathname);
    }
    return site === 'bili' ? url.hostname === 'api.bilibili.com' &&
      /^\/x\/polymer\/web-dynamic\//.test(url.pathname)
      : inDomain(url.hostname, 'xiaohongshu.com') &&
      /\/api\/sns\/web\/v\d+\/(?:feed|note\/detail)(?:\/|$)/.test(url.pathname);
  }

  function captureOther(response, source) {
    if (site === 'bili') {
      const data = response?.data || response;
      if (Array.isArray(data)) {
        // For ID-only links the viewer fetches a bare array. Only the request URL identifies the post.
        const url = asUrl(source);
        if (url?.pathname !== biliPictureApi) return;
        const id = numeric(url.searchParams.get('id'));
        const media = uniqueAssets(biliPhotos(data));
        if (id && media.length) rememberOther({
          platform: 'bili', id, url: biliOpusUrl(id), text: '', ...otherPosts.get(id), media,
        });
      } else {
        for (const item of Array.isArray(data?.items) ? data.items : [data?.item, data?.dynamic, data]) {
          rememberOther(biliPost(item));
        }
      }
    } else if (site === 'weibo') {
      const data = response?.data || response;
      const posts = data?.statuses || data?.list || [data];
      if (Array.isArray(posts)) for (const post of posts) rememberOther(weiboPost(post));
    } else {
      const data = response?.data || response;
      for (const item of Array.isArray(data?.items) ? data.items : [data]) {
        rememberOther(xhsPost(item?.note_card || item?.noteCard || item, item?.id));
      }
    }
    scheduleScan();
  }

  function readInitialState() {
    if (site === 'weibo') return;
    const state = page.__INITIAL_STATE__ || page.__INITIAL_DATA__;
    if (!state || initialState === state) return;
    initialState = state;
    if (site === 'bili') {
      for (const candidate of [state, state.detail, state.dynamic, state.opus, state.opusDetail]) captureOther(candidate);
    } else {
      for (const [id, entry] of Object.entries(state.note?.noteDetailMap || {})) {
        rememberOther(xhsPost(entry?.note || entry, id));
      }
      rememberOther(xhsPost(state.note?.note || state.noteDetail?.note, noteId(location.pathname)));
    }
  }

  function cachedForPhotos(media, authorId, platform) {
    for (const item of media) {
      const ids = postsByPhoto.get(item.id);
      if (!ids) continue;
      const matches = [...ids].map(id => otherPosts.get(id)).filter(post => post?.platform === platform &&
        (!authorId || post.authorId === authorId));
      if (matches.length === 1) return matches[0];
    }
    return null;
  }

  function textAt(root, selector) {
    const node = root.querySelector(selector);
    return (node?.innerText || node?.textContent || '').trim();
  }

  function imageAt(node) {
    return node.currentSrc || node.getAttribute('src') || node.getAttribute('data-src') || '';
  }

  function discordImage(value) {
    if (!value) return null;
    const url = asUrl(value);
    if (!url || url.protocol !== 'https:' || url.username || url.password || url.port ||
        !discordHosts.includes(url.hostname)) return null;
    const attachment = !url.hostname.startsWith('images-ext-') &&
      url.pathname.match(/^\/(?:ephemeral-)?attachments\/\d+\/(\d+)\/[^/]+$/);
    const proxy = url.hostname !== 'cdn.discordapp.com' && url.pathname.match(/^\/external\/([^/]+)\/https?\/.+/);
    if (!attachment && !proxy) return null;
    let filename = url.pathname.split('/').at(-1);
    try { filename = decodeURIComponent(filename); } catch {}
    const ext = filename.match(/\.(jpe?g|jfif|apng|png|webp|gif|avif)$/i)?.[1];
    if (!ext && (attachment || /\.(mp4|mov|webm|m4v|mp3|pdf|zip)$/i.test(filename))) return null;
    url.hash = '';
    const photo = url.href;
    // Only discard rendition options. Discord requires the signed ex, is and hm parameters.
    if (attachment) url.hostname = 'cdn.discordapp.com';
    for (const key of ['width', 'height', 'format', 'quality', 'fit', 'crop', 'animated']) {
      if (url.searchParams.has(key)) url.searchParams.delete(key);
    }
    return { kind: 'photo', id: attachment ? attachment[1] : proxy[1], mediaName: filename.replace(/\.[^.]+$/, ''),
      photo, source: { url: url.href, ext: ext?.toLowerCase() } };
  }

  function discordTiles(accessories) {
    const tiles = new Map();
    const seen = new Set();
    for (const wrapper of accessories.querySelectorAll('.imageWrapper,[class*="imageWrapper_"]')) {
      if (wrapper.closest('[class*="embedThumbnail_"],[class*="videoContainer_"],[class*="repliedMessage_"]') ||
          wrapper.querySelector('video')) continue;
      // Original links are present even when an offscreen image still has a data: placeholder.
      const img = wrapper.querySelector('img');
      const preview = img && discordImage(imageAt(img));
      const original = discordImage(wrapper.querySelector('a[href]')?.href);
      const item = original || preview;
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      if (preview?.id === item.id) {
        item.photo = preview.photo;
        if (!item.source.url.includes('hm=') && preview.source.url.includes('hm=')) item.source = preview.source;
      }
      item.alt = img?.alt || '';
      tiles.set(wrapper.closest('[class*="mosaicItem_"]') || wrapper, item);
    }
    return tiles;
  }

  function discordTargets() {
    const targets = new Map();
    const byImage = new Map();
    const guild = location.pathname.match(/^\/channels\/(@me|\d+)\//)?.[1];
    if (!guild) return targets;
    let previous;
    for (const row of document.querySelectorAll('li[id^="chat-messages-"]')) {
      const match = row.id.match(/^chat-messages-(\d+)-(\d+)$/);
      const article = row.querySelector('[role="article"]');
      if (!match || !article) continue;
      const [, channel, id] = match;
      // Continuations reference the first message's username, even if that message contains only text.
      const ref = article.getAttribute('aria-labelledby')?.match(/\bmessage-username-(\d+)\b/)?.[1] || id;
      const header = article.querySelector('[id="message-username-' + id + '"]');
      const avatar = header?.closest('h3')?.parentElement.querySelector('img[class*="avatar_"]');
      const authorId = avatar?.src.match(/\/(?:avatars|users)\/(\d+)\//)?.[1] || '';
      // Jumping to a message wraps its li in a highlight. Compare direct children of the chat list.
      const slot = row.closest('ol > *') || row;
      const same = previous && previous.slot === slot.previousElementSibling && previous.channel === channel &&
        (previous.ref === ref || (authorId && previous.group.authorId === authorId));
      const group = same ? previous.group : { posts: [], total: 0, authorId,
        author: (header?.querySelector('[class*="username_"]') || header?.firstChild)?.textContent.trim() || '' };
      previous = { slot, channel, ref, group };
      const accessories = article.querySelector('[id="message-accessories-' + id + '"]');
      if (!accessories) continue;
      const tiles = discordTiles(accessories);
      if (!tiles.size) continue;
      const post = { platform: 'discord', id, url: 'https://discord.com/channels/' + guild + '/' + channel + '/' + id,
        author: group.author, authorId: group.authorId,
        text: article.querySelector('[id="message-content-' + id + '"]')?.textContent.trim() || '',
        textComplete: true, time: published(article.querySelector('time[datetime]')?.dateTime) ||
          (id.length >= 16 ? published(Number(BigInt(id) >> 22n) + 1420070400000) : ''), media: [...tiles.values()] };
      group.posts.push(post);
      group.total += tiles.size;
      for (const [host, item] of tiles) {
        const target = { post, item, group };
        targets.set(host, target);
        byImage.set(item.id, target);
      }
    }
    for (const modal of document.querySelectorAll('[role="dialog"] [class*="carouselModal_"]')) {
      const bar = modal.querySelector('[class*="actionButtons_"]');
      const img = modal.querySelector('[class*="mediaArea_"] img');
      const current = img && discordImage(imageAt(img));
      if (!bar || !current) continue;
      const target = byImage.get(current.id);
      if (target) {
        targets.set(bar, { ...target, viewer: true });
        continue;
      }
      // A viewer opened from search can outlive its message in the virtualized list.
      const media = uniqueAssets([...modal.querySelectorAll('[class*="galleryContainer_"] img')]
        .map(node => discordImage(imageAt(node))));
      const index = media.findIndex(item => item.id === current.id);
      if (index < 0) media.push(current);
      else media[index] = current;
      const post = { platform: 'discord', url: location.origin + location.pathname, text: '', media,
        author: textAt(modal, '[class*="authorName_"]'), time: published(modal.querySelector('time')?.dateTime) };
      targets.set(bar, { post, item: current, viewer: true });
    }
    return targets;
  }

  function scanDiscord() {
    const targets = discordTargets();
    for (const tools of document.querySelectorAll('.xmd-discord-tools')) {
      if (!targets.has(tools.parentElement)) tools.remove();
    }
    for (const [host, { post, group, viewer }] of targets) {
      const count = post.media.length;
      const total = group?.total || count;
      let tools = host.querySelector(':scope > .xmd-discord-tools');
      const sizes = count + ':' + total;
      if (tools?.dataset.sizes === sizes) continue;
      tools?.remove();
      tools = element('span');
      tools.className = 'xmd-discord-tools' + (viewer ? '' : ' xmd-discord-tile');
      tools.dataset.sizes = sizes;
      function add(scope, label, caption) {
        const button = element('button', caption);
        button.type = 'button';
        button.className = 'xmd-native xmd-discord-' + scope;
        button.title = label + '（右键打开设置）';
        button.setAttribute('aria-label', label);
        if (!caption) button.append(downloadIcon(viewerArrow + tray));
        button.addEventListener('click', event => {
          event.preventDefault();
          event.stopPropagation();
          // Resolve again after a carousel slide change, a new message, or reuse of a list row.
          const target = discordTargets().get(host);
          if (!target || (scope === 'series' && !target.group)) return notify('未找到当前图片，请等待图片加载后重试。');
          const posts = scope === 'series' ? target.group.posts : [target.post];
          const only = scope === 'single' ? target.item : null;
          const key = only?.id || posts[0].id || posts[0].media[0].id;
          enqueueDownload('discord:' + scope + ':' + key, button, options(), () =>
            ({ posts, only, independent: true, warnings: [] }));
        });
        tools.append(button);
      }
      add('single', '下载这张图片');
      if (count > 1) add('album', '下载本条消息的全部 ' + count + ' 张图片', '合集 ' + count);
      if (total > count) add('series', '下载同一人连发的 ' + total + ' 张图片', '连发 ' + total);
      tools.addEventListener('contextmenu', event => {
        event.preventDefault();
        event.stopPropagation();
        openSettings();
      });
      host.append(tools);
    }
  }

  function biliCardId(root, detail) {
    return numeric(root.dataset.dynId, root.dataset.dynamicId, root.dataset.momentId, detail && biliId(location.href));
  }

  function hasBiliPictures(root, detail = false) {
    const content = detail ? root.querySelector('.bili-opus-view') || root : root;
    if (content.querySelector(biliPictures) || content.querySelector(biliPictureLink)) return true;
    const post = otherPosts.get(biliCardId(root, detail));
    return post?.media.length || post?.original?.media.length;
  }

  function biliDomPost(root, detail = false) {
    const content = detail ? root.querySelector('.bili-opus-view') || root : root;
    const links = [...content.querySelectorAll(biliPictureLink)];
    const media = links.length ? links.flatMap(biliLinkPhotos)
      : uniqueAssets([...content.querySelectorAll(biliPictures)].map(node => biliImage(imageAt(node))));
    const authorLink = content.querySelector('[biliscope-userid],.moment-card__author[href],a[href*="space.bilibili.com/"]');
    const authorId = numeric(authorLink?.getAttribute('biliscope-userid'),
      authorLink && asUrl(authorLink.href)?.pathname.match(/^\/(\d+)/)?.[1],
      location.hostname === 'space.bilibili.com' ? location.pathname.split('/')[1] : '');
    const id = biliCardId(root, detail) || numeric(links[0]?.dataset.oid) ||
      [...root.querySelectorAll('a[href]')].map(link => biliId(link.href)).find(Boolean) || '';
    let stored = otherPosts.get(id);
    if (!stored && (!id || !links.length)) stored = cachedForPhotos(media, authorId, 'bili');
    const fallback = {
      platform: 'bili', id, url: id ? biliOpusUrl(id) : '',
      author: textAt(content, '.opus-module-author__name,.bili-dyn-title__text,.moment-card__author-name,.moment-card__author'),
      authorId, time: domTime(content.querySelector('time,.opus-module-author__pub__text,.bili-dyn-time,.moment-card__time')),
      title: textAt(content, '.opus-module-title__text,.dyn-card-opus__title,.moment-card__title'),
      text: textAt(content, '.opus-module-content,.dyn-card-opus__summary,.bili-rich-text,.moment-card__desc'),
      textComplete: detail,
    };
    const primary = {
      ...fallback, ...stored, author: stored?.author || fallback.author, text: stored?.text || fallback.text,
      media: stored?.media.length ? stored.media : stored?.original?.media.length ? [] : media,
    };
    if (links.length) {
      // The linked pictures belong to the repost, even if the quoted post has its own album.
      primary.media = uniqueAssets([...(stored?.media || []), ...media]);
      if (!primary.media.length) primary.pictureId = numeric(links[0].dataset.oid, id);
    }
    return stored?.original?.media.length ? [primary, stored.original] : [primary];
  }

  async function resolveBili(posts, warnings) {
    const post = posts[0];
    if (post.pictureId) {
      const url = 'https://api.bilibili.com' + biliPictureApi + '?id=' + post.pictureId;
      const response = await request(url, 'json', 12000, { Referer: 'https://t.bilibili.com/' }, false);
      if (response?.code === -101) throw new Error('请登录 B 站后重试下载这组图片。');
      post.media = uniqueAssets(biliPhotos(response?.data));
      if (!post.media.length) throw new Error('未取得「查看图片」中的图片，请刷新动态后重试。');
    }
    return { posts, warnings };
  }

  function biliCommentUrl(row, id) {
    // In a feed the address bar identifies the list, not the post containing the comment.
    const anchor = id ? '#reply' + id : '';
    for (let node = row; node; node = node.getRootNode().host) {
      const card = node.closest(biliCards);
      const dynamicId = card && biliCardId(card);
      if (dynamicId) return biliOpusUrl(dynamicId) + anchor;
    }
    return (cleanLink(location.href)?.href || location.origin + location.pathname) + anchor;
  }

  function biliCommentPost(row) {
    const root = row.shadowRoot;
    const actions = root.querySelector('bili-comment-action-buttons-renderer');
    const album = root.querySelector('bili-comment-pictures-renderer');
    const data = row.data || actions?.data;
    const pictures = data?.content?.pictures ?? album?.list;
    if (!pictures?.length && !album) return null;
    // Only inspect the attachment component. Avatars, emoji and badges also use hdslb.com.
    const thumbnails = [...(album?.shadowRoot?.querySelectorAll('img') || [])]
      .map(img => biliImage(imageAt(img))).filter(item => item && /\/bfs\/(?:new_dyn|album)\//.test(item.source.url));
    const originals = biliPhotos(pictures);
    const media = uniqueAssets(originals.length ? originals : thumbnails);
    if (!media.length) return null;
    for (const item of media) {
      const thumb = thumbnails.find(pic => pic.id === item.id);
      if (thumb) item.photo = thumb.photo;
    }
    const id = numeric(data?.rpid_str, data?.rpid, album?.commentId);
    const user = root.querySelector('bili-comment-user-info')?.shadowRoot;
    const richText = root.querySelector('bili-rich-text')?.shadowRoot;
    return {
      platform: 'bili', id, url: biliCommentUrl(row, id), media,
      author: data?.member?.uname || (user && textAt(user, '#user-name')) || '',
      authorId: numeric(data?.mid_str, data?.member?.mid, data?.mid, root.querySelector('#user-avatar')?.dataset.userProfileId),
      time: mediaTime(data?.ctime) || domTime(actions?.shadowRoot?.querySelector('#pubdate')),
      text: data?.content?.message ?? (richText ? textAt(richText, '#contents') : ''),
      textComplete: typeof data?.content?.message === 'string',
    };
  }

  function handleBiliCommentEvent(event) {
    // A display extension may wrap native comments in another open shadow tree.
    if (event.type !== 'click' && !event.target.shadowRoot) return;
    const path = event.composedPath();
    const row = path.find(node => node.matches?.(biliCommentRows));
    if (row?.shadowRoot && !observedShadows.has(row.shadowRoot)) watchBiliComments(row.getRootNode());
    // PhotoSwipe lives outside the comment tree. Two comments can share the very same image.
    if (event.type !== 'click' || path.some(node => node.matches?.('.pswp'))) return;
    biliPreviewComment = row?.shadowRoot && path.some(node => node.matches?.('bili-comment-pictures-renderer,bili-rich-text'))
      ? biliCommentPost(row) : null;
  }

  function biliViewerPost(root, viewer) {
    // PhotoSwipe also keeps the previous and next slides in the DOM.
    const img = viewer.querySelector('.pswp__item[aria-hidden="false"] .pswp__img:not(.pswp__img--placeholder)');
    const photo = img && biliImage(imageAt(img));
    if (!photo) return null;
    if (biliPreviewComment?.media.some(item => item.id === photo.id)) return biliPreviewComment;
    const stored = cachedForPhotos([photo], '', 'bili');
    const matched = stored?.media.some(item => item.id === photo.id) ? stored : null;
    if (matched?.author) return matched;
    for (const link of root.querySelectorAll(biliPictureLink)) {
      if (!link.dataset.pics?.includes(photo.id) && !(matched && link.dataset.oid === matched.id)) continue;
      const card = link.closest(biliCards + ',.opus-detail');
      if (!card) continue;
      const [post] = biliDomPost(card);
      if (post.media.some(item => item.id === photo.id)) return post;
    }
    return matched;
  }

  function xhsDomPost(root) {
    const current = noteId(location.pathname);
    const link = root.querySelector('a[href*="/user/profile/"]');
    const authorId = link?.getAttribute('href')?.match(/\/user\/profile\/([a-f0-9]{24})/i)?.[1] || '';
    const area = root.querySelector('.media-container') || root;
    const slides = [...area.querySelectorAll('.note-slider-img img')].sort((a, b) => {
      const index = node => Number(node.closest('[data-swiper-slide-index]')?.getAttribute('data-swiper-slide-index') || 0);
      return index(a) - index(b);
    });
    const domPhotos = uniqueAssets((slides.length ? slides : [...area.querySelectorAll('.swiper-slide img')])
      .map(node => xhsImage(imageAt(node))));
    const visibleId = /^[a-f0-9]{24}$/i.test(root.dataset.noteId || '') ? root.dataset.noteId : '';
    const meta = cleanLink(document.querySelector('meta[property="og:url"]')?.content);
    const byPhoto = cachedForPhotos(domPhotos, authorId, 'xhs');
    const id = visibleId || byPhoto?.id || current || (!domPhotos.length ? noteId(meta?.pathname) : '') || '';
    const video = area.querySelector('video');
    const direct = [video?.currentSrc, video?.src, ...[...(video?.querySelectorAll('source') || [])].map(node => node.src)]
      .find(url => allowedAsset(url, 'xhscdn.com'));
    const player = video && !domPhotos.length ? [{ kind: 'video', id, variants: xhsVariants(null, direct) }] : [];
    const initialNote = page.__INITIAL_STATE__?.note?.noteDetailMap?.[id]?.note;
    const stored = xhsPost(initialNote, id) || otherPosts.get(id);
    const fallback = {
      platform: 'xhs', id, url: id ? 'https://www.xiaohongshu.com/explore/' + id : '',
      author: textAt(root, '.author .name,.author-container .name'), authorId,
      time: domTime(root.querySelector('#detail-desc ~ .date,.note-content .date,.bottom-container .date')),
      title: textAt(root, '#detail-title,.note-content .title'),
      text: textAt(root, '#detail-desc,.note-content .desc'), textComplete: true,
      media: [...domPhotos, ...player],
    };
    if (!stored) return fallback;
    const media = stored.media.map(item => {
      if (item.kind === 'photo') {
        const rendered = domPhotos.find(photo => photo.id === item.id);
        return rendered ? { ...item, renderedPhoto: rendered.photo } : item;
      }
      if (item.kind === 'video' && !item.variants.length && player[0]?.variants.length) {
        return { ...item, variants: player[0].variants };
      }
      return item;
    });
    return {
      ...fallback, ...stored, author: stored.author || fallback.author, text: stored.text || fallback.text,
      media: media.length ? media : fallback.media,
    };
  }

  const weiboCards = 'article.woo-panel-main,.card-wrap[mid]';
  const weiboRetweet = '.retweet,.card-comment';
  const weiboPhotos = '.picture .woo-picture-main img,[class*="_showPictureViewer_"] img[class*="_pic_"],.media-piclist img';
  const weiboVideos = 'video,.media-video,a[href^="https://video.weibo.com/show"]';

  function weiboRoute(value) {
    const url = asUrl(value);
    if (!url || !['weibo.com', 'www.weibo.com'].includes(url.hostname) || url.protocol !== 'https:' ||
        url.username || url.password || url.port) return null;
    const match = url.pathname.match(/^\/(\d+)\/([a-z0-9]+)\/?$/i);
    if (!match) return null;
    const [, authorId, id] = match;
    return { id, authorId, url: 'https://weibo.com/' + authorId + '/' + id };
  }

  function weiboVideoId(url) {
    const value = url.hostname === 'video.weibo.com' && url.pathname === '/show' ? url.searchParams.get('fid') :
      ['weibo.com', 'www.weibo.com'].includes(url.hostname) && url.pathname.match(/^\/tv\/show\/([^/]+)\/?$/)?.[1];
    return /^\d+:\d+$/.test(value || '') ? value : '';
  }

  function weiboImage(value, original, idHint = '') {
    const preview = allowedAsset(value, 'sinaimg.cn');
    const supplied = allowedAsset(original, 'sinaimg.cn');
    const url = preview || supplied;
    const match = url?.pathname.match(/^\/[\w.]+\/([a-z0-9]+)\.(jpe?g|png|webp|gif|avif)$/i);
    if (!match) return null;
    const full = supplied || new URL('/large/' + url.pathname.split('/').at(-1), url);
    const ext = full.pathname.match(/\.([a-z]+)$/i)?.[1].toLowerCase() || 'jpg';
    return { kind: 'photo', id: idHint || match[1], photo: url.href,
      headers: { Referer: 'https://weibo.com/' },
      source: { url: full.href, ext: ext === 'jpeg' ? 'jpg' : ext } };
  }

  function weiboPicture(data, id) {
    return weiboImage(data?.bmiddle?.url || data?.thumbnail?.url || data?.url,
      data?.largest?.url || data?.original?.url || data?.large?.url, id);
  }

  function weiboVideo(info, direct = '') {
    const media = info?.media_info || info;
    const sources = (media?.playback_list || []).map(entry => entry.play_info)
      .filter(entry => entry?.mime === 'video/mp4');
    const variants = new Map();
    for (const entry of [...sources, ...[media?.mp4_hd_url, media?.mp4_sd_url, media?.stream_url_hd,
      media?.stream_url, direct].filter(Boolean).map(url => ({ url }))]) {
      const url = allowedAsset(entry.url, 'weibocdn.com') || allowedAsset(entry.url, 'sinaimg.cn') ||
        allowedAsset(entry.url, 'miaopai.com') || allowedAsset(entry.url, 'weibo.com');
      if (!url || (!entry.mime && !/\.mp4$/i.test(url.pathname)) || variants.has(url.href)) continue;
      variants.set(url.href, { url: url.href, bitrate: Number(entry.bitrate) || 0, ext: 'mp4',
        pixels: (Number(entry.width) || 0) * (Number(entry.height) || 0) });
    }
    return { kind: 'video', id: info?.object_id || info?.page_id || info?.oid || '',
      variants: [...variants.values()] };
  }

  function weiboPost(data) {
    const authorId = numeric(data?.user?.idstr, data?.user?.id);
    const numericId = numeric(data?.idstr, data?.mid, data?.id);
    const id = data?.mblogid || numericId;
    const route = weiboRoute('https://weibo.com/' + authorId + '/' + id);
    if (!route) return null;
    const original = weiboPost(data.retweeted_status);
    const media = [];
    for (const entry of data.mix_media_info?.items || []) {
      if (entry.type === 'pic') media.push(weiboPicture(entry.data, entry.data?.pic_id || entry.id));
      if (entry.type === 'video') media.push(weiboVideo(entry.data));
    }
    for (const photoId of data.pic_ids || Object.keys(data.pic_infos || {})) {
      media.push(weiboPicture(data.pic_infos?.[photoId], photoId));
    }
    // Forwarded video data can be repeated on the forwarding post.
    if (!media.some(item => item?.kind === 'video') && data.page_info?.media_info) {
      const video = weiboVideo(data.page_info);
      if (!original?.media.some(item => item.kind === 'video' &&
          ((video.id && item.id === video.id) || item.variants.some(a => video.variants.some(b => a.url === b.url))))) {
        if (video.variants.length || data.page_info.object_type === 'video') media.push(video);
      }
    }
    return {
      ...route, numericId, platform: 'weibo', author: data.user.screen_name || '', time: published(data.created_at),
      text: data.text_raw || '', textComplete: typeof data.text_raw === 'string' && !data.isLongText,
      media: uniqueAssets(media), original,
    };
  }

  function weiboDomPost(card) {
    const quoted = card.querySelector(weiboRetweet);
    function read(root, forwarded) {
      const own = node => !forwarded ? !node.closest(weiboRetweet) : node.closest(weiboRetweet) === root;
      const find = selector => [...root.querySelectorAll(selector)].find(own);
      const date = [...root.querySelectorAll('header a[href],a[class*="_time_"],.from a[href]')]
        .find(node => own(node) && weiboRoute(node.href));
      const route = date && weiboRoute(date.href);
      if (!route) return null;
      const text = forwarded ? find('.wbpro-feed-reText,.txt[node-type="feed_list_reason"]') :
        find('.wbpro-feed-ogText,.txt[node-type="feed_list_content_full"]') || find('.txt[node-type="feed_list_content"]');
      const photos = [...root.querySelectorAll(weiboPhotos)].filter(own)
        .map(image => weiboImage(imageAt(image)));
      const videos = [...root.querySelectorAll('video')].filter(own)
        .map(video => weiboVideo(null, video.currentSrc || video.src || video.querySelector('source')?.src));
      if (!videos.length && find(weiboVideos)) videos.push(weiboVideo(null));
      const author = find(forwarded ? '.wbpro-feed-reText a[href*="/u/"],.card-comment .name,.name' :
        'header a[class*="_name_"],.info .name');
      return {
        ...route, platform: 'weibo', author: author?.textContent.trim().replace(/^@/, '') || '',
        time: domTime(date), text: (text?.innerText || text?.textContent || '').trim(),
        textComplete: Boolean(text && !text.querySelector('[action-type="fl_unfold"],[class*="_expand_"]')),
        media: uniqueAssets([...photos, ...videos]),
      };
    }
    const post = read(card, false);
    return post && { ...post, original: quoted ? read(quoted, true) : null };
  }

  function mergeWeiboPost(data, dom) {
    if (!data || !dom || (data.id !== dom.id && data.numericId !== dom.id)) return data || dom;
    const photos = new Map(dom.media.filter(item => item.kind === 'photo').map(item => [item.id, item]));
    const videoCount = data.media.filter(item => item.kind === 'video').length;
    const player = dom.media.find(item => item.kind === 'video' && item.variants.length);
    const media = data.media.map(item => {
      const photo = item.kind === 'photo' && photos.get(item.id);
      if (photo) return { ...item, photo: photo.photo, renderedPhoto: photo.photo };
      if (item.kind === 'video' && videoCount === 1 && !item.variants.length && player) {
        return { ...item, variants: player.variants };
      }
      return item;
    }).concat(dom.media.filter(item => item.kind === 'photo' || !videoCount));
    return { ...data, author: data.author || dom.author, time: data.time || dom.time,
      text: data.textComplete ? data.text : dom.textComplete ? dom.text : data.text || dom.text,
      textComplete: data.textComplete || dom.textComplete, media: uniqueAssets(media),
      original: mergeWeiboPost(data.original, dom.original) };
  }

  async function resolveWeibo(dom, settings) {
    let data = otherPosts.get(dom.id);
    const warnings = [];
    if (settings.lookup) {
      const url = new URL('/ajax/statuses/show', dom.url);
      url.search = new URLSearchParams({ id: dom.id, locale: 'zh-CN', isGetLongText: 'true' });
      const headers = { 'X-Requested-With': 'XMLHttpRequest' };
      try {
        const response = location.origin === url.origin
          ? await page.fetch(url.href, { headers, signal: AbortSignal.timeout(12000) }).then(result => {
            if (!result.ok) throw new Error('HTTP ' + result.status);
            return result.json();
          })
          : await request(url.href, 'json', 12000, headers, false);
        const fresh = weiboPost(response);
        if (!fresh || (fresh.id !== dom.id && fresh.numericId !== dom.id)) throw new Error('未返回当前微博');
        data = fresh;
      } catch {
        if (!data) warnings.push('未能读取微博正文数据，已使用当前页面的媒体。');
      }
    }
    const posts = [];
    let post = mergeWeiboPost(data, dom);
    while (post && posts.length <= settings.quoteDepth && !posts.some(entry => entry.id === post.id)) {
      posts.push(post);
      post = post.original;
    }
    return { posts, warnings };
  }

  const nativeButtonStyles = [
    '.xmd-native{border:0;background:transparent;cursor:pointer;color:var(--xmd-native-color,inherit);display:inline-flex;align-items:center;justify-content:center;flex:none;gap:3px;padding:0;box-sizing:border-box;min-width:24px;min-height:24px;border-radius:6px;position:relative}',
    '.xmd-native svg{display:block;width:var(--xmd-native-size,20px);height:var(--xmd-native-size,20px);flex:none;fill:currentColor}',
    '.xmd-native:hover,.xmd-native:focus-visible{background:color-mix(in srgb,currentColor 10%,transparent)}',
    '.xmd-native:disabled{opacity:.55;cursor:progress}',
    '.xmd-discord-tools{display:inline-flex;align-items:center;gap:2px;flex:none;flex-wrap:wrap}',
    '.xmd-discord-tools .xmd-native{height:28px;min-width:28px;padding:0 6px;border-radius:6px;color:#fff;background:rgba(24,25,28,.88);font:600 12px/1 system-ui,sans-serif;white-space:nowrap;--xmd-native-size:16px}',
    '.xmd-discord-tools .xmd-native:is(:hover,:focus-visible){background:#4752c4}',
    '.xmd-discord-tile{position:absolute;z-index:3;top:6px;left:6px;max-width:calc(100% - 12px);opacity:0;pointer-events:none}',
    ':hover>.xmd-discord-tile,.xmd-discord-tile:focus-within,.xmd-discord-tile:has(:disabled){opacity:1;pointer-events:auto}',
    '@media(hover:none){.xmd-discord-tile{opacity:1;pointer-events:auto}}',
    '.xmd-bili-slot{flex:0 1 auto;display:flex;align-items:center;min-width:24px;inline-size:104px}',
    '.xmd-bili-slot .xmd-native{width:100%;justify-content:flex-start}',
    '.pswp__top-bar .xmd-bili-all{pointer-events:auto;align-self:flex-start;margin:16px 12px 0 0;height:42px;padding:0 14px;gap:6px;border-radius:21px;background:rgba(0,0,0,.58);color:white;font:14px/1 system-ui,sans-serif}',
    '.pswp__top-bar .xmd-bili-all:is(:hover,:focus-visible){background:rgba(0,0,0,.8)}',
    '.side-toolbar__box .xmd-native{width:100%;min-height:42px;margin-block-start:16px;flex-direction:column;gap:4px;font:inherit;font-size:12px;line-height:14px}',
    '.moment-card__footer .xmd-native{padding:3px 6px}',
    '.xmd-xhs-note{margin-inline-start:6px;width:28px;height:30px}',
    '.xmd-xhs-all{margin-inline-start:6px;width:32px;height:32px}',
    '.xmd-xhs-all svg,.xmd-weibo-all svg{transform:translateX(-1.5px)}',
    '.xmd-xhs-all span,.xmd-weibo-all span{position:absolute;bottom:0;right:0;font:600 7px/1 system-ui;letter-spacing:.05em}',
    '.xmd-weibo-post,.xmd-weibo-all{--xmd-native-color:#808080;--xmd-native-size:18px;width:32px;height:30px;vertical-align:middle}',
    '.xmd-weibo-all{margin-inline-start:8px}',
    '.card-act>ul:has(>.xmd-weibo-slot){display:flex}',
    '.card-act>ul:has(>.xmd-weibo-slot)>li{width:auto;flex:1}',
    '.xmd-weibo-slot .xmd-native{width:100%;height:100%;min-height:30px;vertical-align:top}',
  ].join('\n');
  const xhsDownloadPath = 'M11.43 13.78a.9.9 0 0 0 1.17 0l3.49-3a.9.9 0 0 0-1.18-1.37l-2.01 1.73V3.9a.9.9 0 0 0-1.8 0v7.24L9.08 9.41a.9.9 0 0 0-1.16 1.37l3.51 3zM4.42 11.6a.91.91 0 0 0-1.82 0v4.5A4.93 4.93 0 0 0 7.55 21h9.1a4.93 4.93 0 0 0 4.95-4.9v-4.5a.91.91 0 0 0-1.82 0v4.5a3.12 3.12 0 0 1-3.13 3.1h-9.1a3.12 3.12 0 0 1-3.13-3.1z';

  function openBiliDownload(id) {
    if (!/^\d{10,24}$/.test(id)) {
      notify('无法打开独立动态页面', ['未找到动态编号。请打开动态详情，或在脚本设置中改用 Chrome 下载目录。']);
      return;
    }
    const token = crypto.randomUUID();
    const key = BILI_DOWNLOAD_REQUEST + token;
    const lifetime = 60_000;
    GM_setValue(key, { id, expires: Date.now() + lifetime });
    setTimeout(() => GM_deleteValue(key), lifetime);
    window.open(biliOpusUrl(id) + '#xmd-download=' + token, '_blank', 'noopener,noreferrer');
  }

  function takeBiliDownload() {
    const token = location.hash.match(/^#xmd-download=([a-f0-9-]{36})$/)?.[1];
    const id = biliId(location.href);
    if (!token || !id) return '';
    const key = BILI_DOWNLOAD_REQUEST + token;
    const request = GM_getValue(key, null);
    if (request?.id !== id) return '';
    GM_deleteValue(key);
    history.replaceState(history.state, '', location.pathname + location.search);
    return request.expires >= Date.now() ? id : '';
  }

  async function resumeBiliDownload(button) {
    button.disabled = true;
    let granted = false;
    try {
      await restoreDirectory();
      granted = await directory?.queryPermission({ mode: 'readwrite' }) === 'granted';
    } catch {
      // The standalone page can prompt for folder access on the next click.
    } finally {
      button.disabled = false;
    }
    if (granted && button.isConnected && options().destination === 'directory') button.click();
    else notify('点击动态右侧的下载按钮，选择文件夹或允许访问后继续。', [], true);
  }

  function requestBiliTab(request) {
    GM_getTab(tab => {
      const key = tab?.xmdBiliRequest;
      if (typeof key !== 'string' || !key.startsWith(BILI_TAB_REQUEST)) {
        // An embedded feed may load before its parent registers the tab channel.
        if (request.type === 'settings') {
          const id = biliId(location.href);
          window.open((id ? biliOpusUrl(id) : 'https://www.bilibili.com/') + BILI_DIRECTORY_SETTINGS,
            '_blank', 'noopener,noreferrer');
        } else {
          const settings = options();
          const post = request.posts[0];
          if (settings.destination !== 'directory') enqueueNativeDownload(request.posts, null, settings);
          else if (post.url?.endsWith('#reply' + post.id)) window.open(post.url, '_blank', 'noopener,noreferrer');
          else openBiliDownload(post.id || biliId(location.href));
        }
        return;
      }
      GM_setValue(key, request);
    });
  }

  function enqueueNativeDownload(posts, button, settings) {
    const key = posts[0].id || posts[0].media[0]?.id || 'current';
    const warnings = [];
    if (posts.some(post => !post.id)) warnings.push('作品编号未从页面取得，已按当前页面可用的媒体下载。');
    enqueueDownload(site + ':' + key, button, settings, () => {
      if (site === 'bili' && settings.photo) return resolveBili(posts, warnings);
      if (site === 'weibo') return resolveWeibo(posts[0], settings);
      return { posts, warnings };
    });
  }

  function registerMenus() {
    if (!topLevel) return;
    GM_registerMenuCommand(menu, openSettings);
    GM_registerMenuCommand('清理或打开分享链接', openLinkTools);
    if (site !== 'bili') return;
    const key = BILI_TAB_REQUEST + crypto.randomUUID();
    GM_addValueChangeListener(key, (_key, _previous, request, remote) => {
      if (!remote || !request) return;
      GM_deleteValue(key);
      if (request.type === 'settings') openSettings();
      if (request.type === 'download' && request.posts?.[0]?.platform === 'bili') {
        enqueueNativeDownload(request.posts, null, options());
      }
    });
    GM_getTab(tab => {
      if (tab?.xmdBiliRequest?.startsWith(BILI_TAB_REQUEST)) GM_deleteValue(tab.xmdBiliRequest);
      GM_saveTab({ ...tab, xmdBiliRequest: key });
    });
  }

  function downloadIcon(shape) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', shape);
    svg.append(path);
    return svg;
  }

  function attachNative(anchor, container, variant, resolve) {
    let button = container.querySelector('.xmd-native');
    if (!button) {
      button = element('button');
      button.type = 'button';
      button.className = 'xmd-native ' + variant;
      const label = variant === 'xmd-bili-all' ? '下载全部图片'
        : variant === 'xmd-bili-comment' ? '下载这条评论的全部图片'
          : { bili: '下载动态图片', xhs: '下载整篇笔记媒体', weibo: '下载整条微博媒体' }[site];
      button.title = label + '（右键打开设置）';
      button.setAttribute('aria-label', label);
      const viewerIcon = variant === 'xmd-xhs-all' && anchor.querySelector('svg path')?.getAttribute('d');
      button.append(downloadIcon(site === 'xhs' ? viewerIcon || xhsDownloadPath : viewerArrow + tray));
      if (variant === 'xmd-xhs-all' || variant === 'xmd-weibo-all') {
        const badge = element('span', 'all');
        badge.setAttribute('aria-hidden', 'true');
        button.append(badge);
      }
      if (variant === 'xmd-bili-detail') button.append(element('span', '下载'));
      if (variant === 'xmd-bili-all') button.append(element('span', '下载全部'));
      if (variant === 'xmd-bili-comment') {
        // The native action bar styles buttons inside its own shadow root.
        button.firstElementChild.style.cssText = 'width:16px;height:16px;fill:currentColor';
        button.append(element('span', '下载'));
      }
      button.addEventListener('click', event => {
        event.preventDefault();
        event.stopPropagation();
        readInitialState();
        const posts = resolve();
        if (!posts?.[0]) {
          notify('未找到当前作品的媒体');
          return;
        }
        if (biliTabOwner) {
          if (event.isTrusted) requestBiliTab({ type: 'download', posts });
          return;
        }
        const settings = options();
        if (!topLevel && settings.destination === 'directory') {
          notify('请在 B 站页面使用本地文件夹下载。');
          return;
        }
        enqueueNativeDownload(posts, button, settings);
      });
      button.addEventListener('contextmenu', event => {
        event.preventDefault();
        event.stopPropagation();
        if (topLevel) openSettings();
        else if (biliTabOwner && event.isTrusted) requestBiliTab({ type: 'settings' });
        else notify('请在 B 站页面打开下载设置。');
      });
      if (variant === 'xmd-bili-feed') {
        const slot = element('div');
        slot.className = 'bili-dyn-item__action xmd-bili-slot';
        if (anchor.offsetWidth) slot.style.inlineSize = anchor.offsetWidth + 'px';
        slot.append(button);
        anchor.after(slot);
      } else if (site === 'weibo' && anchor.matches('li')) {
        const slot = element('li');
        slot.className = 'xmd-weibo-slot';
        slot.append(button);
        anchor.after(slot);
      } else anchor.after(button);
    }
    if (variant === 'xmd-bili-detail' && pendingBiliDownload && pendingBiliDownload === biliId(location.href)) {
      pendingBiliDownload = '';
      resumeBiliDownload(button);
    }
    const nativeSvg = (variant === 'xmd-xhs-note' ? anchor.querySelector('.share-icon') : anchor.querySelector('svg'));
    const paint = nativeSvg?.querySelector('path,use') || nativeSvg;
    if (!paint) return;
    const style = getComputedStyle(paint);
    const color = paint.localName !== 'path' || style.fill === 'none' ? style.color : style.fill;
    const width = nativeSvg.getBoundingClientRect().width;
    if (color && button.style.getPropertyValue('--xmd-native-color') !== color) button.style.setProperty('--xmd-native-color', color);
    if (width && button.style.getPropertyValue('--xmd-native-size') !== width + 'px') button.style.setProperty('--xmd-native-size', width + 'px');
  }

  function watchBiliComments(scope) {
    // Each level is a separate shadow tree. Watch new threads and expanded replies locally,
    // without traversing the full comment list on every video player update.
    for (const host of scope.querySelectorAll(biliCommentHosts)) {
      const root = host.shadowRoot;
      if (!root || observedShadows.has(root)) continue;
      observedShadows.add(root);
      const row = host.matches(biliCommentRows);
      const options = { subtree: true, childList: true, characterData: true, attributeFilter: ['src', 'data-src'] };
      const update = () => {
        if (!row) return watchBiliComments(root);
        const album = root.querySelector('bili-comment-pictures-renderer')?.shadowRoot;
        const bar = root.querySelector('bili-comment-action-buttons-renderer')?.shadowRoot;
        if (album) observer.observe(album, options);
        if (!bar) return;
        observer.observe(bar, options);
        const anchor = bar.querySelector('#reply') || bar.querySelector('#like');
        if (anchor && biliCommentPost(host)) {
          attachNative(anchor, bar, 'xmd-bili-comment', () => [biliCommentPost(host)]);
        } else {
          bar.querySelector('.xmd-bili-comment')?.remove();
        }
      };
      const observer = new MutationObserver(update);
      observer.observe(root, options);
      update();
    }
  }

  function scanBili(root) {
    watchBiliComments(root);
    for (const footer of root.querySelectorAll('.bili-dyn-item__footer,.moment-card__footer')) {
      const card = footer.closest(biliCards) || footer.parentElement;
      if (!hasBiliPictures(card)) {
        const button = footer.querySelector('.xmd-native');
        (button?.closest('.xmd-bili-slot') || button)?.remove();
        continue;
      }
      const anchor = footer.querySelector('.bili-dyn-action.like')?.closest('.bili-dyn-item__action') ||
        footer.querySelector('[aria-label*="点赞"],[aria-label*="喜欢"],[aria-label*="Like" i]') ||
        [...footer.children].findLast(node => !node.matches('.xmd-bili-slot,.xmd-native'));
      if (anchor) attachNative(anchor, footer, footer.matches('.bili-dyn-item__footer') ? 'xmd-bili-feed' : 'xmd-bewly',
        () => biliDomPost(card));
    }
    for (const bar of root.querySelectorAll('.side-toolbar__box')) {
      const detail = bar.closest('.opus-detail') || bar.closest('.content')?.querySelector('.card > .bili-dyn-item');
      const anchor = bar.querySelector('.side-toolbar__action.comment') ||
        [...bar.children].findLast(node => !node.matches('.xmd-native'));
      if (anchor && detail && hasBiliPictures(detail, true)) {
        attachNative(anchor, bar, 'xmd-bili-detail', () => biliDomPost(detail, true));
      } else {
        bar.querySelector('.xmd-bili-detail')?.remove();
      }
    }
    for (const viewer of root.querySelectorAll('.pswp--open')) {
      const bar = viewer.querySelector('.pswp__top-bar');
      const anchor = bar?.querySelector('.pswp__button--zoom') || bar?.querySelector('.pswp__preloader');
      if (anchor && biliViewerPost(root, viewer)) {
        attachNative(anchor, bar, 'xmd-bili-all', () => [biliViewerPost(root, viewer)]);
      } else {
        bar?.querySelector('.xmd-bili-all')?.remove();
      }
    }
  }

  function scanWeibo() {
    const videoId = weiboVideoId(asUrl(location.href));
    if (videoId) {
      const detail = document.querySelector('[class*="Detail_wrap_"]');
      const bar = detail?.querySelector('[class*="Detail_tith4_"] > .woo-box-flex');
      const date = detail?.querySelector('a[class*="Detail_date_"]');
      if (bar?.lastElementChild && weiboRoute(date?.href) && document.querySelector('video.wbpv-tech')) {
        attachNative(bar.lastElementChild, bar, 'xmd-weibo-post', () => {
          const route = weiboRoute(date.href);
          const player = document.querySelector('video.wbpv-tech');
          if (!route || !player) return [];
          return [{ ...route, platform: 'weibo', time: domTime(date), textComplete: false,
            author: textAt(detail, '[class*="User_wrap_"] a'),
            text: textAt(detail, '[class*="Detail_tith3_"]'),
            media: [{ ...weiboVideo(null, player.currentSrc || player.src), id: videoId }],
          }];
        });
      }
    }
    const { quoteDepth } = options();
    for (const card of document.querySelectorAll(weiboCards)) {
      const post = weiboDomPost(card);
      const stored = post && otherPosts.get(post.id);
      const hasMedia = post?.media.length || stored?.media.length ||
        (quoteDepth > 0 && (post?.original?.media.length || stored?.original?.media.length));
      if (!hasMedia) {
        for (const button of card.querySelectorAll('.xmd-native')) {
          (button.closest('.xmd-weibo-slot') || button).remove();
        }
        continue;
      }
      const resolve = () => [weiboDomPost(card)];
      const footer = card.querySelector(':scope > footer,:scope > .card > .card-act');
      const like = footer?.querySelector('.woo-like-main');
      const anchor = like?.closest('li,[class*="_item_"]') || like;
      if (anchor) attachNative(anchor, anchor.parentElement, 'xmd-weibo-post', resolve);
      for (const toolbar of card.querySelectorAll('[class*="_toolbarSpin_"],.media-pic-zoom > .tab')) {
        const tool = toolbar.lastElementChild;
        if (tool && toolbar.getClientRects().length) attachNative(tool, toolbar, 'xmd-weibo-all', resolve);
      }
    }
  }

  function scanOtherSite() {
    if (site === 'weibo') {
      scanWeibo();
      return;
    }
    readInitialState();
    if (site === 'bili') {
      scanBili(document);
      const shadow = document.querySelector('#bewly')?.shadowRoot;
      if (!shadow) return;
      if (!observedShadows.has(shadow)) {
        observedShadows.add(shadow);
        const styles = element('style', nativeButtonStyles);
        shadow.append(styles);
        new MutationObserver(scheduleScan).observe(shadow, { subtree: true, childList: true, attributes: true,
          attributeFilter: ['href', 'src', 'srcset', 'class'] });
      }
      scanBili(shadow);
      return;
    }
    const notes = [...new Set(document.querySelectorAll(xhsNotes))].filter(node => node.querySelector('.engage-bar .share-wrapper'));
    for (const note of notes) {
      const share = note.querySelector('.engage-bar .share-wrapper');
      if (!share.getBoundingClientRect().width) continue;
      lastXhsNote = note;
      attachNative(share, share.parentElement, 'xmd-xhs-note', () => [xhsDomPost(note)]);
    }
    for (const toolbar of document.querySelectorAll('.preview-modal .preview-toolbar')) {
      const download = [...toolbar.querySelectorAll('.preview-toolbar-btn')].find(node =>
        /下载|download/i.test(node.getAttribute('title') || node.getAttribute('aria-label') || node.parentElement?.textContent || '')) ||
        toolbar.querySelector('.preview-toolbar-btn.size20');
      if (!download || !lastXhsNote?.isConnected) continue;
      const anchor = download.parentElement.matches('.popover-container') ? download.parentElement : download;
      attachNative(anchor, anchor.parentElement, 'xmd-xhs-all', () => [xhsDomPost(lastXhsNote)]);
    }
  }

  try { if (site !== 'pixiv' && site !== 'discord') watchPageResponses(site === 'x' ? xApi : otherApi, site === 'x' ? captureJson : captureOther); }
  catch (error) { console.debug('[聚合媒体下载]', error); }
  if (site === 'x') watchInitialXData();
  registerMenus();
  function start() {
    if (topLevel && options().destination === 'directory') restoreDirectory();
    if (site === 'bili') {
      for (const type of ['pointerover', 'focusin', 'click']) document.addEventListener(type, handleBiliCommentEvent, true);
      window.customElements.whenDefined('bili-comments').then(scheduleScan);
    }
    if (site === 'bili' && topLevel) {
      pendingBiliDownload = takeBiliDownload();
      if (location.hash === BILI_DIRECTORY_SETTINGS) {
        history.replaceState(history.state, '', location.pathname + location.search);
        openSettings();
      }
    }
    ensureStyles();
    const observer = new MutationObserver(scheduleScan);
    const attributeFilter = ['href', 'src', 'srcset', 'poster', 'data-testid'];
    if (site === 'bili') attributeFilter.push('data-pics', 'data-oid', 'aria-hidden');
    if (site === 'x') attributeFilter.push('role', 'data-href', 'data-engagement-action', 'data-slot');
    if (site === 'discord') attributeFilter.push('id', 'aria-labelledby');
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter });
    const theme = new MutationObserver(scheduleScan);
    for (const root of [document.documentElement, document.body]) {
      theme.observe(root, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
    }
    window.addEventListener('popstate', scheduleScan);
    scheduleScan();
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
