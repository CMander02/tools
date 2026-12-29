# tools 开发指南

## 开始修改前

- 先看 `git status --short --branch` 和相关文件的差异。保留与任务无关的本地改动。
- 全局链接直接指向当前检出。未提交的编辑和切换分支都可能影响其他项目。测试安装、迁移和删除时使用临时用户目录。
- 在仓库中维护源码。插件清单、安装命令、运行依赖和使用示例集中在 [README](README.md)。这里维护开发约定和验证方法。入口或验证命令变化时，同步更新对应文档。

## 修改技能和插件

- `plugins/general` 放通用技能，`plugins/ai-tools` 放外部模型协作，`plugins/web` 放网页提取与媒体工具。新增技能前先查同类入口。已有工具能完成的步骤交给它，只维护本仓库独有的流程。
- 入口为 `plugins/<plugin>/skills/<name>/SKILL.md`。YAML 的 `name` 与目录名一致，跨插件保持唯一。`description` 用简短的任务和触发词说明何时选用。相近技能按用户要的结果分工，避免对同一内容重复执行。
- 用英文写技能说明和操作步骤。产品原名、触发词、原文示例和工具输出可保留原语言。将专用资料放在技能内的 `references/`，用相对路径引用。
- `metadata.version` 使用带引号的两段版本号。新增从 `"0.1"` 开始，修改时递增。每个新版本默认 `metadata.release-status: internal`。用户明确要求发布该版本时才改为 `released`。插件版本在 `plugin.json` 中单独管理。
- 新增、改名、移动或删除技能时，同步 README 清单、相邻技能的引用和示例。修改 `better-test` 时，保持根目录 [better-test.md](better-test.md) 与插件内的文件相同。
- 改变插件名或路径时，核对 `plugin.json`、[市场清单](.agents/plugins/marketplace.json) 和安装入口。三个入口从同一份清单取插件名。

## 修改程序

- 安装逻辑集中在 [install.py](setup-service/install.py)。Bash 和 PowerShell 转发参数和退出码。保留 `--target all|codex|antigravity` 和 `--mode link|unlink|copy`。默认链接，重复运行复用同一目标。保护独立副本，解除链接时保留源码。
- Codex 链接插件的 `skills/`，Antigravity 链接整个插件。网页技能访问 `../../tools` 前先解析技能目录的真实路径。输出位置按调用者的目录解释。
- 网页工具位于 `plugins/web/tools/`。单页提取交给 Defuddle。小红书解析和下载共用 `xhs-fetch-mcp/src/` 中的源码。`omni-fetch` 直接读取源码，独立 CLI 和 MCP 使用编译产物。共享部分只依赖 Node 内置模块和本地源码。
- Tampermonkey 脚本放在 `tampermonkey/*.user.js`。元信息块包含 `@name`、`@namespace`、`@version`、`@match` 和 `@grant`。修改适用站点或安装方式时同步[脚本说明](tampermonkey/README.md)。
- 凭据、浏览器资料、个人路径、依赖目录和构建产物留在本机。测试用合成数据，示例中使用占位链接和参数。

## 按改动验证

从仓库根目录执行相关检查。依赖安装见 [README 的运行依赖](README.md#运行依赖)。

| 改动 | 检查 |
| --- | --- |
| 技能 | 核对 YAML 名称、描述、版本、发布状态和相对引用。从安装入口打开配套文件。用一个该选用的任务和一个相近但不该选用的任务检查边界。 |
| 插件清单 | 在临时 `CODEX_HOME` 下运行 `codex plugin marketplace add .` 和 `codex plugin list --marketplace cmander-skills --available --json`，核对插件名、版本和来源路径。用 `agy plugin validate plugins/<plugin> --json` 检查 Antigravity。 |
| 安装脚本 | 运行 `python setup-service/test_install.py`。确认本机有 Python、Bash 和 pwsh。测试在含空格的路径覆盖三个入口、有效和未知插件、Codex 失败退出码及链接保护。缺少的入口要说明。 |
| 网页工具 | 在受影响的工具目录执行构建或 CLI 冒烟测试。改动小红书共享代码时，先运行 `npm --prefix plugins/web/tools/xhs-fetch-mcp run build`，再运行 `node --test plugins/web/tools/tests/xhs.test.mjs`。 |
| 油猴脚本 | 用 `node --check` 检查改动文件。聚合媒体下载脚本另跑 `node --test tampermonkey/media-downloader.test.cjs`。留意缺少 `jsdom` 时跳过的用例。 |

提交前运行 `git diff --check`。已暂存时也运行 `git diff --cached --check`。核对新增文件和改名后的引用。报告实际验证范围，区分离线样例、真实站点和需要账号的操作。
