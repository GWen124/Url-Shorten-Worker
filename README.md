# 020 短链 · Url Shorten Worker

一个基于 **Cloudflare Workers + KV** 的自托管短链接服务。

不依赖服务器、不需要数据库，也不需要任何前端构建框架——粘贴一个长网址，得到一小段干净的链接。

> **v2.7 黑白极简版**：界面收敛为纯粹的黑、白、灰配色，并提供跟随系统 / 浅色 / 深色三种主题。全部管理能力集中在「管理员设置」后台：全局公众默认有效期、公开创建限制、高级创建、永久链接管理以及云端白名单 / 黑名单。白名单新增「白名单公众短链永久有效」开关：默认开启；关闭后公众访问白名单域名仍可创建，但按公众默认有效期过期，只有管理员后台创建的白名单短链保持永久，旧公众白名单永久记录会立即清理。主页面永远只有面向公众的简洁表单。底层仍是重构后的 v2 Worker，旧版 KV 数据可以直接继续使用，升级方式见[从旧版本迁移](#从旧版本迁移)。

<p align="center">
  <img src="docs/screenshots/home-light.png" alt="020 短链浅色首页" width="49%">
  <img src="docs/screenshots/home-dark.png" alt="020 短链深色首页" width="49%">
</p>

## 这次优化了什么

### 更好看的 UI

- **黑白极简视觉**：中性纸白与墨黑两套主题，全站只用黑白灰；没有彩色渐变、光斑或贴纸装饰，用留白、字重、细线与柔和阴影建立层次，衬线大标题保留克制的编辑感。
- **与 HomePage 同款在线字体**：通过 Google Fonts 在线加载 `Orbitron`（英文与数字）和 `Noto Sans SC`（中文），标题、正文、表单、历史记录、二维码弹窗和页脚统一使用这套字体栈；网络或字体加载失败时自动回退到系统字体。
- **三种主题模式**：右上角主题按钮可选择 `跟随系统 / 浅色 / 深色`，并记住选择；跟随系统时会实时响应操作系统的深浅色切换。浅色是纸白配墨黑，深色是纯黑配暖白。
- **与 HomePage 统一的页脚信息**：参照仓库里的 HomePage 项目，底部只保留一行居中的 `Copyright © 2025-2026 GW124.COM • Powered by Wen`；`Wen` 链接指向 [GitHub 主页](https://github.com/GWen124)，版权年份范围会随当前年份自动更新。
- **从零手写的响应式界面**：手机、平板、桌面三档布局，已检查 320px–1920px 宽度，无横向溢出。
- **告别旧版外部依赖**：不再从 CDN 加载 Bootstrap、jQuery、Popper、blueimp-md5 或远程 `main.min.js`。核心样式、交互和二维码引擎全部内嵌进 Worker；仅在线字体样式表从 Google Fonts 加载，字体不可用时自动回退，不影响功能。
- **完整的交互反馈**：输入校验、加载状态、错误抖动、复制成功态、Toast 提示、结果面板入场动画、二维码弹窗、键盘焦点样式，并尊重 `prefers-reduced-motion`。
- **不再只有一张表单**：新增最近生成记录、短链结果面板、一键复制、原链接访问、二维码弹窗与 PNG 下载，以及重新设计的 404 页面。

<p align="center">
  <img src="docs/screenshots/result-light.png" alt="生成短链后的结果面板与本地记录" width="61%">
  <img src="docs/screenshots/qr-light.png" alt="二维码弹窗" width="35%">
</p>

<p align="center"><sub>也提供了 <a href="docs/screenshots/home-mobile.png">手机端预览图</a>。</sub></p>

### 更可靠的逻辑

| 方面 | 旧版 | 现在 |
| --- | --- | --- |
| 部署方式 | Worker 运行时还要从 jsDelivr 拉取页面和脚本 | 单个 `index.js` 内含全部代码与界面，运行时不依赖任何外部资源 |
| 数据结构 | `mode;time;url` 字符串，URL 里的分号会被截断 | JSON v2 记录，仍兼容旧记录；旧 URL 中的分号可以完整保留 |
| 短链生成 | `Math.random()`、未声明的循环变量、无限递归 | Web Crypto 无偏随机、重试与长度递增、达到上限优雅报错 |
| 链接校验 | 一条宽松正则 | `URL` 解析 + 仅允许 `http(s)`，拒绝凭据、控制字符、自指链接与黑名单域名，规范化后保存 |
| 接口语义 | 所有响应都是 HTTP 200 + `text/html`，用字符串判断错误 | 正确的 HTTP 状态码、`application/json`、稳定错误码 `{ ok, code, error }` |
| 管理认证 | 默认硬编码密码，MD5(url + password) 可重放 | 默认关闭管理功能；需显式配置 `PASSWORD` Secret。首页不再展示管理密码、自定义后缀或有效期控件；点击右上角「管理员登录」输入密码进入后台，凭证只保存在当前页面内存中。HTTPS 下传密码或 Bearer Token，SHA-256 摘要后常量时间比较 |
| 自定义后缀 | 直接写入任意 KV key，可覆盖任何记录 | 仅管理员可用；2–32 位白名单字符、自动小写、保留字校验；冲突返回 409，需 `overwrite: true` 才覆盖 |
| 有效期 | 只有全局超时 | 默认 3 天，管理员在后台修改「公众短链默认有效期」并保存后，所有访客新建的普通短链立即按新期限过期。白名单永久由后台开关控制：开启时公众与管理员的白名单短链都永久；关闭后只有管理员创建的白名单短链永久，公众白名单短链走默认有效期。黑名单禁止创建并清除旧链接；管理后台的高级创建还可为自定义后缀单独选择期限；精确判断过期，KV TTL 仅作自动清理 |
| 防滥用 | 白名单 + 演示模式 | 后台可暂停公众创建，并设置全站每日额度、每 IP 每小时 / 每日额度、公众 URL 最大长度；计数器使用带 TTL 的哈希 IP 键，不保存原始 IP。管理员后台不受限制；原有白名单、黑名单、演示模式、请求体大小限制与安全响应头保留 |
| 数据安全 | 用户输入拼进 HTML | 所有动态内容用 `textContent` 渲染；历史记录从 localStorage 读回时也会重新校验 URL 与结构 |

### 一些新想法，已经落地

- **短链二维码**：使用内嵌的 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 在浏览器本地生成，不把链接发给任何第三方二维码 API；支持下载 1024×1024 PNG。
- **独立管理员登录与后台**：普通访客只看到「粘贴 → 生成」与公开的有效期说明，页面不再出现管理密码输入框、自定义后缀或有效期下拉。点击右上角「管理员登录」，在弹窗中输入密码后进入「管理后台」，所有管理凭证只留在当前页面内存中。
- **全局公众默认有效期**：管理后台第一项就是「公众短链默认有效期」。管理员选择 10 分钟 / 1 小时 / 6 小时 / 1 天 / 3 天 / 7 天 / 30 天 / 永久并保存，值写入云端 KV；之后所有访客新建的普通短链都按该期限过期，已有短链保持不变。主页面只展示当前生效的期限，普通用户无法修改。
- **公开创建限制**：后台可关闭公众创建，或设置全站每日额度、每 IP 每小时 / 每日额度、公众 URL 最大长度，并查看今日已创建数量。全站额度按北京时间每日 0 点重置，填 `0` 表示不限；限制只作用于公众，管理员后台始终可用。
- **永久链接管理**：每条永久短链写入独立的内部索引标记，后台集中列出短后缀、目标网址、创建时间与来源（管理员创建 / 白名单永久 / 公众永久设置 / 历史遗留），支持搜索、单条立即删除，以及两次点击确认后一键清除全部永久链接。清除只删除短链记录，不改名单和期限规则；白名单移除、黑名单新增触发的清理也会同步移除标记。升级后首次打开列表会自动补登记旧永久记录。
- **白名单永久开关**：白名单卡片内提供「白名单公众短链永久有效」开关，修改后立即保存到云端；关闭时主页面公开说明立即隐藏「白名单域名永久有效」，其他访客刷新后同样隐藏，重新开启后恢复。关闭时保持白名单允许创建（含关闭演示模式时仍允许白名单目标），但公众短链按公众默认有效期过期；管理员后台创建的白名单短链继续永久。关闭瞬间会立即删除已有的公众白名单永久记录并同步清理永久索引；跳转侧也会拒绝 KV 列表尚未传播的旧公众永久记录。再次开启只影响之后的新链接，不追溯转换旧链接。
- **云端白名单 / 黑名单**：后台可添加或移除域名，支持精确域名与全部子域名。开启白名单永久开关时目标永久有效；关闭时仅管理员创建的白名单短链永久。黑名单目标禁止创建短链。首次保存时把环境变量里的名单作为种子写入 KV，之后以云端名单为准，所有设备共享。
- **移除白名单立即清理**：从白名单移除域名时，Worker 会立即扫描 KV 并删除全部指向该域名及其子域名的旧短链；跳转时还带即时吊销兜底。加入黑名单同样会清除对应旧短链。
- **高级创建也收进后台**：主页面无论是否登录都不再出现「高级选项」抽屉。管理员在「管理后台 → 高级创建」里填写目标网址、自定义后缀、自定义后缀有效期和覆盖开关；生成成功后自动关闭后台并在主页面展示结果、写入本地历史。管理员凭证仅通过 Authorization 头发送。
- **本地历史记录**：最近 6 条短链保存在当前浏览器的 localStorage，可复制、再次查看二维码、单条移除或全部清空。它只是浏览历史，不会上传到服务器；移除本地记录不会删除线上短链。
- **可访问的细节**：原生 `<dialog>`、语义化表单标签、`aria-live` 提示、键盘可操作的自定义控件、清晰的 `:focus-visible` 和减少动效支持。
- **友好的错误页**：不存在的短链不再是裸 HTML，而是与主站同一套设计语言的 404 页面。

## 功能一览

- 访客演示模式：无需密码即可缩短链接，公众随机短链默认 3 天自动过期
- 管理员登录：右上角独立登录弹窗，输入管理密码进入后台；未登录时管理功能完全隐藏
- 云端域名规则：后台管理白名单与黑名单，保存到 `LINKS` KV 的内部配置键，所有设备生效
- 白名单永久开关（默认开启）：开启时公众与管理员的白名单短链都永久；关闭后仅管理员后台创建的白名单短链永久，公众白名单短链按公众默认有效期过期，并立即清理旧公众白名单永久记录。白名单域名及子域名在关闭演示模式后仍可创建
- 黑名单域名及子域名：禁止创建短链；新加入黑名单的域名，其已有短链立即失效并清除
- 移除白名单：立即删除该域名及子域名下全部既有短链记录，重新生成的普通短链按默认有效期处理
- 管理员全局设置：后台修改并保存公众短链默认有效期，所有访客新建普通短链统一生效（10 分钟 / 1 小时 / 6 小时 / 1 天 / 3 天 / 7 天 / 30 天 / 永久）
- 公开创建限制：公众创建开关、全站每日额度（默认 300，0 不限）、每 IP 每小时（默认 10）、每 IP 每日（默认 30）、公众链接最大长度（默认 1024 字符）；后台显示今日公众已创建数量
- 永久链接后台：按来源登记当前全部永久短链，支持搜索、单条删除、二次确认一键清除全部；只清记录，不改规则
- 管理员高级创建：仅在后台内使用自定义后缀、覆盖旧链接，并为自定义后缀单独设置永久（默认）/ 1 小时 / 6 小时 / 1 天 / 3 天 / 7 天 / 30 天
- URL 长度上限、请求大小限制、旧版 KV 数据兼容
- 302 跳转，`Cache-Control: no-store`，`X-Robots-Tag: noindex, nofollow`
- 深浅色主题、响应式布局、二维码、本地历史
- 旧版 KV 数据无缝读取
- 零 npm 运行时依赖，单文件可部署
- 70+ 个自动化测试

## 部署

### 方式一：Cloudflare 控制台（最简单，无需本地构建）

1. 登录 Cloudflare Dashboard，进入 **Storage & Databases → KV**，创建一个命名空间（例如 `short-links`）。
2. 进入 **Workers & Pages**，创建一个 Worker（例如 `my-short-links`）。
3. 在该 Worker 的 **Settings → Bindings** 添加一个 **KV namespace** 绑定：
   - Variable name 必须是 **`LINKS`**
   - KV namespace 选择第 1 步创建的空间
4. 打开 Worker 的在线编辑器，用本项目根目录的 [`index.js`](index.js) 全部替换默认代码，然后 **Deploy**。
   - 这个文件已经是构建好的最终产物，内含后端和整个界面，不需要再上传其他文件。
5. 在 **Settings → Variables and Secrets** 中配置需要的变量（见下一节）。建议至少用 **Secret** 类型添加 `PASSWORD`，不要使用旧项目的默认密码。
6. 访问 `https://<你的-worker>.workers.dev/` 即可看到新界面。可在 **Settings → Domains & Routes** 绑定自定义域名。

> 方式一不需要安装 Node.js、Wrangler 或任何本地依赖，只需要浏览器和 Cloudflare 账号。

### 方式二：Wrangler CLI

```bash
# 1. 创建 KV 命名空间，把输出的 id 填入 wrangler.toml
npx wrangler kv namespace create LINKS

# 2. 复制示例配置并修改其中的 KV id
cp wrangler.toml.example wrangler.toml

# 3. 把管理密码保存为 Secret（推荐，不要写进 wrangler.toml）
npx wrangler secret put PASSWORD

# 4. 部署
npx wrangler deploy
```

本地已存在 `wrangler.toml` 时也可以直接 `npx wrangler deploy`。修改源码后需先执行 `npm run build`，再部署根目录生成的 `index.js`。

### 环境变量

管理密码和基础默认值在 Worker 的变量或 Secret 中设置；白名单 / 黑名单首次由后台保存后会持久化到 KV，此后以后台云端名单为准。代码里不再有硬编码的管理密码。

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `LINKS` | 无（必填） | KV 命名空间绑定，变量名必须为 `LINKS` |
| `PASSWORD` | 空 | 管理密码，建议设为 Secret。未配置时管理功能关闭，任何人都不能使用自定义后缀/有效期，也不会匹配旧默认密码 |
| `DEMO_MODE` | `true` | `true` 允许访客无密码创建短链；`false` 时仅管理员或白名单域名可创建。普通短链按公众默认有效期过期；白名单目标是否永久由后台开关决定，关闭演示模式不影响白名单的创建资格 |
| `SHORTEN_TIMEOUT` | `1000 * 60 * 60 * 24 * 3` | 公众短链默认有效期的初始种子，默认 3 天，单位毫秒；兼容乘法表达式；`0` 表示不过期。后台首次保存后由云端 `publicTtlSeconds` 为准，管理员可在后台随时修改并全员生效。黑名单目标禁止创建，不受此值影响；白名单公众目标仅在「白名单公众短链永久有效」开启时不受此值影响 |
| `DEFAULT_LEN` | `6` | 随机短码长度，允许 3–16，冲突时自动加长重试 |
| `REMOVE_COMPLETELY` | `true` | 是否让 KV 的 `expirationTtl` 自动清理过期记录；`false` 则保留记录但访问时仍判定为过期 |
| `WHITE_LIST` | `[]` | 白名单种子，JSON 数组或逗号分隔。匹配自身及所有子域名；白名单目标生成的短链永久有效，且在 `DEMO_MODE=false` 时仍可创建。后台首次保存名单前使用此值作为初始名单，保存后以 KV 云端名单为准 |
| `BLOCKED_HOSTS` | `[]` | 黑名单种子，JSON 数组或逗号分隔，匹配自身及所有子域名。后台首次保存名单前作为初始黑名单，保存后以 KV 云端名单为准 |
| `DEMO_NOTICE` | 见下文 | 开启演示模式时显示在界面上的提示文字 |
| `MAX_URL_LENGTH` | `4096` | 站点硬上限，也是管理员后台创建允许的最长 URL，范围 256–16384。公众通道实际取它和后台「公众链接最大长度」的较小值，后台默认 1024 |
| `CORS_ORIGIN` | `*` | API 的 `Access-Control-Allow-Origin`，部署为公开 API 时建议改为自己的前端来源 |

`DEMO_NOTICE` 默认值：

```text
注意：为防止示例服务被人滥用，故所有由 demo 网站生成的链接随时可能失效，如需长期使用请自行搭建。
```

`WHITE_LIST` 示例（可直接粘贴到 Cloudflare 变量里）：

```json
["example.com","mycompany.cn"]
```

> 后台「管理员设置」会把公众默认有效期、公开创建限制、白名单永久开关、白名单和黑名单一起保存到 `LINKS` KV 的内部配置键 `__020_settings_v1__`。首次保存后环境变量中的 `SHORTEN_TIMEOUT` / `WHITE_LIST` / `BLOCKED_HOSTS` 种子不再覆盖云端设置；删除该内部键会恢复这些种子及创建限制默认值。永久链接索引、每日/IP 配额计数器也使用 `__020_` 开头的内部键，不能作为短链后缀。

> `GITHUB_REPO` 与 `GITHUB_VERSION` 已不再需要：页面不再从 jsDelivr 的 GitHub 路径加载。

## 从旧版本迁移

1. **先备份现有 Worker 代码与 KV 数据。**
2. 把根目录新的 [`index.js`](index.js) 覆盖到 Worker 并部署。KV 绑定名继续保持 `LINKS`。
3. 旧记录仍然可读：最初的纯 URL 记录、`mode;timestamp;url` 记录、以及新 JSON 记录都会自动识别；旧演示链接的过期规则与旧版白名单记录保持兼容。新版 v2 记录按写入时的规则执行；白名单目标默认永久，受后台「白名单公众短链永久有效」开关控制。
4. 在变量/Secret 中设置新的 `PASSWORD`。旧版默认密码 `AoEiuV020 yes` 已移除，旧前端发送的 MD5 `hash` 字段也不再作为管理凭证。
5. 如之前依赖默认白名单（旧作者自己的域名），请在 Cloudflare 环境变量 `WHITE_LIST` 或登录后的管理后台中配置自己的域名。代码默认不附带任何个人域名。
6. 清空/刷新旧访问地址的缓存不是必须的，但若你使用自定义域名并配置了缓存规则，建议部署后清一次缓存再确认新页面生效。

## 本地开发与测试

要求 Node.js 20+。项目没有需要 `npm install` 的运行时依赖，二维码库已内嵌在 `src/client/vendor/`。

```bash
npm run dev     # 构建并启动 http://127.0.0.1:8787 本地预览（内存 KV）
npm test        # 构建并运行全部自动化测试
npm run build   # 从 src/ 重新生成根目录 index.html 与 index.js
```

- `npm run dev` 的本地预览密码默认为 `admin`，仅用于本机演示；数据在进程退出后消失。可用环境变量覆盖，例如：`PORT=9000 PASSWORD=my-secret npm run dev`。
- 直接打开根目录生成的 `index.html` 只能看静态界面；表单需要 Worker/本地预览服务提供 `/api/*`。
- 运行 `npm test` 时会先生成最新产物，再以真实的 Fetch `Request`/`Response` 调用生成的 Worker，并用内存 KV 覆盖 TTL、旧数据、认证、路由与错误分支。
- 根目录产物另外通过了 `wrangler deploy --dry-run` 打包检查，并在 Wrangler 的本地 workerd 运行时里实际验证了首页、创建、跳转和管理功能关闭时的响应。

### 目录结构

```text
.
├── index.js                    # 构建产物：可直接部署的单文件 Worker（后端 + 内嵌 UI）
├── index.html                  # 构建产物：内联样式/脚本的静态页面，便于预览与审阅
├── src/
│   ├── worker.js               # Worker 源码：路由、校验、KV、认证、配置
│   └── client/
│       ├── index.html          # 页面结构模板
│       ├── styles.css          # 全部视觉样式与响应式规则
│       ├── app.js              # 表单、主题、历史、复制、二维码、弹窗逻辑
│       └── vendor/qrcode.js    # qrcode-generator 2.0.4（MIT，保留原版权头）
├── scripts/
│   ├── build.mjs               # 零依赖构建脚本：把 CSS/JS/二维码库内联进 HTML 和 Worker
│   └── dev.mjs                 # 零依赖本地预览服务器（Node http + 内存 KV）
├── test/worker.test.js         # node:test 自动化测试
├── docs/screenshots/           # README 预览图
├── API.md                      # API 文档
└── wrangler.toml.example       # Wrangler 配置示例
```

**请不要直接编辑根目录的 `index.js` / `index.html`**，它们是生成文件；修改 `src/` 后运行 `npm run build` 即可。

## API

完整的请求参数、响应结构、错误码和 curl 示例见 **[API.md](API.md)**。

最简单的调用：

```bash
curl -X POST https://your-worker.workers.dev/api/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com/a/very/long/link"}'
```

```json
{
  "ok": true,
  "status": 200,
  "key": "/aB3dE9",
  "shortUrl": "https://your-worker.workers.dev/aB3dE9",
  "url": "https://example.com/a/very/long/link",
  "alias": "aB3dE9",
  "createdAt": 1766574000000,
  "expiresAt": 1766833200000
}
```

## 设计取舍与注意事项

- **KV 是最终一致的**：Cloudflare KV 写入后在其他边缘节点可能有短暂传播延迟，这是平台特性。若需要强一致的点击统计或事务，请改用 Durable Objects / D1；作为短链跳转，KV 的读多写少模型已经足够。
- **没有做点击统计**：每次跳转都写 KV 会很快耗尽免费写入额度，也会让跳转变慢，所以本版故意保持纯读跳转。本地历史只是“我生成过什么”，不是访问分析。
- **演示站防滥用**：`BLOCKED_HOSTS` 可以在应用层挡掉已知恶意域名，但公开的演示服务还应配合 Cloudflare WAF / Turnstile / 速率限制。长期自用建议设置 `DEMO_MODE=false` 并配置 `PASSWORD`。
- **管理密码的传输**：浏览器通过 HTTPS 将密码放在 POST JSON 中，或 API 客户端使用 `Authorization: Bearer`；请勿在纯 HTTP 或把密码写进 URL 查询参数。密码不会写入 KV、不会返回给前端，也不应出现在日志里。
- **二维码**：二维码只在浏览器本地由短链 URL 生成；PNG 下载是 1024×1024 的高分辨率图，并已用独立解码器验证内容与短链完全一致。
- **浏览器要求**：现代常青浏览器（Chrome / Edge / Safari / Firefox 近期版本）。原生 `<dialog>`、CSS 变量、`color-mix` 回退均已处理；非常老的浏览器不保证完整视觉效果。

## 致谢与许可

- 项目基于 [xyTom/Url-Shorten-Worker](https://github.com/xyTom/Url-Shorten-Worker) 的 [MIT](https://github.com/xyTom/Url-Shorten-Worker/blob/main/LICENSE) 实现，并由 [AoEiuV020](https://github.com/AoEiuV020) 长期维护；原版权声明保留在 [LICENSE](LICENSE) 中。
- 二维码生成使用 [Kazuhiko Arase / qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) 2.0.4，MIT License，原版权头保留在 `src/client/vendor/qrcode.js`。
- 本项目同样以 MIT License 发布。
