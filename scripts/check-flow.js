// AI 데모 만들기 단계 전환 확인 (키 없이 돌아감)
// 가짜 Claude(lib/fake-claude.js)와 가짜 Vercel API 로 새로 만들기 → 고치기(#s3) → 고칠 화면 고르기 →
// 되돌리기 → 멈추기/다시 시도 → 화면 3번 실패 → 멈춘 작업 깨우기까지 돌려 봅니다.
// 실행: npm run check:flow
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-flow-'));
process.env.DESK_LOCAL_STORE = path.join(tmp, 'store.json');
process.env.DESK_PASSWORD = 'flow-check';
process.env.DEPLOY_TOKEN = 'fake-token';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.KV_REST_API_URL;
delete process.env.VERCEL_ENV;
delete process.env.DEMO_PROJECT_PREFIX;

// ── 가짜 fetch: /api/run 은 줄에 쌓고, Vercel API 는 흉내 냅니다 ──
const runQueue = [];
const vercel = { projects: new Set(['taken-demo']), deployments: [], patched: [] };
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  if (url.pathname === '/api/run') {
    runQueue.push(JSON.parse(init.body).id);
    return reply(202, { ok: true });
  }
  if (url.host === 'api.vercel.com') {
    const m = url.pathname.match(/^\/v9\/projects\/(.+)$/);
    if (m && (init.method || 'GET') === 'GET') return vercel.projects.has(decodeURIComponent(m[1])) ? reply(200, { id: 'prj' }) : reply(404, {});
    if (m && init.method === 'PATCH') { vercel.patched.push(decodeURIComponent(m[1])); return reply(200, {}); }
    if (url.pathname === '/v13/deployments' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      vercel.projects.add(body.name);
      const d = { id: `dpl_${vercel.deployments.length + 1}`, readyState: 'READY', url: `${body.name}-x${vercel.deployments.length + 1}.vercel.app`, alias: [`${body.name}.vercel.app`], html: body.files[0].data };
      vercel.deployments.push(d);
      return reply(200, d);
    }
  }
  throw new Error(`확인 스크립트가 모르는 요청: ${url}`);
};

const { fake, fakeAsk } = await import('../lib/fake-claude.js');
const { setAsk } = await import('../lib/claude.js');
const { runStep } = await import('../lib/pipeline.js');
const { sessionToken } = await import('../lib/auth.js');
const { getDemo, patchDemo, getScreens } = await import('../lib/store.js');
const demosApi = (await import('../api/demos.js')).default;
const demoApi = (await import('../api/demo.js')).default;
setAsk(fakeAsk);

function call(handler, { method = 'GET', query = {}, body } = {}) {
  const req = { method, query, body, headers: { cookie: `dd_auth=${sessionToken()}`, host: 'desk.local', 'x-forwarded-proto': 'http' } };
  return new Promise((resolve, reject) => {
    const res = {
      code: 200,
      status(c) { this.code = c; return this; },
      setHeader() {},
      json(b) { resolve({ code: this.code, body: b }); },
      send(b) { resolve({ code: this.code, body: b }); },
      end() { resolve({ code: this.code }); },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });
}

// 줄이 빌 때까지 단계를 돌립니다 (실제로는 /api/run 이 자기 자신을 다시 부르는 부분).
async function drain(limit = 50) {
  let steps = 0;
  while (runQueue.length) {
    if (++steps > limit) throw new Error('단계가 끝나지 않아요 (무한 반복?)');
    await runStep(runQueue.shift());
  }
  return steps;
}

const results = [];
async function check(name, fn) {
  try {
    await fn();
    results.push(['ok', name]);
    console.log(`  ✓ ${name}`);
  } catch (e) {
    results.push(['fail', name]);
    console.log(`  ✗ ${name}\n    ${e.stack?.split('\n').slice(0, 3).join('\n    ')}`);
  }
}

let id;

await check('새로 만들기: 설계 → 화면(3장씩, s2 한 번 실패 후 재시도) → 확인 → 고치기 1회 → 배포', async () => {
  fake.failScreen = { s2: 1 };
  fake.brokenScript = 's3';
  const r = await call(demosApi, { method: 'POST', body: { request: '학원 관리 데모. 화면 6개' } });
  assert.equal(r.code, 201);
  id = r.body.id;
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
  assert.equal(d.project, 'fake-academy-demo');
  assert.equal(d.url, 'https://fake-academy-demo.vercel.app');
  assert.equal(d.versions.length, 1);
  assert.equal(d.versions[0].note, '처음 만든 판');
  const screens = await getScreens(id, d.plan.screens.map((s) => s.id));
  assert.match(screens.s3.html, /고침/, 's3 스크립트 오류를 고쳤어야 해요');
  assert.match(screens.s4.html, /고침/, 's4 검수 지적을 고쳤어야 해요');
  assert.doesNotMatch(screens.s1.html, /고침/);
  assert.ok(d.versions[0].checks.every((c) => c.ok), JSON.stringify(d.versions[0].checks));
  assert.equal(fake.calls.filter((c) => c === 'review').length, 1, '검수는 첫 확인에서 한 번만');
  assert.ok(vercel.patched.includes('fake-academy-demo'), '로그인 잠금 끄기');
});

await check('상태 보기(detail) 모양', async () => {
  const r = await call(demoApi, { query: { id } });
  assert.equal(r.code, 200);
  const d = r.body.demo;
  assert.equal(d.status, 'done');
  assert.equal(d.progress.total, d.progress.done);
  assert.equal(d.plan.screens.length, 6);
  assert.ok(d.plan.screens.every((s) => s.drawn));
  assert.equal(d.versions.length, 1);
});

await check('고치기 "#s3 ..." → s3 만 다시 그리고 v2 배포', async () => {
  fake.calls = [];
  fake.reviewFixes = [];
  const r = await call(demoApi, { method: 'POST', query: { id }, body: { action: 'fix', text: '#s3 제목을 더 크게' } });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
  assert.deepEqual(fake.calls.filter((c) => c.startsWith('edit') || c.startsWith('draw')), ['edit:s3']);
  assert.equal(d.versions.length, 2);
  assert.equal(d.versions[1].note, '#s3 제목을 더 크게');
  assert.equal(d.project, 'fake-academy-demo', '같은 프로젝트에 덮어써야 해요');
});

await check('고치기 (화면 번호 없음) → 고칠 화면 고르기 → s2', async () => {
  fake.calls = [];
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'fix', text: '주 버튼 색을 초록으로' } });
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
  assert.deepEqual(fake.calls.filter((c) => c !== 'review'), ['targets', 'edit:s2']);
  assert.equal(d.versions.length, 3);
});

await check('고치기 (고를 화면 없음) → 실패 메시지', async () => {
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'fix', text: '음 그냥 좀 더 좋게' } });
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'failed');
  assert.match(d.error, /#s3/);
  assert.equal(d.versions.length, 3);
});

await check('되돌리기 v1 → v1 HTML 그대로 v4 로 배포', async () => {
  const r = await call(demoApi, { method: 'POST', query: { id }, body: { action: 'rollback', n: 1 } });
  assert.equal(r.code, 200, JSON.stringify(r.body));
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
  assert.equal(d.versions.length, 4);
  assert.equal(d.versions[3].note, 'v1로 되돌림');
  const deps = vercel.deployments;
  assert.equal(deps.at(-1).html, deps.find((x) => x.id === 'dpl_1').html);
});

await check('만드는 중 멈추기 → 단계가 끝나도 멈춤 유지, 다시 시도하면 이어서 끝남', async () => {
  fake.delayMs = 30;
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'fix', text: '#s5 #s6 표를 넓게' } });
  const running = runStep(runQueue.shift());
  await new Promise((r) => setTimeout(r, 5));
  const stop = await call(demoApi, { method: 'POST', query: { id }, body: { action: 'stop' } });
  assert.equal(stop.body.status, 'stopped');
  await running;
  assert.equal(runQueue.length, 0, '멈춘 뒤에는 다음 단계를 부르면 안 돼요');
  assert.equal((await getDemo(id)).status, 'stopped');
  fake.delayMs = 0;
  const retry = await call(demoApi, { method: 'POST', query: { id }, body: { action: 'retry' } });
  assert.equal(retry.body.status, 'building');
  await drain();
  const d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
  assert.equal(d.versions.length, 5);
});

await check('배포 중 멈추기 → 이미 올라간 판은 기록하고 완료로 둠', async () => {
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'rollback', n: 2 } });
  const realFetch = globalThis.fetch;
  let stopped;
  globalThis.fetch = async (input, init) => {
    // Vercel 에 배포를 보내는 순간 멈추기를 누릅니다.
    if (String(input).includes('/v13/deployments') && init?.method === 'POST' && !stopped) {
      stopped = await call(demoApi, { method: 'POST', query: { id }, body: { action: 'stop' } });
    }
    return realFetch(input, init);
  };
  try {
    await runStep(runQueue.shift());
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(stopped.body.status, 'stopped');
  const d = await getDemo(id);
  assert.equal(d.versions.length, 6, '배포된 판이 기록돼야 해요');
  assert.equal(d.status, 'done');
  assert.equal(d.url, 'https://fake-academy-demo.vercel.app');
  assert.equal(runQueue.length, 0);
});

await check('같은 화면이 3번 실패 → 실패 상태, 다시 시도하면 성공', async () => {
  fake.failScreen = { s1: 3 };
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'fix', text: '#s1 머리 글자 바꿔' } });
  await drain();
  let d = await getDemo(id);
  assert.equal(d.status, 'failed');
  assert.match(d.error, /#s1 화면을 그리지 못했어요/);
  await call(demoApi, { method: 'POST', query: { id }, body: { action: 'retry' } });
  await drain();
  d = await getDemo(id);
  assert.equal(d.status, 'done', d.error);
});

await check('함수가 중간에 끊긴 작업 → 상태 보기가 다시 깨움', async () => {
  await patchDemo(id, { status: 'building', stage: 'deploy', mode: 'rollback', rollbackFrom: 2, heartbeat: Date.now() - 60_000 });
  await call(demoApi, { query: { id } });
  assert.deepEqual(runQueue, [id]);
  await drain();
  assert.equal((await getDemo(id)).status, 'done');
});

await check('이미 있는 프로젝트 이름은 -2 를 붙임', async () => {
  fake.calls = [];
  fake.reviewFixes = [];
  fake.brokenScript = null;
  const { claimProjectName } = await import('../lib/deploy.js');
  assert.equal(await claimProjectName('taken-demo'), 'taken-demo-2');
  // 이 툴이 이미 가진 이름도 건너뜀
  assert.equal(await claimProjectName('taken-demo'), 'taken-demo-3');
});

await check('목록 보기', async () => {
  const r = await call(demosApi, { query: {} });
  assert.equal(r.body.demos.length, 1);
  assert.equal(r.body.demos[0].status, 'done');
});

fs.rmSync(tmp, { recursive: true, force: true });
const failed = results.filter(([s]) => s === 'fail').length;
console.log(`\n${results.length - failed}/${results.length} 통과`);
process.exit(failed ? 1 : 0);
