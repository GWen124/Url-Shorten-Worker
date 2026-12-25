import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../index.js';

const ORIGIN = 'https://short.test';
const ADMIN_PASSWORD = 'correct horse battery staple';

class MemoryKV {
  constructor() {
    this.store = new Map();
    this.puts = [];
    this.deleted = [];
  }
  seed(key, value, options = {}) {
    const expiresAt = options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
    this.store.set(key, { value: String(value), expiresAt });
  }
  async get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }
  async put(key, value, options = {}) {
    this.puts.push({ key, value, options });
    const expiresAt = options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
    this.store.set(String(key), { value: String(value), expiresAt });
  }
  async delete(key) {
    this.deleted.push(key);
    this.store.delete(key);
  }
  async list(options = {}) {
    const prefix = options.prefix || '';
    const limit = Number(options.limit) > 0 ? Number(options.limit) : 1000;
    const names = [...this.store.keys()].filter((name) => name.startsWith(prefix)).sort();
    const start = options.cursor ? Number(options.cursor) : 0;
    const page = names.slice(start, start + limit);
    const next = start + page.length;
    const complete = next >= names.length;
    return { keys: page.map((name) => ({ name })), list_complete: complete, ...(complete ? {} : { cursor: String(next) }) };
  }
}

function makeEnv(overrides = {}) {
  return { LINKS: new MemoryKV(), PASSWORD: ADMIN_PASSWORD, ...overrides };
}

function linkPuts(env) {
  return env.LINKS.puts.filter((entry) => !entry.key.startsWith('__020_'));
}

function lastLinkPut(env) {
  return linkPuts(env).at(-1);
}

function call(env, pathname = '/', init = {}) {
  return worker.fetch(new Request(ORIGIN + pathname, init), env, { waitUntil() {} });
}

function postJson(env, body, headers = {}, pathname = '/api/shorten') {
  return call(env, pathname, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function readJson(response) {
  return response.json();
}

describe('pages and metadata', () => {
  test('GET / serves the polished self-contained app with security headers', async () => {
    const response = await call(makeEnv(), '/');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /^text\/html; charset=utf-8/i);
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
    const csp = response.headers.get('Content-Security-Policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /style-src 'unsafe-inline' https:\/\/fonts\.googleapis\.com/);
    assert.match(csp, /font-src 'self' data: https:\/\/fonts\.gstatic\.com/);
    const html = await response.text();
    assert.match(html, /fonts\.googleapis\.com\/css2\?family=Orbitron:wght@400\.\.900&family=Noto\+Sans\+SC:wght@100\.\.900&display=swap/);
    assert.match(html, /--font-sans: "Orbitron", "Noto Sans SC"/);
    assert.match(html, /data-theme-option="system"/);
    assert.match(html, /跟随系统/);
    assert.match(html, /公众短链默认有效期/);
    assert.match(html, /id="publicTtlForm"/);
    assert.match(html, /id="publicTtlSelect" disabled/);
    assert.match(html, /id="publicTtlSaveBtn"[^>]*disabled/);
    assert.match(html, /<option value="259200" selected>3 天<\/option>/);
    assert.equal(html.includes('id="publicExpirySelect"'), false);
    assert.match(html, /自定义后缀有效期/);
    assert.match(html, /id="expirySelect"[^>]*disabled/);
    assert.equal((html.match(/<option value="259200">3 天<\/option>/g) || []).length, 1);
    assert.match(html, /id="adminEntryBtn"/);
    assert.match(html, /管理员登录/);
    assert.match(html, /id="adminLoginDialog"/);
    assert.match(html, /id="adminConsoleDialog"/);
    assert.match(html, /管理员设置/);
    assert.match(html, /id="adminCreateForm"/);
    assert.match(html, /高级创建/);
    assert.match(html, /id="adminUrlInput"/);
    assert.match(html, /id="adminCreateBtn"/);
    assert.match(html, /公开创建限制/);
    assert.match(html, /id="publicLimitForm"/);
    assert.match(html, /id="publicCreateEnabledToggle"/);
    assert.match(html, /id="publicDailyLimit"/);
    assert.match(html, /id="publicIpHourLimit"/);
    assert.match(html, /id="publicIpDayLimit"/);
    assert.match(html, /id="publicMaxUrlLength"/);
    assert.match(html, /id="adminLimitSaveBtn"/);
    assert.match(html, /白名单公众短链永久有效/);
    assert.match(html, /id="whitelistPermanentToggle"[^>]*checked/);
    assert.match(html, /id="whitelistModeBadge"/);
    assert.match(html, /id="whitelistPolicySuffix"/);
    assert.match(html, /白名单域名永久有效/);
    assert.match(html, /关闭后，白名单仍允许公众创建/);
    assert.match(html, /永久链接/);
    assert.match(html, /id="permanentList"/);
    assert.match(html, /id="permanentClearBtn"[^>]*disabled/);
    assert.match(html, /id="permanentSearchInput"/);
    assert.match(html, /加入白名单/);
    assert.match(html, /加入黑名单/);
    assert.equal(html.includes('id="passwordInput"'), false);
    assert.equal(html.includes('id="advancedToggle"'), false);
    assert.equal(html.includes('id="advancedPanel"'), false);
    assert.match(html, /020 短链/);
    assert.match(html, /id="shortenForm"/);
    assert.match(html, /id="qrDialog"/);
    assert.match(html, /Copyright © <span id="footerYears">/);
    assert.match(html, /GW124\.COM/);
    assert.match(html, /Powered by <a[^>]+>Wen<\/a>/);
    assert.ok(html.includes('href="https://github.com/GWen124" target="_blank" rel="noopener noreferrer">Wen</a>'));
    assert.doesNotMatch(html, /footer-second-line|blog\.gw124\.com|t\.me\/WenGe124_Bot|mailto:admin@gw124\.com/);
    assert.doesNotMatch(html, /__STYLES__|__QRCODE__|__APP_JS__|__UI_HTML__/);
    assert.doesNotMatch(html, /cdn\.jsdelivr\.net|bootstrap@|jquery/i);
  });

  test('HEAD / returns headers without a body', async () => {
    const response = await call(makeEnv(), '/', { method: 'HEAD' });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '');
    assert.match(response.headers.get('Content-Type'), /^text\/html/);
  });

  test('GET /index.html is an alias of the app', async () => {
    const response = await call(makeEnv(), '/index.html');
    assert.equal(response.status, 200);
    assert.match(await response.text(), /缩短一个链接/);
  });

  test('GET /api/info exposes only public runtime hints', async () => {
    const env = makeEnv({ WHITE_LIST: '["secret-domain.test"]' });
    const response = await call(env, '/api/info');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /^application\/json/);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const info = await readJson(response);
    assert.equal(info.ok, true);
    assert.equal(info.version, '2.7.1');
    assert.equal(info.demoMode, true);
    assert.equal(info.defaultTtlMs, 259200000);
    assert.equal(info.defaultLen, 6);
    assert.equal(info.adminEnabled, true);
    assert.equal(info.maxUrlLength, 4096);
    assert.equal('password' in info, false);
    assert.equal(JSON.stringify(info).includes('secret-domain.test'), false);
    assert.equal(JSON.stringify(info).includes(ADMIN_PASSWORD), false);
  });

  test('adminEnabled is false when no password is configured', async () => {
    const info = await readJson(await call(makeEnv({ PASSWORD: undefined }), '/api/info'));
    assert.equal(info.adminEnabled, false);
  });

  test('GET /api/health responds with JSON', async () => {
    const response = await call(makeEnv(), '/api/health');
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.status, 200);
    assert.equal(typeof body.time, 'string');
  });

  test('favicon placeholder returns 204 rather than hitting KV', async () => {
    const response = await call(makeEnv(), '/favicon.ico');
    assert.equal(response.status, 204);
  });
});

describe('guest shortening', () => {
  test('demo visitor receives a random key, TTL metadata and working redirect', async () => {
    const env = makeEnv();
    const before = Date.now();
    const response = await postJson(env, { url: 'https://example.com/articles/hello?ref=020&lang=zh#top' });
    const after = Date.now();
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Type'), /^application\/json/);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.status, 200);
    assert.match(body.key, /^\/[23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
    assert.equal(body.shortUrl, ORIGIN + body.key);
    assert.equal(body.url, 'https://example.com/articles/hello?ref=020&lang=zh#top');
    assert.equal(body.alias, body.key.slice(1));
    assert.ok(body.createdAt >= before && body.createdAt <= after);
    assert.equal(body.expiresAt, body.createdAt + 259200000);

    const stored = linkPuts(env)[0];
    assert.equal(stored.key, body.alias);
    assert.equal(stored.options.expirationTtl, 259200);
    const record = JSON.parse(stored.value);
    assert.equal(record.v, 2);
    assert.equal(record.owner, 'guest');
    assert.equal(record.url, body.url);
    assert.equal(record.expiresAt, body.expiresAt);

    const redirect = await call(env, body.key);
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('Location'), body.url);
    assert.equal(redirect.headers.get('Cache-Control'), 'no-store');
    assert.equal(redirect.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  });

  test('legacy POST / is still accepted', async () => {
    const env = makeEnv();
    const response = await postJson(env, { url: 'https://example.org/legacy' }, {}, '/');
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.match(body.key, /^\/[A-Za-z0-9]{6}$/);
  });

  test('DEFAULT_LEN controls random key length', async () => {
    const env = makeEnv({ DEFAULT_LEN: '9' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    assert.equal(body.alias.length, 9);
  });

  test('guest hash passwords from the old client are not accepted as admin', async () => {
    const env = makeEnv({ DEMO_MODE: 'false' });
    const response = await postJson(env, { url: 'https://example.com/', hash: 'deadbeef', key: 'mine' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_REQUIRED');
    assert.equal(linkPuts(env).length, 0);
  });
});

describe('URL validation', () => {
  const badUrls = [
    ['missing url', {}, 'INVALID_URL'],
    ['empty string', { url: '' }, 'INVALID_URL'],
    ['whitespace', { url: '   ' }, 'INVALID_URL'],
    ['non-string', { url: 123 }, 'INVALID_URL'],
    ['garbage', { url: 'not a url' }, 'INVALID_URL'],
    ['ftp scheme', { url: 'ftp://example.com/file' }, 'INVALID_URL'],
    ['javascript scheme', { url: 'javascript:alert(1)' }, 'INVALID_URL'],
    ['data scheme', { url: 'data:text/html,<script>alert(1)</script>' }, 'INVALID_URL'],
    ['credentials', { url: 'https://user:pass@example.com/' }, 'INVALID_URL'],
    ['username only', { url: 'https://user@example.com/' }, 'INVALID_URL'],
    ['self reference', { url: 'https://short.test/abc' }, 'SELF_LINK'],
    ['self reference with trailing dot', { url: 'https://short.test./abc' }, 'SELF_LINK'],
    ['control characters', { url: 'https://example.com/a\u0000b' }, 'INVALID_URL'],
  ];

  for (const [name, payload, code] of badUrls) {
    test(`rejects ${name}`, async () => {
      const env = makeEnv();
      const response = await postJson(env, payload);
      assert.equal(response.status, 400);
      const body = await readJson(response);
      assert.equal(body.ok, false);
      assert.equal(body.status, 400);
      assert.equal(body.code, code);
      assert.equal(typeof body.error, 'string');
      assert.equal(linkPuts(env).length, 0);
    });
  }

  test('rejects URLs beyond MAX_URL_LENGTH', async () => {
    const env = makeEnv({ MAX_URL_LENGTH: '256' });
    const response = await postJson(env, { url: 'https://example.com/' + 'a'.repeat(300) });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'URL_TOO_LONG');
  });

  test('normalizes host casing and encodes spaces safely', async () => {
    const env = makeEnv();
    const response = await postJson(env, { url: '  HTTPS://Example.COM/a b?q=1  ' });
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.url, 'https://example.com/a%20b?q=1');
  });

  test('BLOCKED_HOSTS blocks exact hosts and subdomains, not lookalikes', async () => {
    const env = makeEnv({ BLOCKED_HOSTS: '["evil.test", "bad.example"]' });
    for (const url of ['https://evil.test/x', 'https://deep.sub.evil.test/x', 'https://bad.example/']) {
      const response = await postJson(env, { url });
      assert.equal(response.status, 400, url);
      assert.equal((await readJson(response)).code, 'BLOCKED_HOST');
    }
    const ok = await postJson(env, { url: 'https://notevil.test/' });
    assert.equal(ok.status, 200);
  });

  test('invalid JSON bodies and oversized bodies are rejected', async () => {
    const env = makeEnv();
    let response = await postJson(env, '{not json');
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'INVALID_JSON');

    response = await postJson(env, '[]');
    assert.equal(response.status, 400);

    response = await postJson(env, '');
    assert.equal(response.status, 400);

    response = await postJson(env, { url: 'https://example.com/', padding: 'x'.repeat(40000) });
    assert.equal(response.status, 413);
    assert.equal((await readJson(response)).code, 'PAYLOAD_TOO_LARGE');
  });

  test('blocked hosts can use a comma separated list', async () => {
    const env = makeEnv({ BLOCKED_HOSTS: 'spam.test, ads.example' });
    const response = await postJson(env, { url: 'https://img.spam.test/x' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'BLOCKED_HOST');
  });
});

describe('demo mode, expiry and whitelist', () => {
  test('demo mode off rejects guests while allowing whitelisted domains to be permanent', async () => {
    const env = makeEnv({ DEMO_MODE: 'false', WHITE_LIST: '["example.com"]' });
    let response = await postJson(env, { url: 'https://other.test/' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'DEMO_DISABLED');

    response = await postJson(env, { url: 'https://example.com/path' });
    assert.equal(response.status, 200);
    let body = await readJson(response);
    assert.equal(body.expiresAt, null);
    assert.deepEqual(lastLinkPut(env).options, {});
    let record = JSON.parse(lastLinkPut(env).value);
    assert.equal(record.owner, 'guest');
    assert.equal(record.permanentReason, 'whitelist');

    response = await postJson(env, { url: 'https://docs.example.com/path' });
    assert.equal(response.status, 200);
    body = await readJson(response);
    assert.equal(body.expiresAt, null);
    record = JSON.parse(lastLinkPut(env).value);
    assert.equal(record.permanentReason, 'whitelist');

    response = await postJson(env, { url: 'https://notexample.com/path' });
    assert.equal(response.status, 403);
  });

  test('whitelisted targets and subdomains are permanent in demo mode', async () => {
    const env = makeEnv({ WHITE_LIST: '["gw124.com"]' });
    for (const url of ['https://gw124.com/', 'https://icons.gw124.com/icon/Coin']) {
      const response = await postJson(env, { url });
      assert.equal(response.status, 200);
      const body = await readJson(response);
      assert.equal(body.expiresAt, null);
      assert.deepEqual(lastLinkPut(env).options, {});
      assert.equal(JSON.parse(lastLinkPut(env).value).permanentReason, 'whitelist');
    }
  });

  test('expirationTtl is clamped to KV minimum of 60 seconds but exact expiry is still enforced', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '5000' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    const put = lastLinkPut(env);
    assert.equal(put.options.expirationTtl, 60);
    assert.ok(body.expiresAt - body.createdAt === 5000);
  });

  test('SHORTEN_TIMEOUT=0 makes guest links permanent', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '0' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    assert.equal(body.expiresAt, null);
    assert.deepEqual(lastLinkPut(env).options, {});
  });

  test('SHORTEN_TIMEOUT supports the legacy multiplication expression', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1000 * 60 * 60' });
    const info = await readJson(await call(env, '/api/info'));
    assert.equal(info.defaultTtlMs, 3600000);
    assert.equal(linkPuts(env).length, 0);
  });

  test('REMOVE_COMPLETELY=false leaves tombstones in KV', async () => {
    const env = makeEnv({ REMOVE_COMPLETELY: 'false' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    assert.deepEqual(lastLinkPut(env).options, {});
    env.LINKS.seed(body.alias, JSON.stringify({ v: 2, url: 'https://example.com/', createdAt: Date.now() - 1000, owner: 'guest', expiresAt: Date.now() - 1 }));
    const response = await call(env, body.key);
    assert.equal(response.status, 404);
    assert.equal(env.LINKS.deleted.includes(body.alias), false);
    assert.ok(env.LINKS.store.has(body.alias));
  });

  test('expired records return 404 and are cleaned up when enabled', async () => {
    const env = makeEnv({ REMOVE_COMPLETELY: 'true' });
    const record = JSON.stringify({ v: 2, url: 'https://example.com/gone', createdAt: Date.now() - 1000, owner: 'guest', expiresAt: Date.now() - 1 });
    env.LINKS.seed('expired', record);
    const response = await call(env, '/expired');
    assert.equal(response.status, 404);
    assert.equal(response.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert.match(await response.text(), /这条链接走丢了/);
    assert.ok(env.LINKS.deleted.includes('expired'));
    assert.equal(env.LINKS.store.has('expired'), false);
  });

  test('unparseable records fail closed as 404', async () => {
    const env = makeEnv();
    env.LINKS.seed('broken', '{not-json');
    env.LINKS.seed('script', 'javascript:alert(1)');
    assert.equal((await call(env, '/broken')).status, 404);
    assert.equal((await call(env, '/script')).status, 404);
  });
});

describe('admin features', () => {
  test('admin password enables custom alias, permanent storage and lowercase normalization', async () => {
    const env = makeEnv();
    const response = await postJson(env, {
      url: 'https://example.com/launch',
      key: '  Launch-2026 ',
      password: ADMIN_PASSWORD,
    });
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.ok, true);
    assert.equal(body.alias, 'launch-2026');
    assert.equal(body.key, '/launch-2026');
    assert.equal(body.expiresAt, null);
    const put = lastLinkPut(env);
    assert.equal(put.key, 'launch-2026');
    assert.deepEqual(put.options, {});
    assert.equal(JSON.parse(put.value).owner, 'admin');
    const redirect = await call(env, '/launch-2026');
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('Location'), 'https://example.com/launch');
  });

  test('Authorization: Bearer works for programmatic clients', async () => {
    const env = makeEnv();
    const response = await postJson(env, { url: 'https://example.com/api', key: 'from-api' }, { Authorization: `Bearer ${ADMIN_PASSWORD}` });
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).alias, 'from-api');
  });

  test('wrong or malformed admin credentials return 401 even without admin-only fields', async () => {
    const env = makeEnv();
    let response = await postJson(env, { url: 'https://example.com/', password: 'wrong' });
    assert.equal(response.status, 401);
    assert.equal((await readJson(response)).code, 'INVALID_PASSWORD');

    response = await postJson(env, { url: 'https://example.com/' }, { Authorization: 'Bearer wrong' });
    assert.equal(response.status, 401);

    response = await postJson(env, { url: 'https://example.com/' }, { Authorization: 'Basic abc' });
    assert.equal(response.status, 401);
    assert.equal(linkPuts(env).length, 0);
  });

  test('admin-only fields require valid authentication', async () => {
    const env = makeEnv();
    let response = await postJson(env, { url: 'https://example.com/', key: 'mine' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_REQUIRED');

    response = await postJson(env, { url: 'https://example.com/', expiresIn: 3600 });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_REQUIRED');

    response = await postJson(env, { url: 'https://example.com/', key: 'mine', password: 'wrong' });
    assert.equal(response.status, 401);
    assert.equal(linkPuts(env).length, 0);
  });

  test('admin features are disabled when PASSWORD is not configured', async () => {
    const env = makeEnv({ PASSWORD: undefined });
    let response = await postJson(env, { url: 'https://example.com/', password: 'anything' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_DISABLED');

    response = await postJson(env, { url: 'https://example.com/', key: 'mine' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_DISABLED');
    assert.equal(linkPuts(env).length, 0);
  });

  test('existing alias causes 409 until overwrite is explicitly requested', async () => {
    const env = makeEnv();
    let response = await postJson(env, { url: 'https://example.com/first', key: 'brand', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    response = await postJson(env, { url: 'https://example.com/second', key: 'brand', password: ADMIN_PASSWORD });
    assert.equal(response.status, 409);
    const conflict = await readJson(response);
    assert.equal(conflict.code, 'ALIAS_TAKEN');
    assert.match(conflict.error, /已被占用/);
    assert.equal((await call(env, '/brand')).headers.get('Location'), 'https://example.com/first');

    response = await postJson(env, { url: 'https://example.com/second', key: 'brand', password: ADMIN_PASSWORD, overwrite: true });
    assert.equal(response.status, 200);
    assert.equal((await call(env, '/brand')).headers.get('Location'), 'https://example.com/second');
    assert.equal(linkPuts(env).length, 2);
  });

  test('expired alias can be claimed without overwrite flag', async () => {
    const env = makeEnv();
    env.LINKS.seed('again', JSON.stringify({ v: 2, url: 'https://old.example/', createdAt: Date.now() - 5000, owner: 'admin', expiresAt: Date.now() - 1000 }));
    const response = await postJson(env, { url: 'https://new.example/', key: 'again', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal((await call(env, '/again')).headers.get('Location'), 'https://new.example/');
  });

  test('admin custom alias can set a custom expiry or remain permanent by default', async () => {
    const env = makeEnv();
    const before = Date.now();
    let response = await postJson(env, { url: 'https://example.com/temp', key: 'temp', password: ADMIN_PASSWORD, expiresIn: 3600 });
    let body = await readJson(response);
    assert.ok(body.expiresAt >= before + 3600000 && body.expiresAt <= Date.now() + 3600000);
    let put = lastLinkPut(env);
    assert.equal(put.key, 'temp');
    assert.equal(put.options.expirationTtl, 3600);
    assert.equal(JSON.parse(put.value).owner, 'admin');

    response = await postJson(env, { url: 'https://example.com/forever', key: 'forever', password: ADMIN_PASSWORD });
    body = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(body.alias, 'forever');
    assert.equal(body.expiresAt, null);
    put = lastLinkPut(env);
    assert.equal(put.key, 'forever');
    assert.deepEqual(put.options, {});
  });

  test('authenticated admin without a custom alias still uses the public default expiry', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1000 * 60 * 60' });
    const before = Date.now();
    const response = await postJson(env, { url: 'https://example.com/random', password: ADMIN_PASSWORD });
    const body = await readJson(response);
    assert.equal(response.status, 200);
    assert.notEqual(body.alias, 'random');
    assert.equal(body.expiresAt - body.createdAt, 3600000);
    assert.ok(body.expiresAt >= before + 3600000);
    const put = lastLinkPut(env);
    assert.equal(put.key, body.alias);
    assert.equal(put.options.expirationTtl, 3600);
    assert.equal(JSON.parse(put.value).owner, 'admin');
  });

  test('admin can override the public default expiry for a random link, including permanent', async () => {
    const env = makeEnv();
    let response = await postJson(env, { url: 'https://example.com/random-temp', password: ADMIN_PASSWORD, expiresIn: 604800 });
    let body = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(body.expiresAt - body.createdAt, 604800000);
    assert.equal(lastLinkPut(env).options.expirationTtl, 604800);

    response = await postJson(env, { url: 'https://example.com/random-forever', password: ADMIN_PASSWORD, expiresIn: 0 });
    body = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(body.expiresAt, null);
    assert.deepEqual(lastLinkPut(env).options, {});
  });

  test('admin can shorten non-whitelisted domains when demo mode is off', async () => {
    const env = makeEnv({ DEMO_MODE: 'false' });
    const response = await postJson(env, { url: 'https://private.example/', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(lastLinkPut(env).value).owner, 'admin');
  });

  const invalidAliases = [
    ['too short', 'a'],
    ['too long', 'a'.repeat(33)],
    ['leading dash', '-dash'],
    ['leading underscore', '_under'],
    ['space', 'has space'],
    ['slash', 'a/b'],
    ['dot', 'a.b'],
    ['unicode', '短链'],
    ['punctuation', 'a!b'],
    ['reserved api', 'api'],
    ['reserved admin', 'admin'],
    ['non-string', 123],
  ];
  for (const [name, key] of invalidAliases) {
    test(`rejects invalid alias: ${name}`, async () => {
      const env = makeEnv();
      const response = await postJson(env, { url: 'https://example.com/', key, password: ADMIN_PASSWORD });
      assert.equal(response.status, 400);
      const body = await readJson(response);
      assert.ok(['INVALID_ALIAS', 'RESERVED_ALIAS'].includes(body.code));
      assert.equal(linkPuts(env).length, 0);
    });
  }

  test('rejects expiry outside the supported range', async () => {
    const env = makeEnv();
    for (const expiresIn of [-1, 30, 'abc', 11 * 365 * 24 * 60 * 60]) {
      const response = await postJson(env, { url: 'https://example.com/', password: ADMIN_PASSWORD, expiresIn });
      assert.equal(response.status, 400, String(expiresIn));
      assert.equal((await readJson(response)).code, 'INVALID_EXPIRY');
    }
    assert.equal(linkPuts(env).length, 0);
  });

  test('admin can use 2-character aliases with allowed punctuation', async () => {
    const env = makeEnv();
    for (const key of ['a1', 'a-', 'z_']) {
      const response = await postJson(env, { url: 'https://example.com/' + key, key, password: ADMIN_PASSWORD });
      assert.equal(response.status, 200, key);
    }
  });
});

describe('admin login and cloud domain rules', () => {
  const adminHeaders = { Authorization: `Bearer ${ADMIN_PASSWORD}` };
  const saveRules = (env, body, headers = adminHeaders) => postJson(env, body, headers, '/api/admin/settings');

  test('admin login validates password and reports disabled admin clearly', async () => {
    const env = makeEnv();
    let response = await postJson(env, {}, {}, '/api/admin/login');
    assert.equal(response.status, 401);
    assert.equal((await readJson(response)).code, 'INVALID_PASSWORD');

    response = await postJson(env, { password: 'wrong' }, {}, '/api/admin/login');
    assert.equal(response.status, 401);
    assert.equal((await readJson(response)).code, 'INVALID_PASSWORD');

    response = await postJson(env, { password: ADMIN_PASSWORD }, {}, '/api/admin/login');
    assert.equal(response.status, 200);
    assert.deepEqual(await readJson(response), { ok: true, admin: true });

    response = await postJson(makeEnv({ PASSWORD: undefined }), { password: ADMIN_PASSWORD }, {}, '/api/admin/login');
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_DISABLED');
  });

  test('admin settings require a valid bearer credential and disclose nothing otherwise', async () => {
    const env = makeEnv({ WHITE_LIST: '["Seed.TEST","*.docs.seed.test"]', BLOCKED_HOSTS: '["bad.seed"]' });
    let response = await call(env, '/api/admin/settings');
    assert.equal(response.status, 401);
    assert.equal((await readJson(response)).code, 'INVALID_PASSWORD');

    response = await call(env, '/api/admin/settings', { headers: { Authorization: 'Bearer wrong' } });
    assert.equal(response.status, 401);
    assert.equal((await readJson(response)).code, 'INVALID_PASSWORD');

    response = await call(env, '/api/admin/settings', { headers: adminHeaders });
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.deepEqual(body.whitelist, ['seed.test', 'docs.seed.test']);
    assert.deepEqual(body.blacklist, ['bad.seed']);
    assert.equal(body.persisted, false);
  });

  test('saved whitelist and blacklist override env seeds and take effect immediately', async () => {
    const env = makeEnv({ WHITE_LIST: '["seed.test"]', BLOCKED_HOSTS: '["old-blocked.test"]' });
    let response = await saveRules(env, {
      whitelist: ['seed.test', 'HTTPS://Docs.Example.COM/path', '*.go.example.com'],
      blacklist: ['spam.test'],
    });
    assert.equal(response.status, 200);
    let saved = await readJson(response);
    assert.deepEqual(saved.whitelist, ['seed.test', 'docs.example.com', 'go.example.com']);
    assert.deepEqual(saved.blacklist, ['spam.test']);
    assert.deepEqual(saved.removedWhitelist, []);
    assert.deepEqual(saved.addedBlacklist, ['spam.test']);
    assert.equal(saved.deletedRecords, 0);

    const info = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.deepEqual(info.whitelist, saved.whitelist);
    assert.deepEqual(info.blacklist, ['spam.test']);
    assert.equal(info.persisted, true);
    assert.equal(env.LINKS.puts.filter((entry) => entry.key === '__020_settings_v1__').length, 1);

    for (const url of ['https://go.example.com/a', 'https://deep.go.example.com/b', 'https://seed.test/c']) {
      response = await postJson(env, { url });
      assert.equal(response.status, 200, url);
      const body = await readJson(response);
      assert.equal(body.expiresAt, null, url);
      const put = lastLinkPut(env);
      assert.deepEqual(put.options, {});
      assert.equal(JSON.parse(put.value).permanentReason, 'whitelist');
    }

    for (const url of ['https://spam.test/a', 'https://deep.spam.test/b']) {
      response = await postJson(env, { url });
      assert.equal(response.status, 400, url);
      assert.equal((await readJson(response)).code, 'BLOCKED_HOST');
    }

    response = await postJson(env, { url: 'https://ordinary.test/page' });
    let body = await readJson(response);
    assert.equal(body.expiresAt - body.createdAt, 259200000);
    assert.equal(JSON.parse(lastLinkPut(env).value).permanentReason, undefined);
  });

  test('admin changes the global public default expiry for every public client', async () => {
    const env = makeEnv({ WHITE_LIST: '["loyal.test"]', SHORTEN_TIMEOUT: '1000 * 60 * 60 * 24 * 3' });
    let response = await saveRules(env, { whitelist: ['loyal.test'], blacklist: [], publicTtlSeconds: 604800 });
    assert.equal(response.status, 200);
    let saved = await readJson(response);
    assert.equal(saved.publicTtlSeconds, 604800);
    assert.equal(saved.publicTtlMs, 604800000);
    assert.equal(env.LINKS.store.get('__020_settings_v1__').value.includes('"publicTtlSeconds":604800'), true);

    let info = await readJson(await call(env, '/api/info'));
    assert.equal(info.defaultTtlMs, 604800000);

    for (let index = 0; index < 2; index += 1) {
      response = await postJson(env, { url: 'https://public-' + index + '.test/page' });
      assert.equal(response.status, 200);
      const body = await readJson(response);
      assert.equal(body.expiresAt - body.createdAt, 604800000);
      assert.equal(lastLinkPut(env).options.expirationTtl, 604800);
    }

    response = await postJson(env, { url: 'https://loyal.test/page' });
    assert.equal((await readJson(response)).expiresAt, null);
    assert.equal(lastLinkPut(env).options.expirationTtl, undefined);

    response = await postJson(env, { url: 'https://admin-random.test/page', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    const adminRandom = await readJson(response);
    assert.equal(adminRandom.expiresAt - adminRandom.createdAt, 604800000);

    // 保存其他设置但不传有效期时，沿用已保存的公众默认值。
    response = await saveRules(env, { whitelist: ['loyal.test', 'extra.test'], blacklist: [] });
    saved = await readJson(response);
    assert.equal(saved.publicTtlSeconds, 604800);

    // 改为永远不过期后，新公众短链立即永久。
    response = await saveRules(env, { whitelist: ['loyal.test'], blacklist: [], publicTtlSeconds: 0 });
    saved = await readJson(response);
    assert.equal(saved.publicTtlSeconds, 0);
    info = await readJson(await call(env, '/api/info'));
    assert.equal(info.defaultTtlMs, 0);
    response = await postJson(env, { url: 'https://public-forever.test/page' });
    const forever = await readJson(response);
    assert.equal(forever.expiresAt, null);
    assert.deepEqual(lastLinkPut(env).options, {});

    // 非法值不会覆盖已保存设置。
    for (const bad of [30, -1, 'abc', 11 * 365 * 24 * 60 * 60]) {
      response = await saveRules(env, { whitelist: ['loyal.test'], blacklist: [], publicTtlSeconds: bad });
      assert.equal(response.status, 400, String(bad));
      assert.equal((await readJson(response)).code, 'INVALID_EXPIRY');
    }
    info = await readJson(await call(env, '/api/info'));
    assert.equal(info.defaultTtlMs, 0);
  });

  test('admin settings seeded from env expose the env default until first save and old stored rules fall back safely', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1000 * 60 * 60' });
    let rules = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.equal(rules.publicTtlSeconds, 3600);
    assert.equal(rules.publicTtlMs, 3600000);
    assert.equal(rules.persisted, false);

    env.LINKS.seed('__020_settings_v1__', JSON.stringify({ v: 1, whitelist: ['old-rule.test'], blacklist: [], updatedAt: 1 }));
    rules = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.equal(rules.persisted, true);
    assert.deepEqual(rules.whitelist, ['old-rule.test']);
    assert.equal(rules.publicTtlSeconds, 3600);
    assert.equal((await readJson(await call(env, '/api/info'))).defaultTtlMs, 3600000);
  });

  test('domain rule validation rejects malformed input, overlap and oversized lists without overwriting', async () => {
    const env = makeEnv();
    const good = await saveRules(env, { whitelist: ['keep.test'], blacklist: ['bad.test'] });
    assert.equal(good.status, 200);

    let response = await saveRules(env, { whitelist: ['both.test'], blacklist: ['both.test'] });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'DOMAIN_RULE_CONFLICT');

    for (const domain of ['not a domain', 'http://', '', '*.', 'a'.repeat(64) + '.test']) {
      response = await saveRules(env, { whitelist: [domain], blacklist: [] });
      assert.equal(response.status, 400, domain);
      assert.equal((await readJson(response)).code, 'INVALID_DOMAIN', domain);
    }

    response = await saveRules(env, { whitelist: 'keep.test', blacklist: [] });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'INVALID_DOMAIN_LIST');

    response = await saveRules(env, { whitelist: Array.from({ length: 201 }, (_, index) => `d${index}.test`), blacklist: [] });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'TOO_MANY_DOMAINS');

    const current = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.deepEqual(current.whitelist, ['keep.test']);
    assert.deepEqual(current.blacklist, ['bad.test']);
  });

  test('removing a whitelist domain immediately deletes all existing links to it and its subdomains', async () => {
    const env = makeEnv();
    let response = await saveRules(env, { whitelist: ['keep.test', 'drop.test'], blacklist: ['blocked.test'] });
    assert.equal(response.status, 200);

    const created = {};
    for (const [name, url] of Object.entries({
      drop: 'https://drop.test/a',
      sub: 'https://sub.drop.test/b',
      keep: 'https://keep.test/keep',
      normal: 'https://normal.test/n',
      lookalike: 'https://notdrop.test/x',
    })) {
      response = await postJson(env, { url });
      assert.equal(response.status, 200, name);
      created[name] = (await readJson(response)).alias;
    }
    response = await postJson(env, { url: 'https://drop.test/admin', key: 'drop-admin', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    created.admin = (await readJson(response)).alias;
    assert.equal(env.LINKS.store.get('drop-admin').value.includes('"permanentReason":"whitelist"'), true);

    response = await saveRules(env, { whitelist: ['keep.test'], blacklist: ['blocked.test'] });
    assert.equal(response.status, 200);
    const saved = await readJson(response);
    assert.deepEqual(saved.removedWhitelist, ['drop.test']);
    assert.deepEqual(saved.addedBlacklist, []);
    assert.equal(saved.deletedRecords, 3);
    assert.equal(saved.cleanupPending, 0);

    for (const name of ['drop', 'sub', 'admin']) {
      assert.equal(env.LINKS.store.has(created[name]), false, name);
      assert.equal((await call(env, '/' + created[name])).status, 404, name);
    }
    for (const name of ['keep', 'normal', 'lookalike']) {
      assert.equal(env.LINKS.store.has(created[name]), true, name);
      assert.equal((await call(env, '/' + created[name])).status, 302, name);
    }
  });

  test('adding a domain to the blacklist removes its existing links and blocks redirects', async () => {
    const env = makeEnv();
    await saveRules(env, { whitelist: [], blacklist: [] });
    let response = await postJson(env, { url: 'https://later-blocked.test/a' });
    const alias = (await readJson(response)).alias;
    assert.equal((await call(env, '/' + alias)).status, 302);

    response = await saveRules(env, { whitelist: [], blacklist: ['later-blocked.test'] });
    assert.equal(response.status, 200);
    const saved = await readJson(response);
    assert.deepEqual(saved.addedBlacklist, ['later-blocked.test']);
    assert.equal(saved.deletedRecords, 1);
    assert.equal(env.LINKS.store.has(alias), false);
    assert.equal((await call(env, '/' + alias)).status, 404);
    response = await postJson(env, { url: 'https://later-blocked.test/new' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'BLOCKED_HOST');
  });

  test('redirects fail closed immediately when KV list missed a removed whitelist record', async () => {
    const env = makeEnv();
    await saveRules(env, { whitelist: ['vanish.test'], blacklist: [] });
    let response = await postJson(env, { url: 'https://vanish.test/a' });
    const alias = (await readJson(response)).alias;
    env.LINKS.list = async () => ({ keys: [], list_complete: true });
    response = await saveRules(env, { whitelist: [], blacklist: [] });
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).deletedRecords, 0);
    assert.equal(env.LINKS.store.has(alias), true);
    response = await call(env, '/' + alias);
    assert.equal(response.status, 404);
    assert.ok(env.LINKS.deleted.includes(alias));

    // 2.3.0 留下的无标记访客永久记录同样在名单移除后立即失效。
    env.LINKS.seed('old-public', JSON.stringify({ v: 2, url: 'https://vanish.test/old', createdAt: Date.now(), owner: 'guest', expiresAt: null }));
    assert.equal((await call(env, '/old-public')).status, 404);
    assert.ok(env.LINKS.deleted.includes('old-public'));
  });
});

describe('public creation limits and permanent link manager', () => {
  const adminHeaders = { Authorization: `Bearer ${ADMIN_PASSWORD}` };
  const defaults = {
    whitelist: [],
    blacklist: [],
    publicTtlSeconds: 259200,
    publicCreateEnabled: true,
    publicDailyLimit: 0,
    publicIpHourLimit: 0,
    publicIpDayLimit: 0,
    publicMaxUrlLength: 1024,
  };
  const configure = (env, overrides = {}) => postJson(env, { ...defaults, ...overrides }, adminHeaders, '/api/admin/settings');
  const guestWithIp = (env, url, ip, headers = {}) => postJson(env, { url }, { 'CF-Connecting-IP': ip, ...headers });
  const permanentList = async (env) => readJson(await call(env, '/api/admin/permanent', { headers: adminHeaders }));
  const permanentAction = (env, body) => postJson(env, body, adminHeaders, '/api/admin/permanent');

  test('disabling public creation blocks guests but not the admin backend', async () => {
    const env = makeEnv();
    let response = await configure(env, { publicCreateEnabled: false });
    assert.equal(response.status, 200);
    let data = await readJson(response);
    assert.equal(data.publicCreateEnabled, false);
    assert.equal((await readJson(await call(env, '/api/info'))).publicCreateEnabled, false);

    response = await guestWithIp(env, 'https://public.test/blocked', '203.0.113.7');
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'PUBLIC_CREATE_DISABLED');
    assert.equal(linkPuts(env).length, 0);

    response = await postJson(env, { url: 'https://admin.test/a', key: 'admin-a', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    response = await postJson(env, { url: 'https://admin.test/random', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal(linkPuts(env).length, 2);

    await configure(env, { publicCreateEnabled: true });
    response = await guestWithIp(env, 'https://public.test/allowed', '203.0.113.7');
    assert.equal(response.status, 200);
  });

  test('global daily limit counts successful public creations only and admin bypasses it', async () => {
    const env = makeEnv();
    await configure(env, { publicDailyLimit: 2 });
    for (let index = 0; index < 2; index += 1) {
      const response = await guestWithIp(env, `https://daily-${index}.test/`, `198.51.100.${index + 1}`);
      assert.equal(response.status, 200);
    }
    let response = await guestWithIp(env, 'https://daily-over.test/', '198.51.100.99');
    assert.equal(response.status, 429);
    assert.equal((await readJson(response)).code, 'GLOBAL_DAILY_LIMIT_REACHED');

    response = await postJson(env, { url: 'https://admin-bypass.test/', password: ADMIN_PASSWORD, key: 'admin-bypass' });
    assert.equal(response.status, 200);
    const settings = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.equal(settings.publicDailyUsed, 2);
    assert.equal(settings.publicDailyLimit, 2);

    const quotaPuts = env.LINKS.puts.filter((entry) => entry.key.startsWith('__020_quota_v1__:'));
    assert.ok(quotaPuts.length >= 2);
    assert.ok(quotaPuts.every((entry) => entry.options.expirationTtl === 172800));
  });

  test('per-IP hourly and daily limits are independent and IP is never stored in clear text', async () => {
    let env = makeEnv();
    await configure(env, { publicIpHourLimit: 2 });
    assert.equal((await guestWithIp(env, 'https://ip-1.test/', '192.0.2.10')).status, 200);
    assert.equal((await guestWithIp(env, 'https://ip-2.test/', '192.0.2.10')).status, 200);
    let response = await guestWithIp(env, 'https://ip-3.test/', '192.0.2.10');
    assert.equal(response.status, 429);
    assert.equal((await readJson(response)).code, 'IP_HOURLY_LIMIT_REACHED');
    assert.equal((await guestWithIp(env, 'https://ip-other.test/', '192.0.2.11')).status, 200);
    assert.equal(JSON.stringify([...env.LINKS.store.keys()]).includes('192.0.2.10'), false);
    const hourPuts = env.LINKS.puts.filter((entry) => entry.key.startsWith('__020_quota_v1__:ip-hour:'));
    assert.ok(hourPuts.length > 0 && hourPuts.every((entry) => entry.options.expirationTtl === 7200));

    env = makeEnv();
    await configure(env, { publicIpDayLimit: 2 });
    assert.equal((await guestWithIp(env, 'https://ipd-1.test/', '192.0.2.20')).status, 200);
    assert.equal((await guestWithIp(env, 'https://ipd-2.test/', '192.0.2.20')).status, 200);
    response = await guestWithIp(env, 'https://ipd-3.test/', '192.0.2.20');
    assert.equal(response.status, 429);
    assert.equal((await readJson(response)).code, 'IP_DAILY_LIMIT_REACHED');
    assert.equal((await guestWithIp(env, 'https://ipd-other.test/', '192.0.2.21')).status, 200);
  });

  test('public max URL length applies to guests only and invalid limit settings are rejected', async () => {
    const env = makeEnv();
    let response = await configure(env, { publicMaxUrlLength: 256 });
    assert.equal(response.status, 200);
    const longUrl = 'https://example.com/' + 'a'.repeat(300);
    response = await guestWithIp(env, longUrl, '198.51.100.44');
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'URL_TOO_LONG');
    assert.match((await readJson(await call(env, '/api/info'))).maxUrlLength.toString(), /^4096$/);
    assert.equal((await readJson(await call(env, '/api/info'))).publicMaxUrlLength, 256);
    response = await postJson(env, { url: longUrl, password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).alias.length, 6);

    response = await configure(env, { publicCreateEnabled: 'yes' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'INVALID_SETTING');
    for (const [field, bad] of [['publicDailyLimit', -1], ['publicDailyLimit', 1.5], ['publicDailyLimit', 1000001], ['publicIpHourLimit', 10001], ['publicIpDayLimit', 'abc'], ['publicMaxUrlLength', 255], ['publicMaxUrlLength', 4097]]) {
      response = await configure(env, { [field]: bad });
      assert.equal(response.status, 400, field + '=' + bad);
      assert.equal((await readJson(response)).code, 'INVALID_LIMIT');
    }
    const settings = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.equal(settings.publicMaxUrlLength, 256);
    assert.equal(settings.publicDailyLimit, 0);
  });

  test('permanent links are indexed, backfilled, manually deletable and expired links stay untouched', async () => {
    const env = makeEnv({ WHITE_LIST: '["legacy-white.test"]' });
    const legacyTime = Date.now() - 50000;
    env.LINKS.seed('legacy-json', JSON.stringify({ v: 2, url: 'https://legacy-json.test/a', createdAt: legacyTime, owner: 'admin', expiresAt: null }));
    env.LINKS.seed('legacy-raw', `0;${legacyTime};https://legacy-raw.test/b`);
    let response = await configure(env, { publicTtlSeconds: 0, whitelist: ['white.test'] });
    assert.equal(response.status, 200);

    response = await postJson(env, { url: 'https://admin-custom.test/a', key: 'perm-admin', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    response = await postJson(env, { url: 'https://admin-temp.test/a', key: 'temp-admin', password: ADMIN_PASSWORD, expiresIn: 3600 });
    assert.equal(response.status, 200);
    response = await guestWithIp(env, 'https://white.test/a', '203.0.113.30');
    assert.equal((await readJson(response)).expiresAt, null);
    response = await guestWithIp(env, 'https://public-permanent.test/a', '203.0.113.30');
    const publicPermanent = await readJson(response);
    assert.equal(publicPermanent.expiresAt, null);

    let listing = await permanentList(env);
    assert.equal(listing.ok, true);
    assert.equal(listing.total, 5);
    const byAlias = Object.fromEntries(listing.items.map((item) => [item.alias, item]));
    assert.equal(byAlias['perm-admin'].source, 'admin');
    assert.equal(byAlias['perm-admin'].url, 'https://admin-custom.test/a');
    assert.equal(byAlias['perm-admin'].owner, 'admin');
    assert.equal(byAlias[publicPermanent.alias].source, 'config');
    assert.equal(byAlias[publicPermanent.alias].owner, 'guest');
    const whiteItem = listing.items.find((item) => item.url === 'https://white.test/a');
    assert.equal(whiteItem.source, 'whitelist');
    assert.equal(byAlias['legacy-json'].source, 'admin');
    assert.equal(byAlias['legacy-raw'].source, 'legacy');
    assert.equal(listing.items.some((item) => item.alias === 'temp-admin'), false);
    assert.ok(await env.LINKS.get('__020_permanent_index_v1__'));
    assert.ok(await env.LINKS.get('__020_permanent_v1__:perm-admin'));

    response = await permanentAction(env, { action: 'delete', alias: 'perm-admin' });
    assert.equal(response.status, 200);
    let deleted = await readJson(response);
    assert.equal(deleted.deleted, true);
    assert.equal(env.LINKS.store.has('perm-admin'), false);
    assert.equal(await env.LINKS.get('__020_permanent_v1__:perm-admin'), null);
    assert.equal((await call(env, '/perm-admin')).status, 404);
    assert.equal((await call(env, '/temp-admin')).status, 302);
    assert.equal(env.LINKS.store.has('temp-admin'), true);

    response = await permanentAction(env, { action: 'delete', alias: 'temp-admin' });
    assert.equal(response.status, 409);
    assert.equal((await readJson(response)).code, 'NOT_PERMANENT');
    assert.equal(env.LINKS.store.has('temp-admin'), true);

    response = await permanentAction(env, { action: 'delete', alias: 'missing-key' });
    assert.equal(response.status, 200);
    deleted = await readJson(response);
    assert.equal(deleted.deleted, false);

    // 移除白名单时，永久标记也同步清理。
    response = await configure(env, { publicTtlSeconds: 0, whitelist: [] });
    assert.equal(response.status, 200);
    assert.equal((await readJson(response)).deletedRecords, 1);
    listing = await permanentList(env);
    assert.equal(listing.items.some((item) => item.source === 'whitelist'), false);
  });

  test('one-click clear removes every permanent link but preserves rules and expiring links', async () => {
    const env = makeEnv();
    env.LINKS.seed('legacy-forever', JSON.stringify({ v: 2, url: 'https://legacy.test/', createdAt: Date.now() - 1000, owner: 'guest', expiresAt: null }));
    await configure(env, { publicTtlSeconds: 0 });
    let response = await postJson(env, { url: 'https://admin-forever.test/', key: 'admin-forever', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    response = await postJson(env, { url: 'https://admin-expiring.test/', key: 'admin-expiring', password: ADMIN_PASSWORD, expiresIn: 3600 });
    assert.equal(response.status, 200);
    response = await guestWithIp(env, 'https://public-forever.test/', '203.0.113.88');
    const publicForever = await readJson(response);
    assert.equal(publicForever.expiresAt, null);
    assert.equal((await permanentList(env)).total, 3);

    response = await permanentAction(env, { action: 'clear' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'CONFIRM_REQUIRED');
    assert.equal(env.LINKS.store.has('admin-forever'), true);

    response = await permanentAction(env, { action: 'clear', confirm: true });
    assert.equal(response.status, 200);
    const cleared = await readJson(response);
    assert.equal(cleared.deletedRecords, 3);
    assert.ok(cleared.clearedMarkers >= 3);
    assert.equal(env.LINKS.store.has('admin-forever'), false);
    assert.equal(env.LINKS.store.has(publicForever.alias), false);
    assert.equal(env.LINKS.store.has('legacy-forever'), false);
    assert.equal(env.LINKS.store.has('admin-expiring'), true);
    assert.equal((await call(env, '/admin-expiring')).status, 302);
    assert.equal((await call(env, '/admin-forever')).status, 404);
    const after = await permanentList(env);
    assert.equal(after.total, 0);
    const settings = await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }));
    assert.equal(settings.publicTtlSeconds, 0);

    // 清除的是记录，不改规则：再建仍是新的永久链接并重新登记。
    response = await postJson(env, { url: 'https://again.test/', key: 'again-forever', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal((await permanentList(env)).items[0].alias, 'again-forever');
  });

  test('permanent management endpoints require admin and reject unsupported actions', async () => {
    const env = makeEnv();
    let response = await call(env, '/api/admin/permanent');
    assert.equal(response.status, 401);
    response = await call(env, '/api/admin/permanent', { headers: { Authorization: 'Bearer wrong' } });
    assert.equal(response.status, 401);
    response = await permanentAction(env, { action: 'explode' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'INVALID_ACTION');
    response = await postJson(env, { action: 'clear', confirm: true }, {}, '/api/admin/permanent');
    assert.equal(response.status, 401);
  });
});

describe('whitelist permanence switch', () => {
  const adminHeaders = { Authorization: `Bearer ${ADMIN_PASSWORD}` };
  const defaults = {
    whitelist: [],
    blacklist: [],
    publicTtlSeconds: 259200,
    publicCreateEnabled: true,
    publicDailyLimit: 0,
    publicIpHourLimit: 0,
    publicIpDayLimit: 0,
    publicMaxUrlLength: 1024,
  };
  const configure = (env, overrides = {}) => postJson(env, { ...defaults, ...overrides }, adminHeaders, '/api/admin/settings');
  const guestWithIp = (env, url, ip, headers = {}) => postJson(env, { url }, { 'CF-Connecting-IP': ip, ...headers });
  const permanentList = async (env) => readJson(await call(env, '/api/admin/permanent', { headers: adminHeaders }));

  test('whitelist permanence switch keeps only admin-created whitelist links permanent when off', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1000 * 60 * 60 * 24 * 3' });
    let response = await configure(env, { whitelist: ['loyal.test'], publicTtlSeconds: 3600, whitelistPermanentEnabled: true });
    let saved = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(saved.whitelistPermanentEnabled, true);
    assert.equal((await readJson(await call(env, '/api/info'))).whitelistPermanentEnabled, true);

    response = await guestWithIp(env, 'https://loyal.test/public-old', '203.0.113.40');
    const guestOld = await readJson(response);
    assert.equal(guestOld.expiresAt, null);
    assert.equal(JSON.parse(await env.LINKS.get(guestOld.alias)).permanentReason, 'whitelist');
    response = await postJson(env, { url: 'https://loyal.test/admin-old', key: 'white-admin-old', password: ADMIN_PASSWORD });
    const adminOld = await readJson(response);
    assert.equal(adminOld.expiresAt, null);
    assert.equal(JSON.parse(await env.LINKS.get('white-admin-old')).permanentReason, 'whitelist');
    let listing = await permanentList(env);
    assert.equal(listing.items.find((item) => item.alias === guestOld.alias).source, 'whitelist');
    assert.equal(listing.items.find((item) => item.alias === 'white-admin-old').source, 'admin');

    // 关闭开关：立即清理公众白名单永久记录，管理员创建的白名单永久链接保留。
    response = await configure(env, { whitelist: ['loyal.test'], publicTtlSeconds: 3600, whitelistPermanentEnabled: false });
    saved = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(saved.whitelistPermanentEnabled, false);
    assert.equal(saved.removedWhitelistPermanentRecords, 1);
    assert.equal(saved.deletedRecords, 1);
    assert.equal((await readJson(await call(env, '/api/info'))).whitelistPermanentEnabled, false);
    assert.equal(env.LINKS.store.has(guestOld.alias), false);
    assert.equal(await env.LINKS.get('__020_permanent_v1__:' + guestOld.alias), null);
    assert.equal(env.LINKS.store.has('white-admin-old'), true);
    assert.equal((await call(env, '/' + guestOld.alias)).status, 404);
    assert.equal((await call(env, '/white-admin-old')).status, 302);
    listing = await permanentList(env);
    assert.deepEqual(listing.items.map((item) => item.alias), ['white-admin-old']);
    assert.equal((await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }))).whitelistPermanentEnabled, false);

    // 关闭后公众仍然可以创建白名单目标，但按公众默认有效期过期，不再登记为永久。
    response = await guestWithIp(env, 'https://loyal.test/public-new', '203.0.113.41');
    const guestNew = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(guestNew.expiresAt - guestNew.createdAt, 3600000);
    const guestStored = JSON.parse(await env.LINKS.get(guestNew.alias));
    assert.equal(guestStored.permanentReason, undefined);
    assert.equal(guestStored.owner, 'guest');
    assert.equal(lastLinkPut(env).options.expirationTtl, 3600);
    assert.equal(await env.LINKS.get('__020_permanent_v1__:' + guestNew.alias), null);

    // 管理员创建白名单目标仍是永久，即使显式传了较短 expiresIn。
    response = await postJson(env, { url: 'https://loyal.test/admin-new', key: 'white-admin-new', password: ADMIN_PASSWORD, expiresIn: 3600 });
    const adminNew = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(adminNew.expiresAt, null);
    assert.equal(JSON.parse(await env.LINKS.get('white-admin-new')).permanentReason, 'whitelist');
    listing = await permanentList(env);
    assert.deepEqual(listing.items.map((item) => item.alias).sort(), ['white-admin-new', 'white-admin-old']);
    assert.ok(listing.items.every((item) => item.source === 'admin'));

    // 模拟 KV 列表尚未传播：残留的公众白名单永久记录在跳转时立即被吊销并清理标记。
    const stale = { v: 2, url: 'https://loyal.test/stale', hostname: 'loyal.test', createdAt: Date.now(), owner: 'guest', expiresAt: null, permanentReason: 'whitelist' };
    env.LINKS.seed('stale-white-guest', JSON.stringify(stale));
    env.LINKS.seed('__020_permanent_v1__:stale-white-guest', JSON.stringify({ v: 1, alias: 'stale-white-guest' }));
    response = await call(env, '/stale-white-guest');
    assert.equal(response.status, 404);
    assert.equal(env.LINKS.store.has('stale-white-guest'), false);
    assert.equal(await env.LINKS.get('__020_permanent_v1__:stale-white-guest'), null);

    // 再开启只影响之后创建的公众白名单链接；关闭期间已创建的临时链接不追溯变为永久。
    response = await configure(env, { whitelist: ['loyal.test'], publicTtlSeconds: 3600, whitelistPermanentEnabled: true });
    saved = await readJson(response);
    assert.equal(saved.whitelistPermanentEnabled, true);
    assert.equal(saved.removedWhitelistPermanentRecords, 0);
    assert.equal((await readJson(await call(env, '/api/info'))).whitelistPermanentEnabled, true);
    assert.equal((await call(env, '/' + guestNew.alias)).status, 302);
    response = await guestWithIp(env, 'https://loyal.test/public-again', '203.0.113.42');
    assert.equal((await readJson(response)).expiresAt, null);
    response = await configure(env, { whitelistPermanentEnabled: 'maybe' });
    assert.equal(response.status, 400);
    assert.equal((await readJson(response)).code, 'INVALID_SETTING');
    assert.equal((await readJson(await call(env, '/api/admin/settings', { headers: adminHeaders }))).whitelistPermanentEnabled, true);
  });
});

describe('legacy KV records', () => {
  test('old mode;timestamp;url records keep semicolons inside the URL intact', async () => {
    const env = makeEnv();
    const createdAt = Date.now();
    env.LINKS.seed('legacy', `3;${createdAt};https://example.com/path;with;semis?a=1;b=2`);
    const response = await call(env, '/legacy');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), 'https://example.com/path;with;semis?a=1;b=2');
  });

  test('expired legacy guest records return 404', async () => {
    const env = makeEnv();
    env.LINKS.seed('old', `3;${Date.now() - 259200000 - 1000};https://example.com/old`);
    assert.equal((await call(env, '/old')).status, 404);
    assert.ok(env.LINKS.deleted.includes('old'));
  });

  test('legacy guest records respect the current whitelist', async () => {
    const env = makeEnv({ WHITE_LIST: '["example.com"]' });
    env.LINKS.seed('white', `3;${Date.now() - 90000000};https://docs.example.com/page`);
    const response = await call(env, '/white');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), 'https://docs.example.com/page');
  });

  test('legacy admin mode 0 never expires', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1' });
    env.LINKS.seed('admin-old', `0;1;https://example.com/forever`);
    const response = await call(env, '/admin-old');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), 'https://example.com/forever');
  });

  test('oldest plain-URL records are treated as permanent', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1' });
    env.LINKS.seed('plain', 'https://example.com/plain;still;here');
    const response = await call(env, '/plain');
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('Location'), 'https://example.com/plain;still;here');
  });

  test('legacy records with non-http URLs fail closed', async () => {
    const env = makeEnv();
    env.LINKS.seed('bad', 'javascript:alert(document.domain)');
    env.LINKS.seed('bad2', '0;1;javascript:alert(1)');
    assert.equal((await call(env, '/bad')).status, 404);
    assert.equal((await call(env, '/bad2')).status, 404);
  });
});

describe('routing, methods and CORS', () => {
  test('OPTIONS returns 204 with CORS headers', async () => {
    const env = makeEnv();
    const response = await call(env, '/api/shorten', { method: 'OPTIONS', headers: { Origin: 'https://client.test' } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    assert.match(response.headers.get('Access-Control-Allow-Methods'), /POST/);
    assert.match(response.headers.get('Access-Control-Allow-Headers'), /Authorization/);
  });

  test('custom CORS_ORIGIN is reflected with Vary: Origin', async () => {
    const env = makeEnv({ CORS_ORIGIN: 'https://client.test' });
    const response = await call(env, '/api/info');
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://client.test');
    assert.equal(response.headers.get('Vary'), 'Origin');
  });

  test('GET on the shorten endpoint returns 405 with Allow', async () => {
    const response = await call(makeEnv(), '/api/shorten');
    assert.equal(response.status, 405);
    assert.equal(response.headers.get('Allow'), 'POST, OPTIONS');
    const body = await readJson(response);
    assert.equal(body.ok, false);
    assert.equal(body.code, 'METHOD_NOT_ALLOWED');
  });

  test('unknown API routes return JSON 404', async () => {
    const response = await call(makeEnv(), '/api/does-not-exist');
    assert.equal(response.status, 404);
    assert.match(response.headers.get('Content-Type'), /^application\/json/);
    assert.equal((await readJson(response)).code, 'API_NOT_FOUND');
  });

  test('unknown, malformed and multi-segment short paths return the friendly 404 page', async () => {
    const env = makeEnv();
    for (const path of ['/missing', '/%E0%A4%A', '/a/b', '/' + 'a'.repeat(129)]) {
      const response = await call(env, path);
      assert.equal(response.status, 404, path);
      assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
      assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
      assert.match(await response.text(), /这条链接走丢了/);
    }
  });

  test('unusual methods are rejected without touching KV', async () => {
    const env = makeEnv();
    for (const [method, path] of [['PUT', '/'], ['DELETE', '/api/shorten'], ['POST', '/not-an-api']]) {
      const response = await call(env, path, { method });
      assert.equal(response.status, 405, `${method} ${path}`);
    }
    assert.equal(linkPuts(env).length, 0);
  });

  test('missing KV binding returns a structured 500 instead of crashing', async () => {
    const env = makeEnv({ LINKS: undefined });
    const response = await postJson(env, { url: 'https://example.com/' });
    assert.equal(response.status, 500);
    const body = await readJson(response);
    assert.equal(body.ok, false);
    assert.equal(body.code, 'KV_NOT_BOUND');
  });

  test('KV write failures surface as a friendly 503', async () => {
    const env = makeEnv();
    env.LINKS.put = async () => { throw new Error('quota exceeded'); };
    const response = await postJson(env, { url: 'https://example.com/' });
    assert.equal(response.status, 503);
    assert.equal((await readJson(response)).code, 'KV_WRITE_FAILED');
  });
});
