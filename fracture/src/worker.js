import FILES from './static.js';

const cache = new Map();
function bytes(f) {
  let b = cache.get(f);
  if (!b) {
    const bin = atob(f.body);
    b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    cache.set(f, b);
  }
  return b;
}

// 음악: KV에서 읽어 Range 요청(사파리 <audio>)까지 처리한다
async function music(req, env, path) {
  const key = path.slice(1);
  const buf = await env.AUDIO.get(key, { type: 'arrayBuffer', cacheTtl: 86400 });
  if (!buf) return new Response('Not found', { status: 404 });
  const size = buf.byteLength;
  const headers = { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' };
  const range = req.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m) {
    let start = m[1] === '' ? size - Number(m[2]) : Number(m[1]);
    let end = m[1] !== '' && m[2] !== '' ? Number(m[2]) : size - 1;
    start = Math.max(0, start); end = Math.min(size - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    return new Response(buf.slice(start, end + 1), { status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) } });
  }
  return new Response(buf, { headers: { ...headers, 'content-length': String(size) } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    let path = decodeURIComponent(url.pathname);
    if (path.startsWith('/music/') && path.endsWith('.mp3')) return music(req, env, path);
    if (path.endsWith('/')) path += 'index.html';
    const f = FILES[path];
    if (!f) return new Response('Not found', { status: 404 });
    if (req.headers.get('if-none-match') === f.etag) return new Response(null, { status: 304 });
    const headers = {
      'content-type': f.type,
      etag: f.etag,
      'cache-control': path === '/index.html' ? 'no-cache' : 'public, max-age=300',
    };
    return new Response(f.b64 ? bytes(f) : f.body, { headers });
  },
};
