// Preloaded only in test subprocesses. Never send a request to a real site.
const album = 'https://www.xiaohongshu.com/discovery/item/album?xsec_token=a%2Bb%3D&xsec_source=app';
const image = 'https://img.xhscdn.com/date/key/path/photo!preview';
const video = {
  type: 'video', title: 'Clip',
  video: { media: { stream: {
    h264: [{ masterUrl: 'https://media.invalid/other' }],
    h265: [{ masterUrl: 'https://media.invalid/primary', backupUrls: ['https://media.invalid/backup'],
      width: 1080, height: 1920, videoDuration: 5600, qualityType: 'HD' }],
  } } },
};

function page(url, map, trailer = '') {
  const state = JSON.stringify({ note: { noteDetailMap: map } }).replace('"absent"', 'undefined');
  const response = new Response(`<script>window.__INITIAL_STATE__ = ${state};${trailer}</script>`);
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

globalThis.fetch = async (input) => {
  const url = String(input);
  if (url === album || url === 'https://xhslink.com/a/share') {
    return page(album, {
      other: { note: { noteId: 'other', type: 'normal', title: 'Wrong note' } },
      undefined: { noteInfo: {
        noteId: 'album', type: 'normal', title: 'Photo set', desc: 'code:undefined }; still text',
        unused: 'absent', tagList: [{ name: '旅行' }], interactInfo: { likedCount: '7' },
        imageList: [{ urlDefault: image }, { url: 'https://media.invalid/two' }],
      } },
    });
  }
  if (url === 'https://www.xiaohongshu.com/explore/clip?xsec_token=test') {
    return page(url, { clip: { note: video } });
  }
  if (url === 'https://www.xiaohongshu.com/explore/text?xsec_token=test') {
    return page(url, { text: { noteInfo: { type: 'normal', desc: 'Just text' } } }, 'window.other = {};');
  }
  if (url === 'https://www.xiaohongshu.com/explore/partial?xsec_token=test') {
    return page(url, { partial: { type: 'normal', title: 'Mixed', imageList: [
      { url: 'https://media.invalid/page' }, { url: 'https://media.invalid/two' },
    ] } });
  }
  if (url === 'https://media.invalid/page') {
    return new Response('<html>login</html>', { headers: { 'content-type': 'text/html' } });
  }
  if (url === 'https://ci.xiaohongshu.com/path/photo') {
    return new Response('one', { headers: { 'content-type': 'image/webp' } });
  }
  if (url === 'https://media.invalid/two') {
    return new Response('two', { headers: { 'content-type': 'image/png' } });
  }
  if (url === 'https://media.invalid/primary') return new Response(null, { status: 404 });
  if (url === 'https://media.invalid/backup') return new Response('video bytes');
  throw new Error(`Unexpected offline request: ${url}`);
};
