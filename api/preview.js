// 만드는 중인 데모 미리보기 (지금까지 그린 화면으로 틀을 묶어 보여 줍니다)
import { isAuthed } from '../lib/auth.js';
import { getDemo, getScreens } from '../lib/store.js';
import { buildDemoHtml } from '../lib/shell.js';

export default async function handler(req, res) {
  if (!isAuthed(req)) return res.status(401).send('로그인이 필요해요');
  const demo = await getDemo(String(req.query.id || ''));
  if (!demo?.plan) return res.status(404).send('아직 미리볼 화면이 없어요');
  const screens = await getScreens(demo.id, demo.plan.screens.map((s) => s.id));
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(buildDemoHtml(demo.plan, screens));
}
