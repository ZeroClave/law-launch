## ZeroClave 桌面版

使用虚构案例测试原文脱敏和回答还原，支持粘贴文字、导入 DOCX 和带文字层的 PDF。联网检测成功后可看到模型版本与请求 ID。

| 系统 | 下载与运行 |
| --- | --- |
| Windows x64 | 下载 `ZeroClave-Windows-x64.zip`，全部解压后双击文件夹中的 `ZeroClave.exe`，保留所有配套文件。 |
| macOS · Apple 芯片 | 下载 `ZeroClave-macOS-arm64.zip`，解压后打开 `ZeroClave.app`。 |

无需安装 Node.js 或启动本地服务。两个包的 SHA-256 校验值见 `SHA256SUMS.txt`。

**数据提示**　点击「开始脱敏」后，预览中的完整明文会通过 HTTPS 发送给 ZeroClave 公开检测接口。文件解析、替换、映射管理及回答还原在本机完成。请先使用「填入示例」，并人工复核案号、姓名和其他敏感信息。退出前请完成还原。

**测试范围**　Mac 上已用虚构文档完成真实接口测试，Windows x64 包已静态核验，尚待 Windows 实机确认。Windows 包未签名，Mac 包为本地临时签名、未经公证。

[Windows x64 ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-Windows-x64.zip) · [macOS Apple 芯片 ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-macOS-arm64.zip) · [校验文件](v1.0.0/SHA256SUMS.txt)

这里保留 v1.0.0 的本地验证包。请直接下载 ZIP，或在安装 Git LFS 后检出该分支。使用 GitHub 的 Download ZIP 下载整个源码仓库时，可能只包含大文件指针。

[应用截图与使用说明](https://github.com/ZeroClave/law-launch/tree/main#readme) · [对应源码](https://github.com/ZeroClave/law-launch/tree/0d5b7a98eee3e1f7500da580b1df831a841dae29)
