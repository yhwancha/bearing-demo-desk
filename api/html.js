// HTML 파일 하나를 받아 바로 Vercel 에 배포합니다.
// 4MB 이하는 요청 본문(html)으로 받고, 더 큰 파일은 브라우저가 Vercel Blob 에 먼저 올린 주소(blobUrl)로 받습니다.
// Blob 에 올린 사본은 배포가 끝나면 지웁니다.
import { del } from '@vercel/blob';
import { requireAuth } from '../lib/auth.js';
import { readBody } from '../lib/http.js';
import { deployHtml, findHtmlProject, HTML_META } from '../lib/deploy.js';

const MAX_BYTES = 30 * 1024 * 1024;

// 우리 Blob 저장소에 올린 html/ 파일 주소만 받습니다 (다른 주소를 대신 열어 주지 않게).
function ourBlobUrl(raw) {
  let u;
  try { u = new URL(String(raw)); } catch { return null; }
  if (u.protocol !== 'https:' || !u.hostname.endsWith('.public.blob.vercel-storage.com')) return null;
  // 저장소 ID 는 BLOB_STORE_ID, 없으면 토큰(vercel_blob_rw_<저장소ID>_…)에서 읽습니다.
  const fromToken = (process.env.BLOB_READ_WRITE_TOKEN || '').split('_')[3] || '';
  const store = (process.env.BLOB_STORE_ID || fromToken).replace(/^store_/, '').toLowerCase();
  if (!store || !u.hostname.startsWith(`${store}.`)) return null;
  if (!u.pathname.startsWith('/html/')) return null;
  return u.toString();
}

async function readBlob(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`올린 파일을 읽지 못했어요 (${r.status})`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw Object.assign(new Error('HTML 파일은 30MB까지 올릴 수 있어요'), { status: 413 });
  return r.text();
}

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;
  if (req.method !== 'POST') return res.status(405).end();

  const body = readBody(req);
  const name = String(body.name || '').trim();
  const blobUrl = body.blobUrl ? ourBlobUrl(body.blobUrl) : null;
  if (body.blobUrl && !blobUrl) return res.status(400).json({ error: '올린 파일 주소가 맞지 않아요' });
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 50) {
    return res.status(400).json({ error: '주소는 영어 소문자, 숫자, 하이픈(-)으로 50자까지 쓸 수 있어요' });
  }

  // 덮어쓸지 묻는 동안(409 exists)에는 같은 Blob 파일로 다시 보내므로 지우지 않습니다.
  let keepBlob = false;
  try {
    const html = blobUrl ? await readBlob(blobUrl) : typeof body.html === 'string' ? body.html : '';
    if (!html.trim()) return res.status(400).json({ error: 'HTML 파일이 비어 있어요' });
    if (Buffer.byteLength(html) > MAX_BYTES) return res.status(413).json({ error: 'HTML 파일은 30MB까지 올릴 수 있어요' });

    const project = `${process.env.DEMO_PROJECT_PREFIX || ''}${name}`;
    const found = await findHtmlProject(project);
    if (found === 'other') {
      return res.status(409).json({ error: `${project} 은 다른 프로젝트가 쓰는 이름이에요. 다른 주소를 적어 주세요` });
    }
    if (found === 'ours' && body.overwrite !== true) {
      keepBlob = true;
      return res.status(409).json({ code: 'exists', error: `${project} 에 이미 올린 HTML 이 있어요` });
    }
    const out = await deployHtml({ project, html, meta: HTML_META });
    res.json({ url: out.url });
  } catch (e) {
    console.error('html deploy failed', name, e);
    res.status(e.status || 502).json({ error: e.message || '배포하지 못했어요' });
  } finally {
    if (blobUrl && !keepBlob) await del(blobUrl).catch((e) => console.error('blob delete failed', blobUrl, e));
  }
}
