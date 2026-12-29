const assert = require('node:assert/strict');
const crypto = require('node:crypto').webcrypto;
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, 'media-downloader.user.js'), 'utf8');
const startup = source.indexOf("  try { if (site !== 'pixiv'");
assert.ok(startup > 0, 'userscript startup exists');

function load(hostname = 'x.com', downloadMode = 'browser', overrides = {}, start = false) {
  const downloads = [];
  const window = { showDirectoryPicker() { assert.fail('unexpected folder picker'); } };
  window.top = window;
  const context = vm.createContext({
    unsafeWindow: window, window, location: { hostname, pathname: '/', origin: 'https://' + hostname },
    TextEncoder, TextDecoder, URL, URLSearchParams, AbortSignal, crypto, Blob, btoa, setTimeout, clearTimeout, navigator: {},
    GM_getValue: (_, fallback) => fallback, GM_info: { downloadMode },
    GM_download: details => { downloads.push(details); details.onload(); },
    ...overrides,
  });
  vm.runInContext(source.slice(0, startup) +
    'globalThis.api = { contextFor, filePath, saveFile, defaults, options, enqueueDownload, takeBiliDownload, ' +
    'captureJson, captureXPageData, resolvePosts, discordImage, ' +
    'requestBiliTab, biliPost, captureOther, resolveBili, weiboPost, resolveWeibo, videoSource, scheduleScan, uploaded: () => uploadQueue, ' +
    'cleanLink, resolvePixiv, saveMedia, configuredWebdav, checkWebdav, idle: () => queue };\n' +
    (start ? source.slice(startup) : '})();'), context);
  return { ...context.api, downloads, window };
}

const siteStorage = stored => ({ GM_getValue: (key, fallback) => key.startsWith('settings-v1') ? stored : fallback });
const values = { ext: 'jpg', sourceid: '123', outerid: '123', mediaindex: 1, handle: 'author' };
const settings = (api, extra) => ({ ...api.defaults, filename: 'example.%ext%', folder: 'Chrome/X', ...extra });

test('X resolves a blob player to the correct MP4 from live or initial GraphQL data', async () => {
  const best = 'https://video.twimg.com/amplify_video/321/vid/avc1/1280x720/main.mp4?tag=14';
  const small = 'https://video.twimg.com/amplify_video/321/vid/avc1/480x270/low.mp4?tag=14';
  const poster = 'https://pbs.twimg.com/amplify_video_thumb/321/img/sample';
  const tweet = {
    __typename: 'Tweet', rest_id: '123', legacy: { entities: { media: [] } },
    core: { user_results: { result: { rest_id: '456', core: { screen_name: 'author', name: 'Author' } } } },
    details: { created_at_ms: 1700000000000, full_text: 'Text with "quotes" and a newline\n' },
    media_entities2: [{ type: 'video', media_url_https: poster + '.jpg', video_info: { variants: [
      { url: 'https://video.twimg.com/amplify_video/321/pl/stream.m3u8' },
      { url: 'https://other.invalid/main.mp4' }, { url: small, bitrate: 288000 }, { url: best, bitrate: 2176000 },
    ] } }],
  };
  const json = { data: { tweet_result_by_rest_id: { result: tweet } } };
  const initial = '<script>result={kind:0,value:' + JSON.stringify(JSON.stringify(json)) + '}</script>';
  const snapshot = { slideNumber: 1, outer: { id: '123', media: [
    { kind: 'video', preview: poster + '?format=jpg', variants: [] },
  ] } };
  for (const mode of ['graphql', 'initial', 'late']) {
    const calls = [];
    const api = load('x.com', 'browser', { document: { body: null } });
    api.window.fetch = async path => {
      calls.push(path);
      return { ok: true, text: async () => initial };
    };
    if (mode === 'graphql') api.captureJson(json);
    if (mode === 'initial') api.captureXPageData(initial);
    const { posts, warnings } = await api.resolvePosts(snapshot, api.options(), true);
    assert.deepEqual(calls, mode === 'late' ? ['/i/status/123'] : []);
    assert.equal(warnings.length, 0);
    assert.equal(posts[0].text, tweet.details.full_text);
    assert.equal(posts[0].time, '2023-11-14T22:13:20.000Z');
    assert.equal(posts[0].media.length, 1);
    const video = posts[0].media[0];
    assert.equal(video.variants.length, 2);
    assert.equal(api.videoSource(video, 'best').url, best);
    assert.equal(api.videoSource(video, 'small').url, small);
  }
});

test('X ignores other posts, respects disabled lookup and retains the public embed fallback', async () => {
  const calls = [];
  const url = 'https://video.twimg.com/tweet_video/sample.mp4';
  const api = load('x.com', 'browser', {
    document: { body: null },
    GM_xmlhttpRequest: req => {
      calls.push(new URL(req.url).hostname);
      req.onload({ status: 200, response: { id_str: '123', video: { variants: [{ url }] } } });
    },
  });
  api.window.fetch = async path => {
    calls.push(path);
    const data = { __typename: 'Tweet', rest_id: '999', media_entities2: [
      { type: 'video', video_info: { variants: [{ url: 'https://video.twimg.com/other.mp4' }] } },
    ] };
    return { ok: true, text: async () => 'value:"bad media_entities2",value:' + JSON.stringify(JSON.stringify(data)) };
  };
  const snapshot = { slideNumber: 1, outer: { id: '123', media: [{ kind: 'video', variants: [] }] } };
  await api.resolvePosts(snapshot, { ...api.options(), lookup: false }, true);
  assert.deepEqual(calls, []);
  const { posts } = await api.resolvePosts(snapshot, api.options(), true);
  assert.deepEqual(calls, ['/i/status/123', 'cdn.syndication.twimg.com']);
  assert.equal(posts[0].media.length, 1);
  assert.equal(api.videoSource(posts[0].media[0], 'best').url, url);
});

test('X binds each share row to its own timeline post, quote, viewer or reply', async t => {
  try { require.resolve('jsdom'); }
  catch { return t.skip('Install jsdom to run the X DOM regression test'); }
  const { JSDOM } = require('jsdom');
  const actions = '<div role="group"><div><button data-engagement-action="share"></button></div></div>';
  const photo = name => '<img src="https://pbs.twimg.com/media/' + name + '?format=jpg">';
  const { window } = new JSDOM(`
    <div role="article" data-href="/alice/status/101"><article role="none">
      <div data-slot="embedded-tweet-frame" role="link" data-href="/bob/status/102">
        <article>${photo('quoted')}</article>
      </div>
      ${actions}
    </article></div>
    <article data-testid="tweet"><a href="/old/status/103"><time></time></a>${photo('old')}
      <div role="group"><button data-testid="share"></button></div>
    </article>
    <div role="dialog">
      ${photo('main')}${actions}
      <article><div lang="en" dir="auto"><a href="/other/status/999">link</a></div>
        <a href="/main/status/104">date</a>${photo('main')}${actions}
      </article>
      <div role="article" data-href="/reply/status/105"><article role="none">
        <video src="https://video.twimg.com/example.mp4"></video>${actions}
      </article></div>
      <div role="article" data-href="/text/status/106">${actions}</div>
    </div>`, { url: 'https://x.com/main/status/104/photo/1' });
  t.after(() => window.close());
  const { document, location } = window;
  const config = { lookup: false, feedback: false, metadataMode: 'off', folder: 'X', filename: '%handle%_%postid%.%ext%' };
  const api = load('x.com', 'browser', {
    document, location, getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: callback => { callback(); },
    GM_getValue: (key, fallback) => key === 'settings-v1' ? config : fallback,
    GM_xmlhttpRequest: request => request.onload({ status: 200, response: new Blob([Uint8Array.of(255, 216)]) }),
  });

  api.scheduleScan();
  api.scheduleScan();
  const buttons = [...document.querySelectorAll('.xmd-download')];
  assert.equal(buttons.length, 5);
  assert.deepEqual([...document.querySelectorAll('.xmd-floating-download')], [buttons[2]]);
  assert.equal(document.querySelectorAll('[data-engagement-action="share"] + .xmd-download').length, 3);
  for (const button of buttons) {
    button.click();
    await api.idle();
  }
  assert.deepEqual(api.downloads.map(item => item.name), [
    'X/bob_102.jpg', 'X/old_103.jpg', 'X/main_104.jpg', 'X/main_104.jpg', 'X/reply_105.mp4',
  ]);

  // The viewer can render the actions before assigning the reply's article role.
  const reply = buttons[4].closest('[role="article"]');
  reply.removeAttribute('role');
  buttons[4].remove();
  api.scheduleScan();
  const reused = reply.querySelector('.xmd-floating-download');
  assert.ok(reused);
  reply.setAttribute('role', 'article');
  api.scheduleScan();
  assert.ok(!reused.classList.contains('xmd-floating-download'));
  reused.click();
  await api.idle();
  assert.equal(api.downloads.at(-1).name, 'X/reply_105.mp4');

  config.quoteDepth = 0;
  document.querySelector('video').remove();
  api.scheduleScan();
  assert.equal(document.querySelectorAll('.xmd-download').length, 3);
  config.button = 'all';
  api.scheduleScan();
  assert.equal(document.querySelectorAll('.xmd-download').length, 6);
});

const discordCdn = 'https://cdn.discordapp.com/attachments/42/';
const discordMedia = 'https://media.discordapp.net/attachments/42/';
const signature = '?ex=123&is=456&hm=abc';

test('Discord keeps signed attachment URLs, drops resize options and rejects non-image or unrelated URLs', () => {
  for (const host of ['discord.com', 'ptb.discord.com', 'canary.discord.com']) {
    assert.ok(source.includes('// @match        https://' + host + '/*'));
    const api = load(host);
    assert.equal(api.options().folder, 'Discord');
    const path = '321/Red%20Panda.PNG' + signature;
    const preview = discordMedia + path + '&width=320&format=webp&quality=lossless&height=80';
    const item = api.discordImage(preview);
    assert.equal(item.id, '321');
    assert.equal(item.mediaName, 'Red Panda');
    assert.equal(item.source.url, discordCdn + path);
    assert.equal(item.photo, preview);
    const external = 'https://images-ext-1.discordapp.net/external/token/https/example.org/cat.jpg';
    assert.equal(api.discordImage(external + '?width=90').source.url, external);
    for (const url of [discordCdn + '88/test.mp4', discordMedia + '89/doc.pdf?format=webp',
      'https://cdn.discordapp.com/avatars/1/avatar.png', 'https://cdn.discordapp.com/emojis/1.webp',
      'https://cdn.discordapp.com.evil.invalid/attachments/42/91/test.png', 'https://example.org/cat.jpg',
      'https://user@cdn.discordapp.com/attachments/42/91/test.jpg', 'http://media.discordapp.net/attachments/42/91/test.jpg']) {
      assert.equal(api.discordImage(url), null);
    }
  }
});

const discordTile = (id, ext = 'png') => '<div class="mosaicItem_x"><div class="imageWrapper imageWrapper_x">' +
  '<a class="originalLink_x" href="' + discordCdn + id + '/test.' + ext + signature + '"></a>' +
  '<div role="button"><img alt="Photo ' + id + '" src="' + discordMedia + id + '/test.' + ext + signature +
  '&width=240&format=webp"></div></div></div>';
const discordRow = (id, ref, authorId, tiles, channel = 42) =>
  '<li id="chat-messages-' + channel + '-' + id + '"><div role="article" aria-labelledby="message-username-' + ref +
  ' message-accessories-' + id + '"><div>' + (authorId ? '<img class="avatar_x" src="https://cdn.discordapp.com/avatars/' +
    authorId + '/test.webp"><h3><span id="message-username-' + id + '"><span class="username_x">Artist</span>' +
    '<span>APP</span></span></h3>' : '') + '<time datetime="2026-12-10T12:34:56Z"></time>' +
  '<div id="message-content-' + id + '">Message ' + id + '</div></div><div id="message-accessories-' + id +
  '"><div class="visualMediaItemContainer_x">' + tiles + '</div></div></div></li>';

function discordDom(t, html, config = {}, fail = () => false) {
  try { require.resolve('jsdom'); }
  catch { t.skip('Install jsdom to run the Discord DOM regression test'); return; }
  const { JSDOM } = require('jsdom');
  const { window } = new JSDOM(html, { url: 'https://discord.com/channels/@me/42' });
  t.after(() => window.close());
  const { document, location } = window;
  const requests = [];
  const api = load('discord.com', 'browser', {
    document, location, getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: callback => { callback(); },
    GM_getValue: (key, fallback) => key === 'settings-v1:discord'
      ? { feedback: false, metadataMode: 'off', timezone: 'utc', ...config } : fallback,
    GM_xmlhttpRequest: req => {
      requests.push(req.url);
      req.onload({ status: fail(req.url) ? 403 : 200, response: new Blob([Uint8Array.of(255, 216)]) });
    },
  });
  api.scheduleScan();
  api.scheduleScan();
  return { ...api, document, requests };
}

test('Discord downloads one tile, one album or consecutive messages with independent names and metadata', async t => {
  const html = '<ol>' + discordRow(100, 100, 11, '') + discordRow(101, 100, null, discordTile(1)) +
    discordRow(102, 100, null, discordTile(2) + discordTile(3) + discordTile(3) + discordTile(4, 'mp4')) +
    discordRow(103, 103, 22, discordTile(5)) + discordRow(104, 104, 11, discordTile(6)) + '</ol>';
  const api = discordDom(t, html, { metadataMode: 'json' });
  if (!api) return;
  const { document, requests, downloads } = api;
  assert.equal(document.querySelectorAll('.xmd-discord-single').length, 5);
  assert.equal(document.querySelectorAll('.xmd-discord-series').length, 3);
  assert.equal(document.querySelectorAll('.xmd-discord-album').length, 2);
  const tiles = document.querySelectorAll('#message-accessories-102 .xmd-discord-tools');
  assert.equal(tiles[1].querySelector('.xmd-discord-series').textContent, '连发 3');
  const click = async scope => {
    requests.length = downloads.length = 0;
    tiles[1].querySelector('.xmd-discord-' + scope).click();
    await api.idle();
    return requests.map(url => new URL(url).pathname.split('/')[3]);
  };
  assert.deepEqual(await click('single'), ['3']);
  assert.equal(downloads[0].name, 'Discord/2026-12-10_Artist_102_photo-2of2.jpg');
  const metadata = JSON.parse(await downloads[1].url.text());
  assert.equal(metadata.source, 'https://discord.com/channels/@me/42/102');
  assert.equal(metadata.author_id, '11');
  assert.equal(metadata.media_name, 'test');
  assert.equal(metadata.media_url, discordCdn + '3/test.png');
  assert.equal(metadata.alt_text, 'Photo 3');
  assert.deepEqual(await click('album'), ['2', '3']);
  assert.deepEqual(await click('series'), ['1', '2', '3']);
  for (const [i, id] of [[1, '101'], [3, '102'], [5, '102']]) {
    const meta = JSON.parse(await downloads[i].url.text());
    assert.equal(meta.outer_post, 'https://discord.com/channels/@me/42/' + id);
    assert.equal(meta.source_layer, '0');
    assert.equal(meta.description, 'Message ' + id);
  }
});

test('Discord re-resolves the current slide after navigation, list recycling and viewer-only galleries', async t => {
  const slide = id => '<img src="' + discordMedia + id + '/test.png' + signature + '&width=600">';
  const html = '<ol>' + discordRow(201, 201, 11, discordTile(7) + discordTile(8)) + '</ol>' +
    '<div role="dialog"><div class="carouselModal_x"><div class="actionButtons_x"></div>' +
    '<div class="mediaArea_x">' + slide(8) + '</div><div class="galleryContainer_x">' +
    slide(7) + slide(8) + '</div></div></div>';
  const api = discordDom(t, html);
  if (!api) return;
  const { document, downloads, requests } = api;
  const bar = document.querySelector('.actionButtons_x');
  const click = async scope => {
    requests.length = downloads.length = 0;
    bar.querySelector('.xmd-discord-' + scope).click();
    await api.idle();
    return requests.map(url => new URL(url).pathname.split('/')[3]);
  };
  assert.deepEqual(await click('single'), ['8']);
  assert.match(downloads[0].name, /201_photo-2of2\.jpg$/);
  document.querySelector('.mediaArea_x').innerHTML = slide(7);
  assert.deepEqual(await click('single'), ['7']);
  assert.deepEqual(await click('album'), ['7', '8']);
  document.querySelector('ol').remove();
  api.scheduleScan();
  assert.deepEqual(await click('album'), ['7', '8']);
  document.querySelector('.mediaArea_x').innerHTML = '<video></video>';
  api.scheduleScan();
  assert.equal(document.querySelectorAll('.xmd-discord-tools').length, 0);
});

test('Discord skips unrelated images, respects boundaries and retries the rendered preview on CDN failure', async t => {
  const html = '<ol>' + discordRow(301, 301, 11, discordTile(1) +
    '<div class="embedThumbnail_x">' + discordTile(2) + '</div>' +
    '<div class="videoContainer_x">' + discordTile(3) + '</div>') +
    discordRow(302, 302, 11, discordTile(4)) + '<div role="separator"></div>' +
    discordRow(303, 303, 11, discordTile(5)) + discordRow(304, 304, 11, discordTile(6), 43) + '</ol>';
  const api = discordDom(t, html, {}, url => url.startsWith(discordCdn));
  if (!api) return;
  const { document, requests } = api;
  assert.equal(document.querySelectorAll('.xmd-discord-tools').length, 4);
  assert.equal(document.querySelectorAll('.xmd-discord-series').length, 2);
  document.querySelector('.xmd-discord-single').click();
  await api.idle();
  assert.deepEqual(requests, [discordCdn + '1/test.png' + signature,
    discordMedia + '1/test.png' + signature + '&width=240&format=webp']);
  assert.equal(api.downloads.length, 1);
  document.querySelector('#message-accessories-302').replaceChildren();
  api.scheduleScan();
  assert.equal(document.querySelectorAll('.xmd-discord-series').length, 0);
});

test('Discord reads lazy galleries, prefers a signed original and only uses approved proxies for external images', async t => {
  const lazy = discordTile(7).replace(/<img [^>]*>/, '<img src="data:,">');
  const signedPreview = discordTile(8).replace(signature, '');
  const proxy = 'https://images-ext-2.discordapp.net/external/unique/https/example.org/panda.jpg';
  const external = '<div class="imageWrapper"><a href="https://example.org/panda.jpg"></a>' +
    '<img src="' + proxy + '?width=350&format=webp"></div>';
  const api = discordDom(t, '<ol>' + discordRow(401, 401, 42,
    '<div class="isInAppComponentsV2_x">' + lazy + signedPreview + external + '</div>') + '</ol>');
  if (!api) return;
  const { document, requests } = api;
  document.querySelector('.xmd-discord-album').click();
  await api.idle();
  assert.deepEqual(requests, [discordCdn + '7/test.png' + signature, discordCdn + '8/test.png' + signature, proxy]);
  assert.equal(api.downloads.length, 3);
});

test('Discord keeps a jump-highlighted message in its author group even with text between images', async t => {
  const api = discordDom(t, '<ol>' + discordRow(501, 501, 11, '') +
    '<div class="flash_x backgroundFlash_x">' + discordRow(502, 501, null, discordTile(2)) + '</div>' +
    discordRow(503, 501, null, '') + discordRow(504, 501, null, discordTile(4)) +
    discordRow(505, 505, 22, discordTile(5)) + '</ol>');
  if (!api) return;
  const { document, downloads } = api;
  assert.equal(document.querySelectorAll('.xmd-discord-series').length, 2);
  document.querySelector('#message-accessories-504 .xmd-discord-series').click();
  await api.idle();
  assert.deepEqual(downloads.map(file => file.name), [
    'Discord/2026-12-10_Artist_502_photo-1of1.jpg',
    'Discord/2026-12-10_Artist_504_photo-1of1.jpg',
  ]);
});

test('the published script keeps WebDAV settings empty and uses the same GitHub source for checks and downloads', () => {
  const url = 'https://raw.githubusercontent.com/CMander02/tools/main/tampermonkey/media-downloader.user.js';
  for (const tag of ['downloadURL', 'updateURL']) {
    const line = source.split('\n').find(value => value.startsWith('// @' + tag + ' '));
    assert.equal(line.trim().split(/\s+/).at(-1), url);
  }
  const api = load();
  assert.equal(api.options().backgroundUpload, false);
  assert.equal(api.options().device, '');
  assert.throws(() => api.configuredWebdav('demo'), /WebDAV 目录的完整地址/);
});

test('WebDAV checks the locally configured directory and keeps the address out of connection errors', async () => {
  const storage = {
    'webdav-settings-v1': { endpoint: 'https://media.invalid/dav', username: 'test', password: 'test' },
    'webdav-device-v1': 'test-device',
  };
  const request = [];
  const api = load('x.com', 'browser', {
    GM_getValue: (key, fallback) => storage[key] ?? fallback,
    GM_xmlhttpRequest: details => {
      request.push(details);
      if (request.length > 1) throw new Error('Failed at ' + details.url);
      details.onload({ status: 207 });
    },
  });

  await api.checkWebdav(api.configuredWebdav());
  assert.equal(request[0].method, 'PROPFIND');
  assert.equal(request[0].url, 'https://media.invalid/dav/');
  assert.equal(request[0].headers.Authorization, 'Basic ' + btoa('test:test'));
  await assert.rejects(api.checkWebdav(api.configuredWebdav()), {
    message: '无法连接 WebDAV。请检查地址、网络和 Tampermonkey 的访问权限',
  });
  delete storage['webdav-settings-v1'];
  assert.throws(() => api.configuredWebdav(), /请填写 WebDAV 目录的完整地址/);
});

function directoryDatabase() {
  const records = new Map();
  return {
    open() {
      const request = { result: {
        transaction() {
          const transaction = { objectStore: () => ({
            get: key => ({ result: records.get(key) }),
            put: (handle, key) => { records.set(key, handle); return { result: key }; },
          }) };
          queueMicrotask(() => transaction.oncomplete());
          return transaction;
        },
        close() {},
      } };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
}

test('browser defaults and legacy site templates use one directory below the Chrome download directory', async () => {
  for (const [host, name] of [['x.com', 'X'], ['www.bilibili.com', 'Bilibili'],
    ['www.xiaohongshu.com', '小红书'], ['weibo.com', '微博'], ['www.pixiv.net', 'Pixiv'], ['discord.com', 'Discord']]) {
    const stored = { destination: 'browser', filename: 'example.%ext%' };
    const api = load(host, 'browser', siteStorage(stored));
    assert.equal(api.defaults.folder, name);
    for (const folder of ['Chrome/' + name, 'Chrome/%platform%', '%platform%']) {
      stored.folder = folder;
      const config = api.options();
      await api.saveFile(new Blob(['photo']), api.filePath(values, config), config, null);
      assert.equal(api.downloads.at(-1).name, name + '/example.jpg');
    }
  }
});

test('migration preserves custom paths, manual folders, WebDAV and explicit new choices', () => {
  const stored = { folder: '', directoryFolder: 'Local', remoteFolder: 'Chrome/X' };
  const api = load('x.com', 'browser', siteStorage(stored));
  assert.equal(api.options().folder, 'X');
  stored.folder = 'Chrome/X/%handle%';
  assert.equal(api.options().folder, 'X/%handle%');
  assert.equal(api.options().directoryFolder, 'Local');
  assert.equal(api.options().remoteFolder, 'Chrome/X');
  stored.folder = 'Chrome/Archive';
  assert.equal(api.options().folder, 'Chrome/Archive');
  stored.browserFolderVersion = 1;
  for (const folder of ['', 'Chrome/X', '%platform%']) {
    stored.folder = folder;
    assert.equal(api.options().folder, folder);
  }
});

test('X respects the configured WebDAV folder even when it groups uploads by post', () => {
  const stored = { destination: 'remote', remoteFolder: '%platform%/%postid%', filename: 'example.%ext%' };
  const api = load('twitter.com', 'browser', siteStorage(stored));
  assert.equal(api.filePath({ ...values, platform: 'X', postid: '123' }, api.options()), 'X/123/example.jpg');
});

test('Chrome/X remains a relative nested path in browser mode', async () => {
  const api = load();
  const config = settings(api);
  const filename = api.filePath(values, config);
  assert.equal(filename, 'Chrome/X/example.jpg');
  await api.saveFile(new Blob(['photo']), filename, config, null);
  assert.equal(api.downloads[0].name, 'Chrome/X/example.jpg');
});

test('an empty browser template saves directly to the browser download directory', () => {
  const api = load();
  assert.equal(api.filePath(values, settings(api, { folder: '' })), 'example.jpg');
});

test('template values cannot introduce extra directory levels', () => {
  const api = load();
  assert.equal(api.filePath({ ...values, handle: 'a/b\\c' }, settings(api, { folder: 'X/%handle%' })),
    'X/a_b_c/example.jpg');
});

test('manual destination ignores the old Chrome template and writes into the selected folder', async () => {
  const api = load();
  const writes = [];
  const handle = {
    name: 'X',
    getDirectoryHandle() { assert.fail('must not recreate Chrome/X under the selected folder'); },
    async getFileHandle(name, options) {
      if (!options?.create) throw Object.assign(new Error(), { name: 'NotFoundError' });
      return { async createWritable() { return {
        async write(blob) { writes.push({ name, text: await blob.text() }); },
        async close() {},
      }; } };
    },
  };
  const config = settings(api, { destination: 'directory', saveAs: true });
  const filename = api.filePath(values, config);
  assert.equal(filename, 'example.jpg');
  const result = await api.saveFile(new Blob(['photo']), filename, config, handle);
  await api.saveFile(new Blob(['metadata']), filename + '.json', config, handle);
  assert.equal(result.path, 'example.jpg');
  assert.deepEqual(writes.map(entry => entry.name), ['example.jpg', 'example.jpg.json']);
  assert.equal(writes[0].text, 'photo');
  assert.equal(api.downloads.length, 0);
});

test('all sites use the selected folder directly, including default nonempty templates', () => {
  for (const host of ['x.com', 'www.bilibili.com', 'www.xiaohongshu.com', 'weibo.com', 'www.pixiv.net', 'discord.com']) {
    const api = load(host);
    const config = settings(api, { destination: 'directory', folder: api.defaults.folder });
    assert.equal(api.filePath(values, config), 'example.jpg');
  }
});

test('switching back to browser mode preserves the Chrome template', () => {
  const api = load();
  const config = settings(api, { destination: 'directory' });
  assert.equal(api.filePath(values, config), 'example.jpg');
  assert.equal(api.filePath(values, { ...config, destination: 'browser' }), 'Chrome/X/example.jpg');
});

test('browser subfolders report unsupported Tampermonkey mode instead of flattening paths', async () => {
  const api = load('x.com', 'native');
  const config = settings(api);
  await assert.rejects(api.saveFile(new Blob(['photo']), api.filePath(values, config), config, null),
    /浏览器 API/);
});

test('browser download errors show the extension and the local folder option', async () => {
  const api = load('www.pixiv.net', 'browser', {
    GM_download: request => request.onerror({ error: 'not_whitelisted' }),
  });
  const config = { ...api.defaults, destination: 'browser' };
  await assert.rejects(api.saveFile(new Blob(['ebook']), 'Pixiv/novel.epub', config, null),
    /拦截了 \.epub 文件.*文件扩展名白名单.*添加 \.epub.*手动选择本地文件夹/);
});

const biliId = '1234567890123456789';
const biliPhotos = Array.from({ length: 9 }, (_, i) => ({ src: 'http://i0.hdslb.com/bfs/new_dyn/p' + i + '.png' }));
const biliOriginals = biliPhotos.map(pic => pic.src.replace('http:', 'https:'));
const biliForward = {
  id_str: biliId, type: 'DYNAMIC_TYPE_FORWARD',
  modules: {
    module_author: { mid: 1234, name: 'Artist', pub_ts: 1700000000 },
    module_dynamic: { desc: { text: '正文 查看图片(9)', rich_text_nodes: [
      { type: 'RICH_TEXT_NODE_TYPE_EMOJI', emoji: { icon_url: 'https://i0.hdslb.com/bfs/emoji/smile.png' } },
      { type: 'RICH_TEXT_NODE_TYPE_VIEW_PICTURE', rid: biliId, pics: biliPhotos },
    ] } },
  },
  orig: { id_str: '1234567890123456788', modules: {
    module_author: { mid: 5678, name: 'Video' },
    module_dynamic: { major: { archive: { cover: 'https://i0.hdslb.com/bfs/archive/cover.png' } } },
  } },
};

test('Bilibili extracts linked pictures from the repost, excluding emoji and the original video cover', () => {
  const api = load('t.bilibili.com');
  const post = api.biliPost(biliForward);
  assert.equal(post.author, 'Artist');
  assert.equal(post.id, biliId);
  assert.deepEqual(Array.from(post.media, item => item.source.url), biliOriginals);
  assert.equal(post.original.media.length, 0);
  const opus = api.biliPost({ id_str: biliId, modules: [
    { module_author: biliForward.modules.module_author },
    { module_content: { paragraphs: [{ text: { nodes: [{ rich: biliForward.modules.module_dynamic.desc.rich_text_nodes[1] }] } },
      { pic: { pics: [biliPhotos[0]] } }] } },
  ] });
  assert.deepEqual(Array.from(opus.media, item => item.source.url), biliOriginals);
});

function biliDom(t, html, url = 'https://space.bilibili.com/1234/dynamic', config = {}) {
  try { require.resolve('jsdom'); }
  catch { t.skip('Install jsdom to run the Bilibili DOM regression test'); return; }
  const { JSDOM } = require('jsdom');
  const { window } = new JSDOM(html, { url });
  t.after(() => window.close());
  const { document, location } = window;
  const requests = [];
  const api = load(location.hostname, 'browser', {
    window, unsafeWindow: window, document, location, MutationObserver: window.MutationObserver,
    getComputedStyle: window.getComputedStyle.bind(window),
    GM_registerMenuCommand() {}, GM_addValueChangeListener() {}, GM_getTab() {},
    requestAnimationFrame: callback => { callback(); },
    ...siteStorage({ feedback: false, metadataMode: 'off', filename: '%author%_%postid%_%index%of%total%.%ext%', ...config }),
    GM_xmlhttpRequest: req => {
      requests.push(req.url);
      const response = req.responseType === 'json' ? { code: 0, data: biliPhotos } :
        new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)]);
      req.onload({ status: 200, response });
    },
  }, true);
  api.scheduleScan();
  return { ...api, document, requests };
}

const biliVideo = 'https://www.bilibili.com/video/BV1test12345/';
function biliComponent(parent, name, html = '') {
  const host = parent.ownerDocument.createElement(name);
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = html;
  parent.append(host);
  return root;
}

function biliComment(parent, id, author, images, reply = false) {
  const root = biliComponent(parent, reply ? 'bili-comment-reply-renderer' : 'bili-comment-renderer',
    '<a id="user-avatar"><img src="//i0.hdslb.com/bfs/face/avatar.jpg"></a>');
  const data = { rpid_str: id, mid_str: '8899', ctime: 1767225600, member: { uname: author },
    content: { message: 'Comment ' + id, pictures: images.map(img_src => ({ img_src })),
      emote: { smile: { url: '//i0.hdslb.com/bfs/emote/smile.png' } } } };
  root.host.data = data;
  biliComponent(root, 'bili-rich-text', '<p id="contents">Comment <img src="//i0.hdslb.com/bfs/emote/smile.png"></p>');
  const actions = biliComponent(root, 'bili-comment-action-buttons-renderer',
    '<div id="like"><button>赞</button></div><div id="reply"><button>回复</button></div><div id="more"></div>');
  actions.host.data = data;
  return { root, actions, data };
}

test('Bilibili downloads only the selected comment, preserving its order, author and reply permalink', async t => {
  const api = biliDom(t, '', biliVideo + '?p=2&spm_id_from=tracking#other', { metadataMode: 'json' });
  if (!api) return;
  const { document, requests, downloads } = api;
  const list = biliComponent(document.body, 'bili-comments');
  const thread = biliComponent(list, 'bili-comment-thread-renderer');
  const id = '1234567890123456789';
  const main = biliComment(thread, id, 'Artist', [biliPhotos[0].src, biliPhotos[1].src, biliPhotos[0].src,
    'https://i0.hdslb.com.invalid/bfs/new_dyn/unrelated.jpg']);
  const pictures = biliComponent(main.root, 'bili-comment-pictures-renderer',
    '<img src="//i2.hdslb.com/bfs/new_dyn/p0.png@176w_176h.webp"><img src="//i2.hdslb.com/bfs/new_dyn/p1.png@176w_176h.webp">');
  const replies = biliComponent(thread, 'bili-comment-replies-renderer');
  const plain = biliComment(replies, '22', 'Plain', [], true);
  api.scheduleScan();
  api.scheduleScan();
  assert.equal(plain.actions.querySelector('button.xmd-native'), null);
  assert.equal(main.actions.querySelectorAll('.xmd-bili-comment').length, 1);
  assert.equal(requests.length, 0);
  main.actions.querySelector('.xmd-bili-comment').click();
  await api.idle();
  assert.deepEqual(requests, biliOriginals.slice(0, 2));
  assert.equal(downloads[0].name, 'Bilibili/Artist_' + id + '_1of2.png');
  const meta = JSON.parse(await downloads[1].url.text());
  assert.equal(meta.description, 'Comment ' + id);
  assert.equal(meta.source, biliVideo + '?p=2#reply' + id);
  assert.equal(meta.created, '2026-01-01T00:00:00.000Z');
  assert.equal(meta.author_id, '8899');
  assert.equal(meta.identifier, id);

  // Expanding replies only changes the nested shadow tree. The document observer cannot see it.
  const child = biliComment(replies, '33', 'Reply', [biliPhotos[2].src], true);
  await new Promise(resolve => setImmediate(resolve));
  child.actions.querySelector('.xmd-bili-comment').click();
  await api.idle();
  assert.deepEqual(requests.slice(2), [biliOriginals[2]]);
  assert.equal(downloads[4].name, 'Bilibili/Reply_33_1of1.png');
  assert.equal(JSON.parse(await downloads[5].url.text()).source, biliVideo + '?p=2#reply33');
  main.data.content.pictures = [];
  pictures.host.remove();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(main.actions.querySelector('.xmd-bili-comment'), null);
});

test('Bilibili resolves native comment thumbnails and keeps the clicked album in the shared viewer', async t => {
  const api = biliDom(t, '', biliVideo);
  if (!api) return;
  const { document, requests, downloads } = api;
  const list = biliComponent(document.body, 'bili-comments');
  const thread = biliComponent(list, 'bili-comment-thread-renderer');
  const first = biliComment(thread, '44', 'First', []);
  const pictures = biliComponent(first.root, 'bili-comment-pictures-renderer');
  delete first.data.content.pictures;
  const other = biliComponent(list, 'bili-comment-thread-renderer');
  biliComment(other, '55', 'Other', [biliOriginals[1], biliOriginals[2]]);
  api.scheduleScan();
  pictures.innerHTML = '<img src="' + biliOriginals[0] + '@176w_176h.webp">' +
    '<img src="' + biliOriginals[1] + '@176w_176h.webp"><img src="//i0.hdslb.com/bfs/face/badge.jpg">';
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(first.actions.querySelector('.xmd-bili-comment'));
  pictures.querySelector('img').click();
  document.body.insertAdjacentHTML('beforeend', '<div class="pswp pswp--open">' +
    '<div class="pswp__top-bar"><button class="pswp__button--zoom"></button></div>' +
    '<div class="pswp__item" aria-hidden="true"><img class="pswp__img" src="' + biliOriginals[2] + '"></div>' +
    '<div class="pswp__item" aria-hidden="false"><img class="pswp__img" src="' + biliOriginals[1] + '"></div></div>');
  api.scheduleScan();
  document.querySelector('.xmd-bili-all').click();
  await api.idle();
  assert.deepEqual(requests, biliOriginals.slice(0, 2));
  assert.equal(downloads[1].name, 'Bilibili/First_44_2of2.png');
  document.querySelector('[aria-hidden="false"] img').src = 'https://i0.hdslb.com/bfs/archive/cover.jpg';
  api.scheduleScan();
  assert.equal(document.querySelector('.xmd-bili-all'), null);
});

test('Bilibili discovers comments under an unfamiliar display extension and handles a reused toolbar', async t => {
  const api = biliDom(t, '', 'https://t.bilibili.com/', { metadataMode: 'json', original: false });
  if (!api) return;
  const { document, downloads, requests } = api;
  const wrapper = biliComponent(document.body, 'custom-layout', '<div class="bili-dyn-item" data-dyn-id="' + biliId + '"></div>');
  const comments = biliComponent(wrapper.querySelector('.bili-dyn-item'), 'bili-comments');
  const thread = biliComponent(comments, 'bili-comment-thread-renderer');
  const { root, actions } = biliComment(thread, '101', 'First', [biliOriginals[0]]);
  const album = biliComponent(root, 'bili-comment-pictures-renderer', '<img src="' + biliOriginals[0] + '@88w.webp">');
  album.querySelector('img').dispatchEvent(new document.defaultView.Event('pointerover', { bubbles: true, composed: true }));
  const button = actions.querySelector('.xmd-bili-comment');
  assert.ok(button);
  assert.equal(requests.length, 0);
  root.host.data = { rpid_str: '202', member: { uname: 'Second' }, content: { pictures: [{ img_src: biliOriginals[1] }] } };
  const preview = 'https://i1.hdslb.com/bfs/new_dyn/p1.png@176w.webp';
  album.querySelector('img').src = preview;
  button.click();
  await api.idle();
  assert.deepEqual(requests, [preview]);
  assert.equal(downloads[0].name, 'Bilibili/Second_202_1of1.png');
  assert.equal(JSON.parse(await downloads[1].url.text()).source, 'https://www.bilibili.com/opus/' + biliId + '#reply202');
  assert.equal(actions.querySelectorAll('.xmd-bili-comment').length, 1);
});

const biliLink = '<span class="bili-rich-text-viewpic" data-module="desc" data-type="viewpic" data-oid="' +
  biliId + '">查看图片(9)</span>';
const biliCard = content => '<div class="bili-dyn-item"><span class="bili-dyn-title__text">Artist</span>' +
  '<div class="bili-dyn-content__forw__desc"><div class="bili-rich-text">' + content + '</div></div>' +
  '<div class="bili-dyn-content__orig"><img src="https://i0.hdslb.com/bfs/archive/cover.png"></div>' +
  '<div class="bili-dyn-item__footer"><div class="bili-dyn-item__action"><div class="bili-dyn-action like"></div></div></div></div>';

test('Bilibili downloads the nine linked originals directly from the feed without opening a viewer', async t => {
  const api = biliDom(t, biliCard(biliLink) + biliCard('查看图片(9)') +
    biliCard('<div class="bili-dyn-item__interaction">' + biliLink + '</div>') + biliCard(
    '<div class="bili-album__preview"><img src="https://i1.hdslb.com/bfs/new_dyn/other.jpg@100w.webp"></div>'));
  if (!api) return;
  const { document, requests, downloads } = api;
  const link = document.querySelector('[data-type="viewpic"]');
  link.dataset.pics = JSON.stringify([...biliPhotos, null, { src: biliPhotos[0].src + '@40w.webp' },
    { src: 'https://i0.hdslb.com.invalid/bfs/new_dyn/fake.png' }, { src: 'https://i0.hdslb.com/unrelated/file.png' }]);
  const buttons = document.querySelectorAll('.xmd-bili-feed');
  assert.equal(buttons.length, 2);
  assert.equal(requests.length, 0);
  buttons[0].click();
  await api.idle();
  assert.deepEqual(requests, biliOriginals);
  assert.deepEqual(downloads.map(d => d.name), biliPhotos.map((_, i) =>
    'Bilibili/Artist_' + biliId + '_' + (i + 1) + 'of9.png'));
  link.remove();
  api.scheduleScan();
  assert.equal(document.querySelectorAll('.xmd-bili-slot').length, 1);
  buttons[1].click();
  await api.idle();
  assert.equal(requests.at(-1), 'https://i1.hdslb.com/bfs/new_dyn/other.jpg');
});

test('Bilibili uses the detail sidebar and resolves the active PhotoSwipe album again after navigation', async t => {
  const api = biliDom(t, '<div class="content"><div class="card">' + biliCard(biliLink) + '</div>' +
    '<div class="side-toolbar__box"><div class="side-toolbar__action comment"></div></div></div>' +
    '<div class="pswp pswp--open"><div class="pswp__top-bar"><button class="pswp__button--zoom"></button>' +
    '<button class="pswp__button--close"></button></div>' +
    '<div class="pswp__item" aria-hidden="true"><img class="pswp__img" src="' + biliOriginals[0] + '"></div>' +
    '<div class="pswp__item" aria-hidden="false"><img class="pswp__img" src="' + biliOriginals[3] + '"></div></div>',
    'https://t.bilibili.com/' + biliId);
  if (!api) return;
  const { document, requests } = api;
  const link = document.querySelector('[data-type="viewpic"]');
  link.dataset.pics = 'malformed';
  api.captureOther({ data: { item: biliForward } });
  const sidebar = document.querySelector('.side-toolbar__box .xmd-bili-detail');
  const viewer = document.querySelector('.pswp__top-bar .xmd-bili-all');
  assert.equal(viewer.textContent, '下载全部');
  for (const button of [sidebar, viewer]) {
    requests.length = 0;
    button.click();
    await api.idle();
    assert.deepEqual(requests, biliOriginals);
  }
  const active = document.querySelector('.pswp__item[aria-hidden="false"] img');
  active.src = 'https://i0.hdslb.com/bfs/new_dyn/another.png';
  api.scheduleScan();
  assert.equal(document.querySelector('.xmd-bili-all'), null);
  link.dataset.pics = JSON.stringify([{ src: active.src }]);
  link.dataset.oid = '1234567890123456787';
  api.scheduleScan();
  requests.length = 0;
  document.querySelector('.xmd-bili-all').click();
  await api.idle();
  assert.deepEqual(requests, [active.src]);
});

test('Bilibili requests pictures only on click when the link has just an ID', async t => {
  const api = biliDom(t, biliCard(biliLink));
  if (!api) return;
  assert.deepEqual(api.requests, []);
  api.document.querySelector('.xmd-bili-feed').click();
  await api.idle();
  assert.deepEqual(api.requests, ['https://api.bilibili.com/x/polymer/web-dynamic/v1/detail/pic?id=' + biliId,
    ...biliOriginals]);
});

test('Bilibili reuses the viewer response for an ID-only link without confusing neighboring posts', async t => {
  const api = biliDom(t, biliCard(biliLink) + '<div class="pswp pswp--open">' +
    '<div class="pswp__top-bar"><div class="pswp__preloader"></div></div>' +
    '<div class="pswp__item" aria-hidden="false"><img class="pswp__img" src="' + biliOriginals[2] + '"></div></div>');
  if (!api) return;
  const { document, requests } = api;
  const data = { code: 0, data: biliPhotos };
  api.captureOther(data, 'https://api.bilibili.com/x/polymer/web-dynamic/v1/other?id=' + biliId);
  assert.equal(document.querySelector('.xmd-bili-all'), null);
  api.captureOther(data, 'https://api.bilibili.com/x/polymer/web-dynamic/v1/detail/pic?id=' + biliId);
  document.querySelector('.xmd-bili-all').click();
  await api.idle();
  assert.deepEqual(requests, biliOriginals);
  assert.equal(api.downloads[0].name, 'Bilibili/Artist_' + biliId + '_1of9.png');
  requests.length = 0;
  document.querySelector('.xmd-bili-feed').click();
  await api.idle();
  assert.deepEqual(requests, biliOriginals);
  assert.equal(api.downloads.at(-1).name, 'Bilibili/Artist_' + biliId + '_9of9.png');
});

test('Bilibili reports login and missing-picture errors instead of saving a video thumbnail', async () => {
  for (const [response, message] of [[{ code: -101 }, /登录/], [{ code: 0, data: [] }, /未取得/]]) {
    const api = load('t.bilibili.com', 'browser', {
      GM_xmlhttpRequest: request => request.onload({ status: 200, response }),
    });
    await assert.rejects(api.resolveBili([{ pictureId: biliId, media: [] }], []), message);
    assert.equal(api.downloads.length, 0);
  }
});

test('Bilibili uses the X filename structure and updates the stored old default', () => {
  const oldTemplate = '%date%_%author%_%postid%_%postname%_%type%-%assetindex%.%ext%';
  const stored = { filename: oldTemplate };
  const api = load('space.bilibili.com', 'browser', siteStorage(stored));
  const item = { kind: 'photo' };
  const post = { platform: 'bili', id: '123', author: '1lch2', time: '2026-11-21T03:00:00.000Z',
    text: '动态正文', media: [item, { kind: 'photo' }] };
  const config = { ...api.options(), timezone: 'utc' };
  const context = api.contextFor(post, post, 0, item, { url: 'https://i0.hdslb.com/bfs/photo.png', ext: 'png' }, 0, config);
  assert.equal(api.filePath(context, config), 'Bilibili/2026-11-21_1lch2_123_photo-1of2.png');
  stored.filename = '%postid%_%authorid%.%ext%';
  assert.equal(api.options().filename, stored.filename);
  stored.filename = oldTemplate;
  stored.filenameTemplateVersion = 1;
  assert.equal(api.options().filename, oldTemplate);
});

test('download continues after folder selection and reuses the folder after reopening the page', async () => {
  const overrides = {
    indexedDB: directoryDatabase(),
    GM_xmlhttpRequest: details => details.onload({ status: 200, response: new Blob([Uint8Array.of(255, 216)]) }),
  };
  const api = load('space.bilibili.com', 'browser', overrides);
  const writes = [];
  let pickCount = 0;
  let permissionCount = 0;
  api.window.showDirectoryPicker = async () => {
    if (++pickCount === 1) throw Object.assign(new Error(), { name: 'AbortError' });
    return {
      queryPermission: async () => 'prompt',
      requestPermission: async () => { permissionCount++; return 'granted'; },
      getFileHandle: async name => ({ createWritable: async () => ({
        write: async () => { writes.push(name); }, close: async () => {},
      }) }),
    };
  };
  const config = settings(api, { destination: 'directory', conflict: 'overwrite', metadataMode: 'off', feedback: false });
  const post = { platform: 'bili', id: '123', text: '', media: [
    { kind: 'photo', source: { url: 'https://i0.hdslb.com/bfs/photo.jpg', ext: 'jpg' } },
  ] };
  const button = { setAttribute() {}, removeAttribute() {} };
  const download = instance => instance.enqueueDownload(post.id, button, config, () => ({ posts: [post], warnings: [] }));
  download(api);
  await api.idle();
  assert.deepEqual(writes, []);
  assert.equal(button.disabled, false);
  download(api);
  await api.idle();
  assert.equal(pickCount, 2);
  assert.deepEqual(writes, ['example.jpg']);
  assert.deepEqual(api.downloads, []);
  assert.equal(button.disabled, false);

  const reopened = load('space.bilibili.com', 'browser', overrides);
  download(reopened);
  await reopened.idle();
  assert.equal(permissionCount, 1);
  assert.deepEqual(writes, ['example.jpg', 'example.jpg']);
  assert.deepEqual(reopened.downloads, []);
  assert.equal(button.disabled, false);
});

test('a standalone Bilibili download only resumes once for the requested post', () => {
  const id = '1273055540937752600';
  const token = '82d35fa3-10b2-4d1b-8d97-c5307a047291';
  const key = 'bili-download-request:' + token;
  const records = new Map([[key, { id, expires: Date.now() + 60_000 }]]);
  const open = postId => load('www.bilibili.com', 'browser', {
    location: new URL('https://www.bilibili.com/opus/' + postId + '#xmd-download=' + token),
    history: { replaceState() {} },
    GM_getValue: (name, fallback) => records.get(name) ?? fallback,
    GM_deleteValue: name => records.delete(name),
  });

  assert.equal(open('1273055540937752601').takeBiliDownload(), '');
  assert.equal(open(id).takeBiliDownload(), id);
  assert.equal(open(id).takeBiliDownload(), '');
  records.set(key, { id, expires: Date.now() - 1000 });
  assert.equal(open(id).takeBiliDownload(), '');
});

test('Weibo sends its site referrer for original images and preview fallbacks', async () => {
  const original = 'https://wx1.sinaimg.cn/large/photo1.jpg';
  const preview = 'https://wx1.sinaimg.cn/bmiddle/photo1.jpg';
  for (const [host, useOriginal, expected] of [
    ['weibo.com', true, [original]],
    ['www.weibo.com', false, [preview]],
    ['s.weibo.com', true, [original, preview]],
  ]) {
    const requests = [];
    const api = load(host, 'browser', {
      GM_xmlhttpRequest: details => {
        requests.push(details);
        if (requests.length < expected.length) return details.onload({ status: 403 });
        details.onload({ status: 200, response: new Blob([Uint8Array.of(255, 216, 255, 217)]) });
      },
    });
    const post = api.weiboPost({ user: { idstr: '10' }, mblogid: 'Ab9',
      pic_infos: { photo1: { bmiddle: { url: preview }, largest: { url: original } } } });
    const config = { ...api.options(), original: useOriginal, metadataMode: 'off' };
    await api.saveMedia({ post, item: post.media[0], layer: 0, position: 0 }, post, config, null, new Set());
    assert.deepEqual(requests.map(request => request.url), expected);
    for (const request of requests) {
      assert.equal(request.headers?.Referer, 'https://weibo.com/');
      assert.equal(request.anonymous, true);
    }
    assert.equal(api.downloads.length, 1);
    assert.equal(api.downloads[0].url.type, 'image/jpeg');
  }
});

test('Weibo mixed posts retain original images and video choices without duplicating the forwarded video', async () => {
  const api = load('weibo.com');
  const picture = { pic_id: 'photo1', bmiddle: { url: 'https://wx1.sinaimg.cn/bmiddle/photo1.jpg' } };
  const video = { object_id: '123:456', media_info: { playback_list: [720, 1080].map(height => ({
    play_info: { mime: 'video/mp4', url: 'https://f.video.weibocdn.com/' + height + '.mp4',
      width: height === 720 ? 1280 : 1920, height, bitrate: height * 1000 },
  })) } };
  const post = api.weiboPost({ user: { idstr: '20' }, mblogid: 'outer', page_info: video, retweeted_status: {
    user: { idstr: '10', screen_name: 'Writer' }, mblogid: 'inner', pic_infos: { photo1: picture },
    mix_media_info: { items: [{ type: 'pic', data: picture }, { type: 'video', data: video }] },
  } });
  const config = { ...api.options(), lookup: false, quoteDepth: 1 };
  const { posts } = await api.resolveWeibo(post, config);
  assert.equal(posts.length, 2);
  assert.equal(posts[0].media.length, 0);
  const [photo, movie] = posts[1].media;
  assert.equal(posts[1].media.length, 2);
  assert.equal(photo.source.url, 'https://wx1.sinaimg.cn/large/photo1.jpg');
  assert.match(api.videoSource(movie, 'best').url, /1080\.mp4$/);
  assert.match(api.videoSource(movie, '720').url, /720\.mp4$/);
  assert.equal((await api.resolveWeibo(post, { ...config, quoteDepth: 0 })).posts.length, 1);
  assert.equal(api.cleanLink('https://www.weibo.com/10/inner?from=share').href, posts[1].url);
  assert.equal(api.cleanLink('https://video.weibo.com/show?fid=123:456&from=share').href,
    'https://weibo.com/tv/show/123:456');
});

test('Bilibili embedded downloads use the parent tab or fall back to a single-use detail URL', () => {
  const tab = { xmdBiliRequest: 'bili-tab-request:current' };
  const records = new Map();
  const api = load('t.bilibili.com', 'browser', {
    GM_getTab: callback => callback(tab),
    GM_setValue: (key, value) => records.set(key, value),
    GM_getValue: (key, fallback) => key === 'settings-v1:bili' ? { destination: 'directory' } : fallback,
    setTimeout: () => {},
  });
  const id = '1273055540937752600';
  const request = { type: 'download', posts: [{ id, platform: 'bili' }] };
  api.requestBiliTab(request);
  assert.equal(records.get(tab.xmdBiliRequest), request);
  delete tab.xmdBiliRequest;
  let target;
  api.window.open = url => { target = new URL(url); };
  api.requestBiliTab(request);
  assert.equal(target.origin + target.pathname, 'https://www.bilibili.com/opus/' + id);
  assert.match(target.hash, /^#xmd-download=[a-f0-9-]{36}$/);
  assert.equal(records.get('bili-download-request:' + target.hash.split('=')[1]).id, id);
  const url = 'https://www.bilibili.com/opus/' + id + '#reply111222333444';
  api.requestBiliTab({ type: 'download', posts: [{ id: '111222333444', platform: 'bili', url }] });
  assert.equal(target.href, url);
});

test('WebDAV is opt-in, keeps credentials out of media and mirrors the local file only after saving', async () => {
  const storage = {
    'settings-v1:bili': { folder: 'Chrome/%platform%', filename: '%postid%.%ext%', remoteFolder: 'Mirror/%platform%',
      metadataMode: 'off', feedback: false },
    'webdav-device-v1': 'TestPC',
    'webdav-settings-v1': { endpoint: 'https://media.invalid/dav/', username: 'test', password: 'fixture-only' },
  };
  const requests = [];
  const events = [];
  const api = load('www.bilibili.com', 'browser', {
    GM_getValue: (key, fallback) => storage[key] ?? fallback,
    GM_download: details => { events.push(details.name); details.onload(); },
    GM_xmlhttpRequest: details => {
      requests.push(details);
      events.push(details.method);
      if (details.method === 'GET') details.onload({ status: 200, response: new Blob([Uint8Array.of(255, 216)]) });
      else details.onload({ status: 201 });
    },
  });
  const post = { platform: 'bili', id: '123', text: '', media: [
    { kind: 'photo', source: { url: 'https://i0.hdslb.com/bfs/photo.jpg', ext: 'jpg' } },
  ] };
  const download = async () => {
    api.enqueueDownload(post.id, null, api.options(), () => ({ posts: [post], warnings: [] }));
    await api.idle();
    await api.uploaded();
  };
  await download();
  assert.deepEqual(events, ['GET', 'Bilibili/TestPC_123.jpg']);
  assert.equal(requests[0].headers?.Authorization, undefined);
  events.length = requests.length = 0;
  storage['webdav-background-v1'] = true;
  storage['settings-v1:bili'].filename = '%postid%_%DEVICE%.%ext%';
  await download();
  assert.deepEqual(events, ['GET', 'Bilibili/123_TestPC.jpg', 'MKCOL', 'MKCOL', 'PUT', 'MOVE', 'PUT', 'MOVE']);
  const [get, ...uploads] = requests;
  assert.equal(get.headers?.Authorization, undefined);
  for (const upload of uploads) {
    assert.equal(new URL(upload.url).origin, 'https://media.invalid');
    assert.equal(upload.redirect, 'error');
    assert.equal(upload.headers.Authorization, 'Basic ' + btoa('test:fixture-only'));
  }
  const paths = uploads.filter(req => req.method === 'MOVE').map(req => decodeURI(new URL(req.headers.Destination).pathname));
  assert.deepEqual(paths, ['/dav/Mirror/B 站/123_TestPC.jpg', '/dav/Mirror/B 站/123_TestPC.jpg.json']);
  assert.deepEqual(JSON.parse(await uploads.at(-2).data.text()), { filename: '123_TestPC.jpg', device_name: 'TestPC' });
});

const samplePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const sampleWebp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');

function jpegPacket(xml) {
  const data = Buffer.from('http://ns.adobe.com/xap/1.0/\0' + xml);
  const size = data.length + 2;
  return Buffer.concat([Buffer.from([255, 216, 255, 225, size >> 8, size & 255]), data, Buffer.from([255, 217])]);
}

function metadataDom(t) {
  try { require.resolve('jsdom'); }
  catch { t.skip('Install jsdom to test embedded image metadata'); return; }
  const dom = new (require('jsdom').JSDOM)('');
  t.after(() => dom.window.close());
  return dom.window;
}

async function uploadFixture(dom, bytes, { host = 'www.xiaohongshu.com', platform = 'xhs', mode = 'auto',
  mirror = false, conflict = false, video = false, novel = false, xSettings } = {}) {
  const uploaded = [];
  const folders = [];
  const paths = [];
  let staged;
  const storage = { 'webdav-device-v1': 'TestPC', 'webdav-settings-v1': { endpoint: 'https://media.invalid/dav/' } };
  if (xSettings) storage['settings-v1'] = xSettings;
  const api = load(host, 'browser', {
    DOMParser: dom.DOMParser, XMLSerializer: dom.XMLSerializer,
    GM_getValue: (key, fallback) => storage[key] ?? fallback,
    GM_xmlhttpRequest(req) {
      if (req.method === 'GET') return req.onload({ status: 200, response: new Blob([bytes]) });
      if (req.method === 'MKCOL') folders.push(new URL(req.url).pathname);
      if (req.method === 'PUT') staged = req.data;
      if (req.method === 'MOVE' && conflict) {
        conflict = false;
        return req.onload({ status: 412 });
      }
      if (req.method === 'MOVE') {
        uploaded.push(staged);
        paths.push(new URL(req.headers.Destination).pathname);
      }
      req.onload({ status: 201 });
    },
  });
  const config = { ...api.options(), metadataMode: mode, filename: '%postid%.%ext%', feedback: false,
    destination: mirror ? 'browser' : 'remote', backgroundUpload: mirror, novelFormat: 'txt', videoJson: video };
  const source = { url: 'https://i0.hdslb.com/demo.jpg', ext: 'jpg' };
  const item = video ? { kind: 'video', variants: [{ url: 'https://video.twimg.com/demo.mp4' }] }
    : novel ? { kind: 'novel' } : { kind: 'photo', source };
  const post = { platform, id: '123', title: '笔记', text: 'A & B', textComplete: true, author: '作者',
    url: 'https://' + host + '/123', media: [item], tags: [],
    novel: { content: 'Text', coverUrl: 'https://i.pximg.net/cover.png' } };
  if (mirror) {
    api.enqueueDownload(post.id, null, config, () => ({ posts: [post], warnings: [] }));
    await api.idle();
    await api.uploaded();
  } else {
    config.remote = api.configuredWebdav();
    await api.saveMedia({ post, item, layer: 0, position: 0 }, post, config, null, new Set());
  }
  return { uploaded, local: api.downloads.map(file => file.url), folders, paths };
}

test('X saves photos directly under X with embedded metadata and keeps video JSON alongside the MP4', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  for (const mirror of [false, true]) {
    const options = { host: 'x.com', platform: 'x', mirror };
    const photo = await uploadFixture(dom, samplePng, options);
    assert.deepEqual(photo.folders, ['/dav/X/']);
    assert.deepEqual(photo.paths, ['/dav/X/TestPC_123.png']);
    assert.deepEqual(photo.local, mirror ? photo.uploaded : []);
    assert.match(await photo.uploaded[0].text(), /source_post_id[^>]*>123</);
    const video = await uploadFixture(dom, Buffer.from('video'), { ...options, video: true });
    assert.deepEqual(video.paths, ['/dav/X/TestPC_123.mp4', '/dav/X/TestPC_123.mp4.json']);
    assert.equal(JSON.parse(await video.uploaded[1].text()).media_type, 'video');
  }
});

test('X does not add a WebDAV receipt when photo fields are customized or disabled', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  const options = { host: 'x.com', platform: 'x', xSettings: { metadata: { creator: '%author%' } } };
  for (const mode of ['auto', 'off', 'both', 'json']) {
    const { paths } = await uploadFixture(dom, samplePng, { ...options, mode });
    const photo = '/dav/X/TestPC_123.png';
    assert.deepEqual(paths, ['auto', 'off'].includes(mode) ? [photo] : [photo, photo + '.json']);
  }
});

test('all six sites embed device and filename once for WebDAV images, including mirrored downloads', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  const packet = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" xmlns:art="urn:test" art:Original="kept"/>' +
    '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>\0';
  for (const [host, platform, bytes, ext, mirror] of [
    ['www.xiaohongshu.com', 'xhs', jpegPacket(packet), 'jpg', true],
    ['www.bilibili.com', 'bili', samplePng, 'png', false],
    ['x.com', 'x', sampleWebp, 'webp', true],
    ['weibo.com', 'weibo', samplePng, 'png', true],
    ['www.pixiv.net', 'pixiv', samplePng, 'png', false],
    ['discord.com', 'discord', sampleWebp, 'webp', false],
  ]) {
    const { uploaded, local } = await uploadFixture(dom, bytes, { host, platform, mirror });
    assert.equal(uploaded.length, 1, host);
    assert.deepEqual(local, mirror ? uploaded : []);
    const data = Buffer.from(await uploaded[0].arrayBuffer());
    const start = data.indexOf('<x:xmpmeta');
    assert.ok(start > 0, host);
    const xml = data.toString('utf8', start, data.indexOf('</x:xmpmeta>') + 12);
    const doc = new dom.DOMParser().parseFromString(xml, 'application/xml');
    const ns = 'urn:local:x-media-downloader:' + (platform === 'pixiv' ? 'pixiv:' : '') + '1.0';
    const get = key => doc.getElementsByTagNameNS(ns, key)[0]?.textContent;
    assert.equal(get('device_name'), 'TestPC');
    assert.equal(get('filename'), 'TestPC_123.' + ext);
    assert.equal(get('description'), 'A & B');
    if (ext === 'jpg') assert.match(xml, /Original="kept"/);
    if (ext === 'png') assert.ok(start < data.indexOf('IDAT'));
    if (ext === 'webp') assert.equal(data.readUInt32LE(4), data.length - 8);
  }
});

test('PNG rewrites a late XMP chunk before IDAT without duplicating it or changing other chunks', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  const [first] = (await uploadFixture(dom, samplePng)).uploaded;
  const data = Buffer.from(await first.arrayBuffer());
  const start = data.indexOf('iTXt') - 4;
  const chunk = data.subarray(start, start + data.readUInt32BE(start) + 12);
  const late = Buffer.concat([samplePng.subarray(0, -12), chunk, samplePng.subarray(-12)]);
  const { uploaded } = await uploadFixture(dom, late);
  assert.equal(uploaded.length, 1);
  const output = Buffer.from(await uploaded[0].arrayBuffer());
  const end = start + output.readUInt32BE(start) + 12;
  assert.equal(output.indexOf('iTXt'), start + 4);
  assert.equal(output.lastIndexOf('iTXt'), start + 4);
  assert.deepEqual(Buffer.concat([output.subarray(0, start), output.subarray(end)]), samplePng);
});

test('WebDAV records the final filename in XMP on collision without changing the local copy', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  const { uploaded, local } = await uploadFixture(dom, samplePng, { conflict: true, mirror: true });
  assert.equal(uploaded.length, 1);
  assert.equal(local.length, 1);
  assert.match(await local[0].text(), />TestPC_123\.png</);
  const saved = await uploaded[0].text();
  assert.match(saved, />TestPC_123 \(2\)\.png</);
  assert.doesNotMatch(saved, />TestPC_123\.png</);
  assert.match(saved, />TestPC</);
});

test('WebDAV keeps explicit JSON, failed embeds and video metadata', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  for (const [bytes, options] of [
    [jpegPacket('<invalid>\0xml</invalid>'), {}], [Buffer.from('GIF89a'), {}],
    [samplePng, { mode: 'json' }], [samplePng, { mode: 'both' }], [Buffer.from('video'), { video: true }],
  ]) {
    const { uploaded } = await uploadFixture(dom, bytes, options);
    assert.equal(uploaded.length, 2);
    const metadata = JSON.parse(await uploaded[1].text());
    assert.equal(metadata.device_name, 'TestPC');
    assert.equal(metadata.description, 'A & B');
    assert.equal(metadata.media_type, options.video ? 'video' : 'photo');
    const saved = Buffer.from(await uploaded[0].arrayBuffer());
    if (options.mode === 'both') assert.ok(saved.includes('device_name'));
    else assert.deepEqual(saved, bytes);
  }
  const { uploaded } = await uploadFixture(dom, Buffer.from('GIF89a'), { conflict: true });
  assert.equal(JSON.parse(await uploaded[1].text()).filename, 'TestPC_123 (2).gif');
});

test('Pixiv TXT cover uses XMP while the book keeps its WebDAV JSON', async t => {
  const dom = metadataDom(t);
  if (!dom) return;
  for (const mirror of [true, false]) {
    const { uploaded } = await uploadFixture(dom, samplePng, { host: 'www.pixiv.net', platform: 'pixiv', novel: true, mirror });
    assert.equal(uploaded.length, 3);
    assert.match(await uploaded[0].text(), /device_name[^>]*>TestPC</);
    assert.match(await uploaded[1].text(), /TestPC_123_cover-1.png/);
    assert.equal(JSON.parse(await uploaded[2].text()).filename, 'TestPC_123.txt');
  }
});

test('Pixiv downloads all original pages with their own filenames and post tags', async () => {
  const png = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' });
  const url = 'https://i.pximg.net/img-original/';
  const pages = [0, 1].map(index => ({ urls: { original: url + '123_p' + index + '.png' } }));
  const api = load('www.pixiv.net', 'browser', {
    DOMParser: class { parseFromString(text) { return { body: { textContent: text } }; } },
    GM_xmlhttpRequest: request => {
      assert.equal(request.headers.Referer, 'https://www.pixiv.net/');
      assert.ok(pages.some(page => page.urls.original === request.url));
      request.onload({ status: 200, response: png });
    },
  });
  api.window.fetch = async path => ({ ok: true, json: async () => ({
    body: path.endsWith('/pages') ? pages : { pageCount: 2, title: 'Artwork', userName: 'Author',
      createDate: '2026-11-22T08:29:00Z', tags: { tags: [{ tag: '投稿标签' }] } },
  }) });
  const config = { ...api.defaults, destination: 'browser', timezone: 'utc', metadataMode: 'json' };
  const { posts: [post] } = await api.resolvePixiv({ id: '123', type: 'illust' }, config);
  const paths = new Set();
  for (const [position, item] of post.media.entries()) {
    await api.saveMedia({ post, item, layer: 0, position }, post, config, undefined, paths);
  }
  assert.deepEqual(api.downloads.map(file => file.name), [0, 1].flatMap(index =>
    ['.png', '.png.json'].map(suffix => 'Pixiv/2026-11-22_Author_123_photo-' + (index + 1) + 'of2' + suffix)));
  const metadata = JSON.parse(await api.downloads[1].url.text());
  assert.equal(metadata.title, 'Artwork');
  assert.equal(metadata.source, 'https://www.pixiv.net/artworks/123');
  assert.equal(metadata.tags, '投稿标签');
  assert.equal(metadata.media_name, '123_p0');
  assert.equal(api.cleanLink('https://www.pixiv.net/en/artworks/123?utm_source=share').href, metadata.source);
  assert.equal(api.cleanLink('https://www.pixiv.net/novel/show.php?id=456&utm_source=share').search, '?id=456');
});

test('Pixiv defaults to the local folder and updates only the previous default filename', () => {
  const stored = {};
  const api = load('www.pixiv.net', 'browser', siteStorage(stored));
  assert.equal(api.options().destination, 'directory');
  assert.equal(load('www.pixiv.net', 'browser', { unsafeWindow: {} }).options().destination, 'browser');
  assert.equal(api.options().folder, 'Pixiv');
  stored.destination = 'browser';
  stored.folder = 'My downloads/Pixiv';
  stored.filename = '%medianame%_%postname%.%ext%';
  assert.equal(api.options().destination, 'browser');
  assert.equal(api.options().folder, stored.folder);
  assert.equal(api.options().filename, api.defaults.filename);
  stored.filename = '%postname%_%author%.%ext%';
  assert.equal(api.options().filename, stored.filename);
});

test('Pixiv EPUB embeds both inline image types and TXT points to adjacent files', async () => {
  const png = new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: 'image/png' });
  const imagePage = id => ({ urls: { original: 'https://i.pximg.net/' + id + '.png' } });
  const novel = { title: 'A & B', userName: 'Writer', createDate: '2026-11-22T08:29:00Z',
    content: '[chapter:Opening]\nText\n[uploadedimage:9]\n[pixivimage:17-2]',
    tags: { tags: [{ tag: 'Novel tag' }] }, language: 'en', textEmbeddedImages: { 9: imagePage('upload') } };
  const api = load('www.pixiv.net', 'browser', {
    DOMParser: class { parseFromString(text) { return { body: { textContent: text } }; } },
    GM_xmlhttpRequest: request => request.onload({ status: 200, response: png }),
  });
  api.window.fetch = async path => ({ ok: true, json: async () => ({
    body: path === '/ajax/illust/17/pages' ? [imagePage('first'), imagePage('second')] : novel,
  }) });
  const config = { ...api.defaults, timezone: 'utc', metadataMode: 'json' };
  const { posts: [post] } = await api.resolvePixiv({ id: '456', type: 'novel' }, config);
  const job = { post, item: post.media[0], layer: 0, position: 0 };
  const files = new Map();
  const folder = {
    async getFileHandle(name, options) {
      if (!options?.create) throw Object.assign(new Error(), { name: 'NotFoundError' });
      return { createWritable: async () => ({ write: async blob => files.set(name, blob), close: async () => {} }) };
    },
  };
  assert.equal(config.novelFormat, 'epub');
  assert.equal((await api.saveMedia(job, post, config, folder, new Set())).warning, '');
  const filename = '2026-11-22_Writer_456_novel-1of1';
  assert.ok(files.has(filename + '.epub'));
  assert.equal(api.downloads.length, 0);
  const zip = Buffer.from(await files.get(filename + '.epub').arrayBuffer());
  const entries = new Map();
  for (let offset = 0; zip.readUInt32LE(offset) === 0x04034b50;) {
    const size = zip.readUInt32LE(offset + 18);
    const length = zip.readUInt16LE(offset + 26);
    const start = offset + 30;
    const end = start + length + zip.readUInt16LE(offset + 28);
    entries.set(zip.toString('utf8', start, start + length), zip.subarray(end, end + size));
    offset = end + size;
  }
  assert.equal(zip.readUInt16LE(8), 0);
  assert.equal(entries.keys().next().value, 'mimetype');
  assert.equal(entries.get('mimetype').toString(), 'application/epub+zip');
  assert.match(entries.get('EPUB/book.opf').toString(), /<dc:title>A &amp; B<\/dc:title>/);
  assert.match(entries.get('EPUB/story.xhtml').toString(), /src="images\/1\.png"[\s\S]+src="images\/2\.png"/);
  assert.equal(JSON.parse(entries.get('META-INF/pixiv/2.png.json')).media_url, 'https://i.pximg.net/second.png');

  assert.equal((await api.saveMedia(job, post, { ...config, destination: 'browser', novelFormat: 'txt' },
    undefined, new Set())).warning, '');
  const book = api.downloads.at(-1);
  assert.equal(book.name, 'Pixiv/' + filename + '.txt');
  assert.match(await book.url.text(), /标签：Novel tag[\s\S]+2026-11-22_Writer_456_novel-1of1_illustration-2\.png/);
  const metadata = JSON.parse(await api.downloads.at(-2).url.text());
  assert.equal(metadata.image_role, 'illustration');
  assert.equal(metadata.source, 'https://www.pixiv.net/novel/show.php?id=456');
});
