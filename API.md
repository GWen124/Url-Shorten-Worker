# 020 短链 API 文档（v2）

通过 HTTP API 可以用程序创建和管理短链。所有接口都运行在你部署的 Worker 地址下，例如 `https://url.example.com` 或 `https://your-worker.workers.dev`。

- 请求与响应均为 UTF-8。
- JSON 接口的响应类型为 `application/json; charset=utf-8`。
- 成功用 `ok: true` 表示；失败用真实的 HTTP 4xx/5xx 状态码，并返回 `{ "ok": false, "code": "...", "error": "..." }`。
- 请使用 HTTPS。管理密码只应放在请求体或 `Authorization` 头中，不要放进 URL 查询参数。

## 目录

- [创建短链 `POST /api/shorten`](#创建短链)
- [旧版入口 `POST /`](#旧版入口)
- [运行时信息 `GET /api/info`](#运行时信息)
- [健康检查 `GET /api/health`](#健康检查)
- [访问短链 `GET /:key`](#访问短链)
- [错误码](#错误码)
- [有效期与 KV 存储](#有效期与-kv-存储)

## 创建短链

```http
POST /api/shorten
Content-Type: application/json
```

旧版本使用的 `POST /` 仍保留为兼容别名，请求体与响应相同。

### 请求参数

| 参数 | 类型 | 必须 | 说明 |
| --- | --- | --- | --- |
| `url` | string | 是 | 目标网址，必须以 `http://` 或 `https://` 开头。会去除首尾空白并用 `URL` 规范化；不能包含用户名/密码，不能指向当前短链站点自身。长度上限由 `MAX_URL_LENGTH` 控制，默认 4096 |
| `key` | string | 否 | 自定义后缀，仅管理员可用。会去除空白并转小写，需为 2–32 位小写字母、数字、`-` 或 `_`，且以字母或数字开头。`alias` 可作为同义词；留空则随机生成 |
| `expiresIn` | number \| string | 否 | 仅管理员可用。有效期秒数，非零时至少 60 秒、最多 10 年（315360000 秒）。指定 `key` 时：省略或 `0` 表示自定义后缀永久有效；传非零秒数则按该值过期。未指定 `key` 时：省略表示继续使用公众默认有效期（`SHORTEN_TIMEOUT`，默认 3 天）；传非零秒数可覆盖本条随机短链的有效期；显式传 `0` 表示改为永久。访客传非零值仍返回 403 |
| `overwrite` | boolean | 否 | 仅管理员且指定 `key` 时生效。默认 `false`：后缀已存在且未过期时返回 409；设为 `true` 才覆盖原记录 |
| `password` | string | 否 | 管理密码。也可以用 `Authorization: Bearer <password>` 请求头，二者同时存在时以请求头为准 |
| `hash` | string | 否 | **已废弃**。旧版的 `md5(url + password)` 凭证不再被接受 |

> 普通访客不需要也不能指定 `key` 或非零的 `expiresIn`，其随机短链自动使用公众默认有效期。更改任何有效期或使用自定义后缀都需要管理员凭证。如果请求中带了任何非空密码或 Bearer 凭证但验证失败，会直接返回 401，而不会悄悄降级为访客请求。

管理密码对应的 Worker 配置项是 `PASSWORD`（推荐用 Secret）。**未配置 `PASSWORD` 时管理功能完全关闭**：既不存在默认密码，也不能使用自定义后缀或有效期；此时携带密码会得到 403 `ADMIN_DISABLED`。

### 成功响应

HTTP `200 OK`：

```json
{
  "ok": true,
  "status": 200,
  "key": "/launch-2026",
  "shortUrl": "https://url.example.com/launch-2026",
  "url": "https://example.com/launch",
  "alias": "launch-2026",
  "createdAt": 1766574000000,
  "expiresAt": null
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `ok` | boolean | 恒为 `true` |
| `status` | number | 兼容旧客户端，固定为 `200`（与 HTTP 状态一致） |
| `key` | string | 短链路径，带前导 `/`，兼容旧客户端 |
| `shortUrl` | string | 可直接使用的完整短链，基于本次请求的 `origin` 拼接 |
| `url` | string | 规范化后实际保存的目标网址 |
| `alias` | string | 不带 `/` 的实际后缀（随机或自定义） |
| `createdAt` | number | 创建时间，Unix 毫秒 |
| `expiresAt` | number \| null | 过期时间（Unix 毫秒）；`null` 表示永久 |

`expiresAt` 规则：

- 公众默认：普通访客或未指定自定义后缀，且未传 `expiresIn`：`createdAt + SHORTEN_TIMEOUT`（默认 3 天）；`SHORTEN_TIMEOUT=0` 时为 `null`。该规则适用于所有新版短链，包括目标域名命中白名单的短链；白名单不再豁免过期。
- 管理员自定义后缀：未传 `expiresIn` 或传 `0` 时 `null`（永久）；传非零值时为 `createdAt + expiresIn * 1000`。
- 管理员未填自定义后缀：可传非零 `expiresIn` 覆盖本条随机短链的公众默认有效期；显式传 `0` 则改为永久。管理员省略 `expiresIn` 时仍使用公众默认有效期。

### 访客示例

```bash
curl -X POST https://url.example.com/api/shorten \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com/a/very/long/path?utm_source=newsletter"}'
```

```json
{
  "ok": true,
  "status": 200,
  "key": "/aB3dE9",
  "shortUrl": "https://url.example.com/aB3dE9",
  "url": "https://example.com/a/very/long/path?utm_source=newsletter",
  "alias": "aB3dE9",
  "createdAt": 1766574000000,
  "expiresAt": 1766833200000
}
```

### 管理员示例

```bash
export SHORT_PASSWORD='your-secret'
curl -X POST https://url.example.com/api/shorten \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $SHORT_PASSWORD" \
  -d '{"url":"https://example.com/launch","key":"Launch-2026","expiresIn":604800}'
```

- `key` 被规范化为 `launch-2026`。
- `key` 为自定义后缀，未传 `expiresIn` 时默认永久；示例中的 `expiresIn: 604800` 表示按自定义有效期 7 天后过期。
- 再次提交同一个 `key` 且不带 `overwrite` 会返回 409；确认要替换时加上 `"overwrite": true`。

也可以把密码放在请求体里（同样必须走 HTTPS）：

```json
{
  "url": "https://example.com/launch",
  "key": "launch",
  "password": "your-secret"
}
```

### 被拒绝的常见情况

| 情况 | HTTP | `code` |
| --- | --- | --- |
| `url` 为空、格式错误、非字符串 | 400 | `INVALID_URL` |
| 非 `http(s)` 协议、带用户名密码、含控制字符 | 400 | `INVALID_URL` |
| 指向当前短链站点自身 | 400 | `SELF_LINK` |
| 超过 `MAX_URL_LENGTH` | 400 | `URL_TOO_LONG` |
| 目标域名命中 `BLOCKED_HOSTS` | 400 | `BLOCKED_HOST` |
| 自定义后缀格式不合法 | 400 | `INVALID_ALIAS` |
| 自定义后缀为保留字（`api`、`admin`、`favicon`、`index`、`robots`） | 400 | `RESERVED_ALIAS` |
| 有效期无效（负数、非数字、1–59 秒、超过 10 年） | 400 | `INVALID_EXPIRY` |
| 访客尝试指定非零 `expiresIn`（即使未指定 `key`） | 403 | `ADMIN_REQUIRED` |
| 请求体不是 JSON 对象 / 为空 / 语法错误 | 400 | `INVALID_JSON` |
| 请求体超过 32 KiB | 413 | `PAYLOAD_TOO_LARGE` |
| 密码错误或 Authorization 格式错误 | 401 | `INVALID_PASSWORD` |
| 配置了密码但访客尝试使用自定义后缀或有效期 | 403 | `ADMIN_REQUIRED` |
| 携带密码但站点未配置 `PASSWORD`，或访客尝试管理功能且站点未配置密码 | 403 | `ADMIN_DISABLED` |
| `DEMO_MODE=false` 且访客目标不在白名单 | 403 | `DEMO_DISABLED` |
| 自定义后缀已存在且没有 `overwrite: true` | 409 | `ALIAS_TAKEN` |
| Worker 未绑定 `LINKS` KV | 500 | `KV_NOT_BOUND` |
| KV 写入失败 | 503 | `KV_WRITE_FAILED` |
| 连续生成随机 key 仍失败 | 503 | `KEY_GENERATION_FAILED` |

错误响应示例：

```json
{
  "ok": false,
  "status": 409,
  "code": "ALIAS_TAKEN",
  "error": "这个后缀已被占用，换一个试试，或勾选覆盖已有短链。"
}
```

## 旧版入口

`POST /` 与 `POST /api/shorten` 完全等价，方便旧脚本只改域名继续使用。旧版响应里的 `status`、`key` 字段仍然存在。但请注意两处有意的不兼容：

1. 失败时不再返回 HTTP 200 或字符串 `": Error: ..."`；请根据 HTTP 状态和 `ok` 字段判断。
2. 旧前端发送的 MD5 `hash` 不再代表管理员身份；请迁移到 `password` 或 Bearer。

## 运行时信息

```http
GET /api/info
```

返回前端展示需要的公开配置，不包含密码、白名单、黑名单或 KV 内容。

```json
{
  "ok": true,
  "name": "020 短链",
  "version": "2.3.1",
  "demoMode": true,
  "notice": "注意：为防止示例服务被人滥用，故所有由 demo 网站生成的链接随时可能失效，如需长期使用请自行搭建。",
  "defaultTtlMs": 259200000,
  "defaultLen": 6,
  "adminEnabled": true,
  "maxUrlLength": 4096
}
```

## 健康检查

```http
GET /api/health
```

```json
{
  "ok": true,
  "status": 200,
  "version": "2.3.1",
  "time": "2026-12-24T11:00:00.000Z"
}
```

该接口不会写入 KV，也不检查 KV 的读写配额；它用于确认 Worker 本身可以响应。

## 访问短链

```http
GET /:key
```

- 记录存在且未过期：`302 Found`，`Location` 为目标网址；响应带 `Cache-Control: no-store`、`Referrer-Policy: no-referrer`、`X-Robots-Tag: noindex, nofollow`。`HEAD` 行为相同但无响应体。
- 记录不存在、已过期或数据损坏：返回 404 的 HTML 错误页。
- 支持旧版 KV 数据：纯 URL、`mode;timestamp;url`、以及新版 JSON。
- 自定义后缀会自动转为小写，因此 `/Launch-2026` 对应的实际 key 是 `launch-2026`；访问时大小写敏感。

## 跨域（CORS）

- 所有路径的 `OPTIONS` 请求返回 `204 No Content`。
- JSON API 响应带 `Access-Control-Allow-Origin`、`Access-Control-Allow-Methods: GET, POST, OPTIONS`、`Access-Control-Allow-Headers: Content-Type, Authorization`、`Access-Control-Max-Age: 86400`。
- 默认来源是 `*`；设置 `CORS_ORIGIN` 为具体来源后响应会带 `Vary: Origin`。
- 302 跳转是给浏览器导航用的，不依赖 CORS。

## 有效期与 KV 存储

新版记录以 JSON 保存在 KV 中，大致结构：

```json
{
  "v": 2,
  "url": "https://example.com/launch",
  "createdAt": 1766574000000,
  "owner": "admin",
  "expiresAt": 1766833200000
}
```

- `owner` 为 `admin` 或 `guest`，仅用于说明来源。
- 当 `REMOVE_COMPLETELY=true`（默认）且记录有 `expiresAt` 时，写入 KV 会带 `expirationTtl = max(60, ceil((expiresAt - now) / 1000))`，让 Cloudflare 自动清理。KV 的 TTL 最小为 60 秒，所以短于 60 秒的全局超时只影响 TTL 粒度，真正是否过期始终由 `expiresAt` / `SHORTEN_TIMEOUT` 精确判断。
- 当 `REMOVE_COMPLETELY=false` 时不设置 KV TTL，也不在访问过期记录时删除它，方便在后台查看历史写入；但访问仍返回 404，占用的 key 在自定义后缀冲突检查中视为已过期、可以被重新占用。
- 旧数据兼容规则：`mode=0` 视为管理员永久；其他 `mode` 的旧记录按当前 `SHORTEN_TIMEOUT`、创建时间及读取时的白名单动态判断（旧版白名单记录继续永久）；最初的纯 URL 记录视为永久。新版 v2 记录始终以写入时的 `expiresAt` 为准，不再因白名单而免除过期。
- 说明：Cloudflare KV 是最终一致存储，写入后其他边缘位置可能有短暂传播延迟。本服务不在跳转时写 KV，因此没有内置点击次数统计。

## 备注

- 请求体大小上限 32 KiB，超过返回 413。
- JSON 解析失败、空请求体或非对象 JSON 返回 400。
- 其他方法或未知 `/api/*` 路径分别返回 405 / JSON 404；未知页面路径返回友好的 HTML 404。
- API 不会在响应中回显密码。
