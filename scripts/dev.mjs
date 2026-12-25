// Local preview server: runs the generated Worker in Node with an in-memory KV.
// Not used in production. Data disappears when the process exits.
import http from 'node:http';
import process from 'node:process';
import worker from '../index.js';

function createMemoryKv() {
  const store = new Map();
  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      if (entry.expiresAt && Date.now() >= entry.expiresAt) {
        store.delete(key);
        return null;
      }
      return entry.value;
    },
    async put(key, value, options = {}) {
      const expiresAt = options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : null;
      store.set(String(key), { value: String(value), expiresAt });
    },
    async delete(key) {
      store.delete(String(key));
    },
    async list(options = {}) {
      const prefix = options.prefix || '';
      const limit = Number(options.limit) > 0 ? Number(options.limit) : 1000;
      const names = [...store.keys()].filter((name) => name.startsWith(prefix)).sort();
      const start = options.cursor ? Number(options.cursor) : 0;
      const page = names.slice(start, start + limit);
      const next = start + page.length;
      const complete = next >= names.length;
      return { keys: page.map((name) => ({ name })), list_complete: complete, ...(complete ? {} : { cursor: String(next) }) };
    },
  };
}

const port = Number(process.env.PORT) || 8787;
const host = '127.0.0.1';
const env = {
  LINKS: createMemoryKv(),
  PASSWORD: process.env.PASSWORD !== undefined ? process.env.PASSWORD : 'admin',
  DEMO_MODE: process.env.DEMO_MODE || 'true',
  REMOVE_COMPLETELY: process.env.REMOVE_COMPLETELY || 'true',
  SHORTEN_TIMEOUT: process.env.SHORTEN_TIMEOUT || '1000 * 60 * 60 * 24 * 3',
  DEFAULT_LEN: process.env.DEFAULT_LEN || '6',
  WHITE_LIST: process.env.WHITE_LIST || '[]',
  BLOCKED_HOSTS: process.env.BLOCKED_HOSTS || '',
  DEMO_NOTICE: process.env.DEMO_NOTICE,
};

async function readBody(request) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

const server = http.createServer(async (request, response) => {
  try {
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined) continue;
      headers.set(name, Array.isArray(value) ? value.join(', ') : value);
    }
    const url = `http://${request.headers.host || `${host}:${port}`}${request.url || '/'}`;
    const body = await readBody(request);
    const fetchRequest = new Request(url, { method: request.method, headers, body });
    const fetchResponse = await worker.fetch(fetchRequest, env, { waitUntil() {} });
    const outputHeaders = {};
    fetchResponse.headers.forEach((value, name) => { outputHeaders[name] = value; });
    response.writeHead(fetchResponse.status, outputHeaders);
    if (request.method === 'HEAD' || fetchResponse.status === 204) {
      response.end();
      return;
    }
    const buffer = Buffer.from(await fetchResponse.arrayBuffer());
    response.end(buffer);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Local preview server error');
  }
});

server.listen(port, host, () => {
  console.log(`020 短链 local preview: http://${host}:${port}`);
  console.log(`Local admin password: ${env.PASSWORD || '(disabled)'}`);
});
