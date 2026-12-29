import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tools = fileURLToPath(new URL('../', import.meta.url));
const fixture = new URL('./xhs-fixture.mjs', import.meta.url).href;
const album = '分享一组图 https://xhslink.com/a/share 看看这篇笔记';
const clip = 'https://www.xiaohongshu.com/explore/clip?xsec_token=test';

function run(tool, args, input, status = 0) {
  const result = spawnSync(process.execPath, ['--import', fixture, ...args], {
    cwd: join(tools, tool), encoding: 'utf8', timeout: 15000, input,
  });
  assert.equal(result.status, status, result.error?.message ?? result.stderr);
  return result.stdout;
}

function omni(link, ...args) {
  return JSON.parse(run('omni-fetch', ['--import', 'tsx', 'fetch.ts', link, '--json', ...args]));
}

function temporaryDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'xhs downloads '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function download(t, link) {
  const dir = temporaryDir(t);
  run('xhs-fetch-mcp', ['dist/cli.js', link, '--output', dir]);
  return (name) => readFileSync(join(dir, name), 'utf8');
}

test('omni exports the requested note and preserves the redirected share URL', () => {
  const data = omni(album);
  assert.equal(data.postId, 'album');
  assert.equal(data.url, 'https://www.xiaohongshu.com/discovery/item/album?xsec_token=a%2Bb%3D&xsec_source=app');
  assert.equal(data.desc, 'code:undefined }; still text');
  assert.equal(data.likeCount, '7');
  assert.deepEqual(data.tags, ['旅行']);
  assert.deepEqual(data.media.map(item => item.url),
    ['https://ci.xiaohongshu.com/path/photo', 'https://media.invalid/two']);
});

test('the standalone CLI downloads the same album in order using actual image types', t => {
  const read = download(t, '分享 https://www.xiaohongshu.com/discovery/item/album?xsec_token=a%2Bb%3D&xsec_source=app。');
  assert.equal(read('Photo set/image_1.webp'), 'one');
  assert.equal(read('Photo set/image_2.png'), 'two');
});

test('video selection, fallback URLs and output names agree across both CLIs', t => {
  const read = download(t, clip);
  assert.equal(read('Clip/video.mp4'), 'video bytes');
  const dir = temporaryDir(t);
  const data = omni(clip, '--media', '--media-dir', dir);
  assert.equal(data.media[0].quality, 'HD');
  assert.equal(data.media[0].url, 'https://media.invalid/primary');
  assert.equal(readFileSync(join(dir, 'Clip.mp4'), 'utf8'), 'video bytes');
});

test('a text-only note is valid in omni', () => {
  const data = omni('https://www.xiaohongshu.com/explore/text?xsec_token=test');
  assert.equal(data.desc, 'Just text');
  assert.deepEqual(data.media, []);
});

test('a login page is not saved as an image and later downloads still succeed', t => {
  const dir = temporaryDir(t);
  const link = 'https://www.xiaohongshu.com/explore/partial?xsec_token=test';
  run('xhs-fetch-mcp', ['dist/cli.js', link, '--output', dir], undefined, 1);
  assert.deepEqual(readdirSync(join(dir, 'Mixed')), ['image_2.png']);
});

test('MCP still exposes fetch_xhs_image and returns video details without saving files', () => {
  const messages = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'offline-test', version: '1' } } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/call', params: { name: 'fetch_xhs_image', arguments: { content: clip } } },
  ].map(m => JSON.stringify({ jsonrpc: '2.0', ...m })).join('\n') + '\n';
  const output = run('xhs-fetch-mcp', ['dist/index.js'], messages);
  const result = output.trim().split('\n').map(line => JSON.parse(line)).find(m => m.id === 2).result;
  assert.ok(!result.isError);
  const text = result.content[0].text;
  assert.match(text, /H265, HD/);
  assert.match(text, /1080x1920/);
  assert.match(text, /Duration: 6s/);
  assert.match(text, /https:\/\/media\.invalid\/backup/);
});
