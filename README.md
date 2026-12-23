# ZeroClave 桌面下载

v1.1.0 支持在同一个任务里分别处理提示词和多份文档。同一份回答可以包含来自不同材料的占位符，重新脱敏后仍能还原旧回答。

| 版本 | Windows x64 | macOS · Apple 芯片 | SHA-256 |
| --- | --- | --- | --- |
| **v1.1.0** | [Windows ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.1.0/ZeroClave-Windows-x64.zip) | [Mac ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.1.0/ZeroClave-macOS-arm64.zip) | [校验值](v1.1.0/SHA256SUMS.txt) |
| v1.0.0 | [Windows ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-Windows-x64.zip) | [Mac ZIP](https://github.com/ZeroClave/law-launch/raw/refs/heads/downloads/v1.0.0/ZeroClave-macOS-arm64.zip) | [校验值](v1.0.0/SHA256SUMS.txt) |

- **Windows**　全部解压，在 `ZeroClave-win32-x64` 中双击 `ZeroClave.exe`，请保留同目录下的其他文件。
- **Mac**　解压后打开 `ZeroClave.app`。

无需另装 Node.js 或启动本机服务。Windows 包未签名，Mac 包仅做本地临时签名，未经公证。Windows 包已静态检查，仍需实机验证。

> 点击「开始脱敏」会通过 HTTPS 把当前材料的完整明文发给 ZeroClave 公开检测接口。请先用虚构案例试用，确认有权送检后再处理真实材料。更换案件时请新建任务。

[截图与使用方法](https://github.com/ZeroClave/law-launch#readme) · [所有正式版本](https://github.com/ZeroClave/law-launch/releases)

可直接使用以上链接下载。使用 Git 克隆此分支时需要 Git LFS。
