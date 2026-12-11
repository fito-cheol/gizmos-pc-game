// PeerJS 전송 계층 (무료 PeerJS 클라우드 0.peerjs.com, 계정/키 불필요).
//
// 프로토콜 (DataConnection 위 JSON):
//   게스트 -> 호스트  { type: "rpc", reqId, action, args }
//   호스트 -> 게스트  { type: "rpc-res", reqId, ok, result?, error? }
//   호스트 -> 게스트  { type: "push", payload }   // 상태가 바뀔 때마다 최신 방 payload
//
// 호스트 피어 id는 `gizmos3d-<방코드>` 로 고정돼 있어, 참가자는 방 코드만으로
// 호스트를 찾을 수 있다. 게스트 피어 id는 PeerJS가 무작위로 발급한다.

import { Peer } from "peerjs";
import type { DataConnection } from "peerjs";
import type { RoomPayload } from "../shared/host";

export const HOST_PEER_PREFIX = "gizmos3d-";
export const HOST_GONE_MESSAGE = "방장이 나갔습니다. 방을 다시 만드세요.";

export function hostPeerId(code: string): string {
  return `${HOST_PEER_PREFIX}${code.toUpperCase()}`;
}

type RpcRequest = { type: "rpc"; reqId: number; action: string; args: Record<string, unknown> };
type RpcResponse = { type: "rpc-res"; reqId: number; ok: boolean; result?: unknown; error?: string };
type PushMessage = { type: "push"; payload: RoomPayload };
type WireMessage = RpcRequest | RpcResponse | PushMessage;

const RPC_TIMEOUT_MS = 10_000;
const CONNECT_TIMEOUT_MS = 12_000;

/* ---------- 게스트 측 ---------- */

export class GuestLink {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private reqSeq = 0;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }
  >();
  private closed = false;
  code: string | null = null;

  onPush: ((payload: RoomPayload) => void) | null = null;
  onClose: (() => void) | null = null;

  get isOpen(): boolean {
    return !!this.conn?.open && !this.closed;
  }

  /** 호스트 피어에 연결한다. 호스트가 없으면 peer-unavailable 에러로 실패한다. */
  async connect(code: string): Promise<void> {
    const upper = code.toUpperCase();
    if (this.conn?.open && this.code === upper) return;
    this.close();
    this.closed = false;
    this.code = upper;
    const peer = new Peer();
    this.peer = peer;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(HOST_GONE_MESSAGE));
      }, CONNECT_TIMEOUT_MS);
      const fail = (err: Error) => {
        clearTimeout(timer);
        reject(err);
      };
      peer.on("error", (err: Error & { type?: string }) => {
        if (err.type === "peer-unavailable") fail(new Error(HOST_GONE_MESSAGE));
        else fail(new Error(err.message || HOST_GONE_MESSAGE));
      });
      peer.on("open", () => {
        const conn = peer.connect(hostPeerId(upper), { reliable: true });
        this.conn = conn;
        conn.on("open", () => {
          clearTimeout(timer);
          resolve();
        });
        conn.on("data", (data) => this.handleData(data as WireMessage));
        conn.on("close", () => this.handleClose());
        conn.on("error", () => this.handleClose());
        conn.on("iceStateChanged", (state) => {
          if (state === "disconnected" || state === "closed") this.handleClose();
        });
      });
    });
  }

  private handleData(data: WireMessage): void {
    if (!data || typeof data !== "object") return;
    if (data.type === "rpc-res") {
      const p = this.pending.get(data.reqId);
      if (!p) return;
      this.pending.delete(data.reqId);
      clearTimeout(p.timer);
      if (data.ok) p.resolve(data.result);
      else p.reject(new Error(data.error || "요청을 처리하지 못했습니다."));
    } else if (data.type === "push") {
      this.onPush?.(data.payload);
    }
  }

  private handleClose(): void {
    if (this.closed) return;
    this.closed = true;
    this.conn = null;
    this.failPending(new Error(HOST_GONE_MESSAGE));
    this.onClose?.();
  }

  private failPending(err: Error): void {
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }

  rpc(action: string, args: Record<string, unknown>): Promise<unknown> {
    if (!this.conn?.open) return Promise.reject(new Error(HOST_GONE_MESSAGE));
    const reqId = ++this.reqSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error("방장 응답이 없습니다. 잠시 후 다시 시도하세요."));
      }, RPC_TIMEOUT_MS);
      this.pending.set(reqId, { resolve, reject, timer });
      try {
        this.conn!.send({ type: "rpc", reqId, action, args } satisfies RpcRequest);
      } catch (e) {
        this.pending.delete(reqId);
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error("전송하지 못했습니다."));
      }
    });
  }

  close(): void {
    this.closed = true;
    this.failPending(new Error(HOST_GONE_MESSAGE));
    try {
      this.conn?.close();
    } catch {
      /* 무시 */
    }
    try {
      this.peer?.destroy();
    } catch {
      /* 무시 */
    }
    this.conn = null;
    this.peer = null;
    this.code = null;
  }
}

/* ---------- 호스트 측 ---------- */

export type HostRequestHandler = (
  action: string,
  args: Record<string, unknown>,
  conn: DataConnection,
) => Promise<unknown>;

export class HostLink {
  private peer: Peer | null = null;
  private conns = new Map<string, { conn: DataConnection; token: string | null; code: string | null }>();
  onRequest: HostRequestHandler | null = null;

  get isOpen(): boolean {
    return !!this.peer && !this.peer.destroyed;
  }

  /** `gizmos3d-<코드>` 피어를 연다. 이미 같은 코드의 호스트가 있으면 실패한다. */
  async start(code: string): Promise<void> {
    const id = hostPeerId(code);
    const peer = new Peer(id);
    this.peer = peer;
    await new Promise<void>((resolve, reject) => {
      peer.on("open", () => resolve());
      peer.on("error", (err: Error & { type?: string }) => {
        if (err.type === "unavailable-id") {
          reject(new Error("이미 같은 방 코드를 쓰는 방장이 있습니다."));
        } else {
          reject(new Error(err.message || "Peer 연결을 열지 못했습니다."));
        }
      });
      peer.on("connection", (conn) => this.attach(conn));
      peer.on("disconnected", () => {
        // 클라우드와 끊기면 재연결을 시도한다 (피어 id 유지).
        try {
          peer.reconnect();
        } catch {
          /* 무시 */
        }
      });
    });
  }

  private attach(conn: DataConnection): void {
    const entry = { conn, token: null as string | null, code: null as string | null };
    this.conns.set(conn.peer, entry);
    conn.on("data", async (data) => {
      const msg = data as WireMessage;
      if (!msg || typeof msg !== "object" || msg.type !== "rpc") return;
      try {
        const result = await this.onRequest?.(msg.action, msg.args, conn);
        if (conn.open) conn.send({ type: "rpc-res", reqId: msg.reqId, ok: true, result } satisfies RpcResponse);
      } catch (e) {
        if (conn.open) {
          conn.send({
            type: "rpc-res",
            reqId: msg.reqId,
            ok: false,
            error: e instanceof Error ? e.message : "요청을 처리하지 못했습니다.",
          } satisfies RpcResponse);
        }
      }
    });
    const drop = () => this.conns.delete(conn.peer);
    conn.on("close", drop);
    conn.on("error", drop);
  }

  /** 이 연결이 어떤 방/토큰의 참가자인지 기록한다 (push 대상 판별용). */
  setConnIdentity(conn: DataConnection, code: string, token: string): void {
    const entry = this.conns.get(conn.peer);
    if (entry) {
      entry.code = code.toUpperCase();
      entry.token = token;
    }
  }

  /** 연결된 모든 참가자에게 각자의 최신 payload를 보낸다. */
  broadcast(getPayload: (code: string, token: string) => RoomPayload | null): void {
    for (const [, entry] of this.conns) {
      if (!entry.conn.open || !entry.code || !entry.token) continue;
      const payload = getPayload(entry.code, entry.token);
      if (!payload) continue;
      try {
        entry.conn.send({ type: "push", payload } satisfies PushMessage);
      } catch {
        /* 끊긴 연결은 다음 정리 때 제거된다 */
      }
    }
  }

  stop(): void {
    for (const [, entry] of this.conns) {
      try {
        entry.conn.close();
      } catch {
        /* 무시 */
      }
    }
    this.conns.clear();
    try {
      this.peer?.destroy();
    } catch {
      /* 무시 */
    }
    this.peer = null;
  }
}
