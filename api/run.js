// 내부 전용: 단계 하나를 돌립니다. 응답은 바로 하고 작업은 waitUntil 로 이어 갑니다.
import { waitUntil } from '@vercel/functions';
import { isInternal } from '../lib/auth.js';
import { readBody } from '../lib/http.js';
import { runStep } from '../lib/pipeline.js';

export default async function handler(req, res) {
  if (req.method !== 'POST' || !isInternal(req)) return res.status(403).end();
  const { id } = readBody(req);
  if (!id) return res.status(400).end();
  waitUntil(runStep(String(id)));
  res.status(202).json({ ok: true });
}
