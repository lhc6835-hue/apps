// 방 연결 검사: 방 가장자리의 열린 칸이 이웃 방의 열린 칸으로 이어지는지, 방끼리 겹치지 않는지
import { buildRemnants } from '../public/js/zones/remnants.js';
const zone = buildRemnants();
const own = new Map();
let ok = true;
for (const r of zone.rooms) {
  for (let y = 0; y < r.h; y++) {
    if (r.grid[y].length !== r.w) { console.log('bad width', r.id, y); ok = false; }
    for (let x = 0; x < r.w; x++) {
      const k = (r.gx + x) + ',' + (r.gy + y);
      if (own.has(k)) { console.log('overlap', r.id, own.get(k).id, k); ok = false; }
      own.set(k, r);
    }
  }
}
const open = (c) => c !== '#' && c !== 'x';
for (const r of zone.rooms) {
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (!(x === 0 || y === 0 || x === r.w - 1 || y === r.h - 1)) continue;
    if (!open(r.grid[y][x])) continue;
    const dirs = [];
    if (x === 0) dirs.push([-1, 0]); if (x === r.w - 1) dirs.push([1, 0]);
    if (y === 0) dirs.push([0, -1]); if (y === r.h - 1) dirs.push([0, 1]);
    for (const [dx, dy] of dirs) {
      const gx = r.gx + x + dx, gy = r.gy + y + dy;
      const n = own.get(gx + ',' + gy);
      if (!n) { console.log('opening to void', r.id, x, y); ok = false; continue; }
      const c = n.grid[gy - n.gy][gx - n.gx];
      if (!open(c)) { console.log('opening blocked', r.id, '->', n.id, 'local', x, y); ok = false; }
    }
  }
  for (const e of r.ents) {
    const c = r.grid[e.y]?.[e.x];
    if (c !== '.' ) console.log('entity in non-empty cell', r.id, e.type, e.x, e.y, JSON.stringify(c));
  }
}
console.log(ok ? 'zone OK' : 'zone has problems');
if (process.argv[2]) {
  const r = zone.rooms.find((q) => q.id === process.argv[2]);
  const g = r.grid.map((row) => row.slice());
  for (const e of r.ents) g[e.y][e.x] = e.type[0].toUpperCase();
  console.log(g.map((row, i) => String(i).padStart(2) + ' ' + row.join('')).join('\n'));
}
