// Both omni-fetch (via tsx) and the standalone CLI/MCP (via tsc) use this source.
// Keep it independent of the MCP SDK and of generated dist/ files.
import { getRandomUserAgent } from './user-agent.js';
import type { MediaAsset } from './download.js';

export interface PostInfo {
  postId: string;
  xsecToken: string;
}

export interface VideoStream {
  url: string;
  backupUrls: string[];
  width: number;
  height: number;
  duration: number;
  codec: string;
  quality: string;
  size: number;
  format: string;
}

export interface ExtractionResult {
  images: string[];
  title: string;
  isVideo: boolean;
  video?: VideoStream;
}

interface Stream {
  masterUrl?: string;
  backupUrls?: string[];
  width?: number;
  height?: number;
  videoDuration?: number;
  duration?: number;
  qualityType?: string;
  size?: number;
  format?: string;
}

interface Note {
  type?: string;
  title?: string;
  desc?: string;
  imageList?: { urlDefault?: string; url?: string }[];
  videoList?: unknown[];
  video?: {
    image?: { firstFrameUrl?: string };
    media?: { stream?: Record<string, Stream[]> };
  };
  tagList?: { name?: string; id?: string }[];
  interactInfo?: { likedCount?: string | number; collectCount?: string | number; commentCount?: string | number };
}

export function xhsHeaders() {
  return { 'User-Agent': getRandomUserAgent(), Referer: 'https://www.xiaohongshu.com/' };
}

function postInfo(url: URL): PostInfo {
  const postId = url.pathname.match(/^\/(?:explore|discovery\/item|item|user\/profile)\/([a-z0-9]+)(?:\/|$)/i)?.[1];
  const xsecToken = url.searchParams.get('xsec_token');
  if (!/(^|\.)xiaohongshu\.com$/.test(url.hostname) || !postId || !xsecToken) {
    throw new Error('Expected a Xiaohongshu post URL with xsec_token.');
  }
  return { postId, xsecToken };
}

function findNote(value: unknown, postId: string): Note | undefined {
  if (!value || typeof value !== 'object') return;
  const obj = value as Record<string, unknown>;
  const id = obj.noteId ?? obj.id ?? obj.note_id;
  if (id === postId && ('type' in obj || 'video' in obj || 'imageList' in obj || 'desc' in obj)) {
    return obj as Note;
  }
  for (const child of Object.values(obj)) {
    const note = findNote(child, postId);
    if (note) return note;
  }
}

function parseNote(html: string, postId: string): Note {
  const raw = html.match(/window\.__INITIAL_STATE__\s*=\s*(\{[\s\S]*?)(?:<\/script>|$)/)?.[1];
  if (!raw) throw new Error('Initial state not found');
  // Keep quoted text intact, normalize JS undefined, and stop at the first statement boundary.
  const json = raw.replace(/"(?:\\.|[^"\\])*"|\bundefined\b|;[\s\S]*/g, token => {
    if (token.startsWith('"')) return token;
    return token === 'undefined' ? 'null' : '';
  });
  const state = JSON.parse(json);
  const entry = state?.note?.noteDetailMap?.[postId];
  const note = entry?.note ?? entry?.noteInfo ?? (entry?.type ? entry : undefined);
  if (note && (note.noteId ?? note.note_id ?? note.id ?? postId) === postId) return note;

  // The map can be keyed by "undefined" and can contain several unrelated notes.
  const match = findNote(state, postId);
  if (!match) throw new Error('Note data not found');
  return match;
}

function originalImage(input: string): string {
  try {
    const url = new URL(input);
    if (/(^|\.)xhscdn\.com$/.test(url.hostname)) {
      const path = url.pathname.split('/').filter(Boolean).slice(2).join('/').split('!')[0];
      if (path) return `https://ci.xiaohongshu.com/${path}`;
    }
    if (url.hostname === 'ci.xiaohongshu.com') return url.origin + url.pathname;
  } catch {
    // Keep unfamiliar URLs unchanged.
  }
  return input;
}

function videoStream(note: Note): VideoStream | undefined {
  for (const codec of ['h265', 'h264', 'av1', 'h266']) {
    const streams = note.video?.media?.stream?.[codec];
    if (!Array.isArray(streams)) continue;
    const s = streams.find(stream => stream?.masterUrl);
    if (!s?.masterUrl) continue;
    return {
      url: s.masterUrl, backupUrls: s.backupUrls ?? [],
      width: s.width ?? 0, height: s.height ?? 0,
      duration: Math.round((s.videoDuration || s.duration || 0) / 1000),
      codec, quality: s.qualityType || codec, size: s.size ?? 0,
      format: s.format && /^[a-z0-9]+$/i.test(s.format) ? s.format : 'mp4',
    };
  }
}

export async function fetchXhsPost(content: string) {
  const link = content.match(/https?:\/\/(?:[\w-]+\.)*(?:xiaohongshu\.com|xhslink\.com)\/[^\s<>"'，。！？、【】（）…]+/i)?.[0];
  if (!link) throw new Error('No Xiaohongshu URL found.');
  const url = new URL(link.replace(/[.,;!)]*$/, ''));
  const short = /(^|\.)xhslink\.com$/.test(url.hostname);
  const direct = short ? undefined : postInfo(url);
  // Follow short links once. Rebuilding /discovery/item/ as /explore/ can invalidate a share.
  const response = await fetch(url.href, {
    headers: { ...xhsHeaders(), Accept: 'text/html', Cookie: 'webId=anonymous' },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`XHS returned ${response.status}`);
  const source = short ? new URL(response.url) : url;
  const { postId } = direct ?? postInfo(source);
  const note = parseNote(await response.text(), postId);
  const isVideo = note.type === 'video' || !!note.videoList?.length;
  const images = isVideo ? [] : (note.imageList ?? [])
    .map(img => img.urlDefault || img.url)
    .filter((url): url is string => Boolean(url))
    .map(originalImage);
  return {
    postId, url: source.href, title: note.title || note.desc || '', desc: note.desc ?? '',
    isVideo, images, video: isVideo ? videoStream(note) : undefined,
    coverUrl: note.imageList?.[0]?.urlDefault ?? note.video?.image?.firstFrameUrl ?? '',
    tags: (note.tagList ?? []).map(tag => tag.name ?? tag.id).filter(Boolean),
    likeCount: note.interactInfo?.likedCount ?? 0,
    collectCount: note.interactInfo?.collectCount ?? 0,
    commentCount: note.interactInfo?.commentCount ?? 0,
  };
}

// Keep the existing media-only API. Text-only posts are valid for omni-fetch.
export async function extractImages(content: string): Promise<ExtractionResult> {
  const { title, isVideo, images, video } = await fetchXhsPost(content);
  if (!isVideo && !images.length) throw new Error('Image list not found');
  return { title, isVideo, images, video };
}

export function xhsMedia(post: ExtractionResult, videoName = 'video'): MediaAsset[] {
  const v = post.video;
  if (v) return [{
    url: v.url, backupUrls: v.backupUrls, type: 'video', filename: `${videoName}.${v.format}`,
    quality: v.quality, width: v.width, height: v.height, size: v.size,
  }];
  return post.images.map((url, i) => ({ url, type: 'image', filename: `image_${i + 1}.jpg` }));
}
