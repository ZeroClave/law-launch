## 提示词和多份文档可以放在同一个任务里

- **分别脱敏**　导入文档会保留提示词和之前的文档。每份材料可以独立编辑、检测和复制。
- **合并复制**　复核各份脱敏结果后，按提示词、文档的顺序一次复制。修改后未重新处理的材料会暂停合并复制。
- **混合还原**　多份材料中识别到的相同原文共用占位符。重新脱敏后仍能还原旧回答。更换案件时请新建任务。

[查看三步实拍示例](https://github.com/ZeroClave/law-launch/blob/v1.1.0/README.md#用一封核对邮件试用) · [查看源码](https://github.com/ZeroClave/law-launch/tree/v1.1.0)

| 平台 | 下载与运行 |
| --- | --- |
| Windows x64 | 下载 `ZeroClave-Windows-x64.zip`，全部解压后双击 `ZeroClave.exe`，保留同目录所有文件。 |
| macOS · Apple 芯片 | 下载 `ZeroClave-macOS-arm64.zip`，解压后打开 `ZeroClave.app`。 |

无需另外安装 Node.js 或启动本机服务。两个 ZIP 的校验值见 `SHA256SUMS.txt`。附件中的 `prompt.png`、`redaction.png` 和 `restore.png` 依次展示提示词、文档脱敏与邮件还原。

> 点击「开始脱敏」会将当前材料的完整明文通过 HTTPS 发往 ZeroClave 公开检测接口。请先使用虚构材料，确认有权送检并人工复核结果。新建任务、刷新或关闭应用会清除本机映射。

Mac 版已完成真实检测及混合还原测试，仅作本地临时签名，未经公证。Windows x64 包未签名，已静态核验，尚待实机确认。
