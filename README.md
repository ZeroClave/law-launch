# ZeroClave · 律所文本脱敏与还原

在桌面应用中粘贴案情或导入 Word、PDF，让 ZeroClave 识别敏感信息。复核替换结果后，把带占位符的文字交给 AI，再将回答粘贴回来，还原当事人姓名、机构等信息。

**v1.0.0**　[下载 Windows x64 版](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-Windows-x64.zip) · [下载 macOS Apple 芯片版](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-macOS-arm64.zip) · [SHA-256 校验文件](https://github.com/ZeroClave/law-launch/blob/downloads/v1.0.0/SHA256SUMS.txt)

> **请先使用虚构示例。** 点击「开始脱敏」会通过 HTTPS 将预览框中的**完整明文**发送到 ZeroClave 公开检测接口。请在确认有权送检后再处理真实材料。桌面版暂未接入律所专用 IP 白名单。

## 打开应用

| 电脑 | 操作 |
| --- | --- |
| Windows x64 | 将 ZIP **全部解压**，进入 `ZeroClave-win32-x64` 文件夹，双击 **ZeroClave.exe**。保留同目录的 DLL、resources 和 locales 等文件。 |
| macOS · Apple 芯片 | 解压 ZIP，打开 **ZeroClave.app**。 |

如果直接下载没有开始，请打开[下载目录](https://github.com/ZeroClave/law-launch/tree/downloads/v1.0.0)，选择对应的 ZIP 文件并点击下载。GitHub 首页的「Code → Download ZIP」提供源码。

无需另装 Node.js，无需启动本机 HTTP 服务。Windows 包未签名，Mac 包只做了本地临时签名，未经公证。如遇系统拦截，请交由单位 IT 核验。Windows 版已在构建机检查程序、运行库和资源，仍需在实际 Windows 环境试用。

## 试用脱敏

1. 点击「填入示例」，或导入一份 `.docx`、文字版 `.pdf`。先核对左侧提取的文字和顺序。
2. 点击「开始脱敏」。成功后可看到检测数量、模型版本和请求 ID。检测失败时会提示错误，不会改用本地正则生成结果。
3. 逐项复核右侧文字。图中虚构案号仍可见。要补充遮盖，在左侧选中案号，点击「加入自定义词」，再重新脱敏。

![虚构借贷纠纷示例的原文、ZeroClave 检测结果及替换后的文本](docs/images/redaction.png)

## 还原回答

复制脱敏文本给 AI，提醒它原样保留每个 `【…】` 占位符。在同一窗口切换到「回答还原」，粘贴回答并点击「开始还原」。第一次试用可以直接粘贴脱敏文本，核对是否还原为原文。

![将含占位符的示例回答粘贴到左侧，在右侧还原当事人和公司名称](docs/images/restore.png)

## 数据和使用限制

- **本机处理**　解析文件、按位置及自定义词替换、保存当前任务映射、还原回答。映射仅用于当前任务。新建任务、关闭应用或覆盖映射后无法还原旧占位符。剪贴板需自行管理。
- **联网检测**　桌面应用主进程向 `https://zeroclave.com/v1/pii/detect` 发送预览原文及请求标识。原文件、文件名、单独的自定义词列表、映射表和回答不随请求发送。取消勾选替换类型不会缩减送检原文。
- **文档范围**　每次一份，最大 10 MB。Word 读取正文和表格。PDF 最多 300 页，需有文字层，不支持扫描件 OCR。原文最多 5 万字符，回答最多 20 万字符，仅输出纯文本。
- **人工复核**　请检查案号、别名、金额、日期及组合后可识别当事人的事实。已修改或缺失的占位符无法自动还原。

## 从源码构建

在 macOS 上使用 Node.js 22.12 或更高版本及系统自带的 codesign、ditto、zip、unzip。首次安装和打包需联网。命令在仓库根目录执行。

~~~sh
npm ci --ignore-scripts
npm ci --prefix electron --ignore-scripts
npm test
npm run build
npm run test:packages
~~~

应用及 ZIP 生成在 `release/`。可单独运行 `npm run build -- win32` 或 `npm run build -- darwin`。

| 命令 | 用途 |
| --- | --- |
| `npm run test:desktop` | 在打包后的应用中离线检查中文 PDF、示例和断网提示 |
| `npm run test:live` | 用虚构 Word 示例访问真实接口，验证检测、还原与任务清理 |
| `npm run screenshots` | 在 Mac 上用内置虚构案例调用真实接口并重新生成两张截图 |
| `npm run build:web` | 生成独立的联网与离线 HTML |

参阅[浏览器版本与可选白名单服务](docs/web.md)。桌面版入口位于 [electron/main.cjs](electron/main.cjs)，检测协议位于 [src/detector.js](src/detector.js)，文档解析依赖及许可声明随 [src/vendor.js](src/vendor.js) 提供。

## 发布桌面包

首页链接指向 `downloads` 分支中使用 Git LFS 存储的本机验证包。下载者使用网页下载时无需安装 Git LFS。维护者检出这一分支时需要 Git LFS。

维护者确认 `electron/package.json` 中的版本号后，可在已验收的提交上推送对应的 `publish-vX.Y.Z` 标签。[发布工作流](.github/workflows/release.yml) 会运行测试、构建两个平台的 ZIP，生成 SHA-256 校验文件，并将它们与两张效果图发布到对应的 `vX.Y.Z` 版本。普通分支推送不会触发发布。重新构建时，打包时间和临时签名可能变化，请以同一 Release 附带的校验文件为准。

如需将当前下载目录中已验证的 v1.0.0 原包发布为 Release，可以在默认分支手动运行「Publish desktop apps」，或推送 `publish-ready-v1.0.0` 标签。此路径固定读取下载分支的 `bad7666` 提交。后续版本应先更新该提交引用。工作流会核对压缩包完整性，创建或续传同名草稿，验证五个附件的大小和 SHA-256 后再发布。已发布的附件不会被覆盖。

也可在有 GitHub Release 写入权限且已登录 GitHub CLI 的开发机上执行 `node scripts/publish.cjs`。运行前请核对当前提交与本地 `release/` 中的两个 ZIP、SHA256SUMS.txt 对应。执行 `node tests/publish.cjs` 可在本机模拟发布和续传，不访问 GitHub。

仅使用 SSH 时，可以运行 `git fetch origin downloads` 和 `git show origin/downloads:release-status.json`。状态文件由独立工作流在桌面发布流程结束后生成。核对 `checked_at`、`published_at`、`draft` 和附件列表，避免将发布请求标签误作发布成功的证明。
