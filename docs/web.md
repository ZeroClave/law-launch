# 浏览器版本与可选白名单服务

下列配置仅用于构建网页版本，不影响 Electron 桌面版。在仓库根目录执行 `npm run build:web`，会生成两种单文件页面。

浏览器直接打开联网版 HTML 时，来自本地文件的 Origin 通常为 `null`。若远端不接受对应的跨域预检，浏览器会在发送正文前中止请求。使用桌面版可以由主进程直接发送 HTTPS 请求。请勿关闭浏览器的安全检查。

若需验证网关对本地文件的支持，可执行 `node tests/live-direct.cjs`。它会用内置虚构示例访问线上 ZeroClave。请核对返回的模型版本和请求 ID。

## 其他构建

| 文件 | 处理方式 |
| --- | --- |
| ZeroClave.html | 单文件直连 ZeroClave 检测，浏览器替换和还原 |
| offline/ZeroClave.html | 独立的断网演示版，仅本机规则。示例有 6 条映射、7 处替换，不代表 ZeroClave 返回的检测结果 |
| dist/ZeroClave.html | 配置 ZC_API_ORIGIN 才生成，调用下述专用服务，在服务器校验 IP、脱敏并返回映射 |

所有模式都需要人工复核姓名、别名、机构、金额、日期和可识别当事人的事实组合。检测成功不代表已消除全部敏感信息。

每次处理一份最大 10 MB 的文件。Word 读取正文和表格，正文 XML 最多 16 MB，不含页眉、页脚、批注或脚注。PDF 最多 300 页，图片页无法识别，多栏可能错序。原文最多 5 万字符、5,000 处替换，回答最多 20 万字符。每次任务可设 100 个自定义词，每个最多 120 字符。只输出纯文本。

## 可选的律所白名单服务部署

此节只适用于 dist 目录的律所版。本目录包含可独立运行的 Node.js 服务，不需要在律所电脑安装服务器。以下均为部署示例，地址和 IP 需替换。代码未部署到线上。

### 1. 在服务器配置入口

直接让 Node.js 接收客户端的 TLS 连接，提供与服务域名匹配的证书链和私钥。白名单为逗号分隔的 IPv4、IPv6 地址或 CIDR。启动入口必须配置白名单。IP 判断仅使用 TCP 对端地址，忽略转发头。若前方有反向代理或负载均衡，请先在能看到真实客户端地址的入口落实白名单，勿直接将代理地址当作律所出口。

~~~sh
export ZC_TLS_CERT=/path/to/fullchain.pem
export ZC_TLS_KEY=/path/to/private-key.pem
export ZC_ALLOW_IPS=192.0.2.45,2001:db8:1::/64
export ZC_BIND=0.0.0.0
export ZC_PORT=9443
node server/start.cjs
~~~

服务支持本地文件页面的 Origin 为 null 的跨域预检。这个值不证明页面身份，出口白名单覆盖同一出口下的所有使用者。接口不使用浏览器凭据。应用不写入原文或映射日志，不持久化映射，响应带 no-store。部署时另行核对入口日志与检测服务的数据处理配置。

### 2. 按需配置现有检测服务

默认在服务端使用内置规则。如需叠加已有 ZeroClave 检测，在启动服务前将 ZC_DETECT_URL 设为获准使用的完整 HTTPS 检测地址，路径通常为 /v1/pii/detect。开启后每次请求的原文也会发往该检测服务。离线 HTML 不读取此变量。

检测接口只返回敏感位置。配套服务按 Unicode 码点换算索引，再与规则命中项合并，统一生成占位符。检测不完整、超时或结构异常时停止处理，避免将不完整结果当成成功。使用直连检测接口时，需要客户端自行执行替换。

### 3. 构建正式 HTML

在开发机上运行下列命令，把正式服务的 HTTPS 主机及端口固定在页面和连接策略中。示例域名仅作说明。拷贝生成的 dist/ZeroClave.html 即可交付，服务器私钥和 IP 白名单不会打包到网页里。

~~~sh
ZC_API_ORIGIN=https://redaction.example.org:9443 node scripts/build.cjs
~~~

不配置 ZC_API_ORIGIN 时，执行 node scripts/build.cjs 同时生成根目录的直连版和 offline 目录下的离线版。页面内嵌 JSZip、PDF.js、中文字符映射和相关许可。仅在重新打包文件解析库时才需要完整的 jszip@3.10.1 与 pdfjs-dist@5.6.205，并先运行 node scripts/vendor.cjs。

### 4. 接口约定

POST /v1/pii/redact，Content-Type 为 application/json，最大 512 KiB。请求可省略 rules 和 terms，默认启用全部内置规则。示例使用虚构内容。

~~~json
{"text":"委托人：张三。","rules":["姓名"],"terms":[]}
~~~

~~~json
{"masked_text":"委托人：【姓名_01_Q7Z4PC3K2RTX】。","mapping":[{"token":"【姓名_01_Q7Z4PC3K2RTX】","value":"张三","kind":"姓名"}]}
~~~

响应中的 mapping 含有明文，只用于本次核对和还原。每次生成新映射都使用新的随机任务标识。客户端不自动重试或跟随重定向。关闭页面或取消请求无法撤回已发送的内容。

### 5. 开发验证

以下测试使用合成数据。浏览器测试另需 Playwright 和本机 Chrome，文件测试还需 JSZip 和 pdf-lib。以下测试不向外部发送信息，直连页面的检测响应由测试代码模拟。

~~~sh
node scripts/build.cjs
node tests/engine.cjs
node tests/redact.cjs
node tests/direct.cjs
node tests/standalone.cjs
node tests/import.cjs
node tests/flow.cjs
node tests/state.cjs
~~~

开发者如需另外测试 HTTPS 及白名单，可用下列命令。测试在临时目录生成专用页面和证书，使用回环端口，不修改离线版。

~~~sh
node tests/detector.cjs
node tests/https.cjs
node tests/start.cjs
node tests/flow.cjs --https
node tests/state.cjs --https
node tests/network.cjs
~~~
