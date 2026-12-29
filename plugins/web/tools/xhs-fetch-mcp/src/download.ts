// Keep this helper in the standalone package so its published dist/ works on its own.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface MediaAsset {
  url: string;
  type: 'image' | 'video' | 'audio';
  filename: string;
  quality?: string;
  width?: number;
  height?: number;
  size?: number;
  backupUrls?: string[];
}

export function sanitize(name: string, fallback = 'download'): string {
  const safe = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, 80).trimEnd();
  return safe && !/^\.+$/.test(safe) ? safe : fallback;
}

export async function downloadFile(asset: MediaAsset, dir: string, headers: Record<string, string>) {
  let failure: unknown;
  for (const url of [asset.url, ...(asset.backupUrls ?? [])]) {
    let data: ArrayBuffer;
    let name = asset.filename;
    try {
      const response = await fetch(url, { headers });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = response.headers.get('content-type')?.toLowerCase() ?? '';
      if (type.startsWith('text/html') || type.startsWith('application/json')) {
        throw new Error('Expected a media file, received a page or API response');
      }
      if (asset.type === 'image') {
        const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : '.jpg';
        name = name.replace(/\.[^.]+$/, ext);
      }
      data = await response.arrayBuffer();
      if (!data.byteLength) throw new Error('Empty media file');
    } catch (error) {
      failure = error;
      continue;
    }
    const path = join(dir, name);
    await writeFile(path, new Uint8Array(data));
    return { path, size: data.byteLength };
  }
  throw failure;
}
