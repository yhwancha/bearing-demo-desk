// HTML 파일 하나를 받아 바로 Vercel 에 배포합니다. (Claude · Redis · Blob 없이 DESK_PASSWORD, DEPLOY_TOKEN 만 씁니다)
import { requireAuth } from '../lib/auth.js';
import { readBody } from '../lib/http.js';
import { deployHtml, findHtmlProject, HTML_META } from '../lib/deploy.js';

const MAX_BYTES = 4 * 1024 * 1024; // Vercel 함수 요청 한도(4.5MB)보다 조금 작게

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();

  const body = readBody(req);
  const name = String(body.name || '').trim();
  const html = typeof body.html === 'string' ? body.html : '';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 50) {
    return res.status(400).json({ error: '주소는 영어 소문자, 숫자, 하이픈(-)으로 50자까지 쓸 수 있어요' });
  }
  if (!html.trim()) return res.status(400).json({ error: 'HTML 파일이 비어 있어요' });
  if (Buffer.byteLength(html) > MAX_BYTES) return res.status(413).json({ error: 'HTML 파일은 4MB까지 올릴 수 있어요' });

  try {
    const project = `${process.env.DEMO_PROJECT_PREFIX || ''}${name}`;
    const found = await findHtmlProject(project);
    if (found === 'other') {
      return res.status(409).json({ error: `${project} 은 다른 프로젝트가 쓰는 이름이에요. 다른 주소를 적어 주세요` });
    }
    if (found === 'ours' && body.overwrite !== true) {
      return res.status(409).json({ code: 'exists', error: `${project} 에 이미 올린 HTML 이 있어요` });
    }
    const out = await deployHtml({ project, html, meta: HTML_META });
    res.json({ url: out.url });
  } catch (e) {
    console.error('html deploy failed', name, e);
    res.status(502).json({ error: e.message || '배포하지 못했어요' });
  }
}
