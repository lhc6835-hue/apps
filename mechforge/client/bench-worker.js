// Runs many battles off the main thread for the version comparison.
// Message in: { job, versions: [robotA, robotB], opponents: [...], games: [{ opp, map, seed, side }] }
// Messages out: { job, progress } while running, then { job, done: true, results }.
// results[i][v] is the outcome of game i for version v, from that version's side.
import { simulate } from '../shared/sim.js';

self.onmessage = ({ data }) => {
  const { job, versions, opponents, games } = data;
  const results = [];
  let last = 0;
  for (let i = 0; i < games.length; i++) {
    const g = games[i], opp = opponents[g.opp];
    results.push(versions.map((v) => {
      const r = simulate({ robots: g.side === 0 ? [v, opp] : [opp, v], map: g.map, seed: g.seed, trace: [false, false], jitter: true });
      const me = r.robots[g.side].stats;
      return {
        res: r.winner === -1 ? 0.5 : r.winner === g.side ? 1 : 0,
        ko: r.reason === 'ko', sec: r.ticks / 20,
        dmg: me.dmg, taken: me.taken, shots: me.shots, hits: me.hits, cpuOver: me.cpuOver, overheats: me.overheats,
      };
    }));
    const now = Date.now();
    if (now - last > 80 || i === games.length - 1) { last = now; self.postMessage({ job, progress: (i + 1) / games.length }); }
  }
  self.postMessage({ job, done: true, results });
};
