# 020 短链 API 文档（v2）

通过 HTTP API 可以用程序创建和管理短链。所有接口都运行在你部署的 Worker 地址下，例如 `https://url.example.com` 或 `https://your-worker.workers.dev`。

- 请求与响应均为 UTF-8。
- JSON 接口的响应类型为 `application/json; charset=utf-8`。
- 成功用 `ok: true` 表示；失败用真实的 HTTP 4xx/5xx 状态码，并返回 `{ "ok": false, "code": "...", "error": "..." }`。
- 请使用 HTTPS。管理密码只应放在请求体或 `Authorization` 头中，不要放进 URL 查询参数。

## 目录

- [创建短链 `POST /api/shorten`](#创建短链)
- [旧版入口 `POST /`](#旧版入口)
- [管理员登录 `POST /api/admin/login`](#管理员登录)
- [管理员云端设置 `GET/POST /api/admin/settings`](#管理员云端设置)
- [永久链接管理 `GET/POST /api/admin/permanent`](#永久链接管理)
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
| `expiresIn` | number \| string | 否 | 仅管理员可用。有效期秒数，非零时至少 60 秒、最多 10 年（315360000 秒）。指定 `key` 时：省略或 `0` 表示自定义后缀永久有效；传非零秒数则按该值过期。未指定 `key` 时：省略表示继续使用普通短链默认有效期（云端 `publicTtlSeconds`，初始种子为 `SHORTEN_TIMEOUT`，默认 3 天）；传非零秒数可作为程序化接口的单条覆盖；显式传 `0` 表示改为永久。网页端只在管理后台提供全局默认值和自定义后缀设置。目标命中白名单时：后台「白名单公众短链永久有效」开启或请求持有效管理员凭证则永久有效；开关关闭且为访客请求时按普通默认有效期。目标命中黑名单时直接返回 400。访客传非零值仍返回 403 |
| `overwrite` | boolean | 否 | 仅管理员且指定 `key` 时生效。默认 `false`：后缀已存在且未过期时返回 409；设为 `true` 才覆盖原记录 |
| `password` | string | 否 | 管理密码。也可以用 `Authorization: Bearer <password>` 请求头，二者同时存在时以请求头为准 |
| `hash` | string | 否 | **已废弃**。旧版的 `md5(url + password)` 凭证不再被接受 |

> 普通访客不需要也不能指定 `key` 或非零的 `expiresIn`，其随机短链自动使用默认有效期。更改任何有效期、使用自定义后缀或调用后台接口都需要管理员凭证。如果请求中带了任何非空密码或 Bearer 凭证但验证失败，会直接返回 401，而不会悄悄降级为访客请求。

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

- **白名单与永久开关**：目标主机命中白名单（精确匹配或其任意子域名）时，`whitelistPermanentEnabled` 开启（默认）则无论访客或管理员都 `expiresAt: null` 永久有效；开关关闭后，仅管理员凭证创建的白名单短链永久，访客创建的白名单短链按当前公众默认有效期保存（若公众默认值为 `0`，仍按该独立设置永久）。白名单始终保留创建资格，不受 `DEMO_MODE=false` 限制。
- **黑名单拒绝**：目标主机命中黑名单（精确匹配或其任意子域名）时返回 400 `BLOCKED_HOST`，不会创建记录。
- **黑名单优先于旧记录**：加入黑名单后，指向该域名及子域名的已有短链立即失效并清除；从白名单移除后，旧的永久记录也不再有效。
- **普通默认**：非白名单目标，未传 `expiresIn` 时使用 `createdAt + 当前公众默认有效期`。该值来自云端设置的 `publicTtlSeconds`（初始种子 `SHORTEN_TIMEOUT`，默认 3 天）；为 `0` 时 `expiresAt: null`。管理员修改并保存后，所有访客新建的普通短链立即生效。
- **管理员自定义后缀**：非白名单目标且指定 `key`，未传 `expiresIn` 或传 `0` 时 `null`（永久）；传非零值时为 `createdAt + expiresIn * 1000`。
- **管理员随机短链**：非白名单目标未指定 `key`，省略 `expiresIn` 时走当时的全局公众默认值。程序化 API 仍可传非零 `expiresIn` 单条覆盖，或显式传 `0` 改为永久；网页管理后台的「高级创建」不提供随机短链单条覆盖。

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
| 超过站点 `MAX_URL_LENGTH` 或公众通道的 `publicMaxUrlLength`（取较小值） | 400 | `URL_TOO_LONG` |
| 管理员已暂停公众创建，访客仍尝试创建 | 403 | `PUBLIC_CREATE_DISABLED` |
| 全站今日公众创建额度已用完 | 429 | `GLOBAL_DAILY_LIMIT_REACHED` |
| 当前 IP 今日创建额度已用完 | 429 | `IP_DAILY_LIMIT_REACHED` |
| 当前 IP 本小时创建次数已达上限 | 429 | `IP_HOURLY_LIMIT_REACHED` |
| 目标域名命中黑名单（`BLOCKED_HOSTS` 种子或后台黑名单） | 400 | `BLOCKED_HOST` |
| 自定义后缀格式不合法 | 400 | `INVALID_ALIAS` |
| 自定义后缀为保留字（`api`、`admin`、`favicon`、`index`、`robots`） | 400 | `RESERVED_ALIAS` |
| 有效期无效（负数、非数字、1–59 秒、超过 10 年） | 400 | `INVALID_EXPIRY` |
| 后台提交的域名为空、格式错误或超长 | 400 | `INVALID_DOMAIN` |
| 后台创建限制开关不是布尔值 | 400 | `INVALID_SETTING` |
| 后台每日/IP 额度或公众 URL 长度超出允许范围或不是整数 | 400 | `INVALID_LIMIT` |
| 尝试通过永久链接接口删除非永久记录 | 409 | `NOT_PERMANENT` |
| 一键清除永久链接未传 `confirm: true` | 400 | `CONFIRM_REQUIRED` |
| 永久链接索引或名单清理暂不可用 | 503 | `INDEX_FAILED` / `CLEANUP_FAILED` |
| 白名单或黑名单不是数组 | 400 | `INVALID_DOMAIN_LIST` |
| 单个名单超过 200 个域名 | 400 | `TOO_MANY_DOMAINS` |
| 同一域名同时出现在白名单和黑名单 | 400 | `DOMAIN_RULE_CONFLICT` |
| 访客尝试指定非零 `expiresIn`（即使未指定 `key`） | 403 | `ADMIN_REQUIRED` |
| 请求体不是 JSON 对象 / 为空 / 语法错误 | 400 | `INVALID_JSON` |
| 请求体超过 32 KiB | 413 | `PAYLOAD_TOO_LARGE` |
| 密码错误或 Authorization 格式错误 | 401 | `INVALID_PASSWORD` |
| 配置了密码但访客尝试使用自定义后缀或有效期 | 403 | `ADMIN_REQUIRED` |
| 携带密码但站点未配置 `PASSWORD`，或访客尝试管理功能且站点未配置密码 | 403 | `ADMIN_DISABLED` |
| `DEMO_MODE=false` 且访客目标不在白名单 | 403 | `DEMO_DISABLED` |
| 自定义后缀已存在且没有 `overwrite: true` | 409 | `ALIAS_TAKEN` |
| Worker 未绑定 `LINKS` KV | 500 | `KV_NOT_BOUND` |
| KV 写入失败（含后台保存名单） | 503 | `KV_WRITE_FAILED` |
| 名单变更时无法枚举旧短链，规则未修改 | 503 | `CLEANUP_FAILED` |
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

## 管理员登录

```http
POST /api/admin/login
Content-Type: application/json

{ "password": "your-secret" }
```

也支持 `Authorization: Bearer <password>`。密码验证成功后返回：

```json
{ "ok": true, "admin": true }
```

| 情况 | HTTP | `code` |
| --- | --- | --- |
| 未提供密码 | 401 | `INVALID_PASSWORD` |
| 密码错误或 Bearer 格式错误 | 401 | `INVALID_PASSWORD` |
| 站点未配置 `PASSWORD` Secret | 403 | `ADMIN_DISABLED` |

登录接口不会签发或回显额外凭证；后台请求继续使用同一管理密码作为 Bearer。网页端仅在当前页面的 JavaScript 内存中保留密码，不写入 localStorage 或 cookie，刷新页面、关闭弹窗后就需要重新登录。请始终在 HTTPS 下调用。

## 管理员云端设置

后台的公众默认有效期、公开创建限制、白名单、黑名单一起保存在 `LINKS` KV 的内部配置键 `__020_settings_v1__`，不需要额外创建命名空间。两个接口都需要管理员凭证：

```http
GET /api/admin/settings
Authorization: Bearer <password>
```

```json
{
  "ok": true,
  "whitelist": ["gw124.com", "example.org"],
  "blacklist": ["spam.example"],
  "publicTtlSeconds": 604800,
  "publicTtlMs": 604800000,
  "publicCreateEnabled": true,
  "whitelistPermanentEnabled": true,
  "publicDailyLimit": 300,
  "publicIpHourLimit": 10,
  "publicIpDayLimit": 30,
  "publicMaxUrlLength": 1024,
  "maxUrlLength": 4096,
  "publicDailyUsed": 0,
  "persisted": true
}
```

`persisted=false` 表示云端还没有保存过后台设置，此时名单和默认期限来自环境变量种子，创建限制为默认值（公众创建开启、全站每日 300、每 IP 每小时 10、每 IP 每日 30、公众 URL 最长 1024，且受站点 `MAX_URL_LENGTH` 约束）。首次保存后 `persisted=true`，环境变量不再覆盖云端设置。`publicDailyUsed` 是今日公众已成功创建的数量。

保存完整设置（整体替换名单，默认期限一起保存）：

```http
POST /api/admin/settings
Authorization: Bearer <password>
Content-Type: application/json

{
  "whitelist": ["gw124.com", "example.org"],
  "blacklist": ["spam.example"],
  "publicTtlSeconds": 604800,
  "publicCreateEnabled": true,
  "whitelistPermanentEnabled": true,
  "publicDailyLimit": 300,
  "publicIpHourLimit": 10,
  "publicIpDayLimit": 30,
  "publicMaxUrlLength": 1024
}
```

```json
{
  "ok": true,
  "whitelist": ["gw124.com", "example.org"],
  "blacklist": ["spam.example"],
  "publicTtlSeconds": 604800,
  "publicTtlMs": 604800000,
  "publicCreateEnabled": true,
  "whitelistPermanentEnabled": true,
  "publicDailyLimit": 300,
  "publicIpHourLimit": 10,
  "publicIpDayLimit": 30,
  "publicMaxUrlLength": 1024,
  "maxUrlLength": 4096,
  "publicDailyUsed": 0,
  "removedWhitelist": [],
  "addedBlacklist": [],
  "deletedRecords": 0,
  "cleanupPending": 0
}
```

规则与校验：

- `publicCreateEnabled`：是否允许未持管理员凭证的公众创建短链。`false` 时公众请求返回 403 `PUBLIC_CREATE_DISABLED`；管理员通过后台或有效凭证发起的高级创建不受影响。
- `whitelistPermanentEnabled`：白名单公众永久开关，默认 `true`。关闭时立即删除已有 `permanentReason=whitelist` 且非管理员创建的永久记录并清理索引，响应字段 `removedWhitelistPermanentRecords` 给出数量；管理员创建的白名单永久记录保留。关闭后公众白名单短链按默认有效期过期，跳转逻辑也会拒绝 KV 列表尚未传播的旧公众永久记录。再次开启只影响之后的新链接，不追溯转换。
- `publicDailyLimit`（0–1000000）、`publicIpHourLimit` / `publicIpDayLimit`（0–10000）：填 `0` 表示对应额度不限。只统计公众成功创建（包括命中白名单的公众创建）；管理员创建、校验失败、黑名单拒绝和限流拒绝均不计数。全站每日额度按北京时间（UTC+8）自然日重置。
- `publicMaxUrlLength`：公众通道最长 URL 字符数，范围 256–`MAX_URL_LENGTH`；管理员创建仍使用站点 `MAX_URL_LENGTH`。
- 新字段在 POST 中省略时沿用上一次保存的值；类型或范围非法分别返回 400 `INVALID_SETTING` / `INVALID_LIMIT`，且不修改任何设置。
- 公众限流为 KV 软限额：采用带 TTL 的哈希 IP 与每日计数器，不保存原始 IP，极端并发下可能小幅超出。计时键过期后自动清理。
- `publicTtlSeconds` 是全体公众短链的默认有效期秒数：`0` 表示永久；非零时至少 60 秒、最多 10 年，非法值返回 400 `INVALID_EXPIRY` 且不会修改已保存设置。省略该字段时沿用上一次保存的值；首次保存前来自 `SHORTEN_TIMEOUT` 种子。它只影响之后新建的普通短链，已有记录不变；黑名单禁止始终优先，命中白名单时按 `whitelistPermanentEnabled` 与创建者身份判断是否永久。
- 域名会转为小写并规范化；可以提交 `example.com`、`*.example.com` 或带协议的完整 URL，最终只保存主机名。匹配规则包含域名本身及任意深度的子域名。
- 单个名单最多 200 个域名；同一域名不能同时在两个名单中，返回 400 `DOMAIN_RULE_CONFLICT`。
- **白名单**：命中目标始终不受 `DEMO_MODE=false` 限制。`whitelistPermanentEnabled=true`（默认）时访客与管理员创建都永久；关闭后仅管理员创建的白名单短链永久，访客白名单短链走公众默认有效期。
- **黑名单**：命中目标不能创建短链，已有短链在跳转时立即判定失效并删除。
- **移除白名单**：Worker 在保存新名单前枚举全部短链，删除目标主机命中任一被移除域名（含子域名）的全部记录，包括访客与管理员创建的永久短链；响应中的 `removedWhitelist` 和 `deletedRecords` 给出详情。之后重新生成的该域名短链按普通规则处理。
- **新增黑名单**：`addedBlacklist` 列出本次新增项；指向这些域名及子域名的既有短链同样被清除并计入 `deletedRecords`。
- `cleanupPending > 0` 表示名单已保存但个别 KV 删除调用失败；这些记录仍会被跳转时的即时吊销检查拒绝，不会继续跳转。
- 内部配置键以双下划线开头，不符合自定义后缀格式，不能通过短链访问或覆盖。
- Cloudflare KV 是最终一致存储；Worker 的跳转逻辑对白名单移除和黑名单使用实时规则兜底，避免尚未传播的旧永久记录继续解析。

## 永久链接管理

创建任何 `expiresAt: null` 的永久短链时，Worker 会额外写入内部索引标记 `__020_permanent_v1__:<alias>`；覆盖为临时链接或删除时同步移除标记。升级后首次打开列表会扫描一次旧记录并自动为旧永久短链补登记。以下接口都需要管理员 Bearer 凭证：

```http
GET /api/admin/permanent
Authorization: Bearer <password>
```

```json
{
  "ok": true,
  "total": 2,
  "items": [
    {
      "v": 1,
      "alias": "vip-forever",
      "url": "https://docs.example.com/guide",
      "createdAt": 1790000000000,
      "owner": "admin",
      "source": "admin"
    }
  ]
}
```

- 列表只返回当前仍存在且 `expiresAt === null` 的有效永久记录；过期标记会自愈清理。
- `source` 可为 `admin`（管理员创建，包括管理员创建的白名单永久链接）、`whitelist`（开启白名单公众永久时由访客创建的永久记录）、`config`（公众默认期限设为永久）或 `legacy`（旧格式记录）。

手动删除一条永久短链：

```http
POST /api/admin/permanent
Authorization: Bearer <password>
Content-Type: application/json

{ "action": "delete", "alias": "vip-forever" }
```

成功返回 `{ "ok": true, "deleted": true, "alias": "vip-forever", "deletedRecords": 1 }`；记录已不存在时是幂等的 `deleted: false`。若 key 存在但 `expiresAt` 非空，返回 409 `NOT_PERMANENT`，不会误删临时短链。删除会同时移除实际短链与索引标记，访问 `/vip-forever` 立即 404。

一键清除全部永久短链（必须二次确认）：

```http
POST /api/admin/permanent
Authorization: Bearer <password>
Content-Type: application/json

{ "action": "clear", "confirm": true }
```

返回 `{ "ok": true, "deletedRecords": 3, "clearedMarkers": 3 }`。清除范围包括管理员创建、白名单产生、公众默认永久设置产生以及历史遗留的所有永久记录；不会删除临时短链，也不会修改白名单、黑名单或默认有效期规则，因此规则仍然存在时之后新建的短链仍会按规则成为永久。缺少 `confirm: true` 返回 400 `CONFIRM_REQUIRED`。

## 运行时信息

```http
GET /api/info
```

返回前端展示需要的公开配置，不包含密码、白名单、黑名单或 KV 内容。

```json
{
  "ok": true,
  "name": "020 短链",
  "version": "2.7.1",
  "demoMode": true,
  "notice": "注意：为防止示例服务被人滥用，故所有由 demo 网站生成的链接随时可能失效，如需长期使用请自行搭建。",
  "defaultTtlMs": 259200000,
  "publicCreateEnabled": true,
  "whitelistPermanentEnabled": true,
  "publicMaxUrlLength": 1024,
  "defaultLen": 6,
  "adminEnabled": true,
  "maxUrlLength": 4096
}
```

`defaultTtlMs` 是当前生效的公众默认有效期（云端为准，初始为 `SHORTEN_TIMEOUT`）；`publicCreateEnabled`、`whitelistPermanentEnabled` 与 `publicMaxUrlLength` 供前端提前反映公众创建开关、白名单公众永久开关和长度上限。主页在 `whitelistPermanentEnabled=false` 时隐藏「白名单域名永久有效」说明，只展示当前普通短链默认有效期；管理员在后台切换后当前页面立即更新，其他访客刷新或重新打开后更新。具体额度数值与今日用量只在管理员设置接口中返回。

## 健康检查

```http
GET /api/health
```

```json
{
  "ok": true,
  "status": 200,
  "version": "2.7.1",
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
- 开启白名单公众永久或由管理员创建白名单短链时，永久记录带有 `"permanentReason":"whitelist"`；白名单移除后，即使旧 KV 列出的结果尚未传播到当前边缘，跳转也会立即将其判为失效并尝试删除。关闭该开关时，访客的白名单永久记录同样立即吊销，管理员的记录继续有效；关闭后访客新建的白名单短链是普通带 `expiresAt` 的记录，不再带 `permanentReason`。
- 后台设置另存于内部键 `__020_settings_v1__`：`{ "v": 1, "whitelist": [...], "blacklist": [...], "publicTtlSeconds": 604800, "publicCreateEnabled": true, "whitelistPermanentEnabled": true, "publicDailyLimit": 300, "publicIpHourLimit": 10, "publicIpDayLimit": 30, "publicMaxUrlLength": 1024, "updatedAt": 毫秒时间戳 }`，不会设置过期 TTL。旧版已保存的 v1 设置缺少新字段时自动采用上述默认限制。旧版已保存设置缺少 `whitelistPermanentEnabled` 时默认为 `true`。`/api/info.defaultTtlMs` 返回当前生效的公众默认值（存储的秒数 × 1000）。
- 永久链接索引：每个永久短链对应一个内部标记 `__020_permanent_v1__:<alias>`，值为摘要元数据且不设 TTL；`__020_permanent_index_v1__` 标记首次旧记录补登记已完成。配额计数器位于 `__020_quota_v1__:` 前缀下，仅保存哈希 IP 与计数，TTL 为 2 小时（小时计数）或 2 天（每日计数）。这些内部键均不能作为短链后缀。
- 当 `REMOVE_COMPLETELY=true`（默认）且记录有 `expiresAt` 时，写入 KV 会带 `expirationTtl = max(60, ceil((expiresAt - now) / 1000))`，让 Cloudflare 自动清理。KV 的 TTL 最小为 60 秒，所以短于 60 秒的全局超时只影响 TTL 粒度，真正是否过期始终由 `expiresAt` / 写入时生效的公众默认期限精确判断。
- 当 `REMOVE_COMPLETELY=false` 时不设置 KV TTL，也不在访问过期记录时删除它，方便在后台查看历史写入；但访问仍返回 404，占用的 key 在自定义后缀冲突检查中视为已过期、可以被重新占用。
- 旧数据兼容规则：`mode=0` 视为管理员永久；其他 `mode` 的旧记录按当前生效的公众默认期限（云端设置优先，否则 `SHORTEN_TIMEOUT`）、创建时间及读取时的白名单动态判断（旧版白名单记录继续永久）；最初的纯 URL 记录视为永久。新版 v2 记录以写入时的 `expiresAt` 为准；`permanentReason=whitelist` 的记录随白名单移除而立即失效，黑名单目标无论新旧都不再允许跳转。
- 说明：Cloudflare KV 是最终一致存储，写入后其他边缘位置可能有短暂传播延迟。本服务不在跳转时写 KV，因此没有内置点击次数统计。

## 备注

- 请求体大小上限 32 KiB，超过返回 413。
- JSON 解析失败、空请求体或非对象 JSON 返回 400。
- 其他方法或未知 `/api/*` 路径分别返回 405 / JSON 404；未知页面路径返回友好的 HTML 404。
- API 不会在响应中回显密码。
