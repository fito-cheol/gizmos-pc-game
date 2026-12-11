// 솔로/멀티 게임 종주 시뮬레이션 (Node, server/host.js 사용).
//   node tests/simulate.mjs
// 사람 차례는 publicView + try/catch 정책으로 두어, 호스트 API 경로(act)를
// 그대로 거쳐 게임이 끝까지 진행되는지 확인한다.

import {
  LocalHost,
  advanceAI,
  applyChoice,
  canAfford,
  createGame,
  publicView,
} from "../server/host.js";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT 실패: ${msg}`);
}

// 사람 차례 정책: 지을 수 있는 카드 -> 줍기 -> 보관 -> 연구 -> 패스 순으로 시도.
function humanChoice(view, seat) {
  const pr = view.prompt;
  if (!pr || pr.seat !== seat) return null;
  const me = view.players[seat];
  if (pr.kind === "main") {
    for (const lv of [3, 2, 1]) {
      const row = view.display[lv] ?? [];
      for (let idx = 0; idx < row.length; idx++) {
        if (row[idx] && canAfford(me, row[idx], "display")) {
          return { kind: "build", source: "display", level: lv, idx };
        }
      }
    }
    if (view.row.length && me.energy.length < 10) return { kind: "pick", rowIdx: 0 };
    if (view.display[1]?.[0]) return { kind: "file", level: 1, idx: 0 };
    return { kind: "research", level: 1 };
  }
  if (pr.kind === "trigger") return {};
  if (pr.kind === "pickTarget") return { rowIdx: 0 };
  if (pr.kind === "fileTarget") return { level: 1, idx: 0 };
  if (pr.kind === "researchDeck") return { level: 1 };
  if (pr.kind === "buildFreeTarget") return { source: "display", idx: 0 };
  if (pr.kind === "researchChoice") return { type: "none" };
  return {};
}

// --- 시뮬레이션 1: 엔진 직접 구동 (createGame + applyChoice + advanceAI) ---
function simEngine() {
  const seats = [
    { name: "나", isAI: false, style: "balance" },
    { name: "AI1", isAI: true, style: "engine" },
    { name: "AI2", isAI: true, style: "rush" },
    { name: "AI3", isAI: true, style: "balance" },
  ];
  const { state: G, events } = createGame(seats, "normal", 0);
  let guard = 0;
  let humanMoves = 0;
  while (!G.over && guard++ < 5000) {
    const pr = G.prompt;
    if (!pr) break;
    if (G.players[pr.seat].isAI) {
      advanceAI(G, events);
      continue;
    }
    const view = publicView(G, pr.seat);
    const choice = humanChoice(view, pr.seat);
    try {
      applyChoice(G, pr.seat, choice, events);
    } catch {
      // 정책이 막히면(예: 지을 카드가 사실은 못 지음) 패스/건너뛰기로 전환.
      try {
        applyChoice(G, pr.seat, {}, events);
      } catch {
        applyChoice(G, pr.seat, { kind: "pass" }, events);
      }
    }
    humanMoves++;
    advanceAI(G, events);
  }
  assert(G.over, "엔진 게임이 끝나지 않음");
  assert(G.eventSeq > 0, "이벤트 없음");
  const ranking = publicView(G, 0).ranking;
  assert(Array.isArray(ranking) && ranking.length === 4, "랭킹 4명 아님");
  console.log(
    `SIM1 엔진 직행: 종료 OK (턴 ${G.turnCount}, 이벤트 ${G.eventSeq}개, 사람 행동 ${humanMoves}회, 1위 ${ranking[0].name} ${ranking[0].score}점)`,
  );
  return { turns: G.turnCount, events: G.eventSeq };
}

// --- 시뮬레이션 2: LocalHost 솔로 API 경로 (startSolo + act) ---
function simSoloHost() {
  const host = new LocalHost();
  const res = host.startSolo({ name: "나", difficulty: "normal", aiCount: 3, firstPlayer: "me" });
  const { code, token } = res;
  let view = res.view;
  let guard = 0;
  let acts = 0;
  while (view && !view.over && guard++ < 5000) {
    const pr = view.prompt;
    if (!pr) break;
    assert(pr.seat === 0, `솔로인데 사람 외 차례가 남음 (seat ${pr.seat})`);
    const choice = humanChoice(view, 0);
    let payload;
    try {
      payload = host.act({ code, token, choice, sinceSeq: 0 });
    } catch {
      try {
        payload = host.act({ code, token, choice: {}, sinceSeq: 0 });
      } catch {
        payload = host.act({ code, token, choice: { kind: "pass" }, sinceSeq: 0 });
      }
    }
    acts++;
    view = payload.view;
  }
  assert(view?.over, "솔로 게임이 끝나지 않음");
  assert(view.ranking?.length === 4, "솔로 랭킹 4명 아님");
  console.log(
    `SIM2 솔로 API: 종료 OK (act ${acts}회, 최종 라운드 ${view.round}, 1위 ${view.ranking[0].name} ${view.ranking[0].score}점)`,
  );
  return { acts };
}

// --- 시뮬레이션 3: 멀티 방 흐름 (createRoom -> joinRoom -> startGame -> act/convertToAi) ---
function simMultiHost() {
  const host = new LocalHost();
  const room = host.createRoom({ name: "방장", difficulty: "normal", aiCount: 1 });
  assert(/^[A-Z2-9]{6}$/.test(room.code), `방 코드 형식 이상: ${room.code}`);
  const join = host.joinRoom({ code: room.code, name: "친구" });
  assert(join.seat === 2, `join 좌석 기대 2, 실제 ${join.seat}`);
  let payload = host.startGame({ code: room.code, token: room.token });
  assert(payload.status === "playing", "게임 시작 안 됨");
  let guard = 0;
  let acts = 0;
  let converted = false;
  while (payload.view && !payload.view.over && guard++ < 5000) {
    const pr = payload.view.prompt;
    if (!pr) break;
    if (pr.seat === 0) {
      const choice = humanChoice(payload.view, 0);
      try {
        payload = host.act({ code: room.code, token: room.token, choice, sinceSeq: 0 });
      } catch {
        try {
          payload = host.act({ code: room.code, token: room.token, choice: {}, sinceSeq: 0 });
        } catch {
          payload = host.act({ code: room.code, token: room.token, choice: { kind: "pass" }, sinceSeq: 0 });
        }
      }
      acts++;
    } else if (pr.seat === 2 && !converted) {
      // 2번 참가자가 자리를 비웠다고 가정하고 AI로 대체.
      payload = host.convertToAi({ code: room.code, token: room.token, seat: 2, sinceSeq: 0 });
      converted = true;
    } else {
      // AI 차례는 act/startGame 안에서 advanceAI가 이미 처리해야 한다.
      throw new Error(`멈춘 차례: seat ${pr.seat} (AI여야 함)`);
    }
  }
  assert(payload.view?.over, "멀티 게임이 끝나지 않음");
  assert(payload.view.ranking?.length === 3, "멀티 랭킹 3명 아님");
  console.log(
    `SIM3 멀티 API: 종료 OK (방장 act ${acts}회, convertToAi ${converted ? 1 : 0}회, 1위 ${payload.view.ranking[0].name} ${payload.view.ranking[0].score}점)`,
  );
  return { acts, converted };
}

const r1 = simEngine();
const r2 = simSoloHost();
const r3 = simMultiHost();
console.log(`시뮬레이션 3판 모두 종료 OK (SIM1 턴 ${r1.turns} / SIM2 act ${r2.acts}회 / SIM3 act ${r3.acts}회)`);
