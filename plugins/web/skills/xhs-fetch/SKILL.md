---
name: xhs-fetch
description: Download 小红书 images or video from a share, xhslink.com or xiaohongshu.com when requested.
metadata:
  version: "0.2"
  release-status: internal
---

# Xiaohongshu Image/Video Downloader

Use this tool for requested media downloads. For text or metadata alone, use [omni-fetch](../omni-fetch/SKILL.md). A link on its own does not authorize saving media.

## Tool Location

```
<WEB_TOOLS>/xhs-fetch-mcp/
├── src/
│   ├── cli.ts
│   ├── xhs-extract.ts
│   ├── user-agent.ts
│   └── index.ts
├── package.json
└── tsconfig.json
```

Resolve `<WEB_TOOLS>` from the **real** skill directory before going up two levels. Use the path of the folder containing this `SKILL.md` as `<SKILL_DIR>`. A Codex link can have a different parent from the checkout.

```bash
node -p "require('node:path').resolve(require('node:fs').realpathSync(process.argv[1]), '../../tools')" "<SKILL_DIR>"
```

Use the printed absolute path for `<WEB_TOOLS>`.

## Setup (first time)

```bash
cd "<WEB_TOOLS>/xhs-fetch-mcp"
npm install --no-package-lock
```

The CLI script builds the current TypeScript before execution. Resolve the output directory from the caller’s working directory before changing folders. Verify which files were saved. Individual image downloads can fail even when the command exits successfully.

## Supported Input Formats

1. **Full URL**: `https://www.xiaohongshu.com/discovery/item/...` or `/explore/...`
2. **Short link**: `https://xhslink.com/abc123`
3. **Share text**: Content copied from the Xiaohongshu app share button (the link is extracted automatically)

## CLI Usage

### Download an image post

```bash
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "<xhs link or share text>" --output "<absolute-save-directory>"
```

### Download a video post

Same command — the tool auto-detects the post type and downloads the video:

```bash
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "<video post link>" --output "<absolute-save-directory>"
```

## Workflow

### 1. Parse user input

Extract from the user's message:
- **Xiaohongshu link**: full URL, short link, or share text
- **Save location**: user-specified directory, defaults to the caller’s original working directory

### 2. Execute download

```bash
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "<link or share text from user>" --output "<absolute-save-directory>"
```

### 3. Report results

Tell the user:
- Post title
- Number of images downloaded / video info (resolution, duration, size)
- File save location

## Output Format

### Image posts
- Filenames: `image_1.webp`, `image_2.webp`, ...
- Format: original format (typically webp, may be jpg/png)
- Quality: report only what the downloaded files confirm

### Video posts
- Filename: `video.mp4`
- Codec: H.264 (or H.265 if available)
- Quality: report the selected stream

## Notes

1. Requires network access to Xiaohongshu servers
2. Xiaohongshu may have anti-scraping measures — retry later if a request fails
3. `xsec_token` is time-limited; expired links may not work
4. The save directory automatically creates a subfolder named after the post title

## Examples

### User pastes share text

User: "Download this 12 【Post Title - Author | 小红书】 https://www.xiaohongshu.com/discovery/item/abc123def456?xsec_token=TOKEN..."

Execute:
```bash
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "12 【Post Title - Author | 小红书】 https://www.xiaohongshu.com/discovery/item/abc123def456?xsec_token=TOKEN..." --output "<absolute-save-directory>"
```

### User provides a short link

User: "Download https://xhslink.com/a1B2cD"

Execute:
```bash
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "https://xhslink.com/a1B2cD" --output "<absolute-save-directory>"
```
