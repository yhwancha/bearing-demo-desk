// 만들어진 데모의 틀: 위 흐름 바(장면·이전/다음·등장인물) + 왼쪽 휴대폰/PC 화면 + 오른쪽 화면 설명.
// Claude 는 화면 안쪽 조각만 그리고, 이 파일이 한 장짜리 index.html 로 묶습니다.

export const SHELL_GUIDE = `
## 화면 조각 규칙
- 출력은 휴대폰 또는 PC 화면 "안쪽"만이다. <html>, <head>, <body>, 휴대폰 테두리, 상태 표시줄, 화면 설명 패널은 틀이 그려 주니 만들지 않는다.
- 휴대폰(phone): 폭 390px, 높이 780px 틀 안에서 세로로 스크롤된다. 맨 위에 앱 머리(제목·뒤로가기 등), 맨 아래 큰 주 버튼이 흔하다.
- PC(pc): 폭 약 1100px, 높이 680px 영역. 업무 앱이면 <div class="pc"><nav class="app-nav">…</nav><main class="pc-main">…</main></div> 구조로 왼쪽 메뉴를 둔다.
- 틀이 미리 주는 클래스 (가능하면 이것만으로 그린다):
  레이아웃 .pc .app-nav(안에 <a class="on">현재 메뉴</a>) .pc-main .ph-head .ph-body .ph-foot .row .col .grid2 .grid3 .gap8 .gap16 .sp(빈칸 늘리기)
  글자 .h1 .h2 .h3 .muted .small .num(숫자 정렬)
  부품 .card .btn .btn.primary .btn.ghost .btn.danger .btn.lg .badge .badge.ok .badge.warn .badge.bad .badge.info
       .field(<label class="field"><span>이름</span><input></label>) .seg(<div class="seg"><button class="on">출석</button>…</div>)
       .tbl(<table class="tbl">) .list(<ul class="list"><li>…</li></ul>) .kpi(<div class="kpi"><span>라벨</span><b>값</b></div>) .tabs(<div class="tabs"><button class="on">…</button></div>) .note(안내 상자) .divider
  색 변수 var(--accent) var(--accent-soft) var(--nav) var(--ink) var(--muted) var(--line) var(--soft) var(--ok) var(--warn) var(--bad)
- 따로 스타일이 필요하면 <style> 를 넣되 모든 선택자를 이 화면 id 로 시작한다. 예: #s3 .slot{…}
- 동작은 <script> 하나에 일반 자바스크립트로 쓴다. 페이지가 열릴 때 한 번 실행되고 다음 변수를 쓸 수 있다:
  root (이 화면의 요소. 항상 root.querySelector 로 찾는다), go('s4') (다른 화면으로 이동), toast('저장했어요') (아래 알림), state (모든 화면이 함께 쓰는 객체. 앞 화면에서 넣은 값을 뒤 화면에서 읽을 수 있다), onShow(fn) (이 화면이 보일 때마다 fn 실행)
  외부 라이브러리, fetch, localStorage, alert, document 전체 선택자는 쓰지 않는다.
- 다른 화면으로 가는 링크는 <a href="#s4"> 또는 data-go="s4".
- 눌러 보면 실제로 바뀌어야 한다: 버튼 상태, 계산되는 금액, 추가되는 줄, 저장 알림. 보기만 하는 가짜 버튼은 최소로.
- 사람 이름·금액·날짜는 '함께 쓰는 값'을 그대로 쓴다. 이모지와 로렘 입숨은 쓰지 않는다. 아이콘이 필요하면 짧은 인라인 SVG(stroke).
- 너무 길게 쓰지 않는다. 화면 하나에 HTML+스크립트 합쳐 400줄 안쪽.
`;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 조각에서 <script> 를 떼어 냅니다.
export function splitScreen(html) {
  const scripts = [];
  const markup = html.replace(/<script\b[^>]*>([\s\S]*?)<\/script>/gi, (_, code) => {
    scripts.push(code);
    return '';
  });
  return { markup, script: scripts.join('\n;\n') };
}

// 정적 확인: 스크립트 문법, 화면 이동 링크, 금지된 외부 호출
export function staticChecks(plan, screens) {
  const ids = new Set(plan.screens.map((s) => s.id));
  const issues = [];
  let scriptOk = true;
  let linksOk = true;
  for (const s of plan.screens) {
    const html = screens[s.id]?.html || '';
    if (!html.trim()) {
      issues.push({ screen: s.id, problem: '화면이 비었어요' });
      continue;
    }
    const { script } = splitScreen(html);
    try {
      // 실행하지 않고 문법만 확인합니다.
      new Function('root', 'go', 'toast', 'state', 'onShow', script);
    } catch (e) {
      scriptOk = false;
      issues.push({ screen: s.id, problem: `스크립트 문법 오류: ${e.message}`, instruction: `스크립트 문법 오류를 고쳐: ${e.message}` });
    }
    const targets = [...html.matchAll(/(?:href="#|data-go="|go\(['"])(s\d+)/g)].map((m) => m[1]);
    const bad = targets.filter((t) => !ids.has(t));
    if (bad.length) {
      linksOk = false;
      issues.push({ screen: s.id, problem: `없는 화면으로 가는 링크: ${[...new Set(bad)].join(', ')}`, instruction: `없는 화면(${[...new Set(bad)].join(', ')})으로 가는 링크를 있는 화면으로 바꾸거나 지워` });
    }
    if (/<script[^>]+src=|<iframe|fetch\(|localStorage/i.test(html)) {
      issues.push({ screen: s.id, problem: '외부 호출이나 저장소를 써요', instruction: '외부 스크립트, iframe, fetch, localStorage 를 쓰지 말고 같은 동작을 화면 안에서 처리해' });
    }
  }
  return {
    issues,
    checks: [
      { ok: scriptOk, text: scriptOk ? '화면마다 스크립트 문법 오류 없음' : '스크립트 문법 오류가 있어요' },
      { ok: linksOk, text: linksOk ? '화면 이동 버튼이 모두 있는 화면으로 가요' : '없는 화면으로 가는 링크가 있어요' },
      { ok: true, text: `#s1~#s${plan.screens.length} 주소로 바로 열려요` },
    ],
  };
}

export function buildDemoHtml(plan, screens) {
  const accent = /^#[0-9a-f]{6}$/i.test(plan.look?.accent || '') ? plan.look.accent : '#2457D6';
  const nav = /^#[0-9a-f]{6}$/i.test(plan.look?.nav || '') ? plan.look.nav : '#16325C';
  const scenes = plan.scenes || [];
  const personas = plan.personas || [];
  const meta = plan.screens.map((s) => ({
    id: s.id,
    scene: s.scene,
    persona: s.persona,
    device: s.device === 'phone' ? 'phone' : 'pc',
    title: s.title,
    desc: s.desc,
    tryIt: s.tryIt,
    points: s.points || [],
  }));

  const sections = [];
  const scripts = [];
  for (const s of meta) {
    const html = screens[s.id]?.html || `<div class="ph-body"><p class="muted">아직 그리는 중인 화면이에요</p></div>`;
    const { markup, script } = splitScreen(html);
    sections.push(`<section class="scr" id="${s.id}" data-device="${s.device}" hidden>\n${markup}\n</section>`);
    if (script.trim()) {
      scripts.push(`try{(function(root,go,toast,state,onShow){\n${script}\n})(document.getElementById(${JSON.stringify(s.id)}),go,toast,state,function(fn){(showHooks[${JSON.stringify(s.id)}]||=[]).push(fn)});}catch(e){console.error(${JSON.stringify(s.id)},e)}`);
    }
  }

  return `<!DOCTYPE html>
<html lang="ko"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(plan.title)} 데모</title>
<meta name="description" content="${esc(plan.summary)}">
<meta name="robots" content="noindex,nofollow">
<meta property="og:title" content="${esc(plan.title)} 데모">
<meta property="og:description" content="${esc(plan.summary)}">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>
:root{color-scheme:light;--bg:#F3F5FA;--panel:#fff;--ink:#121A27;--muted:#5B6577;--line:#E1E6EF;--accent:${accent};--accent-soft:color-mix(in srgb,var(--accent) 10%,#fff);--nav:${nav};--soft:#F3F5F8;--ok:#127A4B;--warn:#9A5F06;--bad:#B83A26;--f:'Pretendard Variable',Pretendard,-apple-system,BlinkMacSystemFont,system-ui,sans-serif}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 var(--f);word-break:keep-all;overflow-wrap:break-word;-webkit-font-smoothing:antialiased}
button,input,select,textarea{font:inherit;color:inherit}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.top{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.94);backdrop-filter:blur(14px);border-bottom:1px solid var(--line);padding:12px max(16px,2vw)}
.r1{display:flex;align-items:center;gap:10px 16px;flex-wrap:wrap}
.brand{font-weight:800;font-size:17px;display:flex;align-items:center;gap:8px}
.brand i{width:22px;height:22px;border-radius:7px;background:var(--accent)}
.acts{display:flex;gap:2px;background:var(--bg);border-radius:999px;padding:3px;flex-wrap:wrap}
.acts button{border:0;background:transparent;color:var(--muted);border-radius:999px;padding:6px 14px;font-size:14px;cursor:pointer}
.acts button[aria-selected=true]{background:#fff;color:var(--ink);font-weight:700;box-shadow:0 1px 4px rgba(16,24,40,.1)}
.pager{margin-left:auto;display:flex;gap:6px;align-items:center}
.pager button{border:1px solid var(--line);background:#fff;border-radius:999px;padding:7px 16px;cursor:pointer;font-size:14px}
.pager button:disabled{opacity:.4;cursor:default}
.pager #next{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700}
.pager #reset{border-color:transparent;background:transparent;color:var(--muted)}
.count{font-size:14px;color:var(--muted);min-width:52px;text-align:center;font-variant-numeric:tabular-nums}.count b{color:var(--ink)}
.cast{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
.who{border:1px solid var(--line);border-radius:12px;padding:6px 12px;background:#fff;font-size:13px;cursor:pointer;text-align:left}
.who[aria-pressed=true]{border-color:var(--accent);background:var(--accent-soft);font-weight:700}
.who small{color:var(--muted);font-weight:400}
.stage{display:flex;flex-wrap:wrap;gap:24px;padding:24px max(16px,2vw) 48px;max-width:1600px;margin:0 auto;align-items:flex-start}
.left{flex:1.8 1 620px;background:#EEF2F9;border-radius:24px;padding:28px;display:flex;justify-content:center;overflow:auto}
.side{flex:1 1 300px;background:#fff;border:1px solid var(--line);border-radius:24px;padding:24px;display:flex;flex-direction:column;gap:12px;position:sticky;top:120px}
.side .lbl{font-size:12px;color:var(--muted)}
.side h1{margin:0;font-size:24px;line-height:1.35;letter-spacing:-.02em}
.side .try{background:var(--accent-soft);border-radius:12px;padding:12px 14px;font-size:14px;color:var(--ink)}
.side .try b{color:var(--accent)}
.side ul{margin:0;padding-left:18px;font-size:14px;color:var(--muted);line-height:1.8}
.frame-phone{width:410px;height:800px;border-radius:52px;background:#18202B;padding:10px;flex:none;box-shadow:0 30px 60px -30px rgba(20,30,60,.5)}
.frame-phone .screen{height:100%;border-radius:42px;background:#fff;overflow:hidden;position:relative}
.frame-pc{width:1120px;max-width:none;flex:none;background:#fff;border-radius:14px;box-shadow:0 30px 60px -30px rgba(20,30,60,.45);overflow:hidden;border:1px solid var(--line)}
.frame-pc .bar{height:30px;background:#EEF1F6;display:flex;align-items:center;gap:6px;padding:0 12px}.frame-pc .bar i{width:10px;height:10px;border-radius:50%;background:#D5DAE3}
.frame-pc .screen{height:680px;overflow:auto;position:relative}
.scr{height:100%}
[hidden]{display:none!important}
.scr[data-device=phone]{display:flex;flex-direction:column;overflow:auto}
#toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%) translateY(20px);background:#18202B;color:#fff;padding:10px 18px;border-radius:999px;font-size:14px;opacity:0;transition:.25s;pointer-events:none;z-index:9}
#toast.on{opacity:1;transform:translateX(-50%)}
/* 화면 안 부품 */
.pc{display:flex;height:100%}
.app-nav{width:200px;flex:none;background:var(--nav);color:rgba(255,255,255,.75);padding:18px 10px;display:flex;flex-direction:column;gap:2px;font-size:14px}
.app-nav a{color:inherit;text-decoration:none;padding:9px 12px;border-radius:8px;display:block}
.app-nav a.on{background:rgba(255,255,255,.14);color:#fff;font-weight:700}
.pc-main{flex:1;padding:24px 28px;overflow:auto;display:flex;flex-direction:column;gap:16px}
.ph-head{padding:18px 18px 10px;display:flex;align-items:center;gap:10px;border-bottom:1px solid var(--line)}
.ph-body{flex:1;padding:16px 18px;display:flex;flex-direction:column;gap:12px;overflow:auto}
.ph-foot{padding:12px 18px 22px;border-top:1px solid var(--line);background:#fff}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.col{display:flex;flex-direction:column;gap:8px}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.gap8{gap:8px}.gap16{gap:16px}.sp{flex:1}
.h1{font-size:22px;font-weight:800;letter-spacing:-.02em;margin:0}.h2{font-size:18px;font-weight:700;margin:0}.h3{font-size:15px;font-weight:700;margin:0}
.muted{color:var(--muted)}.small{font-size:13px}.num{font-variant-numeric:tabular-nums}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px}
.btn{border:1px solid var(--line);background:#fff;border-radius:10px;padding:8px 14px;font-size:14px;font-weight:600;cursor:pointer;text-decoration:none;color:var(--ink);display:inline-flex;align-items:center;justify-content:center;gap:6px}
.btn.primary{background:var(--accent);border-color:var(--accent);color:#fff}.btn.ghost{border-color:transparent;background:transparent;color:var(--accent)}.btn.danger{color:var(--bad);border-color:color-mix(in srgb,var(--bad) 30%,#fff)}
.btn.lg{padding:13px 18px;font-size:16px;border-radius:12px;width:100%}
.badge{display:inline-flex;align-items:center;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:700;background:var(--soft);color:var(--muted)}
.badge.ok{background:#E2F3E9;color:var(--ok)}.badge.warn{background:#FFF2D6;color:var(--warn)}.badge.bad{background:#FBE7E2;color:var(--bad)}.badge.info{background:var(--accent-soft);color:var(--accent)}
.field{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--muted)}
.field input,.field select,.field textarea{border:1px solid var(--line);border-radius:10px;padding:9px 12px;font-size:15px;color:var(--ink);background:#fff}
.seg{display:flex;gap:4px;background:var(--soft);border-radius:10px;padding:3px}
.seg button{flex:1;border:0;background:transparent;border-radius:8px;padding:7px 0;font-size:13px;cursor:pointer;color:var(--muted)}
.seg button.on{background:#fff;color:var(--ink);font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.08)}
.tbl{width:100%;border-collapse:collapse;font-size:14px}.tbl th{text-align:left;font-size:12px;color:var(--muted);font-weight:600;padding:8px 10px;background:var(--soft)}.tbl td{padding:10px;border-top:1px solid var(--line)}
.list{list-style:none;margin:0;padding:0}.list li{padding:12px 0;border-top:1px solid var(--line)}.list li:first-child{border-top:0}
.kpi{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:2px}.kpi span{font-size:13px;color:var(--muted)}.kpi b{font-size:22px;font-variant-numeric:tabular-nums}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line)}.tabs button{border:0;background:none;padding:10px 12px;font-size:14px;color:var(--muted);cursor:pointer;border-bottom:2px solid transparent}.tabs button.on{color:var(--ink);font-weight:700;border-color:var(--accent)}
.note{background:var(--accent-soft);border-radius:12px;padding:12px 14px;font-size:14px}
.divider{height:1px;background:var(--line);margin:4px 0}
@media (max-width:760px){.left{padding:12px;justify-content:flex-start}.side{position:static}.pager{margin-left:0}}
</style>
</head>
<body>
<header class="top">
  <div class="r1">
    <div class="brand"><i></i>${esc(plan.title)}</div>
    <div class="acts" role="tablist" aria-label="장면">${scenes.map((c) => `<button role="tab" data-scene="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>
    <div class="pager"><button id="reset">처음부터</button><button id="prev">이전</button><span class="count"><b id="cur">1</b> / ${meta.length}</span><button id="next">다음</button></div>
  </div>
  <div class="cast">${personas.map((p) => `<button class="who" data-persona="${esc(p.id)}" aria-pressed="false"><b>${esc(p.name)}</b> <small>· ${esc(p.role)}</small></button>`).join('')}</div>
</header>
<div class="stage">
  <div class="left"><div id="frame"><div class="bar"><i></i><i></i><i></i></div><div class="screen" id="screen">
${sections.join('\n')}
  </div></div></div>
  <aside class="side" aria-live="polite">
    <div class="lbl" id="sLbl"></div>
    <h1 id="sTitle"></h1>
    <div id="sDesc"></div>
    <div class="try" id="sTry"></div>
    <div class="lbl" style="margin-top:6px;font-weight:700;color:var(--ink)">화면 설명</div>
    <ul id="sPoints"></ul>
  </aside>
</div>
<div id="toast" role="status"></div>
<script>
var META=${JSON.stringify(meta)};
var SCENES=${JSON.stringify(scenes.map((c) => ({ id: c.id, name: c.name })))};
var PEOPLE=${JSON.stringify(personas.map((p) => ({ id: p.id, name: p.name, role: p.role })))};
var state={};var showHooks={};var idx=0;
function $(q){return document.querySelector(q)}
function toast(t){var el=$('#toast');el.textContent=t;el.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(function(){el.classList.remove('on')},1800)}
function go(id){var i=META.findIndex(function(m){return m.id===id});if(i>=0)show(i,true)}
function show(i,push){
  idx=Math.max(0,Math.min(META.length-1,i));var m=META[idx];
  document.querySelectorAll('.scr').forEach(function(s){s.hidden=s.id!==m.id});
  var f=$('#frame');f.className=m.device==='phone'?'frame-phone':'frame-pc';
  $('#screen').scrollTop=0;var cur=document.getElementById(m.id);if(cur)cur.scrollTop=0;
  var sc=SCENES.find(function(c){return c.id===m.scene})||{};var pp=PEOPLE.find(function(p){return p.id===m.persona})||{};
  $('#sLbl').textContent=[sc.name,pp.role,m.device==='phone'?'휴대폰':'PC'].filter(Boolean).join(' · ');
  $('#sTitle').textContent=m.title;$('#sDesc').textContent=m.desc||'';
  $('#sTry').innerHTML=m.tryIt?'<b>직접 해 보기</b> · ':'';$('#sTry').append(m.tryIt||'');$('#sTry').hidden=!m.tryIt;
  var ul=$('#sPoints');ul.innerHTML='';(m.points||[]).forEach(function(p){var li=document.createElement('li');li.textContent=p;ul.appendChild(li)});
  document.querySelectorAll('[data-scene]').forEach(function(b){b.setAttribute('aria-selected',String(b.dataset.scene===m.scene))});
  document.querySelectorAll('[data-persona]').forEach(function(b){b.setAttribute('aria-pressed',String(b.dataset.persona===m.persona))});
  $('#cur').textContent=idx+1;$('#prev').disabled=idx===0;$('#next').disabled=idx===META.length-1;
  if(push&&location.hash!=='#'+m.id)history.replaceState(null,'','#'+m.id);
  (showHooks[m.id]||[]).forEach(function(fn){try{fn()}catch(e){console.error(e)}});
}
$('#prev').onclick=function(){show(idx-1,true)};$('#next').onclick=function(){show(idx+1,true)};$('#reset').onclick=function(){show(0,true)};
document.querySelectorAll('[data-scene]').forEach(function(b){b.onclick=function(){var i=META.findIndex(function(m){return m.scene===b.dataset.scene});if(i>=0)show(i,true)}});
document.querySelectorAll('[data-persona]').forEach(function(b){b.onclick=function(){var i=META.findIndex(function(m,k){return m.persona===b.dataset.persona&&k>idx});if(i<0)i=META.findIndex(function(m){return m.persona===b.dataset.persona});if(i>=0)show(i,true)}});
document.addEventListener('click',function(e){var a=e.target.closest('[data-go],a[href^="#s"]');if(!a)return;var id=a.dataset.go||a.getAttribute('href').slice(1);if(META.some(function(m){return m.id===id})){e.preventDefault();go(id)}});
window.addEventListener('hashchange',function(){go(location.hash.slice(1))});
${scripts.join('\n')}
var start=META.findIndex(function(m){return '#'+m.id===location.hash});show(start<0?0:start,false);
</script>
</body></html>`;
}
