// Glicko-2 for one game at a time. Each robot has its own rating.
const TAU = 0.5, SCALE = 173.7178, EPS = 1e-6;

export const START = { rating: 1500, rd: 350, vol: 0.06 };
export const PLACEMENT_GAMES = 5;

export function update(me, opp, score) {
  const mu = (me.rating - 1500) / SCALE, phi = me.rd / SCALE;
  const muJ = (opp.rating - 1500) / SCALE, phiJ = opp.rd / SCALE;
  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const E = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const v = 1 / (g * g * E * (1 - E));
  const delta = v * g * (score - E);
  // volatility (Illinois algorithm)
  const a = Math.log(me.vol * me.vol);
  const f = (x) => { const ex = Math.exp(x); return (ex * (delta * delta - phi * phi - v - ex)) / (2 * (phi * phi + v + ex) ** 2) - (x - a) / (TAU * TAU); };
  let A = a, B;
  if (delta * delta > phi * phi + v) B = Math.log(delta * delta - phi * phi - v);
  else { let k = 1; while (f(a - k * TAU) < 0) k++; B = a - k * TAU; }
  let fA = f(A), fB = f(B);
  for (let i = 0; i < 60 && Math.abs(B - A) > EPS; i++) {
    const C = A + ((A - B) * fA) / (fB - fA), fC = f(C);
    if (fC * fB <= 0) { A = B; fA = fB; } else fA /= 2;
    B = C; fB = fC;
  }
  const vol = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + vol * vol);
  const phiNew = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const muNew = mu + phiNew * phiNew * g * (score - E);
  return { rating: Math.round(muNew * SCALE + 1500), rd: Math.max(40, Math.min(350, phiNew * SCALE)), vol };
}

// The number shown to players: conservative while the robot is still placing.
export function display(r) { return Math.round(r.rating); }
