import { checkPassword, isAuthed, setAuthCookie } from '../lib/auth.js';
import { readBody } from '../lib/http.js';

export default async function handler(req, res) {
  if (req.method === 'GET') return res.json({ authed: isAuthed(req) });
  if (req.method !== 'POST') return res.status(405).end();
  const { password } = readBody(req);
  if (!checkPassword(password)) {
    await new Promise((r) => setTimeout(r, 600));
    return res.status(401).json({ error: '비밀번호가 맞지 않아요' });
  }
  setAuthCookie(res);
  res.json({ ok: true });
}
