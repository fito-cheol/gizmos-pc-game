import { useCallback, useEffect, useRef, useState } from "react";
import { api, onPush, type RoomPayload } from "./api";
import { ASSETS } from "./assets";
import {
applyGameUpdate,
destroyGame,
energyIconHtml,
helpHtml,
initGame,
} from "./game";

// 입력 필드 검증 속성 (원본 actionFields 매크로 대체 — 일반 객체).
const FIELDS = {
  createRoom: { name: { minLength: 1, maxLength: 12 } },
  joinRoom: { code: { minLength: 6, maxLength: 6 } },
};

type Session = { code: string; token: string };

const SESSION_KEY = "gizmos-mp-session";
const NAME_KEY = "gizmos-mp-name";

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session;
    return parsed.code && parsed.token ? parsed : null;
  } catch {
    return null;
  }
}

const DIFFICULTIES = [
  { value: "easy", label: "쉬움", sub: "AI가 자주 실수" },
  { value: "normal", label: "보통", sub: "균형 잡힌 대전" },
  { value: "hard", label: "어려움", sub: "견제·종료 타이밍까지" },
] as const;
type Difficulty = (typeof DIFFICULTIES)[number]["value"];

export function App() {
  const [session, setSession] = useState<Session | null>(() => loadSession());
  const [room, setRoom] = useState<RoomPayload | null>(null);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? "");
  const [joinCode, setJoinCode] = useState("");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [aiCount, setAiCount] = useState(1);
  const [mode, setMode] = useState<"solo" | "multi">("solo");
  const [soloAiCount, setSoloAiCount] = useState(3);
  const [firstPlayer, setFirstPlayer] = useState<"random" | "me" | "ai">("random");
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const lastSeqRef = useRef(0);
  const gameSessionRef = useRef(1);
  const appliedSigRef = useRef("");
  const gameRootRef = useRef<HTMLDivElement | null>(null);
  const gameMountedRef = useRef(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 4200);
  }, []);

  const applyPayload = useCallback((payload: RoomPayload) => {
    setRoom(payload);
    if (payload.status === "lobby") {
      appliedSigRef.current = "";
      return;
    }
    if (!payload.view) return;
    const freshEvents = (payload.events as { seq: number }[]).filter(
      (e) => e.seq > lastSeqRef.current,
    );
    if (payload.lastSeq > lastSeqRef.current) lastSeqRef.current = payload.lastSeq;
    const presenceSig = payload.seats.map((s) => (s.online ? "1" : "0")).join("");
    const sig = `${payload.version}|${presenceSig}|${gameSessionRef.current}`;
    if (!freshEvents.length && sig === appliedSigRef.current) return;
    appliedSigRef.current = sig;
    if (gameMountedRef.current) {
      applyGameUpdate(payload.view, freshEvents, {
        code: payload.code,
        mySeat: payload.mySeat,
        isHost: payload.isHost,
        seats: payload.seats,
        session: gameSessionRef.current,
      });
    } else {
      // 게임 화면이 아직 마운트되지 않았으면 마운트 직후 다시 적용한다.
      pendingPayloadRef.current = { payload, events: freshEvents };
    }
  }, []);
  const pendingPayloadRef = useRef<{ payload: RoomPayload; events: unknown[] } | null>(null);

  const poll = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    try {
      let payload = await api.getRoom({ code: s.code, token: s.token, sinceSeq: lastSeqRef.current });
      if (payload.lastSeq < lastSeqRef.current) {
        // 방장이 다시 시작해 이벤트 번호가 초기화된 경우
        lastSeqRef.current = 0;
        gameSessionRef.current += 1;
        appliedSigRef.current = "";
        payload = await api.getRoom({ code: s.code, token: s.token, sinceSeq: 0 });
      }
      if (sessionRef.current?.code === s.code) applyPayload(payload);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg.includes("방장이 나갔습니다")) {
        localStorage.removeItem(SESSION_KEY);
        setSession(null);
        setRoom(null);
        setError("방장이 나갔습니다. 방을 다시 만드세요.");
      } else if (msg.includes("참가자가 아닙니다") || msg.includes("방 코드가 없습니다")) {
        localStorage.removeItem(SESSION_KEY);
        setSession(null);
        setRoom(null);
        setError("이전 방에 다시 들어갈 수 없어 처음 화면으로 돌아왔습니다.");
      }
      // 그 외 일시적 오류는 다음 폴링에서 회복한다.
    }
  }, [applyPayload]);

  useEffect(() => {
    if (!session) return;
    void poll();
    const id = window.setInterval(() => void poll(), 1200);
    return () => window.clearInterval(id);
  }, [session, poll]);

  // 호스트 push: 상태가 바뀌면 폴링을 기다리지 않고 바로 반영한다.
  useEffect(() => {
    return onPush((payload) => {
      if (sessionRef.current?.code === payload.code) applyPayload(payload);
    });
  }, [applyPayload]);

  const inGame = !!room && room.status !== "lobby";

  const handleChoice = useCallback(
    async (choice: unknown) => {
      const s = sessionRef.current;
      if (!s) return;
      try {
        const payload = await api.act({
          code: s.code,
          token: s.token,
          choice,
          sinceSeq: lastSeqRef.current,
        });
        applyPayload(payload);
      } catch (e) {
        showToast(e instanceof Error ? e.message : "행동을 적용하지 못했습니다.");
        void poll();
      }
    },
    [applyPayload, poll, showToast],
  );

  const handleLeave = useCallback(async () => {
    const s = sessionRef.current;
    if (s) {
      try {
        await api.leaveRoom({ code: s.code, token: s.token });
      } catch {
        /* 이미 사라진 방이면 그대로 나간다 */
      }
    }
    localStorage.removeItem(SESSION_KEY);
    lastSeqRef.current = 0;
    appliedSigRef.current = "";
    setSession(null);
    setRoom(null);
    setError("");
  }, []);

  const handleRematch = useCallback(async () => {
    const s = sessionRef.current;
    if (!s) return;
    try {
      const payload = await api.startGame({ code: s.code, token: s.token });
      lastSeqRef.current = 0;
      gameSessionRef.current += 1;
      appliedSigRef.current = "";
      applyPayload(payload);
    } catch (e) {
      showToast(e instanceof Error ? e.message : "다시 시작하지 못했습니다.");
    }
  }, [applyPayload, showToast]);

  const callbacksRef = useRef({ handleChoice, handleLeave, handleRematch });
  callbacksRef.current = { handleChoice, handleLeave, handleRematch };

  useEffect(() => {
    if (!inGame || !gameRootRef.current) return;
    // 시작 화면에서 스크롤한 위치가 그대로 남아 게임 탁자가 화면 밖에
    // 있지 않도록, 게임에 들어갈 때만 맨 위로 올린다 (턴 전환 때는 안 움직임).
    window.scrollTo(0, 0);
    initGame(gameRootRef.current, {
      onChoice: (choice: unknown) => callbacksRef.current.handleChoice(choice),
      onLeave: () => void callbacksRef.current.handleLeave(),
      onRematch: () => void callbacksRef.current.handleRematch(),
    });
    gameMountedRef.current = true;
    const pending = pendingPayloadRef.current;
    if (pending?.payload.view) {
      applyGameUpdate(pending.payload.view, pending.events, {
        code: pending.payload.code,
        mySeat: pending.payload.mySeat,
        isHost: pending.payload.isHost,
        seats: pending.payload.seats,
        session: gameSessionRef.current,
      });
      pendingPayloadRef.current = null;
    } else {
      void poll();
    }
    return () => {
      gameMountedRef.current = false;
      destroyGame();
    };
  }, [inGame, poll]);

  function requireName(): string | null {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("이름을 먼저 입력하세요. 게임에서 이 이름으로 표시됩니다.");
      return null;
    }
    localStorage.setItem(NAME_KEY, trimmed);
    return trimmed;
  }

  async function createRoom() {
    const trimmed = requireName();
    if (!trimmed || busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await api.createRoom({ name: trimmed, difficulty, aiCount });
      const s = { code: res.code, token: res.token };
      localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      lastSeqRef.current = 0;
      appliedSigRef.current = "";
      setSession(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "방을 만들지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function startSolo() {
    if (busy) return;
    const trimmed = name.trim() || "나";
    localStorage.setItem(NAME_KEY, trimmed);
    setBusy(true);
    setError("");
    try {
      const res = await api.startSolo({
        name: trimmed,
        difficulty,
        aiCount: soloAiCount,
        firstPlayer,
      });
      const s = { code: res.code, token: res.token };
      localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      lastSeqRef.current = 0;
      gameSessionRef.current += 1;
      appliedSigRef.current = "";
      setSession(s);
      applyPayload(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "솔로 게임을 시작하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function joinRoom() {
    const trimmed = requireName();
    if (!trimmed || busy) return;
    const code = joinCode.trim().toUpperCase();
    if (code.length < 4) {
      setError("방 코드를 입력하세요. 방을 만든 사람에게 받은 6자리 코드입니다.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await api.joinRoom({ code, name: trimmed });
      const s = { code: res.code, token: res.token };
      localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      lastSeqRef.current = 0;
      appliedSigRef.current = "";
      setSession(s);
    } catch (e) {
      setError(e instanceof Error ? e.message : "방에 들어가지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  async function lobbyAction(fn: () => Promise<RoomPayload>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      applyPayload(await fn());
    } catch (e) {
      setError(e instanceof Error ? e.message : "요청을 처리하지 못했습니다.");
      void poll();
    } finally {
      setBusy(false);
    }
  }

  async function copyCode() {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(`방 코드: ${room.code}`);
    }
  }

  const offlineHumans =
    room && room.status === "playing" && room.isHost
      ? room.seats
          .map((s, i) => ({ ...s, seat: i }))
          .filter((s) => !s.isAI && !s.me && !s.online)
      : [];

  return (
    <div>
      {toast && (
        <div className="toast" role="alert">
          {toast}
        </div>
      )}

      {inGame && room ? (
        <div>
          {offlineHumans.length > 0 && (
            <div className="lobby-wrap" style={{ paddingBottom: 0 }}>
              <div className="convert-bar">
                <span>접속이 끊긴 참가자가 있어요. 게임이 멈추지 않게 AI로 대체할 수 있습니다.</span>
                {offlineHumans.map((s) => (
                  <button
                    key={s.seat}
                    type="button"
                    onClick={() =>
                      void lobbyAction(() =>
                        api.convertToAi({
                          code: room.code,
                          token: session!.token,
                          seat: s.seat,
                          sinceSeq: lastSeqRef.current,
                        }),
                      )
                    }
                  >
                    {s.name} AI로 대체
                  </button>
                ))}
              </div>
            </div>
          )}
          <div id="game-root" ref={gameRootRef} />
        </div>
      ) : session && room && room.status === "lobby" ? (
        <div className="lobby-wrap">
          <div className="sheet lobby-sheet">
            <h2 style={{ textAlign: "center", marginBottom: 0 }}>대기실</h2>
            <p className="lobby-note" style={{ textAlign: "center", margin: "4px 0 0" }}>
              친구에게 이 방 코드를 알려주세요. 같은 링크에서 코드를 입력하면 들어옵니다.
            </p>
            <div className="room-code" aria-label={`방 코드 ${room.code}`}>
              {room.code}
            </div>
            <button type="button" className="ghostbtn" onClick={() => void copyCode()}>
              {copied ? "복사됐어요!" : "방 코드 복사"}
            </button>

            <div className="seat-list" aria-label="참가자 목록">
              {room.seats.map((s, i) => (
                <div key={i} className={`seat-row${s.me ? " me" : ""}`}>
                  <span className={`seat-dot${s.online ? " on" : ""}`} aria-hidden="true" />
                  <span className="seat-name">{s.name}</span>
                  {s.host && <span className="seat-tag">방장</span>}
                  {s.isAI && <span className="seat-tag">AI</span>}
                  {!s.isAI && !s.online && <span className="seat-tag">자리 비움</span>}
                  {room.isHost && !s.me && (
                    <button
                      type="button"
                      className="seat-remove"
                      aria-label={`${s.name} 자리 비우기`}
                      onClick={() =>
                        void lobbyAction(() =>
                          api.removeSeat({ code: room.code, token: session.token, seat: i }),
                        )
                      }
                    >
                      비우기
                    </button>
                  )}
                </div>
              ))}
              {Array.from({ length: 4 - room.seats.length }).map((_, i) => (
                <div key={`empty-${i}`} className="seat-row" style={{ opacity: 0.45 }}>
                  <span className="seat-dot" aria-hidden="true" />
                  <span className="seat-name">빈자리</span>
                </div>
              ))}
            </div>

            {error && (
              <div className="lobby-error" role="alert">
                {error}
              </div>
            )}

            {room.isHost ? (
              <>
                <div className="optlabel">AI 난이도</div>
                <div className="seg" role="group" aria-label="AI 난이도">
                  {DIFFICULTIES.map((d) => (
                    <button
                      key={d.value}
                      type="button"
                      className={room.difficulty === d.value ? "sel" : ""}
                      aria-pressed={room.difficulty === d.value}
                      onClick={() =>
                        void lobbyAction(() =>
                          api.setDifficulty({
                            code: room.code,
                            token: session.token,
                            difficulty: d.value,
                          }),
                        )
                      }
                    >
                      {d.label}
                      <small>{d.sub}</small>
                    </button>
                  ))}
                </div>
                {room.seats.length < 4 && (
                  <button
                    type="button"
                    className="ghostbtn"
                    disabled={busy}
                    onClick={() =>
                      void lobbyAction(() =>
                        api.addAi({ code: room.code, token: session.token }),
                      )
                    }
                  >
                    AI 자리 추가
                  </button>
                )}
                <button
                  type="button"
                  className="bigbtn"
                  disabled={busy || room.seats.length < 2}
                  onClick={() =>
                    void lobbyAction(async () => {
                      const payload = await api.startGame({
                        code: room.code,
                        token: session.token,
                      });
                      lastSeqRef.current = 0;
                      gameSessionRef.current += 1;
                      appliedSigRef.current = "";
                      return payload;
                    })
                  }
                >
                  {room.seats.length < 2 ? "2명 이상 모이면 시작할 수 있어요" : "게임 시작"}
                </button>
              </>
            ) : (
              <p className="lobby-note" style={{ textAlign: "center" }}>
                방장이 게임을 시작하기를 기다리는 중입니다…
              </p>
            )}
            <button type="button" className="ghostbtn" onClick={() => void handleLeave()}>
              방 나가기
            </button>
          </div>
        </div>
      ) : (
        <div className="lobby-wrap">
          <div className="sheet lobby-sheet">
            <div className="start-hero">
              <img
                src={ASSETS["bg-lab.jpg"]}
                alt="에너지 구슬 디스펜서가 있는 발명가 작업실 일러스트"
                draggable={false}
              />
              <h1>
                기즈모 <span>3D</span>
              </h1>
            </div>
            <div
              className="start-marbles"
              aria-hidden="true"
              dangerouslySetInnerHTML={{
                __html: ["red", "yellow", "blue", "black"].map(energyIconHtml).join(""),
              }}
            />
            {session && !room && (
              <p className="lobby-note">이전 방에 다시 연결하는 중입니다…</p>
            )}
            {error && (
              <div className="lobby-error" role="alert">
                {error}
              </div>
            )}

            <label className="field-label" htmlFor="player-name">
              내 이름
            </label>
            <input
              id="player-name"
              className="text-input"
              {...FIELDS.createRoom.name}
              value={name}
              placeholder="예: 철수"
              autoComplete="nickname"
              onChange={(e) => setName(e.target.value)}
            />

            <div className="optlabel">플레이 방식</div>
            <div className="seg" role="group" aria-label="플레이 방식">
              <button
                type="button"
                className={mode === "solo" ? "sel" : ""}
                aria-pressed={mode === "solo"}
                onClick={() => setMode("solo")}
              >
                솔로 플레이<small>AI와 혼자 대전</small>
              </button>
              <button
                type="button"
                className={mode === "multi" ? "sel" : ""}
                aria-pressed={mode === "multi"}
                onClick={() => setMode("multi")}
              >
                멀티플레이<small>방 코드로 친구와 대전</small>
              </button>
            </div>

            <div className="optlabel">AI 난이도</div>
            <div className="seg" role="group" aria-label="AI 난이도">
              {DIFFICULTIES.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  className={difficulty === d.value ? "sel" : ""}
                  aria-pressed={difficulty === d.value}
                  onClick={() => setDifficulty(d.value)}
                >
                  {d.label}
                  <small>{d.sub}</small>
                </button>
              ))}
            </div>

            {mode === "solo" ? (
              <>
                <div className="optlabel">AI 상대 수</div>
                <div className="seg" role="group" aria-label="AI 상대 수">
                  {[1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={soloAiCount === n ? "sel" : ""}
                      aria-pressed={soloAiCount === n}
                      onClick={() => setSoloAiCount(n)}
                    >
                      AI {n}명
                    </button>
                  ))}
                </div>
                <div className="optlabel">선공</div>
                <div className="seg" role="group" aria-label="선공">
                  {(
                    [
                      { value: "random", label: "랜덤" },
                      { value: "me", label: "내가 먼저" },
                      { value: "ai", label: "AI 먼저" },
                    ] as const
                  ).map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      className={firstPlayer === o.value ? "sel" : ""}
                      aria-pressed={firstPlayer === o.value}
                      onClick={() => setFirstPlayer(o.value)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <button type="button" className="bigbtn" disabled={busy} onClick={() => void startSolo()}>
                  솔로 게임 시작
                </button>
              </>
            ) : (
              <>
                <div className="optlabel">AI 자리 (방을 만들 때 함께 앉힙니다)</div>
                <div className="seg" role="group" aria-label="AI 자리 수">
                  {[0, 1, 2, 3].map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={aiCount === n ? "sel" : ""}
                      aria-pressed={aiCount === n}
                      onClick={() => setAiCount(n)}
                    >
                      AI {n}명
                    </button>
                  ))}
                </div>
                <button type="button" className="bigbtn" disabled={busy} onClick={() => void createRoom()}>
                  방 만들기
                </button>

                <div className="divider">또는 코드로 입장</div>
                <label className="field-label" htmlFor="room-code-input">
                  방 코드
                </label>
                <input
                  id="room-code-input"
                  className="text-input code-input"
                  {...FIELDS.joinRoom.code}
                  value={joinCode}
                  placeholder="ABC123"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void joinRoom();
                  }}
                />
                <button type="button" className="bigbtn" disabled={busy} onClick={() => void joinRoom()}>
                  코드로 입장
                </button>
              </>
            )}
            <button type="button" className="ghostbtn" onClick={() => setShowHelp(true)}>
              규칙 설명서 보기
            </button>
          </div>
          {showHelp && (
            <div className="overlay">
              <div className="sheet">
                <h2>기즈모 규칙</h2>
                <div className="rules" dangerouslySetInnerHTML={{ __html: helpHtml() }} />
                <button type="button" className="bigbtn" onClick={() => setShowHelp(false)}>
                  닫기
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
