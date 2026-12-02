import { upload } from 'https://esm.sh/@vercel/blob@2.9.0/client';

const app = document.getElementById('app');
const $ = (q, el = document) => el.querySelector(q);
let pollTimer = null;
let wasAuthed = false; // 한 번이라도 들어왔으면, 그 뒤 401 은 "로그인이 풀렸어요"로 안내합니다.
// 첨부 자료: 다 올라가면 {name,url,type,size}, 올리는 중이면 loading:true, 못 올렸으면 failed:true (file 로 다시 올림)
let files = [];

const FILE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const FILE_MAX = 30 * 1024 * 1024;
const FILE_COUNT = 60;

/* ---------- 공통 ---------- */
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.remove('on'), 2600);
}

// 로그인이 풀린 요청은 로그인 화면으로 보내고, 부른 곳은 이 오류(auth)를 보고 아무것도 하지 않습니다.
class AuthError extends Error {
  constructor() { super('로그인이 필요해요'); this.auth = true; }
}

async function api(path, opts = {}) {
  let res;
  try {
    res = await fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('서버에 닿지 않아요. 인터넷 연결을 확인해 주세요'), { network: true });
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/login')) {
    expire();
    throw new AuthError();
  }
  if (!res.ok) throw Object.assign(new Error(data.error || `요청이 실패했어요 (${res.status})`), { code: data.code, status: res.status });
  return data;
}

function expire() {
  renderLogin(wasAuthed);
}

function mount(id, view) {
  clearInterval(pollTimer);
  app.replaceChildren($(`#t-${id}`).content.cloneNode(true));
  document.body.classList.remove(...[...document.body.classList].filter((c) => c.startsWith('view-')));
  document.body.classList.add(`view-${view || id}`);
  document.querySelectorAll('[data-nav]').forEach((a) => {
    if (a.dataset.nav === view || a.dataset.nav === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  window.scrollTo(0, 0);
}

function oops(title, msg, retry) {
  mount('oops', 'oops');
  $('#oTitle').textContent = title;
  $('#oMsg').textContent = msg;
  $('#oRetry').hidden = !retry;
  if (retry) $('#oRetry').addEventListener('click', retry);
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

// 버튼을 누른 동안 막고 글자를 바꿨다가 돌려 놓습니다.
async function busy(btn, text, fn) {
  const was = btn.textContent;
  btn.disabled = true;
  btn.textContent = text;
  try { return await fn(); } finally {
    if (btn.isConnected) { btn.disabled = false; btn.textContent = was; }
  }
}

async function copy(url) {
  try { await navigator.clipboard.writeText(url); toast('링크를 복사했어요'); }
  catch { toast(url); }
}

// 크기가 바뀌면 fn 을 부릅니다. 화면을 옮겨 box 가 사라지면 스스로 멈춥니다.
function watchSize(box, fn) {
  const ro = new ResizeObserver(() => (box.isConnected ? fn() : ro.disconnect()));
  ro.observe(box);
  fn();
}

const host = (url) => (url || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  if (m < 60 * 24) return `${Math.round(m / 60)}시간 전`;
  return `${Math.round(m / 1440)}일 전`;
};
const mb = (n) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)}MB`;

/* ---------- 라우팅 ---------- */
function navigate(path) {
  history.pushState(null, '', path);
  route();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', route);

async function route() {
  clearInterval(pollTimer);
  let authed;
  try {
    ({ authed } = await api('/api/login'));
  } catch (x) {
    return oops('서버에 닿지 않아요', x.message, route);
  }
  document.body.classList.toggle('authless', !authed);
  if (!authed) return renderLogin(wasAuthed);
  wasAuthed = true;
  const path = location.pathname;
  const m = path.match(/^\/d\/([a-z0-9]+)/);
  if (m) return renderDemo(m[1]);
  if (path === '/demos') return renderList();
  if (path === '/html') return renderHtml();
  if (path === '/new') history.replaceState(null, '', '/'); // 예전 주소
  renderAsk();
}

/* ---------- 로그인 ---------- */
function renderLogin(expired = false) {
  mount('login');
  document.body.classList.add('authless');
  document.title = '데모 데스크';
  $('#loginNote').hidden = !expired;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#loginErr');
    err.hidden = true;
    try {
      await busy(e.submitter || $('#loginForm button'), '들어가는 중…', () =>
        api('/api/login', { method: 'POST', body: { password: e.target.password.value } }));
      route(); // 보던 주소 그대로 다시 엽니다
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

const removeBtn = (label, fn) => el('button', { type: 'button', class: 'x', 'aria-label': label, onclick: () => { fn(); drawChips(); } }, '×');

function drawChips() {
  const box = $('#fileChips');
  if (!box) return;
  box.replaceChildren();
  const ready = files.filter((f) => f.url);
  const loading = files.filter((f) => f.loading);
  const failed = files.filter((f) => f.failed);
  for (const f of ready.filter((x) => x.type === 'application/pdf')) {
    box.append(el('span', { class: 'chip' }, icon(ICON_FILE), el('span', { class: 'nm' }, f.name),
      removeBtn(`${f.name} 빼기`, () => { files = files.filter((x) => x !== f); })));
  }
  const imgs = ready.filter((f) => f.type.startsWith('image/'));
  if (imgs.length) {
    box.append(el('span', { class: 'chip', title: imgs.map((f) => f.name).join('\n') }, icon(ICON_IMG), `시안 ${imgs.length}장`,
      removeBtn('시안 모두 빼기', () => { files = files.filter((x) => !imgs.includes(x)); })));
  }
  if (loading.length) {
    box.append(el('span', { class: 'chip loading', role: 'status' }, el('span', { class: 'spin sm', 'aria-hidden': 'true' }), `올리는 중 ${loading.length}개…`));
  }
  for (const f of failed) {
    box.append(el('span', { class: 'chip bad', title: f.error },
      el('span', { class: 'nm' }, `${f.name} · 못 올림`),
      f.file ? el('button', { type: 'button', class: 'again', onclick: () => uploadOne(f) }, '다시') : null,
      removeBtn(`${f.name} 빼기`, () => { files = files.filter((x) => x !== f); })));
  }
}

async function uploadOne(slot) {
  Object.assign(slot, { loading: true, failed: false, error: null });
  drawChips();
  const f = slot.file;
  try {
    const blob = await upload(`inputs/${f.name}`, f, { access: 'public', handleUploadUrl: '/api/upload', contentType: f.type });
    Object.assign(slot, { url: blob.url, type: f.type, size: f.size, loading: false, file: null });
  } catch (e) {
    Object.assign(slot, { loading: false, failed: true, error: e.message });
    // 업로드 토큰은 로그인해야 받을 수 있어요. 로그인이 풀려서 실패했는지 확인합니다.
    const { authed } = await api('/api/login').catch(() => ({ authed: true }));
    if (!authed) return expire();
  }
  drawChips();
}

function addFiles(list) {
  const skipped = [];
  const room = FILE_COUNT - files.length;
  const picked = [];
  for (const f of list) {
    if (!FILE_TYPES.includes(f.type)) skipped.push(`${f.name}: PDF나 이미지만 올릴 수 있어요`);
    else if (f.size > FILE_MAX) skipped.push(`${f.name}: ${mb(f.size)}라서 너무 커요 (30MB까지)`);
    else if (picked.length >= room) skipped.push(`${f.name}: 자료는 ${FILE_COUNT}개까지 붙일 수 있어요`);
    else picked.push(f);
  }
  if (skipped.length) toast(skipped.length === 1 ? skipped[0] : `${skipped.length}개는 빼고 올려요. ${skipped[0]}`);
  const slots = picked.map((f) => ({ name: f.name, file: f }));
  files.push(...slots);
  slots.forEach(uploadOne);
}

function renderAsk() {
  mount('ask');
  document.title = '새 데모 · 데모 데스크';
  drawChips();
  const ta = $('#req');
  const saved = sessionStorage.getItem('dd-draft');
  if (saved) ta.value = saved;
  const keep = () => { try { sessionStorage.setItem('dd-draft', ta.value); } catch {} };
  ta.addEventListener('input', keep);
  $('#fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  document.querySelectorAll('[data-suggest]').forEach((b) => b.addEventListener('click', () => {
    ta.value = b.dataset.suggest;
    keep();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }));
  // 자료를 끌어다 놓아도 올라갑니다.
  const card = $('#askForm');
  card.addEventListener('dragover', (e) => { e.preventDefault(); card.classList.add('on'); });
  card.addEventListener('dragleave', (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove('on'); });
  card.addEventListener('drop', (e) => { e.preventDefault(); card.classList.remove('on'); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });

  card.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#askErr');
    const fail = (t) => { err.textContent = t; err.hidden = false; };
    err.hidden = true;
    if (!ta.value.trim()) { ta.focus(); return fail('만들 데모를 설명해 주세요'); }
    if (files.some((f) => f.loading)) return fail('자료를 올리는 중이에요. 다 올라가면 다시 눌러 주세요');
    if (files.some((f) => f.failed)) return fail('못 올린 자료가 있어요. 다시 올리거나 빼 주세요');
    try {
      const { id } = await busy($('#askSubmit'), '시작하는 중…', () => api('/api/demos', {
        method: 'POST',
        body: { request: ta.value, files: files.map(({ name, url, type, size }) => ({ name, url, type, size })) },
      }));
      files = [];
      try { sessionStorage.removeItem('dd-draft'); } catch {}
      navigate(`/d/${id}`);
    } catch (x) {
      if (!x.auth) fail(x.message);
    }
  });
  fitThumbs();
  loadCards($('#recentGrid'), 6, '아직 만든 데모가 없어요. 위에 설명을 적고 시작해 보세요');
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
    watchSize(box, fit);
  });
}

function demoCard(d) {
  const status = {
    done: el('span', { class: 'pill ok' }, '배포됨'),
    building: el('span', { class: 'pill run' }, '만드는 중'),
    failed: el('span', { class: 'pill bad' }, '오류로 멈춤'),
    stopped: el('span', { class: 'pill mute' }, '멈춤'),
  }[d.status];
  const thumb = d.status === 'building'
    ? el('div', { class: 'th wait' }, el('div', { class: 'bar indet' }, el('div')), '만드는 중')
    : el('div', { class: `th${d.status === 'done' ? '' : ' dim'}` }, el('div', { class: 'a' }, el('i')), el('div', { class: 'b' }, el('i'), el('i'), el('i'), el('i')));
  const sub = d.url ? `${host(d.url)}${d.screens ? ` · 화면 ${d.screens}` : ''}`
    : d.status === 'building' ? '아직 배포 전' : `${ago(d.createdAt)} · 아직 배포 전`;
  return el('a', { class: 'dcard', href: `/d/${d.id}`, 'data-link': true }, thumb,
    el('div', { class: 'meta' }, el('div', { class: 't' }, el('b', {}, d.title || '이름 없는 데모'), status), el('span', { class: 's' }, sub)));
}

const skeleton = (n) => Array.from({ length: n }, () => el('div', { class: 'dcard sk', 'aria-hidden': 'true' }, el('div', { class: 'th' }), el('div', { class: 'meta' }, el('i'), el('i'))));

async function loadCards(grid, limit, emptyText, emptyAction) {
  grid.setAttribute('aria-busy', 'true');
  grid.replaceChildren(...skeleton(limit > 6 ? 6 : 3));
  try {
    const { demos } = await api(`/api/demos?limit=${limit}`);
    $('#demoCount').textContent = demos.length && (demos.length < limit || limit >= 100) ? String(demos.length) : '';
    grid.replaceChildren(...(demos.length ? demos.map(demoCard) : [el('div', { class: 'empty' }, el('p', {}, emptyText), emptyAction || null)]));
  } catch (e) {
    if (e.auth) return;
    grid.replaceChildren(el('div', { class: 'empty bad' }, el('p', {}, `목록을 불러오지 못했어요. ${e.message}`),
      el('button', { type: 'button', class: 'btn outline', onclick: () => loadCards(grid, limit, emptyText, emptyAction) }, '다시 시도')));
  } finally {
    grid.removeAttribute('aria-busy');
  }
}

function renderList() {
  mount('demos');
  document.title = '내 데모 · 데모 데스크';
  loadCards($('#allGrid'), 100, '아직 만든 데모가 없어요', el('a', { class: 'btn primary', href: '/', 'data-link': true }, '첫 데모 만들기'));
}

/* ---------- HTML 올리기 ---------- */
const HTML_MAX = 30 * 1024 * 1024;
const HTML_INLINE_MAX = 4 * 1024 * 1024; // 이보다 크면 Blob 에 먼저 올리고 주소만 보냄 (Vercel 함수 요청 한도 4.5MB)

function renderHtml() {
  mount('html');
  document.title = 'HTML 올리기 · 데모 데스크';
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
    if (f.size > HTML_MAX) return fail(`HTML 파일은 30MB까지 올릴 수 있어요 (이 파일은 ${mb(f.size)})`);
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
      let body = { name: name.value.trim(), html: await file.text() };
      // 따옴표·줄바꿈이 많으면 보낼 때 커지므로 실제로 보내는 크기로 봅니다. 크면 Blob 을 거쳐 보냅니다.
      if (new Blob([JSON.stringify(body)]).size > HTML_INLINE_MAX) {
        btn.textContent = '파일 올리는 중…';
        const blob = await upload(`html/${body.name || 'page'}.html`, file, { access: 'public', handleUploadUrl: '/api/upload', contentType: 'text/html' });
        body = { name: body.name, blobUrl: blob.url };
        btn.textContent = '배포하는 중…';
      }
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
      $('#htmlCopy').onclick = () => copy(out.url);
      done.hidden = false;
    } catch (x) {
      if (!x.auth) fail(x.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '배포하기';
    }
  });
}

/* ---------- 데모 하나 ---------- */
async function renderDemo(id, opts = {}) {
  if (!opts.quiet) mount('loading', 'demo');
  let demo;
  try {
    ({ demo } = await api(`/api/demo?id=${id}`));
  } catch (e) {
    if (e.auth) return;
    if (e.status === 404) return oops('데모를 찾을 수 없어요', '주소가 맞는지 확인해 주세요. 지워졌거나 다른 데스크에서 만든 데모일 수 있어요');
    return oops('데모를 불러오지 못했어요', e.message, () => renderDemo(id));
  }
  if (demo.status === 'done') return renderDone(demo, opts.justDone);
  return renderBuild(demo);
}

/* ---------- 2 · 만드는 중 ---------- */
function renderBuild(demo) {
  mount('build', 'build');
  let lastPreviewKey = '';
  let misses = 0;
  const draw = (d) => {
    const fixing = d.mode === 'fix';
    const rolling = d.mode === 'rollback';
    const stopped = d.status === 'stopped';
    const failed = d.status === 'failed';
    const halted = stopped || failed;
    const name = d.title || '새';
    const doing = rolling ? '이전 판으로 되돌리기' : fixing ? '고치기' : '만들기';
    $('#bTitle').textContent = halted ? `${name} 데모 ${doing}가 멈췄어요`
      : rolling ? `${name} 데모를 이전 판으로 되돌리고 있어요`
      : fixing ? `${name} 데모를 고치고 있어요` : `${name} 데모를 만들고 있어요`;
    document.title = `${d.title || '새 데모'} · 데모 데스크`;

    // 오류 / 멈춤
    const banner = $('#bErr');
    banner.hidden = !halted;
    banner.classList.toggle('bad', failed);
    $('#bStop').hidden = d.status !== 'building';
    $('#bSub').hidden = d.status !== 'building';
    if (halted) {
      $('#bErrTitle').textContent = stopped ? '멈춰 두었어요' : `${rolling ? '되돌리다가' : fixing ? '고치다가' : '만들다가'} 오류가 났어요`;
      $('#bErrMsg').textContent = stopped
        ? '다시 하면 그리던 화면부터 이어서 해요. 이미 그린 화면은 그대로 남아 있어요'
        : `${(d.error || '알 수 없는 오류').replace(/[.。]\s*$/, '')}. 다시 하면 멈춘 단계부터 이어서 해요`;
      const keep = $('#bKeep');
      keep.hidden = !d.url;
      if (d.url) {
        keep.replaceChildren('지금 링크 ', el('a', { href: d.url, target: '_blank', rel: 'noopener' }, host(d.url)),
          d.currentVersion ? ` (v${d.currentVersion})` : '', '는 그대로 열려요');
      }
      // 고치기·되돌리기가 멈췄으면, 다시 하지 않고 지금 판으로 돌아가 다르게 고쳐 달라고 할 수 있어요.
      const back = $('#bBack');
      back.hidden = !(d.url && d.versions?.length);
      back.onclick = () => renderDone(d, false, true);
      $('#bRetry').textContent = d.mode === 'new' ? '이어서 다시 하기' : '같은 내용으로 다시 하기';
    }

    // 진행 막대
    const p = d.progress || { done: 0, total: 0 };
    const pct = rolling ? 60
      : d.stage === 'plan' || d.stage === 'target' ? 6
      : d.stage === 'screens' ? 10 + (p.total ? (p.done / p.total) * 70 : 0)
      : d.stage === 'check' ? 85 : d.stage === 'deploy' ? 95 : 100;
    $('#pBar').style.width = `${pct}%`;
    $('.bar', $('.steps-panel')).classList.toggle('halt', halted);
    const label = halted ? (stopped ? '멈춤' : '오류로 멈춤')
      : rolling ? '이전 판을 배포하는 중'
      : { plan: '요청 읽는 중', target: '고칠 화면 고르는 중', screens: fixing ? '화면 고치는 중' : '화면 그리는 중', check: '스스로 확인하는 중', deploy: 'Vercel에 배포하는 중' }[d.stage] || '준비 중';
    $('#pLabel').textContent = label;
    $('#pCount').textContent = p.total && ['screens', 'check', 'deploy'].includes(d.stage) && !rolling ? `화면 ${p.done} / ${p.total}` : '';

    // 단계
    const fileLine = d.files.total ? [d.files.pdf && `문서 ${d.files.pdf}개`, d.files.image && `시안 ${d.files.image}장`].filter(Boolean).join(', ') : '첨부 자료 없음';
    const plan = d.plan;
    const cur = d.current?.screen ? `#${d.current.screen} ${d.current.title}` : '';
    const drawLine = d.stage === 'screens'
      ? [p.total ? `${p.done} / ${p.total}장` : '', cur].filter(Boolean).join(' · ')
      : plan && ['check', 'deploy'].includes(d.stage) ? `화면 ${p.total || plan.screens.length}개` : '';
    const steps = rolling
      ? [{ t: '이전 판 불러오기', s: '' }, { t: 'Vercel에 같은 주소로 배포', s: host(d.url) }]
      : [
          { t: fixing ? '고칠 곳 읽기' : '요청 읽기', s: fixing ? d.fixNote : fileLine },
          { t: fixing ? '고칠 화면 정하기' : '장면과 등장인물 정하기', s: plan ? (fixing ? (d.stage === 'target' ? '' : `${p.total || '…'}개 화면`) : `장면 ${plan.scenes.length}개 · 등장인물 ${plan.personas.length}명 · 화면 ${plan.screens.length}개`) : '' },
          { t: fixing ? '화면 고치기' : '화면 그리기', s: drawLine },
          { t: '스스로 확인하기', s: '화면끼리 숫자 맞추기, 스크립트 문법, 화면 이동 버튼' },
          { t: 'Vercel에 배포', s: d.project ? `${d.project}.vercel.app` : d.slug ? `${d.slug}.vercel.app` : '' },
        ];
    const active = rolling ? 1 : { target: 1, plan: 1, screens: 2, check: 3, deploy: 4 }[d.stage] ?? 0;
    $('#steps').replaceChildren(...steps.map((s, i) => {
      const state = i < active ? 'done' : i === active ? (halted ? 'halt' : 'now') : 'wait';
      return el('li', { class: `step ${state}`, 'aria-current': state === 'now' ? 'step' : null },
        el('span', { class: 'ic' }, state === 'done' ? '✓' : state === 'halt' ? '!' : String(i + 1)),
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
      $('#pvEmpty').classList.toggle('halt', halted);
      $('#pvEmptyText').textContent = halted ? '아직 그린 화면이 없어요'
        : d.stage === 'plan' ? '요청을 읽고 장면과 등장인물을 정하고 있어요'
        : d.stage === 'target' ? '고칠 화면을 고르고 있어요' : '첫 화면을 그리고 있어요';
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
  watchSize(box, fitPreview);
  draw(demo);
  $('#bStop').addEventListener('click', async (e) => {
    if (!confirm('만들기를 멈출까요? 그린 화면은 남고, 나중에 이어서 할 수 있어요')) return;
    try {
      await busy(e.currentTarget, '멈추는 중…', () => api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'stop' } }));
      tick();
    } catch (x) { if (!x.auth) toast(x.message); }
  });
  $('#bRetry').addEventListener('click', async (e) => {
    try {
      await busy(e.currentTarget, '다시 시작하는 중…', () => api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'retry' } }));
      tick();
    } catch (x) { if (!x.auth) toast(x.message); }
  });

  async function tick() {
    try {
      const { demo: d } = await api(`/api/demo?id=${demo.id}`);
      misses = 0;
      $('#bNet').hidden = true;
      if (d.status === 'done') {
        clearInterval(pollTimer);
        return renderDone(d, true);
      }
      draw(d);
    } catch (x) {
      if (x.auth) return;
      // 한두 번은 조용히 넘기고, 계속 안 되면 알려 줍니다.
      if (++misses >= 3) $('#bNet').hidden = false;
    }
  }
  pollTimer = setInterval(tick, 3000);
}

/* ---------- 3 · 배포 완료 ---------- */
function renderDone(demo, justDone = false, halted = false) {
  mount('done', 'done');
  document.title = `${demo.title} · 데모 데스크`;
  const last = demo.versions.at(-1);
  const verb = demo.mode === 'rollback' ? '이전 판으로 되돌렸어요'
    : demo.mode === 'fix' ? '고쳐서 다시 배포했어요'
    : demo.versions.length > 1 ? '다시 배포했어요' : '배포했어요';
  $('#dTitle').textContent = halted ? `${demo.title} 데모` : `${demo.title} 데모를 ${verb}`;
  if (justDone) toast(demo.mode === 'new' ? '배포했어요' : '같은 주소에 다시 배포했어요');
  const note = $('#dNote');
  if (halted) {
    note.hidden = false;
    note.textContent = `${demo.mode === 'rollback' ? '되돌리기' : '고치기'}가 멈춰서 지금 링크는 v${demo.currentVersion} 그대로예요. 아래에서 다르게 고쳐 달라고 할 수 있어요`;
  } else if (demo.versions.length > 1 && last) {
    note.hidden = false;
    note.textContent = `v${last.n} · ${last.note}`;
  }
  $('#dUrl').textContent = host(demo.url);
  $('#dOpen').href = demo.url;
  const plan = demo.plan;
  $('#dMeta').textContent = plan ? `장면 ${plan.scenes.length} · 등장인물 ${plan.personas.length} · 화면 ${plan.screens.length}` : '';
  $('#dCopy').addEventListener('click', () => copy(demo.url));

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
  watchSize(fig, fit);

  // 화면 번호: 누르면 고칠 칸에 #s3 를 넣어 줍니다.
  const fix = $('#fix');
  if (plan) {
    $('#dScreens').replaceChildren(...plan.screens.map((s) => el('li', {},
      el('button', { type: 'button', class: 'linkish', title: '고칠 칸에 넣기', onclick: () => {
        fix.value = `#${s.id} ${fix.value.replace(/^#s\d+\s*/, '')}`;
        fix.focus();
      } }, `#${s.id}`), s.title)));
  } else {
    $('.screens-list').hidden = true;
  }

  // 확인한 것
  $('#dChecks').replaceChildren(...(demo.checks.length
    ? demo.checks.map((c) => el('li', { class: c.ok ? '' : 'no' }, c.text))
    : [el('li', { class: 'none' }, '이 판에는 확인 기록이 없어요')]));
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
    el('span', { title: v.note }, v.note, v.at ? el('small', {}, ago(v.at)) : null),
    v.n === demo.currentVersion
      ? el('span', { class: 'pill ok', style: 'flex:none' }, '지금 링크')
      : el('button', {
          type: 'button', class: 'btn outline',
          onclick: async (e) => {
            if (!confirm(`v${v.n}로 되돌려 같은 주소에 다시 배포할까요? 1분쯤 걸려요`)) return;
            try {
              await busy(e.currentTarget, '되돌리는 중…', () => api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'rollback', n: v.n } }));
              renderDemo(demo.id, { quiet: true });
            } catch (x) { if (!x.auth) toast(x.message); }
          },
        }, '되돌리기'))));

  // 고쳐서 다시 배포
  $('#fixForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#fixErr');
    err.hidden = true;
    if (!fix.value.trim()) { fix.focus(); return; }
    try {
      await busy(e.submitter || e.target.querySelector('button[type=submit]'), '보내는 중…', () =>
        api(`/api/demo?id=${demo.id}`, { method: 'POST', body: { action: 'fix', text: fix.value } }));
      renderDemo(demo.id, { quiet: true });
    } catch (x) {
      if (x.auth) return;
      err.textContent = x.message;
      err.hidden = false;
    }
  });
}

route();
