---
name: xhs-fetch
description: Download 小红书 images or video only (xhslink.com, xiaohongshu.com). Use omni-fetch for text.
metadata:
  version: "0.3"
  release-status: internal
---

# Download Xiaohongshu media

Use this skill for requested image or video files. For text, metadata, or a combined note and media export, use [omni-fetch](../omni-fetch/SKILL.md) once. A link alone does not request a download.

Accept a full post URL, a short link or a quoted share message. Keep the original path and query parameters intact. If a share has expired, ask for a fresh link. Avoid printing its token.

## Run the downloader

Resolve the directory containing this `SKILL.md` to its real path before going up two levels. The Codex link can have a different parent from the checkout.

```bash
node -p "require('node:path').resolve(require('node:fs').realpathSync(process.argv[1]), '../../tools')" "<SKILL_DIR>"
```

Use the printed path for `<WEB_TOOLS>`. Resolve the requested directory against the caller's project, defaulting to its working directory. Install dependencies once and after dependency changes. The CLI compiles the current TypeScript on each run.

```bash
npm --prefix "<WEB_TOOLS>/xhs-fetch-mcp" install --no-package-lock
npm --silent --prefix "<WEB_TOOLS>/xhs-fetch-mcp" run cli -- "<URL or share text>" --output "<absolute-save-directory>"
```

The CLI creates a directory named after the post. Check the saved files and report the title, location, successful file count and any failures. A partial download returns a nonzero exit status. Report video details only when available.

If the user only wants media URLs and `fetch_xhs_image` is already available through MCP, use it instead of downloading files.
