// 기즈모 3D 스탠드얼론 서버 (Node, 의존성 0개).
//
//   node server/server.mjs          (기본 포트 3000, PORT 환경변수로 변경)
//   - 정적 dist/ 서빙 (GET /)
//   - JSON RPC API (POST /api/<action>, 11개 액션)
//   - 상태 조회 (GET /api/health)
//
// 방 상태는 인메모리 LocalHost(shared/host.ts를 bun build한 server/host.js)가
// 들고 있다. 방 TTL 24시간, 이벤트 600개 상한, presence 20초 규칙은 호스트
// 로직 안에 있다. 서버를 재시작하면 방이 사라진다.
// 참고: dist/로 서빙되는 웹 클라이언트 자체는 PeerJS P2P로 대전한다.
// 이 HTTP API는 같은 11개 액션을 서버에서 직접 처리하는 미러로, 테스트나
// 다른 클라이언트(봇, 스크립트)가 쓸 수 있다.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LocalHost } from "./host.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(root, "..", "dist");
const PORT = Number(process.env.PORT ?? 3000);
const host = new LocalHost();

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const ACTIONS = {
  createRoom: (a) => host.createRoom(a),
  startSolo: (a) => host.startSolo(a),
  joinRoom: (a) => host.joinRoom(a),
  getRoom: (a) => host.getRoom(a),
  addAi: (a) => host.addAi(a),
  removeSeat: (a) => host.removeSeat(a),
  setDifficulty: (a) => host.setDifficulty(a),
  startGame: (a) => host.startGame(a),
  act: (a) => host.act(a),
  convertToAi: (a) => host.convertToAi(a),
  leaveRoom: (a) => host.leaveRoom(a),
};

function send(res, status, body, type = "application/json; charset=utf-8") {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(data) });
  res.end(data);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error("요청이 너무 큽니다.");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const pathname = decodeURIComponent(url.pathname);

    if (pathname === "/api/health" && req.method === "GET") {
      send(res, 200, { ok: true, rooms: host.roomCount });
      return;
    }

    if (pathname.startsWith("/api/") && req.method === "POST") {
      const action = pathname.slice("/api/".length);
      const fn = ACTIONS[action];
      if (!fn) {
        send(res, 404, { error: `알 수 없는 액션입니다: ${action}` });
        return;
      }
      const args = await readBody(req);
      try {
        const result = fn(args);
        send(res, 200, result);
      } catch (e) {
        send(res, 400, { error: e instanceof Error ? e.message : "요청을 처리하지 못했습니다." });
      }
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, { error: "지원하지 않는 메서드입니다." });
      return;
    }

    // 정적 파일 (dist/)
    let rel = pathname === "/" ? "index.html" : pathname.slice(1);
    if (rel.includes("..") || rel.includes("\0")) {
      send(res, 400, { error: "잘못된 경로입니다." });
      return;
    }
    const file = path.join(distDir, rel);
    try {
      const data = await readFile(file);
      const ext = path.extname(file).toLowerCase();
      send(res, 200, data, MIME[ext] ?? "application/octet-stream");
    } catch {
      if (rel === "index.html") {
        send(res, 503, "dist/가 없습니다. 먼저 `npm run build`를 실행하세요.", "text/plain; charset=utf-8");
      } else {
        send(res, 404, { error: "파일이 없습니다." });
      }
    }
  } catch (e) {
    send(res, 400, { error: e instanceof Error ? e.message : "요청을 처리하지 못했습니다." });
  }
});

server.listen(PORT, () => {
  console.log(`기즈모 3D 서버 실행 중: http://localhost:${PORT}/`);
  console.log(`정적 dist/ 서빙 + POST /api/<action> (11개 액션)`);
});
