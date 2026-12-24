import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...parts) => readFile(path.join(root, ...parts), 'utf8');

const [template, styles, app, qrcode, workerSource] = await Promise.all([
  read('src/client/index.html'),
  read('src/client/styles.css'),
  read('src/client/app.js'),
  read('src/client/vendor/qrcode.js'),
  read('src/worker.js'),
]);

function inject(source, marker, value) {
  if (!source.includes(marker)) throw new Error(`Missing build marker: ${marker}`);
  return source.replace(marker, () => value);
}

let html = inject(template, '/*__STYLES__*/', styles.trimEnd());
html = inject(html, '/*__QRCODE__*/', qrcode.trimEnd());
html = inject(html, '/*__APP_JS__*/', app.trimEnd());

for (const marker of ['/*__STYLES__*/', '/*__QRCODE__*/', '/*__APP_JS__*/']) {
  if (html.includes(marker)) throw new Error(`Unresolved build marker in HTML: ${marker}`);
}

const needle = "const UI_HTML = /*__UI_HTML__*/ '';";
if (!workerSource.includes(needle)) throw new Error('Missing UI_HTML placeholder in src/worker.js');
const worker = workerSource.replace(needle, () => `const UI_HTML = ${JSON.stringify(html)};`);

await writeFile(path.join(root, 'index.html'), html, 'utf8');

const banner = '// Generated file. Do not edit directly — run `npm run build` after changing files in src/.\n';
await writeFile(path.join(root, 'index.js'), banner + worker, 'utf8');

const kb = (value) => (Buffer.byteLength(value, 'utf8') / 1024).toFixed(1) + ' KB';
console.log(`Built index.html (${kb(html)})`);
console.log(`Built index.js   (${kb(worker)})`);
