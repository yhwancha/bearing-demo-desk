import { upload } from 'https://esm.sh/@vercel/blob@2.9.0/client';

const app = document.getElementById('app');
const $ = (q, el = document) => el.querySelector(q);
let pollTimer = null;
let files = []; // 첨부 자료: {name,url,type,size} 또는 올리는 중이면 {name, loading:true}

/* ---------- 공통 ---------- */
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 2000);
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/login')) {
    render('login');
    throw new Error('로그인이 필요해요');
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `요청 실패 (${res.status})`), { code: data.code });
  return data;
}

function mount(id, view) {
  clearInterval(pollTimer);
  app.replaceChildren($(`#t-${id}`).content.cloneNode(true));
  document.body.className = `view-${view || id}`;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === view || a.dataset.nav === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  n.append(...kids.flat().filter((k) => k != null && k !== false));
  return n;
}

const host = (url) => (url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};

/* ---------- 라우팅 ---------- */
function navigate(path) {
  history.pushState(null, '', path);
  route();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', route);

async function route() {
  const { authed } = await api('/api/login');
  document.body.classList.toggle('authless', !authed);
  if (!authed) return render('login');
  const m = location.pathname.match(/^\/d\/([a-z0-9]+)/);
  if (m) return renderDemo(m[1]);
  if (location.pathname === '/demos') return renderList();
  if (location.pathname === '/new') return render('ask');
  renderHtml();
}

function render(name) {
  if (name === 'login') return renderLogin();
  if (name === 'ask') return renderAsk();
}

/* ---------- 로그인 ---------- */
function renderLogin() {
  mount('login');
  document.body.classList.add('authless');
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#loginErr');
    err.hidden = true;
    try {
      await api('/api/login', { method: 'POST', body: { password: e.target.password.value } });
      route();
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
    }
  });
}

/* ---------- 1 · 요청하기 ---------- */
const ICON_FILE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>';
const ICON_IMG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/></svg>';

function icon(svg) {
  const s = document.createElement('span');
  s.innerHTML = svg;
  return s.firstChild;
}

function drawChips() {
  const box = $('#fileChips');
  if (!box) return;
  box.replaceChildren();
  const loading = files.filter((f) => f.loading);
  const pdfs = files.filter((f) => !f.loading && f.type === 'application/pdf');
  const imgs = files.filter((f) => !f.loading && f.type.startsWith('image/'));
  for (const f of pdfs) {
    box.append(el('span', { class: 'chip' }, icon(ICON_FILE), f.name,
      el('button', { type: 'button', class: 'x', 'aria-label': `${f.name} 빼기`, onclick: () => { files = files.filter((x) => x !== f); drawChips(); } }, '×')));
  }
  if (imgs.length) {
    box.append(el('span', { class: 'chip', title: imgs.map((f) => f.name).join('\n') }, icon(ICON_IMG), `시안 ${imgs.length}장`,
      el('button', { type: 'button', class: 'x', 'aria-label': '시안 모두 빼기', onclick: () => { files = files.filter((x) => !imgs.includes(x)); drawChips(); } }, '×')));
  }
  if (loading.length) box.append(el('span', { class: 'chip loading' }, `올리는 중 ${loading.length}개…`));
}

async function addFiles(list) {
  const picked = [...list].slice(0, 60 - files.length);
  const slots = picked.map((f) => ({ name: f.name, loading: true }));
  files.push(...slots);
  drawChips();
  await Promise.all(picked.map(async (f, i) => {
    try {
      const blob = await upload(`inputs/${f.name}`, f, { access: 'public', handleUploadUrl: '/api/upload', contentType: f.type });
      Object.assign(slots[i], { url: blob.url, type: f.type, size: f.size, loading: false });
    } catch (e) {
      files = files.filter((x) => x !== slots[i]);
      toast(`${f.name} 을 올리지 못했어요: ${e.message}`);
    }
    drawChips();
  }));
}

async function renderAsk() {
  mount('ask');
  drawChips();
  const ta = $('#req');
  const saved = sessionStorage.getItem('dd-draft');
  if (saved) ta.value = saved;
  ta.addEventListener('input', () => { try { sessionStorage.setItem('dd-draft', ta.value); } catch {} });
  $('#fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  document.querySelectorAll('[data-suggest]').forEach((b) => b.addEventListener('click', () => {
    ta.value = b.dataset.suggest;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }));
  // 자료를 끌어다 놓아도 올라갑니다.
  const card = $('#askForm');
  card.addEventListener('dragover', (e) => e.preventDefault());
  card.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });

  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#askErr');
    err.hidden = true;
    if (files.some((f) => f.loading)) { err.textContent = '자료를 올리는 중이에요. 잠시만 기다려 주세요'; err.hidden = false; return; }
    const btn = $('#askSubmit');
    btn.disabled = true;
    btn.textContent = '시작하는 중…';
    try {
      const { id } = await api('/api/demos', { method: 'POST', body: { request: ta.value, files } });
      files = [];
      try { sessionStorage.removeItem('dd-draft'); } catch {}
      navigate(`/d/${id}`);
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
      btn.disabled = false;
      btn.textContent = '데모 만들기';
    }
  });
  fitThumbs();
  loadCards($('#recentGrid'), 6);
}

// 예시 데모를 실제 화면 그대로 줄여서 보여 줍니다.
function fitThumbs() {
  document.querySelectorAll('.th.live').forEach((box) => {
    const f = box.querySelector('iframe');
    const fit = () => {
      const s = box.clientWidth / 1440;
      f.style.transform = `scale(${s})`;
      f.style.height = `${box.clientHeight / s}px`;
    };
    fit();
    new ResizeObserver(fit).observe(box);
  });
}

function demoCard(d) {
  const status = {
    done: el('span', { class: 'pill ok' }, '배포됨'),
    building: el('span', { class: 'pill run' }, '만드는 중'),
    failed: el('span', { class: 'pill bad' }, '멈춤 · 오류'),
    stopped: el('span', { class: 'pill mute' }, '멈춤'),
  }[d.status];
  const thumb = d.status === 'building'
    ? el('div', { class: 'th wait' }, el('div', { class: 'bar' }, el('div', { style: 'width:40%' })), '만드는 중')
    : el('div', { class: 'th' }, el('div', { class: 'a' }, el('i')), el('div', { class: 'b' }, el('i'), el('i'), el('i'), el('i')));
  const sub = d.url ? `${host(d.url)}${d.screens ? ` · 화면 ${d.screens}` : ''}` : d.status === 'building' ? '아직 배포 전' : ago(d.createdAt);
  return el('a', { class: 'dcard', href: `/d/${d.id}`, 'data-link': true }, thumb,
    el('div', { class: 'meta' }, el('div', { class: 't' }, el('b', {}, d.title || '이름 없는 데모'), status), el('span', { class: 's' }, sub)));
}

async function loadCards(grid, limit) {
  try {
    const { demos } = await api(`/api/demos?limit=${limit}`);
    $('#demoCount').textContent = demos.length >= limit && limit < 100 ? '' : String(demos.length || '');
    grid.replaceChildren(...(demos.length ? demos.map(demoCard) : [el('div', { class: 'empty' }, '아직 만든 데모가 없어요. 위에 설명을 적고 시작해 보세요')]));
  } catch (e) {
    grid.replaceChildren(el('div', { class: 'empty' }, e.message));
  }
}

async function renderList() {
  mount('demos');
  loadCards($('#allGrid'), 100);
}

/* ---------- 랜딩 · HTML 올리기 ---------- */
const HTML_MAX = 4 * 1024 * 1024;

function renderHtml() {
  mount('html');
  document.title = '데모 데스크';
  let file = null;
  const name = $('#htmlName');
  const err = $('#htmlErr');
  const btn = $('#htmlSubmit');
  const done = $('#htmlDone');
  const fail = (text) => { err.textContent = text; err.hidden = false; };

  const pick = (f) => {
    if (!f || btn.disabled) return;
    err.hidden = true;
    if (!/\.html?$/i.test(f.name)) return fail('HTML 파일(.html)만 올릴 수 있어요');
    if (f.size > HTML_MAX) return fail('HTML 파일은 4MB까지 올릴 수 있어요');
    file = f;
    done.hidden = true;
    $('#htmlFileName').textContent = f.name;
    if (!name.value) {
      name.value = f.name.replace(/\.html?$/i, '').toLowerCase()
        .replace(/[^a-z0-9]+/g, '-').slice(0, 50).replace(/^-+|-+$/g, '');
    }
  };
  $('#htmlFile').addEventListener('change', (e) => { pick(e.target.files[0]); e.target.value = ''; });
  const drop = $('#htmlDrop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('on'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('on');
    pick(e.dataTransfer.files[0]);
  });

  $('#htmlForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    err.hidden = true;
    done.hidden = true;
    if (!file) return fail('HTML 파일을 먼저 골라 주세요');
    btn.disabled = true;
    btn.textContent = '배포하는 중…';
    try {
      const body = { name: name.value.trim(), html: await file.text() };
      // 따옴표·줄바꿈이 많으면 보낼 때 커지므로 실제로 보내는 크기도 봅니다.
      if (new Blob([JSON.stringify(body)]).size > 4.4 * 1024 * 1024) throw new Error('파일이 너무 커요. 이미지를 줄여서 다시 올려 주세요');
      const send = (extra) => api('/api/html', { method: 'POST', body: { ...body, ...extra } });
      let out;
      try {
        out = await send();
      } catch (x) {
        if (x.code !== 'exists') throw x;
        if (!confirm(`${x.message}. 새 파일로 바꿀까요?`)) return;
        out = await send({ overwrite: true });
      }
      $('#htmlUrl').textContent = host(out.url);
      $('#htmlUrl').href = out.url;
      $('#htmlCopy').onclick = async () => {
        try { await navigator.clipboard.writeText(out.url); toast('링크를 복사했어요'); }
        catch { toast(out.url); }
      };
      done.hidden = false;
    } catch (x) {
      fail(x.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '배포하기';
    }
  });
}

/* ---------- 데모 하나 ---------- */
async function renderDemo(id) {
  let demo;
  try {
    ({ demo } = await api(`/api/demo?id=${id}`));
  } catch (e) {
    mount('demos');
    $('#allGrid').replaceChildren(el('div', { class: 'empty' }, e.message));
    return;
  }
  if (demo.status === 'done') return renderDone(demo);
  return renderBuild(demo);
}

/* ---------- 2 · 만드는 중 ---------- */
function renderBuild(demo) {
  mount('build', 'build');
  let lastPreviewKey = '';
  const draw = (d) => {
    const fixing = d.mode === 'fix';
    const rolling = d.mode === 'rollback';
    const halted0 = d.status === 'failed' || d.status === 'stopped';
    $('#bTitle').textContent = halted0 ? `${d.title || '새'} 데모 만들기가 멈췄어요` : rolling ? `${d.title} 데모를 이전 판으로 되돌리고 있어요`
      : fixing ? `${d.title} 데모를 고치고 있어요` : `${d.title || '새'} 데모를 만들고 있어요`;
    document.title = `${d.title || '새 데모'} · 데모 데스크`;

    // 오류 / 멈춤
    const stopped = d.status === 'stopped';
    const failed = d.status === 'failed';
    $('#bErr').hidden = !(stopped || failed);
    $('#bStop').hidden = d.status !== 'building';
    $('#bSub').hidden = d.status !== 'building';
    if (stopped || failed) {
      $('#bErrTitle').textContent = stopped ? '멈췄어요' : '만들다가 멈췄어요';
      $('#bErrMsg').textContent = stopped ? '이어서 다시 하면 그리던 화면부터 계속해요' : d.error || '알 수 없는 오류';
    }

    // 진행 막대
    const p = d.progress || { done: 0, total: 0 };
    const pct = d.stage === 'plan' || d.stage === 'target' ? 6
      : d.stage === 'screens' ? 10 + (p.total ? (p.done / p.total) * 70 : 0)
      : d.stage === 'check' ? 85 : d.stage === 'deploy' ? 95 : 100;
    $('#pBar').style.width = `${pct}%`;
    const label = { plan: '요청 읽는 중', target: '고칠 화면 고르는 중', screens: fixing ? '화면 고치는 중' : '화면 그리는 중', check: '스스로 확인하는 중', deploy: 'Vercel에 배포하는 중' }[d.stage] || '';
    $('#pLabel').textContent = label;
    $('#pCount').textContent = d.stage === 'screens' && p.total ? `${p.done} / ${p.total}` : '';

    // 단계
    const fileLine = d.files.total ? [d.files.pdf && `문서 ${d.files.pdf}개`, d.files.image && `시안 ${d.files.image}장`].filter(Boolean).join(', ') : '첨부 자료 없음';
    const plan = d.plan;
    const cur = d.current?.screen ? `#${d.current.screen} ${d.current.title}` : '';
    const steps = rolling
      ? [{ t: '이전 판 불러오기', s: '' }, { t: 'Vercel에 배포', s: host(d.url) }]
      : [
          { t: fixing ? '고칠 곳 읽기' : '요청 읽기', s: fixing ? d.fixNote : fileLine },
          { t: fixing ? '고칠 화면 정하기' : '장면과 등장인물 정하기', s: plan ? (fixing ? `${p.total || '…'}개 화면` : `장면 ${plan.scenes.length}개 · 등장인물 ${plan.personas.length}명 · 화면 ${plan.screens.length}개`) : '' },
          { t: fixing ? '화면 고치기' : '화면 그리기', s: d.stage === 'screens' ? cur : plan && ['check', 'deploy'].includes(d.stage) ? `화면 ${plan.screens.length}개` : '' },
          { t: '스스로 확인하기', s: '화면끼리 숫자 맞추기, 스크립트 문법, 화면 이동 버튼' },
          { t: 'Vercel에 배포', s: d.project ? `${d.project}.vercel.app` : d.slug ? `${d.slug}.vercel.app` : '' },
        ];
    const halted = d.status !== 'building';
    const active = rolling ? 1 : { target: 0, plan: 0, screens: 2, check: 3, deploy: 4 }[d.stage] ?? 0;
    $('#steps').replaceChildren(...steps.map((s, i) => {
      const state = i < active ? 'done' : i === active ? 'now' : 'wait';
      return el('li', { class: `step ${state}` },
        el('span', { class: 'ic' }, state === 'done' ? '✓' : halted && state === 'now' ? '!' : String(i + 1)),
        el('div', {}, el('div', { class: 't' }, s.t), s.s ? el('div', { class: 's' }, s.s) : null));
    }));

    // 미리보기: 그린 화면이 생기면 실제 화면을 보여 줍니다.
    const drawn = plan?.screens.filter((s) => s.drawn) || [];
    if (drawn.length) {
      const focus = d.current?.screen && plan.screens.find((s) => s.id === d.current.screen && s.drawn) ? d.current.screen
        : (d.current?.batch || []).map((x) => plan.screens.find((s) => s.id === x)).filter((s) => s?.drawn).at(-1)?.id || drawn.at(-1).id;
      const key = `${p.done}-${drawn.length}-${focus}-${d.stage}`;
      if (key !== lastPreviewKey) {
        lastPreviewKey = key;
        $('#pvEmpty').hidden = true;
        const f = $('#pvFrame');
        f.hidden = false;
        f.src = `/api/preview?id=${d.id}&k=${encodeURIComponent(key)}#${focus}`;
      }
    } else {
      $('#pvEmptyText').textContent = d.stage === 'plan' ? '요청을 읽고 장면과 등장인물을 정하고 있어요' : '첫 화면을 그리고 있어요';
    }
  };

  const box = $('.preview');
  const fitPreview = () => {
    const f = $('#pvFrame');
    const scale = Math.min(1, box.clientWidth / 1440);
    f.style.transform = `scale(${scale})`;
    f.style.width = '1440px';
    f.style.height = `${box.clientHeight / scale}px`;
  };
  new ResizeObserver(fitPreview).observe(box);
  draw(demo);
  $('#bStop').addEventListener('click', async () => {
    if (!confirm('만들기를 멈출까요? 그린 화면은 남고, 나중에 이어서 할 수 있어요')) return;
    await api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'stop' } });
    tick();
  });
  $('#bRetry').addEventListener('click', async (e) => {
    e.target.disabled = true;
    try {
      await api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'retry' } });
      tick();
    } catch (x) { toast(x.message); }
    e.target.disabled = false;
  });

  async function tick() {
    try {
      const { demo: d } = await api(`/api/demo?id=${demo.id}`);
      if (d.status === 'done') {
        clearInterval(pollTimer);
        toast('배포했어요');
        return renderDone(d);
      }
      draw(d);
    } catch {}
  }
  pollTimer = setInterval(tick, 3000);
}

/* ---------- 3 · 배포 완료 ---------- */
function renderDone(demo) {
  mount('done', 'done');
  document.title = `${demo.title} · 데모 데스크`;
  $('#dTitle').textContent = `${demo.title} 데모를 ${demo.versions.length > 1 ? '다시 ' : ''}배포했어요`;
  $('#dUrl').textContent = host(demo.url);
  $('#dOpen').href = demo.url;
  const plan = demo.plan;
  $('#dMeta').textContent = plan ? `장면 ${plan.scenes.length} · 등장인물 ${plan.personas.length} · 화면 ${plan.screens.length}` : '';
  $('#dCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(demo.url); toast('링크를 복사했어요'); }
    catch { toast(demo.url); }
  });

  // 실제 배포된 데모를 줄여서 보여 줍니다.
  const fig = $('#dPreview');
  const frame = $('#dFrame');
  frame.src = demo.url;
  fig.append(el('a', { href: demo.url, target: '_blank', rel: 'noopener', 'aria-label': '새 탭에서 데모 열기' }));
  const fit = () => {
    const s = fig.clientWidth / 1440;
    frame.style.transform = `scale(${s})`;
    frame.style.height = `${fig.clientHeight / s}px`;
  };
  fit();
  new ResizeObserver(fit).observe(fig);

  // 화면 번호
  if (plan) $('#dScreens').replaceChildren(...plan.screens.map((s) => el('li', {}, el('b', {}, `#${s.id}`), s.title)));

  // 확인한 것
  $('#dChecks').replaceChildren(...(demo.checks.length ? demo.checks : [{ ok: true, text: '배포 기록에 확인 결과가 없어요' }])
    .map((c) => el('li', { class: c.ok ? '' : 'no' }, c.text)));
  if (demo.newValues.length) {
    $('#dNew').hidden = false;
    const btn = $('#dNewToggle');
    btn.textContent = `시안에 없어 새로 만든 값 ${demo.newValues.length}개 보기`;
    $('#dNewList').replaceChildren(...demo.newValues.map((v) => el('li', {}, `#${v.screen} · ${v.value}`)));
    btn.addEventListener('click', () => {
      const list = $('#dNewList');
      list.hidden = !list.hidden;
      btn.textContent = `시안에 없어 새로 만든 값 ${demo.newValues.length}개 ${list.hidden ? '보기' : '접기'}`;
    });
  }

  // 판 이력
  $('#dVersions').replaceChildren(...[...demo.versions].reverse().map((v) => el('div', { class: 'ver' },
    el('b', {}, `v${v.n}`),
    el('span', { title: v.note }, v.note),
    v.n === demo.currentVersion
      ? el('span', { class: 'pill ok', style: 'flex:none' }, '지금 링크')
      : el('button', {
          type: 'button', class: 'btn outline',
          onclick: async () => {
            if (!confirm(`v${v.n}로 되돌려 같은 주소에 다시 배포할까요?`)) return;
            try {
              await api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'rollback', n: v.n } });
              renderDemo(demo.id);
            } catch (x) { toast(x.message); }
          },
        }, '되돌리기'))));

  // 고쳐서 다시 배포
  $('#fixForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#fixErr');
    err.hidden = true;
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'fix', text: $('#fix').value } });
      renderDemo(demo.id);
    } catch (x) {
      err.textContent = x.message;
      err.hidden = false;
      btn.disabled = false;
    }
  });
}

route();
