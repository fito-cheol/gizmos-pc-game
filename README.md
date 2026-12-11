# 기즈모 3D 멀티플레이 — 공개 배포용 모놀리스

브라우저에서 바로 하는 기즈모(Gizmos) 3D 멀티플레이 게임. 서버 없이도 되고,
서버를 띄워도 된다. 원본 통합 앱의 게임 로직(카드 112장, 에너지 52개,
AI 엔진/러시/균형, 난이도 3단계)을 그대로 가져와, Hatch SDK 의존성을 전부
제거하고 PeerJS P2P + 스탠드얼론 서버로 다시 묶었다.

## 디렉토리 구조

```
gizmos-3d-multi-public/
├── src/                    # P2P 클라이언트 (React + three.js)
│   ├── App.tsx             # 시작 화면 / 대기실 / 게임 화면 (1.2초 폴링 + 호스트 push)
│   ├── api.ts              # 11개 액션 — 솔로·방장은 로컬 호스트, 참가자는 PeerJS RPC
│   ├── peer.ts             # PeerJS 전송 (무료 클라우드 0.peerjs.com)
│   ├── game.ts / scene3d.ts / theme.css / assets.ts   # 원본 그대로
│   ├── assets/             # 카드 아트 63장 + 배경 + 테이블 glb (빌드 시 자동 복원)
│   └── assets-data.json    # 에셋 base64 (UTF-8 텍스트 — 스냅샷용)
├── shared/                 # 클라이언트와 서버가 공유하는 호스트 로직
│   ├── engine.ts           # 게임 엔진 원본 그대로 (순수 JS, 의존성 없음)
│   └── host.ts             # 인메모리 방 + 11개 액션 (방 TTL 24h, 이벤트 600개 상한, presence 20초)
├── server/
│   ├── server.mjs          # 스탠드얼론 서버 (Node, 의존성 0개) — dist/ 서빙 + POST /api/<action>
│   └── host.js             # 빌드 산출물 (shared/host.ts를 bun build한 것)
├── dist/                   # 빌드 산출물 — GitHub Pages 루트에 그대로 올리면 됨 (gitignore)
├── deploy/
│   ├── index.html          # 단일 self-contained 파일 (JS/CSS/이미지/glb 전부 인라인, 5.61 MiB)
│   └── README.md           # 단일 파일 안내
├── scripts/                # make-single.mjs (단일 파일 생성), make-assets-data.mjs
├── tools/                  # extract-assets.mjs (단일 파일에서 에셋 되돌리기)
└── tests/                  # simulate.mjs (게임 종주), peer-test.mjs (PeerJS 시그널링)
```

## 로컬 실행

```bash
bun install
bun run build        # dist/ + server/host.js + deploy/index.html 생성
npm start            # node server/server.mjs → http://localhost:3000
```

`npm run dev`는 빌드 후 서버 실행까지 한 번에 한다. 포트는 `PORT` 환경변수
(기본 3000).

## 배포 모드


> 참고: GitHub Pages용 루트 `index.html`(단일 파일)은 업로드 크기 제한 때문에 Blender 테이블 모델(`gizmos-table.glb`, 1.4MB)은 인라인하지 않았습니다. 해당 파일에서는 절차적 폴백 탁자가 그려집니다. Blender 모델까지 포함한 전체 모습은 `bun run build`로 로컬 재빌드하거나 `src/assets-data.json`에서 에셋을 복원하면 볼 수 있습니다.

### A. GitHub Pages 모드 (P2P, 서버 없음)

`dist/` 내용을 Pages 루트에 올리거나, `deploy/index.html` 하나만 올린다.
방장이 방을 만들면 피어 id가 `gizmos3d-<방코드>` 가 되고, 참가자는 방 코드만
입력하면 호스트 피어에 직접 연결된다. 방 상태는 방장 브라우저 안의
`shared/host.ts`가 들고 있고, 바뀔 때마다 모든 참가자에게 push된다.
토큰은 localStorage에 저장돼 새로고침 후에도 같은 방에 다시 들어갈 수 있다.

### B. 서버 모드 (Render / Railway / Fly)

```bash
bun install && bun run build && npm start
```

- Render: Web Service, Build Command `bun install && bun run build`,
  Start Command `npm start` (포트는 환경변수 `PORT` 사용).
- Railway / Fly: 같은 명령으로 `Dockerfile` 없이 Node 서비스로 배포하거나,
  `node:20` 베이스 이미지에 소스를 복사해 위 명령을 실행한다.
- 서버는 `dist/` 정적 서빙과 함께 `POST /api/<action>` 11개 액션
  (createRoom, startSolo, joinRoom, getRoom, addAi, removeSeat,
  setDifficulty, startGame, act, convertToAi, leaveRoom)을 JSON RPC로
  처리한다. 같은 호스트 로직이라 서버 재시작 시 방이 사라지는 것만 빼면
  동작이 P2P 호스트와 동일하다.
- 참고: `dist/`로 서빙되는 웹 클라이언트 자체는 서버 모드에서도 P2P로
  대전한다. HTTP API는 같은 액션의 서버 측 미러로, 테스트나 다른
  클라이언트(봇, 스크립트)가 쓴다.

## 알려진 한계

- **호스트 이탈 시 방 종료 (P2P 모드):** 방 상태는 방장 브라우저 안에만
  있다. 방장이 탭을 닫거나 새로고침하면 방이 사라지고, 참가자에게
  "방장이 나갔습니다. 방을 다시 만드세요" 안내가 뜬다. 방장을 오래 유지할
  거면 서버 모드로 띄워 두는 쪽이 낫다. (서버 모드에서도 서버 재시작 시
  방은 사라진다 — 인메모리 저장소라서 그렇다.)
- **PeerJS 클라우드 의존 (P2P 모드):** 피어 발견/시그널링에 무료 PeerJS
  클라우드(`0.peerjs.com`, 계정/키 불필요)를 쓴다. 클라우드가 죽으면 새
  방 연결이 안 된다. 이미 연결된 방의 게임 진행은 P2P 직접 연결이라
  클라우드와 무관하다.
- **3D 렌더링 미검증:** 3D 캔버스 탭은 브라우저로 직접 눌러 보지 못했다.
  번들·에셋 경로·엔진·호스트 로직은 코드와 테스트로 확인했고, 실제 화면은
  브라우저에서 확인이 필요하다.

## 에셋과 스냅샷 (바이너리 올리기 금지 환경)

GitHub snapshot-push는 UTF-8 텍스트만 올릴 수 있어 jpg/glb를 직접 올릴 수
없다. 그래서 에셋은 두 가지 텍스트 형태로 들어 있다.

- `src/assets-data.json` (4.57 MiB): 에셋 64개를 base64로 담은 텍스트.
  빌드(`bun run build`)가 시작될 때 `src/assets/` 바이너리가 없으면 이
  파일에서 디코딩해 복원한다. 텍스트만 있는 클론에서도 재빌드가 된다.
- `deploy/index.html` (5.61 MiB): 모든 에셋이 data URI로 인라인된 단일
  파일. 여기서 에셋을 되돌리려면 `bun tools/extract-assets.mjs`를 쓴다
  (파일 끝 매니페스트 주석의 sha256으로 파일명을 매칭한다).

스냅샷 예상 크기: **약 10.6 MiB** (deploy/index.html 5.7M +
assets-data.json 4.6M + 소스 약 0.3M, node_modules/dist/바이너리 제외).
16 MiB 제한 안에 들어간다.

## 검증 (2026-12-11)

- `bun run build` 성공 — dist/ 67개 파일, deploy/index.html 5.61 MiB.
- 정적 서버 + curl: `dist/index.html`·`main.js`·`main.css` 200 확인.
- `node tests/simulate.mjs`: 솔로·멀티 포함 3판 모두 게임 종료까지 진행
  (엔진 직행 104턴, 솔로 API act 24회, 멀티 API act 26회 + convertToAi 1회).
- `node server/server.mjs` + curl: createRoom → joinRoom → startGame →
  act 1회(에너지 +1, 이벤트 8개) → leaveRoom, 잘못된 코드 400 확인.
- `node tests/peer-test.mjs`: PeerJS 클라우드 피어 등록, 없는 방
  peer-unavailable 판별, 존재하는 호스트에 시그널링 도달 확인.
  DataChannel 왕복은 Node에 WebRTC가 없어 브라우저 확인이 필요하다.
- `bun tools/extract-assets.mjs`: 단일 파일에서 에셋 64개 복원, 원본과
  바이트 동일 확인. 텍스트 전용 클론 재빌드(에셋 삭제 후 빌드)도 확인.
