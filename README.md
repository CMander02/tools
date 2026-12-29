# Tools

个人工具仓库，收录 Agent 插件（同时支持 Codex 与 Antigravity）与 Tampermonkey 脚本。每台设备首次安装时链接所需的插件。此后用 `git pull --ff-only` 更新源码和配套文件。

常用的外部 skills 与配套网站见 [常用互联网 Skills](docs/skill-bookmarks.md)。

## 插件

| 插件 | Skills |
| --- | --- |
| [general](plugins/general) | [`experiment`](plugins/general/skills/experiment/SKILL.md)（实验设计与复盘）、[`plain-rigorous-writing`](plugins/general/skills/plain-rigorous-writing/SKILL.md)（说人话）、[`visualization`](plugins/general/skills/visualization/SKILL.md)（数据与架构可视化）、[`visualization-codex`](plugins/general/skills/visualization-codex/SKILL.md)（Codex 聊天内的 Pele 结构图）、[`sglang-omni-coding-style`](plugins/general/skills/sglang-omni-coding-style/SKILL.md)（Python 编码规范）、[`test-budget`](plugins/general/skills/test-budget/SKILL.md)（选择测试范围、维护测试套件）、[`better-test`](plugins/general/skills/better-test/SKILL.md)（设计与评审回归测试） |
| [ai-tools](plugins/ai-tools) | [`codex`](plugins/ai-tools/skills/codex/SKILL.md)、[`gemini-cli`](plugins/ai-tools/skills/gemini-cli/SKILL.md)、[`roundtable`](plugins/ai-tools/skills/roundtable/SKILL.md) |
| [web](plugins/web) | [`omni-fetch`](plugins/web/skills/omni-fetch/SKILL.md)、[`web-parse`](plugins/web/skills/web-parse/SKILL.md)、[`xhs-fetch`](plugins/web/skills/xhs-fetch/SKILL.md)、[`xiaoyuzhou-fetch`](plugins/web/skills/xiaoyuzhou-fetch/SKILL.md)、[`zhihu-fetch`](plugins/web/skills/zhihu-fetch/SKILL.md) |

`general` 收录跨项目、跨领域使用的技能，包括实验设计、日常表达润色与图表可视化。`visualization` 是通用入口，两端共用 Pele 的节点配色规则。Codex 聊天内的结构图由 `visualization-codex` 提供内嵌展示。

`test-budget` 帮你决定本次跑哪些检查。清理旧用例、缩短测试耗时或排查偶发失败时，再查阅[测试维护规则](plugins/general/skills/test-budget/references/maintenance.md)。

`better-test` 用于编写和评审测试。单独使用时，可将 [better-test.md](better-test.md) 保存为 `better-test/SKILL.md`。此文件和插件中的版本内容相同，选择一种安装方式即可。

## 首次安装

将仓库克隆到准备长期保留的位置。

```bash
git clone https://github.com/CMander02/tools.git
cd tools
```

三个入口共用 Python 3.9+，只依赖标准库。任选一条命令。可只写一个插件名。Windows 也可用 `py -3` 启动 Python。

```text
python3 setup-service/install.py general ai-tools web
bash setup-service/install.sh general ai-tools web
pwsh -File setup-service/install.ps1 general ai-tools web
```

默认 `--target all` 检测 PATH 上的 Codex CLI 和本机的 Antigravity 配置目录。可指定 `--target codex` 或 `--target antigravity`。Windows 使用目录联接，macOS 和 Linux 使用目录符号链接。

| 客户端 | 默认全局入口 | 指向当前检出的目录 |
| --- | --- | --- |
| Codex | `$CODEX_HOME/skills/cmander-<插件名>`，`CODEX_HOME` 默认为 `~/.codex` | `plugins/<插件名>/skills` |
| Antigravity | `$ANTIGRAVITY_CONFIG_DIR/plugins/<插件名>`，配置目录默认为 `~/.gemini/config` | `plugins/<插件名>` |

Codex 按用户级技能发现这些目录。以技能选择器中的名称和路径为准。`codex plugin list` 中的安装状态只适用于市场副本。Antigravity 可用 `agy plugin list --json` 确认路径与技能数。链接会立即反映本地未提交的修改，切换分支也会改变可用的技能。

**旧安装迁移**。先将同名独立目录或单项链接移出各客户端的技能目录，包括 `~/.agents/skills`。保留独立改动和登录资料。若已有启用的 `<插件名>@cmander-skills` 市场副本，先在 Codex 中停用它。链接模式遇到已知冲突会停止。重新执行同一条安装命令会复用已有链接。

## 选用技能

在默认只显示技能名和路径的 Codex 版本上，可执行一次以下命令，然后重启 Codex。它让初始清单包含所有可用技能的描述。描述可能因上下文预算而截短。正文仅在选用时读取。恢复默认可用 `codex features enable omit_skill_descriptions`。

```bash
codex features disable omit_skill_descriptions
```

用 `$技能名` 可以直接指定技能。自然语言选择取决于模型和当前清单。个人 `visualization` 与 `visualize` 是不同入口。安装脚本不改写全局 `AGENTS.md`，也不自动启动外部模型、下载媒体或注册 MCP 服务。

| 任务 | 首选技能 |
| --- | --- |
| 说人话、改写、翻译、科研和工程说明 | `plain-rigorous-writing` |
| 架构图、实验曲线、三维图、对比矩阵 | `visualization`。Codex 聊天内的 Pele 结构图再用 `visualization-codex` |
| 微信公众号文章、B 站视频和 BV 号、小红书正文或正文连同媒体、小宇宙音频、混合平台 | `omni-fetch`，每次传一个链接 |
| 仅下载小红书图片或视频、小宇宙节目笔记、知乎专栏及已加载评论 | 分别用 `xhs-fetch`、`xiaoyuzhou-fetch`、`zhihu-fetch` |
| 普通网页正文、Markdown、JSON 或单项元数据 | 外部 `defuddle` 技能 |
| 从 `llms.txt` 或文档目录选页、整理多页内容 | `web-parse`，其中的 HTML 页面交给 Defuddle 提取 |
| 明确要求另开 Codex、Gemini 或多模型讨论 | 分别用 `codex`、`gemini-cli`、`roundtable` |

## 更新与移除

```bash
git pull --ff-only
```

- **已有技能**。下一次从磁盘读取正文、参考文件和脚本时即使用新内容。已读入会话的旧指令仍可能留在上下文里。要立即重读可再次点名。需要干净上下文时开新会话。
- **名称和描述**。同一插件内新增、改名和移除技能无需重建链接。常驻 Codex 进程可能沿用旧清单，即使另开会话也一样。清单未更新时重启对应客户端。自建 App Server 客户端可向当前服务发 `skills/list` 并设 `forceReload: true`。新插件需单独接入。
- **依赖**。拉取不会安装新依赖、刷新登录或重启常驻 MCP。依赖变化时在对应目录重新安装。操作方法见[运行依赖](#运行依赖)。
- **解除链接**。在原检出中运行 `python3 setup-service/install.py --mode unlink general ai-tools web`。只解除指向本检出的对应链接。迁移目录时先解除，再从新位置安装。
- **保留副本的场景**。`--mode copy` 沿用 Codex 市场安装和 Antigravity 复制方式。更新后需要重新执行安装命令。切换方式前先解除原链接或移走旧副本。
- **复制范围**。Codex 的本地市场会复制整个插件，包括 Git 忽略的文件。建议从干净检出安装副本。若检测到知乎登录目录或 Cookie 导出文件，安装脚本会在调用 Codex 复制 `web` 前停止。Antigravity 复制时会排除这些文件，并把原副本移到配置目录中备份。

## Tampermonkey 脚本

| 名称 | 文件 | 功能说明 |
| --- | --- | --- |
| 聚合媒体下载 | [media-downloader.user.js](tampermonkey/media-downloader.user.js) | 在 X、B 站动态与评论、小红书、微博、Pixiv 和 Discord Web 下载媒体，支持 Discord 单图、连发图片和合集、Pixiv 小说导出、分站目录、图片 XMP 元数据和 WebDAV 后台上传 |
| NotebookLM 思维导图工具 | [notebook-mindmap.user.js](tampermonkey/notebook-mindmap.user.js) | 展开与收起导图分支，预览、复制和下载带 YAML 头的 Markdown，下载导图图片 |
| Pixiv 小说阅读布局 | [pixiv-novel-layout.user.js](tampermonkey/pixiv-novel-layout.user.js) | 在 Pixiv 桌面版小说阅读页居中正文，并将侧栏靠右排列 |

浏览器端脚本统一存放在 [tampermonkey](tampermonkey) 目录，目录约定与安装步骤见 [tampermonkey/README.md](tampermonkey/README.md)。

## 目录

```text
tools/
├── .agents/plugins/marketplace.json
├── docs/
│   └── skill-bookmarks.md
├── plugins/
│   ├── ai-tools/
│   ├── general/
│   └── web/
├── setup-service/
│   ├── install.py
│   ├── install.sh
│   ├── install.ps1
│   └── test_install.py
└── tampermonkey/
    ├── README.md
    ├── media-downloader.user.js
    ├── notebook-mindmap.user.js
    └── pixiv-novel-layout.user.js
```

每个插件有自己的 `plugin.json`。每个 skill 的入口位于插件目录中的 `skills/<skill-name>/SKILL.md`。仓库维护说明见 [AGENTS.md](AGENTS.md)。

## 运行依赖

在检出根目录按需运行。每个 npm 项目只需在首次使用及依赖变化时安装。

```bash
npm --prefix plugins/general install --no-package-lock
npm --prefix plugins/web/tools/omni-fetch install --no-package-lock
npm --prefix plugins/web/tools/xhs-fetch-mcp install --no-package-lock
npm --prefix plugins/web/tools/xiaoyuzhou-fetch-mcp install --no-package-lock
npm --prefix plugins/web/tools/zhihu-fetch install --no-package-lock
```

- `visualization` 的结构图与二维图使用 Node.js 和 `plugins/general/package.json` 中的依赖。复杂三维网格按需使用 `uv`、NumPy 与 PyVista。
- 网页工具建议用 Node.js 22+。从 Codex 技能目录定位 `../../tools` 前，先解析真实路径。四个配套技能给出了可直接使用的 Node 命令。请将输出保存到用户指定的位置。
- `omni-fetch` 和 `zhihu-fetch` 用 `tsx` 直接运行源码。B 站分离音视频合并需要 `ffmpeg`。知乎首次使用需在 `plugins/web/tools/zhihu-fetch` 中执行 `npx tsx auth.ts login`，在本机完成登录。
- 小红书和小宇宙的 `npm run cli -- ...` 会先编译当前 TypeScript。直接调用 `dist/` 或使用独立 MCP 时，源码变更后需在工具目录运行 `npm run build` 并重启已启动的服务。
- `omni-fetch` 直接读取同一插件中 `xhs-fetch-mcp/src/` 的解析与下载源码。只使用 `omni-fetch` 时，安装它自己的依赖即可。请保留整个 `web` 插件目录。
- `web-parse` 只补充站点文档导航和多页整理。单页提取优先用已有的 Defuddle，安装和用法由外部技能维护。`ai-tools` 按任务使用本机已安装并登录的模型 CLI。

小红书和小宇宙工具也可以作为独立的 MCP server 运行。构建后，Codex 可用以下命令注册小宇宙 MCP。将路径换成实际检出的绝对路径。

```bash
codex mcp add xiaoyuzhou-fetch -- node "/path/to/tools/plugins/web/tools/xiaoyuzhou-fetch-mcp/dist/mcp.js"
```
