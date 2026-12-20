# Tampermonkey 脚本

本目录存放浏览器端运行的 Tampermonkey 脚本。

## 脚本清单

| 名称 | 文件 | 适用站点 | 功能说明 |
| --- | --- | --- | --- |
| 聚合媒体下载 | [media-downloader.user.js](media-downloader.user.js) | X、B 站动态、小红书笔记、微博、Pixiv | 下载原尺寸图片、视频、动图、实况照片和 Pixiv 小说，支持分站子目录、命名模板、图片 XMP 元数据写入与分享链接清理 |
| NotebookLM 思维导图工具 | [notebook-mindmap.user.js](notebook-mindmap.user.js) | Gemini Notebook（NotebookLM） | 一键展开与收起，预览、复制和下载 Markdown，下载导图图片 |

## 目录约定

- 单文件脚本命名为 `tampermonkey/<script-name>.user.js`。
- 含配套资源或独立说明的脚本放在 `tampermonkey/<script-name>/` 子目录，入口文件命名为 `tampermonkey/<script-name>/<script-name>.user.js`。
- 每个 `.user.js` 文件头部的 `==UserScript==` 元信息块必须包含 `@name`、`@namespace`、`@version`、`@description`、`@match` 与 `@grant` 字段。
- 提交的 `.user.js` 文件不应包含个人账号凭据、Cookie 或私有接口密钥。浏览器端运行时配置可通过 `GM_getValue` 与 `GM_setValue` 在本地读写。

## 安装

1. 在浏览器中安装 Tampermonkey 扩展。
2. 打开 Tampermonkey 管理面板，在实用工具中导入本地 `.user.js` 文件，或在浏览器中访问对应 `.user.js` 文件的 GitHub Raw 链接以打开安装确认页。

## NotebookLM 思维导图工具

1. 导入 [notebook-mindmap.user.js](notebook-mindmap.user.js)，在 NotebookLM 的 Studio 中打开已有的思维导图。
2. 在导图工具栏使用「全部展开」或「全部收起」。点击「Markdown」切换到 Markdown 视图。
3. 点击「复制 Markdown」复制全文，或点击「下载」选择 Markdown 树或图片。

普通视图和展开视图均可使用。复制与下载的 Markdown 包含相同的 YAML 头，记录笔记本链接、原始来源链接和摘要。

## Tampermonkey 下载配置

使用脚本的「Chrome 下载目录」模式时，在 Tampermonkey 管理面板打开「设置 → 下载 BETA」。若看不到「下载 BETA」，先将「配置模式」切换为「高级」。

1. 如需指定子文件夹、询问保存位置或设置重名处理，将「下载模式」设为「浏览器 API」，保存并授予 Chrome 下载权限。
2. 如果脚本提示扩展名受限，在「文件扩展名白名单」中另起一行添加报错中的扩展名，例如 `.epub`，然后保存并重试。

使用「手动选择本地文件夹」时，按 Chrome 提示授权所选文件夹即可。

## 聚合媒体下载设置

[通过 GitHub 安装或更新聚合媒体下载](https://raw.githubusercontent.com/CMander02/tools/main/tampermonkey/media-downloader.user.js)。油猴会按设置的间隔检查 `main` 上的版本。需要立即检查时，在管理面板打开「聚合媒体下载 → 设置」，点击「检查用户脚本的更新」。更新完成后刷新媒体页面。发布前应对比已安装版本和仓库版本，确保新版的 `@version` 高于两者。

- 右键下载按钮可打开当前平台的设置。修改或恢复默认值后，点击「保存设置」生效。输入无效时，脚本会提示并保留上一次有效值。
- **Chrome 下载目录**。X、B 站、小红书、微博和 Pixiv 的默认子文件夹分别为 `X`、`Bilibili`、`小红书`、`微博` 和 `Pixiv`。在 `chrome://settings/downloads` 查看下载目录。如果已经是 `Downloads/Chrome`，填写 `X` 即可保存到 `Downloads/Chrome/X`。留空并保存可直接使用下载目录。若弹出保存对话框，以最终选择为准。
- 从旧版升级时，脚本会将 X 的空模板和单独的 `%platform%` 改为本站默认值。对于 `Chrome/X`、`Chrome/%platform%` 等以本站名称或平台变量开头的旧模板，脚本会移除多余的 `Chrome/`，统一站点名称并保留下级目录。保存设置后可自行修改。已有文件不会移动。
- **手动选择本地文件夹**。选择 `Downloads/Chrome/X` 并留空本地子文件夹即可直接写入该目录。也可选择上级文件夹，填写相对子目录，下载时自动创建。各站点分别记住所选文件夹，Chrome 可能再次询问写入权限。切换方式会保留 Chrome 子文件夹模板。
- B 站嵌入的动态列表优先通过当前标签页的主页面处理下载和设置。如果主页面尚未就绪，手动选择本地文件夹模式会尝试打开动态详情页。若该页面已有文件夹写入权限，下载会自动继续。
- X 的下载按钮位于分享按钮旁。脚本从页面数据和后续加载的帖子中读取 MP4 地址，按视频画质设置选择文件。若脚本启动较晚，默认会在下载时读取对应的 X 帖子页，必要时再查询公开嵌入服务。可在「X 引用帖」中关闭补充查询。
- 下载范围按图片、视频、动图和实况照片分组，并显示常见格式。原尺寸和图片元数据位于图片设置中。脚本保留平台提供的实际格式，不转换文件。视频画质及视频 JSON 设置也适用于动图或实况片段。
- 每个平台单独保存设置。B 站下载动态和图文中的图片。小红书的 `all` 按钮下载整篇笔记，实况照片的静态部分与动态部分分别由图片、实况照片设置控制。微博支持图文、视频和转发内容，可在「微博转发」中设置转发深度和命名来源。
- B 站和 X 的默认文件名都包含日期、作者、帖子 ID、媒体类型和同类型序号及总数。B 站使用作者显示名，X 使用用户名。等于旧版 B 站默认值的模板会自动使用新版默认值。

## WebDAV

在 Tampermonkey 管理面板打开「聚合媒体下载 → 存储」，保留已有设置，在顶层添加 `webdav-settings-v1` 对象。将 WebDAV 目录的 HTTPS 地址填入 `endpoint`，分别在 `username` 和 `password` 填写凭据。保存后刷新媒体页面。若首次安装时没有「存储」标签，先在任一支持的网站上打开脚本设置并保存一次。

在网站上右键下载按钮，填写本机设备名，选择以下一种方式，点击「检查连接」并保存设置。首次连接时，按 Tampermonkey 提示授权自己的 WebDAV 域名。

- **仅上传**。下载方式选择「上传到 WebDAV」。
- **本地保存并上传**。选择 Chrome 下载目录或本地文件夹，打开「本地保存后上传到 WebDAV」。后台上传默认关闭，开关和设备名由各站点共用。上传在当前标签页进行，请等上传结束后再关闭或刷新页面。

设置设备名后，本地和远程文件名默认添加设备名前缀。可在文件名模板中用 `%device%` 指定位置。远程子文件夹模板独立于本地目录。服务器地址和凭据只在油猴存储中配置，不要写入脚本或提交存储备份。

## Pixiv

- 打开作品或小说详情页，点击右下角的下载按钮。Pixiv 默认直接写入本地文件夹。首次下载时选择用于保存 Pixiv 内容的文件夹，例如 `Downloads/Chrome/Pixiv`。脚本会记住所选文件夹，右键下载按钮可重新选择。
- 插画和漫画按页下载。默认文件名沿用 X 的结构，包含日期、作者显示名、作品 ID、媒体类型、序号和总数。可在命名模板中添加 `%medianame%` 或 `%postname%` 来使用 Pixiv 原文件名或作品标题。动图保存为帧 ZIP 和 JSON 文件，JSON 中的 `frames` 记录每帧文件名和时长，单位为毫秒。
- 图片默认写入 Pixiv 标题、作者、标签、说明、发布日期和来源链接。脚本将这些字段写入独立的 XMP 命名空间。已有标准 XMP 字段时保留原值，缺少标准字段时填入对应 Pixiv 值。PNG 的作者文本块、EXIF 和图像数据均保留。遇到无法合并的 XMP 时，脚本保存原图和同名 JSON。
- 小说默认保存为 EPUB，可在设置中切换为 UTF-8 TXT。EPUB 内含封面、正文插图和书籍元数据。TXT 在同一目录保存图片，并在正文中标注文件名。图片按所选元数据模式保存小说的标题、作者、标签和来源链接。
- 可在设置中改用 Chrome 下载目录，默认的相对子文件夹是 `Pixiv`。使用这项设置下载 EPUB 时，将 `.epub` 加入 Tampermonkey 的文件扩展名白名单。若 IDM 等扩展使 Chrome 忽略配置的子文件夹和文件名，请改用「手动选择本地文件夹」。

## 验证

运行 `node --test tampermonkey/media-downloader.test.cjs`，检查下载路径、WebDAV 连接、文件夹恢复、Pixiv 多图下载及小说导出。若 Node 能加载 `jsdom`，还会检查 X 新旧操作栏、引用帖和图片查看器中每个按钮对应的帖子。Chrome 中还需实测 Tampermonkey 下载权限、平台媒体读取和文件保存。
