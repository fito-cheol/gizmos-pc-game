// @ts-nocheck
/* 기즈모 (Gizmos) 서버 권위 엔진 — 온라인 멀티플레이용.
   기존 1인 게임(gijeumo-geim)의 규칙·카드 분포·AI를 그대로 옮기고,
   async choose() 흐름을 명시적 pending-choice 상태머신으로 바꿨다.
   카드 112장(시작 + 레벨1/2/3 각 36, 레벨3은 16장만 사용),
   비용·승리점은 카드 분포표(gizmos card distribution v11)대로:
   Lv1 전부 비용1·1점 / Lv2 비용2~3, 승리점=비용 / Lv3 비용4~7, 승리점=비용
   (행동 금지 카드 비용4에 7·8점, 종료 보너스 비용7에 가변 점수). */

export const COLORS = {
  red: { name: "열", en: "Heat" },
  yellow: { name: "전기", en: "Electric" },
  blue: { name: "원자", en: "Atomic" },
  black: { name: "배터리", en: "Battery" },
  generic: { name: "무색", en: "Generic" },
};
export const COLOR_KEYS = ["red", "yellow", "blue", "black"];
export const TYPES = { file: "보관", pick: "획득", build: "제작", converter: "변환", upgrade: "업그레이드" };
export const AI_PROFILES = [
  { name: "AI · 엔진파 루미", style: "engine" },
  { name: "AI · 러시파 코볼트", style: "rush" },
  { name: "AI · 균형파 테슬라", style: "balance" },
];

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}
export function colorName(c) { return COLORS[c].name; }
export function vpText(card) { return card.vpStar ? "가변 점수" : card.vp + "점"; }
function colorList(cs) { return cs.map(colorName).join("·"); }
export function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function triggerText(card) {
  const t = card.trigger; if (!t) return "";
  if (t.kind === "file") return "보관 행동을 할 때";
  if (t.kind === "pick") return colorList(t.colors) + " 에너지를 획득할 때";
  if (t.kind === "build") {
    if (t.source === "archive") return "보관함에서 제작할 때";
    if (t.level) return "레벨 " + t.level + " 기즈모를 제작할 때";
    return colorList(t.colors) + " 기즈모를 제작할 때";
  }
  return "";
}
export function effectText(card) {
  const e = card.effect;
  if (e) {
    switch (e.kind) {
      case "draw": return "에너지 " + e.n + "개를 무작위로 뽑는다";
      case "pick": return "획득 행동 " + e.n + "회";
      case "vp": return "승리점 토큰 " + e.n + "개 획득";
      case "file": return "보관 행동 1회";
      case "research": return "연구 행동 1회";
      case "buildFree": return "레벨 1 기즈모 1개를 비용 없이 제작";
    }
  }
  if (card.conv) {
    const c = card.conv;
    if (c.kind === "from") return "제작 시 " + colorList(c.colors) + " 에너지 " + c.count + "개를 원하는 색으로 취급";
    if (c.kind === "any") return "제작 시 에너지 " + c.count + "개를 원하는 색으로 취급";
    if (c.kind === "double") return "제작 시 " + colorList(c.colors) + " 에너지 1개를 2개로 취급";
    if (c.kind === "doublePair") return "제작 시 " + colorList(c.colors) + " 에너지 각 1개를 2개로 취급";
  }
  if (card.up) {
    const u = card.up, parts = [];
    if (u.storage) parts.push("저장 한도 +" + u.storage);
    if (u.file) parts.push("보관 한도 +" + u.file);
    if (u.research) parts.push("연구 개수 +" + u.research);
    if (u.discount === "level2") parts.push("레벨 2 제작 비용 −1");
    if (u.discount === "level3") parts.push("레벨 3 제작 비용 −1");
    if (u.discount === "archive") parts.push("보관함에서 제작 시 비용 −1");
    if (u.discount === "research") parts.push("연구로 제작 시 비용 −1");
    if (u.award === "energy") parts.push("종료 시 남은 에너지 1개당 1점");
    if (u.award === "tokens") parts.push("종료 시 승리점 토큰 1개당 추가 1점");
    if (u.negator === "file") parts.push("더 이상 보관 행동을 할 수 없음");
    if (u.negator === "research") parts.push("더 이상 연구 행동을 할 수 없음");
    return parts.join(", ");
  }
  return "";
}

/* ---------- 덱 생성 ---------- */
const NAME_NOUNS = {
  file: ["분류 서랍", "색인 장치", "보관 캡슐", "정리 로봇", "자료 금고", "선별 기계", "아카이브 코어", "분류 컨베이어", "기록 장치", "보관 랙", "정렬 기어", "문서 분쇄기"],
  pick: ["수집 팔", "흡입 노즐", "채집 드론", "자석 집게", "에너지 그물", "흡수 코일", "채취 장치", "수확 기계", "포획 링", "집진 장치", "흡입 펌프", "채집 바구니"],
  build: ["조립 라인", "용접 팔", "제작 프레스", "자동 공장", "조립 로봇", "단조 장치", "생산 코어", "조립 기어", "제작 모듈", "공작 기계", "조립 돔", "생산 엔진"],
  converter: ["변환 코일", "에너지 교환기", "색 변환기", "증폭 장치", "변압 모듈", "전환 코어", "에너지 분리기", "증폭 코일", "변환 프레스", "교환 장치", "전환 링", "증폭기"],
  upgrade: ["확장 모듈", "강화 코어", "개량 장치", "증설 랙", "성능 칩", "확장 탱크", "강화 프레임", "개량 키트", "증설 모듈", "최적화 장치", "확장 코어", "강화 엔진"],
};

function makeCardFactory() {
  let seq = 0;
  function mkCard(level, type, color, cost, vp, extra) {
    const c = { id: "c" + (++seq), level, type, color, cost, vp };
    if (extra) for (const k in extra) c[k] = extra[k];
    const nouns = NAME_NOUNS[type];
    c.noun = nouns[(seq * 7 + level * 3) % nouns.length];
    c.name = (color === "generic" ? "만능 " : colorName(color) + " ") + c.noun + (level > 1 ? " Mk." + level : "");
    return c;
  }
  function starterCard() {
    return {
      id: "start" + (++seq), level: 0, type: "file", color: "generic", cost: 0, vp: 0,
      name: "시작 기즈모", noun: "시작 기즈모", trigger: { kind: "file" }, effect: { kind: "draw", n: 1 },
    };
  }
  return { mkCard, starterCard };
}

function buildDeck(level, mkCard) {
  const cards = [];
  const C = (idx) => COLOR_KEYS[idx % 4];
  let i, col, col2;
  if (level === 1) {
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(1, "pick", col, 1, 1, { trigger: { kind: "pick", colors: [col] }, effect: { kind: "draw", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 1); cards.push(mkCard(1, "pick", col, 1, 1, { trigger: { kind: "pick", colors: [col] }, effect: { kind: "draw", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 2); cards.push(mkCard(1, "file", col, 1, 1, { trigger: { kind: "file" }, effect: { kind: "pick", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(1, "build", col, 1, 1, { trigger: { kind: "build", colors: [col] }, effect: { kind: "draw", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 3); cards.push(mkCard(1, "build", col, 1, 1, { trigger: { kind: "build", colors: [col] }, effect: { kind: "pick", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(1, "converter", col, 1, 1, { conv: { kind: "from", colors: [col], count: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 1); cards.push(mkCard(1, "converter", col, 1, 1, { conv: { kind: "from", colors: [col], count: 1 } })); }
    cards.push(mkCard(1, "upgrade", C(0), 1, 1, { up: { storage: 2 } }));
    cards.push(mkCard(1, "upgrade", C(1), 1, 1, { up: { storage: 2 } }));
    cards.push(mkCard(1, "upgrade", C(2), 1, 1, { up: { file: 1 } }));
    cards.push(mkCard(1, "upgrade", C(3), 1, 1, { up: { file: 1 } }));
    cards.push(mkCard(1, "upgrade", C(0), 1, 1, { up: { research: 2 } }));
    cards.push(mkCard(1, "upgrade", C(1), 1, 1, { up: { research: 2 } }));
    cards.push(mkCard(1, "upgrade", C(2), 1, 1, { up: { storage: 1, file: 1 } }));
    cards.push(mkCard(1, "upgrade", C(3), 1, 1, { up: { storage: 1, research: 1 } }));
  } else if (level === 2) {
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(2, "pick", col, 3, 3, { trigger: { kind: "pick", colors: [col] }, effect: { kind: "pick", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i); col2 = C(i + 1); cards.push(i < 2 ? mkCard(2, "pick", col, 2, 2, { trigger: { kind: "pick", colors: [col, col2] }, effect: { kind: "vp", n: 1 } }) : mkCard(2, "pick", col, 2, 2, { trigger: { kind: "pick", colors: [col, col2] }, effect: { kind: "draw", n: 2 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 1); cards.push(mkCard(2, "file", col, 2, 2, { trigger: { kind: "file" }, effect: { kind: "research", n: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i + 2); cards.push(mkCard(2, "file", col, 3, 3, { trigger: { kind: "file" }, effect: { kind: "pick", n: 2 } })); }
    /* 레벨2 제작 카드는 두 색 중 하나를 제작할 때 발동한다 (레벨1 한 색 조건과 구분, 솔로판 수정 복원) */
    for (i = 0; i < 4; i++) { col = C(i); col2 = C(i + 1); cards.push(i < 2 ? mkCard(2, "build", col, 3, 3, { trigger: { kind: "build", colors: [col, col2] }, effect: { kind: "vp", n: 1 } }) : mkCard(2, "build", col, 2, 2, { trigger: { kind: "build", colors: [col, col2] }, effect: { kind: "pick", n: 1 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(2, "build", col, 2, 2, { trigger: { kind: "build", source: "archive" }, effect: { kind: "pick", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(2, "build", col, 2, 2, { trigger: { kind: "build", level: 2 }, effect: { kind: "draw", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(2, "converter", col, 2, 2, { conv: { kind: "any", count: 1 } })); }
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(2, "converter", col, 3, 3, { conv: { kind: "double", colors: [col] } })); }
    cards.push(mkCard(2, "upgrade", C(0), 3, 3, { up: { discount: "level2" } }));
    cards.push(mkCard(2, "upgrade", C(1), 3, 3, { up: { discount: "archive" } }));
    cards.push(mkCard(2, "upgrade", C(2), 3, 3, { up: { discount: "research" } }));
    cards.push(mkCard(2, "upgrade", C(3), 3, 3, { up: { storage: 2, file: 1 } }));
    cards.push(mkCard(2, "upgrade", C(0), 3, 3, { up: { research: 2, file: 1 } }));
    cards.push(mkCard(2, "upgrade", C(1), 3, 3, { up: { storage: 3 } }));
  } else {
    for (i = 0; i < 2; i++) { col = C(i * 2); col2 = C(i * 2 + 1); cards.push(mkCard(3, "pick", col, 7, 7, { trigger: { kind: "pick", colors: [col, col2] }, effect: { kind: "pick", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(3, "pick", col, 5, 5, { trigger: { kind: "pick", colors: [col] }, effect: { kind: "vp", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(3, "pick", col, 4, 4, { trigger: { kind: "pick", colors: [col] }, effect: { kind: "research", n: 1 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(3, "file", col, 6, 6, { trigger: { kind: "file" }, effect: { kind: "buildFree", n: 1 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(3, "file", col, 4, 4, { trigger: { kind: "file" }, effect: { kind: "vp", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(3, "file", col, 4, 4, { trigger: { kind: "file" }, effect: { kind: "pick", n: 2 } })); }
    for (i = 0; i < 4; i++) { col = C(i); cards.push(mkCard(3, "build", col, 5, 5, { trigger: { kind: "build", colors: [col] }, effect: { kind: "pick", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i); cards.push(mkCard(3, "build", col, 5, 5, { trigger: { kind: "build", source: "archive" }, effect: { kind: "vp", n: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(3, "build", col, 4, 4, { trigger: { kind: "build", level: 2 }, effect: { kind: "file", n: 1 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(3, "converter", col, 4, 4, { conv: { kind: "from", colors: [col], count: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); col2 = C(i * 2 + 1); cards.push(mkCard(3, "converter", col, 5, 5, { conv: { kind: "doublePair", colors: [col, col2] } })); }
    cards.push(mkCard(3, "converter", C(0), 4, 4, { conv: { kind: "any", count: 1 } }));
    cards.push(mkCard(3, "converter", "generic", 5, 5, { conv: { kind: "any", count: 2 } }));
    for (i = 0; i < 2; i++) cards.push(mkCard(3, "upgrade", "generic", 7, 0, { vpStar: true, up: { award: "energy" } }));
    for (i = 0; i < 2; i++) cards.push(mkCard(3, "upgrade", "generic", 7, 0, { vpStar: true, up: { award: "tokens" } }));
    cards.push(mkCard(3, "upgrade", C(0), 4, 7, { up: { negator: "file" } }));
    cards.push(mkCard(3, "upgrade", C(1), 4, 8, { up: { negator: "research" } }));
    for (i = 0; i < 2; i++) { col = C(i * 2 + 1); cards.push(mkCard(3, "upgrade", col, 6, 6, { up: { storage: 2, file: 1, research: 2 } })); }
    for (i = 0; i < 2; i++) { col = C(i * 2); cards.push(mkCard(3, "upgrade", col, 6, 6, { up: { discount: "level3" } })); }
  }
  return cards;
}

/* ---------- 파생 스탯 / 점수 / 지불 ---------- */
export function stats(p) {
  const s = { storage: 5, file: 1, research: 3, discounts: {}, negFile: false, negResearch: false };
  p.built.forEach((c) => {
    if (!c.up) return;
    if (c.up.storage) s.storage += c.up.storage;
    if (c.up.file) s.file += c.up.file;
    if (c.up.research) s.research += c.up.research;
    if (c.up.discount) s.discounts[c.up.discount] = (s.discounts[c.up.discount] || 0) + 1;
    if (c.up.negator === "file") s.negFile = true;
    if (c.up.negator === "research") s.negResearch = true;
  });
  return s;
}
export function level3Count(p) { return p.built.filter((c) => c.level === 3).length; }
export function scoreOf(p) {
  let s = p.vpTokens;
  p.built.forEach((c) => {
    s += c.vp;
    if (c.up && c.up.award === "energy") s += p.energy.length;
    if (c.up && c.up.award === "tokens") s += p.vpTokens;
  });
  return s;
}
export function energyCounts(p) {
  const m = { red: 0, yellow: 0, blue: 0, black: 0 };
  p.energy.forEach((c) => { m[c]++; });
  return m;
}
export function adjustedCost(p, card, source) {
  const st = stats(p);
  let cost = card.cost;
  if (card.level === 2 && st.discounts.level2) cost -= st.discounts.level2;
  if (card.level === 3 && st.discounts.level3) cost -= st.discounts.level3;
  if (source === "archive" && st.discounts.archive) cost -= st.discounts.archive;
  if (source === "research" && st.discounts.research) cost -= st.discounts.research;
  return Math.max(0, cost);
}
function availableConverters(p) {
  return p.built.filter((c) => c.type === "converter" && !p.used[c.id]);
}
function subsetFeasible(tokens, convs, target, cost) {
  const memo = {};
  function valueOf(ts) {
    let v = 0;
    ts.forEach((t) => { if (target === "generic" || t.c === target) v += t.v; });
    return v;
  }
  function dfs(ts, ci) {
    if (valueOf(ts) >= cost) return [];
    if (ci >= convs.length) return null;
    const key = ci + "|" + ts.map((t) => t.c + ":" + t.v).sort().join(",");
    if (key in memo) return memo[key];
    const conv = convs[ci].conv;
    let res = dfs(ts, ci + 1);
    if (res) { memo[key] = res; return res; }
    const destColors = [];
    if (target !== "generic") destColors.push(target);
    convs.slice(ci + 1).forEach((cc) => {
      if (cc.conv.kind === "double" || cc.conv.kind === "doublePair")
        cc.conv.colors.forEach((dc) => { if (destColors.indexOf(dc) < 0) destColors.push(dc); });
    });
    function tryApply(newTs) {
      const r = dfs(newTs, ci + 1);
      return r ? [convs[ci].id].concat(r) : null;
    }
    let i, j, k;
    if (conv.kind === "from" || conv.kind === "any") {
      const idxs = [];
      ts.forEach((t, ix) => { if (conv.kind === "any" || conv.colors.indexOf(t.c) >= 0) idxs.push(ix); });
      let subsets = [[]];
      idxs.forEach((ix) => {
        const cur = subsets.slice();
        cur.forEach((s) => { if (s.length < conv.count) subsets.push(s.concat([ix])); });
      });
      for (i = 0; i < subsets.length && !res; i++) {
        if (!subsets[i].length) continue;
        for (j = 0; j < destColors.length && !res; j++) {
          const nt = ts.map((t, ix) => subsets[i].indexOf(ix) >= 0 ? { c: destColors[j], v: t.v } : { c: t.c, v: t.v });
          res = tryApply(nt);
        }
      }
    } else if (conv.kind === "double") {
      for (i = 0; i < ts.length && !res; i++) {
        if (conv.colors.indexOf(ts[i].c) < 0) continue;
        const nt2 = ts.map((t, ix) => ix === i ? { c: t.c, v: t.v * 2 } : { c: t.c, v: t.v });
        res = tryApply(nt2);
      }
    } else if (conv.kind === "doublePair") {
      let opts = [ts];
      conv.colors.forEach((dc) => {
        const next = [];
        opts.forEach((base) => {
          next.push(base);
          base.forEach((t, ix) => {
            if (t.c === dc) next.push(base.map((t2, ix2) => ix2 === ix ? { c: t2.c, v: t2.v * 2 } : { c: t2.c, v: t2.v }));
          });
        });
        opts = next;
      });
      for (k = 0; k < opts.length && !res; k++) {
        if (opts[k] !== ts) res = tryApply(opts[k]);
      }
    }
    memo[key] = res;
    return res;
  }
  return dfs(tokens.map((c) => ({ c, v: 1 })), 0);
}
export function paymentPlan(p, card, source) {
  const cost = adjustedCost(p, card, source);
  if (cost <= 0) return { spend: [], converters: [], cost: 0 };
  const counts = energyCounts(p);
  if (card.color !== "generic" && counts[card.color] >= cost) {
    const sp = []; for (let i = 0; i < cost; i++) sp.push(card.color);
    return { spend: sp, converters: [], cost };
  }
  if (card.color === "generic" && p.energy.length >= cost) {
    const sorted = p.energy.slice().sort((a, b) => counts[b] - counts[a]);
    return { spend: sorted.slice(0, cost), converters: [], cost };
  }
  const convs = availableConverters(p);
  if (!convs.length) return null;
  const hasDouble = convs.some((c) => c.conv.kind === "double" || c.conv.kind === "doublePair");
  if (!hasDouble && p.energy.length < cost) return null;
  const toks = p.energy, n = toks.length;
  let best = null;
  const total = 1 << n;
  for (let mask = 1; mask < total; mask++) {
    const sub = [];
    for (let b = 0; b < n; b++) if (mask & (1 << b)) sub.push(toks[b]);
    if (best && sub.length > best.spend.length) continue;
    if (!hasDouble && sub.length < cost) continue;
    const used = subsetFeasible(sub, convs, card.color, cost);
    if (!used) continue;
    const targetUse = sub.filter((c) => c === card.color).length;
    const abundance = sub.reduce((a, c) => a + counts[c], 0);
    const cand = { spend: sub, converters: used, cost, rank: [sub.length, -targetUse, -abundance, used.length] };
    if (!best || cand.rank.join(",") < best.rank.join(",")) best = cand;
  }
  return best;
}
export function canAfford(p, card, source) { return !!paymentPlan(p, card, source); }

export function displayCards(G) {
  const out = [];
  [3, 2, 1].forEach((lv) => {
    G.display[lv].forEach((card, idx) => { if (card) out.push({ card, level: lv, idx, source: "display" }); });
  });
  return out;
}
export function mainActionAvailability(G, p) {
  const st = stats(p);
  const anyBuild = displayCards(G).some((d) => canAfford(p, d.card, "display")) ||
    p.archive.some((c) => canAfford(p, c, "archive"));
  return {
    file: !st.negFile && p.archive.length < st.file && displayCards(G).length > 0,
    pick: p.energy.length < st.storage && G.row.length > 0,
    build: anyBuild,
    research: !st.negResearch && [1, 2, 3].some((lv) => G.deckCounts[lv] > 0),
  };
}
export function finalRanking(G) {
  const n = G.players.length;
  return G.players.map((p, i) => ({
    seat: i, name: p.name, score: scoreOf(p), gizmos: p.built.length,
    lv3: level3Count(p), tokens: p.vpTokens, energy: p.energy.length,
    dist: (i - G.first + n) % n,
  })).sort((a, b) => b.score - a.score || b.gizmos - a.gizmos || b.energy - a.energy || b.dist - a.dist);
}

/* ---------- 게임 생성 ---------- */
export function createGame(seats, difficulty, firstSeat?: number) {
  const { mkCard, starterCard } = makeCardFactory();
  const decks = { 1: shuffle(buildDeck(1, mkCard)), 2: shuffle(buildDeck(2, mkCard)), 3: shuffle(buildDeck(3, mkCard)) };
  decks[3] = decks[3].slice(0, 16); /* 레벨3 20장 제외 */
  const bag = [];
  COLOR_KEYS.forEach((c) => { for (let i = 0; i < 13; i++) bag.push(c); });
  shuffle(bag);
  const players = seats.map((s) => ({
    name: s.name, isAI: !!s.isAI, style: s.style || "balance",
    energy: [], archive: [], built: [starterCard()], vpTokens: 0, used: {},
  }));
  const first =
    Number.isInteger(firstSeat) && firstSeat >= 0 && firstSeat < players.length
      ? firstSeat
      : Math.floor(Math.random() * players.length);
  const G = {
    decks, display: { 1: [], 2: [], 3: [] }, bag, row: [],
    players, first, current: first, round: 1, turnCount: 0,
    pending: [], prompt: null, research: null,
    endTriggered: false, endBy: null, over: false, log: [], chain: 0,
    difficulty: difficulty || "normal", eventSeq: 0,
  };
  [3, 2, 1].forEach((lv) => {
    const n = lv === 1 ? 4 : lv === 2 ? 3 : 2;
    for (let i = 0; i < n; i++) G.display[lv].push(G.decks[lv].pop());
  });
  for (let i = 0; i < 6; i++) G.row.push(G.bag.pop());
  addLog(G, "새 게임 시작! 선공은 <b>" + esc(players[first].name) + "</b> 입니다.", "turn");
  addLog(G, "레벨 3 기즈모 4개 또는 총 16개를 먼저 만들면 종료가 선언됩니다.");
  const events = [];
  pushEvent(G, events, { seat: first, kind: "start", icon: "star", announce: "게임 시작! 선공은 " + players[first].name });
  startTurn(G, events);
  advanceAI(G, events);
  return { state: G, events };
}

function addLog(G, html, cls) {
  G.log.push({ html, cls: cls || "" });
  if (G.log.length > 80) G.log.splice(0, G.log.length - 80);
}
function pname(p) { return "<b>" + esc(p.name) + "</b>"; }
function pushEvent(G, events, ev) {
  ev.seq = ++G.eventSeq;
  events.push(ev);
  return ev;
}

/* ---------- 기본 행동 (이벤트 기록 포함) ---------- */
function refillDisplay(G, lv, idx) {
  G.display[lv][idx] = G.decks[lv].length ? G.decks[lv].pop() : null;
  return G.display[lv][idx];
}
function refillRow(G) {
  while (G.row.length < 6 && G.bag.length) G.row.push(G.bag.pop());
}
function collectTriggers(G, p, event) {
  p.built.forEach((card) => {
    if (!card.trigger || p.used[card.id]) return;
    if (G.pending.some((x) => x.id === card.id)) return;
    if (event.excludeId === card.id) return;
    const t = card.trigger;
    let ok = false;
    if (event.kind === "file" && t.kind === "file") ok = true;
    if (event.kind === "pick" && t.kind === "pick" && t.colors.indexOf(event.color) >= 0) ok = true;
    if (event.kind === "build" && t.kind === "build") {
      if (t.source === "archive" && event.source === "archive") ok = true;
      else if (t.level && event.card.level === t.level) ok = true;
      else if (t.colors && (event.card.color === "generic" || t.colors.indexOf(event.card.color) >= 0)) ok = true;
    }
    if (ok) G.pending.push(card);
  });
}
function effectFeasible(G, p, card) {
  const st = stats(p), e = card.effect;
  switch (e.kind) {
    case "draw": return p.energy.length < st.storage && G.bag.length > 0;
    case "pick": return p.energy.length < st.storage && G.row.length > 0;
    case "vp": return true;
    case "file": return !st.negFile && p.archive.length < st.file && displayCards(G).length > 0;
    case "research": return !st.negResearch && [1, 2, 3].some((lv) => G.decks[lv].length > 0);
    case "buildFree": return G.display[1].some(Boolean) || p.archive.some((c) => c.level === 1);
  }
  return false;
}

function doPick(G, events, seat, rowIdx) {
  const p = G.players[seat];
  const color = G.row[rowIdx];
  G.row.splice(rowIdx, 1);
  p.energy.push(color);
  const before = G.row.length;
  refillRow(G);
  addLog(G, pname(p) + " " + colorName(color) + " 에너지 획득");
  pushEvent(G, events, {
    seat, kind: "pick", icon: "hand", color, rowIdx,
    refilled: G.row.length > before,
    announce: p.name + " — " + colorName(color) + " 구슬 획득",
  });
  collectTriggers(G, p, { kind: "pick", color });
  return color;
}
function doFile(G, events, seat, level, idx, fromResearchCard) {
  const p = G.players[seat];
  let card, refilled = null;
  if (fromResearchCard) {
    card = fromResearchCard;
    p.archive.push(card);
    addLog(G, pname(p) + " 연구로 「" + esc(card.name) + "」 보관");
  } else {
    card = G.display[level][idx];
    G.display[level][idx] = null;
    p.archive.push(card);
    refilled = refillDisplay(G, level, idx);
    addLog(G, pname(p) + " 「" + esc(card.name) + "」(Lv" + card.level + ") 보관");
  }
  pushEvent(G, events, {
    seat, kind: "file", icon: "folder", card, level, idx,
    source: fromResearchCard ? "research" : "display",
    refilledId: refilled ? refilled.id : null,
    announce: p.name + " — 「" + card.name + "」 Lv" + card.level + " 보관",
  });
  collectTriggers(G, p, { kind: "file" });
  return card;
}
function doBuild(G, events, seat, card, source, free) {
  const p = G.players[seat];
  const plan = free ? { spend: [], converters: [] } : paymentPlan(p, card, source);
  if (!plan) return false;
  plan.spend.forEach((c) => {
    const ix = p.energy.indexOf(c);
    if (ix >= 0) { p.energy.splice(ix, 1); G.bag.push(c); }
  });
  if (plan.spend.length) shuffle(G.bag);
  plan.converters.forEach((id) => { p.used[id] = true; });
  let refilled = null, level = card.level, idx = -1;
  if (source === "display") {
    idx = G.display[level].indexOf(card);
    if (idx >= 0) {
      G.display[level][idx] = null;
      refilled = refillDisplay(G, level, idx);
    }
  } else if (source === "archive") {
    const ai = p.archive.indexOf(card);
    if (ai >= 0) p.archive.splice(ai, 1);
  }
  p.built.push(card);
  addLog(G, pname(p) + " 「" + esc(card.name) + "」(Lv" + card.level + ", " + vpText(card) + ") 제작!" +
    (plan.spend.length ? " 에너지 " + plan.spend.map(colorName).join("·") + " 지불" : ""));
  let justEnded = false;
  if (!G.endTriggered && (level3Count(p) >= 4 || p.built.length >= 16)) {
    G.endTriggered = true; G.endBy = seat; justEnded = true;
    addLog(G, "⚑ " + pname(p) + " 종료 조건 달성! 모두 같은 턴 수까지 진행합니다.", "chain");
  }
  pushEvent(G, events, {
    seat, kind: "build", icon: "wrench", card, source, level, idx,
    spend: plan.spend, converters: plan.converters.length, free: !!free, justEnded,
    refilledId: refilled ? refilled.id : null,
    announce: p.name + " — 「" + card.name + "」 Lv" + card.level + " 제작" +
      (free ? " (무료)" : plan.spend.length ? " · " + plan.spend.map(colorName).join("·") + " 지불" : "") +
      (justEnded ? " · 종료 선언!" : ""),
  });
  collectTriggers(G, p, { kind: "build", card, source, excludeId: card.id });
  return true;
}
function doDrawRandom(G, events, seat, n, fromCard) {
  const p = G.players[seat];
  const st = stats(p), got = [];
  for (let i = 0; i < n; i++) {
    if (p.energy.length >= st.storage || !G.bag.length) break;
    const c = G.bag.pop(); p.energy.push(c); got.push(c);
  }
  if (got.length) {
    addLog(G, pname(p) + " 무작위 에너지 " + got.map(colorName).join("·") + " 뽑음");
    pushEvent(G, events, {
      seat, kind: "draw", icon: "hand", colors: got, fromCard: fromCard || null,
      announce: p.name + " — " + (fromCard ? "「" + fromCard.name + "」 발동 → " : "") +
        "무작위 " + got.map(colorName).join("·") + " 에너지 뽑음",
    });
  }
  return got;
}

/* ---------- 턴 흐름 상태머신 ---------- */
function startTurn(G, events) {
  const seat = G.current;
  const p = G.players[seat];
  p.used = {}; G.pending = []; G.chain = 0;
  G.turnCount++;
  if (G.current === G.first && G.turnCount > 1) G.round++;
  addLog(G, "— " + G.round + "라운드 · " + esc(p.name) + "의 턴 —", "turn");
  pushEvent(G, events, { seat, kind: "turn", icon: "star", round: G.round, announce: p.name + "의 턴" });
  G.prompt = { kind: "main", seat };
}
function endTurn(G, events) {
  const p = G.players[G.current];
  if (G.chain > 0) addLog(G, pname(p) + " 연쇄 " + G.chain + "회 발동으로 턴 종료");
  G.pending = [];
  const n = G.players.length;
  const endAfter = (G.first + n - 1) % n;
  if (G.endTriggered && G.current === endAfter) {
    G.over = true; G.prompt = null;
    const rank = finalRanking(G);
    addLog(G, "게임 종료! 우승: <b>" + esc(rank[0].name) + "</b> (" + rank[0].score + "점)", "turn");
    pushEvent(G, events, {
      seat: rank[0].seat, kind: "gameOver", icon: "star", ranking: rank,
      announce: "게임 종료! 우승: " + rank[0].name + " (" + rank[0].score + "점)",
    });
    return;
  }
  G.current = (G.current + 1) % n;
  startTurn(G, events);
}
function enterTriggers(G, events) {
  const seat = G.current;
  const p = G.players[seat];
  G.pending = G.pending.filter((c) => !p.used[c.id] && effectFeasible(G, p, c));
  if (!G.pending.length) { endTurn(G, events); return; }
  G.prompt = { kind: "trigger", seat };
}
function startResearch(G, events, seat, level) {
  const p = G.players[seat];
  const st = stats(p);
  const drawn = [];
  while (drawn.length < st.research && G.decks[level].length) drawn.push(G.decks[level].pop());
  if (!drawn.length) {
    addLog(G, pname(p) + " 연구했지만 덱이 비어 있습니다.");
    pushEvent(G, events, { seat, kind: "researchEmpty", icon: "search", level, announce: p.name + " — 연구했지만 덱이 비어 있음" });
    enterTriggers(G, events);
    return;
  }
  addLog(G, pname(p) + " 레벨 " + level + " 덱 연구 (" + drawn.length + "장 확인)");
  pushEvent(G, events, {
    seat, kind: "research", icon: "search", level, count: drawn.length,
    announce: p.name + " — 레벨 " + level + " 덱 연구 중 (" + drawn.length + "장 확인)",
  });
  G.research = { seat, level, cards: drawn };
  G.prompt = { kind: "researchChoice", seat };
}
function executeEffect(G, events, seat, card) {
  const p = G.players[seat];
  const e = card.effect;
  addLog(G, "↳ " + pname(p) + " 「" + esc(card.name) + "」 발동: " + esc(effectText(card)), "chain");
  G.chain++;
  pushEvent(G, events, {
    seat, kind: "trigger", icon: { draw: "hand", pick: "hand", vp: "star", file: "folder", research: "search", buildFree: "wrench" }[e.kind] || "star",
    card, announce: p.name + " — 「" + card.name + "」 발동 → " + effectText(card),
  });
  if (e.kind === "draw") { doDrawRandom(G, events, seat, e.n, card); enterTriggers(G, events); return; }
  if (e.kind === "vp") {
    p.vpTokens += e.n;
    addLog(G, pname(p) + " 승리점 토큰 +" + e.n + " (총 " + p.vpTokens + ")");
    pushEvent(G, events, {
      seat, kind: "vp", icon: "star", card, n: e.n,
      announce: p.name + " — 승리점 토큰 +" + e.n,
    });
    enterTriggers(G, events); return;
  }
  if (e.kind === "pick") {
    G.prompt = { kind: "pickTarget", seat, left: e.n, fromCardId: card.id };
    return;
  }
  if (e.kind === "file") { G.prompt = { kind: "fileTarget", seat, fromCardId: card.id }; return; }
  if (e.kind === "research") { G.prompt = { kind: "researchDeck", seat, fromCardId: card.id }; return; }
  if (e.kind === "buildFree") { G.prompt = { kind: "buildFreeTarget", seat, fromCardId: card.id }; return; }
  enterTriggers(G, events);
}

/* ---------- 선택 적용 (검증 포함) ---------- */
export class ChoiceError extends Error {}
function fail(msg) { throw new ChoiceError(msg); }

export function applyChoice(G, seat, choice, events) {
  if (G.over) fail("이미 끝난 게임입니다.");
  const pr = G.prompt;
  if (!pr) fail("지금은 선택할 차례가 아닙니다.");
  if (pr.seat !== seat) fail("다른 플레이어의 차례입니다.");
  const p = G.players[seat];
  const st = stats(p);

  if (pr.kind === "main") {
    const a = choice || {};
    if (a.kind === "pass") {
      const av = mainActionAvailability({ ...G, deckCounts: deckCounts(G) }, p);
      if (av.file || av.pick || av.build || av.research) fail("할 수 있는 행동이 있어 턴을 넘길 수 없습니다.");
      addLog(G, pname(p) + " 할 수 있는 행동이 없어 턴을 넘깁니다.");
      pushEvent(G, events, { seat, kind: "pass", icon: "ban", announce: p.name + " — 할 행동이 없어 턴 넘김" });
      enterTriggers(G, events); return;
    }
    if (a.kind === "pick") {
      if (p.energy.length >= st.storage) fail("에너지 저장 공간이 가득 찼습니다.");
      if (!(a.rowIdx >= 0 && a.rowIdx < G.row.length)) fail("고를 수 없는 구슬입니다.");
      doPick(G, events, seat, a.rowIdx);
      enterTriggers(G, events); return;
    }
    if (a.kind === "file") {
      if (st.negFile) fail("보관 행동을 할 수 없는 상태입니다.");
      if (p.archive.length >= st.file) fail("보관함이 가득 찼습니다.");
      const card = G.display[a.level] && G.display[a.level][a.idx];
      if (!card) fail("고를 수 없는 카드입니다.");
      doFile(G, events, seat, a.level, a.idx);
      enterTriggers(G, events); return;
    }
    if (a.kind === "build") {
      let card = null;
      if (a.source === "display") card = G.display[a.level] && G.display[a.level][a.idx];
      else if (a.source === "archive") card = p.archive[a.archiveIdx];
      if (!card) fail("고를 수 없는 카드입니다.");
      if (!canAfford(p, card, a.source)) fail("에너지가 부족합니다.");
      doBuild(G, events, seat, card, a.source, false);
      enterTriggers(G, events); return;
    }
    if (a.kind === "research") {
      if (st.negResearch) fail("연구 행동을 할 수 없는 상태입니다.");
      if (![1, 2, 3].includes(a.level) || !G.decks[a.level].length) fail("연구할 수 없는 덱입니다.");
      startResearch(G, events, seat, a.level);
      return;
    }
    fail("알 수 없는 행동입니다.");
  }

  if (pr.kind === "trigger") {
    if (!choice || !choice.cardId) {
      G.pending = [];
      endTurn(G, events); return;
    }
    const ix = G.pending.findIndex((c) => c.id === choice.cardId);
    if (ix < 0) fail("발동할 수 없는 기즈모입니다.");
    const card = G.pending.splice(ix, 1)[0];
    p.used[card.id] = true;
    executeEffect(G, events, seat, card);
    return;
  }

  if (pr.kind === "pickTarget") {
    if (!choice || choice.rowIdx == null) { enterTriggers(G, events); return; }
    if (p.energy.length >= st.storage) fail("에너지 저장 공간이 가득 찼습니다.");
    if (!(choice.rowIdx >= 0 && choice.rowIdx < G.row.length)) fail("고를 수 없는 구슬입니다.");
    doPick(G, events, seat, choice.rowIdx);
    const left = (pr.left || 1) - 1;
    if (left > 0 && p.energy.length < stats(p).storage && G.row.length) {
      G.prompt = { kind: "pickTarget", seat, left, fromCardId: pr.fromCardId };
    } else {
      if (left > 0) addLog(G, pname(p) + " 저장 공간이 없어 획득을 건너뜁니다.");
      enterTriggers(G, events);
    }
    return;
  }

  if (pr.kind === "fileTarget") {
    if (!choice || choice.level == null) { enterTriggers(G, events); return; }
    const card = G.display[choice.level] && G.display[choice.level][choice.idx];
    if (!card) fail("고를 수 없는 카드입니다.");
    if (st.negFile || p.archive.length >= st.file) fail("보관할 수 없습니다.");
    doFile(G, events, seat, choice.level, choice.idx);
    enterTriggers(G, events); return;
  }

  if (pr.kind === "researchDeck") {
    if (!choice || choice.level == null) { enterTriggers(G, events); return; }
    if (![1, 2, 3].includes(choice.level) || !G.decks[choice.level].length) fail("연구할 수 없는 덱입니다.");
    startResearch(G, events, seat, choice.level);
    return;
  }

  if (pr.kind === "buildFreeTarget") {
    if (!choice || !choice.source) { enterTriggers(G, events); return; }
    let card = null;
    if (choice.source === "display") card = G.display[1][choice.idx];
    else if (choice.source === "archive") card = p.archive[choice.archiveIdx];
    if (!card || card.level !== 1) fail("레벨 1 기즈모만 무료로 제작할 수 있습니다.");
    doBuild(G, events, seat, card, choice.source, true);
    enterTriggers(G, events); return;
  }

  if (pr.kind === "researchChoice") {
    const r = G.research;
    if (!r || r.seat !== seat) fail("연구 정보가 없습니다.");
    const drawn = r.cards;
    const rest = drawn.slice();
    const c = choice || { type: "none" };
    if (c.type === "build" || c.type === "file") {
      const card = drawn[c.idx];
      if (!card) fail("고를 수 없는 카드입니다.");
      if (c.type === "build" && !canAfford(p, card, "research")) fail("에너지가 부족합니다.");
      if (c.type === "file" && (st.negFile || p.archive.length >= st.file)) fail("보관할 수 없습니다.");
      rest.splice(c.idx, 1);
      G.research = null;
      G.decks[r.level] = rest.concat(G.decks[r.level]);
      if (c.type === "build") doBuild(G, events, seat, card, "research", false);
      else doFile(G, events, seat, r.level, c.idx, card);
    } else {
      addLog(G, pname(p) + " 연구에서 아무것도 고르지 않았습니다.");
      pushEvent(G, events, { seat, kind: "researchNone", icon: "search", level: r.level, announce: p.name + " — 연구에서 아무것도 고르지 않음" });
      G.research = null;
      G.decks[r.level] = rest.concat(G.decks[r.level]);
    }
    enterTriggers(G, events); return;
  }

  fail("알 수 없는 선택입니다.");
}

export function deckCounts(G) {
  return { 1: G.decks[1].length, 2: G.decks[2].length, 3: G.decks[3].length };
}

/* ---------- AI (기존 1인 게임과 동일) ---------- */
function effectValue(card) {
  const e = card.effect;
  if (e) {
    switch (e.kind) {
      case "draw": return 1.15 * e.n;
      case "pick": return 1.55 * e.n;
      case "vp": return 2.1 * e.n;
      case "file": return 1.35;
      case "research": return 1.8;
      case "buildFree": return 3.4;
    }
  }
  if (card.conv) {
    if (card.conv.kind === "any") return 2.2 * card.conv.count;
    if (card.conv.kind === "from") return 1.5 * card.conv.count;
    if (card.conv.kind === "double") return 2.0;
    if (card.conv.kind === "doublePair") return 3.2;
  }
  if (card.up) {
    const u = card.up; let v = 0;
    if (u.storage) v += 0.75 * u.storage;
    if (u.file) v += 1.5 * u.file;
    if (u.research) v += 0.8 * u.research;
    if (u.discount) v += 2.0;
    if (u.award) v += 3.2;
    if (u.negator) v -= 1.6;
    return v;
  }
  return 0;
}
function triggerFrequency(p, card) {
  if (card.type === "converter" || card.type === "upgrade") return 1;
  const t = card.trigger;
  if (t.kind === "file") {
    const fileBoost = p.built.filter((c) => c.effect && c.effect.kind === "file").length;
    return 0.55 + 0.3 * fileBoost;
  }
  if (t.kind === "pick") {
    const pickBoost = p.built.filter((c) => c.effect && c.effect.kind === "pick").length;
    return 0.35 * t.colors.length + 0.28 * pickBoost;
  }
  if (t.kind === "build") {
    if (t.source === "archive") return 0.45;
    if (t.level) return 0.4;
    return 0.5;
  }
  return 0.5;
}
function cardValue(p, card) {
  const styleW = p.style === "engine" ? 1.3 : p.style === "rush" ? 0.8 : 1.0;
  const vpW = p.style === "rush" ? 1.25 : 1.0;
  let v = (card.vpStar ? 3 : card.vp) * 2.6 * vpW + effectValue(card) * triggerFrequency(p, card) * styleW;
  v += card.level * 0.35;
  if (card.up && card.up.award === "energy") v += Math.min(3, stats(p).storage * 0.25);
  if (card.up && card.up.award === "tokens") v += Math.min(3, p.vpTokens * 0.5);
  p.built.forEach((c) => {
    if (c.trigger && c.trigger.kind === "build" && c.trigger.colors &&
      (card.color === "generic" || c.trigger.colors.indexOf(card.color) >= 0)) v += 0.55;
  });
  return v;
}
function missingFor(p, card) {
  const cost = adjustedCost(p, card, "display");
  if (card.color === "generic") return Math.max(0, cost - p.energy.length);
  return Math.max(0, cost - energyCounts(p)[card.color]);
}
function pickColorValue(G, p, color) {
  let v = 1.0;
  const counts = energyCounts(p);
  const targets = p.archive.concat(displayCards(G).map((d) => d.card));
  targets.forEach((card) => {
    if (card.color === color) {
      const miss = missingFor(p, card);
      if (miss === 1) v += 2.2; else if (miss === 2) v += 1.2; else if (miss > 2) v += 0.4;
      if (p.archive.indexOf(card) >= 0) v += 0.5;
    }
    if (card.color === "generic" && missingFor(p, card) <= 2) v += 0.5;
  });
  p.built.forEach((c) => {
    if (c.trigger && c.trigger.kind === "pick" && c.trigger.colors.indexOf(color) >= 0 && !p.used[c.id])
      v += effectValue(c) * 0.75;
  });
  v -= counts[color] * 0.18;
  return v;
}
function denialValue(G, p, card) {
  let v = 0;
  G.players.forEach((o) => {
    if (o === p) return;
    if (canAfford(o, card, "display")) v = Math.max(v, card.vp * 0.8 + card.level * 0.4);
    if (level3Count(o) >= 3 && card.level === 3) v += 2.5;
    if (o.built.length >= 14) v += 1.2;
  });
  return v;
}
function aiNoise(G) {
  if (G.difficulty === "easy") return (Math.random() - 0.5) * 3.4;
  if (G.difficulty === "hard") return (Math.random() - 0.5) * 0.5;
  return (Math.random() - 0.5) * 1.5;
}
function endgamePressure(G, p) {
  const oppNear = G.players.some((o) => o !== p && (level3Count(o) >= 3 || o.built.length >= 14));
  const iNear = level3Count(p) >= 3 || p.built.length >= 14;
  const myScore = scoreOf(p);
  const others = G.players.filter((o) => o !== p);
  const bestOpp = others.length ? Math.max(...others.map(scoreOf)) : 0;
  return { oppNear, iNear, leading: myScore >= bestOpp, scoreGap: myScore - bestOpp };
}
function aiMainAction(G, p) {
  const st = stats(p), options = [], eg = endgamePressure(G, p);
  const diffW = G.difficulty === "hard" ? 1.5 : G.difficulty === "easy" ? 0.4 : 1.0;
  const buildTargets = displayCards(G).map((d) => ({ card: d.card, source: "display", level: d.level, idx: d.idx }))
    .concat(p.archive.map((card, idx) => ({ card, source: "archive", archiveIdx: idx })));
  buildTargets.forEach((t) => {
    if (!canAfford(p, t.card, t.source)) return;
    let v = cardValue(p, t.card) - adjustedCost(p, t.card, t.source) * 0.42 + 2.3;
    if (t.card.level === 1 && p.built.length < 9) v += 0.9;
    if (t.source === "archive") v += 0.4;
    p.built.forEach((c) => {
      if (c.trigger && c.trigger.kind === "build" && !p.used[c.id]) {
        const tt = c.trigger; let hit = false;
        if (tt.source === "archive" && t.source === "archive") hit = true;
        if (tt.level && t.card.level === tt.level) hit = true;
        if (tt.colors && (t.card.color === "generic" || tt.colors.indexOf(t.card.color) >= 0)) hit = true;
        if (hit) v += effectValue(c) * 0.65;
      }
    });
    const triggersEnd = (t.card.level === 3 && level3Count(p) === 3) || p.built.length === 15;
    if (triggersEnd) v += eg.leading ? 7 : -3;
    if (eg.oppNear && t.card.vp >= 3) v += 2.2 * diffW;
    if (p.style === "rush") v += t.card.vp * 0.5;
    options.push({ score: v + aiNoise(G), action: { kind: "build", source: t.source, level: t.level, idx: t.idx, archiveIdx: t.archiveIdx } });
  });
  if (p.energy.length < st.storage) {
    const seen = {};
    G.row.forEach((color, idx) => {
      if (seen[color]) return; seen[color] = true;
      const anyBuildable = buildTargets.some((t) => canAfford(p, t.card, t.source));
      options.push({
        score: pickColorValue(G, p, color) + (anyBuildable ? 0 : 0.7) + aiNoise(G),
        action: { kind: "pick", rowIdx: idx },
      });
    });
  }
  if (!st.negFile && p.archive.length < st.file) {
    displayCards(G).forEach((d) => {
      let v = cardValue(p, d.card) * 0.52 - 0.7 + denialValue(G, p, d.card) * 0.55 * diffW;
      if (canAfford(p, d.card, "display")) v -= 1.6;
      v -= missingFor(p, d.card) * 0.55;
      if (d.card.level === 3 && p.built.length < 8) v -= 1.8;
      p.built.forEach((c) => {
        if (c.trigger && c.trigger.kind === "file" && !p.used[c.id]) v += effectValue(c) * 0.6;
      });
      if (p.style === "engine") v += 0.7;
      options.push({ score: v + aiNoise(G), action: { kind: "file", level: d.level, idx: d.idx } });
    });
  }
  if (!st.negResearch) {
    [1, 2, 3].forEach((lv) => {
      if (!G.decks[lv].length) return;
      const typicalCost = lv === 1 ? 1.8 : lv === 2 ? 3.5 : 5.5;
      const counts2 = energyCounts(p);
      const maxColor = Math.max(counts2.red, counts2.yellow, counts2.blue, counts2.black);
      let affordProb = Math.min(1, Math.pow(maxColor / typicalCost, 1.4));
      if (lv === 3) affordProb = Math.max(affordProb, Math.min(1, p.energy.length / 7) * 0.5);
      let v = (lv === 1 ? 2.6 : lv === 2 ? 4.4 : 6.2) * (0.12 + 0.88 * affordProb) + st.research * 0.18 - 1.3;
      if (p.archive.length >= st.file) v *= 0.5;
      if (p.style === "engine") v += 0.5;
      options.push({ score: v + aiNoise(G), action: { kind: "research", level: lv } });
    });
  }
  if (!options.length) return { kind: "pass" };
  options.sort((a, b) => b.score - a.score);
  return options[0].action;
}
function aiChoice(G) {
  const pr = G.prompt;
  const p = G.players[pr.seat];
  switch (pr.kind) {
    case "main": return aiMainAction(G, p);
    case "trigger": {
      const order = { research: 5, file: 5, buildFree: 5, pick: 4, draw: 3, vp: 2 };
      const sorted = G.pending.slice().sort((a, b) =>
        (order[b.effect.kind] - order[a.effect.kind]) || (effectValue(b) - effectValue(a)));
      return sorted.length ? { cardId: sorted[0].id } : { cardId: null };
    }
    case "pickTarget": {
      let best = -1, bestV = -1e9;
      G.row.forEach((color, idx) => {
        const v = pickColorValue(G, p, color) + aiNoise(G) * 0.4;
        if (v > bestV) { bestV = v; best = idx; }
      });
      return { rowIdx: best >= 0 ? best : null };
    }
    case "fileTarget": {
      let best = null, bestV = -1e9;
      displayCards(G).forEach((d) => {
        const v = cardValue(p, d.card) + denialValue(G, p, d.card) * 0.5 - missingFor(p, d.card) * 0.35 + aiNoise(G) * 0.4;
        if (v > bestV) { bestV = v; best = d; }
      });
      return best ? { level: best.level, idx: best.idx } : null;
    }
    case "researchDeck": {
      if (p.energy.length >= 5 && G.decks[3].length) return { level: 3 };
      if (p.energy.length >= 3 && G.decks[2].length) return { level: 2 };
      if (G.decks[1].length) return { level: 1 };
      return { level: G.decks[2].length ? 2 : 3 };
    }
    case "buildFreeTarget": {
      const cands = displayCards(G).filter((d) => d.level === 1)
        .map((d) => ({ card: d.card, source: "display", idx: d.idx }))
        .concat(p.archive.map((c, archiveIdx) => ({ card: c, source: "archive", archiveIdx }))
          .filter((x) => x.card.level === 1));
      if (!cands.length) return null;
      cands.sort((a, b) => cardValue(p, b.card) - cardValue(p, a.card));
      const t = cands[0];
      return { source: t.source, idx: t.idx, archiveIdx: t.archiveIdx };
    }
    case "researchChoice": {
      const st = stats(p);
      let best = { type: "none" }, bestV = 1.6;
      G.research.cards.forEach((card, idx) => {
        if (canAfford(p, card, "research")) {
          const v = cardValue(p, card) - adjustedCost(p, card, "research") * 0.42 + 1.4;
          if (v > bestV) { bestV = v; best = { type: "build", idx }; }
        }
        if (!st.negFile && p.archive.length < st.file) {
          const v2 = cardValue(p, card) * 0.52 + denialValue(G, p, card) * 0.4 - missingFor(p, card) * 0.65 -
            (card.level === 3 && p.built.length < 8 ? 1.8 : 0);
          if (v2 > bestV) { bestV = v2; best = { type: "file", idx }; }
        }
      });
      return best;
    }
  }
  return null;
}

/* AI 차례를 사람 차례(또는 종료)까지 한 번에 진행. 이벤트는 클라이언트가 순서대로 재생한다. */
export function advanceAI(G, events) {
  let guard = 0;
  while (!G.over && G.prompt && G.players[G.prompt.seat].isAI && guard++ < 600) {
    applyChoice(G, G.prompt.seat, aiChoice(G), events);
  }
  return events;
}

/* 뷰어용으로 숨은 정보를 가린 상태 */
export function publicView(G, viewerSeat) {
  return {
    players: G.players.map((p) => ({
      name: p.name, isAI: p.isAI, style: p.style,
      energy: p.energy, archive: p.archive, built: p.built,
      vpTokens: p.vpTokens, used: p.used,
    })),
    display: G.display,
    deckCounts: deckCounts(G),
    bagCount: G.bag.length,
    row: G.row,
    first: G.first, current: G.current, round: G.round, turnCount: G.turnCount,
    pending: G.pending,
    prompt: G.prompt ? { ...G.prompt } : null,
    research: G.research
      ? {
          seat: G.research.seat, level: G.research.level,
          count: G.research.cards.length,
          cards: G.research.seat === viewerSeat ? G.research.cards : null,
        }
      : null,
    endTriggered: G.endTriggered, endBy: G.endBy, over: G.over,
    log: G.log, chain: G.chain, difficulty: G.difficulty,
    ranking: G.over ? finalRanking(G) : null,
  };
}
