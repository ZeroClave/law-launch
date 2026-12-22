## ZeroClave 桌面版

使用虚构案例测试原文脱敏和回答还原，支持粘贴文字、导入 DOCX 和带文字层的 PDF。联网检测成功后可看到模型版本与请求 ID。

| 系统 | 下载与运行 |
| --- | --- |
| Windows x64 | 下载 `ZeroClave-Windows-x64.zip`，全部解压后双击文件夹中的 `ZeroClave.exe`，保留所有配套文件。 |
| macOS · Apple 芯片 | 下载 `ZeroClave-macOS-arm64.zip`，解压后打开 `ZeroClave.app`。 |

无需安装 Node.js 或启动本地服务。两个包的 SHA-256 校验值见 `SHA256SUMS.txt`。

**数据提示**　点击「开始脱敏」后，预览中的完整明文会通过 HTTPS 发送给 ZeroClave 公开检测接口。文件解析、替换、映射管理及回答还原在本机完成。请先使用「填入示例」，并人工复核案号、姓名和其他敏感信息。退出前请完成还原。

**测试范围**　Mac 上已用虚构文档完成真实接口测试，Windows x64 包已静态核验，尚待 Windows 实机确认。Windows 包未签名，Mac 包为本地临时签名、未经公证。
