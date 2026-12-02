# 데모 데스크

HTML 파일을 올리면 Vercel 에 배포하고 링크를 주는 베어링 내부 툴입니다.
말로 설명하면 AI 가 데모를 만드는 기능은 다음 단계입니다. 코드는 있지만 메뉴에서 숨겼고 `/new` 에서 열립니다.
AI 데모 화면은 디자인 캔버스 v2(요청하기 → 만드는 중 → 배포 완료)를 따릅니다.

## AI 데모 만들기 흐름 (다음 단계)

1. **요청하기** (`/new`) 설명을 적고 견적 요청서·시안(PDF, 이미지)을 붙여 `데모 만들기`.
2. **만드는 중** (`/d/<id>`) 서버가 단계별로 이어서 만듭니다. 창을 닫아도 계속됩니다.
   - 흐름 설계: 장면 · 등장인물 · 화면(6~12개) · 함께 쓰는 값(이름·금액)을 정함. 요청에 링크가 있으면 읽음
   - 화면 그리기: 화면을 3장씩 동시에 그림. 그린 화면은 바로 미리보기에 나옴
   - 스스로 확인: 스크립트 문법, 화면 이동 링크, 화면끼리 숫자·이름이 맞는지(Claude 검수). 틀린 곳은 한 번 고침
   - 배포: 한 장짜리 `index.html` 을 Vercel 새 프로젝트(`<slug>.vercel.app`)에 올림
3. **배포 완료** 링크 복사, 고쳐서 다시 배포(`#s7` 처럼 쓰면 그 화면만), 판 이력과 되돌리기.

만들어진 데모는 위 흐름 바(장면 · 이전/다음 · 등장인물) + 왼쪽 휴대폰/PC 화면 + 오른쪽 화면 설명 틀이고, `#s1`~`#sN` 주소로 바로 열립니다.

## HTML 올리기 (첫 화면 `/`)

이미 만든 HTML 파일 하나를 올리면 바로 배포하고 링크를 줍니다. `DESK_PASSWORD`, `DEPLOY_TOKEN`(, 팀이면 `DEPLOY_TEAM_ID`)만 있으면 되고 Claude 키, Redis 는 필요 없습니다. Blob 은 4MB 넘는 파일을 올릴 때만 씁니다.

- 같은 이름으로 다시 올리면 확인을 받고 같은 프로젝트에 덮어씁니다. 다른 방법으로 만든 프로젝트는 덮어쓰지 않습니다(배포 meta 표식으로 구분).
- 파일 하나, 30MB까지. 4MB가 넘으면 Vercel Blob 을 거쳐 올리고, 배포 후 Blob 사본은 지웁니다. 배포된 링크는 누구나 열 수 있고 검색에는 나오지 않게 합니다.

## 구조

```
public/           화면 (index.html, app.js, app.css)
api/login.js      비밀번호 로그인
api/demos.js      목록, 새 요청
api/demo.js       상태 보기, 고치기, 되돌리기, 멈추기, 다시 시도
api/html.js       HTML 파일 하나를 바로 배포
api/run.js        내부 전용. 단계 하나를 돌리고 다음 단계를 다시 부름 (최대 300초)
api/upload.js     첨부 자료 → Vercel Blob 업로드 토큰
api/preview.js    만드는 중인 데모 미리보기
lib/pipeline.js   단계: target → plan → screens → check → deploy
lib/claude.js     Claude 프롬프트와 호출
lib/shell.js      데모 틀, 화면 조각 규칙, 정적 확인
lib/deploy.js     Vercel API 배포 (이 툴이 만든 프로젝트만 덮어씀)
lib/store.js      Upstash Redis
```

## 설정

1. Vercel 에 **새 프로젝트**로 올립니다. (이 폴더의 `.vercel` 은 예전 법인카드 데모 프로젝트 `demo` 에 연결돼 있으니, 그대로 `vercel --prod` 하면 그 사이트가 바뀝니다. `.vercel` 을 지우고 새로 연결하세요.)
2. 프로젝트 → Storage 에서 **Upstash Redis**(Marketplace)와 **Blob** 을 만들어 연결합니다. 환경변수가 자동으로 들어옵니다.
3. 환경변수 `DESK_PASSWORD`, `ANTHROPIC_API_KEY`, `DEPLOY_TOKEN`(, 팀이면 `DEPLOY_TEAM_ID`)를 넣습니다. `.env.example` 참고.
4. 이 툴 자체에 Vercel 로그인 잠금(Deployment Protection)을 켰다면 Protection Bypass for Automation 도 켜 주세요. 단계끼리 서로 부를 때 씁니다.

로컬에서는 `vercel env pull` 후 `vercel dev`. (`package.json` 에 `dev` 스크립트를 두면 `vercel dev` 가 자기 자신을 부른다며 멈추니 두지 않습니다.)

- Redis 변수가 없으면 로컬에서는 `.data/store.json` 파일에 저장합니다 (운영·미리보기 배포에서는 Redis 가 꼭 있어야 합니다).
- `.env.local` 에 `DESK_FAKE_CLAUDE=1` 을 넣으면 Claude 키 없이 가짜 화면으로 흐름을 돌려 볼 수 있습니다 (운영에서는 무시). 배포 단계는 `DEPLOY_TOKEN` 이 있어야 합니다.
- `npm run check` 문법 확인, `npm run check:flow` 가짜 Claude·가짜 Vercel 로 단계 전환(새로 만들기·고치기·되돌리기·멈추기·다시 시도) 확인.

## 알아 둘 것

- 화면은 Claude Opus 5.5 로 그리고, 데모 하나(화면 11개 기준)에 보통 10~20분 걸립니다.
- 만든 데모 프로젝트는 고객이 로그인 없이 열 수 있게 Vercel 로그인 잠금을 끕니다.
- 같은 이름의 Vercel 프로젝트가 이미 있으면 `-2`, `-3` 을 붙인 새 이름을 씁니다.
- "화면 폭 8가지 확인"처럼 실제 브라우저로 찍어 보는 확인은 아직 없습니다. 지금은 문법·링크·숫자 일치만 확인합니다.
