# ZeroClave · 律所文本脱敏与还原

把提示词和多份案卷材料分别脱敏，复核后合并复制给 AI。回答中出现的占位符可以在同一任务里一次还原。**v1.1.0 会保留已生成的映射**，修改文档后仍然能还原之前的回答。

[**下载 v1.1.0**](https://github.com/ZeroClave/law-launch/releases/tag/v1.1.0) · [校验文件](https://github.com/ZeroClave/law-launch/releases/download/v1.1.0/SHA256SUMS.txt) · [使用限制](#数据和使用限制) · [开发与测试](#开发与测试)

> **请先用虚构案例试用。** 点击「开始脱敏」会通过 HTTPS 将**当前材料的完整明文**发送到 ZeroClave 公开检测接口。请先确认有权送检。仅导入文件、切换材料或还原回答不会发起检测。

## 下载与打开

| 平台 | 下载 | 操作 |
| --- | --- | --- |
| Windows x64 | [Windows ZIP](https://github.com/ZeroClave/law-launch/releases/download/v1.1.0/ZeroClave-Windows-x64.zip) | **全部解压**，进入 `ZeroClave-win32-x64`，双击 `ZeroClave.exe`。请保留 DLL、resources 和 locales 等配套文件。 |
| macOS · Apple 芯片 | [Mac ZIP](https://github.com/ZeroClave/law-launch/releases/download/v1.1.0/ZeroClave-macOS-arm64.zip) | 解压后打开 `ZeroClave.app`。 |

两个版本均自带运行环境，无需安装 Node.js 或启动本机服务。也可从[备用下载目录](https://github.com/ZeroClave/law-launch/tree/downloads/v1.1.0)获取相同文件。GitHub 的「Code → Download ZIP」提供源码。

Windows 包未签名，Mac 包仅做本地临时签名，未经公证。遇到系统拦截时请联系单位 IT 核验。Mac 版已用虚构材料验证真实接口，Windows 版做过静态检查，仍需在 Windows 电脑上试用。

## 用一封核对邮件试用

下面三张图来自 v1.1.0 桌面版，材料和示范回答均为虚构。可以先点「填入示例」试用，也可以按以下步骤分别处理自己的提示词和文档。

### 1. 先处理提示词

在「提示词」页输入问题，点击「开始脱敏」。示例请 AI 给委托人起草核对邮件。右侧的委托人姓名和收件邮箱都已替换。每份材料各有自己的检测结果、模型版本和请求 ID。

![提示词中的林若宁和收件邮箱被替换成两个占位符](docs/images/prompt.png)

### 2. 导入文档，复核后合并复制

导入 DOCX 或文字版 PDF 会自动打开文档页，提示词仍留在原处。也可以点「＋」添加文档，粘贴文字。每份材料分别点击「开始脱敏」。

图中出借人和提示词里的委托人是同一个人。两次都识别出「林若宁」，所以沿用同一占位符。两份材料合计命中 5 处，共用 4 条映射。

![借贷案情摘要中复用委托人占位符，两份材料均已脱敏，可以合并复制](docs/images/redaction.png)

- 点击「查看映射」核对姓名、别名、案号、金额和期限等信息。发现遗漏时，选中原文并加入「自定义词」，再重新脱敏。
- 可分别复制每份结果。至少两份非空材料都已生成占位符时，点击「合并复制」会按提示词、文档的顺序拼接，材料之间空一行。
- 若有材料修改后未重新处理、检测失败或未生成替换项，合并复制会暂停。请逐份核对，避免误发原文。

### 3. 一次还原回答

将复核过的脱敏文本复制给 AI，提醒它原样保留所有 `【…】` 占位符。保持应用打开，将回答粘贴到「回答还原」，点击「开始还原」。示例邮件同时还原了来自提示词和借贷文档的两个姓名、邮箱与借款期限。

![左侧是含占位符的邮件，右侧还原两个人名、邮箱与六个月的借款期限](docs/images/restore.png)

**换案件时请点「新建任务」。** 重新脱敏、清空某份原文或移除文档，都会保留本任务的历史映射和先前回答。新建任务、刷新或关闭应用会清空全部材料、映射及回答。系统剪贴板需自行管理。

## 数据和使用限制

| 环节 | 处理范围 |
| --- | --- |
| 本机处理 | 提取文字，根据检测位置和自定义词替换，维护任务映射、合并复制和还原回答。只输出纯文本。 |
| 联网检测 | 桌面主进程向 `https://zeroclave.com/v1/pii/detect` 发送当前材料的明文和请求标识。不会附带其他材料、原文件、文件名、映射表、自定义词列表或回答。正文中的自定义词随原文送检。当前版本未接入律所专用 IP 白名单。 |
| 替换与还原 | 取消勾选替换类型不会减少送检正文。检测失败时停止处理。对同一任务内识别出的完全相同原文复用占位符，别名不会自动合并。被改动或不匹配的标记会保留原样。 |
| 输入限制 | 每次导入一份，最大 10 MB，每份最多 5 万字符。Word 读取正文与表格。PDF 最多 300 页，需有文字层，暂不支持扫描件 OCR。回答最多 20 万字符。 |

## 开发与测试

在 macOS 上使用 Node.js 22.12 或以上版本和系统自带的 codesign、ditto、zip、unzip。从仓库根目录执行以下命令。首次安装依赖和打包需联网。

~~~sh
npm ci --ignore-scripts
npm ci --prefix electron --ignore-scripts
npm test
npm run build:web
npm run test:materials
npm run build
npm run test:packages
npm run test:desktop
~~~

应用及 ZIP 输出到 `release/v1.1.0/`。可单独运行 `npm run build -- win32` 或 `npm run build -- darwin`。多材料网页测试需要本机 Chrome，桌面离线测试使用打包好的应用。

- `npm run test:live` 用虚构提示词和 Word 文档两次访问真实接口，检查占位符复用、混合还原和新任务清理。
- `npm run screenshots` 在 Mac 上用两份虚构材料调用真实检测接口，重拍三张效果图。回答使用本地示范邮件。
- 另见[浏览器版与可选白名单服务](docs/web.md)、[桌面入口](electron/main.cjs)、[检测协议](src/detector.js)和[本地还原逻辑](src/engine.js)。文档解析依赖和许可声明见 [src/vendor.js](src/vendor.js)。

## 维护者发布流程

1. 核对版本、[发行说明](docs/release.md)、三张效果图和两个平台的 ZIP。将验证包及 `SHA256SUMS.txt` 放入 `downloads` 分支对应版本目录，更新[发布工作流](.github/workflows/release.yml)中固定的下载提交。
2. 使用 SSH 推送 `publish-ready-vX.Y.Z` 标签可发布已验收的原包。推送 `publish-vX.Y.Z` 会在 macOS 上重新构建。两种方式都先校验草稿的六个附件，再发布正式版本。已发布的附件不会被覆盖。
3. 运行 `git fetch origin downloads` 和 `git show origin/downloads:release-status.json`，核对版本、提交、发布时间、草稿状态和各附件的 SHA-256。重新打包的时间和签名可能不同，应使用同一版本提供的校验文件。
