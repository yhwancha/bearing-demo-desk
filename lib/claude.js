// Claude 호출: 흐름 설계 → 화면 그리기 → 스스로 확인 → 고칠 화면 고르기
import Anthropic from '@anthropic-ai/sdk';
import { SHELL_GUIDE } from './shell.js';
import { fakeAsk } from './fake-claude.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
let client;
const anthropic = () => (client ||= new Anthropic());

// 공통 호출. 거절되면 서버 쪽 대체 모델이 이어받고, pause_turn(웹 읽기 도중 멈춤)이면 이어서 돌립니다.
async function realAsk({ system, content, effort = 'medium', maxTokens = 32000, tools }) {
  const messages = [{ role: 'user', content }];
  for (let turn = 0; turn < 4; turn++) {
    const stream = anthropic().beta.messages.stream({
      model: MODEL,
      max_tokens: maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort },
      system,
      messages,
      ...(tools ? { tools } : {}),
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('Claude 가 이 요청을 처리하지 않았어요 (refusal)');
    if (msg.stop_reason === 'pause_turn') {
      messages.push({ role: 'assistant', content: msg.content });
      continue;
    }
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    if (msg.stop_reason === 'max_tokens') throw new Error('응답이 너무 길어 잘렸어요 (max_tokens)');
    return text;
  }
  throw new Error('응답이 끝나지 않았어요');
}

// 로컬 확인용: DESK_FAKE_CLAUDE=1 이면 키 없이 가짜 답을 씁니다 (운영에서는 무시). 확인 스크립트는 setAsk 로 바꿉니다.
const deployed = ['production', 'preview'].includes(process.env.VERCEL_ENV);
let ask = process.env.DESK_FAKE_CLAUDE === '1' && !deployed ? fakeAsk : realAsk;
export function setAsk(fn) {
  ask = fn || realAsk;
}

function tag(text, name) {
  const m = text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : null;
}

function json(text, name) {
  const raw = tag(text, name) ?? text;
  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error(`${name} JSON 을 읽지 못했어요`);
  }
}

// 첨부 자료를 Claude 입력 블록으로. 이미지와 PDF 는 Blob 공개 주소로 넘깁니다.
export function fileBlocks(files, only) {
  const blocks = [];
  files.forEach((f, i) => {
    const n = i + 1;
    if (only && !only.includes(n)) return;
    if (f.type === 'application/pdf') {
      blocks.push({ type: 'text', text: `[자료 ${n}] ${f.name}` });
      blocks.push({ type: 'document', source: { type: 'url', url: f.url }, title: f.name });
    } else if (f.type?.startsWith('image/')) {
      blocks.push({ type: 'text', text: `[자료 ${n}] ${f.name}` });
      blocks.push({ type: 'image', source: { type: 'url', url: f.url } });
    }
  });
  return blocks;
}

const VOICE = `모든 글은 한국어. 고객(발주처 담당자)이 읽어도 쉬운 말로 쓴다. 개발 용어, 영어 약어, 과장된 수식어를 쓰지 않는다.`;

// 1) 흐름 설계
export async function planDemo({ request, files }) {
  const hasUrl = /https?:\/\/\S+/.test(request);
  const system = `너는 외주 개발사 '베어링'의 제안 데모 설계자다. 고객의 요청과 자료를 읽고, 고객이 클릭해 볼 수 있는 데모의 흐름을 설계한다.
데모는 '장면(업무 흐름 묶음) → 등장인물(실제 쓰는 사람) → 화면' 구조다. 화면은 순서대로 넘겨 보는 이야기가 되어야 하고, 한 장면 안에서 앞 화면에서 만든 데이터가 다음 화면에 그대로 이어져야 한다.
- 화면은 6~12개. 요청에 꼭 필요한 업무만 고른다.
- 자료(시안·요청서)에 있는 이름·숫자·화면 이름을 그대로 쓴다. 없으면 그럴듯하게 새로 만들되, 화면마다 같은 값을 쓰도록 facts 에 적어 둔다.
- 휴대폰으로 쓰는 사람은 device "phone", 사무실 PC 업무는 "pc".
${VOICE}`;
  const content = [
    ...fileBlocks(files),
    {
      type: 'text',
      text: `요청:\n${request}\n\n${hasUrl ? '요청에 있는 링크는 web_fetch 로 읽어서 반영해.\n\n' : ''}아래 JSON 을 <plan></plan> 태그 안에만 출력해. 다른 말은 쓰지 마.
{
  "title": "데모 이름 (예: 학원 통합 관리)",
  "slug": "영문 소문자-하이픈, -demo 로 끝남 (예: academy-demo)",
  "summary": "데모가 보여 주는 흐름 한 문장",
  "look": { "accent": "#RRGGBB 주 버튼 색", "nav": "#RRGGBB 앱 왼쪽 메뉴 색", "font": "Pretendard" },
  "scenes": [{ "id": "c1", "name": "수업 기록 (매일)", "line": "이 장면에서 일어나는 일 한 문장" }],
  "personas": [{ "id": "p1", "name": "김서연", "role": "선생님", "line": "어떤 사람인지 한 줄" }],
  "facts": ["모든 화면이 함께 쓰는 값. 예: 박지안 · 반곡중3 영어 · 11월 수강료 300,000원"],
  "screens": [{
    "id": "s1", "scene": "c1", "persona": "p1", "device": "phone",
    "title": "화면 이름",
    "desc": "이 화면에서 누가 무엇을 하는지 한 문장",
    "tryIt": "직접 해 보기: 눌러 볼 것 한 문장",
    "points": ["화면 설명 2~4줄. 자료에 없는 기능이면 끝에 (시안에 없음)"],
    "refs": [1],
    "next": "s2"
  }]
}`,
    },
  ];
  const tools = hasUrl ? [{ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 3 }] : undefined;
  const text = await ask({ system, content, effort: 'high', maxTokens: 32000, tools });
  const plan = json(text, 'plan');
  plan.scenes = Array.isArray(plan.scenes) ? plan.scenes : [];
  plan.personas = Array.isArray(plan.personas) ? plan.personas : [];
  plan.facts = Array.isArray(plan.facts) ? plan.facts : [];
  plan.screens = (Array.isArray(plan.screens) ? plan.screens : []).slice(0, 12).map((s, i) => ({ ...s, id: `s${i + 1}` }));
  if (!plan.screens.length) throw new Error('화면을 하나도 정하지 못했어요');
  plan.slug = String(plan.slug || 'new-demo').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'new-demo';
  return plan;
}

function planBrief(plan) {
  const scene = Object.fromEntries(plan.scenes.map((c) => [c.id, c.name]));
  const who = Object.fromEntries(plan.personas.map((p) => [p.id, `${p.name} · ${p.role}`]));
  return plan.screens
    .map((s) => `#${s.id} [${scene[s.scene] || ''} · ${who[s.persona] || ''} · ${s.device}] ${s.title} — ${s.desc}`)
    .join('\n');
}

// 2) 화면 하나 그리기 (새로 그리기 / 고치기)
export async function drawScreen({ plan, screen, files, previous, instruction }) {
  const system = `너는 제안 데모의 화면을 그리는 디자이너 겸 프론트엔드 개발자다. 실제 업무 앱처럼 보이고 눌러지는 화면 한 장을 HTML 조각으로 만든다.
${SHELL_GUIDE}
${VOICE}`;
  const refs = (screen.refs || []).filter((n) => Number.isInteger(n)).slice(0, 4);
  const content = [
    ...fileBlocks(files, refs),
    {
      type: 'text',
      text: `데모: ${plan.title} — ${plan.summary}
주 색: ${plan.look?.accent || '#2457D6'} / 메뉴 색: ${plan.look?.nav || '#16325C'}

함께 쓰는 값 (모든 화면에서 똑같이):
${(plan.facts || []).map((f) => `- ${f}`).join('\n')}

전체 화면:
${planBrief(plan)}

이번에 그릴 화면: #${screen.id} (${screen.device === 'phone' ? '휴대폰' : 'PC'})
${JSON.stringify(screen, null, 2)}
${refs.length ? `\n위 자료 ${refs.join(', ')}번이 이 화면과 관련된 시안/자료다. 이름·숫자·배치를 따른다.` : ''}
${previous ? `\n지금 화면 HTML:\n<current>\n${previous}\n</current>\n\n고칠 내용: ${instruction}\n고칠 내용만 바꾸고 나머지는 그대로 둔다.` : ''}
${!previous && instruction ? `\n주의: ${instruction}` : ''}

출력 형식 (이 두 태그만):
<screen>
화면 HTML 조각 (필요하면 <style> 과 <script> 포함)
</screen>
<newvalues>["자료에 없어 새로 만든 값을 짧게. 없으면 빈 배열"]</newvalues>`,
    },
  ];
  const text = await ask({ system, content, effort: 'medium', maxTokens: 48000 });
  const html = tag(text, 'screen');
  if (!html) throw new Error(`#${screen.id} 화면 HTML 이 비었어요`);
  let newValues = [];
  try { newValues = JSON.parse(tag(text, 'newvalues') || '[]'); } catch {}
  return { html, newValues: Array.isArray(newValues) ? newValues.map(String).slice(0, 10) : [] };
}

// 3) 스스로 확인하기: 화면끼리 숫자·이름이 맞는지
export async function reviewDemo({ plan, screens }) {
  const strip = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/\s+/g, ' ');
  const body = plan.screens.map((s) => `<s id="${s.id}" title="${s.title}">\n${strip(screens[s.id]?.html || '')}\n</s>`).join('\n');
  const system = `너는 제안 데모 검수자다. 고객이 데모를 넘겨 보다가 "어? 아까랑 숫자가 다르네" 하고 신뢰를 잃는 곳을 찾는다.
확인할 것: 화면끼리 같은 사람·금액·날짜·건수가 같은지, 합계와 계산이 맞는지, 함께 쓰는 값(facts)과 다른 곳이 있는지, 화면 설명과 내용이 맞는지.
실제로 틀린 것만 고친다. 취향이나 문구 다듬기는 고치지 않는다. ${VOICE}`;
  const text = await ask({
    system,
    effort: 'medium',
    maxTokens: 16000,
    content: [{
      type: 'text',
      text: `함께 쓰는 값:\n${(plan.facts || []).join('\n')}\n\n화면 설명:\n${planBrief(plan)}\n\n화면들:\n${body}\n\n<review></review> 태그 안에 JSON 만:
{"fixes":[{"screen":"s8","problem":"무엇이 어떻게 다른지","instruction":"어떻게 고칠지"}],"summary":"확인 결과 한 문장"}
fixes 는 많아야 3개. 틀린 곳이 없으면 빈 배열.`,
    }],
  });
  const r = json(text, 'review');
  const ids = new Set(plan.screens.map((s) => s.id));
  return {
    fixes: (r.fixes || []).filter((f) => ids.has(f.screen)).slice(0, 3),
    summary: String(r.summary || ''),
  };
}

// 고쳐 달라는 말에서 고칠 화면 고르기 (#s7 처럼 번호가 없을 때)
export async function pickTargets({ plan, text }) {
  const out = await ask({
    system: `제안 데모 수정 요청을 읽고 어느 화면을 고쳐야 하는지 고른다. ${VOICE}`,
    effort: 'low',
    maxTokens: 4000,
    content: [{
      type: 'text',
      text: `화면:\n${planBrief(plan)}\n\n수정 요청: ${text}\n\n<targets></targets> 안에 JSON 만: {"targets":[{"screen":"s3","instruction":"이 화면에서 할 일"}]} (많아야 6개)`,
    }],
  });
  const ids = new Set(plan.screens.map((s) => s.id));
  return (json(out, 'targets').targets || []).filter((t) => ids.has(t.screen)).slice(0, 6);
}
