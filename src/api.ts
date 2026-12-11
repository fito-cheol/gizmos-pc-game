// PeerJS 기반 RPC 클라이언트. 원본 Hatch `createActionClient`와 같은
// 11개 액션 인터페이스를 제공하지만, 서버가 없다.
//
// 라우팅:
//   - 솔로 / 내가 방장인 방: 이 탭의 LocalHost를 직접 호출 (네트워크 없음).
//   - 참가자: 방 코드로 `gizmos3d-<코드>` 호스트 피어에 연결해 RPC로 호출.
//     App의 1.2초 폴링은 그대로 유지되며, 호스트의 push도 받는다.
//   - 새로고침 후 재입장: 세션(localStorage)은 App이 들고 있고, getRoom 때
//     로컬에 방이 없으면 게스트 연결을 다시 맺는다.
//
// 호스트가 나가면(탭 닫힘/새로고침) 방은 종료된다. 게스트는 폴링 재시도로
// 재연결을 시도하고, 3회 연속 실패하면 "방장이 나갔습니다" 안내를 받는다.

import { LocalHost } from "../shared/host";
import type { RoomPayload } from "../shared/host";
import { GuestLink, HostLink, HOST_GONE_MESSAGE } from "./peer";
import type { DataConnection } from "peerjs";

export type { RoomPayload };
export type ApiResponse<_T, _K> = RoomPayload;

export type Difficulty = "easy" | "normal" | "hard";
export type FirstPlayer = "random" | "me" | "ai";

const HOST_UNAVAILABLE = "이미 같은 방 코드를 쓰는 방장이 있습니다.";
const NO_ROOM_MESSAGE = "그런 방 코드가 없습니다. 코드를 다시 확인하세요.";
const MAX_GUEST_FAILURES = 3;

const local = new LocalHost();
const guest = new GuestLink();
const hostLink = new HostLink();

type PushListener = (payload: RoomPayload) => void;
const pushListeners = new Set<PushListener>();

/** 호스트 push를 구독한다. App이 applyPayload에 연결한다. */
export function onPush(cb: PushListener): () => void {
  pushListeners.add(cb);
  return () => {
    pushListeners.delete(cb);
  };
}

function emitPush(payload: RoomPayload): void {
  for (const cb of pushListeners) {
    try {
      cb(payload);
    } catch {
      /* 리스너 오류는 무시 */
    }
  }
}

guest.onPush = (payload) => emitPush(payload);

let guestFailures = 0;

/* ---------- 호스트 측 RPC 처리 ---------- */

const MUTATING = new Set([
  "joinRoom",
  "addAi",
  "removeSeat",
  "setDifficulty",
  "startGame",
  "act",
  "convertToAi",
  "leaveRoom",
]);

function dispatch(action: string, args: Record<string, unknown>): unknown {
  switch (action) {
    case "createRoom":
      return local.createRoom(args as never);
    case "startSolo":
      return local.startSolo(args as never);
    case "joinRoom":
      return local.joinRoom(args as never);
    case "getRoom":
      return local.getRoom(args as never);
    case "addAi":
      return local.addAi(args as never);
    case "removeSeat":
      return local.removeSeat(args as never);
    case "setDifficulty":
      return local.setDifficulty(args as never);
    case "startGame":
      return local.startGame(args as never);
    case "act":
      return local.act(args as never);
    case "convertToAi":
      return local.convertToAi(args as never);
    case "leaveRoom":
      return local.leaveRoom(args as never);
    default:
      throw new Error(`알 수 없는 액션입니다: ${action}`);
  }
}

function broadcastPush(): void {
  if (!hostLink.isOpen) return;
  hostLink.broadcast((code, token) => local.payloadForToken(code, token, 0));
}

hostLink.onRequest = async (action, args, conn: DataConnection) => {
  const result = dispatch(action, args);
  // 참가자 연결에 방/토큰을 기록해 두면 이후 push 대상이 된다.
  if (typeof args.code === "string" && typeof args.token === "string") {
    hostLink.setConnIdentity(conn, args.code, args.token);
  }
  if (action === "joinRoom") {
    const r = result as { code: string; token: string };
    hostLink.setConnIdentity(conn, r.code, r.token);
  }
  if (MUTATING.has(action)) broadcastPush();
  return result;
};

/* ---------- 라우팅 ---------- */

async function ensureGuest(code: string): Promise<void> {
  if (guest.isOpen) return;
  await guest.connect(code);
}

/** 로컬 방에 자리가 있으면 로컬, 없으면 게스트 RPC로 보낸다. */
async function routed<T>(action: string, args: Record<string, unknown>): Promise<T> {
  const code = args.code as string | undefined;
  const token = args.token as string | undefined;
  if (code && token && local.hasSeat(code, token)) {
    const result = dispatch(action, args) as T;
    if (MUTATING.has(action)) broadcastPush();
    guestFailures = 0;
    return result;
  }
  // 로컬에 방이 없는데 게스트 연결도 아직이면, 호스트 피어에 붙어 본다.
  if (!code) throw new Error(NO_ROOM_MESSAGE);
  try {
    await ensureGuest(code);
    const result = (await guest.rpc(action, args)) as T;
    guestFailures = 0;
    return result;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // 호스트가 없는 방 코드 / 참가자가 아님은 그대로 전달한다.
    if (msg.includes("참가자가 아닙니다") || msg.includes("방 코드가 없습니다")) throw e;
    guestFailures += 1;
    if (guestFailures >= MAX_GUEST_FAILURES) throw new Error(HOST_GONE_MESSAGE);
    throw e;
  }
}

async function startHostPeer(code: string): Promise<void> {
  await hostLink.start(code);
}

/* ---------- 공개 API (원본 11개 액션과 동일) ---------- */

export const api = {
  async createRoom(args: { name: string; difficulty?: Difficulty; aiCount?: number }): Promise<{
    code: string;
    token: string;
    seat: number;
  }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const res = local.createRoom(args);
      try {
        await startHostPeer(res.code);
        guestFailures = 0;
        return res;
      } catch (e) {
        // 피어 id 충돌(같은 코드의 방장이 이미 있음): 방을 버리고 새 코드로 재시도.
        local.deleteRoom(res.code);
        if (e instanceof Error && e.message === HOST_UNAVAILABLE && attempt < 4) continue;
        throw e;
      }
    }
    throw new Error("방을 만들지 못했습니다. 다시 시도하세요.");
  },

  async startSolo(args: {
    name: string;
    difficulty?: Difficulty;
    aiCount?: number;
    firstPlayer?: FirstPlayer;
  }): Promise<RoomPayload & { token: string }> {
    guest.close();
    hostLink.stop();
    return local.startSolo(args);
  },

  async joinRoom(args: { code: string; name: string }): Promise<{
    code: string;
    token: string;
    seat: number;
  }> {
    try {
      await ensureGuest(args.code);
    } catch {
      throw new Error(NO_ROOM_MESSAGE);
    }
    return (await guest.rpc("joinRoom", args as unknown as Record<string, unknown>)) as {
      code: string;
      token: string;
      seat: number;
    };
  },

  async getRoom(args: { code: string; token: string; sinceSeq?: number }): Promise<RoomPayload> {
    return routed<RoomPayload>("getRoom", args as unknown as Record<string, unknown>);
  },

  async addAi(args: { code: string; token: string }): Promise<RoomPayload> {
    return routed<RoomPayload>("addAi", args as unknown as Record<string, unknown>);
  },

  async removeSeat(args: { code: string; token: string; seat: number }): Promise<RoomPayload> {
    return routed<RoomPayload>("removeSeat", args as unknown as Record<string, unknown>);
  },

  async setDifficulty(args: {
    code: string;
    token: string;
    difficulty: Difficulty;
  }): Promise<RoomPayload> {
    return routed<RoomPayload>("setDifficulty", args as unknown as Record<string, unknown>);
  },

  async startGame(args: { code: string; token: string }): Promise<RoomPayload> {
    return routed<RoomPayload>("startGame", args as unknown as Record<string, unknown>);
  },

  async act(args: {
    code: string;
    token: string;
    choice: unknown;
    sinceSeq?: number;
  }): Promise<RoomPayload> {
    return routed<RoomPayload>("act", args as unknown as Record<string, unknown>);
  },

  async convertToAi(args: {
    code: string;
    token: string;
    seat: number;
    sinceSeq?: number;
  }): Promise<RoomPayload> {
    return routed<RoomPayload>("convertToAi", args as unknown as Record<string, unknown>);
  },

  async leaveRoom(args: { code: string; token: string }): Promise<{ ok: boolean }> {
    const wasHostPeer = hostLink.isOpen;
    const isLocal = local.hasSeat(args.code, args.token);
    try {
      if (isLocal) {
        return local.leaveRoom(args);
      }
      await ensureGuest(args.code);
      return (await guest.rpc("leaveRoom", args as unknown as Record<string, unknown>)) as {
        ok: boolean;
      };
    } finally {
      // 게스트는 연결을 끊고, 방장은 피어를 내려 방을 종료한다.
      guest.close();
      if (wasHostPeer) hostLink.stop();
      guestFailures = 0;
    }
  },
};
