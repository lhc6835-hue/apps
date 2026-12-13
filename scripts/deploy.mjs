// Cloudflare 배포: 게임 화면(dist)을 KV에 올리고, 서버(Worker + Durable Object)를 배포해요.
//   CLOUDFLARE_API_TOKEN=... npm run deploy
// (정적 에셋 업로드 대신 KV를 쓰는 이유: 일부 네트워크 환경에서 에셋 업로드 전용 인증이 막혀서,
//  API 토큰 하나로 끝나는 방식을 택했어요.)
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';

const root = new URL('..', import.meta.url).pathname;
const wrangler = (args, opts = {}) =>
  execFileSync('npx', ['wrangler', ...args], { cwd: root, encoding: 'utf8', stdio: opts.inherit ? 'inherit' : ['ignore', 'pipe', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });

console.log('1) 게임 화면 빌드');
execFileSync('npx', ['vite', 'build'], { cwd: root, stdio: 'inherit' });

console.log('2) KV 저장소 준비');
const NS = 'monocube-static';
let list = JSON.parse(wrangler(['kv', 'namespace', 'list']));
let ns = list.find((n) => n.title === NS || n.title === `monocube-${NS}`);
if (!ns) {
  wrangler(['kv', 'namespace', 'create', NS], { inherit: true });
  list = JSON.parse(wrangler(['kv', 'namespace', 'list']));
  ns = list.find((n) => n.title === NS || n.title === `monocube-${NS}`);
}
if (!ns) throw new Error('KV 네임스페이스를 만들지 못했어요');

console.log('3) 파일 올리기');
const dist = join(root, 'dist');
const files = [];
const walk = (d) => {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  }
};
walk(dist);
const tmp = mkdtempSync(join(tmpdir(), 'monocube-'));
const bulk = files.map((p) => ({ key: relative(dist, p).split('\\').join('/'), value: readFileSync(p).toString('base64'), base64: true }));
writeFileSync(join(tmp, 'bulk.json'), JSON.stringify(bulk));
wrangler(['kv', 'bulk', 'put', join(tmp, 'bulk.json'), '--namespace-id', ns.id, '--remote'], { inherit: true });
console.log(`   ${files.length}개 파일`);

console.log('4) 서버 배포');
const base = readFileSync(join(root, 'wrangler.toml'), 'utf8').replace(/\[assets\][\s\S]*?(?=\n\[)/, '');
const cfg = `${base}\n[[kv_namespaces]]\nbinding = "STATIC"\nid = "${ns.id}"\n`;
const cfgPath = join(root, '.wrangler.deploy.toml');
writeFileSync(cfgPath, cfg);
wrangler(['deploy', '--config', cfgPath], { inherit: true });
