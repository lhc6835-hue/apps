// 로컬 확인용 정적 서버: public/ 과 음악 폴더(/music)를 서빙
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const root = new URL('../public/', import.meta.url).pathname;
const musicDir = process.env.MUSIC_DIR;
const port = +(process.env.PORT || 8790);
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png' };
createServer(async (req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = p.startsWith('/music/') && musicDir ? join(musicDir, p.slice(7)) : join(root, normalize(p));
  try {
    const b = await readFile(file);
    res.writeHead(200, { 'content-type': T[extname(file)] || 'application/octet-stream' });
    res.end(b);
  } catch { res.writeHead(404); res.end('nf'); }
}).listen(port, '127.0.0.1', () => console.log('dev on', port));
