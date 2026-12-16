// public/ 아래 파일을 src/static.js에 넣는다 (assets 업로드가 프록시에서 막히므로 Worker가 직접 서빙).
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { createHash } from 'node:crypto';

const root = new URL('../public/', import.meta.url).pathname;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const TEXT = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg', '.webmanifest']);
const files = {};
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    const ext = extname(name).toLowerCase();
    const buf = readFileSync(p);
    const path = '/' + relative(root, p).split('\\').join('/');
    files[path] = {
      type: TYPES[ext] || 'application/octet-stream',
      b64: !TEXT.has(ext),
      body: TEXT.has(ext) ? buf.toString('utf8') : buf.toString('base64'),
      etag: '"' + createHash('sha1').update(buf).digest('hex').slice(0, 16) + '"',
    };
  }
}
walk(root);
writeFileSync(new URL('../src/static.js', import.meta.url),
  'export default ' + JSON.stringify(files) + ';\n');
console.log('static files:', Object.keys(files).length);
