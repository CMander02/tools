---
name: omni-fetch
description: Export 微信公众号 (mp.weixin.qq.com), B站视频 (bilibili.com or BV), 小红书正文或图文, 小宇宙音频 or mixed links (万能抓取).
allowed-tools: Bash Write
metadata:
  version: "0.3"
  release-status: internal
---

# Omni Fetch

Use this entry point for WeChat articles, Bilibili videos, Xiaohongshu text, Xiaoyuzhou audio, or a mix of supported platforms. Run one URL at a time. For Xiaohongshu media alone, use [xhs-fetch](../xhs-fetch/SKILL.md). Use [xiaoyuzhou-fetch](../xiaoyuzhou-fetch/SKILL.md) for podcast notes or [zhihu-fetch](../zhihu-fetch/SKILL.md) for columns with comments. Run one tool per result.

For a bare public link, inspect the content first. Save files or download media only on request. Check that the title and body describe the requested item before reporting success. A challenge page or an empty body is not a successful extraction.

## Tool location

```
<WEB_TOOLS>/omni-fetch/fetch.ts
<WEB_TOOLS>/xhs-fetch-mcp/src/    # Shared TypeScript source. No MCP installation needed.
```

Resolve `<WEB_TOOLS>` from the **real** skill directory before going up two levels. Use the path of the folder containing this `SKILL.md` as `<SKILL_DIR>`. A Codex link can have a different parent from the checkout.

```bash
node -p "require('node:path').resolve(require('node:fs').realpathSync(process.argv[1]), '../../tools')" "<SKILL_DIR>"
```

Use the printed absolute path for `<WEB_TOOLS>`. Resolve output paths from the user's project before changing directories. Pass absolute output paths to keep exports out of the tool checkout.

## Usage

```bash
cd "<WEB_TOOLS>/omni-fetch"
npm install --no-package-lock    # First use

# Print content as Markdown to stdout
npx tsx fetch.ts "<url>"

# Save Markdown to a file
npx tsx fetch.ts "<url>" --out article.md

# Output JSON
npx tsx fetch.ts "<url>" --json

# Download images, video, or audio to ./media/<title>/
npx tsx fetch.ts "<url>" --media

# Set the media directory
npx tsx fetch.ts "<url>" --media --media-dir ~/Downloads/xhs/

# Select video quality for Bilibili
npx tsx fetch.ts "<url>" --media --quality 720p

# Run Zhihu in headless Playwright mode (the default is gui)
npx tsx fetch.ts "https://zhuanlan.zhihu.com/p/xxx" --mode headless
```

## Options

| Option | Description |
|--------|-------------|
| `--json` | Output raw JSON. The default is Obsidian Markdown. |
| `--out <file>` | Save to a file. The default is stdout. |
| `--media` | Also download media files. |
| `--media-dir <dir>` | Set the media directory. The default is `./media/<title>`. |
| `--quality <quality>` | Select `360p`, `480p`, `720p`, or `1080p`. The default is `360p`. |
| `--mode <mode>` | Select `gui` or `headless` for Zhihu Playwright. The default is `gui`. |

## Platform notes

### WeChat Official Accounts

- Parse server-rendered pages without a browser.
- Extract the title, author, account, publication time, body, and cover image.

### Xiaoyuzhou FM

- Supports podcast channels (`/podcast/`) and single episodes (`/episode/`).
- Media includes cover images and `.m4a` audio files.

### Bilibili

- Quality depends on the streams available to the current session. Report the actual quality.
- Prefer DASH streams and merge separate audio and video with ffmpeg. Fall back to a single FLV or MP4 file.
- The default quality is 360p. Use `--quality 720p` to request a higher quality.

### Xiaohongshu

- Pass the full share URL, short link or quoted share text as one argument. Preserve the path and encoded query parameters.
- To save both notes and media, combine `--out`, `--media` and `--media-dir` in a single run. Check the files and report partial failures. Exported notes can contain the original share URL. Keep its token out of public reports.

### Zhihu columns

- Requires Playwright and a saved sign-in session.
- The session directory is `<WEB_TOOLS>/zhihu-fetch/zhihu_profile/`.
- For first use, run `npm install` and `npx tsx auth.ts login` in `<WEB_TOOLS>/zhihu-fetch/`.

## Workflow

1. Extract the URL or Bilibili BV ID from the user's message.
2. Use the detected platform and add `--media`, `--out`, or `--quality` as needed.
3. Run the command and report the title, platform, and media count.
4. If you saved a file, give its path.

## Examples

```bash
# Save a WeChat article as Markdown
npx tsx fetch.ts "https://mp.weixin.qq.com/s/Xvoh9hGnqe7rJ_ns5tRwBQ" --out ~/Notes/wechat.md

# Fetch Bilibili metadata and download 480p video
npx tsx fetch.ts "https://www.bilibili.com/video/BV1GJ411x7h7" --media --quality 480p

# Save one Xiaohongshu note and its media together
npx tsx fetch.ts "<share text>" --out "<absolute-note-path>" --media --media-dir "<absolute-media-dir>"

# Download audio from a Xiaoyuzhou FM episode
npx tsx fetch.ts "https://www.xiaoyuzhoufm.com/episode/xxx" --media --out ep.md

# Export a Zhihu article as JSON
npx tsx fetch.ts "https://zhuanlan.zhihu.com/p/xxx" --json --out article.json
```
