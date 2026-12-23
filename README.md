# Tools

个人工具仓库，收录 Agent 插件（同时支持 Codex 与 Antigravity）与 Tampermonkey 脚本。插件可按需整包安装，源码通过 Git 在设备间同步。

## 插件

| 插件 | Skills |
| --- | --- |
| [general](plugins/general) | [`plain-rigorous-writing`](plugins/general/skills/plain-rigorous-writing/SKILL.md)（说人话）、[`visualization`](plugins/general/skills/visualization/SKILL.md)（数据与架构可视化）、[`visualization-codex`](plugins/general/skills/visualization-codex/SKILL.md)（Codex 聊天内的 Pele 结构图）、[`sglang-omni-coding-style`](plugins/general/skills/sglang-omni-coding-style/SKILL.md)（Python 编码规范）、[`test-budget`](plugins/general/skills/test-budget/SKILL.md)（选择测试范围、维护测试套件）、[`better-test`](plugins/general/skills/better-test/SKILL.md)（设计与评审回归测试） |
| [ai-tools](plugins/ai-tools) | [`codex`](plugins/ai-tools/skills/codex/SKILL.md)、[`gemini-cli`](plugins/ai-tools/skills/gemini-cli/SKILL.md)、[`roundtable`](plugins/ai-tools/skills/roundtable/SKILL.md) |
| [web](plugins/web) | [`omni-fetch`](plugins/web/skills/omni-fetch/SKILL.md)、[`web-parse`](plugins/web/skills/web-parse/SKILL.md)、[`xhs-fetch`](plugins/web/skills/xhs-fetch/SKILL.md)、[`xiaoyuzhou-fetch`](plugins/web/skills/xiaoyuzhou-fetch/SKILL.md)、[`zhihu-fetch`](plugins/web/skills/zhihu-fetch/SKILL.md) |

`general` 收录跨项目、跨领域使用的技能，例如日常表达润色与图表可视化。`visualization` 是通用入口，两端共用 Pele 的节点配色规则。Codex 聊天内的结构图由 `visualization-codex` 提供内嵌展示。

`test-budget` 帮你决定本次跑哪些检查。清理旧用例、缩短测试耗时或排查偶发失败时，再查阅[测试维护规则](plugins/general/skills/test-budget/references/maintenance.md)。

`better-test` 用于编写和评审测试。单独使用时，可将 [better-test.md](better-test.md) 保存为 `better-test/SKILL.md`。此文件和插件中的版本内容相同，选择一种安装方式即可。

## 安装

克隆仓库并进入根目录：

```bash
git clone https://github.com/CMander02/tools.git
cd tools
```

任选一种命令，把 `general` 改成所需的插件名（`general`、`ai-tools` 或 `web`）。脚本默认自动检测本机已存在的 Codex CLI 与 Antigravity（`~/.gemini/config`）并同步安装到两端；也可通过 `--target codex` 或 `--target antigravity` 仅安装到指定客户端：

```text
python3 setup-service/install.py general
bash setup-service/install.sh general
pwsh -File setup-service/install.ps1 general
```

在 Windows 上可用 `py -3 setup-service/install.py general` 启动 Python。脚本会将当前检出登记为 Codex 的 `cmander-skills` 市场并安装 `<plugin>@cmander-skills`，同时将插件包同步至 Antigravity 的 `~/.gemini/config/plugins/<plugin>/`。

## 更新

在已经克隆仓库的设备上，进入仓库目录并执行：

```bash
git pull --ff-only
```

如果此前通过安装脚本安装插件，更新源码后再运行原来的安装命令，以刷新 Codex 的插件副本。

如果只想用一个 skill，也可以在 `~/.agents/skills/` 下为对应目录创建软链接。例如，将仓库里的 `plugins/general/skills/plain-rigorous-writing/` 链接为 `~/.agents/skills/plain-rigorous-writing`。拉取后，软链接会直接指向更新后的文件。

## Tampermonkey 脚本

| 名称 | 文件 | 功能说明 |
| --- | --- | --- |
| 聚合媒体下载 | [media-downloader.user.js](tampermonkey/media-downloader.user.js) | 在 X、B 站动态、小红书、微博、Pixiv 和 Discord Web 下载媒体，支持 Discord 单图、连发图片和合集、Pixiv 小说导出、分站目录、图片 XMP 元数据和 WebDAV 后台上传 |
| NotebookLM 思维导图工具 | [notebook-mindmap.user.js](tampermonkey/notebook-mindmap.user.js) | 展开与收起导图分支，预览、复制和下载带 YAML 头的 Markdown，下载导图图片 |

浏览器端脚本统一存放在 [tampermonkey](tampermonkey) 目录，目录约定与安装步骤见 [tampermonkey/README.md](tampermonkey/README.md)。

## 目录

```text
tools/
├── .agents/plugins/marketplace.json
├── plugins/
│   ├── ai-tools/
│   ├── general/
│   └── web/
├── setup-service/
│   ├── install.py
│   ├── install.sh
│   └── install.ps1
└── tampermonkey/
    ├── README.md
    ├── media-downloader.user.js
    └── notebook-mindmap.user.js
```

每个插件有自己的 `plugin.json`。每个 skill 的入口位于插件目录中的 `skills/<skill-name>/SKILL.md`。仓库维护说明见 [AGENTS.md](AGENTS.md)。

## 网页工具依赖

`web` 插件的 Node.js 项目在 [plugins/web/tools](plugins/web/tools)。通过 Codex 插件安装后，在 skill 指向的插件副本内按需安装网页工具依赖。直接从仓库运行工具时，在检出目录内安装依赖。

| 工具 | 设置 |
| --- | --- |
| `omni-fetch` | Node.js 22+，在工具目录中执行 `npm install`。哔哩哔哩音视频合并可选用 `ffmpeg`。 |
| `xhs-fetch-mcp`、`xiaoyuzhou-fetch-mcp` | 在对应工具目录中执行 `npm install` 和 `npm run build`。 |
| `zhihu-fetch` | 在工具目录中执行 `npm install`，首次登录用 `npx tsx auth.ts login`。 |
| `web-parse` | 安装 `defuddle` CLI。 |

小红书和小宇宙工具也可以作为独立的 MCP server 运行。构建后，Codex 可用以下命令注册小宇宙 MCP。将路径换成实际检出的绝对路径。

```bash
codex mcp add xiaoyuzhou-fetch -- node "/path/to/tools/plugins/web/tools/xiaoyuzhou-fetch-mcp/dist/mcp.js"
```
