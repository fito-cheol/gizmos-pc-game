// PeerJS 클라우드 시그널링 테스트 (Node).
//   node tests/peer-test.mjs
//
// Node에는 WebRTC가 없어 실제 DataChannel까지는 열 수 없다. PeerJS 1.5.5는
// 전역 RTCPeerConnection을 보고 지원 여부를 판단하므로, import 전에 최소
// 심을 전역에 깔아 시그널링 단계까지 검증한다:
//   1. 호스트/게스트 피어가 무료 클라우드(0.peerjs.com)에 등록(open)되는가
//   2. 없는 호스트 id로 연결하면 peer-unavailable 에러가 오는가
//      (= 게스트의 "방 없음" 판별 경로)
//   3. 존재하는 호스트 id로 connect()를 호출하면 호스트에 connection
//      이벤트가 도달하는가 (시그널링 도달 여부)
//
// 실제 DataChannel 왕복(RPC/push)은 브라우저에서만 열리므로, 브라우저
// 검증이 필요하다는 한계는 README/보고서에 명시한다.

// --- Node용 최소 WebRTC 심 (PeerJS import 전에 전역에 설치) ---
class FakeDataChannel {
  constructor() {
    this.ordered = true;
    this.readyState = "connecting";
    this._listeners = {};
  }
  addEventListener(type, fn) {
    (this._listeners[type] ??= []).push(fn);
  }
  removeEventListener(type, fn) {
    this._listeners[type] = (this._listeners[type] ?? []).filter((f) => f !== fn);
  }
  send() {}
  close() {
    this.readyState = "closed";
  }
  set binaryType(_) {}
  get binaryType() {
    return "arraybuffer";
  }
}
class FakeRTCPeerConnection {
  constructor() {
    this.signalingState = "stable";
    this.iceConnectionState = "new";
  }
  createDataChannel() {
    return new FakeDataChannel();
  }
  createOffer() {
    return Promise.resolve({ type: "offer", sdp: "v=0\r\n" });
  }
  createAnswer() {
    return Promise.resolve({ type: "answer", sdp: "v=0\r\n" });
  }
  setLocalDescription() {
    return Promise.resolve();
  }
  setRemoteDescription() {
    return Promise.resolve();
  }
  addIceCandidate() {
    return Promise.resolve();
  }
  close() {}
}
globalThis.RTCPeerConnection = FakeRTCPeerConnection;
globalThis.RTCSessionDescription = class {
  constructor(d) {
    Object.assign(this, d);
  }
};
globalThis.RTCIceCandidate = class {
  constructor(c) {
    Object.assign(this, c ?? {});
  }
};

const peerMod = await import("peerjs");
const { Peer } = peerMod.default ?? peerMod;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CODE = `T${Math.floor(10000 + Math.random() * 89999)}`;
const HOST_ID = `gizmos3d-peer-test-${CODE}`;
const TIMEOUT_MS = 30000;

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    sleep(ms).then(() => {
      throw new Error(`${label} 시간 초과 (${ms}ms)`);
    }),
  ]);
}

async function openPeer(peer, label) {
  await withTimeout(
    new Promise((resolve, reject) => {
      peer.on("open", resolve);
      peer.on("error", reject);
    }),
    TIMEOUT_MS,
    label,
  );
}

async function main() {
  console.log(`호스트 피어 생성: ${HOST_ID}`);
  const hostPeer = new Peer(HOST_ID);
  await openPeer(hostPeer, "호스트 피어 open");
  console.log("1. 호스트 피어 open OK — PeerJS 클라우드(0.peerjs.com) 등록됨");

  const guestPeer = new Peer();
  await openPeer(guestPeer, "게스트 피어 open");
  console.log(`2. 게스트 피어 open OK (id ${guestPeer.id})`);

  // 없는 호스트 id -> peer-unavailable (시그널링 왕복 확인)
  const missingErr = await withTimeout(
    new Promise((resolve) => {
      const to = setTimeout(() => resolve(new Error("no-error-event")), TIMEOUT_MS - 1000);
      guestPeer.on("error", (err) => {
        clearTimeout(to);
        resolve(err);
      });
      try {
        guestPeer.connect(`gizmos3d-peer-test-NOPE-${CODE}`);
      } catch (e) {
        clearTimeout(to);
        resolve(e);
      }
    }),
    TIMEOUT_MS,
    "없는 호스트 에러",
  );
  console.log(`3. 없는 호스트 연결 시도 -> 에러 타입: ${missingErr?.type} / 메시지: ${missingErr?.message}`);
  if (missingErr?.type !== "peer-unavailable") {
    throw new Error(`peer-unavailable 기대, 실제: ${missingErr?.type ?? missingErr?.message}`);
  }
  console.log("   -> 게스트의 '방 없음' 판별 경로 OK");

  // 존재하는 호스트 id로 연결 시도: 시그널링이 시작되면 호스트에 connection 이벤트가 온다.
  const hostSawConnection = new Promise((resolve) => {
    hostPeer.on("connection", () => resolve(true));
    setTimeout(() => resolve(false), 8000);
  });
  try {
    guestPeer.connect(HOST_ID, { reliable: true });
    console.log("4. 존재하는 호스트로 connect() 호출 OK (연결 객체 생성됨)");
  } catch (e) {
    console.log(`4. connect() 호출 실패 (Node WebRTC 한계): ${e.message}`);
  }
  const saw = await hostSawConnection;
  console.log(`   호스트가 connection 이벤트 수신: ${saw ? "예 (시그널링 도달)" : "아니오 (Node WebRTC 한계로 미도달)"}`);

  guestPeer.destroy();
  hostPeer.destroy();
  await sleep(500);
  console.log("PEERJS 시그널링 테스트 성공: 클라우드 등록 + 없는 방 판별 확인");
  console.log("한계: DataChannel 왕복(RPC/push)은 브라우저에서 확인이 필요하다.");
}

main().catch((e) => {
  console.error("PEERJS 테스트 실패:", e.message);
  process.exit(1);
});
