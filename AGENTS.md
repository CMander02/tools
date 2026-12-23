# 仓库维护说明

## 目录

- `plugins/general/` 收录跨项目和跨领域复用的 skills。`plain-rigorous-writing` 与 `visualization` 在这里。
- `plugins/ai-tools/` 收录调用其他 AI 工具和组织多工具协作的 skills。
- `plugins/web/` 收录网页内容提取和媒体下载的 skills。配套程序位于 `plugins/web/tools/`。
- `setup-service/` 提供 Python、Bash 和 PowerShell 安装入口。三个入口均支持 `--target all|codex|antigravity`（默认 `all`），从当前检出向 Codex 和 Antigravity 安装指定插件。
- `tampermonkey/` 收录浏览器端运行的 Tampermonkey 脚本（`*.user.js`）。
- `.agents/plugins/marketplace.json` 登记 Codex 可安装的插件。市场名为 `cmander-skills`。

## 修改约定

- 将 skill 放在 `plugins/<plugin>/skills/<skill-name>/SKILL.md`。YAML 中的 `name` 与目录名一致。`description` 说明用途和适用场景。
- 在 YAML 的 `metadata` 下用字符串记录 skill 版本，例如 `version: "0.1"`。插件包版本由 `plugin.json` 单独管理。更新 `better-test` 时，同步根目录的下载副本 `better-test.md`。
- 将 skill 专用的参考文档放在对应 skill 的 `references/`。引用配套文件时，使用相对于 skill 目录或插件目录的路径。检查插件安装后的副本能找到这些文件。
- 新增或移动插件时，同步核对插件的 `plugin.json`、marketplace 条目和 README。新增或移动 skill 时，更新 README 的插件清单。
- 修改安装流程时，三个入口应接受相同的插件名，并在 Codex 命令失败时返回非零退出码。
- 将 Tampermonkey 脚本放在 `tampermonkey/`，文件以 `.user.js` 结尾，并在 `==UserScript==` 元信息块中写明 `@name`、`@namespace`、`@version`、`@match` 与 `@grant` 字段。
- 将凭据、浏览器会话、个人路径、依赖目录和构建产物留在本机。

## 验证

- 提交前运行 `git diff --check`。核对新增文件、相对链接和目录移动后的引用。
- 修改插件清单后，用 Codex CLI 的 `plugin list` 核对插件名和来源路径。修改 skill 后，检查 YAML 头、目录名和配套文件路径。
- 修改安装脚本后，从含空格的检出路径检查三个入口。覆盖有效插件、未知插件和 Codex 命令失败三种情况。
- 修改网页工具后，在受影响的项目目录执行构建或 CLI 冒烟检查。需要外部账号或服务的操作按实际测试范围报告。
