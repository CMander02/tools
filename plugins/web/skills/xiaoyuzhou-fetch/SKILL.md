---
name: xiaoyuzhou-fetch
description: Export 小宇宙 channels, episodes, hosts or show notes to Markdown or JSON from xiaoyuzhoufm.com.
allowed-tools: Bash Write
metadata:
  version: "0.2"
  release-status: internal
---

# Xiaoyuzhou FM Fetcher

Export available podcast or episode data as Obsidian Markdown or JSON. Use `omni-fetch` for an audio file download.

## Tool Location

Resolve `<WEB_TOOLS>` from the **real** skill directory before going up two levels. Use the path of the folder containing this `SKILL.md` as `<SKILL_DIR>`. A Codex link can have a different parent from the checkout.

```bash
node -p "require('node:path').resolve(require('node:fs').realpathSync(process.argv[1]), '../../tools')" "<SKILL_DIR>"
```

Use the printed absolute path for `<WEB_TOOLS>`. Install dependencies with `npm install --no-package-lock` in `<WEB_TOOLS>/xiaoyuzhou-fetch-mcp` on first use. Run the commands below from any project. The CLI script builds the current TypeScript before execution. Pass an absolute output directory to keep notes out of the tool checkout.

```
<WEB_TOOLS>/xiaoyuzhou-fetch-mcp/dist/cli.js
```

## Supported URL Formats

1. **Podcast channel**: `https://www.xiaoyuzhoufm.com/podcast/<pid>`
2. **Single episode**: `https://www.xiaoyuzhoufm.com/episode/<eid>`

## Usage

### Print Markdown to stdout

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "<url>"
```

### Save to a directory

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "<url>" --output "<absolute-save-directory>"
```

### Get raw JSON

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "<url>" --json
```

## Data Extracted

### Podcast (`/podcast/<pid>`)

- **Channel information**: Title, author, summary, description, subscriber count, episode count, payment type, and sync mode.
- **Cover image**: High-resolution cover URL.
- **Hosts and creators**: UID, display name, bio, avatar, IP location, and profile URL.
- **Contact information**: Jike, WeChat, and other platform accounts.
- **Recent episodes**: Title, publication time, duration, play count, and comment count for the most recent 15 episodes.

### Episode (`/episode/<eid>`)

- **Episode information**: Title, publication time, duration, play count, favorite count, and comment count.
- **Media file**: Direct URL, type (`audio/mp4`), size, and duration.
- **Full description**: Episode description, including guest bios, timestamps, and highlights.
- **Show notes**: Include separately when available.
- **Disclosures**: Include notices such as AI-generated content disclosures.
- **Transcript availability**: Whether a transcript exists.

## Workflow

### 1. Parse user input

Extract from the user's message:
- **Xiaoyuzhou FM URL**: podcast or episode link
- **Save location** (optional): user-specified directory

### 2. Execute fetch

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "<url>" --output "<absolute-save-directory>"
```

If no output dir is specified, capture stdout and show in chat.

### 3. Report results

For **podcast**: show channel title, subscriber count, episode count, host names, and list of recent episodes.

For **episode**: show title, duration, media URL, and first ~300 chars of description.

If saved to file, tell the user the file path.

## Notes

- No authentication required — data comes from Next.js SSR `__NEXT_DATA__` embedded in the public page.
- The podcast page includes only the most recent ~15 episodes. For a full episode list, individual episode pages must be fetched.
- Media files are direct `.m4a` links at `media.xyzcdn.net` — they can be downloaded with any HTTP client.

## Examples

### Fetch a podcast channel

User: "抓取这个小宇宙播客 https://www.xiaoyuzhoufm.com/podcast/670f3da40d2f24f28978736f"

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "https://www.xiaoyuzhoufm.com/podcast/670f3da40d2f24f28978736f" --output "<absolute-save-directory>"
```

### Fetch a single episode

User: "获取这期节目的信息 https://www.xiaoyuzhoufm.com/episode/6a092b5b1b7bd50295493b6c"

```bash
npm --silent --prefix "<WEB_TOOLS>/xiaoyuzhou-fetch-mcp" run cli -- "https://www.xiaoyuzhoufm.com/episode/6a092b5b1b7bd50295493b6c"
```
