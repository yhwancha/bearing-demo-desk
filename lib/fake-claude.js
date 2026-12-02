// 로컬 확인용 가짜 Claude. 키 없이 단계 전환(그리기 → 확인 → 고치기 → 배포)을 돌려 볼 때 씁니다.
// DESK_FAKE_CLAUDE=1 (운영 아님) 이거나 확인 스크립트가 setAsk(fakeAsk) 로 끼웁니다.
// 요청 글에 들어 있는 태그 이름(<plan>, <screen>, <review>, <targets>)을 보고 알맞은 답을 돌려줍니다.

// 확인 스크립트가 바꿀 수 있는 설정
export const fake = {
  screens: 6,
  failScreen: {}, // { s2: 2 } → s2 를 2번 실패시킴
  reviewFixes: [{ screen: 's4', problem: '금액이 s2와 달라요', instruction: '금액을 300,000원으로 맞춰' }],
  brokenScript: null, // 's3' → s3 처음 그릴 때 스크립트 문법 오류를 넣음
  delayMs: 0,
  calls: [],
};

const textOf = (content) => content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');

export async function fakeAsk({ system, content }) {
  const text = textOf(content);
  if (fake.delayMs) await new Promise((r) => setTimeout(r, fake.delayMs));

  if (text.includes('<plan></plan>')) {
    fake.calls.push('plan');
    const n = fake.screens;
    const screens = Array.from({ length: n }, (_, i) => ({
      id: `s${i + 1}`,
      scene: i < n / 2 ? 'c1' : 'c2',
      persona: i % 2 ? 'p2' : 'p1',
      device: i % 2 ? 'pc' : 'phone',
      title: `화면 ${i + 1}`,
      desc: `가짜 화면 ${i + 1}`,
      tryIt: '다음 버튼을 눌러 보세요',
      points: ['가짜 설명'],
      refs: [],
      next: i + 1 < n ? `s${i + 2}` : null,
    }));
    const plan = {
      title: '가짜 학원 관리',
      slug: 'Fake Academy Demo!!',
      summary: '확인용 가짜 데모',
      look: { accent: '#2457D6', nav: '#16325C', font: 'Pretendard' },
      scenes: [{ id: 'c1', name: '수업', line: '수업' }, { id: 'c2', name: '수납', line: '수납' }],
      personas: [{ id: 'p1', name: '김서연', role: '선생님', line: '' }, { id: 'p2', name: '박원장', role: '원장', line: '' }],
      facts: ['박지안 · 11월 수강료 300,000원'],
      screens,
    };
    return `생각 정리…\n<plan>\n\`\`\`json\n${JSON.stringify(plan)}\n\`\`\`\n</plan>`;
  }

  if (text.includes('<screen>')) {
    const sid = (text.match(/이번에 그릴 화면: #(s\d+)/) || [])[1];
    const editing = text.includes('<current>');
    fake.calls.push(`${editing ? 'edit' : 'draw'}:${sid}`);
    if (fake.failScreen[sid] > 0) {
      fake.failScreen[sid]--;
      throw new Error(`가짜 실패 ${sid}`);
    }
    const n = Number(sid.slice(1));
    const next = `s${n + 1}`;
    const broken = !editing && fake.brokenScript === sid;
    const script = broken ? 'root.querySelector(".x").onclick = function( {' : "onShow(function(){ state.seen = (state.seen||0)+1 });";
    const html = `<div class="ph-body"><h1 class="h1">화면 ${n}${editing ? ' (고침)' : ''}</h1><p>박지안 · 300,000원</p>${n < fake.screens ? `<a class="btn primary" href="#${next}">다음</a>` : ''}</div><script>${script}</script>`;
    return `<screen>\n${html}\n</screen>\n<newvalues>["가짜 값 ${n}"]</newvalues>`;
  }

  if (text.includes('<review></review>')) {
    fake.calls.push('review');
    return `<review>${JSON.stringify({ fixes: fake.reviewFixes, summary: '가짜 검수' })}</review>`;
  }

  if (text.includes('<targets></targets>')) {
    fake.calls.push('targets');
    const want = /버튼|색/.test(text) ? [{ screen: 's2', instruction: '버튼 색을 바꿔' }] : [];
    return `<targets>${JSON.stringify({ targets: want })}</targets>`;
  }

  throw new Error(`가짜 Claude 가 모르는 요청이에요: ${system.slice(0, 40)}`);
}
