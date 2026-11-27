# AI Console

직접 띄운 모델 서버(vLLM, LiteLLM 등 OpenAI 호환 API)에 붙여 쓰는 사내용 웹 채팅입니다.
React 화면과 Node/Express 서버로 되어 있고, 모델 호출과 도구 실행은 모두 서버가 맡습니다.
그래서 브라우저에는 모델 서버 주소나 키가 내려가지 않습니다.

- **여러 모델 서버를 한 화면에서** — 서버마다 모델이 할 수 있는 일(채팅·임베딩·리랭크)을 직접 재 보고 맞게 보냅니다.
- **도구 호출** — 웹 검색, 계산기, 웹 페이지 읽기, 문서 만들기, 예약 등 기본 도구 30개와 MCP 서버 연결을 지원합니다.
- **긴 대화** — 컨텍스트 창이 차면 이전 대화를 요약하고, 한 질문 안의 조사 결과는 압축해서 계속 이어 갑니다.
- **계정과 그룹** — 가입한 계정은 관리자가 승인합니다. 직접 등록한 모델 서버는 같은 그룹 안에서만 공유됩니다.
- **그 밖에** — 크롬 제어(확장 프로그램), 예약 작업, 문서(RAG) 올리기, 대화 공유, 게시판, 공지가 있습니다.

## 빠른 시작

Node.js 22 이상이 필요합니다.

```bash
npm install
cp .env.example .env        # 아래 "설정"을 보고 값을 채웁니다
npm run build && npm run build:server
npm start                   # http://localhost:8080
```

처음 띄우면 `.env` 의 `ADMIN_ID`·`ADMIN_PASSWORD` 로 관리자 계정이 만들어집니다.
그 계정으로 로그인해 가입 신청을 승인하세요. 계정이 만들어진 뒤에는 두 줄을 `.env` 에서 지워도 됩니다.

### 개발 모드

터미널 두 개에서 띄웁니다.

```bash
npm run dev:server   # API 서버 :8080 (server/** 가 바뀌면 다시 뜸)
npm run dev          # 화면 :5173 (/api 는 :8080 으로 전달)
```

### 백그라운드 실행

```bash
./start_web.sh start | status | logs | stop | restart
```

## 설정

설정은 모두 `.env` 한 파일에 넣습니다. 같은 이름의 환경 변수가 있으면 환경 변수가 우선합니다.
전체 목록과 설명은 [`.env.example`](.env.example) 에 있습니다.

| 키 | 설명 |
|---|---|
| `VLLM_ENDPOINTS` | 모델 서버 목록. `라벨\|주소\|키\|모델1;모델2` 를 쉼표로 잇습니다. 키와 모델 목록은 생략할 수 있습니다. 예: `Local\|http://localhost:8000/v1` |
| `ADMIN_ID` / `ADMIN_PASSWORD` | 첫 관리자 계정(비밀번호 8자 이상). 처음 한 번만 쓰입니다 |
| `PORT` | 서버 포트 (기본 `8080`) |
| `DATA_DIR` | 계정·대화·첨부를 저장할 곳 (기본 `./data`) |
| `TAVILY_API_KEY` | 있으면 `web_search` 도구가 동작합니다 |
| `COOKIE_SECURE` | HTTPS 로 서비스할 때만 `1` |

모델 서버마다 다른 동작이 필요할 때 쓰는 설정입니다. 패턴은 모델 이름에 들어 있는 글자로 찾습니다.

| 키 | 기본값 | 쓰임 |
|---|---|---|
| `REASONING_PROFILES` | `k-exaone=fixed` | 추론 설정을 받지 않는 모델은 `fixed`, 생각 예산의 최솟값이 필요하면 `budget:N` |
| `SAMPLING_PROFILES` | `deepseek=1.0/1.0` | 대화가 기본값일 때 모델에 보낼 temperature/top_p |
| `MODEL_CONTEXT_LENGTHS` | `wise-lloa-ultra=262144,…,k-exaone=524288` | 컨텍스트 길이를 알려 주지 않는 모델의 길이 |

모델 서버는 화면의 **설정 › 모델 연동**에서도 추가할 수 있습니다.
화면에서 추가한 서버는 `data/.model` 파일에 저장됩니다.

## Docker

```bash
npm run build && npm run build:server
docker build --platform linux/amd64 -t ai-console:latest .
docker run -dit --name ai-console -p 9000:9000 \
  -v "$PWD/data:/app/data" -v "$PWD/log:/app/log" \
  --env-file .env ai-console:latest
docker exec ai-console ./start_web.sh start   # 컨테이너 기본 명령은 bash 라 앱은 따로 띄웁니다
```

이미지에는 빌드 결과와 `node_modules` 가 들어 있고, 기본 포트는 9000 입니다.
대화와 로그는 마운트한 `data/`·`log/` 에 남습니다.

## GitLab CI / Container Registry

`ai-console` 태그가 붙은 사내 Linux amd64 Docker Runner 에서 돕니다.

| 실행 계기 | 앱 시험·빌드 | 이미지 빌드·Registry 게시 |
|---|---|---|
| main push | 자동 | `publish_image` 의 ▶ 버튼으로 수동 |
| Merge request | 자동 | 하지 않음 |
| **Build › Pipelines › New pipeline** 에서 main 선택 | 자동 | `publish_image` 의 ▶ 버튼으로 수동 |
| `v1.0.0`, `v1.0.0-rc.1` 형식의 태그 push | 자동 | 앱 검증이 성공하면 자동 |

이미지는 `registry.gitlab.com/wisenut-research/xsearch/etc/tj/ai-console:<전체 커밋 SHA>` 로 올라갑니다.
빌드 산출물은 1일만 보관되므로, 오래된 파이프라인에서 게시하려면 새 파이프라인을 만드세요.
게시 결과는 `publish_image` job 상태와 **Deploy › Container Registry** 의 SHA 태그로 확인합니다.

## 개발

```bash
npm test                 # 서버·화면 시험 전체
npm run typecheck        # 화면 타입 검사
npm run build:server     # 서버 타입 검사 + 빌드
```

| 경로 | 내용 |
|---|---|
| `server/` | Express API, 모델 호출(`vllm/`), 대화 처리(`chat/`), 도구(`tools/`), MCP(`mcp/`), 저장소(`storage/`) |
| `src/` | React 화면 |
| `extension/` | 크롬 제어용 확장 프로그램 |
| `data/`, `log/` | 실행 중에 생기는 데이터와 로그 (git 에 들어가지 않음) |

구조, 동작 방식, API, 배포 절차, 작업 규칙은 [CLAUDE.md](CLAUDE.md) 에 정리되어 있습니다.
