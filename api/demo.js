// 데모 하나: 상태 보기, 고쳐서 다시 배포, 되돌리기, 멈추기, 다시 시도
import { requireAuth } from '../lib/auth.js';
import { readBody, baseUrl } from '../lib/http.js';
import { getDemo, patchDemo, getScreens } from '../lib/store.js';
import { kick, wakeIfStalled, progress, screenTodo } from '../lib/pipeline.js';
import { detail } from '../lib/view.js';

const rid = () => Math.random().toString(36).slice(2, 10);

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  const id = String(req.query.id || '');
  let demo = await getDemo(id);
  if (!demo) return res.status(404).json({ error: '데모를 찾을 수 없어요' });

  if (req.method === 'GET') {
    await wakeIfStalled(demo);
    const screens = demo.plan ? await getScreens(id, demo.plan.screens.map((s) => s.id)) : {};
    return res.json({ demo: detail(demo, progress(demo, screens), screens) });
  }
  if (req.method !== 'POST') return res.status(405).end();

  const body = readBody(req);
  const busy = demo.status === 'building';
  const base = baseUrl(req);

  switch (body.action) {
    case 'stop':
      if (busy) demo = await patchDemo(id, { status: 'stopped', current: null });
      break;

    case 'retry':
      if (busy) return res.status(409).json({ error: '아직 만드는 중이에요' });
      if (!['failed', 'stopped'].includes(demo.status)) return res.status(409).json({ error: '다시 할 작업이 없어요' });
      demo = await patchDemo(id, { status: 'building', error: null, attempts: {}, heartbeat: Date.now(), base });
      await kick(demo);
      break;

    case 'fix': {
      if (busy) return res.status(409).json({ error: '아직 만드는 중이에요' });
      if (!demo.plan || !demo.versions?.length) return res.status(409).json({ error: '먼저 데모가 한 번 배포돼야 해요' });
      const text = String(body.text || '').trim().slice(0, 2000);
      if (!text) return res.status(400).json({ error: '고칠 내용을 적어 주세요' });
      const ids = new Set(demo.plan.screens.map((s) => s.id));
      const named = [...new Set([...text.matchAll(/#?\bs(\d{1,2})\b/gi)].map((m) => `s${Number(m[1])}`))].filter((s) => ids.has(s));
      demo = await patchDemo(id, {
        status: 'building',
        mode: 'fix',
        fixNote: text,
        stage: named.length ? 'screens' : 'target',
        runId: rid(),
        todo: named.length ? screenTodo(demo.plan, named.map((s) => ({ screen: s, instruction: text, edit: true }))) : [],
        fixRound: 0,
        reviewFixes: [],
        attempts: {},
        error: null,
        heartbeat: Date.now(),
        base,
      });
      await kick(demo);
      break;
    }

    case 'rollback': {
      if (busy) return res.status(409).json({ error: '아직 만드는 중이에요' });
      const n = Number(body.n);
      const v = demo.versions?.find((x) => x.n === n);
      if (!v) return res.status(404).json({ error: '그 판이 없어요' });
      demo = await patchDemo(id, {
        status: 'building', mode: 'rollback', rollbackFrom: n, stage: 'deploy',
        checks: v.checks || [], error: null, heartbeat: Date.now(), base,
      });
      await kick(demo);
      break;
    }

    default:
      return res.status(400).json({ error: '알 수 없는 동작이에요' });
  }
  res.json({ ok: true, status: demo.status });
}
