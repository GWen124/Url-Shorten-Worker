// Worker source for 020 短链. `npm run build` bundles this file and the UI into the root index.js.
const VERSION = '2.7.1';
const UI_HTML = /*__UI_HTML__*/ '';

const DEFAULT_TIMEOUT = 1000 * 60 * 60 * 24 * 3;
const DEFAULT_LEN = 6;
const MAX_URL_LENGTH = 4096;
const MAX_BODY_BYTES = 32 * 1024;
const SETTINGS_KEY = '__020_settings_v1__';
const MAX_DOMAIN_RULES = 200;
const DEFAULT_PUBLIC_DAILY_LIMIT = 300;
const DEFAULT_PUBLIC_IP_HOUR_LIMIT = 10;
const DEFAULT_PUBLIC_IP_DAY_LIMIT = 30;
const DEFAULT_PUBLIC_MAX_URL_LENGTH = 1024;
const MAX_PUBLIC_DAILY_LIMIT = 1000000;
const MAX_PUBLIC_IP_LIMIT = 10000;
const QUOTA_KEY_PREFIX = '__020_quota_v1__:';
const PERMANENT_MARKER_PREFIX = '__020_permanent_v1__:';
const PERMANENT_INDEX_KEY = '__020_permanent_index_v1__';
const CHINA_OFFSET_MS = 8 * 60 * 60 * 1000;
const KEY_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ';
const RESERVED_ALIASES = new Set(['api', 'admin', 'favicon', 'index', 'robots']);
const DEFAULT_NOTICE = '注意：为防止示例服务被人滥用，故所有由 demo 网站生成的链接随时可能失效，如需长期使用请自行搭建。';

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  return String(value).trim().toLowerCase() === 'true';
}

function parseInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function normalizeStoredDomain(value) {
  const domain = normalizeDomain(value);
  if (!domain || domain.length > 253) return '';
  return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/.test(domain) ? domain : '';
}

function normalizeRuleList(values) {
  const result = [];
  for (const value of values) {
    const domain = normalizeStoredDomain(value);
    if (domain && !result.includes(domain)) result.push(domain);
  }
  return result;
}

function validateRuleDomain(value) {
  if (typeof value !== 'string') throw new HttpError(400, 'INVALID_DOMAIN', '域名必须是字符串。');
  let input = value.trim().toLowerCase();
  if (!input || input.length > 300) throw new HttpError(400, 'INVALID_DOMAIN', '请输入有效的域名，例如 example.com。');
  input = input.replace(/^\*\./, '');
  let hostname = '';
  try {
    const parsed = new URL(input.includes('://') ? input : 'http://' + input);
    hostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  } catch {
    throw new HttpError(400, 'INVALID_DOMAIN', '请输入有效的域名，例如 example.com。');
  }
  const domain = normalizeStoredDomain(hostname);
  if (!domain) throw new HttpError(400, 'INVALID_DOMAIN', '请输入有效的域名，例如 example.com。');
  return domain;
}

function normalizeAdminRuleList(value, label) {
  if (!Array.isArray(value)) throw new HttpError(400, 'INVALID_DOMAIN_LIST', label + '必须是域名数组。');
  if (value.length > MAX_DOMAIN_RULES) throw new HttpError(400, 'TOO_MANY_DOMAINS', `白名单和黑名单各最多 ${MAX_DOMAIN_RULES} 个域名。`);
  const result = [];
  for (const item of value) {
    const domain = validateRuleDomain(item);
    if (!result.includes(domain)) result.push(domain);
  }
  return result;
}

function seedPublicSettings(config) {
  return {
    publicTtlSeconds: config.shortenTimeout > 0 ? Math.floor(config.shortenTimeout / 1000) : 0,
    publicTtlMs: config.shortenTimeout,
    publicCreateEnabled: true,
    whitelistPermanentEnabled: true,
    publicDailyLimit: DEFAULT_PUBLIC_DAILY_LIMIT,
    publicIpHourLimit: DEFAULT_PUBLIC_IP_HOUR_LIMIT,
    publicIpDayLimit: DEFAULT_PUBLIC_IP_DAY_LIMIT,
    publicMaxUrlLength: Math.min(DEFAULT_PUBLIC_MAX_URL_LENGTH, config.maxUrlLength),
  };
}

function normalizeStoredLimit(value, fallback, min, max) {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

function parseRuleSettings(raw, config) {
  const seed = seedPublicSettings(config);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.v === 1 && Array.isArray(parsed.whitelist) && Array.isArray(parsed.blacklist)) {
        const hasStoredTtl = Number.isFinite(parsed.publicTtlSeconds) && parsed.publicTtlSeconds >= 0;
        const publicTtlSeconds = hasStoredTtl ? Math.floor(parsed.publicTtlSeconds) : seed.publicTtlSeconds;
        return {
          whitelist: normalizeRuleList(parsed.whitelist),
          blacklist: normalizeRuleList(parsed.blacklist),
          publicTtlSeconds,
          publicTtlMs: hasStoredTtl ? publicTtlSeconds * 1000 : seed.publicTtlMs,
          publicCreateEnabled: typeof parsed.publicCreateEnabled === 'boolean' ? parsed.publicCreateEnabled : seed.publicCreateEnabled,
          whitelistPermanentEnabled: typeof parsed.whitelistPermanentEnabled === 'boolean' ? parsed.whitelistPermanentEnabled : true,
          publicDailyLimit: normalizeStoredLimit(parsed.publicDailyLimit, seed.publicDailyLimit, 0, MAX_PUBLIC_DAILY_LIMIT),
          publicIpHourLimit: normalizeStoredLimit(parsed.publicIpHourLimit, seed.publicIpHourLimit, 0, MAX_PUBLIC_IP_LIMIT),
          publicIpDayLimit: normalizeStoredLimit(parsed.publicIpDayLimit, seed.publicIpDayLimit, 0, MAX_PUBLIC_IP_LIMIT),
          publicMaxUrlLength: normalizeStoredLimit(parsed.publicMaxUrlLength, seed.publicMaxUrlLength, 256, config.maxUrlLength),
          stored: true,
        };
      }
    } catch {
      // 配置损坏时退回环境变量与默认限制，保证站点仍可用。
    }
  }
  return { whitelist: normalizeRuleList(config.whiteList || []), blacklist: normalizeRuleList(config.blockedHosts || []), ...seed, stored: false };
}

/** 首次保存前使用环境变量/默认值作为种子；保存后云端设置成为唯一来源。 */
async function loadRuleSettings(kv, config) {
  const raw = await kv.get(SETTINGS_KEY);
  return parseRuleSettings(raw, config);
}

async function saveRuleSettings(kv, settings) {
  const value = JSON.stringify({
    v: 1,
    whitelist: settings.whitelist,
    blacklist: settings.blacklist,
    publicTtlSeconds: settings.publicTtlSeconds,
    publicCreateEnabled: settings.publicCreateEnabled,
    whitelistPermanentEnabled: settings.whitelistPermanentEnabled,
    publicDailyLimit: settings.publicDailyLimit,
    publicIpHourLimit: settings.publicIpHourLimit,
    publicIpDayLimit: settings.publicIpDayLimit,
    publicMaxUrlLength: settings.publicMaxUrlLength,
    updatedAt: Date.now(),
  });
  await kv.put(SETTINGS_KEY, value);
}

function parseAdminBoolean(value, label) {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new HttpError(400, 'INVALID_SETTING', label + '必须是布尔值。');
}

function parseAdminInteger(value, label, min, max) {
  const number = typeof value === 'number' ? value : (typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new HttpError(400, 'INVALID_LIMIT', `${label}必须是 ${min}–${max} 之间的整数。`);
  }
  return number;
}

function domainsOverlap(left, right) {
  const rightSet = new Set(right);
  return left.some((domain) => rightSet.has(domain));
}

async function listAllKvKeys(kv, prefix) {
  const names = [];
  const seenCursors = new Set();
  let cursor;
  do {
    const options = { limit: 1000 };
    if (prefix) options.prefix = prefix;
    if (cursor) options.cursor = cursor;
    const page = await kv.list(options);
    if (!page || !Array.isArray(page.keys)) break;
    for (const entry of page.keys) {
      const name = typeof entry === 'string' ? entry : entry && entry.name;
      if (name) names.push(name);
    }
    if (page.list_complete) break;
    const next = page.cursor;
    if (!next || seenCursors.has(next)) break;
    seenCursors.add(next);
    cursor = next;
  } while (cursor);
  return names;
}

/** 找出指向已移出白名单域名（含子域名）的全部既有短链记录。 */
async function collectRecordsForDomains(kv, domains) {
  if (!domains.length) return [];
  let keys;
  try {
    keys = await listAllKvKeys(kv);
  } catch (error) {
    console.error('KV list failed during domain rule cleanup:', error && error.message ? error.message : error);
    throw new HttpError(503, 'CLEANUP_FAILED', '无法枚举旧短链记录，域名规则未修改，请稍后重试。');
  }
  const matched = [];
  for (const name of keys) {
    if (name.startsWith('__020_')) continue;
    let raw;
    try {
      raw = await kv.get(name);
    } catch {
      continue;
    }
    const record = parseStoredRecord(raw);
    if (record && isHostInList(record.hostname, domains)) matched.push(name);
  }
  return matched;
}

/** 找出依赖白名单规则而永久、且由公众创建的记录；用于关闭开关时立即清理。 */
async function collectGuestWhitelistPermanentRecords(kv) {
  let keys;
  try {
    keys = await listAllKvKeys(kv);
  } catch (error) {
    console.error('KV list failed during whitelist permanence cleanup:', error && error.message ? error.message : error);
    throw new HttpError(503, 'CLEANUP_FAILED', '无法枚举旧短链记录，设置未修改，请稍后重试。');
  }
  const matched = [];
  for (const name of keys) {
    if (name.startsWith('__020_')) continue;
    let raw;
    try {
      raw = await kv.get(name);
    } catch {
      throw new HttpError(503, 'CLEANUP_FAILED', '读取旧短链记录失败，设置未修改，请稍后重试。');
    }
    const record = parseStoredRecord(raw);
    if (record && record.permanentReason === 'whitelist' && record.owner !== 'admin') matched.push(name);
  }
  return matched;
}

/** 支持旧版写法，例如 "1000 * 60 * 10"。 */
function parseMilliseconds(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
  }
  const raw = String(value).trim();
  if (!raw) return fallback;
  const factors = raw.split('*').map((part) => Number(part.trim()));
  if (!factors.length || factors.some((part) => !Number.isFinite(part) || part < 0)) return fallback;
  const result = factors.reduce((total, part) => total * part, 1);
  return Number.isFinite(result) ? Math.floor(result) : fallback;
}

function normalizeDomain(domain) {
  return String(domain || '').trim().toLowerCase().replace(/^\*\./, '').replace(/^\.+/, '').replace(/\.+$/, '');
}

/** 支持 JSON 数组或逗号分隔的域名列表；配置写错时返回空列表，避免整个站点不可用。 */
function parseDomainList(value) {
  if (value === undefined || value === null || value === '') return [];
  if (Array.isArray(value)) return value.map(normalizeDomain).filter(Boolean);
  const text = String(value).trim();
  if (!text) return [];
  let items;
  if (text.startsWith('[')) {
    try {
      items = JSON.parse(text);
    } catch {
      return [];
    }
    if (!Array.isArray(items)) return [];
  } else {
    items = text.split(/[,\n]/);
  }
  return items.map(normalizeDomain).filter(Boolean);
}

function getConfig(env) {
  const source = env || {};
  return {
    password: typeof source.PASSWORD === 'string' ? source.PASSWORD : '',
    shortenTimeout: parseMilliseconds(source.SHORTEN_TIMEOUT, DEFAULT_TIMEOUT),
    defaultLen: parseInteger(source.DEFAULT_LEN, DEFAULT_LEN, 3, 16),
    demoMode: parseBoolean(source.DEMO_MODE, true),
    removeCompletely: parseBoolean(source.REMOVE_COMPLETELY, true),
    whiteList: parseDomainList(source.WHITE_LIST),
    blockedHosts: parseDomainList(source.BLOCKED_HOSTS),
    demoNotice: source.DEMO_NOTICE !== undefined ? String(source.DEMO_NOTICE) : DEFAULT_NOTICE,
    corsOrigin: typeof source.CORS_ORIGIN === 'string' && source.CORS_ORIGIN ? source.CORS_ORIGIN : '*',
    maxUrlLength: parseInteger(source.MAX_URL_LENGTH, MAX_URL_LENGTH, 256, 16384),
  };
}

function corsHeaders(config) {
  const headers = {
    'Access-Control-Allow-Origin': config.corsOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  };
  if (config.corsOrigin !== '*') headers.Vary = 'Origin';
  return headers;
}

function jsonResponse(data, status, config, extraHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...corsHeaders(config),
      ...(extraHeaders || {}),
    },
  });
}

function errorResponse(status, code, message, config, extraHeaders) {
  return jsonResponse({ ok: false, status, code, error: message }, status, config, extraHeaders);
}

function withSecurityHeaders(headers) {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': [
      "default-src 'none'",
      "script-src 'unsafe-inline'",
      "style-src 'unsafe-inline' https://fonts.googleapis.com",
      "img-src 'self' data: blob:",
      "connect-src 'self'",
      "font-src 'self' data: https://fonts.gstatic.com",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    ...headers,
  };
}

function htmlResponse(html, status, config, headOnly) {
  return new Response(headOnly ? null : html, {
    status: status || 200,
    headers: withSecurityHeaders({
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': status && status !== 200 ? 'no-store' : 'no-cache',
    }),
  });
}

function getKv(env) {
  const kv = env && env.LINKS;
  if (!kv || typeof kv.get !== 'function' || typeof kv.put !== 'function') {
    throw new HttpError(500, 'KV_NOT_BOUND', '服务端尚未绑定 LINKS KV 命名空间，请先完成配置。');
  }
  return kv;
}

function isHostInList(hostname, list) {
  const host = normalizeDomain(hostname);
  if (!host) return false;
  return list.some((entry) => host === entry || host.endsWith(`.${entry}`));
}

function checkWhite(hostname, config) {
  return isHostInList(hostname, config.whiteList);
}

function checkBlocked(hostname, config) {
  return isHostInList(hostname, config.blockedHosts);
}

function randomKey(length) {
  const limit = 256 - (256 % KEY_ALPHABET.length);
  let result = '';
  while (result.length < length) {
    const bytes = new Uint8Array(length * 2);
    crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte < limit) result += KEY_ALPHABET[byte % KEY_ALPHABET.length];
      if (result.length === length) break;
    }
  }
  return result;
}

async function generateKey(kv, config) {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const length = Math.min(16, config.defaultLen + Math.floor(attempt / 4));
    const key = randomKey(length);
    if (!(await kv.get(key))) return key;
  }
  throw new HttpError(503, 'KEY_GENERATION_FAILED', '暂时无法生成唯一短链，请稍后重试。');
}

async function digestText(text) {
  const bytes = new TextEncoder().encode(text);
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** 把两份输入先做等长摘要，再逐字节比较，避免按字符提前返回。 */
async function safeEqual(input, expected) {
  const [left, right] = await Promise.all([digestText(input), digestText(expected)]);
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

async function resolveAdmin(request, body, config) {
  let candidate = null;
  const authorization = request.headers.get('Authorization');
  if (authorization) {
    const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
    if (!match) return { provided: true, valid: false, disabled: !config.password, malformed: true };
    candidate = match[1];
  } else if (typeof body.password === 'string' && body.password.length > 0) {
    candidate = body.password;
  }

  if (candidate === null || candidate === '') return { provided: false, valid: false, disabled: !config.password };
  if (!config.password) return { provided: true, valid: false, disabled: true };
  return { provided: true, valid: await safeEqual(candidate, config.password), disabled: false };
}

async function readJsonBody(request) {
  const declaredLength = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求内容过大。');
  }
  let text;
  try {
    text = await request.text();
  } catch {
    throw new HttpError(400, 'INVALID_BODY', '无法读取请求内容。');
  }
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    throw new HttpError(413, 'PAYLOAD_TOO_LARGE', '请求内容过大。');
  }
  if (!text.trim()) throw new HttpError(400, 'INVALID_JSON', '请求内容不能为空。');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'INVALID_JSON', '请求内容不是合法的 JSON。');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError(400, 'INVALID_JSON', '请求内容必须是 JSON 对象。');
  }
  return parsed;
}

function validateTargetUrl(rawUrl, config, requestUrl) {
  if (typeof rawUrl !== 'string') throw new HttpError(400, 'INVALID_URL', '请输入要缩短的链接。');
  const value = rawUrl.trim();
  if (!value) throw new HttpError(400, 'INVALID_URL', '请输入要缩短的链接。');
  if (value.length > config.maxUrlLength) {
    throw new HttpError(400, 'URL_TOO_LONG', `链接过长，最多支持 ${config.maxUrlLength} 个字符。`);
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) throw new HttpError(400, 'INVALID_URL', '链接中包含不支持的控制字符。');

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new HttpError(400, 'INVALID_URL', '链接格式不正确，请输入完整网址。');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(400, 'INVALID_URL', '仅支持 http:// 或 https:// 开头的链接。');
  }
  if (!parsed.hostname) throw new HttpError(400, 'INVALID_URL', '链接缺少有效的域名。');
  if (parsed.username || parsed.password) {
    throw new HttpError(400, 'INVALID_URL', '链接中不能包含用户名或密码。');
  }
  const targetHost = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const currentHost = requestUrl.hostname.toLowerCase().replace(/\.+$/, '');
  if (targetHost === currentHost) {
    throw new HttpError(400, 'SELF_LINK', '不能把当前短链站点自身缩短为短链。');
  }
  if (checkBlocked(parsed.hostname, config)) {
    throw new HttpError(400, 'BLOCKED_HOST', '该域名已被当前站点屏蔽。');
  }
  return { href: parsed.href, hostname: parsed.hostname.toLowerCase() };
}

function validateAlias(rawAlias) {
  if (typeof rawAlias !== 'string') throw new HttpError(400, 'INVALID_ALIAS', '自定义后缀必须是字符串。');
  const alias = rawAlias.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(alias)) {
    throw new HttpError(400, 'INVALID_ALIAS', '自定义后缀需为 2–32 位小写字母、数字、- 或 _，且以字母或数字开头。');
  }
  if (RESERVED_ALIASES.has(alias)) throw new HttpError(400, 'RESERVED_ALIAS', '这个后缀是系统保留字，请换一个。');
  return alias;
}

function parseExpiresIn(value) {
  if (value === undefined || value === null || value === '' || value === 0 || value === '0') return 0;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) throw new HttpError(400, 'INVALID_EXPIRY', '有效期设置无效。');
  if (seconds > 0 && seconds < 60) throw new HttpError(400, 'INVALID_EXPIRY', '有效期至少为 60 秒。');
  if (seconds > 10 * 365 * 24 * 60 * 60) throw new HttpError(400, 'INVALID_EXPIRY', '有效期不能超过 10 年。');
  return Math.floor(seconds);
}

/** 兼容旧版 `mode;timestamp;url` 与更早的纯 URL 数据。 */
function parseStoredRecord(raw) {
  if (!raw) return null;
  let record = null;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.url === 'string' && parsed.url.length > 0) {
        record = {
          url: parsed.url,
          legacy: false,
          owner: parsed.owner === 'admin' ? 'admin' : 'guest',
          createdAt: Number.isFinite(parsed.createdAt) ? parsed.createdAt : Date.now(),
          expiresAt: Number.isFinite(parsed.expiresAt) ? parsed.expiresAt : null,
          permanentReason: parsed.permanentReason === 'whitelist' ? 'whitelist' : undefined,
        };
      }
    } catch {
      return null;
    }
  } else {
    const match = /^(\d+);(\d+);(https?:\/\/[\s\S]+)$/i.exec(raw);
    if (match) {
      record = {
        url: match[3],
        legacy: true,
        owner: Number(match[1]) === 0 ? 'admin' : 'guest',
        createdAt: Number(match[2]),
        expiresAt: null,
      };
    } else if (/^https?:\/\//i.test(raw)) {
      // 最初版本只存了 URL 本身，没有过期时间。
      record = { url: raw, legacy: true, owner: 'admin', createdAt: 0, expiresAt: null };
    }
  }
  if (!record) return null;
  try {
    const parsed = new URL(record.url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    record.hostname = parsed.hostname.toLowerCase();
  } catch {
    return null;
  }
  return record;
}

function effectiveExpiresAt(record, config) {
  if (!record.legacy) return record.expiresAt;
  if (record.owner === 'admin') return null;
  if (config.shortenTimeout <= 0) return null;
  if (checkWhite(record.hostname, config)) return null;
  return (record.createdAt || 0) + config.shortenTimeout;
}

function isExpired(record, config, now) {
  const expiresAt = effectiveExpiresAt(record, config);
  return expiresAt !== null && (now || Date.now()) >= expiresAt;
}

/** 名单变更后的即时兜底：黑名单目标立即失效；白名单移除后旧的永久记录也将失效。 */
function isRevokedRecord(record, config) {
  if (checkBlocked(record.hostname, config)) return true;
  if (record.permanentReason === 'whitelist') {
    const stillWhitelisted = checkWhite(record.hostname, config);
    if (!stillWhitelisted) return true;
    // 开关关闭后，普通访客的白名单永久记录立即失效；管理员创建的仍保持永久。
    if (record.owner !== 'admin' && config.whitelistPermanentEnabled === false) return true;
    return false;
  }
  if (record.legacy || checkWhite(record.hostname, config)) return false;
  return record.expiresAt === null && record.owner === 'guest' && config.shortenTimeout > 0;
}

async function loadTarget(kv, key, config) {
  const raw = await kv.get(key);
  if (!raw) return null;
  const record = parseStoredRecord(raw);
  if (!record) return null;
  if (isRevokedRecord(record, config) || isExpired(record, config)) {
    if (config.removeCompletely && typeof kv.delete === 'function') {
      try {
        await kv.delete(key);
      } catch {
        // 清理失败不影响本次 404；KV 的 expirationTtl 通常已经处理。
      }
    }
    if (record.expiresAt === null) await removePermanentMarker(kv, key);
    return null;
  }
  return record;
}

function chinaDateParts(now) {
  return new Date(now + CHINA_OFFSET_MS).toISOString();
}

function dailyQuotaKey(now) {
  return QUOTA_KEY_PREFIX + 'daily:' + chinaDateParts(now).slice(0, 10);
}

async function readQuotaCount(kv, key) {
  const raw = await kv.get(key);
  const count = Number.parseInt(raw, 10);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

async function hashClientIp(request) {
  const rawIp = request.headers.get('CF-Connecting-IP') || (request.headers.get('X-Forwarded-For') || '').split(',')[0].trim() || 'local';
  const digest = await digestText('020-rate-limit|' + rawIp);
  let hex = '';
  for (const byte of digest) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

async function checkPublicQuota(kv, rules, request, now) {
  const ipHash = await hashClientIp(request);
  const iso = chinaDateParts(now);
  const day = iso.slice(0, 10);
  const hour = iso.slice(0, 13);
  const quota = {
    ipHash,
    globalUsed: 0,
    ipDayUsed: 0,
    ipHourUsed: 0,
    keys: {
      global: dailyQuotaKey(now),
      ipDay: QUOTA_KEY_PREFIX + 'ip-day:' + day + ':' + ipHash,
      ipHour: QUOTA_KEY_PREFIX + 'ip-hour:' + hour + ':' + ipHash,
    },
  };
  if (rules.publicDailyLimit > 0) {
    quota.globalUsed = await readQuotaCount(kv, quota.keys.global);
    if (quota.globalUsed >= rules.publicDailyLimit) {
      throw new HttpError(429, 'GLOBAL_DAILY_LIMIT_REACHED', '今日公众短链创建额度已用完，请明天再试。');
    }
  }
  if (rules.publicIpDayLimit > 0) {
    quota.ipDayUsed = await readQuotaCount(kv, quota.keys.ipDay);
    if (quota.ipDayUsed >= rules.publicIpDayLimit) {
      throw new HttpError(429, 'IP_DAILY_LIMIT_REACHED', '当前网络今日创建数量已达上限，请明天再试。');
    }
  }
  if (rules.publicIpHourLimit > 0) {
    quota.ipHourUsed = await readQuotaCount(kv, quota.keys.ipHour);
    if (quota.ipHourUsed >= rules.publicIpHourLimit) {
      throw new HttpError(429, 'IP_HOURLY_LIMIT_REACHED', '创建太频繁，请稍后再试。');
    }
  }
  return quota;
}

/** KV 计数器是软限额：并发请求可能小幅超出，但足以抑制批量滥用。 */
async function recordPublicQuota(kv, rules, quota) {
  if (!quota) return;
  const writes = [];
  if (rules.publicDailyLimit > 0) writes.push(kv.put(quota.keys.global, String(quota.globalUsed + 1), { expirationTtl: 172800 }));
  if (rules.publicIpDayLimit > 0) writes.push(kv.put(quota.keys.ipDay, String(quota.ipDayUsed + 1), { expirationTtl: 172800 }));
  if (rules.publicIpHourLimit > 0) writes.push(kv.put(quota.keys.ipHour, String(quota.ipHourUsed + 1), { expirationTtl: 7200 }));
  const results = await Promise.allSettled(writes);
  for (const result of results) {
    if (result.status === 'rejected') console.error('KV quota counter write failed:', result.reason && result.reason.message ? result.reason.message : result.reason);
  }
}

function permanentMarkerKey(alias) {
  return PERMANENT_MARKER_PREFIX + alias;
}

function permanentSource(record) {
  if (record.permanentReason === 'whitelist' && record.owner !== 'admin') return 'whitelist';
  if (record.legacy) return 'legacy';
  if (record.owner === 'admin') return 'admin';
  return 'config';
}

function permanentMetadata(alias, record) {
  return { v: 1, alias, url: record.url, createdAt: record.createdAt || 0, owner: record.owner === 'admin' ? 'admin' : 'guest', source: permanentSource(record) };
}

async function putPermanentMarker(kv, alias, record) {
  await kv.put(permanentMarkerKey(alias), JSON.stringify(permanentMetadata(alias, record)));
}

async function removePermanentMarker(kv, alias) {
  if (typeof kv.delete !== 'function') return;
  try {
    await kv.delete(permanentMarkerKey(alias));
  } catch (error) {
    console.error('Permanent marker cleanup failed:', error && error.message ? error.message : error);
  }
}

async function ensurePermanentIndex(kv) {
  if (await kv.get(PERMANENT_INDEX_KEY)) return;
  const names = await listAllKvKeys(kv);
  for (const name of names) {
    if (name.startsWith('__020_')) continue;
    let raw;
    try {
      raw = await kv.get(name);
    } catch {
      continue;
    }
    const record = parseStoredRecord(raw);
    if (record && record.expiresAt === null) await putPermanentMarker(kv, name, record);
  }
  await kv.put(PERMANENT_INDEX_KEY, String(Date.now()));
}

async function handleAdminListPermanent(request, env, config) {
  const auth = await resolveAdmin(request, {}, config);
  assertAdminAuth(auth, config);
  const kv = getKv(env);
  try {
    await ensurePermanentIndex(kv);
  } catch (error) {
    console.error('Permanent index build failed:', error && error.message ? error.message : error);
    throw new HttpError(503, 'INDEX_FAILED', '永久链接索引暂不可用，请稍后重试。');
  }
  const rules = await loadRuleSettings(kv, config);
  const effectiveConfig = { ...config, whiteList: rules.whitelist, blockedHosts: rules.blacklist, shortenTimeout: rules.publicTtlMs, whitelistPermanentEnabled: rules.whitelistPermanentEnabled };
  const markerNames = await listAllKvKeys(kv, PERMANENT_MARKER_PREFIX);
  const items = [];
  for (const marker of markerNames) {
    const alias = marker.slice(PERMANENT_MARKER_PREFIX.length);
    let raw;
    try {
      raw = await kv.get(alias);
    } catch {
      continue;
    }
    const record = parseStoredRecord(raw);
    if (!record || record.expiresAt !== null || isRevokedRecord(record, effectiveConfig)) {
      await removePermanentMarker(kv, alias);
      continue;
    }
    items.push(permanentMetadata(alias, record));
  }
  items.sort((left, right) => (right.createdAt || 0) - (left.createdAt || 0));
  return jsonResponse({ ok: true, items, total: items.length }, 200, config);
}

async function handleAdminPermanentAction(request, env, config) {
  const body = await readJsonBody(request);
  const auth = await resolveAdmin(request, body, config);
  assertAdminAuth(auth, config);
  const kv = getKv(env);
  const action = body.action;
  if (action === 'delete') {
    const alias = typeof body.alias === 'string' ? body.alias.trim() : '';
    if (!alias || alias.length > 128 || alias.includes('/') || alias.startsWith('__020_')) {
      throw new HttpError(400, 'INVALID_ALIAS', '要删除的短链后缀无效。');
    }
    let raw;
    try {
      raw = await kv.get(alias);
    } catch (error) {
      throw new HttpError(503, 'KV_READ_FAILED', '读取短链记录失败，请稍后重试。');
    }
    const record = parseStoredRecord(raw);
    if (!record) {
      await removePermanentMarker(kv, alias);
      return jsonResponse({ ok: true, deleted: false, alias, deletedRecords: 0 }, 200, config);
    }
    if (record.expiresAt !== null) throw new HttpError(409, 'NOT_PERMANENT', '该短链不是永久链接，不能从这里删除。');
    try {
      await kv.delete(alias);
      await removePermanentMarker(kv, alias);
    } catch (error) {
      console.error('KV delete failed:', error && error.message ? error.message : error);
      throw new HttpError(503, 'KV_DELETE_FAILED', '永久短链删除失败，请稍后重试。');
    }
    return jsonResponse({ ok: true, deleted: true, alias, deletedRecords: 1 }, 200, config);
  }
  if (action === 'clear') {
    if (body.confirm !== true) throw new HttpError(400, 'CONFIRM_REQUIRED', '请二次确认后再清除全部永久链接。');
    let names;
    try {
      names = await listAllKvKeys(kv);
    } catch (error) {
      throw new HttpError(503, 'CLEANUP_FAILED', '无法读取短链列表，未执行清除。');
    }
    let deletedRecords = 0;
    for (const name of names) {
      if (name.startsWith('__020_')) continue;
      let raw;
      try {
        raw = await kv.get(name);
      } catch {
        continue;
      }
      const record = parseStoredRecord(raw);
      if (record && record.expiresAt === null) {
        await kv.delete(name);
        deletedRecords += 1;
      }
    }
    const markers = await listAllKvKeys(kv, PERMANENT_MARKER_PREFIX);
    for (const marker of markers) await kv.delete(marker);
    return jsonResponse({ ok: true, deletedRecords, clearedMarkers: markers.length }, 200, config);
  }
  throw new HttpError(400, 'INVALID_ACTION', '不支持的永久链接操作。');
}

async function handleShorten(request, env, config) {
  const body = await readJsonBody(request);
  const auth = await resolveAdmin(request, body, config);
  if (auth.malformed) throw new HttpError(401, 'INVALID_PASSWORD', '管理凭证格式不正确。');
  if (auth.provided && auth.disabled) {
    throw new HttpError(403, 'ADMIN_DISABLED', '此站点未配置管理密码，管理功能不可用。');
  }
  if (auth.provided && !auth.valid) throw new HttpError(401, 'INVALID_PASSWORD', '管理密码不正确。');

  const rawAlias = body.key !== undefined && body.key !== null ? body.key : body.alias;
  const hasAlias = typeof rawAlias === 'string' ? rawAlias.trim().length > 0 : rawAlias !== undefined && rawAlias !== null;
  const expiresIn = parseExpiresIn(body.expiresIn);
  // 显式传入 0 表示管理员把随机短链改为永久；省略则继续使用公众默认有效期。
  const hasExpiryInput = body.expiresIn !== undefined && body.expiresIn !== null && body.expiresIn !== '';
  const adminOnlyFeature = hasAlias || expiresIn > 0;
  if (adminOnlyFeature && !auth.valid) {
    if (!config.password) throw new HttpError(403, 'ADMIN_DISABLED', '此站点未配置管理密码，管理功能不可用。');
    throw new HttpError(403, 'ADMIN_REQUIRED', '自定义后缀与有效期仅管理员可用，请先填写正确的管理密码。');
  }

  const kv = getKv(env);
  const rules = await loadRuleSettings(kv, config);
  const effectiveConfig = { ...config, whiteList: rules.whitelist, blockedHosts: rules.blacklist, shortenTimeout: rules.publicTtlMs, whitelistPermanentEnabled: rules.whitelistPermanentEnabled };
  const admin = auth.valid;
  if (!admin && !rules.publicCreateEnabled) {
    throw new HttpError(403, 'PUBLIC_CREATE_DISABLED', '公众创建暂已关闭，请稍后再试。');
  }
  const requestUrl = new URL(request.url);
  const requestConfig = admin ? effectiveConfig : { ...effectiveConfig, maxUrlLength: Math.min(effectiveConfig.maxUrlLength, rules.publicMaxUrlLength) };
  const target = validateTargetUrl(body.url, requestConfig, requestUrl);
  const whitelisted = checkWhite(target.hostname, effectiveConfig);
  if (!admin && !effectiveConfig.demoMode && !whitelisted) {
    throw new HttpError(403, 'DEMO_DISABLED', '站点已关闭演示模式，仅管理员或白名单域名可以创建短链。');
  }
  const now = Date.now();
  const publicQuota = admin ? null : await checkPublicQuota(kv, rules, request, now);

  let key;
  let overwrite = false;
  if (admin && hasAlias) {
    key = validateAlias(rawAlias);
    overwrite = body.overwrite === true;
    const existingRaw = await kv.get(key);
    if (existingRaw && !overwrite) {
      const existing = parseStoredRecord(existingRaw);
      if (existing && !isRevokedRecord(existing, effectiveConfig) && !isExpired(existing, effectiveConfig, Date.now())) {
        throw new HttpError(409, 'ALIAS_TAKEN', '这个后缀已被占用，换一个试试，或勾选覆盖已有短链。');
      }
    }
  } else {
    key = await generateKey(kv, config);
  }

  let expiresAt = null;
  // 白名单目标永久有效；黑名单已在 validateTargetUrl 阶段拒绝。
  // 其他目标：公众随机短链使用默认有效期，管理员凭密码可覆盖随机短链或自定义后缀的有效期。
  const adminExpiryOverride = admin && (hasAlias || hasExpiryInput);
  const whitelistPermanent = whitelisted && (rules.whitelistPermanentEnabled || admin);
  if (whitelistPermanent) {
    expiresAt = null;
  } else if (adminExpiryOverride) {
    if (expiresIn > 0) expiresAt = now + expiresIn * 1000;
  } else if (effectiveConfig.shortenTimeout > 0) {
    expiresAt = now + effectiveConfig.shortenTimeout;
  }

  const record = {
    v: 2,
    url: target.href,
    createdAt: now,
    owner: admin ? 'admin' : 'guest',
    expiresAt,
  };
  if (whitelistPermanent) record.permanentReason = 'whitelist';
  const options = {};
  if (expiresAt !== null && config.removeCompletely) {
    options.expirationTtl = Math.max(60, Math.ceil((expiresAt - now) / 1000));
  }
  const permanent = expiresAt === null;
  if (permanent) {
    try {
      await putPermanentMarker(kv, key, record);
    } catch (error) {
      console.error('KV permanent marker write failed:', error && error.message ? error.message : error);
      throw new HttpError(503, 'KV_WRITE_FAILED', '永久短链登记失败，请稍后重试。');
    }
  }
  try {
    await kv.put(key, JSON.stringify(record), options);
  } catch (error) {
    if (permanent) await removePermanentMarker(kv, key);
    console.error('KV write failed:', error && error.message ? error.message : error);
    throw new HttpError(503, 'KV_WRITE_FAILED', '短链保存失败，请稍后重试。');
  }
  if (!permanent && admin && hasAlias) await removePermanentMarker(kv, key);
  if (publicQuota) await recordPublicQuota(kv, rules, publicQuota);

  return jsonResponse({
    ok: true,
    status: 200,
    key: `/${key}`,
    shortUrl: `${requestUrl.origin}/${key}`,
    url: target.href,
    alias: key,
    createdAt: now,
    expiresAt,
  }, 200, config);
}

function assertAdminAuth(auth, config) {
  if (auth.malformed) throw new HttpError(401, 'INVALID_PASSWORD', '管理凭证格式不正确。');
  if (auth.disabled) throw new HttpError(403, 'ADMIN_DISABLED', '此站点未配置管理密码，管理功能不可用。');
  if (!auth.provided || !auth.valid) throw new HttpError(401, 'INVALID_PASSWORD', auth.provided ? '管理密码不正确。' : '请输入管理员密码。');
}

async function handleAdminLogin(request, env, config) {
  const body = await readJsonBody(request);
  const auth = await resolveAdmin(request, body, config);
  assertAdminAuth(auth, config);
  return jsonResponse({ ok: true, admin: true }, 200, config);
}

async function handleAdminGetSettings(request, env, config) {
  const auth = await resolveAdmin(request, {}, config);
  assertAdminAuth(auth, config);
  const kv = getKv(env);
  const rules = await loadRuleSettings(kv, config);
  let publicDailyUsed = 0;
  try {
    publicDailyUsed = await readQuotaCount(kv, dailyQuotaKey(Date.now()));
  } catch {
    publicDailyUsed = 0;
  }
  return jsonResponse({
    ok: true,
    whitelist: rules.whitelist,
    blacklist: rules.blacklist,
    publicTtlSeconds: rules.publicTtlSeconds,
    publicTtlMs: rules.publicTtlMs,
    publicCreateEnabled: rules.publicCreateEnabled,
    whitelistPermanentEnabled: rules.whitelistPermanentEnabled,
    publicDailyLimit: rules.publicDailyLimit,
    publicIpHourLimit: rules.publicIpHourLimit,
    publicIpDayLimit: rules.publicIpDayLimit,
    publicMaxUrlLength: rules.publicMaxUrlLength,
    maxUrlLength: config.maxUrlLength,
    publicDailyUsed,
    persisted: rules.stored,
  }, 200, config);
}

async function handleAdminSaveSettings(request, env, config) {
  const body = await readJsonBody(request);
  const auth = await resolveAdmin(request, body, config);
  assertAdminAuth(auth, config);
  const whitelist = normalizeAdminRuleList(body.whitelist, '白名单');
  const blacklist = normalizeAdminRuleList(body.blacklist, '黑名单');
  if (domainsOverlap(whitelist, blacklist)) {
    throw new HttpError(400, 'DOMAIN_RULE_CONFLICT', '同一个域名不能同时出现在白名单和黑名单中。');
  }
  const kv = getKv(env);
  const previous = await loadRuleSettings(kv, config);
  const hasPublicTtl = body.publicTtlSeconds !== undefined && body.publicTtlSeconds !== null && body.publicTtlSeconds !== '';
  const publicTtlSeconds = hasPublicTtl ? parseExpiresIn(body.publicTtlSeconds) : previous.publicTtlSeconds;
  const publicCreateEnabled = body.publicCreateEnabled === undefined ? previous.publicCreateEnabled : parseAdminBoolean(body.publicCreateEnabled, '公众创建开关');
  const whitelistPermanentEnabled = body.whitelistPermanentEnabled === undefined ? previous.whitelistPermanentEnabled : parseAdminBoolean(body.whitelistPermanentEnabled, '白名单永久开关');
  const publicDailyLimit = body.publicDailyLimit === undefined ? previous.publicDailyLimit : parseAdminInteger(body.publicDailyLimit, '全站每日上限', 0, MAX_PUBLIC_DAILY_LIMIT);
  const publicIpHourLimit = body.publicIpHourLimit === undefined ? previous.publicIpHourLimit : parseAdminInteger(body.publicIpHourLimit, '每 IP 每小时上限', 0, MAX_PUBLIC_IP_LIMIT);
  const publicIpDayLimit = body.publicIpDayLimit === undefined ? previous.publicIpDayLimit : parseAdminInteger(body.publicIpDayLimit, '每 IP 每日上限', 0, MAX_PUBLIC_IP_LIMIT);
  const publicMaxUrlLength = body.publicMaxUrlLength === undefined ? previous.publicMaxUrlLength : parseAdminInteger(body.publicMaxUrlLength, '公众链接最大长度', 256, config.maxUrlLength);
  const removedWhitelist = previous.whitelist.filter((domain) => !whitelist.includes(domain));
  const addedBlacklist = blacklist.filter((domain) => !previous.blacklist.includes(domain));
  const purgeDomains = [...removedWhitelist];
  for (const domain of addedBlacklist) if (!purgeDomains.includes(domain)) purgeDomains.push(domain);
  let purgeKeys = [];
  if (purgeDomains.length) {
    try {
      purgeKeys = await collectRecordsForDomains(kv, purgeDomains);
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(503, 'CLEANUP_FAILED', '无法读取旧短链记录，域名规则未修改，请稍后重试。');
    }
  }
  const revokeGuestWhitelist = previous.whitelistPermanentEnabled !== false && whitelistPermanentEnabled === false;
  let removedWhitelistPermanentRecords = 0;
  if (revokeGuestWhitelist) {
    const guestWhitelistKeys = await collectGuestWhitelistPermanentRecords(kv);
    removedWhitelistPermanentRecords = guestWhitelistKeys.length;
    for (const name of guestWhitelistKeys) if (!purgeKeys.includes(name)) purgeKeys.push(name);
  }
  try {
    await saveRuleSettings(kv, {
      whitelist,
      blacklist,
      publicTtlSeconds,
      publicCreateEnabled,
      whitelistPermanentEnabled,
      publicDailyLimit,
      publicIpHourLimit,
      publicIpDayLimit,
      publicMaxUrlLength,
    });
  } catch (error) {
    console.error('KV settings write failed:', error && error.message ? error.message : error);
    throw new HttpError(503, 'KV_WRITE_FAILED', '管理员设置保存失败，请稍后重试。');
  }
  let deletedRecords = 0;
  for (const name of purgeKeys) {
    try {
      await kv.delete(name);
      await removePermanentMarker(kv, name);
      deletedRecords += 1;
    } catch (error) {
      console.error('KV cleanup delete failed:', error && error.message ? error.message : error);
    }
  }
  let publicDailyUsed = 0;
  try {
    publicDailyUsed = await readQuotaCount(kv, dailyQuotaKey(Date.now()));
  } catch {
    publicDailyUsed = 0;
  }
  return jsonResponse({
    ok: true,
    whitelist,
    blacklist,
    publicTtlSeconds,
    publicTtlMs: publicTtlSeconds * 1000,
    publicCreateEnabled,
    whitelistPermanentEnabled,
    publicDailyLimit,
    publicIpHourLimit,
    publicIpDayLimit,
    publicMaxUrlLength,
    maxUrlLength: config.maxUrlLength,
    publicDailyUsed,
    removedWhitelist,
    addedBlacklist,
    removedWhitelistPermanentRecords,
    deletedRecords,
    cleanupPending: purgeKeys.length - deletedRecords,
  }, 200, config);
}

function notFoundPage() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#f3f3f0">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Orbitron:wght@400..900&family=Noto+Sans+SC:wght@100..900&display=swap">
<title>链接走丢了 · 020 短链</title>
<style>
  :root{color-scheme:light dark;--paper:#f3f3f0;--card:#ffffff;--ink:#111111;--muted:#6d6d68;--line:#e2e2dd;--mark-bg:#111111;--mark-ink:#ffffff}
  @media (prefers-color-scheme:dark){:root{--paper:#0b0b0b;--card:#141414;--ink:#f4f4f1;--muted:#a0a09a;--line:#2c2c2c;--mark-bg:#f4f4f1;--mark-ink:#111111}}
  *{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--paper);color:var(--ink);font-family:"Orbitron","Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif}
  .card{width:min(100%,560px);background:var(--card);border:1px solid var(--line);border-radius:24px;padding:44px 36px;box-shadow:0 32px 72px -40px rgba(0,0,0,.32);text-align:center}
  .mark{width:60px;height:60px;margin:0 auto 24px;border-radius:16px;display:grid;place-items:center;background:var(--mark-bg);color:var(--mark-ink);font:800 22px/1 "Orbitron","Noto Sans SC",sans-serif}
  .code{font:700 11px/1 "Orbitron","Noto Sans SC",sans-serif;letter-spacing:.16em;color:var(--muted);margin:0 0 15px}
  h1{margin:0;font-size:clamp(30px,6vw,42px);letter-spacing:-.04em;line-height:1.15}
  p{margin:16px auto 28px;max-width:24em;color:var(--muted);line-height:1.8;font-size:15px}
  a{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 26px;background:var(--ink);color:var(--paper);border:1px solid var(--ink);border-radius:12px;text-decoration:none;font-weight:750;box-shadow:0 12px 24px -16px rgba(0,0,0,.35);transition:transform .18s ease,opacity .18s ease}
  a:hover{transform:translateY(-1px);opacity:.9}
  @media (max-width:520px){.card{padding:34px 22px;border-radius:22px}}
  @media (prefers-reduced-motion:reduce){a{transition:none}}
</style>
</head>
<body>
  <main class="card">
    <div class="mark">020</div>
    <p class="code">404 · LINK NOT FOUND</p>
    <h1>这条链接走丢了。</h1>
    <p>它可能从未存在，也可能已经到期被自动清理。检查一下地址，或者回到首页再生成一条新的。</p>
    <a href="/">← 返回 020 短链</a>
  </main>
</body>
</html>`;
}

async function handleRequest(request, env) {
  const method = request.method.toUpperCase();
  const requestUrl = new URL(request.url);
  const pathname = requestUrl.pathname;
  const config = getConfig(env);

  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(config) });
  }

  if (pathname === '/' || pathname === '/index.html') {
    if (method === 'POST' && pathname === '/') return handleShorten(request, env, config);
    if (method !== 'GET' && method !== 'HEAD') {
      return errorResponse(405, 'METHOD_NOT_ALLOWED', '不支持的请求方法。', config);
    }
    return htmlResponse(UI_HTML, 200, config, method === 'HEAD');
  }

  if (pathname === '/api/admin/login') {
    if (method !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', '该接口仅支持 POST。', config, { Allow: 'POST, OPTIONS' });
    return handleAdminLogin(request, env, config);
  }

  if (pathname === '/api/admin/settings') {
    if (method === 'GET' || method === 'HEAD') return handleAdminGetSettings(request, env, config);
    if (method === 'POST') return handleAdminSaveSettings(request, env, config);
    return errorResponse(405, 'METHOD_NOT_ALLOWED', '该接口仅支持 GET 或 POST。', config, { Allow: 'GET, POST, OPTIONS' });
  }

  if (pathname === '/api/admin/permanent') {
    if (method === 'GET' || method === 'HEAD') return handleAdminListPermanent(request, env, config);
    if (method === 'POST') return handleAdminPermanentAction(request, env, config);
    return errorResponse(405, 'METHOD_NOT_ALLOWED', '该接口仅支持 GET 或 POST。', config, { Allow: 'GET, POST, OPTIONS' });
  }

  if (pathname === '/api/info') {
    if (method !== 'GET' && method !== 'HEAD') return errorResponse(405, 'METHOD_NOT_ALLOWED', '不支持的请求方法。', config);
    let defaultTtlMs = config.shortenTimeout;
    let publicCreateEnabled = true;
    let whitelistPermanentEnabled = true;
    let publicMaxUrlLength = Math.min(DEFAULT_PUBLIC_MAX_URL_LENGTH, config.maxUrlLength);
    try {
      if (env && env.LINKS && typeof env.LINKS.get === 'function') {
        const rules = await loadRuleSettings(env.LINKS, config);
        defaultTtlMs = rules.publicTtlMs;
        publicCreateEnabled = rules.publicCreateEnabled;
        whitelistPermanentEnabled = rules.whitelistPermanentEnabled;
        publicMaxUrlLength = rules.publicMaxUrlLength;
      }
    } catch {
      // KV 暂时不可读时使用环境变量种子展示，创建短链时仍会进行严格检查。
    }
    const payload = {
      ok: true,
      name: '020 短链',
      version: VERSION,
      demoMode: config.demoMode,
      notice: config.demoNotice,
      defaultTtlMs,
      publicCreateEnabled,
      whitelistPermanentEnabled,
      publicMaxUrlLength,
      defaultLen: config.defaultLen,
      adminEnabled: Boolean(config.password),
      maxUrlLength: config.maxUrlLength,
    };
    if (method === 'HEAD') {
      return new Response(null, { status: 200, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...corsHeaders(config) } });
    }
    return jsonResponse(payload, 200, config);
  }

  if (pathname === '/api/health') {
    if (method !== 'GET' && method !== 'HEAD') return errorResponse(405, 'METHOD_NOT_ALLOWED', '不支持的请求方法。', config);
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } });
    return jsonResponse({ ok: true, status: 200, version: VERSION, time: new Date().toISOString() }, 200, config);
  }

  if (pathname === '/api/shorten') {
    if (method !== 'POST') return errorResponse(405, 'METHOD_NOT_ALLOWED', '该接口仅支持 POST。', config, { Allow: 'POST, OPTIONS' });
    return handleShorten(request, env, config);
  }

  if (pathname.startsWith('/api/')) {
    return errorResponse(404, 'API_NOT_FOUND', '接口不存在。', config);
  }

  if (pathname === '/favicon.ico') {
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'public, max-age=86400' } });
  }

  if (method === 'GET' || method === 'HEAD') {
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 1) {
      let key;
      try {
        key = decodeURIComponent(segments[0]);
      } catch {
        return htmlResponse(notFoundPage(), 404, config, method === 'HEAD');
      }
      if (key && !key.includes('/') && key.length <= 128) {
        const kv = getKv(env);
        const rules = await loadRuleSettings(kv, config);
        const effectiveConfig = { ...config, whiteList: rules.whitelist, blockedHosts: rules.blacklist, shortenTimeout: rules.publicTtlMs, whitelistPermanentEnabled: rules.whitelistPermanentEnabled };
        const record = await loadTarget(kv, key, effectiveConfig);
        if (record) {
          return new Response(null, {
            status: 302,
            headers: {
              Location: record.url,
              'Cache-Control': 'no-store',
              'Referrer-Policy': 'no-referrer',
              'X-Robots-Tag': 'noindex, nofollow',
            },
          });
        }
      }
    }
    return htmlResponse(notFoundPage(), 404, config, method === 'HEAD');
  }

  return errorResponse(405, 'METHOD_NOT_ALLOWED', '不支持的请求方法。', config);
}

export default {
  async fetch(request, env) {
    let config = getConfig({});
    try {
      config = getConfig(env);
      return await handleRequest(request, env);
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.status >= 500) console.error(`${error.code}: ${error.message}`);
        return errorResponse(error.status, error.code, error.message, config);
      }
      console.error('Unhandled worker error:', error && error.stack ? error.stack : error);
      return errorResponse(500, 'INTERNAL_ERROR', '服务暂时出了点问题，请稍后再试。', config);
    }
  },
};
