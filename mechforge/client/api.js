// Server API. Everyone starts as a guest: the browser keeps a token, and the
// "account code" lets the same person come back on another device. Signing up
// adds an ID and password to that same account; logging in opens a session.
const TOKEN = 'mf.token.v1', ME = 'mf.me.v1', ADMIN = 'mf.admin.v1';

export const auth = {
  get token() { return localStorage.getItem(TOKEN) || ''; },
  get me() { try { return JSON.parse(localStorage.getItem(ME)); } catch { return null; } },
  set(token, me) { if (token) localStorage.setItem(TOKEN, token); if (me) localStorage.setItem(ME, JSON.stringify(me)); },
  get adminKey() { return localStorage.getItem(ADMIN) || ''; },
  setAdminKey(k) { k ? localStorage.setItem(ADMIN, k) : localStorage.removeItem(ADMIN); },
};

export class ApiError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

export async function api(path, { method = 'GET', body, admin = false } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth.token) headers.authorization = 'Bearer ' + auth.token;
  if (admin && auth.adminKey) headers['x-admin-key'] = auth.adminKey;
  let res;
  try { res = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); } catch { throw new ApiError('서버에 연결할 수 없어요.', 0); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || '요청을 처리하지 못했어요.', res.status);
  return data;
}

let sessionP = null;
export function ensureSession() {
  if (!sessionP) sessionP = api('/session', { method: 'POST', body: { nick: auth.me?.nick } })
    .then((d) => { auth.set(d.token, d.user); return d.user; })
    .catch((e) => { sessionP = null; throw e; });
  return sessionP;
}

export function useAccountCode(code) {
  localStorage.setItem(TOKEN, code.trim());
  localStorage.removeItem(ME);
  sessionP = null;
  return ensureSession();
}

export async function register(username, password, nick) {
  await ensureSession().catch(() => {});
  const d = await api('/auth/register', { method: 'POST', body: { username, password, nick } });
  auth.set(d.token, d.user);
  return d.user;
}

// checks the ID and password; applyLogin() then switches this browser to it
export const login = (username, password) => api('/auth/login', { method: 'POST', body: { username, password } });
export function applyLogin(d) {
  localStorage.setItem(TOKEN, d.token);
  localStorage.setItem(ME, JSON.stringify(d.user));
  sessionP = Promise.resolve(d.user);
}

export async function logout() {
  await api('/auth/logout', { method: 'POST' }).catch(() => {});
  localStorage.removeItem(TOKEN);
  localStorage.removeItem(ME);
  sessionP = null;
  return ensureSession();
}

export const changePassword = (old, password) => api('/auth/password', { method: 'POST', body: { old, password } });
export const isMember = () => !!auth.me?.username;

// results of ranked matches are kept for the battle page to show right away
export const matchCache = new Map();
