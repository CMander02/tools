---
name: zhihu-fetch
description: Export 知乎专栏 articles or loaded comments from zhuanlan.zhihu.com/p/ to Obsidian. Skip Q&A pages.
allowed-tools: Bash Read Write
metadata:
  version: "0.2"
  release-status: internal
---

# Zhihu Fetch Skill

Export a Zhihu column article to Obsidian Markdown. Only use an authorized session. If sign-in is needed, ask the user to sign in locally. Never include session data in the output. Report how many comments were actually loaded.

## Tool location

```
<WEB_TOOLS>/zhihu-fetch/
├── fetch.ts        # Main fetch script
├── auth.ts         # Session management
├── package.json    # npm dependencies (playwright, tsx, typescript)
└── zhihu_profile/  # Browser profile created at sign-in and kept out of Git
```

Resolve `<WEB_TOOLS>` from the **real** skill directory before going up two levels. Use the path of the folder containing this `SKILL.md` as `<SKILL_DIR>`. A Codex link can have a different parent from the checkout.

```bash
node -p "require('node:path').resolve(require('node:fs').realpathSync(process.argv[1]), '../../tools')" "<SKILL_DIR>"
```

Use the printed absolute path for `<WEB_TOOLS>`. Resolve output paths from the user's project before changing directories. Pass absolute output paths to keep exports out of the tool checkout.

## Setup (first time)

```bash
cd "<WEB_TOOLS>/zhihu-fetch"
npm install --no-package-lock
# Sign in to Zhihu in the browser. Close the window to save the session.
npx tsx auth.ts login
```

## Fetch an article

```bash
cd "<WEB_TOOLS>/zhihu-fetch"
# Write output.md. Windows selects gui mode automatically.
npx tsx fetch.ts https://zhuanlan.zhihu.com/p/<ID>

# Set the output path
npx tsx fetch.ts <url> --out ~/Notes/zhihu/article.md

# Also export JSON with the same fields as the frontmatter
npx tsx fetch.ts <url> --out article.md --json article.json

# Run headless on a server after signing in
npx tsx fetch.ts <url> --mode headless
```

## Session management

```bash
cd "<WEB_TOOLS>/zhihu-fetch"
# Sign in to Zhihu in the browser. Close the window to save the session.
npx tsx auth.ts login

# Check whether the session is still valid
npx tsx auth.ts check

# Refresh periodically. Weekly refreshes help avoid session expiration.
npx tsx auth.ts refresh

# Export the current cookies to cookies.json for backup
npx tsx auth.ts export
```

The browser profile lives in `zhihu_profile/` and may expire. Keep it local.

## Output format

The following sample preserves the exporter's Chinese labels and example article content. The YAML frontmatter maps to Obsidian Properties. The article starts immediately after the frontmatter. Root comments use quote callouts, and replies use nested blockquotes.

```
---
title: 文章标题
url: https://zhuanlan.zhihu.com/p/...
article_id: "371637064"
source: zhihu
author_name: 作者名
author_uuid: "6ec8f971..."  # Internal hexadecimal Zhihu UUID
author_uid: "968844..."     # Numeric UID
author_url_token: "xxx"     # Token visible in the URL
author_profile: https://...
created_at: "2021-05-12 11:16:44"
updated_at: "2023-02-06 20:08:56"
ip_info: 美国
tags:
  - Python
  - 数据分析
voteup: 39
liked: 12
favorites: 56
comments_total: 26
shares: 0
comments_loaded: 7
---

# 文章标题

正文内容（Markdown）...

---

## 评论（共 26 条，已加载 7 条）

> [!quote] **评论者名** · 2021-05-27 · 👍1
> `作者UUID`
>
> 评论内容
>
> > **回复者** · 时间 · 👍0
> > 回复内容
```

## Technical notes

- The exporter reads the article and metadata from the page state. It includes the root comments and replies that the page actually loaded. A reported total may exceed the number exported.
- The fetcher reuses the local Playwright profile. Initial sign-in requires an interactive browser. Use `npx tsx auth.ts check` to verify an existing session.
- Use Node.js 22 or newer. The `tsx` runner executes the TypeScript source directly. Use `npx tsx fetch.ts --help` to inspect the options without opening a page.
