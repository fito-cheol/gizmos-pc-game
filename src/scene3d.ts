// @ts-nocheck
/* 기즈모 3D 탁자 — Three.js. 고정 각도(위에서 내려다봄) + 드래그 팬 + 핀치/휠 줌.
   실물 사진 기준: 내부가 안 보이는 불투명 패널 디스펜서(보라 프레임),
   카드 폭의 약 1/5인 작은 에너지 구슬, 테두리에 색 구간이 있는 납작한 링 트레이,
   가로형 카드(회색 상단 바·컬러 좌/하단 띠·좌하단 비용 원·우상단 점수).
   카드 일러스트는 기존 자산을 그대로 쓴다. 탭은 onTap 콜백으로 game.ts에 전달된다. */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import tableModelUrl from "./assets/gizmos-table.glb";

var COLOR_HEX = { red: 0xd94a4e, yellow: 0xe8bc2a, blue: 0x3f8ae0, black: 0x23272e, generic: 0xaeb9ca };
var COLOR_CSS = { red: "#d94a4e", yellow: "#e8bc2a", blue: "#3f8ae0", black: "#23272e", generic: "#aeb9ca" };
/* 공개장: 가로형 카드(3.15×2.8), 열 간격 3.5·행 간격 3.4 — 카드끼리 겹치지 않는다.
   덱 타일은 실물처럼 각 행 오른쪽에 붙는다. */
var DISPLAY_POS = { 3: [[-5.8, -5.6], [-2.3, -5.6]], 2: [[-7.2, -2.2], [-3.7, -2.2], [-0.2, -2.2]], 1: [[-8.6, 1.2], [-5.1, 1.2], [-1.6, 1.2], [1.9, 1.2]] };
var DECK_POS = { 3: [1.5, -5.6], 2: [3.3, -2.2], 1: [5.4, 1.2] };
var MARBLE_R = 0.34; /* 실물 구슬 지름 ≈ 카드 폭의 1/5 */
var ROW_X0 = -9.4, ROW_STEP = 1.32; /* 홈통 구슬 간격 — 서로 겹치지 않게 */
var DISP_Z = -8.6; /* 디스펜서·구슬 레일 z */
var BOARD_DEF = [
  { pos: [-0.5, 8.7], rotY: 0, w: 20, d: 5.6 },
  { pos: [-13.4, 1.6], rotY: Math.PI / 2, w: 12, d: 4.6 },
  { pos: [10.6, -7.7], rotY: 0, w: 11, d: 4.6 },
  { pos: [13.2, 0.9], rotY: -Math.PI / 2, w: 12, d: 4.6 },
];
/* 개인보드판 여섯 칸 띠 (실물 보드판 순서): 업그레이드·변환·수집(보관)·획득·제작·연구.
   만든 기즈모는 자기 종류 칸 아래에 쌓인다. 연구 칸은 행동 칸이라 쌓이는 카드가 없다. */
/* 칸 이름 글자 대신 큰 아이콘으로 표시한다 — 글자를 읽지 않아도 종류를
   알아볼 수 있어야 한다 (카드 상단 바와 같은 아이콘 문법). */
var STRIP_CELLS = [
  { type: "upgrade", icon: "up", ring: "#b8860b" },
  { type: "converter", icon: "swap", ring: "#7a4a9e" },
  { type: "file", icon: "folder", ring: "#2e7d6b" },
  { type: "pick", icon: "hand", ring: "#c25e2e" },
  { type: "build", icon: "wrench", ring: "#3f6ea5" },
  { type: "research", icon: "search", ring: "#8a5a2b" },
];
var CARD_W = 3.15, CARD_H = 2.8;
var PHI = 0.54; /* 위에서 내려다보는 고정 각도 */

var renderer = null, scene = null, camera = null, dyn = null, container = null;
var onTapCb = null, pickables = [], raf = 0, lastT = 0;
var camGoal = { x: 0, z: 0.6, r: 36 }, camCur = { x: 0, z: 0.6, r: 44 };
var faceCache = {}, artImgs = {}, helpers = null;
var flights = [];

function mat(color, rough) {
  return new THREE.MeshStandardMaterial({ color: color, roughness: rough == null ? 0.92 : rough, metalness: 0.02 });
}
function box(w, h, d, color, x, y, z, rough) {
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, rough));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m;
}
function marble(color, r) {
  var m = new THREE.Mesh(new THREE.SphereGeometry(r || MARBLE_R, 20, 14),
    new THREE.MeshStandardMaterial({ color: COLOR_HEX[color] || 0x999999, roughness: 0.55, metalness: 0.05 }));
  m.castShadow = true; return m;
}
function textSprite(text, scale, color, bg) {
  var c = document.createElement("canvas"); c.width = 512; c.height = 128;
  var x = c.getContext("2d");
  /* 글자가 캔버스를 가득 채우게 자동 확대한다 — 고정 52px이면 짧은 라벨
     (변환·수집 등)이 스프라이트 안에서 작게 그려져 기본 시점에서 안 읽힌다. */
  var fontSize = 78;
  x.font = "900 " + fontSize + "px 'Noto Sans KR',sans-serif";
  while (fontSize > 30 && x.measureText(text).width > 452) {
    fontSize -= 4;
    x.font = "900 " + fontSize + "px 'Noto Sans KR',sans-serif";
  }
  x.textAlign = "center"; x.textBaseline = "middle";
  x.fillStyle = bg || "rgba(10,18,30,0.72)";
  var w = Math.min(500, x.measureText(text).width + 44);
  x.beginPath(); x.roundRect(256 - w / 2, 14, w, 100, 22); x.fill();
  x.fillStyle = color || "#eef4fb"; x.fillText(text, 256, 66);
  var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(scale || 4.4, (scale || 4.4) / 4, 1); return sp;
}


/* 아이콘 문법 (2D 카드와 동일): 에너지 4색 고정 아이콘, 조건=검은 아이콘 → 효과=흰 아이콘.
   글자를 읽지 않아도 색+아이콘만으로 카드를 구분할 수 있게 크게 그린다. */
var ICON_PATH = {
  flame: { fill: "M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z" },
  bolt: { fill: "M13 2 4.2 13.6c-.35.47.02 1.15.6 1.15H11l-1.1 6.7c-.1.62.72.95 1.1.45L19.8 10.4c.35-.47-.02-1.15-.6-1.15H13l1.1-6.7c.1-.62-.72-.95-1.1-.45z" },
  battery: { fill: "M15.5 4.5h-1.7v-2h-3.6v2H8.5A2.5 2.5 0 0 0 6 7v12.5A2.5 2.5 0 0 0 8.5 22h7A2.5 2.5 0 0 0 18 19.5V7a2.5 2.5 0 0 0-2.5-2.5zM13.1 8.2 9.4 13h2.5l-.9 4.8 3.7-4.8h-2.5l.9-4.8z" },
  wrench: { fill: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-8 8l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 8-8l-3.8 3.8z" },
  folder: { fill: "M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z" },
  star: { fill: "M12 17.3 18.2 21l-1.6-7L22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2 7.4 14 5.8 21z" },
  tag: { fill: "M12.6 2.6 21.4 11.4a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-2.8 0L2.6 12.6A2 2 0 0 1 2 11.2V4a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6z" },
  hand: { stroke: ["M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8",
                   "M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"] },
  search: { stroke: ["m21 21-4.3-4.3"], circle: [11, 11, 7] },
  swap: { stroke: ["M4 7h13M13 3l4 4-4 4M20 17H7M11 13l-4 4 4 4"] },
  up: { stroke: ["m5 13 7-7 7 7M5 20l7-7 7 7"] },
  ban: { stroke: ["M5.6 5.6l12.8 12.8"], circle: [12, 12, 9] },
  any: { stroke: ["M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"], dot: [12, 12, 2.4] },
};
var ENERGY_ICON_NAME = { red: "flame", yellow: "bolt", blue: "atom", black: "battery", generic: "any" };
var TYPE_ICON_NAME = { file: "folder", pick: "hand", build: "wrench", converter: "swap", upgrade: "up" };
function drawIcon(x, name, cx, cy, size, color) {
  x.save();
  x.translate(cx - size / 2, cy - size / 2);
  x.scale(size / 24, size / 24);
  x.fillStyle = color; x.strokeStyle = color;
  x.lineWidth = 2.3; x.lineCap = "round"; x.lineJoin = "round";
  if (name === "atom") {
    x.beginPath(); x.arc(12, 12, 1.9, 0, 7); x.fill();
    [0, 60, 120].forEach(function (deg) {
      x.save(); x.translate(12, 12); x.rotate(deg * Math.PI / 180);
      x.beginPath(); x.ellipse(0, 0, 10, 4.1, 0, 0, 7); x.stroke(); x.restore();
    });
  } else {
    var def = ICON_PATH[name];
    if (def) {
      if (def.fill) x.fill(new Path2D(def.fill), "evenodd");
      (def.stroke || []).forEach(function (d) { x.stroke(new Path2D(d)); });
      if (def.circle) { x.beginPath(); x.arc(def.circle[0], def.circle[1], def.circle[2], 0, 7); x.stroke(); }
      if (def.dot) { x.beginPath(); x.arc(def.dot[0], def.dot[1], def.dot[2], 0, 7); x.fill(); }
    }
  }
  x.restore();
}

/* 큰 아이콘 스프라이트: 밝은 원판 + 색 테두리 + 진한 아이콘.
   개인보드 칸·보관함·덱처럼 글자 라벨 대신 쓰는 자리용. */
function iconSprite(name, scale, ring) {
  var c = document.createElement("canvas"); c.width = 256; c.height = 256;
  var x = c.getContext("2d");
  x.fillStyle = "#f4efdd";
  x.beginPath(); x.arc(128, 128, 112, 0, 7); x.fill();
  x.lineWidth = 16; x.strokeStyle = ring || "#c98f2b"; x.stroke();
  drawIcon(x, name, 128, 128, 148, "#1c2430");
  var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(scale || 1.2, scale || 1.2, 1); return sp;
}
/* 현재 한도를 아이콘+숫자로: 배터리=저장, 폴더=보관, 돋보기=연구 */
function limitsSprite(st, scale) {
  var c = document.createElement("canvas"); c.width = 512; c.height = 150;
  var x = c.getContext("2d");
  x.fillStyle = "rgba(244,239,221,0.94)";
  x.beginPath(); x.roundRect(6, 14, 500, 122, 34); x.fill();
  x.lineWidth = 7; x.strokeStyle = "#b8860b"; x.stroke();
  var items = [["battery", st.storage], ["folder", st.file], ["search", st.research]];
  items.forEach(function (it, i) {
    var gx = 92 + i * 166;
    drawIcon(x, it[0], gx - 34, 75, 72, "#1c2430");
    x.fillStyle = "#1c2430"; x.font = "900 72px sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(String(it[1]), gx + 38, 78);
  });
  var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  var w = scale || 2.0; sp.scale.set(w, w * 150 / 512, 1); return sp;
}
/* 디스펜서 남은 구슬: 에너지 4색 점 + 개수 (글자 없이) */
function bagSprite(count, scale) {
  var c = document.createElement("canvas"); c.width = 512; c.height = 150;
  var x = c.getContext("2d");
  x.fillStyle = "rgba(10,18,30,0.78)";
  x.beginPath(); x.roundRect(56, 14, 400, 122, 34); x.fill();
  ["red", "yellow", "blue", "black"].forEach(function (col, i) {
    var cx = 128 + i * 62;
    x.fillStyle = COLOR_CSS[col];
    x.beginPath(); x.arc(cx, 75, 27, 0, 7); x.fill();
    x.lineWidth = 4; x.strokeStyle = "rgba(255,255,255,0.85)"; x.stroke();
    drawIcon(x, ENERGY_ICON_NAME[col], cx, 75, 36, col === "yellow" ? "#4a3500" : "#ffffff");
  });
  x.fillStyle = "#eef4fb"; x.font = "900 64px sans-serif";
  x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText("×" + count, 408, 78);
  var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  var w = scale || 3.6; sp.scale.set(w, w * 150 / 512, 1); return sp;
}
/* 이름표: 이름 + 별 아이콘 + 점수 숫자 */
function nameSprite(name, score, scale, active) {
  var c = document.createElement("canvas"); c.width = 768; c.height = 150;
  var x = c.getContext("2d");
  x.font = "900 66px 'Noto Sans KR',sans-serif";
  var nameW = x.measureText(name).width;
  var total = Math.min(740, nameW + 150);
  x.fillStyle = "rgba(10,18,30,0.78)";
  x.beginPath(); x.roundRect(384 - total / 2, 16, total, 118, 30); x.fill();
  x.fillStyle = active ? "#ffd970" : "#eef4fb";
  x.textAlign = "left"; x.textBaseline = "middle";
  var startX = 384 - total / 2 + 34;
  x.fillText(name, startX, 78, total - 160);
  drawIcon(x, "star", startX + Math.min(nameW, total - 160) + 42, 75, 56, "#f2b01e");
  x.font = "900 66px sans-serif";
  x.fillText(String(score), startX + Math.min(nameW, total - 160) + 76, 78);
  var tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  var w = scale || 4.4; sp.scale.set(w, w * 150 / 768, 1); return sp;
}
/* 조건/효과 토큰 목록 — game.ts의 triggerChipHTML/effectChipHTML과 같은 문법 */
function triggerTokens(card) {
  var t = card.trigger, out = [];
  if (!t) out.push({ icon: TYPE_ICON_NAME[card.type] || "up" });
  else if (t.kind === "file") out.push({ icon: "folder" });
  else if (t.kind === "pick") {
    out.push({ icon: "hand" });
    (t.colors || []).forEach(function (c) { out.push({ energy: c }); });
  } else if (t.kind === "build") {
    out.push({ icon: "wrench" });
    if (t.source === "archive") out.push({ icon: "folder" });
    else if (t.level) out.push({ text: "Lv" + t.level });
    else (t.colors || []).forEach(function (c) { out.push({ energy: c }); });
  }
  return out;
}
function effectTokens(card) {
  var e = card.effect, out = [];
  if (e) {
    if (e.kind === "draw") { out.push({ q: true }); if (e.n > 1) out.push({ text: "×" + e.n }); }
    else if (e.kind === "pick") { out.push({ icon: "hand" }); if (e.n > 1) out.push({ text: "×" + e.n }); }
    else if (e.kind === "vp") { out.push({ icon: "star", gold: true }); out.push({ text: String(e.n) }); }
    else if (e.kind === "file") out.push({ icon: "folder" });
    else if (e.kind === "research") out.push({ icon: "search" });
    else if (e.kind === "buildFree") { out.push({ icon: "wrench" }); out.push({ text: "Lv1" }); out.push({ text: "0" }); }
  } else if (card.conv) {
    var c = card.conv;
    if (c.kind === "from") {
      c.colors.forEach(function (col) { out.push({ energy: col }); });
      if (c.count > 1) out.push({ text: "×" + c.count });
      out.push({ icon: "swap" }); out.push({ q: true });
    } else if (c.kind === "any") {
      out.push({ q: true }); if (c.count > 1) out.push({ text: "×" + c.count });
      out.push({ icon: "swap" }); out.push({ q: true });
    } else {
      c.colors.forEach(function (col) { out.push({ energy: col }); });
      out.push({ text: "×2" });
    }
  } else if (card.up) {
    var u = card.up;
    var multi = (u.storage ? 1 : 0) + (u.file ? 1 : 0) + (u.research ? 1 : 0) > 1;
    if (u.storage) { out.push({ icon: "battery" }); if (!multi) out.push({ text: "+" + u.storage }); }
    if (u.file) { out.push({ icon: "folder" }); if (!multi) out.push({ text: "+" + u.file }); }
    if (u.research) { out.push({ icon: "search" }); if (!multi) out.push({ text: "+" + u.research }); }
    if (u.discount) {
      out.push({ icon: "tag" }); out.push({ text: "−1" });
      if (u.discount === "level2") out.push({ text: "Lv2" });
      else if (u.discount === "level3") out.push({ text: "Lv3" });
      else if (u.discount === "archive") out.push({ icon: "folder" });
      else out.push({ icon: "search" });
    }
    if (u.award === "energy") { out.push({ q: true }); out.push({ icon: "star", gold: true }); }
    if (u.award === "tokens") { out.push({ icon: "star", gold: true }); out.push({ icon: "star", gold: true }); }
    if (u.negator) { out.push({ icon: u.negator === "file" ? "folder" : "search" }); out.push({ icon: "ban" }); }
  }
  return out;
}
function tokenWidth(x, tok, size) {
  if (tok.text) {
    x.font = "900 " + Math.round(size * 0.62) + "px sans-serif";
    return x.measureText(tok.text).width + 6;
  }
  return size;
}
function drawToken(x, tok, cx, cy, size, ink) {
  if (tok.energy) {
    x.fillStyle = COLOR_CSS[tok.energy] || "#999";
    x.beginPath(); x.arc(cx, cy, size / 2, 0, 7); x.fill();
    x.lineWidth = 3; x.strokeStyle = "rgba(255,255,255,0.85)"; x.stroke();
    drawIcon(x, ENERGY_ICON_NAME[tok.energy], cx, cy, size * 0.72,
      tok.energy === "yellow" ? "#4a3500" : "#ffffff");
  } else if (tok.q) {
    x.fillStyle = "#2b313c";
    x.beginPath(); x.arc(cx, cy, size / 2, 0, 7); x.fill();
    x.lineWidth = 3; x.strokeStyle = "rgba(255,255,255,0.85)"; x.stroke();
    x.fillStyle = "#fff"; x.font = "900 " + Math.round(size * 0.66) + "px sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText("?", cx, cy + 2);
  } else if (tok.text) {
    x.fillStyle = ink; x.font = "900 " + Math.round(size * 0.62) + "px sans-serif";
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillText(tok.text, cx, cy + 2);
  } else {
    drawIcon(x, tok.icon, cx, cy, size, tok.gold ? "#f2b01e" : ink);
  }
}
function drawTokenRow(x, toks, startX, cy, size, ink) {
  var cx = startX;
  toks.forEach(function (tok) {
    var w = tokenWidth(x, tok, size);
    drawToken(x, tok, cx + w / 2, cy, size, ink);
    cx += w + 7;
  });
  return cx - 7;
}

function drawCardFace(canvas, card) {
  /* 실물 카드 레이아웃 + 아이콘 문법: 상단 바에 조건(검은 아이콘) → 효과(흰 아이콘)를
     크게, 우상단 승리점, 가운데 일러스트(기존 자산 그대로), 컬러 좌/하단 띠,
     좌하단 비용 원(에너지 아이콘+개수). 이름·설명은 비용 원 오른쪽에만 놓는다. */
  var x = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  var col = COLOR_CSS[card.color] || "#999";
  x.fillStyle = "#f4efdd"; x.fillRect(0, 0, W, H);
  x.fillStyle = col; x.fillRect(0, 0, 34, H); x.fillRect(0, H - 38, W, 38);
  /* 상단 아이콘 바 */
  var barH = 88;
  x.fillStyle = card.level === 3 ? "#c9b48a" : "#aeb4bc"; x.fillRect(34, 0, W - 34, barH);
  var trig = triggerTokens(card), eff = effectTokens(card);
  var avail = W - 48 - 96; /* 우상단 점수 배지 자리 제외 */
  var size = 58;
  var measure = function (sz) {
    var w = 0;
    trig.concat(eff).forEach(function (t) { w += tokenWidth(x, t, sz) + 7; });
    return w + 44; /* 화살표 + 여백 */
  };
  while (size > 36 && measure(size) > avail) size -= 4;
  var endTrig = drawTokenRow(x, trig, 48, barH / 2, size, "#14181f");
  /* 효과 화살표 알약 (흰 아이콘) */
  var effW = 0;
  eff.forEach(function (t) { effW += tokenWidth(x, t, size) + 7; });
  effW = Math.max(0, effW - 7);
  var pillX = endTrig + 16, pillW = effW + 42;
  x.fillStyle = "#4c545f";
  x.beginPath();
  x.moveTo(pillX, 10); x.lineTo(pillX + pillW - 20, 10); x.lineTo(pillX + pillW, barH / 2);
  x.lineTo(pillX + pillW - 20, barH - 10); x.lineTo(pillX, barH - 10);
  x.closePath(); x.fill();
  drawTokenRow(x, eff, pillX + 12, barH / 2, size, "#ffffff");
  /* 우상단 승리점 배지 */
  x.fillStyle = "#f7f3e6"; x.beginPath(); x.arc(W - 50, barH / 2, 38, 0, 7); x.fill();
  x.lineWidth = 4; x.strokeStyle = "#c98f2b"; x.stroke();
  x.fillStyle = "#1c2430"; x.font = "900 42px sans-serif";
  x.textAlign = "center"; x.textBaseline = "middle";
  x.fillText(String(card.vpStar ? "*" : card.vp), W - 58, barH / 2 + 2);
  drawIcon(x, "star", W - 24, barH / 2 - 16, 26, "#f2b01e");
  /* 일러스트: 정사각형 원본을 가로로 긴 칸에 cover로 채우면 위아래가 잘린다.
     contain으로 전체를 다 보이게 하고, 남는 가로 공간은 여백(청사진 격자)으로 둔다. */
  var ax = 48, ay = barH + 8, aw = W - 72, ah = 202;
  x.save(); x.beginPath(); x.roundRect(ax, ay, aw, ah, 12); x.clip();
  x.fillStyle = "#e9e2cc"; x.fillRect(ax, ay, aw, ah);
  x.strokeStyle = "rgba(90,102,117,0.22)"; x.lineWidth = 1.5;
  for (var gx = ax + 22; gx < ax + aw; gx += 22) {
    x.beginPath(); x.moveTo(gx, ay); x.lineTo(gx, ay + ah); x.stroke();
  }
  for (var gy = ay + 22; gy < ay + ah; gy += 22) {
    x.beginPath(); x.moveTo(ax, gy); x.lineTo(ax + aw, gy); x.stroke();
  }
  x.restore();
  var url = helpers ? helpers.artURL(card) : null;
  var img = url ? artImgs[url] : null;
  if (img && img.complete && img.naturalWidth) {
    var scale = Math.min(aw / img.naturalWidth, ah / img.naturalHeight);
    var dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
    var dx = ax + (aw - dw) / 2, dy = ay + (ah - dh) / 2;
    x.save(); x.beginPath(); x.roundRect(dx, dy, dw, dh, 10); x.clip();
    x.drawImage(img, dx, dy, dw, dh);
    x.restore();
    x.lineWidth = 3; x.strokeStyle = col;
    x.beginPath(); x.roundRect(dx, dy, dw, dh, 10); x.stroke();
  } else {
    if (url && !artImgs[url]) {
      var im = new Image(); artImgs[url] = im;
      im.onload = function () {
        Object.keys(faceCache).forEach(function (id) {
          var f = faceCache[id];
          if (helpers && helpers.artURL(f.card) === url) { drawCardFace(f.canvas, f.card); f.tex.needsUpdate = true; }
        });
      };
      im.src = url;
    }
    x.fillStyle = "#d8d2bd"; x.beginPath(); x.roundRect(ax + (aw - ah) / 2, ay, ah, ah, 10); x.fill();
  }
  /* 좌하단 비용 원: 에너지 아이콘 + 개수 */
  var ccx = 72, ccy = H - 88;
  x.fillStyle = col; x.beginPath(); x.arc(ccx, ccy, 48, 0, 7); x.fill();
  x.lineWidth = 6; x.strokeStyle = "#ffffff"; x.stroke();
  var costInk = card.color === "yellow" ? "#4a3500" : "#ffffff";
  drawIcon(x, ENERGY_ICON_NAME[card.color] || "any", ccx, ccy - 20, 38, costInk);
  x.fillStyle = costInk; x.font = "900 44px sans-serif"; x.textAlign = "center";
  x.fillText(String(card.cost), ccx, ccy + 26);
  /* 이름·설명: 비용 원 오른쪽 영역 */
  var tx = 134 + (W - 20 - 134) / 2, tw = W - 20 - 134;
  x.fillStyle = "#1c2430";
  var nameSize = 37;
  x.font = "900 " + nameSize + "px 'Noto Sans KR',sans-serif";
  while (nameSize > 22 && x.measureText(card.name).width > tw) {
    nameSize -= 2;
    x.font = "900 " + nameSize + "px 'Noto Sans KR',sans-serif";
  }
  x.fillText(card.name, tx, 334);
  x.font = "700 25px 'Noto Sans KR',sans-serif"; x.fillStyle = "#5a6675";
  var desc = helpers ? helpers.descText(card) : "";
  wrapText(x, desc, tx, 368, tw, 29, 2);
  x.font = "800 23px 'Noto Sans KR',sans-serif"; x.textAlign = "right";
  x.fillText("Lv" + card.level, W - 18, H - 58);
  x.textBaseline = "alphabetic";
}
function wrapText(x, text, cx, y, maxW, lh, maxLines) {
  var words = String(text).split(" "), line = "", lines = [];
  words.forEach(function (w) {
    if (x.measureText(line + " " + w).width > maxW && line) { lines.push(line); line = w; }
    else line = line ? line + " " + w : w;
  });
  if (line) lines.push(line);
  lines.slice(0, maxLines).forEach(function (l, i) { x.fillText(l, cx, y + i * lh, maxW); });
}
function cardMesh(card, w, h) {
  var f = faceCache[card.id];
  if (!f) {
    var canvas = document.createElement("canvas"); canvas.width = 512; canvas.height = 456;
    var tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    f = { canvas: canvas, tex: tex, card: card }; faceCache[card.id] = f;
    drawCardFace(canvas, card);
  }
  var side = mat(0xe8e2cf, 0.95);
  /* 무광은 유지하되 카드 면이 어둡게 가라앉지 않게 자체 발광을 살짝 얹는다 */
  var face = new THREE.MeshStandardMaterial({
    map: f.tex, roughness: 0.9, metalness: 0,
    emissive: 0xffffff, emissiveMap: f.tex, emissiveIntensity: 0.22,
  });
  var m = new THREE.Mesh(new THREE.BoxGeometry(w || CARD_W, 0.09, h || CARD_H),
    [side, side, face, side, side, side]);
  m.castShadow = true; m.receiveShadow = true; return m;
}

/* 바닥·디스펜서는 Blender로 만든 모델(gizmos-table.glb)을 쓴다.
   원본은 tools/gizmos-table.blend, 생성 스크립트는 tools/build_table_model.py.
   모델 좌표는 게임 좌표와 같게 맞춰져 있어 그대로 얹으면 된다. */
var staticModel = null, staticLoading = false, staticWaiters = [];
function buildStatic() {
  var g = new THREE.Group();
  if (staticModel) { g.add(staticModel); return g; }
  /* 모델이 오기 전/실패 시 임시 탁자 (파란 펠트 아님) */
  var fallback = new THREE.Group();
  fallback.add(box(34, 0.7, 25, 0x3a2a42, 0, -0.36, 0, 0.96));
  fallback.add(box(3.7, 5.6, 3.7, 0x5b4390, -13, 2.8, DISP_Z, 0.85));
  fallback.add(box(10.8, 0.42, 1.25, 0x3d2c63, -6.3, 0.5, DISP_Z, 0.85));
  g.add(fallback);
  staticWaiters.push(fallback);
  if (!staticLoading) {
    staticLoading = true;
    new GLTFLoader().load(tableModelUrl, function (gltf) {
      var model = gltf.scene;
      model.traverse(function (o) {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          var mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach(function (m) {
            /* 환경맵이 없어 금속이 검게 가라앉지 않게 낮추고, 무광은 유지하되
               텍스처·색이 어둡게 묻히지 않게 자체 발광을 살짝 얹는다 */
            if (m.metalness != null) m.metalness = Math.min(m.metalness, 0.3);
            if (m.map) { m.emissiveMap = m.map; m.emissive = new THREE.Color(0xffffff); }
            else if (m.color) m.emissive = m.color.clone();
            m.emissiveIntensity = m.name && m.name.indexOf("plate") === 0 ? 0.3 : 0.2;
          });
        }
      });
      staticModel = model;
      staticWaiters.forEach(function (fb) {
        var parent = fb.parent;
        if (parent) { parent.remove(fb); parent.add(model); }
      });
      staticWaiters = [];
    }, undefined, function () { staticLoading = false; });
  }
  return g;
}

/* 에너지 보관 링 (실물): 납작한 원판 트레이. 회갈색 테두리에 4색 구간이
   인쇄돼 있고, 가운데 평평한 바닥에 구슬이 모인다. 가운데 캡/기둥은 없다. */
function ringTray(energy, scale) {
  var g = new THREE.Group();
  var floor = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.48, 0.14, 40), mat(0xe6e2d6, 0.95));
  floor.position.y = 0.07; floor.receiveShadow = true; g.add(floor);
  var rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.17, 12, 48), mat(0x6b6259, 0.85));
  rim.rotation.x = Math.PI / 2; rim.scale.set(1, 1, 0.55);
  rim.position.y = 0.16; rim.castShadow = true; rim.receiveShadow = true; g.add(rim);
  var cols = ["red", "yellow", "blue", "black"];
  cols.forEach(function (c, i) {
    var holder = new THREE.Group();
    holder.rotation.y = -i * Math.PI / 2 - 0.18;
    var seg = new THREE.Mesh(
      new THREE.TorusGeometry(1.42, 0.185, 12, 24, Math.PI / 2 - 0.36),
      mat(COLOR_HEX[c], 0.8));
    seg.rotation.x = Math.PI / 2;
    seg.scale.set(1, 1, 0.55);
    seg.position.y = 0.17;
    seg.castShadow = true; seg.receiveShadow = true;
    holder.add(seg); g.add(holder);
  });
  /* 구슬은 트레이 안쪽 바닥에 모인다 (가운데 1 + 둘레 6, 넘치면 2층) */
  (energy || []).forEach(function (c, i) {
    var m = marble(c, 0.32);
    if (i === 0) m.position.set(0, 0.42, 0);
    else if (i <= 6) {
      var a = ((i - 1) / 6) * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.72, 0.42, Math.sin(a) * 0.72);
    } else {
      var a2 = ((i - 7) / 6) * Math.PI * 2 + 0.5;
      m.position.set(Math.cos(a2) * 0.55, 0.92, Math.sin(a2) * 0.55);
    }
    g.add(m);
  });
  if (scale) g.scale.setScalar(scale);
  return g;
}


/* 덱 타일 (실물): 레벨 색 테두리 + 로마 숫자 + 남은 장수 + 비용 범위 */
var deckCache = {};
function deckMesh(lv, count) {
  var key = lv + ":" + count;
  var f = deckCache[key];
  if (!f) {
    var canvas = document.createElement("canvas"); canvas.width = 384; canvas.height = 384;
    var x = canvas.getContext("2d");
    var border = lv === 1 ? "#d97c2b" : lv === 2 ? "#5d8a4a" : "#7a4a9e";
    x.fillStyle = border; x.fillRect(0, 0, 384, 384);
    x.fillStyle = lv === 3 ? "#d8c49a" : "#c9ced4";
    x.beginPath(); x.roundRect(34, 34, 316, 316, 18); x.fill();
    x.fillStyle = "#2a2f38"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = "900 44px sans-serif"; x.fillText(String(count), 192, 78);
    x.font = "900 150px Georgia,serif";
    x.fillText(lv === 1 ? "I" : lv === 2 ? "II" : "III", 192, 205);
    x.fillStyle = "#f4efdd";
    x.beginPath(); x.roundRect(132, 292, 120, 48, 24); x.fill();
    x.fillStyle = "#2a2f38"; x.font = "900 36px sans-serif";
    x.fillText(lv === 1 ? "1" : lv === 2 ? "2-3" : "4-7", 192, 318);
    var tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    f = { tex: tex }; deckCache[key] = f;
  }
  var side = mat(lv === 1 ? 0xd97c2b : lv === 2 ? 0x5d8a4a : 0x7a4a9e, 0.9);
  var face = new THREE.MeshStandardMaterial({
    map: f.tex, roughness: 0.9, metalness: 0,
    emissive: 0xffffff, emissiveMap: f.tex, emissiveIntensity: 0.2,
  });
  var m = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.5, 2.9),
    [side, side, face, side, side, side]);
  m.castShadow = true; m.receiveShadow = true; return m;
}

export function sync3D(G, h) {
  if (!scene || !G) return;
  helpers = h;
  if (dyn) { scene.remove(dyn); }
  dyn = new THREE.Group(); pickables = [];
  var humanTurn = G.prompt && G.prompt.player === G.players[0] && !G._replaying;

  /* 디스펜서 내부는 보이지 않는다 — 남은 개수만 라벨로 표시 */
  var bagLabel = bagSprite(G.bagCount || 0, 3.6);
  bagLabel.position.set(-13, 6.3, DISP_Z); dyn.add(bagLabel);

  /* 에너지 줄 6개 */
  (G.row || []).forEach(function (color, idx) {
    var mm = marble(color, MARBLE_R);
    mm.position.set(ROW_X0 + idx * ROW_STEP, 0.82, DISP_Z);
    dyn.add(mm);
    /* 작은 구슬도 쉽게 누를 수 있게 투명한 큰 탭 영역을 따로 둔다 */
    var hit = new THREE.Mesh(new THREE.SphereGeometry(0.62, 10, 8),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.copy(mm.position);
    hit.userData.tap = { act: "marble", idx: idx };
    dyn.add(hit); pickables.push(hit);
    if (humanTurn && (G.prompt.kind === "main" || G.prompt.kind === "pickTarget")) {
      var ring = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.055, 8, 28), mat(0xe8b44a, 0.6));
      ring.rotation.x = Math.PI / 2; ring.position.copy(mm.position); ring.position.y = 0.56;
      ring.userData.pulse = true; dyn.add(ring);
    }
  });

  /* 공개장 카드 + 덱 */
  [3, 2, 1].forEach(function (lv) {
    (G.display[lv] || []).forEach(function (card, idx) {
      var pos = DISPLAY_POS[lv][idx]; if (!pos) return;
      if (!card) {
        var empty = box(CARD_W, 0.1, CARD_H, 0x4a3757, pos[0], 0.12, pos[1]);
        dyn.add(empty); return;
      }
      var cm = cardMesh(card);
      cm.position.set(pos[0], 0.16, pos[1]);
      cm.userData.tap = { act: "displayCard", level: lv, idx: idx };
      dyn.add(cm); pickables.push(cm);
      if (humanTurn && G.prompt.kind === "main" && helpers && helpers.canAfford(card)) {
        var glow = new THREE.Mesh(new THREE.BoxGeometry(CARD_W + 0.24, 0.06, CARD_H + 0.24),
          new THREE.MeshBasicMaterial({ color: 0xe8b44a, transparent: true, opacity: 0.55 }));
        glow.position.set(pos[0], 0.1, pos[1]); glow.userData.pulse = true; dyn.add(glow);
      }
    });
    var dp = DECK_POS[lv];
    var deck = deckMesh(lv, G.deckCounts[lv] || 0);
    deck.position.set(dp[0], 0.3, dp[1]);
    deck.userData.tap = { act: "deck", level: lv };
    dyn.add(deck); pickables.push(deck);
    var dl = iconSprite("search", 0.95, "#8a5a2b");
    dl.position.set(dp[0] + 1.15, 1.05, dp[1] - 1.15); dyn.add(dl);
  });

  /* 플레이어 보드 (내 자리 = 아래) */
  /* 플레이어 보드 — 실물처럼 구획으로 나눈다 (솔로판 수정 복원):
     왼쪽 에너지 링 · 가운데 여섯 칸 개인보드판 띠(업그레이드·변환·수집·획득·제작·연구,
     만든 기즈모는 종류 칸 아래에 쌓임) · 오른쪽 보관함(보관 카드 부채꼴). */
  G.players.forEach(function (p, pi) {
    var def = BOARD_DEF[pi]; if (!def) return;
    var bg = new THREE.Group();
    bg.position.set(def.pos[0], 0, def.pos[1]); bg.rotation.y = def.rotY;
    var active = G.current === pi && !G.over;
    var base = box(def.w, 0.3, def.d, active ? 0x6b5626 : 0x4a3757, 0, 0.15, 0, 0.95);
    bg.add(base);
    if (active) {
      var trim = new THREE.Mesh(new THREE.BoxGeometry(def.w + 0.25, 0.14, def.d + 0.25),
        new THREE.MeshBasicMaterial({ color: 0xe8b44a, transparent: true, opacity: 0.6 }));
      trim.position.y = 0.06; trim.userData.pulse = true; bg.add(trim);
    }
    var mine = pi === 0;
    var ringScale = mine ? 1.02 : 0.8;
    var ringX = -def.w / 2 + 1.72 * ringScale + 0.25;
    var archW = mine ? 3.3 : 2.5;
    var archX = def.w / 2 - archW / 2 - 0.22; /* 보관함 구획 중심 */
    var stripL = ringX + 1.72 * ringScale + 0.3;
    var stripR = archX - archW / 2 - 0.3;
    var cellW = (stripR - stripL) / STRIP_CELLS.length;
    var stripZ = -def.d / 2 + 0.86; /* 여섯 칸 띠 중심 z */
    var cellD = 1.28;

    /* 구획 바닥판: 링 자리 / 보관함 */
    var ringPad = box(3.45 * ringScale, 0.1, def.d - 0.5, 0x3a2a47, ringX, 0.34, 0.25, 0.95);
    bg.add(ringPad);
    var archPad = box(archW, 0.1, def.d - 0.5, 0x3a2a47, archX, 0.34, 0.25, 0.95);
    bg.add(archPad);
    /* 보관함 테두리 (얇게) */
    [[archW, 0.09, archX, -def.d / 2 + 0.32], [archW, 0.09, archX, def.d / 2 - 0.32]].forEach(function (b) {
      bg.add(box(b[0], 0.16, b[1], 0xc98f2b, b[2], 0.4, b[3], 0.8));
    });
    [[-archW / 2, 0], [archW / 2, 0]].forEach(function (b) {
      bg.add(box(0.09, 0.16, def.d - 0.55, 0xc98f2b, archX + b[0], 0.4, 0.25, 0.8));
    });
    var archLabel = iconSprite("folder", mine ? 1.15 : 0.85, "#2e7d6b");
    archLabel.position.set(archX - archW / 2 + 0.62, 1.05, -def.d / 2 + 0.8); bg.add(archLabel);

    /* 에너지 링 (왼쪽) */
    var tray = ringTray(p.energy, ringScale);
    tray.position.set(ringX, 0.36, 0.35); bg.add(tray);

    /* 여섯 칸 띠: 글자 대신 큰 아이콘. 업그레이드 칸 아래에는 현재 한도를
       아이콘+숫자로 함께 보여준다. */
    var st = helpers && helpers.stats ? helpers.stats(p) : null;
    STRIP_CELLS.forEach(function (cell, ci) {
      var cx = stripL + cellW * (ci + 0.5);
      var panel = box(cellW - 0.1, 0.14, cellD, 0xd9dde2, cx, 0.38, stripZ, 0.92);
      bg.add(panel);
      var isUpgrade = cell.type === "upgrade" && st;
      var iconScale = Math.min(mine ? 1.3 : 0.92, cellW * 0.78);
      var lab = iconSprite(cell.icon, isUpgrade ? iconScale * 0.82 : iconScale, cell.ring);
      lab.position.set(cx, isUpgrade ? 1.22 : 1.08, stripZ - (isUpgrade ? 0.34 : 0));
      bg.add(lab);
      if (isUpgrade) {
        var lim = limitsSprite(st, mine ? 2.05 : 1.45);
        lim.position.set(cx, 0.78, stripZ + 0.58); bg.add(lim);
      }
    });

    /* 보관 카드: 보관함 구획 안에 부채꼴로. 카드가 구획을 채울 만큼 크게 놓고,
       부채꼴 간격은 장수가 늘어도 구획 너비를 넘지 않게 줄인다
       (고정 간격이면 카드가 띠·구획 밖으로 삐져나온다). */
    var arch = p.archive || [];
    var archCw = mine ? 2.35 : 1.85, archCh = archCw * 0.89;
    var archStep = arch.length > 1
      ? Math.min(mine ? 0.58 : 0.48, Math.max(0.16, (archW - archCw - 0.15) / (arch.length - 1)))
      : 0;
    arch.forEach(function (card, ai) {
      var cm = cardMesh(card, archCw, archCh);
      var spread = arch.length > 1 ? (ai - (arch.length - 1) / 2) : 0;
      cm.position.set(archX + spread * archStep, 0.46 + ai * 0.05, mine ? 0.58 : 0.52);
      cm.rotation.y = -spread * 0.18;
      if (mine) { cm.userData.tap = { act: "archiveCard", idx: ai }; pickables.push(cm); }
      bg.add(cm);
    });

    /* 만든 기즈모: 종류 칸 아래에 겹쳐 쌓는다 */
    var byType = {};
    (p.built || []).forEach(function (card) {
      (byType[card.type] = byType[card.type] || []).push(card);
    });
    STRIP_CELLS.forEach(function (cell, ci) {
      var list = byType[cell.type] || [];
      var cx = stripL + cellW * (ci + 0.5);
      var cw = Math.min(mine ? 1.7 : 1.3, cellW * 0.92), ch = cw * 0.89;
      var stackZ0 = stripZ + cellD / 2 + ch / 2 - 0.18;
      /* 쌓기 간격도 보드 앞 가장자리를 넘지 않게 줄인다 */
      var stackStep = list.length > 1
        ? Math.min(0.34, Math.max(0.1, (def.d / 2 - 0.55 - ch / 2 - stackZ0) / (list.length - 1)))
        : 0.34;
      list.forEach(function (card, bi) {
        var cm = cardMesh(card, cw, ch);
        var pending = mine && G.pending && G.pending.some(function (c) { return c.id === card.id; });
        cm.position.set(cx, 0.44 + bi * 0.07 + (pending && humanTurn ? 0.34 : 0),
          stackZ0 + bi * stackStep);
        if (mine) {
          cm.userData.tap = pending && humanTurn
            ? { act: "trigger", id: card.id }
            : { act: "cardDetail", owner: 0, id: card.id };
          pickables.push(cm);
          if (pending && humanTurn) {
            var glow = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.24, 0.06, ch + 0.24),
              new THREE.MeshBasicMaterial({ color: 0x43d17c, transparent: true, opacity: 0.65 }));
            glow.position.copy(cm.position); glow.position.y = 0.4; glow.userData.pulse = true; bg.add(glow);
          }
        }
        bg.add(cm);
      });
    });

    /* 이름표는 보드 앞 가장자리로 낮춰 카드 줄을 가리지 않는다 */
    var name = nameSprite((p.me ? "나 · " : "") + p.name,
      helpers ? helpers.score(p) : 0, mine ? 4.6 : 3.8, active);
    name.position.set(mine ? stripL + (stripR - stripL) / 2 : 0, 1.05, def.d / 2 - 0.15);
    bg.add(name);
    dyn.add(bg);
  });
  scene.add(dyn);
}

/* 이벤트 비행 애니메이션 (구슬/카드가 날아간다) */
export function fly3D(kind, colorOrCard, from, to) {
  if (!scene) return;
  var obj = kind === "marble" ? marble(colorOrCard, MARBLE_R) : cardMesh(colorOrCard, 2.5, 2.22);
  obj.position.set(from[0], 1.2, from[1]);
  scene.add(obj);
  flights.push({ obj: obj, from: from, to: to, t: 0, dur: 0.65 });
}
export function boardPos3D(pi) { var d = BOARD_DEF[pi] || BOARD_DEF[0]; return d.pos; }
export function displayPos3D(lv, idx) { return (DISPLAY_POS[lv] || [])[idx] || [0, 0]; }
export function deckPos3D(lv) { return DECK_POS[lv] || [0, 0]; }
export function rowPos3D(idx) { return [ROW_X0 + idx * ROW_STEP, DISP_Z]; }

/* 시점마다 보여줄 가로 반폭(halfW)과 세로 반높이(halfH, 화면에 투영된
   월드 단위)를 정해 두고, 캔버스 비율로 필요한 카메라 거리를 계산한다.
   가로만 맞추면 넓은 화면에서 탁자가 멀리 작게 보이고(빈 공간만 큼),
   세로만 맞추면 폰에서 좌우가 잘린다. 둘 중 큰 쪽 거리를 쓴다.
   중심 z는 Lv3 행 위쪽에 여백이 남도록 잡았다. */
var VIEWS = {
  all: { x: 0, z: 0.2, halfW: 17.9, halfH: 12.4 }, /* 위 HUD 칩·아래 안내판 자리만큼 여백 */
  display: { x: -2.4, z: -1.4, halfW: 9.4, halfH: 5.4 },
  mine: { x: -0.5, z: 8.0, halfW: 10.8, halfH: 3.8 },
  dispenser: { x: -9.4, z: -8.2, halfW: 6.2, halfH: 4.4 },
};
var currentView = "all", manualZoom = false;
var resizeObs = null, stageCbs = null, stageFailed = false, firstFrameDone = false;
export function goView3D(name) {
  var v = VIEWS[name]; if (!v) return;
  currentView = name; manualZoom = false;
  camGoal = { x: v.x, z: v.z, r: fitRadius(v) };
}
function fitRadius(v) {
  var w = (container && container.clientWidth) || window.innerWidth;
  var h = (container && container.clientHeight) || window.innerHeight;
  var aspect = w / Math.max(1, h);
  var tanHalf = Math.tan(23 * Math.PI / 180);
  var need = Math.max(v.halfW / (tanHalf * aspect), v.halfH / tanHalf);
  return clamp(need, 13, 72);
}
function stageFail() {
  if (stageFailed) return;
  stageFailed = true;
  if (stageCbs && stageCbs.onFail) stageCbs.onFail();
}

export function init3D(el, onTap, cbs) {
  container = el; onTapCb = onTap; stageCbs = cbs || null;
  stageFailed = false; firstFrameDone = false;
  currentView = "all"; manualZoom = false;
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14; /* 무광 재질은 유지하고 노출만 올림 (너무 어둡다는 피드백) */
  el.appendChild(renderer.domElement);
  renderer.domElement.style.cssText = "width:100%;height:100%;display:block;touch-action:none;border-radius:14px";
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a1f33);
  scene.fog = new THREE.Fog(0x2a1f33, 70, 130);
  camera = new THREE.PerspectiveCamera(46, 1, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xfdf3e0, 0x4a3a4a, 0.95));
  var sun = new THREE.DirectionalLight(0xfff2dd, 1.65);
  sun.position.set(10, 26, 8); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -22; sun.shadow.camera.right = 22;
  sun.shadow.camera.top = 18; sun.shadow.camera.bottom = -18;
  scene.add(sun);
  var fill = new THREE.DirectionalLight(0xbcd2f0, 0.55);
  fill.position.set(-14, 18, -10); scene.add(fill);
  scene.add(buildStatic());
  camGoal = { x: VIEWS.all.x, z: VIEWS.all.z, r: fitRadius(VIEWS.all) };
  camCur = { x: camGoal.x, z: camGoal.z, r: camGoal.r + 6 };
  /* WebGL 컨텍스트가 끊기면 빈 캔버스만 남기지 않고 2D 보드로 전환한다 */
  renderer.domElement.addEventListener("webglcontextlost", function (e) {
    e.preventDefault();
    stageFail();
  });
  renderer.domElement.addEventListener("webglcontextrestored", function () {
    stageFailed = false; firstFrameDone = false;
    if (stageCbs && stageCbs.onRestore) stageCbs.onRestore();
  });

  var pointers = new Map(), downAt = 0, downPos = null, moved = 0, pinchD = 0;
  var dom = renderer.domElement;
  dom.addEventListener("pointerdown", function (e) {
    dom.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) { downAt = Date.now(); downPos = { x: e.clientX, y: e.clientY }; moved = 0; }
    if (pointers.size === 2) {
      var ps = [...pointers.values()];
      pinchD = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
    }
  });
  dom.addEventListener("pointermove", function (e) {
    if (!pointers.has(e.pointerId)) return;
    var prev = pointers.get(e.pointerId);
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    /* 화면 자체를 90도 돌려 그린 경우, 손가락 이동도 레이아웃 축으로 바꾼다 */
    if (stageRotated()) { var t = dx; dx = dy; dy = -t; }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      var ps = [...pointers.values()];
      var d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
      if (pinchD > 0) { camGoal.r = clamp(camGoal.r * (pinchD / d), 13, 72); manualZoom = true; }
      pinchD = d; moved += Math.abs(dx) + Math.abs(dy);
      camGoal.x = clamp(camGoal.x - dx * 0.06, -16, 16);
      camGoal.z = clamp(camGoal.z - dy * 0.06, -13, 13);
    } else if (pointers.size === 1) {
      moved += Math.abs(dx) + Math.abs(dy);
      var s = camGoal.r / 300;
      camGoal.x = clamp(camGoal.x - dx * s, -16, 16); /* 고정 뷰 상하좌우 이동 */
      camGoal.z = clamp(camGoal.z - dy * s * 1.25, -13, 13);
    }
  });
  function up(e) {
    var wasTap = pointers.size === 1 && moved < 9 && Date.now() - downAt < 450 && downPos;
    pointers.delete(e.pointerId);
    if (wasTap) handleTap(e.clientX, e.clientY);
  }
  dom.addEventListener("pointerup", up);
  dom.addEventListener("pointercancel", function (e) { pointers.delete(e.pointerId); });
  dom.addEventListener("wheel", function (e) {
    e.preventDefault();
    camGoal.r = clamp(camGoal.r * (e.deltaY > 0 ? 1.09 : 0.92), 13, 72);
    manualZoom = true;
  }, { passive: false });

  resize();
  window.addEventListener("resize", resize);
  /* 초기화 시점의 컨테이너 크기가 실제와 다르면(레이아웃 전 등) 캔버스가
     엉뚱한 크기로 굳는다. 크기 변화를 관찰해 다시 맞춘다. */
  if (typeof ResizeObserver !== "undefined") {
    resizeObs = new ResizeObserver(function () { resize(); });
    resizeObs.observe(el);
  }
  lastT = performance.now();
  var loop = function (t) {
    raf = requestAnimationFrame(loop);
    var dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
    camCur.x += (camGoal.x - camCur.x) * 0.12;
    camCur.z += (camGoal.z - camCur.z) * 0.12;
    camCur.r += (camGoal.r - camCur.r) * 0.12;
    camera.position.set(camCur.x, camCur.r * Math.cos(PHI), camCur.z + camCur.r * Math.sin(PHI));
    camera.lookAt(camCur.x, 0, camCur.z);
    if (dyn) dyn.traverse(function (o) {
      if (o.userData.pulse) o.material.opacity = 0.4 + 0.3 * Math.sin(t / 260);
    });
    flights = flights.filter(function (f) {
      f.t += dt / f.dur;
      if (f.t >= 1) { scene.remove(f.obj); return false; }
      var k = f.t, e2 = 1 - Math.pow(1 - k, 2);
      f.obj.position.set(
        f.from[0] + (f.to[0] - f.from[0]) * e2,
        1.2 + Math.sin(k * Math.PI) * 3.2,
        f.from[1] + (f.to[1] - f.from[1]) * e2);
      f.obj.rotation.y += dt * 5;
      return true;
    });
    try {
      renderer.render(scene, camera);
      if (!firstFrameDone) {
        firstFrameDone = true;
        if (stageCbs && stageCbs.onReady) stageCbs.onReady();
      }
    } catch (err) {
      cancelAnimationFrame(raf);
      stageFail();
    }
  };
  raf = requestAnimationFrame(loop);
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function resize() {
  if (!renderer || !container || !camera) return;
  var w = container.clientWidth || 360, h = container.clientHeight || 420;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  /* 직접 확대한 상태가 아니면 현재 시점을 새 비율에 다시 맞춘다 */
  if (!manualZoom && VIEWS[currentView]) camGoal.r = fitRadius(VIEWS[currentView]);
}
/* 세로 고정 화면에서는 탁자를 90도 돌려 그린다(theme.css). 캔버스의
   레이아웃 가로가 화면상 가로보다 길면 돌린 상태다. */
function stageRotated() {
  if (!renderer) return false;
  var rect = renderer.domElement.getBoundingClientRect();
  return renderer.domElement.clientWidth > rect.width + 2;
}
function handleTap(cx, cy) {
  if (!renderer || !onTapCb) return;
  var rect = renderer.domElement.getBoundingClientRect();
  var sx = (cx - rect.left) / rect.width, sy = (cy - rect.top) / rect.height;
  var ndc = stageRotated()
    ? new THREE.Vector2(sy * 2 - 1, sx * 2 - 1)
    : new THREE.Vector2(sx * 2 - 1, -sy * 2 + 1);
  var rc = new THREE.Raycaster();
  rc.setFromCamera(ndc, camera);
  var hits = rc.intersectObjects(pickables, false);
  if (hits.length && hits[0].object.userData.tap) onTapCb(hits[0].object.userData.tap);
}
export function destroy3D() {
  cancelAnimationFrame(raf);
  window.removeEventListener("resize", resize);
  if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
  if (renderer) { renderer.dispose(); if (renderer.domElement.parentNode) renderer.domElement.parentNode.removeChild(renderer.domElement); }
  renderer = null; scene = null; camera = null; container = null;
  dyn = null; pickables = []; flights = [];
  stageCbs = null; stageFailed = false; firstFrameDone = false;
  currentView = "all"; manualZoom = false;
}
