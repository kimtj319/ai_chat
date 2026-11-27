# CLAUDE.md — AI Console 작업 안내

이 파일은 이 저장소에서 일하는 Claude(와 사람)를 위한 상세 문서입니다. 사용법 요약은 README.md, 환경 변수 전체 설명은 `.env.example` 에 있습니다.

## 1. 이 저장소

- **무엇:** 직접 띄운 OpenAI 호환 모델 서버(vLLM, LiteLLM 게이트웨이, OpenRouter, 외부 API 등)에 붙는 사내 웹 채팅. 화면 이름은 "AI Console", package 이름은 `qwen3-web-chat`.
- **구성:** Vite + React 19 + TypeScript 화면(`src/`)과 Node 22 / Express 서버(`server/`). 브라우저는 모델 서버와 직접 통신하지 않고, 모든 호출은 서버를 거친다.
- **저장:** DB 없음. 계정·대화·첨부는 `DATA_DIR`(기본 `./data`) 아래 JSON/바이너리 파일.
- **원격 두 곳.** 같은 트리를 올리지만 이력은 각자 따로다(§11).
  - GitHub `kimtj319/ai_chat`: 공개 미러.
  - GitLab `wisenut-research/xsearch/etc/tj/ai-console`: 사내 저장소. GitLab CI 가 있다.

## 2. 자주 쓰는 명령

```bash
npm install
npm run dev:server        # API :8080, tsx watch
npm run dev               # 화면 :5173, /api → :8080 프록시 (BACKEND_URL 로 바꿀 수 있음)
npm test                  # tsx 로 도는 시험 파일 전체 (package.json "test" 체인)
npm run build             # tsc --noEmit + pdfjs 자산 복사 + 확장 zip + vite build + 사전 압축
npm run build:server      # tsc -p server/tsconfig.json → dist-server/
npm start                 # node dist-server/index.js (dist/ 와 /api 를 한 프로세스가 제공)
./start_web.sh start|status|logs|stop|restart
npx tsx server/chat/toolLoop.test.ts   # 시험 파일 하나만
```

변경을 마쳤다고 말하기 전에 `npm test`, `npm run build`, `npm run build:server` 세 가지가 모두 통과해야 한다.

## 3. 작업 규칙

**코드와 시험**
- **시험 형식:** 프레임워크 없이 `check(name, condition, detail)` 로 세고 실패하면 `process.exit(1)` 하는 `*.test.ts` 파일이다. 새 시험 파일은 반드시 `package.json` 의 `"test"` 체인에 `&& tsx <경로>` 로 추가한다. 빠뜨리면 CI 에서 돌지 않는다.
- **새 런타임 의존성 금지:** 운영 컨테이너는 `node_modules` 가 이미지에 고정돼 있고, 배포는 `dist/`·`dist-server/` 만 바꾼다(§10). 메일(SMTP)도 같은 이유로 직접 구현했다.
- **문구:** 화면 문구와 사용자에게 가는 오류는 한국어로, 사용자 쪽 말로 쓴다.
- **주석:** 코드 주석은 "왜"와 실측 근거를 남기는 스타일이다(예: "measured 2026-11-09: …"). 이미 있는 근거 주석은 지우지 말고 고친다.

**공개 저장소와 비밀**
- 이 트리는 공개 GitHub 에도 올라간다. 코드·주석·문서에 서버 IP, 내부 호스트 번호, 운영 서버 경로, API 키·토큰을 쓰지 않는다. push 전에 diff 를 IP·`sk-`·`Bearer` 패턴으로 검사한다.
- `.env`, `data/`, `log/`, `run/`, `dist*/` 는 git 에 넣지 않는다(`.gitignore`).

**운영 서버와 데이터**
- 운영 배포·재시작은 사용자가 그 요청에서 명시했을 때만 한다.
- 운영 데이터(대화 내용)를 점검할 때는 내용 대신 구조와 숫자(길이, 개수, 토큰)만 출력한다. 운영 대화 내용을 외부로 보내지 않는다.
- 외부 모델 API 에는 호출 한도가 있다. 예를 들어 K-EXAONE 은 하루 100회다. 실험 호출은 아껴 쓴다.

## 4. 코드 지도

```
server/
  index.ts, app.ts          기동·종료, 미들웨어·라우터 조립 (app.ts 의 app.use("/api", …) 순서가 곧 인증 경계)
  config.ts                 환경 변수 해석(직접 만든 .env 로더 포함). configCheck.ts 가 기동 전 검사
  settings.ts, types/       대화 설정 범위·기본값, 공용 타입 (화면도 import)
  middleware/               session(sid 쿠키)·auth(계정 확인)·compressJson·staticAssets(사전 압축 자산)·requestLog
  auth/                     scrypt 비밀번호, 첫 관리자 생성, privilege(공용 자원 계정 = 관리자 + PRIVILEGED_GROUPS)
  routes/                   API. conversationTurn.ts = 메시지 전송 SSE, turnSignals = 중지·지금 답변하기
  chat/                     한 턴의 처리 (§5)
  vllm/                     모델 서버 호출 (§6)
  mcp/                      MCP 서버 등록·발견·도구 변환, Atlassian OAuth
  tools/                    기본 도구와 실행기(runner.ts: 시간 제한·결과 자르기·로그)
  rag/                      문서 올리기 → 텍스트 추출·청크 → SF-1 엔진 색인
  storage/                  원자적 JSON 쓰기, 키별 mutex, 각종 저장소(대화·첨부·게시판·예약·공유…)
  attachments/              매직 바이트 판별, 이미지 크기, 토큰 비용
  mail/                     의존성 없는 SMTP, 게시판 답글 알림
src/
  api/                      서버 호출, SSE 파서 (contract.check.ts 가 서버 타입과의 계약을 검사)
  hooks/useChatStream.ts    턴 스트림 처리. 끝나면 done 의 서버 메시지로 교체
  components/, state/       화면과 상태(대부분 순수 함수 + *.test.ts)
  browser/                  크롬 제어·예약 작업의 화면 쪽
extension/                  크롬 확장(bridge.js ↔ background.js). 빌드가 public/ai-console-chrome.zip 생성
scripts/                    빌드 보조(pdfjs 자산, 확장 zip, 사전 압축), enable-tool.mjs
.gitlab-ci.yml, Dockerfile  CI(앱 검증 + 이미지 게시), 운영 이미지
```

## 5. 한 턴의 흐름

`POST /api/conversations/:id/messages` → `routes/conversationTurn.ts` → `chat/toolLoop.ts` 의 `runConversationTurn()`. 이벤트는 SSE 로 나간다.

1. **모델 고르기.** `resolveModel()` 이 카탈로그(60초 캐시)에서 대화의 모델과 그 엔드포인트를 찾는다. 계정이 쓸 수 없는 모델은 대체되고, 대체되면 안내가 붙는다. `vllm/access.ts` 가 계정별 키를 고른다.
2. **도구 묶음.** `chat/turnTools.ts` 가 한 번 만든다. 대화의 도구, MCP 도구, 첨부가 있으면 `read_attachment`, 크롬 제어를 켰으면 `browser_*`. 턴당 호출 상한은 40회(크롬 80회)이고, 같은 인자 반복은 3회(크롬 8회)까지다.
3. **이력.** `chat/historySummary.ts` 가 만든다.
   - 창이 `CONTEXT_HISTORY_SUMMARY_RATIO`(0.8)를 넘으면 오래된 턴을 요약 하나로 접어 저장한다.
   - 지난 턴의 도구 결과는 턴당 16,000자로 줄인다(`pastToolResults.ts`, 답에 인용된 `[n]` 은 보존).
4. **라운드 반복.** 라운드 수에는 상한이 없고, 컨텍스트가 끝을 낸다.
   - **조사 압축:** 도구를 쓰는 중에 프롬프트가 `CONTEXT_COMPACT_RATIO`(0.7)를 넘으면, 이번 턴의 오래된 조사를 중간 보고서로 요약하고 그 위에 다시 짠다(`contextCompaction.ts`, 턴당 최대 `CONTEXT_MAX_COMPACTIONS`).
   - **예산 맞추기:** 요청마다 `/tokenize` 로 재고(`contextBudget.ts`) 단계적으로 줄인다. 큰 도구 결과 축약 → 오래된 이미지 제거 → 오래된 턴 제거 → 도구 중단(`CONTEXT_TOOL_STOP_RATIO` 0.8) → 최소 출력.
   - **도구 중단:** 도구를 끊을 때 tools 배열은 그대로 두고 `tool_choice:"none"` 으로 바꾼다. 프롬프트 앞부분이 바뀌면 prefill 을 처음부터 다시 계산해야 하기 때문이다.
   - **사용률 표시:** 압축 직전과 매 라운드에 `context` 이벤트로 입력창 사용률을 보낸다.
5. **스트림 처리.**
   - `reasoning`/`reasoning_content` 는 생각으로, `content` 는 답으로 받는다. `tool_calls` 조각은 index 별로 모아 끝에 JSON 으로 읽는다.
   - `budgetLeak.ts`: 생각 예산에서 잘린 생각이 답으로 새면 다시 생각으로 돌린다.
   - `repetitionGuard.ts`: 끝부분이 같은 글로 6번·2,000자 이상 이어지면 그 요청을 끊는다. 생각이 반복되면 마무리 답을 쓰고, 답이 반복되면 한 벌만 남긴다.
6. **마무리.** `reasoningDeadline.ts` 가 맡는다.
   - 중지·안전 상한(normal 모드 3분)·"지금 답변하기"·생각 반복·빈 답이면, 생각을 끄고 도구 없이 지금까지의 추론과 도구 결과로 답을 쓰게 한다.
   - 그래도 답이 비면 생각을 답으로 올리고 `contentPromotedFromReasoning` 을 표시한다.
7. **곁 호출.** 제목(`titleSummary.ts`)과 "하지 말 것" 감지(`prohibitionDetect.ts`)는 `completeWithoutThinking` 으로 돌고, 사용자가 기다리는 본 턴보다 뒤에 줄을 선다(`priority "side"`).

## 6. 모델 서버마다 다른 점을 다루는 곳

| 문제 | 처리 | 파일 |
|---|---|---|
| `/v1/models` 에 있어도 실제로 안 되는 모델 | 새 모델마다 채팅 → 임베딩 → 리랭크 순으로 한 번씩 재서 `chat`/`embedding`/`rerank`/제외 판정 | `vllm/capability.ts` |
| 추론 필드를 모르는 게이트웨이, 무시하는 모델 | `REASONING_PROFILES`(`fixed`=추론 필드 안 보냄, 곁 호출 포함 / `budget:N`). 단계는 off·low·medium·xhigh, 예산 = 대화의 생각 예산 ÷ 8·4·1 | `chat/reasoningProfiles.ts`, `vllm/client.ts` |
| 모델마다 다른 권장 샘플링 | `SAMPLING_PROFILES`: 대화가 앱 기본값(0.7/0.8)일 때만 바꿔 보냄 | `chat/samplingProfiles.ts` |
| 컨텍스트 길이를 알려 주지 않는 서버 | 서버가 준 `max_model_len`/`context_length` 가 먼저, 없으면 `MODEL_CONTEXT_LENGTHS` | `vllm/contextLengths.ts` |
| `/tokenize` 가 없는 서버 | 404 를 엔드포인트별로 기억하고 글자 수 추정으로 계산 | `vllm/client.ts` |
| 초당 호출 제한(429) | `x-second-rate-limit` 헤더로 간격을 두고, 짧은 429 는 `retry-after` 만큼 기다려 3번까지 재시도. 하루·분당 한도는 그대로 보여 줌 | `vllm/ratePacer.ts` |
| 동시 요청이 몰려 서버가 무너짐 | 모델별 동시 요청 상한 `MODEL_MAX_CONCURRENCY`(24), 넘으면 줄을 서고 화면에 대기 표시 | `vllm/concurrency.ts` |
| 생각 예산을 거절하는 서버 | 400 을 보면 그 모델에는 `thinking_token_budget` 를 빼고 다시 보냄 | `vllm/client.ts` |

모델 서버 호출은 모두 `pacedFetch` 를 거친다. 새 호출 지점을 만들면 이것을 쓴다.

## 7. 기능별 메모

- **엔드포인트 등록과 공유.**
  - 로그인한 계정은 누구나 화면에서 모델 서버를 등록할 수 있다. 등록 내용은 `data/.model` 에, 등록자는 `data/model-owners.json` 에 남는다.
  - 등록한 서버는 등록자, 같은 그룹, 공용 자원 계정만 본다. `VLLM_ENDPOINTS` 의 서버는 모두가 본다.
  - `.model` 은 mtime 으로 핫 리로드된다.
- **개인 키.** 공용 자원 계정이 아니면 설정 › 개인 키(tavily·gitlab·alphavantage)에 본인 키를 넣어야 해당 도구를 쓸 수 있다(`storage/personalKeys.ts`, `mcp/toolAdapter.ts` 의 `callUrlFor`).
- **MCP.**
  - 기본 서버: DeepWiki, Context7, Microsoft Learn, Alpha Vantage, 사내 문서 검색(sf1rag), wisenut 이슈(GitLab). 키나 URL 이 없으면 빠진다.
  - 사용자 추가 서버는 그룹 단위로 채택하거나 숨길 수 있다.
  - 도구 이름은 `mcp__{slug}__{tool}` 이고, 발견 결과는 캐시된다(`MCP_DISCOVERY_TTL_MS`).
- **Atlassian MCP.**
  - `/v2/mcp` 는 OAuth Bearer 만 받는다. 조직이 API 토큰 호출을 막아서, 사용자별 OAuth 로그인을 쓴다.
  - 흐름: 동적 클라이언트 등록 + PKCE → 승인 후 열리지 않는 `127.0.0.1` 콜백 주소를 사용자가 붙여 넣는다(`mcp/atlassianOAuth.ts`).
  - 토큰은 만료 2분 전에 갱신한다.
- **문서(RAG).** 화면에서 올린 문서는 텍스트를 추출해(PDF 포함) 청크로 나누고(필요하면 LLM 청크), SF-1 엔진 컬렉션에 색인한다(`server/rag/`, `RAG_ENGINE_URL`·`RAG_COLLECTION`). 검색은 "사내 문서 검색" MCP 로 한다.
- **문서 만들기(`create_document`).** 마지막 사용자 메시지가 파일(PDF·TXT·MD, 다운로드)을 말할 때만 도구 목록에 실린다.
- **크롬 제어와 예약 작업:** §9 의 참조 절을 볼 것.
- **게시판·공지·공유.**
  - 게시판은 글 번호(재사용하지 않음)·답글·열림/닫힘을 지원한다. 다른 사람이 답하면 작성자에게 메일이 간다(`SMTP_HOST`·`MAIL_FROM` 이 없으면 메일은 꺼짐).
  - 공지는 관리자가 쓴다.
  - 대화 공유는 읽기 전용 링크다(`/api/shared/:token`, `SHARE_BASE_URL`).
- **하지 말 것 목록.** 사용자의 말에서 "하지 말라"는 뜻을 감지해 계정별 목록의 검토 대기에 넣는다(`FEEDBACK_DETECT`). 사용자가 옮긴 항목만 시스템 프롬프트에 반영된다.

## 8. 설정

- 전체 목록과 설명은 `.env.example` 에 있다. 해석은 `server/config.ts` 가 한다. `.env` 보다 실제 환경 변수가 우선한다.
- 기동 전에 `configCheck.ts` 가 반쪽 설정(예: SMTP 일부만)이나 잘못된 비율을 찾아 기동을 막는다.
- 없으면 앱이 안 뜨는 것은 사실상 `VLLM_ENDPOINTS`(또는 `VLLM_BASE_URL`) 하나다. 나머지는 없으면 그 기능만 빠진다.
- 기본값이 들어간 프로필 설정(`REASONING_PROFILES`·`SAMPLING_PROFILES`·`MODEL_CONTEXT_LENGTHS`)은 키를 **빈 값으로 적으면 기본값이 꺼진다**. `.env` 에 키가 있으면 코드 기본값이 적용되지 않는다는 점에 주의한다.

## 9. 참조

### API

계약은 코드에 있다(`server/routes/*.ts`, `server/types/`).

**인증 경계.**
- 로그아웃 상태로 닿는 것: `POST /api/auth/signup|login|logout`, `GET /api/auth/me`, `GET /api/health`(살아 있는지만), 공유 링크 `GET /api/shared/:token`.
- 그 밖의 `/api` 는 `active` 계정이 아니면 `401 {"code":"unauthorized"}` 다.
- SPA 와 정적 파일은 누구에게나 준다. 로그인 화면을 띄워야 하기 때문이다.

**바깥에 열린 포트를 위한 처리.**
- 로그인할 때 세션 id 를 새로 발급한다.
- 로그인은 `SESSION_MAX_AGE_HOURS`(168) 뒤에 서버가 만료시킨다.
- 응답마다 CSP·`X-Frame-Options`·`X-Content-Type-Options`·`Referrer-Policy`·`Permissions-Policy` 를 붙인다.
- 가입·로그인·비밀번호 변경에 속도 제한을 둔다.
- 파일 도구는 점 파일을 모두 거절한다.

평문 HTTP 는 앱이 막을 수 없다. TLS 뒤에 두고 `COOKIE_SECURE=1` 을 켜거나, VPN·SSH 터널로 접근한다.

**계정과 관리**
- `POST /api/auth/signup` `{ id, name, email, password }` → `201 { user, code: "pending_approval" }`
- `POST /api/auth/login` `{ id, password }` → `200 { user }` | `401 invalid_credentials` | `403 pending_approval` | `403 blocked` | `429 rate_limited`
- `POST /api/auth/password` `{ currentPassword, newPassword }` → `204`. 성공하면 같은 계정의 다른 세션은 모두 로그아웃된다.
- `GET /api/admin/users`, `POST /api/admin/users/:id/approve|block|unblock`, `DELETE /api/admin/users/:id`(계정과 `owners/{id}` 전체 삭제, 자기 자신은 `400 cannot_delete_self`)
- `GET/POST /api/admin/groups`, `PATCH/DELETE /api/admin/groups/:id`, `PUT /api/admin/users/:id/group` `{ groupId|null }`
- `GET /api/me/access`, `PUT/DELETE /api/me/keys/:name` — 이 계정이 쓸 수 있는 것, 개인 키

**대화**
- `GET/POST /api/conversations`, `GET/PATCH/DELETE /api/conversations/:id`. 계정 단위로 갈린다. 남의 대화는 404 다(403 이 아니다 — 존재 여부를 숨긴다). `kind: "chat" | "embedding"`.
- `POST /api/conversations/:id/messages` — SSE 로 응답한다.
  - 이벤트: `user_message`, `turn_started { startedAt, answerNowAfterMs }`, `reasoning`, `content`, `tool_call`, `tool_result`, `context`, `notice`, `queued`, `compaction*`, `browser_action`, `usage`, `done { message }`, `error`, 마지막에 `data: [DONE]`.
  - 화면은 `done` 의 서버 메시지로 스트리밍한 내용을 교체한다.
- `DELETE /api/conversations/:id/stream` — 중지. `POST /api/conversations/:id/answer-now` — 지금 답변하기(턴이 없으면 404).
- `GET /api/conversations/:id/context?model=` — 다음 턴의 컨텍스트 사용량(입력창 표시). `{ tokens, contextWindow, exact, willSummarize, summaryRatio, toolStopRatio }`
- `GET /api/conversations/:id/compaction` — 압축 진행 상황. `PUT .../messages/:messageId/feedback`. `GET .../share` — 공유 링크.
- `POST /api/conversations/:id/attachments?name=<percent-encoded>` — 본문은 파일 바이트 그대로다. `GET/DELETE .../attachments/:aid`.
- `POST /api/conversations/:id/browser-actions/:callId` — 크롬 동작 결과.

**모델·도구·MCP**
- `GET /api/models` → `{ models, current, catalog[] }`
  - catalog 항목: `{ id, endpoint, baseUrl, reachable, capability, maxModelLen, reasoningFixed, reasoningProfile, samplingDefaults, attachments: { maxMessageTokens, maxFileTokens, maxFileBytes, maxImageWidth, maxImageHeight } }`
- `GET /api/models/endpoints` — 이 계정이 쓸 수 있는 엔드포인트. `POST`(등록) `{ label?, baseUrl, apiKey?, models? }`, `POST .../probe`(연결 확인), `PATCH`, `DELETE { baseUrl }`(env 항목은 409)
- `GET /api/tools`, `GET/POST /api/mcp/servers`, `PATCH/DELETE /api/mcp/servers/:id`, `POST .../probe`, `PUT .../credential|adoption|hidden`, `POST .../atlassian/login[/finish]`
- `GET /api/health` — 로그아웃 상태면 `{ backend: "ok", authenticated: false }` 만, 로그인하면 엔드포인트 상태까지

**그 밖**: `/api/documents*`(RAG 문서), `/api/board*`, `/api/notices*`, `/api/prohibitions*`, `/api/schedules*`, `/api/sources/:parentId`

모든 거절에는 기계용 `code` 와 그대로 보여 줄 한국어 `error` 문장이 함께 있다.

### 첨부

메시지 하나에 첨부는 최대 6개다(`attachmentIds`, 이때 `content` 는 비어도 된다).

- **이미지**(PNG/JPEG/GIF/WebP)
  - user 메시지의 `image_url` 부분이 된다. 이미지들이 먼저, 텍스트 부분은 하나만 붙는다.
  - `data:` URL 만 쓴다. system 메시지에 이미지를 넣으면 400 이다.
  - 토큰 비용은 `clamp(round(w*h/1000), 66, 16386)` 로 계산한다.
- **텍스트**
  - `ATTACHMENT_INLINE_TEXT_BYTES`(32KB) 이하는 이름표가 붙은 코드 블록으로 프롬프트에 그대로 넣는다.
  - 그보다 크면 id 와 400자 미리보기만 넣는다. 나머지는 모델이 `read_attachment`(id 로만, 40,000자씩)로 읽는다.
- **거절 코드**
  - PDF·Office 는 `415 unsupported_document`. 메시지는 화면 캡처 이미지나 .txt·.md·.csv 로 올리라고 안내한다(문서 검색용 PDF 는 문서(RAG) 올리기가 따로 받는다).
  - HEIC/SVG/BMP/TIFF 는 `415 unsupported_type`.
  - UTF-8 이 아니면 `400 undecodable_text`.
  - 크기·토큰 초과는 `413 too_large`, 할당량 초과는 `413 quota`, 디스크 1GB 미만은 `507`.
  - 개수 초과는 `400 too_many`, 업로드 속도 초과는 `429 rate_limited`.
- **예산**
  - 메시지의 첨부 합계가 `floor(창 × ATTACHMENT_MESSAGE_TOKEN_RATIO)` 를 넘으면 턴이 시작되기 전에 거절한다. 파일 하나는 그 절반까지다.
  - 창을 모르는 모델은 `ATTACHMENT_DEFAULT_MESSAGE_TOKENS` 를 쓴다.
- **정리:** 메시지에서 참조되지 않는 첨부는 30분 뒤(전송 시와 기동 시)에 지운다. 대화를 지우면 같은 잠금 안에서 첨부도 지운다.

### 계정

```
signup ──► pending ──approve──► active ──block──► blocked
                                  ▲                 │
                                  └─────unblock─────┘
```

- **비밀번호:** `node:crypto` scrypt(N=32768, r=8, p=1, 솔트 32바이트, 키 64바이트)로 저장한다. 문자열 형식은 `scrypt$N$r$p$salt$hash` 이고, 비교는 `timingSafeEqual` 이다.
- **권한 확인:** 요청마다 계정 파일을 다시 읽는다. 그래서 차단은 다음 요청부터 바로 먹힌다.
- **로그인 실패:** 틀린 비밀번호와 없는 id 는 응답과 걸리는 시간이 같다. `pending_approval`·`blocked` 는 구분해서 알려 준다.
- **로그인 속도 제한:** id 당 분당 10회, 주소당 분당 30회.
- **첫 관리자:** `ADMIN_ID`/`ADMIN_PASSWORD`(8자 이상, 기본값 없음)로 만든다. 이미 있으면 값을 바꿔도 비밀번호는 바뀌지 않는다(로그에 그렇게 남는다).
- **그룹:** 관리자가 계정을 묶는 이름표다. 그룹은 엔드포인트·MCP 공유 범위에 쓰인다. 이름이 `PRIVILEGED_GROUPS`(기본 "AI Product")인 그룹 구성원과 관리자가 공용 자원 계정이다.

### 모델 능력과 임베딩 대화

- **능력 판정**
  - 채팅 요청에 `choices` 가 있는 200 이 오면 내용과 상관없이 chat 이다. 생각하는 모델은 `max_tokens:1` 에서 content 가 비기 때문이다.
  - 전송 실패, 5xx, 키 문제로 보이는 401/403 은 "미정"이다. 목록에 남겨 두고 다음 갱신 때 다시 잰다.
  - 판정은 프로세스가 살아 있는 동안 캐시된다. `MODEL_CAPABILITY_PROBE=0` 이면 재지 않는다.
- **임베딩 대화:** 선택한 모델이 embedding 이면 답 대신 벡터를 만든다. 채팅 경로는 하나도 타지 않는다.
  - 결과는 `done.message.embedding = { model, dimensions, vector, cosineToPrevious }` 로 온다. 첫 벡터의 `cosineToPrevious` 는 null 이다.
  - 대화의 `kind` 는 첫 메시지로 정해지고, 다른 능력의 모델로 보내면 `409 capability_mismatch` 다.
- **리랭커:** 목록에는 보이지만 보내면 `400 rerank_unsupported` 다.

### 엔드포인트 파일

`VLLM_ENDPOINTS` 와 파일(`MODEL_ENDPOINTS_FILE` → `./.model` → `{DATA_DIR}/.model`)을 `baseUrl` 기준으로 합친다. 충돌하면 파일이 이긴다.

```
# 한 줄에 하나: 라벨|주소|키?|모델1;모델2   (주소만 써도 됨)
Local|http://localhost:8000/v1
```

- **컨테이너:** `{DATA_DIR}/.model` 을 쓴다(마운트되는 곳). 응답하지 않는 엔드포인트도 기동을 막지 않는다. 그 모델은 마지막에 본 값으로 `reachable:false` 상태로 남는다.
- **등록 검증:** `GET {baseUrl}/models` 를 5초 안에 부르고, 응답의 **모양**(`object:"list"` + 문자열 id 를 가진 `data[]`)을 본다. HTML 을 200 으로 돌려주는 서버가 있어서 200 만으로는 부족하다. `host:port` 는 `http://host:port/v1` 로 고친다.
- **보안:** 등록은 서버가 사용자가 정한 주소로 요청을 보내게 하는 기능이다. 등록한 서버는 등록자의 그룹과 공용 자원 계정에만 보인다. 사설 대역 차단은 일부러 두지 않았다. 모델 서버가 대개 같은 사설망에 있기 때문이다.

### 저장소

```
data/auth/users/<userId>.json                      계정 하나에 파일 하나 (색인 없음)
data/sessions/<sessionId>/session.json             로그인할 때 생성
data/owners/<userId>/conversations/<id>.json       대화
data/owners/<userId>/attachments/<convId>/<aid>.bin|.json
data/owners/<userId>/schedules.json, keys.json …   예약, 개인 키 등
data/.model, data/model-owners.json                화면에서 등록한 엔드포인트와 등록자
```

- **쓰기:** 원자적으로 쓴다(`<file>.<pid>.<random>.tmp` → rename). 같은 대화에 대한 쓰기는 `storage/mutex.ts` 로 직렬화한다.
- **id 형식**
  - 사용자 id 는 소문자 `^[a-z0-9_-]{3,32}$` 다. 대소문자를 구분하지 않는 파일 시스템 때문에 소문자가 필수다.
  - 세션·대화 id 는 `^[A-Za-z0-9_-]{1,64}$` 로 검사한 뒤 경로에 쓴다.
- **첨부 파일명:** 경로에는 서버가 만든 UUID 만 쓴다. 원래 파일명은 쿼리 문자열로 받아 표시용으로만 저장한다(헤더는 latin-1 이라 한글이 깨지기 때문이다).
- **파일 도구 차단:** `tools/fsRoot.ts` 는 `DATA_DIR` 안의 경로를 거절한다. 그래서 파일 도구로는 대화·비밀번호 해시를 읽을 수 없다.
- **옛 세션 디렉터리:** 계정 기능 이전의 `data/sessions/<uuid>/conversations/` 는 아무도 읽지 않는 옛 위치다. 지우지 않고 남겨 두었다.

### 도구

기본 도구(`server/tools/index.ts` 의 `ALL_TOOLS`):
- calculator(eval 없는 파서), get_current_time, web_search(Tavily), http_fetch, read_text_file, list_directory
- weather_lookup, wikipedia_lookup, currency_convert, unit_convert, datetime_calc, article_extract
- text_stats, data_convert, encode_decode, hash_text, generate_random, color_convert
- diff_text, regex_test(위험한 패턴은 실행 전에 거절), json_query, sort_unique, unicode_inspect, cidr_calc, cron_describe, url_parse
- create_document, schedule_task / list_scheduled_tasks / cancel_scheduled_task

상황에 따라서만 실리는 도구: read_attachment, browser_*.

- **네트워크 도구 보호:** http/https 만 허용한다. 주소를 풀어 loopback·link-local·사설 대역이면 거절하고, 리다이렉트도 단계마다 다시 검사한다. `TOOL_FETCH_ALLOWLIST` 로 허용 호스트를 제한할 수 있다.
- **파일 도구 보호:** `realpath` 로 푼 뒤에도 `TOOL_FS_ROOT` 안인지 확인한다. 점 파일은 거절한다.
- **위험한 도구 없음:** 셸 실행, 파일 쓰기, 파괴적인 도구는 없다.
- **도구 목록 저장:** 대화는 만들 때의 도구 목록을 저장한다. 새로 추가한 도구는 새 대화에만 기본으로 켜진다(옛 대화는 도구 설정에서 켠다).

**도구 추가:** `server/tools/<이름>.ts` 에 `ToolDefinition`(name·description·category·JSON Schema parameters·`execute`)을 만들고 `ALL_TOOLS` 에 넣는다.
- 시간 제한(`TOOL_TIMEOUT_MS`), 결과 자르기(`TOOL_MAX_RESULT_BYTES`), 로그는 `runner.ts` 가 처리한다.
- `mcp__` 접두는 MCP 도구 전용이다. 겹치면 import 시점에 기동이 실패한다.

### 크롬 제어

```
모델 → 서버(toolLoop) ─browser_action 이벤트→ 웹페이지 ─postMessage→ 확장(bridge.js → background.js) → 크롬
                   ↑──────── POST /api/conversations/:id/browser-actions/:callId ←──────── 결과
```

- **설치:** 입력창의 크롬 단추 → 확장 zip 받기 → `chrome://extensions` 개발자 모드에서 압축해제된 확장 로드 → 확장 창에 AI Console 주소 저장.
- **실리는 조건:** 도구는 `browser_open/read/click/type/scroll/back/tabs` 다. 그 턴을 보낸 브라우저에 확장이 연결돼 있고 사용자가 크롬 제어를 켰을 때만 실린다.
- **모델이 받는 것:** 그림이 아니라 글로 된 페이지(본문 + `[e12]` 번호가 붙은 조작 요소)다.
- **사용자에게 보이는 것:** 작업 창의 "AI Console" 탭 그룹에서 동작하고, 동작마다 강조한 화면을 찍어 대화에 단계별로 보여 준다. 찍은 화면은 브라우저 메모리에만 있고 서버·모델로 가지 않는다.
- **안전 규칙**
  - 처음 가는 사이트는 사용자가 허용해야 한다.
  - 제출·구매·삭제처럼 보이는 클릭과 GET 이 아닌 폼은 매번 확인한다.
  - 비밀번호 칸에는 입력하지 않는다. 앱 자신·`chrome://`·웹 스토어는 다루지 않는다.
  - 중계는 확장 창에 적은 주소의 페이지에만 붙는다.
  - 응답이 없으면 5분 뒤 실패로 끝난다.

### 예약 작업

- **예약:** "11시에 …"처럼 시각을 붙인 요청은 `schedule_task` 로 예약한다. 그 시각에 같은 대화의 새 질문(`[예약 작업 · 11:00]`)으로 실행된다.
- **시각:** 한국 시각(UTC+9 고정)이다. `"11:00"`(지났으면 내일), `"2026-10-16 11:00"`, `"+30m"`, 오프셋이 붙은 ISO 를 받는다. 지난 시각과 30일보다 먼 시각은 거절한다.
- **한도:** 계정당 대기 중인 예약은 20개까지다.
- **크롬이 필요 없는 예약:** 서버가 5초마다 실행한다(`chat/scheduleRunner.ts`).
- **크롬이 필요한 예약:** 그 사람의 AI Console 탭이 맡아 실행한다(`POST /api/schedules/:id/claim`, 한 탭만 성공). 백그라운드 탭은 확장의 알람이 깨운다. 10분 안에 아무도 맡지 못하면 "놓침"으로 끝난다.

## 10. 배포 (컨테이너)

**운영 형태**
- 운영은 Docker 컨테이너 하나(포트 9000)다. 마운트되는 경로는 `data/`(→ `/app/data`)와 `log/`(→ `/app/log`) 둘뿐이다.
- 앱의 stdout 은 날짜별 로그 파일로 간다. `docker logs` 에는 나오지 않는다.
- 컨테이너 PID 1 은 bash 다. 앱은 `docker exec` 로 띄운 자식 프로세스라서, `docker restart` 만으로는 앱이 다시 뜨지 않는다.

**배포 절차** (사용자가 그 요청에서 배포를 명시했을 때만):
1. 로컬에서 `npm test && npm run build && npm run build:server`
2. `COPYFILE_DISABLE=1 tar --exclude='._*' -czf web-<sha>.tgz dist dist-server`
3. 서버로 올린 뒤 `docker cp` 로 `/app/dist.new`·`/app/dist-server.new` 에 넣는다.
4. 옛 `dist/assets` 의 해시 파일을 새 자산 폴더에 복사해 둔다. 이미 열린 탭이 옛 청크를 요청하기 때문이다.
5. 새 `dist-server/configCheck.js` 의 `inspectConfig(process.env)` 로 설정을 검사한다. 오류가 있으면 멈춘다.
6. `dist`→`dist.old`, `dist.new`→`dist` 로 바꾸고 node 프로세스를 다시 띄운다. 그다음 `GET /` 200 과 기동 로그를 확인한다.

**주의할 점**
- **배포된 코드의 위치:** 실행 중인 코드는 컨테이너 안의 `/app/dist-server` 다. 호스트에 같은 이름의 폴더가 있어도 그것은 오래된 사본이다. 배포 여부는 `docker exec <컨테이너> grep -c <새 문자열> /app/dist-server/...` 로 확인한다.
- **이미지와 배포 코드의 차이:** `docker rm` 후 `docker run` 을 하면 이미지에 구운 옛 코드로 돌아간다. 배포가 쌓이면 실행 중인 소스와 같은 코드로 이미지를 다시 굽는다. GitLab CI 의 `publish_image` 를 써도 된다.
- **운영 `.env`:** 컨테이너의 `/app/.env` 다(mode 600). 이미지에도 마운트에도 들어가지 않는다. 이 파일을 바꿀 때는 백업을 먼저 남긴다.

## 11. 원격 동기화

`main`(로컬)이 기준이다. 커밋 메시지는 한국어로 쓴다. 원격 두 곳에는 main 의 트리를 그대로 새 커밋으로 올린다.

```bash
# GitHub (origin, 공개 미러: 영문 메시지의 별도 이력)
git fetch origin
C=$(git commit-tree "main^{tree}" -p origin/main -m "<English summary>")
git push origin "<C의 해시를 그대로>:refs/heads/main"

# GitLab (gitlab, 사내: CI 커밋이 섞인 별도 이력)
git fetch gitlab
C=$(git commit-tree "main^{tree}" -p gitlab/main -m "<summary>")
git push gitlab "<해시>:refs/heads/main"
```

- zsh 에서 `"$C:refs/…"` 처럼 쓰면 `:r` 이 수정자로 읽혀 refspec 이 깨진다. 해시를 그대로 적는다.
- push 한 뒤에는 `git rev-parse origin/main^{tree}` 와 `main^{tree}` 가 같은지 확인한다.
- `.gitlab-ci.yml` 은 main 에 들어 있어 두 원격에 모두 실린다. GitHub 에서는 쓰이지 않는다.
- GitLab main 에 push 하면 CI 가 앱 검증(`npm ci`·`npm test`·두 빌드)을 돌린다. Node 22 에서 시험이 통과해야 한다.

## 12. 문제 해결

- **모델 목록이 비거나 `reachable:false`**
  - 엔드포인트 주소가 `/v1` 까지인지, 서버가 `GET {baseUrl}/models` 에 답하는지 확인한다.
  - 키가 필요한 게이트웨이는 키가 없으면 401 이다.
- **답이 비어 보임:** 생각만 하고 답을 쓰지 않은 모델이다. 서버가 마무리 답을 한 번 더 요청하고, 그래도 비면 생각을 답으로 올린다.
- **429:** 그 서버의 호출 한도다. 초당 한도면 자동으로 기다렸다 다시 보내고, 하루·분당 한도면 서버 메시지가 그대로 보인다.
- **도구가 끝나지 않음:** 도구마다 `TOOL_TIMEOUT_MS`(10초) 상한이 있다. 시간 초과는 `ok:false` 인 도구 결과로 돌아간다.
- **영어 생각이 답에 섞임:** 그 모델이 `enable_thinking:false` 를 지키지 않는 것이다. `REASONING_PROFILES` 에 `패턴=fixed` 를 넣는다.
- **같은 글이 끝없이 반복:** `repetitionGuard` 가 끊는다. 서버 로그의 `[toolloop] repetition in <channel>` 로 생각과 답 중 어느 쪽이었는지 알 수 있다.
