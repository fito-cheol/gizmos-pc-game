// 기즈모 온라인 멀티플레이 — 브라우저 내 호스트 (순수 TypeScript, 서버 없음).
//
// 원본 server/src/actions.ts의 동작을 그대로 재현한 인메모리 구현이다.
// 차이점: drizzle/SQLite 대신 Map, zod 대신 손으로 쓴 검증, ctx.invalidateQueries
// 없음 (호스트가 PeerJS로 직접 push한다). engine.ts는 그대로 가져와 쓴다.

import {
  AI_PROFILES,
  ChoiceError,
  advanceAI,
  applyChoice,
  createGame,
  publicView,
} from "./engine";

// 엔진 헬퍼 re-export (서버 테스트/시뮬레이션용).
export {
  ChoiceError,
  advanceAI,
  applyChoice,
  createGame,
  publicView,
  canAfford,
  mainActionAvailability,
  stats,
} from "./engine";

export type Difficulty = "easy" | "normal" | "hard";
export type FirstPlayer = "random" | "me" | "ai";

export type Seat = {
  name: string;
  token: string | null;
  isAI: boolean;
  style: string;
  host: boolean;
  lastSeen: number;
};

export type RoomStatus = "lobby" | "playing" | "finished";

export type Room = {
  code: string;
  status: RoomStatus;
  difficulty: Difficulty;
  seats: Seat[];
  state: any | null;
  events: any[];
  version: number;
  createdAt: number;
  updatedAt: number;
};

export type SeatView = {
  name: string;
  isAI: boolean;
  style: string;
  host: boolean;
  online: boolean;
  me: boolean;
};

export type RoomPayload = {
  code: string;
  status: string;
  difficulty: string;
  version: number;
  mySeat: number;
  isHost: boolean;
  seats: SeatView[];
  view: any | null;
  events: any[];
  lastSeq: number;
};

export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const PRESENCE_MS = 20_000;
export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_EVENTS = 600;

function newCode(): string {
  let s = "";
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  for (const b of buf) s += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return s;
}

function newToken(): string {
  const buf = new Uint8Array(18);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().slice(0, 12);
}

function aiSeat(existing: Seat[]): Seat {
  const usedStyles = new Set(existing.filter((s) => s.isAI).map((s) => s.style));
  const profile =
    AI_PROFILES.find((p) => !usedStyles.has(p.style)) ??
    AI_PROFILES[existing.length % 3]!;
  return {
    name: profile.name,
    token: null,
    isAI: true,
    style: profile.style,
    host: false,
    lastSeen: Date.now(),
  };
}

/* ---------- 입력 검증 (원본 zod 스키마와 같은 메시지) ---------- */

function nameField(name: unknown): string {
  if (typeof name !== "string") throw new Error("이름을 입력하세요.");
  const v = name.trim();
  if (v.length < 1) throw new Error("이름을 입력하세요.");
  if (v.length > 12) throw new Error("이름은 12자까지입니다.");
  return v;
}

function codeField(code: unknown): string {
  if (typeof code !== "string") throw new Error("방 코드를 입력하세요.");
  const v = code.trim();
  if (v.length !== 6) throw new Error("방 코드는 6자리입니다.");
  return v.toUpperCase();
}

function tokenField(token: unknown): string {
  if (typeof token !== "string" || token.length < 8 || token.length > 80) {
    throw new Error("이 방의 참가자가 아닙니다. 다시 입장하세요.");
  }
  return token;
}

function difficultyField(d: unknown): Difficulty {
  if (d === "easy" || d === "normal" || d === "hard") return d;
  throw new Error("난이도가 올바르지 않습니다.");
}

function intField(v: unknown, min: number, max: number, label: string): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    throw new Error(`${label}이(가) 올바르지 않습니다.`);
  }
  return v;
}

function sinceSeqField(v: unknown): number {
  if (v === undefined) return 0;
  return intField(v, 0, Number.MAX_SAFE_INTEGER, "sinceSeq");
}

/* ---------- 호스트 ---------- */

export class LocalHost {
  private rooms = new Map<string, Room>();

  get roomCount(): number {
    return this.rooms.size;
  }

  hasRoom(code: string): boolean {
    return this.rooms.has(code.toUpperCase());
  }

  /** 해당 방에 이 토큰의 자리가 있는가 (로컬 라우팅 판단용). */
  hasSeat(code: string, token: string): boolean {
    const room = this.rooms.get(code.toUpperCase());
    return !!room && room.seats.some((s) => s.token && s.token === token);
  }

  deleteRoom(code: string): void {
    this.rooms.delete(code.toUpperCase());
  }

  private pruneExpired(): void {
    const cutoff = Date.now() - ROOM_TTL_MS;
    for (const [code, room] of this.rooms) {
      if (room.updatedAt < cutoff) this.rooms.delete(code);
    }
  }

  private loadRoom(code: string): Room {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) throw new Error("그런 방 코드가 없습니다. 코드를 다시 확인하세요.");
    return room;
  }

  private seatIndexOf(seats: Seat[], token: string): number {
    return seats.findIndex((s) => s.token && s.token === token);
  }

  private saveRoom(room: Room): Room {
    room.version += 1;
    room.updatedAt = Date.now();
    return room;
  }

  private payload(room: Room, mySeat: number, sinceSeq: number): RoomPayload {
    const now = Date.now();
    const seats = room.seats;
    return {
      code: room.code,
      status: room.status,
      difficulty: room.difficulty,
      version: room.version,
      mySeat,
      isHost: mySeat >= 0 && !!seats[mySeat]?.host,
      seats: seats.map((s, i) => ({
        name: s.name,
        isAI: s.isAI,
        style: s.style,
        host: s.host,
        online: s.isAI || now - s.lastSeen < PRESENCE_MS,
        me: i === mySeat,
      })),
      view: room.state ? publicView(room.state, mySeat) : null,
      events: room.events.filter((e) => e.seq > sinceSeq),
      lastSeq: room.events.length ? room.events[room.events.length - 1]!.seq : 0,
    };
  }

  /** PeerJS push용: 토큰으로 방 payload를 만든다 (없으면 null). */
  payloadForToken(code: string, token: string, sinceSeq = 0): RoomPayload | null {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0) return null;
    return this.payload(room, mySeat, sinceSeq);
  }

  createRoom(args: { name: string; difficulty?: Difficulty; aiCount?: number }): {
    code: string;
    token: string;
    seat: number;
  } {
    this.pruneExpired();
    const name = nameField(args.name);
    const difficulty = args.difficulty === undefined ? "normal" : difficultyField(args.difficulty);
    const aiCount = args.aiCount === undefined ? 0 : intField(args.aiCount, 0, 3, "AI 수");
    const token = newToken();
    const seats: Seat[] = [
      { name: cleanName(name), token, isAI: false, style: "balance", host: true, lastSeen: Date.now() },
    ];
    for (let i = 0; i < aiCount; i++) seats.push(aiSeat(seats));
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newCode();
      if (this.rooms.has(code)) continue;
      const now = Date.now();
      this.rooms.set(code, {
        code,
        status: "lobby",
        difficulty,
        seats,
        state: null,
        events: [],
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      return { code, token, seat: 0 };
    }
    throw new Error("방을 만들지 못했습니다. 다시 시도하세요.");
  }

  startSolo(args: {
    name: string;
    difficulty?: Difficulty;
    aiCount?: number;
    firstPlayer?: FirstPlayer;
  }): RoomPayload & { token: string } {
    this.pruneExpired();
    const name = nameField(args.name);
    const difficulty = args.difficulty === undefined ? "normal" : difficultyField(args.difficulty);
    const aiCount = args.aiCount === undefined ? 3 : intField(args.aiCount, 1, 3, "AI 수");
    const firstPlayer: FirstPlayer = args.firstPlayer ?? "random";
    if (firstPlayer !== "random" && firstPlayer !== "me" && firstPlayer !== "ai") {
      throw new Error("선공 설정이 올바르지 않습니다.");
    }
    const token = newToken();
    const seats: Seat[] = [
      { name: cleanName(name), token, isAI: false, style: "balance", host: true, lastSeen: Date.now() },
    ];
    for (let i = 0; i < aiCount; i++) seats.push(aiSeat(seats));
    const firstSeat =
      firstPlayer === "me" ? 0 : firstPlayer === "ai" ? 1 + Math.floor(Math.random() * aiCount) : undefined;
    const { state, events } = createGame(
      seats.map((s) => ({ name: s.name, isAI: s.isAI, style: s.style })),
      difficulty,
      firstSeat,
    );
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newCode();
      if (this.rooms.has(code)) continue;
      const now = Date.now();
      const room: Room = {
        code,
        status: state.over ? "finished" : "playing",
        difficulty,
        seats,
        state,
        events: (events as unknown[]).slice(-MAX_EVENTS),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
      this.rooms.set(code, room);
      return { ...this.payload(room, 0, 0), token };
    }
    throw new Error("게임을 시작하지 못했습니다. 다시 시도하세요.");
  }

  joinRoom(args: { code: string; name: string }): { code: string; token: string; seat: number } {
    const code = codeField(args.code);
    const name = nameField(args.name);
    const room = this.loadRoom(code);
    if (room.status !== "lobby") throw new Error("이미 게임이 시작된 방입니다.");
    const seats = room.seats;
    if (seats.length >= 4) throw new Error("방이 가득 찼습니다 (최대 4명).");
    let clean = cleanName(name);
    if (seats.some((s) => s.name === clean)) {
      let n = 2;
      while (seats.some((s) => s.name === `${clean} ${n}`)) n++;
      clean = `${clean} ${n}`.slice(0, 12);
    }
    const token = newToken();
    seats.push({ name: clean, token, isAI: false, style: "balance", host: false, lastSeen: Date.now() });
    this.saveRoom(room);
    return { code: room.code, token, seat: seats.length - 1 };
  }

  getRoom(args: { code: string; token: string; sinceSeq?: number }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const sinceSeq = sinceSeqField(args.sinceSeq);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0) throw new Error("이 방의 참가자가 아닙니다. 다시 입장하세요.");
    const me = room.seats[mySeat]!;
    if (Date.now() - me.lastSeen > 5_000) {
      // 접속 표시만 갱신하므로 version은 올리지 않는다.
      me.lastSeen = Date.now();
    }
    return this.payload(room, mySeat, sinceSeq);
  }

  addAi(args: { code: string; token: string }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0 || !room.seats[mySeat]?.host) throw new Error("방장만 AI를 추가할 수 있습니다.");
    if (room.status !== "lobby") throw new Error("게임이 이미 시작됐습니다.");
    if (room.seats.length >= 4) throw new Error("자리가 가득 찼습니다 (최대 4명).");
    room.seats.push(aiSeat(room.seats));
    const next = this.saveRoom(room);
    return this.payload(next, mySeat, Number.MAX_SAFE_INTEGER);
  }

  removeSeat(args: { code: string; token: string; seat: number }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const seat = intField(args.seat, 0, 3, "자리");
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0 || !room.seats[mySeat]?.host) throw new Error("방장만 자리를 비울 수 있습니다.");
    if (room.status !== "lobby") throw new Error("게임 중에는 자리를 비울 수 없습니다. AI 대체를 사용하세요.");
    if (seat === mySeat || !room.seats[seat]) throw new Error("비울 수 없는 자리입니다.");
    room.seats.splice(seat, 1);
    const next = this.saveRoom(room);
    return this.payload(next, this.seatIndexOf(room.seats, token), Number.MAX_SAFE_INTEGER);
  }

  setDifficulty(args: { code: string; token: string; difficulty: Difficulty }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const difficulty = difficultyField(args.difficulty);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0 || !room.seats[mySeat]?.host) throw new Error("방장만 난이도를 바꿀 수 있습니다.");
    if (room.status !== "lobby") throw new Error("게임 중에는 난이도를 바꿀 수 없습니다.");
    room.difficulty = difficulty;
    const next = this.saveRoom(room);
    return this.payload(next, mySeat, Number.MAX_SAFE_INTEGER);
  }

  startGame(args: { code: string; token: string }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0 || !room.seats[mySeat]?.host) throw new Error("방장만 게임을 시작할 수 있습니다.");
    const solo = room.seats.every((s, i) => i === mySeat || s.isAI);
    if (room.status === "playing" && !solo) throw new Error("이미 진행 중인 게임입니다.");
    if (room.seats.length < 2) throw new Error("2명 이상 모여야 시작할 수 있습니다. AI 자리를 추가하세요.");
    const { state, events } = createGame(
      room.seats.map((s) => ({ name: s.name, isAI: s.isAI, style: s.style })),
      room.difficulty,
    );
    room.status = state.over ? "finished" : "playing";
    room.state = state;
    room.events = (events as unknown[]).slice(-MAX_EVENTS);
    const next = this.saveRoom(room);
    return this.payload(next, mySeat, 0);
  }

  act(args: { code: string; token: string; choice: unknown; sinceSeq?: number }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const sinceSeq = sinceSeqField(args.sinceSeq);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0) throw new Error("이 방의 참가자가 아닙니다.");
    if (!room.state) throw new Error("아직 게임이 시작되지 않았습니다.");
    const state = room.state;
    const events: unknown[] = [];
    try {
      applyChoice(state, mySeat, args.choice, events);
    } catch (e) {
      if (e instanceof ChoiceError) throw new Error(e.message);
      throw e;
    }
    advanceAI(state, events);
    room.events = [...room.events, ...events].slice(-MAX_EVENTS);
    room.seats[mySeat]!.lastSeen = Date.now();
    room.status = state.over ? "finished" : "playing";
    const next = this.saveRoom(room);
    return this.payload(next, mySeat, sinceSeq);
  }

  convertToAi(args: { code: string; token: string; seat: number; sinceSeq?: number }): RoomPayload {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const seat = intField(args.seat, 0, 3, "자리");
    const sinceSeq = sinceSeqField(args.sinceSeq);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0 || !room.seats[mySeat]?.host) throw new Error("방장만 AI로 대체할 수 있습니다.");
    const target = room.seats[seat];
    if (!target || target.isAI || seat === mySeat) throw new Error("대체할 수 없는 자리입니다.");
    if (!room.state) throw new Error("아직 게임이 시작되지 않았습니다.");
    const state = room.state;
    target.isAI = true;
    target.token = null;
    target.style = "balance";
    if (state.players[seat]) {
      state.players[seat].isAI = true;
      state.players[seat].style = "balance";
    }
    const events: unknown[] = [];
    advanceAI(state, events);
    room.events = [...room.events, ...events].slice(-MAX_EVENTS);
    room.status = state.over ? "finished" : "playing";
    const next = this.saveRoom(room);
    return this.payload(next, mySeat, sinceSeq);
  }

  leaveRoom(args: { code: string; token: string }): { ok: boolean } {
    const code = codeField(args.code);
    const token = tokenField(args.token);
    const room = this.loadRoom(code);
    const mySeat = this.seatIndexOf(room.seats, token);
    if (mySeat < 0) return { ok: true };
    if (room.status !== "lobby") {
      room.seats[mySeat]!.lastSeen = 0;
      this.saveRoom(room);
      return { ok: true };
    }
    const wasHost = room.seats[mySeat]!.host;
    room.seats.splice(mySeat, 1);
    if (!room.seats.some((s) => !s.isAI)) {
      this.rooms.delete(room.code);
      return { ok: true };
    }
    if (wasHost) {
      const nextHost = room.seats.find((s) => !s.isAI);
      if (nextHost) nextHost.host = true;
    }
    this.saveRoom(room);
    return { ok: true };
  }
}
