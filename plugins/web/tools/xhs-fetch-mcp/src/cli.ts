#!/usr/bin/env node

/**
 * CLI tool for downloading images/videos from Xiaohongshu posts
 *
 * Usage:
 *   npx xhs-fetch <url-or-share-text> [--output <dir>]
 */

import { extractImages, xhsHeaders, xhsMedia } from './xhs-extract.js';
import { downloadFile, sanitize } from './download.js';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

function parseArgs(argv: string[]): { content: string; outputDir: string } {
  const args = argv.slice(2);
  let outputDir = '.';
  const contentParts: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--output' || args[i] === '-o') && args[i + 1]) {
      outputDir = args[++i];
    } else if (args[i] === '--help' || args[i] === '-h') {
      console.log(`Usage: xhs-fetch <url-or-share-text> [--output <dir>]

Examples:
  xhs-fetch "https://www.xiaohongshu.com/discovery/item/..."
  xhs-fetch "https://xhslink.com/abc123" -o ./photos
  xhs-fetch "分享文本内容..." --output ./downloads`);
      process.exit(0);
    } else {
      contentParts.push(args[i]);
    }
  }

  const content = contentParts.join(' ');
  if (!content) {
    console.error('Error: Please provide a Xiaohongshu URL or share text.');
    console.error('Run with --help for usage.');
    process.exit(1);
  }

  return { content, outputDir };
}

async function main() {
  const { content, outputDir } = parseArgs(process.argv);

  console.log('Extracting post data...');
  const result = await extractImages(content);
  const assets = xhsMedia(result);
  if (!assets.length) throw new Error('Video post detected but no downloadable stream found.');

  const downloadDir = join(outputDir, sanitize(result.title, 'xhs_download'));
  await mkdir(downloadDir, { recursive: true });
  console.log(`Title: ${result.title}`);
  console.log(`Output: ${downloadDir}`);

  const v = result.video;
  if (v) {
    console.log(`Video: ${v.width}x${v.height}, ${v.duration}s, ${v.codec.toUpperCase()} ${v.quality}`);
  } else {
    console.log(`Found ${assets.length} image(s)`);
  }
  for (const asset of assets) {
    try {
      const { path, size } = await downloadFile(asset, downloadDir, xhsHeaders());
      console.log(`  ${path} (${(size / 1024).toFixed(1)} KB)`);
    } catch (error) {
      console.error(`  Failed to download ${asset.filename}: ${error}`);
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) console.log('Done!');
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
