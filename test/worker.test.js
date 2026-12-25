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
}

function makeEnv(overrides = {}) {
  return { LINKS: new MemoryKV(), PASSWORD: ADMIN_PASSWORD, ...overrides };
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
    assert.match(html, /公众短链有效期/);
    assert.match(html, /id="publicExpirySelect" disabled/);
    assert.match(html, /<option value="259200" selected>3 天（默认）<\/option>/);
    assert.match(html, /自定义后缀有效期/);
    assert.match(html, /id="expirySelect"[^>]*disabled/);
    assert.equal((html.match(/<option value="259200">3 天<\/option>/g) || []).length, 1);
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
    assert.equal(info.version, '2.3.1');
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

    const stored = env.LINKS.puts[0];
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
    assert.equal(env.LINKS.puts.length, 0);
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
      assert.equal(env.LINKS.puts.length, 0);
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
  test('demo mode off rejects guests while allowing whitelisted domains with the public default expiry', async () => {
    const env = makeEnv({ DEMO_MODE: 'false', WHITE_LIST: '["example.com"]' });
    let response = await postJson(env, { url: 'https://other.test/' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'DEMO_DISABLED');

    response = await postJson(env, { url: 'https://example.com/path' });
    assert.equal(response.status, 200);
    let body = await readJson(response);
    assert.equal(body.expiresAt - body.createdAt, 259200000);
    assert.equal(env.LINKS.puts.at(-1).options.expirationTtl, 259200);
    assert.equal(JSON.parse(env.LINKS.puts.at(-1).value).owner, 'guest');

    response = await postJson(env, { url: 'https://docs.example.com/path' });
    assert.equal(response.status, 200);
    body = await readJson(response);
    assert.equal(body.expiresAt - body.createdAt, 259200000);

    response = await postJson(env, { url: 'https://notexample.com/path' });
    assert.equal(response.status, 403);
  });

  test('whitelisted public links no longer bypass the default expiry', async () => {
    const env = makeEnv({ WHITE_LIST: '["gw124.com"]' });
    const response = await postJson(env, { url: 'https://icons.gw124.com/icon/Coin' });
    assert.equal(response.status, 200);
    const body = await readJson(response);
    assert.equal(body.expiresAt - body.createdAt, 259200000);
    assert.equal(env.LINKS.puts.at(-1).options.expirationTtl, 259200);
  });

  test('expirationTtl is clamped to KV minimum of 60 seconds but exact expiry is still enforced', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '5000' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    const put = env.LINKS.puts.at(-1);
    assert.equal(put.options.expirationTtl, 60);
    assert.ok(body.expiresAt - body.createdAt === 5000);
  });

  test('SHORTEN_TIMEOUT=0 makes guest links permanent', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '0' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    assert.equal(body.expiresAt, null);
    assert.deepEqual(env.LINKS.puts.at(-1).options, {});
  });

  test('SHORTEN_TIMEOUT supports the legacy multiplication expression', async () => {
    const env = makeEnv({ SHORTEN_TIMEOUT: '1000 * 60 * 60' });
    const info = await readJson(await call(env, '/api/info'));
    assert.equal(info.defaultTtlMs, 3600000);
    assert.equal(env.LINKS.puts.length, 0);
  });

  test('REMOVE_COMPLETELY=false leaves tombstones in KV', async () => {
    const env = makeEnv({ REMOVE_COMPLETELY: 'false' });
    const body = await readJson(await postJson(env, { url: 'https://example.com/' }));
    assert.deepEqual(env.LINKS.puts.at(-1).options, {});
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
    const put = env.LINKS.puts.at(-1);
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
    assert.equal(env.LINKS.puts.length, 0);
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
    assert.equal(env.LINKS.puts.length, 0);
  });

  test('admin features are disabled when PASSWORD is not configured', async () => {
    const env = makeEnv({ PASSWORD: undefined });
    let response = await postJson(env, { url: 'https://example.com/', password: 'anything' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_DISABLED');

    response = await postJson(env, { url: 'https://example.com/', key: 'mine' });
    assert.equal(response.status, 403);
    assert.equal((await readJson(response)).code, 'ADMIN_DISABLED');
    assert.equal(env.LINKS.puts.length, 0);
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
    assert.equal(env.LINKS.puts.length, 2);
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
    let put = env.LINKS.puts.at(-1);
    assert.equal(put.key, 'temp');
    assert.equal(put.options.expirationTtl, 3600);
    assert.equal(JSON.parse(put.value).owner, 'admin');

    response = await postJson(env, { url: 'https://example.com/forever', key: 'forever', password: ADMIN_PASSWORD });
    body = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(body.alias, 'forever');
    assert.equal(body.expiresAt, null);
    put = env.LINKS.puts.at(-1);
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
    const put = env.LINKS.puts.at(-1);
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
    assert.equal(env.LINKS.puts.at(-1).options.expirationTtl, 604800);

    response = await postJson(env, { url: 'https://example.com/random-forever', password: ADMIN_PASSWORD, expiresIn: 0 });
    body = await readJson(response);
    assert.equal(response.status, 200);
    assert.equal(body.expiresAt, null);
    assert.deepEqual(env.LINKS.puts.at(-1).options, {});
  });

  test('admin can shorten non-whitelisted domains when demo mode is off', async () => {
    const env = makeEnv({ DEMO_MODE: 'false' });
    const response = await postJson(env, { url: 'https://private.example/', password: ADMIN_PASSWORD });
    assert.equal(response.status, 200);
    assert.equal(JSON.parse(env.LINKS.puts.at(-1).value).owner, 'admin');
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
      assert.equal(env.LINKS.puts.length, 0);
    });
  }

  test('rejects expiry outside the supported range', async () => {
    const env = makeEnv();
    for (const expiresIn of [-1, 30, 'abc', 11 * 365 * 24 * 60 * 60]) {
      const response = await postJson(env, { url: 'https://example.com/', password: ADMIN_PASSWORD, expiresIn });
      assert.equal(response.status, 400, String(expiresIn));
      assert.equal((await readJson(response)).code, 'INVALID_EXPIRY');
    }
    assert.equal(env.LINKS.puts.length, 0);
  });

  test('admin can use 2-character aliases with allowed punctuation', async () => {
    const env = makeEnv();
    for (const key of ['a1', 'a-', 'z_']) {
      const response = await postJson(env, { url: 'https://example.com/' + key, key, password: ADMIN_PASSWORD });
      assert.equal(response.status, 200, key);
    }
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
    assert.equal(env.LINKS.puts.length, 0);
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
