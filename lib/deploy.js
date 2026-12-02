// Vercel REST API 로 데모를 배포합니다. DEPLOY_TOKEN (필수, Vercel 토큰), DEPLOY_TEAM_ID (팀 계정이면) 환경변수를 씁니다.
import crypto from 'node:crypto';
import { isOurProject, markOurProject } from './store.js';

const API = 'https://api.vercel.com';

async function vercel(path, init = {}) {
  const token = process.env.DEPLOY_TOKEN;
  if (!token) throw new Error('DEPLOY_TOKEN 환경변수가 없습니다 (Vercel 토큰)');
  const team = process.env.DEPLOY_TEAM_ID;
  const url = new URL(API + path);
  if (team) url.searchParams.set('teamId', team);
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

// 이미 다른 사람이 쓰는 프로젝트 이름이면 -2, -3 … 을 붙입니다. 이 툴이 만든 프로젝트만 덮어씁니다.
export async function claimProjectName(slug) {
  const prefix = process.env.DEMO_PROJECT_PREFIX || '';
  const base = `${prefix}${slug}`.slice(0, 90);
  for (let i = 1; i < 30; i++) {
    const name = i === 1 ? base : `${base}-${i}`;
    if (await isOurProject(name)) continue; // 다른 데모가 이미 가진 이름
    const { status, body } = await vercel(`/v9/projects/${encodeURIComponent(name)}`);
    if (status === 404) {
      await markOurProject(name);
      return name;
    }
    // 토큰이 틀렸거나(401/403) Vercel 이 아플 때 이름 29개를 헛돌지 않게 바로 멈춥니다.
    if (status !== 200) throw new Error(`Vercel 프로젝트 이름을 확인하지 못했어요: ${body?.error?.message || status}`);
  }
  throw new Error('쓸 수 있는 프로젝트 이름을 찾지 못했어요');
}

// HTML 올리기로 배포할 때 남기는 표식. 이 표식이 있는 프로젝트만 다시 덮어씁니다.
export const HTML_META = { demoDeskSource: 'html-upload' };

// 'free' (없는 이름) | 'ours' (HTML 올리기로 만든 프로젝트) | 'other' (건드리면 안 되는 프로젝트)
export async function findHtmlProject(name) {
  const { status, body } = await vercel(`/v9/projects/${encodeURIComponent(name)}`);
  if (status === 404) return 'free';
  if (status !== 200 || !body.id) throw new Error(`Vercel 프로젝트를 확인하지 못했어요: ${body?.error?.message || status}`);

  const [[key, value]] = Object.entries(HTML_META);
  const query = new URLSearchParams({ projectId: body.id, [`meta-${key}`]: value, limit: '20' });
  const list = await vercel(`/v7/deployments?${query}`);
  if (list.status !== 200) throw new Error(`Vercel 배포 기록을 확인하지 못했어요: ${list.body?.error?.message || list.status}`);
  // 필터가 적용되지 않아도 남의 프로젝트를 덮어쓰지 않게 표식을 직접 다시 봅니다.
  return (list.body.deployments || []).some((d) => d.meta?.[key] === value) ? 'ours' : 'other';
}

// 큰 파일은 배포 요청에 글자로 넣지 않고 먼저 올린 뒤 sha 로 가리킵니다.
async function uploadFile(buf) {
  const sha = crypto.createHash('sha1').update(buf).digest('hex');
  const url = new URL(`${API}/v2/files`);
  if (process.env.DEPLOY_TEAM_ID) url.searchParams.set('teamId', process.env.DEPLOY_TEAM_ID);
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.DEPLOY_TOKEN}`,
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(buf.length),
      'x-vercel-digest': sha,
    },
    body: buf,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Vercel 파일 올리기 실패: ${body?.error?.message || res.status}`);
  }
  return { sha, size: buf.length };
}

const INLINE_MAX = 1024 * 1024;

export async function deployHtml({ project, html, meta }) {
  const buf = Buffer.from(html);
  const index = buf.length > INLINE_MAX
    ? { file: 'index.html', ...(await uploadFile(buf)) }
    : { file: 'index.html', data: html };
  const files = [
    index,
    {
      file: 'vercel.json',
      data: JSON.stringify({ headers: [{ source: '/(.*)', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }] }),
    },
  ];
  const { status, body } = await vercel('/v13/deployments', {
    method: 'POST',
    body: JSON.stringify({ name: project, project, target: 'production', files, meta, projectSettings: { framework: null } }),
  });
  if (status >= 300) throw new Error(`Vercel 배포 실패: ${body?.error?.message || status}`);

  // 처음 만든 프로젝트는 고객이 로그인 없이 열 수 있게 Vercel 로그인 잠금을 끕니다.
  await vercel(`/v9/projects/${encodeURIComponent(project)}`, {
    method: 'PATCH',
    body: JSON.stringify({ ssoProtection: null }),
  }).catch(() => {});

  // 준비될 때까지 기다립니다 (정적 파일이라 보통 몇 초).
  let d = body;
  for (let i = 0; i < 60 && !['READY', 'ERROR', 'CANCELED'].includes(d.readyState); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    d = (await vercel(`/v13/deployments/${d.id}`)).body;
  }
  if (d.readyState !== 'READY') throw new Error(`Vercel 배포가 끝나지 않았어요 (${d.readyState || '알 수 없음'})`);

  const aliases = (d.alias || []).filter((a) => a.endsWith('.vercel.app')).sort((a, b) => a.length - b.length);
  const host = aliases[0] || d.url;
  return { url: `https://${host}`, deploymentId: d.id, deploymentUrl: `https://${d.url}` };
}
