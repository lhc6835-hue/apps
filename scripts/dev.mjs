// 개발용: 서버(wrangler dev)와 화면(vite)을 같이 켜요. http://localhost:5173 로 접속
import { spawn } from 'node:child_process';

const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
const server = run('npx', ['wrangler', 'dev', '--port', '8787']);
const client = run('npx', ['vite']);
const stop = () => {
  server.kill();
  client.kill();
  process.exit();
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
