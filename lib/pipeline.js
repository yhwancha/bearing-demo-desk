// 데모 만들기 단계: target(고칠 화면 고르기) → plan(흐름 설계) → screens(화면 그리기) → check(스스로 확인) → deploy(배포)
// 한 번 호출에 한 단계(화면은 몇 장씩)만 하고, 다음 단계는 /api/run 을 다시 불러 이어 갑니다.
// 그래서 창을 닫아도 계속 만들고, 함수 시간 제한(최대 300초)에 걸리지 않습니다.
import { planDemo, drawScreen, reviewDemo, pickTargets } from './claude.js';
import { buildDemoHtml, staticChecks } from './shell.js';
import { claimProjectName, deployHtml } from './deploy.js';
import { internalSecret } from './auth.js';
import {
  getDemo, patchDemo, getScreens, setScreen, takeLock, releaseLock, hasLock,
  saveVersionHtml, getVersionHtml,
} from './store.js';

const BATCH = Number(process.env.SCREEN_BATCH || 3);
const LOCK_SECONDS = 320;
const runId = () => Math.random().toString(36).slice(2, 10);

export function screenTodo(plan, items) {
  return items.map((t) => ({ screen: t.screen, instruction: t.instruction || '', edit: Boolean(t.edit) }));
}

// 다음 단계를 새 함수 호출로 넘깁니다.
export async function kick(demo) {
  const headers = { 'Content-Type': 'application/json', 'x-desk-internal': internalSecret() };
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  try {
    await fetch(`${demo.base}/api/run`, { method: 'POST', headers, body: JSON.stringify({ id: demo.id }) });
  } catch (e) {
    console.error('kick failed', demo.id, e);
  }
}

// 상태를 볼 때, 멈춘 지 오래된 작업(함수가 중간에 끊긴 경우)을 다시 깨웁니다.
export async function wakeIfStalled(demo) {
  if (demo.status !== 'building') return;
  if (Date.now() - (demo.heartbeat || 0) < 25_000) return;
  if (await hasLock(demo.id)) return;
  await patchDemo(demo.id, { heartbeat: Date.now() });
  await kick(demo);
}

export function progress(demo, screens) {
  const todo = demo.todo || [];
  const done = todo.filter((t) => screens?.[t.screen]?.rev === demo.runId).length;
  return { done, total: todo.length };
}

export async function runStep(id) {
  const lock = await takeLock(id, LOCK_SECONDS);
  if (!lock) return;
  let next = false;
  let demo;
  try {
    demo = await getDemo(id);
    if (!demo || demo.status !== 'building') return;
    demo = await patchDemo(id, { heartbeat: Date.now() });
    const patch = await STEPS[demo.stage](demo);
    demo = await patchDemo(id, (cur) => {
      // 그사이 멈추기를 눌렀으면 그대로 둡니다. 단, 배포는 이미 사이트에 올라갔으니 판 기록은 남깁니다.
      if (cur.status !== 'building' && patch.stage !== 'done') return {};
      return { ...patch, heartbeat: Date.now() };
    });
    next = demo.status === 'building';
  } catch (e) {
    console.error('step failed', id, e);
    await patchDemo(id, (cur) => (cur.status === 'building' ? { status: 'failed', error: e.message || String(e) } : {}));
  } finally {
    await releaseLock(id, lock);
  }
  if (next) await kick(demo);
}

const STEPS = {
  // 고쳐 달라는 말에 화면 번호가 없을 때 고칠 화면을 고릅니다.
  async target(demo) {
    const targets = await pickTargets({ plan: demo.plan, text: demo.fixNote });
    if (!targets.length) throw new Error('어느 화면을 고칠지 찾지 못했어요. 화면 번호(#s3)를 함께 적어 주세요');
    return {
      stage: 'screens',
      runId: runId(),
      todo: screenTodo(demo.plan, targets.map((t) => ({ ...t, edit: true }))),
    };
  },

  async plan(demo) {
    const plan = await planDemo({ request: demo.request, files: demo.files });
    return {
      plan,
      title: plan.title,
      stage: 'screens',
      runId: runId(),
      todo: screenTodo(plan, plan.screens.map((s) => ({ screen: s.id }))),
    };
  },

  async screens(demo) {
    const { plan } = demo;
    const sids = plan.screens.map((s) => s.id);
    const screens = await getScreens(demo.id, sids);
    const pending = demo.todo.filter((t) => screens[t.screen]?.rev !== demo.runId);
    if (!pending.length) return { stage: 'check', current: null };

    const batch = pending.slice(0, BATCH);
    const first = plan.screens.find((s) => s.id === batch[0].screen);
    await patchDemo(demo.id, { current: { screen: first.id, title: first.title, batch: batch.map((b) => b.screen) } });

    const attempts = { ...(demo.attempts || {}) };
    const results = await Promise.allSettled(batch.map(async (t) => {
      const screen = plan.screens.find((s) => s.id === t.screen);
      const prev = screens[t.screen];
      const out = await drawScreen({
        plan,
        screen,
        files: demo.files,
        previous: t.edit && prev?.html ? prev.html : null,
        instruction: t.instruction,
      });
      await setScreen(demo.id, t.screen, { html: out.html, newValues: out.newValues, rev: demo.runId, at: Date.now() });
    }));
    results.forEach((r, i) => {
      if (r.status === 'rejected') {
        const sid = batch[i].screen;
        attempts[sid] = (attempts[sid] || 0) + 1;
        console.error('screen failed', demo.id, sid, r.reason);
        if (attempts[sid] >= 3) throw new Error(`#${sid} 화면을 그리지 못했어요: ${r.reason?.message || r.reason}`);
      }
    });
    return { attempts };
  },

  async check(demo) {
    const { plan } = demo;
    const screens = await getScreens(demo.id, plan.screens.map((s) => s.id));
    const stat = staticChecks(plan, screens);
    const round = demo.fixRound || 0;

    let review = { fixes: [], summary: '' };
    if (round === 0) review = await reviewDemo({ plan, screens });

    const fixes = [
      ...stat.issues.filter((i) => i.instruction).map((i) => ({ screen: i.screen, instruction: i.instruction })),
      ...review.fixes.map((f) => ({ screen: f.screen, instruction: `${f.problem} → ${f.instruction}` })),
    ];
    const merged = Object.values(fixes.reduce((acc, f) => {
      acc[f.screen] = acc[f.screen] ? { ...f, instruction: `${acc[f.screen].instruction}\n${f.instruction}` } : f;
      return acc;
    }, {}));

    const reviewCheck = round === 0
      ? { ok: true, text: review.fixes.length ? `화면끼리 숫자·이름을 맞춰 봤어요 · ${review.fixes.length}곳 고침` : '화면끼리 숫자·이름이 맞아요' }
      : demo.reviewCheck;

    // 고칠 곳이 있으면 한 번만 고치고 다시 확인합니다.
    if (merged.length && round < 2) {
      return {
        stage: 'screens',
        runId: runId(),
        todo: screenTodo(plan, merged.map((f) => ({ ...f, edit: true }))),
        fixRound: round + 1,
        reviewCheck,
        reviewFixes: [...(demo.reviewFixes || []), ...review.fixes],
      };
    }
    return { stage: 'deploy', checks: [...stat.checks, reviewCheck].filter(Boolean), reviewCheck };
  },

  async deploy(demo) {
    const { plan } = demo;
    let html;
    let newValues = demo.newValues || [];
    if (demo.mode === 'rollback') {
      html = await getVersionHtml(demo.id, demo.rollbackFrom);
      if (!html) throw new Error(`v${demo.rollbackFrom} 판을 찾지 못했어요`);
    } else {
      const screens = await getScreens(demo.id, plan.screens.map((s) => s.id));
      html = buildDemoHtml(plan, screens);
      newValues = plan.screens.flatMap((s) => (screens[s.id]?.newValues || []).map((v) => ({ screen: s.id, value: v })));
    }
    const project = demo.project || (await claimProjectName(plan.slug));
    await patchDemo(demo.id, { project });
    const out = await deployHtml({ project, html });
    const n = (demo.versions?.length || 0) + 1;
    await saveVersionHtml(demo.id, n, html);
    const version = {
      n,
      note: demo.mode === 'new' ? '처음 만든 판' : demo.mode === 'rollback' ? `v${demo.rollbackFrom}로 되돌림` : demo.fixNote,
      url: out.url,
      deploymentUrl: out.deploymentUrl,
      checks: demo.checks || [],
      newValues,
      at: Date.now(),
    };
    return {
      status: 'done',
      stage: 'done',
      url: out.url,
      versions: [...(demo.versions || []), version],
      currentVersion: n,
      newValues,
      current: null,
      error: null,
    };
  },
};
