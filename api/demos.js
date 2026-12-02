// 데모 목록 보기 / 새 데모 요청
import { requireAuth } from '../lib/auth.js';
import { readBody, baseUrl, newId } from '../lib/http.js';
import { createDemo, listDemos } from '../lib/store.js';
import { kick } from '../lib/pipeline.js';
import { summary } from '../lib/view.js';

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;

  if (req.method === 'GET') {
    const demos = await listDemos(Number(req.query.limit) || 30);
    return res.json({ demos: demos.map(summary) });
  }

  if (req.method !== 'POST') return res.status(405).end();
  const body = readBody(req);
  const request = String(body.request || '').trim().slice(0, 8000);
  if (!request) return res.status(400).json({ error: '만들 데모를 설명해 주세요' });

  const blobHost = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\//;
  const files = (Array.isArray(body.files) ? body.files : [])
    .filter((f) => f && blobHost.test(String(f.url)))
    .slice(0, 60)
    .map((f) => ({ name: String(f.name || '').slice(0, 120), url: String(f.url), type: String(f.type || ''), size: Number(f.size) || 0 }));

  const demo = {
    id: newId(),
    title: request.split(/[.\n]/)[0].slice(0, 40),
    request,
    files,
    status: 'building',
    stage: 'plan',
    mode: 'new',
    versions: [],
    base: baseUrl(req),
    createdAt: Date.now(),
    heartbeat: Date.now(),
  };
  await createDemo(demo);
  await kick(demo);
  res.status(201).json({ id: demo.id });
}
