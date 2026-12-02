// 공용 비밀번호 하나로 들어오는 간단한 잠금. DESK_PASSWORD 환경변수가 비밀번호입니다.
import crypto from 'node:crypto';

const COOKIE = 'dd_auth';

function sign(label) {
  const pw = process.env.DESK_PASSWORD;
  if (!pw) throw new Error('DESK_PASSWORD 환경변수가 없습니다');
  return crypto.createHmac('sha256', pw).update(label).digest('hex');
}

export const sessionToken = () => sign('demo-desk-session');
export const internalSecret = () => sign('demo-desk-internal');

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function checkPassword(pw) {
  return safeEqual(pw, process.env.DESK_PASSWORD);
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function isAuthed(req) {
  return safeEqual(readCookie(req, COOKIE), sessionToken());
}

export function isInternal(req) {
  return safeEqual(req.headers['x-desk-internal'], internalSecret());
}

export function setAuthCookie(res) {
  const maxAge = 60 * 60 * 24 * 30;
  res.setHeader('Set-Cookie', `${COOKIE}=${sessionToken()}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
}

// 로그인 안 했으면 401 을 보내고 false 를 돌려줍니다.
export function requireAuth(req, res) {
  if (isAuthed(req)) return true;
  res.status(401).json({ error: '로그인이 필요해요' });
  return false;
}
