// Deterministic math: only + - * / and Math.sqrt (IEEE-exact), so the server
// and every browser produce bit-identical battles. Never use Math.sin/cos/atan2.

const PI = 3.141592653589793;
const HALF_PI = PI / 2;
const DEG = PI / 180;

export function normDeg(a) {
  // to (-180, 180]
  a = a % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a;
}

function sinRad(x) {
  // x in [-PI, PI]
  if (x > HALF_PI) x = PI - x;
  else if (x < -HALF_PI) x = -PI - x;
  const x2 = x * x;
  // Taylor to x^13, |err| < 1e-9 on [-pi/2, pi/2]
  return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156))))));
}

export function dsin(deg) { return sinRad(normDeg(deg) * DEG); }
export function dcos(deg) { return sinRad(normDeg(deg + 90) * DEG); }

function atanUnit(z) {
  // z in [0, 1]
  const z2 = z * z;
  return z * (0.99997726 + z2 * (-0.33262347 + z2 * (0.19354346 + z2 * (-0.11643287 + z2 * (0.05265332 + z2 * -0.0117212)))));
}

// atan2 in degrees, (-180, 180]
export function datan2(y, x) {
  if (x === 0 && y === 0) return 0;
  const ax = x < 0 ? -x : x, ay = y < 0 ? -y : y;
  let a = ax >= ay ? atanUnit(ay / ax) : HALF_PI - atanUnit(ax / ay);
  if (x < 0) a = PI - a;
  if (y < 0) a = -a;
  return normDeg(a / DEG);
}

export const dsqrt = Math.sqrt;

export function round2(v) { return Math.round(v * 100) / 100; }

// mulberry32: integer-only PRNG
export function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
