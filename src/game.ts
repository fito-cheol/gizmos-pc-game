// @ts-nocheck
/* 기즈모 게임 화면 — 기존 1인 게임의 렌더링·애니메이션·효과음을 그대로 옮기고
   서버 상태(publicView)를 받아 그린다. 내 자리가 항상 players[0]이 되도록
   회전시켜 두므로 기존 보드/요약판/연출 코드가 그대로 동작한다.
   상대 행동은 서버 이벤트를 순서 큐로 하나씩 재생한다. */
import { ASSETS } from "./assets";
import { init3D, sync3D, destroy3D, goView3D, fly3D, boardPos3D, displayPos3D, deckPos3D, rowPos3D } from "./scene3d";

var ROOT_EL = null;
var CALLBACKS = { onChoice: function(){}, onRematch: function(){}, onLeave: function(){} };
var CHOICE_LOCK = false;
"use strict";
/* ================= 기즈모 (Gizmos) 엔진 =================
   원작 규칙 재구현: 카드 112장(시작 4 + 레벨1/2/3 각 36, 레벨3은 20장 제외),
   에너지 52개(4색 각 13), 공개장 4/3/2, 에너지 줄 6개.
   행동: 보관(File) / 획득(Pick) / 제작(Build) / 연구(Research).
   기즈모는 한 턴에 1번만 발동, 연쇄 반응 지원.
   종료: 레벨3 4번째 또는 총 16번째 기즈모 제작 → 동등 턴까지 진행 후 점수 계산. */

var COLORS = {
  red:    {name:"열",   en:"Heat"},
  yellow: {name:"전기", en:"Electric"},
  blue:   {name:"원자", en:"Atomic"},
  black:  {name:"배터리", en:"Battery"},
  generic:{name:"무색", en:"Generic"}
};
var COLOR_KEYS = ["red","yellow","blue","black"];
var TYPES = {file:"보관", pick:"획득", build:"제작", converter:"변환", upgrade:"업그레이드"};
/* 아이콘 문법: 에너지 색마다 고정 아이콘(열=불꽃, 전기=번개, 원자=원자, 배터리=배터리),
   행동마다 고정 아이콘(보관=폴더, 획득=손, 제작=렌치, 변환=교환, 업그레이드=상승, 연구=돋보기).
   카드 상단 바는 왼쪽 검은 아이콘=조건, 화살표 안 흰 아이콘=효과로 읽는다. */
function svgIcon(inner,fill){
  return '<svg viewBox="0 0 24 24" aria-hidden="true" '+(fill?
    'fill="currentColor"':'fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"')+'>'+inner+'</svg>';
}
var ICON = {
  flame: svgIcon('<path d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z"/>',true),
  bolt: svgIcon('<path d="M13 2 4.2 13.6c-.35.47.02 1.15.6 1.15H11l-1.1 6.7c-.1.62.72.95 1.1.45L19.8 10.4c.35-.47-.02-1.15-.6-1.15H13l1.1-6.7c.1-.62-.72-.95-1.1-.45z"/>',true),
  atom: svgIcon('<circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none"/>'+
    '<ellipse cx="12" cy="12" rx="10" ry="4.1"/>'+
    '<ellipse cx="12" cy="12" rx="10" ry="4.1" transform="rotate(60 12 12)"/>'+
    '<ellipse cx="12" cy="12" rx="10" ry="4.1" transform="rotate(120 12 12)"/>'),
  battery: svgIcon('<path fill-rule="evenodd" d="M15.5 4.5h-1.7v-2h-3.6v2H8.5A2.5 2.5 0 0 0 6 7v12.5A2.5 2.5 0 0 0 8.5 22h7A2.5 2.5 0 0 0 18 19.5V7a2.5 2.5 0 0 0-2.5-2.5zM13.1 8.2 9.4 13h2.5l-.9 4.8 3.7-4.8h-2.5l.9-4.8z"/>',true),
  any: svgIcon('<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/>'),
  hand: svgIcon('<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/>'+
    '<path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-6-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>'),
  wrench: svgIcon('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-8 8l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 8-8l-3.8 3.8z"/>',true),
  folder: svgIcon('<path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/>',true),
  search: svgIcon('<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>'),
  swap: svgIcon('<path d="M4 7h13M13 3l4 4-4 4M20 17H7M11 13l-4 4 4 4"/>'),
  up: svgIcon('<path d="m5 13 7-7 7 7M5 20l7-7 7 7"/>'),
  star: svgIcon('<path d="M12 17.3 18.2 21l-1.6-7L22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2 7.4 14 5.8 21z"/>',true),
  tag: svgIcon('<path d="M12.6 2.6 21.4 11.4a2 2 0 0 1 0 2.8l-7.2 7.2a2 2 0 0 1-2.8 0L2.6 12.6A2 2 0 0 1 2 11.2V4a2 2 0 0 1 2-2h7.2a2 2 0 0 1 1.4.6z"/><circle cx="7.5" cy="7.5" r="1.6" fill="currentColor" stroke="none"/>'),
  ban: svgIcon('<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>')
};
var ENERGY_ICON = {red:ICON.flame, yellow:ICON.bolt, blue:ICON.atom, black:ICON.battery, generic:ICON.any};
var TYPE_ICON_NAME = {file:"folder", pick:"hand", build:"wrench", converter:"swap", upgrade:"up"};
/* 카드명(기계 이름)별 일러스트: 이름이 다르면 그림도 다르다.
   같은 기계라도 에너지 색이 다르면 카드 프레임 색 틴트로 구분한다. */
var CARD_ART_BY_NOUN = {
  /* 보관 */ "분류 서랍":ASSETS["card-art-01.jpg"], "색인 장치":ASSETS["card-art-02.jpg"], "보관 캡슐":ASSETS["card-art-03.jpg"], "정리 로봇":ASSETS["card-art-04.jpg"],
    "자료 금고":ASSETS["card-art-05.jpg"], "선별 기계":ASSETS["card-art-06.jpg"], "아카이브 코어":ASSETS["card-art-07.jpg"], "분류 컨베이어":ASSETS["card-art-08.jpg"],
    "기록 장치":ASSETS["card-art-09.jpg"], "보관 랙":ASSETS["card-art-10.jpg"], "정렬 기어":ASSETS["card-art-11.jpg"], "문서 분쇄기":ASSETS["card-art-12.jpg"],
  /* 획득 */ "수집 팔":ASSETS["card-art-13.jpg"], "흡입 노즐":ASSETS["card-art-14.jpg"], "채집 드론":ASSETS["card-art-15.jpg"], "자석 집게":ASSETS["card-art-16.jpg"],
    "에너지 그물":ASSETS["card-art-17.jpg"], "흡수 코일":ASSETS["card-art-18.jpg"], "채취 장치":ASSETS["card-art-19.jpg"], "수확 기계":ASSETS["card-art-20.jpg"],
    "포획 링":ASSETS["card-art-21.jpg"], "집진 장치":ASSETS["card-art-22.jpg"], "흡입 펌프":ASSETS["card-art-23.jpg"], "채집 바구니":ASSETS["card-art-24.jpg"],
  /* 제작 */ "조립 라인":ASSETS["card-art-25.jpg"], "용접 팔":ASSETS["card-art-26.jpg"], "제작 프레스":ASSETS["card-art-27.jpg"], "자동 공장":ASSETS["card-art-28.jpg"],
    "조립 로봇":ASSETS["card-art-29.jpg"], "단조 장치":ASSETS["card-art-30.jpg"], "생산 코어":ASSETS["card-art-31.jpg"], "조립 기어":ASSETS["card-art-32.jpg"],
    "제작 모듈":ASSETS["card-art-33.jpg"], "공작 기계":ASSETS["card-art-34.jpg"], "조립 돔":ASSETS["card-art-35.jpg"], "생산 엔진":ASSETS["card-art-36.jpg"],
  /* 변환 */ "변환 코일":ASSETS["card-art-37.jpg"], "에너지 교환기":ASSETS["card-art-38.jpg"], "색 변환기":ASSETS["card-art-39.jpg"], "증폭 장치":ASSETS["card-art-40.jpg"],
    "변압 모듈":ASSETS["card-art-41.jpg"], "전환 코어":ASSETS["card-art-42.jpg"], "에너지 분리기":ASSETS["card-art-43.jpg"], "증폭 코일":ASSETS["card-art-44.jpg"],
    "변환 프레스":ASSETS["card-art-45.jpg"], "교환 장치":ASSETS["card-art-46.jpg"], "전환 링":ASSETS["card-art-47.jpg"], "증폭기":ASSETS["card-art-48.jpg"],
  /* 업그레이드 */ "확장 모듈":ASSETS["card-art-49.jpg"], "강화 코어":ASSETS["card-art-50.jpg"], "개량 장치":ASSETS["card-art-51.jpg"], "증설 랙":ASSETS["card-art-52.jpg"],
    "성능 칩":ASSETS["card-art-53.jpg"], "확장 탱크":ASSETS["card-art-54.jpg"], "강화 프레임":ASSETS["card-art-55.jpg"], "개량 키트":ASSETS["card-art-56.jpg"],
    "증설 모듈":ASSETS["card-art-57.jpg"], "최적화 장치":ASSETS["card-art-58.jpg"], "확장 코어":ASSETS["card-art-59.jpg"], "강화 엔진":ASSETS["card-art-60.jpg"],
  "시작 기즈모":ASSETS["card-art-61.jpg"]};
var CARD_ART_FALLBACK = ASSETS["card-art-62.jpg"];
function cardArtHTML(card){
  var noun = card.noun || card.name.replace(/^(열|전기|원자|배터리|만능) /,"").replace(/ Mk\.\d+$/,"");
  return '<img src="'+(CARD_ART_BY_NOUN[noun]||CARD_ART_FALLBACK)+'" alt="" draggable="false" loading="lazy" decoding="async">';
}
function ic(name,cls){ return '<span class="ic '+(cls||"")+'">'+ICON[name]+'</span>'; }
function echip(color){ return '<span class="echip '+color+'" title="'+colorName(color)+'">'+ENERGY_ICON[color]+'</span>'; }
function qchip(){ return '<span class="echip q" title="무작위/아무 색">?</span>'; }
function starIcon(cls){ return '<span class="ic star '+(cls||"")+'">'+ICON.star+'</span>'; }

function shuffle(a){for(var i=a.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1));var t=a[i];a[i]=a[j];a[j]=t;}return a;}
function clone(o){return JSON.parse(JSON.stringify(o));}
function colorName(c){return COLORS[c].name;}
/* 종료 보너스 카드는 분포표대로 승리점이 *(가변)이다. 숫자로는 0으로 두고 표시만 *로 한다. */
function vpLabel(card){ return card.vpStar?"*":card.vp; }
function vpText(card){ return card.vpStar?"가변 점수":card.vp+"점"; }
function colorList(cs){return cs.map(colorName).join("·");}

/* ---------- 카드 텍스트 ---------- */
function triggerText(card){
  var t = card.trigger; if(!t) return "";
  if(t.kind==="file") return "보관 행동을 할 때";
  if(t.kind==="pick") return colorList(t.colors)+" 에너지를 획득할 때";
  if(t.kind==="build"){
    if(t.source==="archive") return "보관함에서 제작할 때";
    if(t.level) return "레벨 "+t.level+" 기즈모를 제작할 때";
    return colorList(t.colors)+" 기즈모를 제작할 때";
  }
  return "";
}
function effectText(card){
  var e = card.effect;
  if(e){
    switch(e.kind){
      case "draw": return "에너지 "+e.n+"개를 무작위로 뽑는다";
      case "pick": return "획득 행동 "+e.n+"회";
      case "vp": return "승리점 토큰 "+e.n+"개 획득";
      case "file": return "보관 행동 1회";
      case "research": return "연구 행동 1회";
      case "buildFree": return "레벨 1 기즈모 1개를 비용 없이 제작";
    }
  }
  if(card.conv){
    var c = card.conv;
    if(c.kind==="from") return "제작 시 "+colorList(c.colors)+" 에너지 "+c.count+"개를 원하는 색으로 취급";
    if(c.kind==="any") return "제작 시 에너지 "+c.count+"개를 원하는 색으로 취급";
    if(c.kind==="double") return "제작 시 "+colorList(c.colors)+" 에너지 1개를 2개로 취급";
    if(c.kind==="doublePair") return "제작 시 "+colorList(c.colors)+" 에너지 각 1개를 2개로 취급";
  }
  if(card.up){
    var u = card.up, parts = [];
    if(u.storage) parts.push("저장 한도 +"+u.storage);
    if(u.file) parts.push("보관 한도 +"+u.file);
    if(u.research) parts.push("연구 개수 +"+u.research);
    if(u.discount==="level2") parts.push("레벨 2 제작 비용 −1");
    if(u.discount==="level3") parts.push("레벨 3 제작 비용 −1");
    if(u.discount==="archive") parts.push("보관함에서 제작 시 비용 −1");
    if(u.discount==="research") parts.push("연구로 제작 시 비용 −1");
    if(u.award==="energy") parts.push("종료 시 남은 에너지 1개당 1점");
    if(u.award==="tokens") parts.push("종료 시 승리점 토큰 1개당 추가 1점");
    if(u.negator==="file") parts.push("더 이상 보관 행동을 할 수 없음");
    if(u.negator==="research") parts.push("더 이상 연구 행동을 할 수 없음");
    return parts.join(", ");
  }
  return "";
}
function cardDesc(card){
  if(card.type==="converter"||card.type==="upgrade") return effectText(card);
  return "<b>"+triggerText(card)+"</b> → "+effectText(card);
}
function cardDescPlain(card){
  if(card.type==="converter"||card.type==="upgrade") return effectText(card);
  return triggerText(card)+" → "+effectText(card);
}

/* ---------- 덱 생성 (레벨별 36장) ----------
   비용·승리점은 카드 분포표(gizmos card distribution v11)를 따른다.
   레벨1: 36장 전부 비용 1 · 승리점 1.
   레벨2: 비용 2가 16장, 비용 3이 20장, 승리점 = 비용.
   레벨3: 비용 4가 13장, 5가 11장, 6이 6장, 7이 6장, 승리점 = 비용.
          단, 행동 금지 카드는 비용 4에 승리점 7(보관 금지)·8(연구 금지),
          종료 보너스 카드는 비용 7에 승리점 *(가변, vpStar)이다. */
var NAME_NOUNS = {
  file:["분류 서랍","색인 장치","보관 캡슐","정리 로봇","자료 금고","선별 기계","아카이브 코어","분류 컨베이어","기록 장치","보관 랙","정렬 기어","문서 분쇄기"],
  pick:["수집 팔","흡입 노즐","채집 드론","자석 집게","에너지 그물","흡수 코일","채취 장치","수확 기계","포획 링","집진 장치","흡입 펌프","채집 바구니"],
  build:["조립 라인","용접 팔","제작 프레스","자동 공장","조립 로봇","단조 장치","생산 코어","조립 기어","제작 모듈","공작 기계","조립 돔","생산 엔진"],
  converter:["변환 코일","에너지 교환기","색 변환기","증폭 장치","변압 모듈","전환 코어","에너지 분리기","증폭 코일","변환 프레스","교환 장치","전환 링","증폭기"],
  upgrade:["확장 모듈","강화 코어","개량 장치","증설 랙","성능 칩","확장 탱크","강화 프레임","개량 키트","증설 모듈","최적화 장치","확장 코어","강화 엔진"]
};
var _cardSeq = 0;
/* ---------- 게임 상태 ---------- */
var G = null;
var SETTINGS = {speed:"normal", sound:true};
var AI_PROFILES = [
  {name:"AI · 엔진파 루미", style:"engine"},
  {name:"AI · 러시파 코볼트", style:"rush"},
  {name:"AI · 균형파 테슬라", style:"balance"}
];
function sleep(ms){ return new Promise(function(r){ setTimeout(r, ms); }); }
function addLog(html,cls){
  if(!G) return;
  G.logSeq=(G.logSeq||0)+1;
  G.log.push({html:html,cls:cls||""});
  if(G.log.length>64) G.log.splice(0,G.log.length-64);
}
function pname(p){ return "<b>"+p.name+"</b>"; }

/* ---------- 파생 스탯 / 점수 ---------- */
function stats(p){
  var s = {storage:5,file:1,research:3,discounts:{},negFile:false,negResearch:false};
  p.built.forEach(function(c){
    if(!c.up) return;
    if(c.up.storage) s.storage+=c.up.storage;
    if(c.up.file) s.file+=c.up.file;
    if(c.up.research) s.research+=c.up.research;
    if(c.up.discount) s.discounts[c.up.discount]=(s.discounts[c.up.discount]||0)+1;
    if(c.up.negator==="file") s.negFile=true;
    if(c.up.negator==="research") s.negResearch=true;
  });
  return s;
}
function level3Count(p){ return p.built.filter(function(c){return c.level===3;}).length; }
function scoreOf(p){
  var s = p.vpTokens;
  p.built.forEach(function(c){
    s += c.vp;
    if(c.up && c.up.award==="energy") s += p.energy.length;
    if(c.up && c.up.award==="tokens") s += p.vpTokens;
  });
  return s;
}
function energyCounts(p){
  var m={red:0,yellow:0,blue:0,black:0};
  p.energy.forEach(function(c){m[c]++;});
  return m;
}
function adjustedCost(p,card,source){
  var st = stats(p), cost = card.cost;
  if(card.level===2 && st.discounts.level2) cost -= st.discounts.level2;
  if(card.level===3 && st.discounts.level3) cost -= st.discounts.level3;
  if(source==="archive" && st.discounts.archive) cost -= st.discounts.archive;
  if(source==="research" && st.discounts.research) cost -= st.discounts.research;
  return Math.max(0,cost);
}

/* ---------- 변환기 포함 지불 솔버 ---------- */
function availableConverters(p){
  return p.built.filter(function(c){ return c.type==="converter" && !p.used[c.id]; });
}
/* 토큰 부분집합이 변환기로 비용을 낼 수 있는지 탐색. 가능하면 사용한 변환기 id 목록 반환 */
function subsetFeasible(tokens, convs, target, cost){
  var memo = {};
  function valueOf(ts){
    var v=0;
    ts.forEach(function(t){ if(target==="generic"||t.c===target) v+=t.v; });
    return v;
  }
  function dfs(ts, ci){
    if(valueOf(ts)>=cost) return [];
    if(ci>=convs.length) return null;
    var key = ci+"|"+ts.map(function(t){return t.c+":"+t.v;}).sort().join(",");
    if(key in memo) return memo[key];
    var conv = convs[ci].conv, res = null;
    /* 이 변환기를 건너뛰기 */
    res = dfs(ts, ci+1);
    if(res){ memo[key]=res; return res; }
    /* 적용 대상 조합 만들기 */
    var destColors = [];
    if(target!=="generic") destColors.push(target);
    convs.slice(ci+1).forEach(function(cc){
      if(cc.conv.kind==="double"||cc.conv.kind==="doublePair")
        cc.conv.colors.forEach(function(dc){ if(destColors.indexOf(dc)<0) destColors.push(dc); });
    });
    function tryApply(newTs){
      var r = dfs(newTs, ci+1);
      return r ? [convs[ci].id].concat(r) : null;
    }
    var i,j,k;
    if(conv.kind==="from"||conv.kind==="any"){
      var idxs=[];
      ts.forEach(function(t,ix){ if(conv.kind==="any"||conv.colors.indexOf(t.c)>=0) idxs.push(ix); });
      /* count개까지 부분집합 */
      var subsets=[[]];
      idxs.forEach(function(ix){
        var cur=subsets.slice();
        cur.forEach(function(s){ if(s.length<conv.count) subsets.push(s.concat([ix])); });
      });
      for(i=0;i<subsets.length && !res;i++){
        if(!subsets[i].length) continue;
        for(j=0;j<destColors.length && !res;j++){
          var nt = ts.map(function(t,ix){
            return subsets[i].indexOf(ix)>=0 ? {c:destColors[j],v:t.v} : {c:t.c,v:t.v};
          });
          res = tryApply(nt);
        }
      }
    }else if(conv.kind==="double"){
      for(i=0;i<ts.length && !res;i++){
        if(conv.colors.indexOf(ts[i].c)<0) continue;
        var nt2 = ts.map(function(t,ix){ return ix===i?{c:t.c,v:t.v*2}:{c:t.c,v:t.v}; });
        res = tryApply(nt2);
      }
    }else if(conv.kind==="doublePair"){
      var opts=[ts];
      conv.colors.forEach(function(dc){
        var next=[];
        opts.forEach(function(base){
          next.push(base);
          base.forEach(function(t,ix){
            if(t.c===dc) next.push(base.map(function(t2,ix2){return ix2===ix?{c:t2.c,v:t2.v*2}:{c:t2.c,v:t2.v};}));
          });
        });
        opts=next;
      });
      for(k=0;k<opts.length && !res;k++){
        if(opts[k]!==ts) res = tryApply(opts[k]);
      }
    }
    memo[key]=res;
    return res;
  }
  return dfs(tokens.map(function(c){return {c:c,v:1};}), 0);
}
/* 지불 계획: {spend:[색...], converters:[id...]} 또는 null */
function paymentPlan(p,card,source){
  var cost = adjustedCost(p,card,source);
  if(cost<=0) return {spend:[],converters:[],cost:0};
  var counts = energyCounts(p);
  if(card.color!=="generic" && counts[card.color]>=cost){
    var sp=[]; for(var i=0;i<cost;i++) sp.push(card.color);
    return {spend:sp,converters:[],cost:cost};
  }
  if(card.color==="generic" && p.energy.length>=cost){
    /* 많은 색부터 써서 남은 색 분포를 고르게 */
    var sorted = p.energy.slice().sort(function(a,b){return counts[b]-counts[a];});
    return {spend:sorted.slice(0,cost),converters:[],cost:cost};
  }
  var convs = availableConverters(p);
  if(!convs.length) return null;
  var hasDouble = convs.some(function(c){return c.conv.kind==="double"||c.conv.kind==="doublePair";});
  if(!hasDouble && p.energy.length<cost) return null;
  /* 부분집합 열거: 적은 토큰 → 목표색 우선 → 풍부한 색 우선 */
  var toks = p.energy, n = toks.length, best=null;
  var total = 1<<n;
  for(var mask=1;mask<total;mask++){
    var sub=[];
    for(var b=0;b<n;b++) if(mask&(1<<b)) sub.push(toks[b]);
    if(best && sub.length>best.spend.length) continue;
    if(!hasDouble && sub.length<cost) continue;
    var used = subsetFeasible(sub,convs,card.color,cost);
    if(!used) continue;
    var targetUse = sub.filter(function(c){return c===card.color;}).length;
    var abundance = sub.reduce(function(a,c){return a+counts[c];},0);
    var cand = {spend:sub,converters:used,cost:cost,
      rank:[sub.length,-targetUse,-abundance,used.length]};
    if(!best || cand.rank.join(",")<best.rank.join(",")) best=cand;
    if(best && best.spend.length===Math.ceil(cost/2)) { /* 더 줄이기 어려움 */ }
  }
  return best;
}
function canAfford(p,card,source){ return !!paymentPlan(p,card,source); }

/* ---------- 트리거 수집 ---------- */
function displayCards(){
  var out=[];
  [3,2,1].forEach(function(lv){
    G.display[lv].forEach(function(card,idx){ if(card) out.push({card:card,level:lv,idx:idx,source:"display"}); });
  });
  return out;
}

/* ---------- 기본 행동 실행 ---------- */

/* ---------- AI 평가 ---------- */

/* ---------- 선택 흐름 (사람: 클릭 대기 / AI: 자동) ---------- */

function finalRanking(){
  var n=G.players.length;
  return G.players.map(function(p,i){
    return {p:p,idx:i,score:scoreOf(p),gizmos:p.built.length,energy:p.energy.length,
      dist:(i-G.first+n)%n};
  }).sort(function(a,b){
    return b.score-a.score || b.gizmos-a.gizmos || b.energy-a.energy || b.dist-a.dist;
  });
}

/* ---------- 렌더링 ---------- */
var HAS_DOM = typeof document!=="undefined";
var UI = {screen:"start", dockVisible:false}; /* start | game */
function esc(s){ return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;"); }
function human(){ return G.players[0]; }
function isHumanTurn(){ return G && G.prompt && G.prompt.player===human() && !human().isAI; }

/* 카드 상단 바 문법: [검은 조건 아이콘] → [흰 효과 아이콘] */
function triggerChipHTML(card){
  var t=card.trigger, inner="";
  if(!t){ inner=ic(TYPE_ICON_NAME[card.type]); }
  else if(t.kind==="file"){ inner=ic("folder"); }
  else if(t.kind==="pick"){
    inner=ic("hand")+t.colors.map(echip).join("");
  }else if(t.kind==="build"){
    inner=ic("wrench");
    if(t.source==="archive") inner+=ic("folder");
    else if(t.level) inner+='<span class="lvchip">Lv'+t.level+'</span>';
    else inner+=t.colors.map(echip).join("");
  }
  return '<span class="trig" title="조건: '+esc(triggerText(card)||TYPES[card.type])+'">'+inner+'</span>';
}
function effectChipHTML(card){
  var e=card.effect, inner="";
  if(e){
    if(e.kind==="draw") inner=qchip()+(e.n>1?'<span class="chip-n">×'+e.n+'</span>':"");
    else if(e.kind==="pick") inner=ic("hand")+(e.n>1?'<span class="chip-n">×'+e.n+'</span>':"");
    else if(e.kind==="vp") inner=starIcon()+'<span class="chip-n">'+e.n+'</span>';
    else if(e.kind==="file") inner=ic("folder");
    else if(e.kind==="research") inner=ic("search");
    else if(e.kind==="buildFree") inner=ic("wrench")+'<span class="lvchip">Lv1</span><span class="chip-n">0</span>';
  }else if(card.conv){
    var c=card.conv;
    if(c.kind==="from") inner=c.colors.map(echip).join("")+(c.count>1?'<span class="chip-n">×'+c.count+'</span>':"")+ic("swap")+qchip();
    else if(c.kind==="any") inner=qchip()+(c.count>1?'<span class="chip-n">×'+c.count+'</span>':"")+ic("swap")+qchip();
    else if(c.kind==="double") inner=c.colors.map(echip).join("")+'<span class="chip-n">×2</span>';
    else if(c.kind==="doublePair") inner=c.colors.map(echip).join("")+'<span class="chip-n">×2</span>';
  }else if(card.up){
    var u=card.up, parts=[];
    var multi=(u.storage?1:0)+(u.file?1:0)+(u.research?1:0)>1;
    if(u.storage) parts.push(ic("battery")+(multi?"":'<span class="chip-n">+'+u.storage+'</span>'));
    if(u.file) parts.push(ic("folder")+(multi?"":'<span class="chip-n">+'+u.file+'</span>'));
    if(u.research) parts.push(ic("search")+(multi?"":'<span class="chip-n">+'+u.research+'</span>'));
    if(u.discount) parts.push(ic("tag")+'<span class="chip-n">−1</span>'+
      (u.discount==="level2"?'<span class="lvchip">Lv2</span>':u.discount==="level3"?'<span class="lvchip">Lv3</span>':
       u.discount==="archive"?ic("folder"):ic("search")));
    if(u.award==="energy") parts.push(qchip()+starIcon());
    if(u.award==="tokens") parts.push(starIcon()+starIcon());
    if(u.negator) parts.push(ic(u.negator==="file"?"folder":"search")+ic("ban"));
    inner=parts.join("");
  }
  return '<span class="arrow" title="효과: '+esc(effectText(card))+'">'+inner+'</span>';
}
function grammarHTML(card,mini){
  return '<span class="'+(mini?"gmini":"")+'" style="display:contents">'+triggerChipHTML(card)+effectChipHTML(card)+'</span>';
}
function legendHTML(){
  var html='<div class="legend" aria-label="아이콘 범례">';
  COLOR_KEYS.forEach(function(c){
    html+='<span class="litem">'+echip(c)+'<b>'+colorName(c)+'</b></span>';
  });
  html+='<span class="litem">'+echip("generic")+'무색(아무 색)</span><span class="lsep"></span>';
  [["folder","보관"],["hand","획득"],["wrench","제작"],["swap","변환"],["up","업그레이드"],["search","연구"]].forEach(function(d){
    html+='<span class="litem"><span class="ic lic">'+ICON[d[0]]+'</span>'+d[1]+'</span>';
  });
  html+='<span class="lsep"></span>'+
    '<span class="litem">검은 아이콘=<b>조건</b> → 흰 아이콘=<b>효과</b></span>'+
    '<span class="litem">'+starIcon()+'우상단=<b>점수</b></span>'+
    '<span class="litem">좌하단=<b>비용</b>(색+개수)</span></div>';
  return html;
}
function cardHTML(card,opts){
  opts=opts||{};
  if(!card) return '<div class="gcard empty-slot">덱 소진</div>';
  var cls="gcard "+card.color+(opts.mini?" mini":"")+(opts.clickable?" clickable":"")+
    (opts.afford?" afford":"")+(opts.target?" target":"");
  var attrs=opts.attrs||"";
  var label=card.name+", "+TYPES[card.type]+" 레벨 "+card.level+", 비용 "+colorName(card.color)+" "+card.cost+
    ", "+vpText(card)+". "+cardDescPlain(card);
  return '<button type="button" class="'+cls+'" data-card-id="'+card.id+'" '+attrs+' aria-label="'+esc(label)+'" title="'+esc(label)+'">'+
    '<span class="cbar">'+triggerChipHTML(card)+effectChipHTML(card)+'</span>'+
    '<span class="cvp-badge" title="승리점 '+vpLabel(card)+'">'+vpLabel(card)+starIcon()+'</span>'+
    (opts.afford?'<span class="affordtag">제작 가능</span>':"")+
    '<span class="cart"><span class="machine">'+cardArtHTML(card)+
      '<span class="mbadge" title="'+colorName(card.color)+'">'+ENERGY_ICON[card.color]+'</span></span>'+
      '<span class="cname">'+esc(card.name)+'<span class="clv">Lv'+card.level+'</span></span></span>'+
    '<span class="cbody"><span class="ceffect">'+cardDesc(card)+'</span></span>'+
    '<span class="costbadge" title="비용: '+colorName(card.color)+' '+card.cost+'개">'+
      '<span class="cicon">'+ENERGY_ICON[card.color]+'</span>'+
      '<span class="cnum">'+card.cost+'</span></span>'+
    '</button>';
}
function promptInfo(){
  if(!G || !G.prompt) return null;
  var pr=G.prompt, p=pr.player;
  if(p.isAI) return {ai:true,title:p.name+"의 턴",sub:"AI가 생각 중입니다…"};
  if(p!==human()) return {ai:true,title:p.name+"의 턴",sub:"상대가 생각 중입니다…"};
  switch(pr.kind){
    case "main": return {title:"당신의 턴 — 행동 1개를 고르세요",
      sub:"구슬을 누르면 획득 · 카드를 누르면 보관/제작 · 덱을 누르면 연구합니다."};
    case "trigger": return {title:"발동할 기즈모를 고르세요",
      sub:"연쇄 반응! 원하는 순서대로 발동할 수 있습니다. 각 기즈모는 한 턴에 1번만 발동합니다."};
    case "pickTarget": return {title:"획득할 에너지를 고르세요"+(pr.left>1?" ("+pr.left+"회 남음)":""),
      sub:"「"+pr.fromCard.name+"」 효과로 에너지 줄에서 1개를 가져옵니다."};
    case "fileTarget": return {title:"보관할 기즈모를 고르세요",
      sub:"「"+pr.fromCard.name+"」 효과로 공개장에서 1장을 보관함에 넣습니다."};
    case "researchDeck": return {title:"연구할 덱을 고르세요",
      sub:"「"+pr.fromCard.name+"」 효과로 연구 행동을 합니다."};
    case "buildFreeTarget": return {title:"무료로 제작할 레벨 1 기즈모를 고르세요",
      sub:"「"+pr.fromCard.name+"」 효과: 비용 없이 제작합니다."};
    case "researchChoice": return {title:"연구 결과",sub:"1장을 제작하거나 보관하세요."};
  }
  return {title:"",sub:""};
}
function mainActionAvailability(p){
  var st=stats(p);
  var anyBuild = displayCards().some(function(d){return canAfford(p,d.card,"display");}) ||
    p.archive.some(function(c){return canAfford(p,c,"archive");});
  return {
    file: !st.negFile && p.archive.length<st.file && displayCards().length>0,
    pick: p.energy.length<st.storage && G.row.length>0,
    build: anyBuild,
    research: !st.negResearch && [1,2,3].some(function(lv){return G.deckCounts[lv]>0;})
  };
}
function renderScoreboard(){
  var html='<div class="scoreboard" style="grid-template-columns:repeat('+G.players.length+',1fr)">';
  G.players.forEach(function(p,i){
    var st=stats(p);
    var dots="";
    for(var k=0;k<st.storage;k++)
      dots+='<span class="dot '+(p.energy[k]||"empty")+
        (p.energy[k]&&fxEnergyHidden(i,k)?" fx-hidden-arrival":"")+
        '" data-energy-slot="'+i+':'+k+'"'+(p.energy[k]?' title="'+colorName(p.energy[k])+'"':"")+'>'+
        (p.energy[k]?ENERGY_ICON[p.energy[k]]:"")+'</span>';
    html+='<button type="button" class="pcard'+(G.current===i&&!G.over?" active":"")+'" data-act="inspect" data-idx="'+i+'">'+
      '<span class="pscore"><span class="num" data-score-owner="'+i+'">'+scoreOf(p)+'</span><div class="lab">점수</div></span>'+
      '<span class="pname">'+esc(p.name)+
        '<span class="ptag">'+(G.current===i&&!G.over?"진행 중":(p.me?"나":(p.isAI?"AI":(p.online?"접속 중":"자리 비움"))))+(i===G.first?" · 선공":"")+(p.host?" · 방장":"")+'</span></span>'+
      '<span class="pstats"><span>기즈모 <b>'+p.built.length+'</b>/16</span>'+
      '<span>Lv3 <b>'+level3Count(p)+'</b>/4</span>'+
      '<span>보관 <b>'+p.archive.length+'</b>/'+st.file+'</span>'+
      '<span>토큰 <b>'+p.vpTokens+'</b></span></span>'+
      '<span class="pendots">'+dots+'</span></button>';
  });
  return html+"</div>";
}
function renderBoard(){
  var pr=G.prompt, humanTurn=isHumanTurn();
  var mode=G.mode;
  var pickableMarble = humanTurn && (pr.kind==="pickTarget" || (pr.kind==="main" && (mode==="pick"||!mode)));
  var html='<div class="board">'+legendHTML();
  html+='<div class="dispenser"><div class="dlabel">에너지 디스펜서<small>획득 행동으로 1개를 가져갑니다</small></div>'+
    '<div class="energyrow">';
  G.row.forEach(function(color,idx){
    var can = pickableMarble && human().energy.length<stats(human()).storage;
    html+='<button type="button" class="marble '+color+(can?" pickable":"")+'" data-act="marble" data-idx="'+idx+
      '" aria-label="'+colorName(color)+' 에너지" title="'+colorName(color)+' 에너지">'+ENERGY_ICON[color]+'</button>';
  });
  html+='</div><span class="bagcount">디스펜서 안 '+G.bagCount+'개</span></div>';
  [3,2,1].forEach(function(lv){
    var deckPickable = humanTurn && G.deckCounts[lv]>0 &&
      (pr.kind==="researchDeck" || (pr.kind==="main" && (mode==="research"||!mode)) &&
       !stats(human()).negResearch);
    html+='<div class="lvlrow"><div class="lvlhead">'+
      '<span class="lvltitle">레벨 <span>'+lv+'</span> 기즈모</span>'+
      '<button type="button" class="deckbtn'+(deckPickable?" pickable":"")+'" data-act="deck" data-level="'+lv+'"'+
        (G.deckCounts[lv]?"":" disabled")+'>'+'<span class="ic" style="width:15px;height:15px;vertical-align:-3px">'+ICON.search+'</span> 덱 '+G.deckCounts[lv]+'장 · 연구하기</button>'+
      '</div><div class="cardrow c'+(lv===1?4:(lv===2?3:2))+'">';
    G.display[lv].forEach(function(card,idx){
      var afford=false,target=false,clickable=false;
      if(card && humanTurn){
        if(pr.kind==="main"){
          afford=canAfford(human(),card,"display");
          clickable=true;
          if(mode==="file") target=mainActionAvailability(human()).file;
          if(mode==="build") target=afford;
        }else if(pr.kind==="fileTarget"){ target=true; clickable=true; }
        else if(pr.kind==="buildFreeTarget" && lv===1){ target=true; clickable=true; }
      }
      html+=cardHTML(card,{clickable:clickable,afford:afford&&pr&&pr.kind==="main",target:target,
        attrs:'data-act="displayCard" data-level="'+lv+'" data-idx="'+idx+'"'});
    });
    html+="</div></div>";
  });
  return html+"</div>";
}
function renderPrompt(){
  if(G._replaying){
    var rp=G.players[G._replaySeat||0];
    return '<div class="panel prompt ai"><div class="ptitle">'+esc(rp?rp.name:"")+' 행동 중…'+
      (G.chain>0?'<span class="chainbadge">연쇄 '+G.chain+'회</span>':"")+'</div>'+
      '<div class="psub">'+esc(G._replayText||"")+'</div>'+
      '<button type="button" class="skipbtn" data-act="skipReplay">연출 건너뛰기</button></div>';
  }
  var info=promptInfo();
  if(G.over) return '<div class="panel prompt"><div class="ptitle">게임 종료</div><div class="psub">최종 순위를 확인하세요.</div></div>';
  if(!info){
    /* 애니메이션 재생 중: 누가 무엇을 했는지 보여주고, 끝나면 다음 선택으로 넘어간다 */
    var cur=G.players[G.current];
    var last=G.log.length?G.log[G.log.length-1].html.replace(/<[^>]+>/g,""):"";
    return '<div class="panel prompt ai"><div class="ptitle">'+esc(cur.name)+
      (cur.isAI?" 행동 중…":" 진행 중…")+
      (G.chain>0?'<span class="chainbadge">연쇄 '+G.chain+'회</span>':"")+'</div>'+
      (last?'<div class="psub">'+esc(last)+'</div>':"")+
      (cur.isAI?'<button type="button" class="skipbtn" data-act="skipReplay">연출 건너뛰기</button>':"")+
      '</div>';
  }
  var html='<div class="panel prompt'+(info.ai?" ai":"")+'">'+
    '<div class="ptitle">'+esc(info.title)+
    (G.chain>0?'<span class="chainbadge">연쇄 '+G.chain+'회</span>':"")+'</div>'+
    '<div class="psub">'+esc(info.sub)+'</div>';
  var pr=G.prompt;
  if(pr && !pr.player.isAI && pr.kind==="main"){
    var av=mainActionAvailability(human());
    if(!av.file&&!av.pick&&!av.build&&!av.research)
      html+='<button type="button" class="skipbtn" data-act="pass">할 수 있는 행동이 없어 턴 넘기기</button>';
  }
  if(pr && !pr.player.isAI && pr.kind==="trigger"){
    html+='<div class="gtilegrid">';
    G.pending.forEach(function(card){
      html+=gtileHTML(card,{pending:true,attrs:'data-act="trigger" data-id="'+card.id+'"'});
    });
    html+='</div><button type="button" class="skipbtn" data-act="skipTriggers">남은 효과 건너뛰고 턴 종료</button>';
  }
  if(pr && !pr.player.isAI && ["pickTarget","fileTarget","researchDeck","buildFreeTarget"].indexOf(pr.kind)>=0){
    html+='<button type="button" class="skipbtn" data-act="skipSub">이 효과 건너뛰기</button>';
  }
  if(pr && pr.player.isAI){
    html+='<button type="button" class="skipbtn" data-act="skipReplay">연출 건너뛰기</button>';
  }
  return html+"</div>";
}
/* 보드 위 카드 타일 — 효과 문장 없이 문법 바·기계·배지로 읽는다. 누르면 카드 전체를 크게 본다. */
function gtileHTML(card,opts){
  opts=opts||{};
  var cls="gtile "+card.color+(opts.afford?" afford":"")+(opts.target?" target":"")+
    (opts.pending?" pending":"")+(opts.used?" used":"")+
    (fxCardHidden(card)?" fx-hidden-arrival":"");
  var label=card.name+", "+TYPES[card.type]+" 레벨 "+card.level+", 비용 "+colorName(card.color)+" "+card.cost+
    ", "+vpText(card)+". "+cardDescPlain(card)+(opts.pending?". 눌러서 발동":"");
  return '<button type="button" class="'+cls+'" data-card-id="'+card.id+'" '+(opts.attrs||"")+
    ' aria-label="'+esc(label)+'" title="'+esc(label)+'">'+
    '<span class="gt-bar">'+triggerChipHTML(card)+effectChipHTML(card)+'</span>'+
    '<span class="gt-vp" title="승리점 '+vpLabel(card)+'">'+vpLabel(card)+starIcon()+'</span>'+
    '<span class="gt-machine">'+cardArtHTML(card)+
      '<span class="mbadge" title="'+colorName(card.color)+'">'+ENERGY_ICON[card.color]+'</span></span>'+
    '<span class="gt-name">'+esc(card.name)+'</span>'+
    '<span class="gt-foot"><span class="clv">Lv'+card.level+'</span>'+
      (opts.showCost
        ? '<span class="gt-cost" title="비용: '+colorName(card.color)+' '+card.cost+'개">'+echip(card.color)+'×'+card.cost+'</span>'
        : '<span title="'+TYPES[card.type]+'">'+ic(TYPE_ICON_NAME[card.type])+'</span>')+
    '</span>'+
    (opts.pending?'<span class="gt-badge">발동!</span>':"")+
    (opts.afford&&!opts.pending?'<span class="gt-badge good">제작 가능</span>':"")+
    (opts.used?'<span class="gt-stamp">발동 완료</span>':"")+
    '</button>';
}
function trackHTML(label,count,max,cls,title){
  var pips="";
  for(var i=0;i<max;i++)
    pips+='<span class="pip'+(i<count?" on":"")+(i===max-1?" end":"")+'"></span>';
  return '<div class="track '+(cls||"")+'" title="'+(title||label)+' '+count+'/'+max+'">'+
    '<span>'+label+'</span><span class="pips">'+pips+'</span>'+
    '<span class="tcount">'+count+'/'+max+'</span></div>';
}
function dialHTML(icon,label,value,neg,extra){
  return '<div class="dial'+(neg?" neg":"")+'" title="'+label+' '+value+(neg?" (사용 불가)":"")+'">'+
    ic(icon)+(neg?'<span class="ic banbadge">'+ICON.ban+'</span>':"")+
    '<div class="dval">'+value+'</div>'+(extra||"")+'</div>';
}
/* 한 사람의 보드판 전체: 진행 트랙 → 에너지 저장소 → 능력 다이얼 → 보관 슬롯 → 종류별 레인 */
function playerBoardHTML(p,ownerIdx,interactive){
  var st=stats(p), pr=G.prompt, humanTurn=interactive&&isHumanTurn();
  var isCurrent=G.current===ownerIdx&&!G.over;
  var html=trackHTML(ic("wrench"),p.built.length,16,"","기즈모")+
    trackHTML("Lv3",level3Count(p),4,"lv3");
  /* 에너지 저장소: 한도만큼의 홈에 구슬이 놓인다 */
  html+='<div class="zone"><div class="zlabel" title="에너지 저장소">'+ic("any")+'<b>'+
    p.energy.length+'/'+st.storage+'</b></div><div class="wells">';
  for(var k=0;k<Math.max(st.storage,p.energy.length);k++){
    var c=p.energy[k];
    html+=c
      ? '<span class="well" data-energy-slot="'+ownerIdx+':'+k+'" title="'+colorName(c)+' 에너지"><span class="dot '+c+
        (fxEnergyHidden(ownerIdx,k)?" fx-hidden-arrival":"")+'">'+ENERGY_ICON[c]+'</span></span>'
      : '<span class="well empty" data-energy-slot="'+ownerIdx+':'+k+'" title="빈 저장 슬롯"></span>';
  }
  html+="</div></div>";
  /* 능력 다이얼 + 승리점 토큰 */
  var stars="";
  for(var s=0;s<Math.min(p.vpTokens,5);s++) stars+=starIcon();
  html+='<div class="dials">'+
    dialHTML("battery","저장 한도",st.storage,false)+
    dialHTML("folder","보관 한도",st.file,st.negFile)+
    dialHTML("search","연구 개수",st.research,st.negResearch)+
    dialHTML("star","승리점 토큰",p.vpTokens,false,'<div class="tokenstars">'+stars+'</div>')+
    "</div>";
  var discLabels={level2:'<span class="lvchip">Lv2</span>',level3:'<span class="lvchip">Lv3</span>',archive:ic("folder"),research:ic("search")};
  var discTitles={level2:"Lv2 제작 −1",level3:"Lv3 제작 −1",archive:"보관함 제작 −1",research:"연구 제작 −1"};
  var discs=Object.keys(st.discounts).filter(function(d){return st.discounts[d]>0;});
  if(discs.length){
    html+='<div class="discchips">';
    discs.forEach(function(d){
      html+='<span class="discchip" title="'+discTitles[d]+'">'+ic("tag")+'<span class="chip-n">−1</span>'+discLabels[d]+
        (st.discounts[d]>1?" ×"+st.discounts[d]:"")+'</span>';
    });
    html+="</div>";
  }
  /* 보관함: 한도만큼의 카드 슬롯 */
  html+='<div class="zone archive-zone"><div class="zlabel" title="보관함">'+ic("folder")+
    (st.negFile?'<span class="ic" style="width:15px;height:15px;color:var(--bad)">'+ICON.ban+'</span>':"")+
    '<b>'+p.archive.length+'/'+st.file+'</b></div><div class="archiveslots">';
  p.archive.forEach(function(card,idx){
    var afford=!!(humanTurn&&pr.kind==="main"&&canAfford(p,card,"archive"));
    var target=!!(humanTurn&&pr.kind==="buildFreeTarget"&&card.level===1);
    var actionable=interactive&&humanTurn&&
      ((pr.kind==="main"&&(!G.mode||(G.mode==="build"&&afford)))||target);
    html+=gtileHTML(card,{showCost:true,afford:afford,target:target,
      attrs:actionable
        ? 'data-act="archiveCard" data-idx="'+idx+'"'
        : 'data-act="cardDetail" data-owner="'+ownerIdx+'" data-id="'+card.id+'"'});
  });
  for(var a=p.archive.length;a<st.file;a++)
    html+='<div class="archiveslot" title="빈 보관 슬롯">'+ic("folder")+'</div>';
  html+="</div></div>";
  /* 제작한 기즈모: 종류별 레인 5줄이 항상 보드판에 있다 */
  html+='<div class="zone"><div class="zlabel" title="'+(ownerIdx===0?"내 기즈모":"기즈모")+'">'+ic("wrench")+
    '<b>'+p.built.length+'</b></div><div class="lanes">';
  ["file","pick","build","converter","upgrade"].forEach(function(type){
    var list=p.built.filter(function(c){return c.type===type;});
    html+='<div class="lane'+(list.length?"":" empty")+'">'+
      '<div class="lanehead" title="'+TYPES[type]+'">'+ic(TYPE_ICON_NAME[type])+
      '<span class="lcount">'+list.length+'</span></div>';
    if(!list.length){
      html+='<div class="laneempty">'+ic(TYPE_ICON_NAME[type])+'</div>';
    }else{
      html+='<div class="lanetiles">';
      list.forEach(function(card){
        var pending=isCurrent&&pr&&pr.player===p&&
          G.pending.some(function(x){return x.id===card.id;});
        html+=gtileHTML(card,{
          pending:pending,
          used:isCurrent&&!!p.used[card.id],
          attrs:(pending&&interactive)
            ? 'data-act="trigger" data-id="'+card.id+'"'
            : 'data-act="cardDetail" data-owner="'+ownerIdx+'" data-id="'+card.id+'"'
        });
      });
      html+="</div>";
    }
    html+="</div>";
  });
  html+="</div></div>";
  return html;
}
function renderMyDashboard(){
  var p=human(), isCurrent=G.current===0&&!G.over;
  return '<div class="panel myboard'+(isCurrent?" active":"")+'">'+
    '<div class="boardhead"><h3>내 보드</h3>'+
    (isCurrent?'<span class="turntag">내 턴</span>':"")+
    '<span class="boardscore" title="현재 점수"><span data-score-owner="0">'+scoreOf(p)+'</span>'+starIcon()+'</span></div>'+
    playerBoardHTML(p,0,true)+'</div>';
}
function renderCardDetail(){
  return '<div class="overlay"><div class="sheet'+(FX.detailSeen===G.detail.id?"":" fx-sheet-in")+'" style="max-width:420px">'+
    cardHTML(G.detail,{})+
    '<button type="button" class="bigbtn" data-act="closeDetail">닫기</button></div></div>';
}

/* ---------- 내 보드 축소 요약판 ----------
   내 보드가 화면 밖에 있을 때만 하단에 떠서, 구슬·카드를 고르는 자리에서도
   보유 에너지·보관함·기즈모 구성을 바로 볼 수 있게 한다. */
function mbEnergyZoneHTML(p){
  var st=stats(p), wells="";
  for(var k=0;k<Math.max(st.storage,p.energy.length);k++){
    var c=p.energy[k];
    wells+=c
      ? '<span class="mb-well" data-dock-energy="'+k+'" title="'+colorName(c)+' 에너지"><span class="dot '+c+
        (fxEnergyHidden(0,k)?" fx-hidden-arrival":"")+'">'+ENERGY_ICON[c]+'</span></span>'
      : '<span class="mb-well empty" data-dock-energy="'+k+'" title="빈 저장 슬롯"></span>';
  }
  return '<div class="mb-zone"><span class="mb-zlabel" title="에너지">'+ic("any")+' <b>'+p.energy.length+'/'+st.storage+
    '</b></span><span class="mb-wells">'+wells+'</span></div>';
}
function mbArchiveZoneHTML(p,actionable){
  var st=stats(p), pr=G.prompt, humanTurn=isHumanTurn(), chips="";
  p.archive.forEach(function(card,idx){
    var afford=!!(humanTurn&&pr.kind==="main"&&canAfford(p,card,"archive"));
    var target=!!(humanTurn&&pr.kind==="buildFreeTarget"&&card.level===1);
    var canAct=actionable&&humanTurn&&((pr.kind==="main")||target);
    var cost=adjustedCost(p,card,"archive");
    var label=card.name+", 보관 중, 비용 "+colorName(card.color)+" "+cost+", "+vpText(card)+". "+cardDescPlain(card);
    chips+='<button type="button" class="mb-card '+card.color+(afford?" afford":"")+
      (target?" pending":"")+(fxCardHidden(card)?" fx-hidden-arrival":"")+
      '" data-dock-card-id="'+card.id+'" '+
      (canAct?'data-act="archiveCard" data-idx="'+idx+'"'
             :'data-act="cardDetail" data-owner="0" data-id="'+card.id+'"')+
      ' aria-label="'+esc(label)+'" title="'+esc(label)+'">'+
      grammarHTML(card,true)+
      '<span class="mb-cost" title="제작 비용">'+echip(card.color)+'×'+cost+'</span>'+
      '<span class="mb-vp">'+vpLabel(card)+starIcon()+'</span></button>';
  });
  for(var a=p.archive.length;a<st.file;a++)
    chips+='<span class="mb-empty" title="빈 보관 슬롯">'+ic("folder")+'</span>';
  return '<div class="mb-zone"><span class="mb-zlabel" title="보관함">'+ic("folder")+' <b>'+p.archive.length+'/'+st.file+
    '</b></span><span class="mb-arch">'+chips+'</span></div>';
}
function mbLanesZoneHTML(p){
  var lanes="";
  ["file","pick","build","converter","upgrade"].forEach(function(type){
    var list=p.built.filter(function(c){return c.type===type;});
    var pending=G.prompt&&G.prompt.player===p&&
      list.some(function(c){return G.pending.some(function(x){return x.id===c.id;});});
    lanes+='<span class="mb-lane'+(list.length?" has":"")+(pending?" pending":"")+
      '" data-dock-lane="'+type+'" title="'+TYPES[type]+' 기즈모 '+list.length+'개'+
      (pending?" · 발동 가능":"")+'">'+ic(TYPE_ICON_NAME[type])+
      '<b>'+list.length+'</b></span>';
  });
  return '<div class="mb-zone"><span class="mb-lanes">'+lanes+'</span></div>';
}
function summaryStripHTML(p,actionable){
  return '<div class="summary-strip" aria-label="내 보드 요약">'+
    mbEnergyZoneHTML(p)+mbArchiveZoneHTML(p,actionable)+mbLanesZoneHTML(p)+'</div>';
}
function renderMiniBoard(){
  var p=human();
  return '<section class="miniboard'+(UI.dockVisible?" show":"")+
    '" aria-label="에너지와 보관함 요약" aria-hidden="'+(!UI.dockVisible)+'">'+
    '<div class="mb-main">'+mbEnergyZoneHTML(p)+mbArchiveZoneHTML(p,true)+
    '<button type="button" class="mb-btn mb-archive-btn" data-act="dockArchive" '+
      'aria-label="내 보드의 보관함으로 이동">'+ic("folder")+'보관함 보기</button>'+
    '</div></section>';
}
var _dockObserver=null, _dockScrollBound=false;
function updateDockVisibility(){
  if(!HAS_DOM) return;
  var dock=document.querySelector(".miniboard");
  var on=!!(dock&&UI.dockVisible&&G);
  if(dock){
    dock.classList.toggle("show",on);
    dock.setAttribute("aria-hidden",String(!on));
  }
  document.body.classList.toggle("dock-on",on);
}
function dockRatioCheck(){
  var board=document.querySelector(".myboard");
  if(!board){ UI.dockVisible=false; updateDockVisibility(); return; }
  var r=board.getBoundingClientRect();
  var vis=Math.max(0,Math.min(r.bottom,window.innerHeight)-Math.max(r.top,0));
  var ratio=r.height?vis/r.height:0;
  if(ratio<0.08) UI.dockVisible=true;
  else if(ratio>0.22) UI.dockVisible=false;
  updateDockVisibility();
}
function observeMyBoard(){
  if(!HAS_DOM) return;
  if(_dockObserver){ _dockObserver.disconnect(); _dockObserver=null; }
  var board=document.querySelector(".myboard");
  if(!board||!document.querySelector(".miniboard")){
    UI.dockVisible=false; updateDockVisibility(); return;
  }
  updateDockVisibility();
  if("IntersectionObserver" in window){
    _dockObserver=new IntersectionObserver(function(entries){
      var ratio=entries[0].intersectionRatio;
      /* 경계에서 깜빡이지 않게: 거의 안 보일 때 켜고, 충분히 보일 때 끈다 */
      if(ratio<0.08) UI.dockVisible=true;
      else if(ratio>0.22) UI.dockVisible=false;
      updateDockVisibility();
    },{threshold:[0,0.08,0.22,0.5]});
    _dockObserver.observe(board);
  }else{
    if(!_dockScrollBound){
      _dockScrollBound=true;
      window.addEventListener("scroll",dockRatioCheck,{passive:true});
      window.addEventListener("resize",dockRatioCheck);
    }
    dockRatioCheck();
  }
}

function renderLog(){
  var html='<div class="panel"><h3><b>게임 로그</b></h3><div class="logbox" id="logbox">';
  G.log.slice(-48).forEach(function(l){ html+='<div class="li '+l.cls+'">'+l.html+'</div>'; });
  return html+"</div></div>";
}
/* 가로 화면 전체를 3D 탁자가 차지하고, 2D UI는 탁자 위 얇은 HUD로만 얹는다.
   플레이어 카드·내 보드·로그 같은 큰 패널은 메뉴(☰)를 눌렀을 때만 시트로 뜬다.
   숨은 클릭 대상(hidden-targets·fallback board)은 3D 탭을 기존 DOM 클릭으로
   전달하기 위한 것으로 화면 공간을 차지하지 않는다. */
function renderPlayerChips(){
  var html='<div class="hud-players" aria-label="플레이어">';
  G.players.forEach(function(p,i){
    var dots="";
    p.energy.forEach(function(c,k){
      dots+='<span class="dot '+c+(fxEnergyHidden(i,k)?" fx-hidden-arrival":"")+
        '" data-energy-slot="'+i+':'+k+'" title="'+colorName(c)+'">'+ENERGY_ICON[c]+'</span>';
    });
    html+='<button type="button" class="pchip'+(G.current===i&&!G.over?" active":"")+
      '" data-act="inspect" data-idx="'+i+'" aria-label="'+esc(p.name)+' 보드 보기, '+scoreOf(p)+'점">'+
      '<span class="pc-name">'+esc(p.name.replace(/^AI · /,""))+'</span>'+
      '<span class="pc-score"><span data-score-owner="'+i+'">'+scoreOf(p)+'</span>'+starIcon()+'</span>'+
      '<span class="pc-meta">'+ic("wrench")+'<b>'+p.built.length+'</b>/16</span>'+
      (dots?'<span class="pc-dots">'+dots+'</span>':"")+'</button>';
  });
  return html+"</div>";
}
function renderHudMenu(){
  var solo=G.players.every(function(p){ return p.me || p.isAI; });
  return '<div class="overlay hud-menu-overlay"><div class="sheet wide hud-menu-sheet">'+
    '<div class="hud-menu-head"><h2>메뉴</h2>'+
    '<span class="roundbadge"><b>'+G.round+'라운드</b> · '+esc(G.players[G.current].name)+'의 턴'+
    (solo?"":' · 방 코드 <b>'+esc(G.roomCode||"")+'</b>')+'</span>'+
    '<button type="button" class="toolbtn" data-act="closeHudMenu">닫기</button></div>'+
    '<div class="hud-menu-tools">'+
    '<button type="button" class="toolbtn" data-act="toggleSpeed">속도: '+(SETTINGS.speed==="fast"?"빠름":"보통")+'</button>'+
    '<button type="button" class="toolbtn" data-act="toggleSound">소리: '+(SETTINGS.sound?"켬":"끔")+'</button>'+
    '<button type="button" class="toolbtn" data-act="help">규칙</button>'+
    (solo?'<button type="button" class="toolbtn" data-act="rematch">새 게임</button>':"")+
    '<button type="button" class="toolbtn" data-act="leaveGame">나가기</button></div>'+
    renderScoreboard()+renderMyDashboard()+renderLog()+
    '</div></div>';
}
function renderHiddenTargets(){
  var html='<div class="hidden-targets" aria-hidden="true">';
  human().archive.forEach(function(card,idx){
    html+='<button type="button" tabindex="-1" data-act="archiveCard" data-idx="'+idx+'">'+esc(card.name)+'</button>';
  });
  G.players.forEach(function(p,owner){
    p.built.concat(p.archive).forEach(function(card){
      html+='<button type="button" tabindex="-1" data-act="cardDetail" data-owner="'+owner+
        '" data-id="'+card.id+'">'+esc(card.name)+'</button>';
    });
  });
  human().built.forEach(function(card){
    html+='<button type="button" tabindex="-1" data-act="trigger" data-id="'+card.id+'">'+esc(card.name)+'</button>';
  });
  return html+"</div>";
}
function renderGame(){
  var html='<div class="hud">'+
    '<div class="hud-topleft"><span class="hud-round"><b>'+G.round+'라운드</b> · '+
      esc(G.players[G.current].name)+'의 턴</span>'+renderPlayerChips()+'</div>'+
    '<div class="hud-topright"><div class="viewbar" role="group" aria-label="3D 시점">'
    +'<button type="button" class="toolbtn" data-view3d="all">전체</button>'
    +'<button type="button" class="toolbtn" data-view3d="display">공개장</button>'
    +'<button type="button" class="toolbtn" data-view3d="mine">내 보드</button>'
    +'<button type="button" class="toolbtn" data-view3d="dispenser">디스펜서</button></div>'
    +'<button type="button" class="toolbtn hud-menubtn" data-act="hudMenu" aria-label="메뉴 열기">☰ 메뉴</button></div>';
  if(G.endTriggered && !G.over)
    html+='<div class="endbanner hud-endbanner'+(G._endBannerAnimated?"":" fx-end-in")+'">⚑ 종료 선언! '+esc(G.players[G.endBy].name)+'이(가) 종료 조건을 달성했습니다. 모두 같은 턴 수까지 진행한 뒤 점수를 계산합니다.</div>';
  html+='<div class="hud-bottom">'+renderPrompt()+'</div></div>';
  html+=renderHiddenTargets();
  /* 3D를 못 그리는 기기에서만 열리는 2D 공개장 (평소에는 숨김) */
  html+='<div class="fallback2d">'+renderBoard()+'</div>';
  if(G.hudMenu) html+=renderHudMenu();
  if(G.menu) html+=renderCardMenu();
  if(G.research && G.research.player===human() && G.research.cards && !G._hideResearch) html+=renderResearch();
  if(G.inspect!=null) html+=renderInspect();
  if(G.detail) html+=renderCardDetail();
  if(G.showHelp) html+=renderHelp();
  if(G.over && !G._hideOver) html+=renderGameOver();
  return html;
}
function renderCardMenu(){
  var m=G.menu, card=m.card, p=human(), st=stats(p);
  var canFile=m.source==="display"&&!st.negFile&&p.archive.length<st.file;
  var plan=paymentPlan(p,card,m.source);
  var cost=adjustedCost(p,card,m.source);
  return '<div class="overlay"><div class="sheet'+(m._animated?"":" fx-sheet-in")+'" style="max-width:420px">'+
    cardHTML(card,{})+
    '<p class="sub" style="margin:14px 0 0">제작 비용: '+echip(card.color)+' <b style="color:var(--ink)">'+colorName(card.color)+' '+cost+'개</b>'+
    (plan&&plan.converters.length?' (변환 기즈모 사용)':"")+
    (plan?' · 지불: '+plan.spend.map(colorName).join("·"):' · 에너지가 부족합니다')+
    ' · 보관함 '+p.archive.length+'/'+st.file+'</p>'+
    '<div class="menurow">'+
      (m.source==="display"?'<button type="button" class="file" data-act="menuFile"'+(canFile?"":" disabled")+'>'+ic("folder")+'보관하기</button>':"")+
      '<button type="button" class="build" data-act="menuBuild"'+(plan?"":" disabled")+'>'+ic("wrench")+'제작하기</button>'+
      '<button type="button" data-act="menuCancel">취소</button>'+
    '</div></div></div>';
}
function renderResearch(){
  var r=G.research, p=human(), st=stats(p);
  var html='<div class="overlay"><div class="sheet wide'+(r._animated?"":" fx-sheet-in")+'"><h2>레벨 '+r.level+' 연구 결과</h2>'+
    '<p class="sub" style="margin:0">1장을 제작하거나 보관하세요. 나머지는 덱 맨 아래로 돌아갑니다.'+
    (st.discounts.research?' 연구 제작 할인 −'+st.discounts.research+' 적용 중.':"")+'</p>'+
    summaryStripHTML(p,false)+
    '<div class="researchgrid'+(r._animated?"":" fx-research-enter")+'">';
  r.cards.forEach(function(card,idx){
    var afford=canAfford(p,card,"research");
    var canFile=!st.negFile&&p.archive.length<st.file;
    html+='<div class="rcell">'+cardHTML(card,{mini:true,afford:afford})+
      '<div class="rbtns">'+
      '<button type="button" class="rbtn build" data-act="researchBuild" data-idx="'+idx+'"'+(afford?"":" disabled")+'>'+ic("wrench")+'제작</button>'+
      '<button type="button" class="rbtn file" data-act="researchFile" data-idx="'+idx+'"'+(canFile?"":" disabled")+'>'+ic("folder")+'보관</button>'+
      '</div></div>';
  });
  html+='</div><button type="button" class="ghostbtn" data-act="researchNone">아무것도 고르지 않기</button></div></div>';
  return html;
}
function renderInspect(){
  var p=G.players[G.inspect];
  var isCurrent=G.current===G.inspect&&!G.over;
  return '<div class="overlay"><div class="sheet">'+
    '<div class="boardhead"><h3 style="font-size:19px">'+esc(p.name)+'의 보드</h3>'+
    (isCurrent?'<span class="turntag">진행 중</span>':"")+
    '<span class="boardscore" title="현재 점수"><span data-score-owner="'+G.inspect+'">'+scoreOf(p)+'</span>'+starIcon()+'</span></div>'+
    playerBoardHTML(p,G.inspect,false)+
    '<button type="button" class="bigbtn" data-act="closeInspect">닫기</button></div></div>';
}
function rulesHTML(){
  return '<p>과학 박람회를 앞두고 최고의 기즈모(발명품)를 만드는 엔진 빌딩 게임입니다. 혼자 AI와 대전하거나, 방 코드로 친구들과 같은 판에서 대전하세요. 에너지 구슬을 모아 발명품을 만들고, 기즈모들이 서로를 발동시키는 연쇄 반응으로 과학 박람회 우승을 노립니다.</p>'+
  '<h4>카드 읽는 법 (색 + 아이콘 + 위치)</h4>'+legendHTML()+
  '<ul><li>에너지 4색은 아이콘이 고정입니다: 빨강=열(불꽃), 노랑=전기(번개), 파랑=원자(원자), 검정=배터리. 구슬·비용·효과 어디서든 같은 색·같은 아이콘으로 표시됩니다.</li>'+
  '<li>카드 상단 회색 바를 왼쪽부터 읽으세요. <b>검은 아이콘=발동 조건</b>(폴더=보관할 때, 손=획득할 때, 렌치=제작할 때), 화살표 안 <b>흰 아이콘=효과</b>입니다. ?는 무작위/아무 색이라는 뜻입니다.</li>'+
  '<li><b>우상단</b> 금별 숫자가 승리점, <b>좌하단</b> 배지가 비용(위=낼 색 아이콘, 아래=개수)입니다. 카드 측면·하단 띠 색도 비용 색과 같습니다.</li>'+
  '<li>비용 분포는 원작 분포표대로입니다: 레벨1은 전부 비용 1·1점, 레벨2는 비용 2~3, 레벨3은 비용 4~7이며 승리점은 비용과 같습니다. 단, 행동 금지 카드는 비용 4에 7~8점, 종료 보너스 카드는 비용 7에 가변 점수(*)입니다.</li></ul>'+
  '<h4>한 턴에 행동 1개</h4><ul>'+
  '<li><b>보관</b> — 공개장 카드 1장을 보관함에 예약합니다. (시작 한도 1장)</li>'+
  '<li><b>획득</b> — 에너지 줄(구슬 6개)에서 1개를 가져옵니다. (시작 저장 한도 5개)</li>'+
  '<li><b>제작</b> — 카드 색과 같은 에너지를 비용만큼 지불해 공개장·보관함의 기즈모를 만듭니다. 무색 기즈모는 아무 색으로나 낼 수 있습니다.</li>'+
  '<li><b>연구</b> — 레벨 덱에서 연구 개수(시작 3장)만큼 보고, 1장을 제작하거나 보관합니다. 나머지는 덱 아래로.</li></ul>'+
  '<h4>연쇄 반응</h4><ul>'+
  '<li>보관·획득·제작 기즈모는 조건이 맞을 때 발동해 추가 행동·에너지·승리점을 줍니다. 그 행동이 또 다른 기즈모를 발동시키는 연쇄가 핵심입니다.</li>'+
  '<li>각 기즈모는 <b>한 턴에 1번만</b> 발동합니다. 방금 만든 기즈모는 만든 행동으로는 발동하지 않지만, 같은 턴의 다른 행동으로는 발동할 수 있습니다.</li>'+
  '<li>무작위 에너지 뽑기는 획득 행동이 아니므로 획득 트리거를 발동시키지 않습니다.</li>'+
  '<li><b>변환</b> 기즈모는 제작할 때 에너지 색을 바꾸거나 1개를 2개로 취급하게 합니다. <b>업그레이드</b>는 한도·할인·추가 점수를 줍니다.</li></ul>'+
  '<h4>종료와 승리</h4><ul>'+
  '<li>누군가 <b>레벨 3 기즈모 4번째</b> 또는 <b>총 16번째 기즈모</b>(시작 기즈모 포함)를 만들면 종료가 선언되고, 모두 같은 턴 수까지 진행합니다.</li>'+
  '<li>기즈모 점수 + 승리점 토큰 + 추가 점수 효과가 가장 높은 사람이 승리합니다. 동점이면 기즈모 수, 남은 에너지 순으로 가립니다.</li></ul>'+
  '<h4>조작</h4><ul><li>구슬을 누르면 획득, 카드를 누르면 보관/제작 선택, 덱을 누르면 연구합니다. 상대 패널을 누르면 그 사람의 보드판을 볼 수 있습니다.</li>'+
  '<li>폰을 가로로 들고 플레이하세요. 3D 탁자가 화면 전체를 차지하고, 위쪽 칩에는 각 플레이어의 점수·기즈모 수·보유 에너지가, 아래쪽 안내판에는 지금 할 일이 표시됩니다. 칩을 누르면 그 사람의 보드를, ☰ 메뉴를 누르면 내 보드·게임 로그·속도/소리 설정을 볼 수 있습니다.</li>'+
  '<li>획득한 구슬과 보관·제작한 카드는 실제로 날아가 제자리에 앉고, 빈자리는 새 구슬·카드가 채웁니다. AI가 고른 구슬·카드는 출발 자리에서 강조되고 아래쪽 안내판에 한 번만 표시되며, 애니메이션이 끝난 뒤에야 다음 행동으로 넘어가니 한 행동씩 눈으로 따라갈 수 있습니다. ☰ 메뉴에서 소리와 연출 속도를 조절할 수 있습니다. 상대가 접속을 끊으면 방장이 그 자리를 AI로 대체할 수 있습니다.</li>'+
  '<li>내 보드는 보드판 그대로입니다: 위쪽 진행 트랙(기즈모 16개·Lv3 4개), 에너지 저장소 홈, 보관 슬롯, 종류별 레인에 놓인 기즈모 타일. 타일을 누르면 카드를 크게 볼 수 있고, 빛나는 타일은 눌러서 바로 발동합니다.</li></ul>';
}
function renderHelp(){
  return '<div class="overlay"><div class="sheet"><h2>기즈모 규칙</h2><div class="rules">'+rulesHTML()+
  '</div><button type="button" class="bigbtn" data-act="closeHelp">닫기</button></div></div>';
}
function renderGameOver(){
  var rank=finalRanking();
  var html='<div class="overlay"><div class="sheet"><h2>'+
    (rank[0].p===human()?"🏆 우승!":"게임 종료 — "+esc(rank[0].p.name)+" 우승")+'</h2>'+
    '<p class="sub" style="margin:0">최종 순위입니다.</p>'+
    '<table class="ranktable"><tr><th>순위</th><th>플레이어</th><th>점수</th><th>기즈모</th><th>Lv3</th><th>토큰</th><th>에너지</th></tr>';
  rank.forEach(function(r,i){
    html+='<tr'+(i===0?' class="winner"':"")+'><td>'+(i+1)+'위</td><td>'+esc(r.p.name)+'</td><td><b>'+r.score+'</b></td>'+
      '<td>'+r.gizmos+'</td><td>'+level3Count(r.p)+'</td><td>'+r.p.vpTokens+'</td><td>'+r.energy+'</td></tr>';
  });
  html+='</table>'+(G.isHost
    ? '<button type="button" class="bigbtn" data-act="rematch">같은 인원으로 다시 하기</button>'
    : '<p class="sub">방장이 다시 시작하기를 기다리는 중입니다.</p>')+
    '<button type="button" class="ghostbtn" data-act="leaveGame">방 나가기</button></div></div>';
  return html;
}
var _lastPromptSig="";
function renderPromptOnly(){
  if(!HAS_DOM || !G) return;
  var el=document.querySelector(".prompt");
  if(!el){ render(); return; }
  el.outerHTML=renderPrompt();
  var np=document.querySelector(".prompt");
  if(np) np.classList.add("fx-prompt-in");
}
function render(){
  if(!HAS_DOM) return;
  var app=ROOT_EL;
  if(!app) return;
  app.innerHTML = G ? renderGame() : "";
  syncStage3D();
  fxPostRender();
  UI.dockVisible = false;
  var log=document.getElementById("logbox");
  if(log && G && UI._logSeqRendered!==G.logSeq){
    UI._logSeqRendered=G.logSeq;
    log.scrollTop=log.scrollHeight;
  }
}

/* ---------- 소리 (합성 효과음) ---------- */
var _audio=null, _noiseBuf=null;
function audioCtx(){
  if(!SETTINGS.sound || !HAS_DOM) return null;
  try{
    if(!_audio) _audio=new (window.AudioContext||window.webkitAudioContext)();
    if(_audio.state==="suspended") _audio.resume();
    return _audio;
  }catch(e){ return null; }
}
function tone(freq,dur,type,vol,delay,slideTo){
  var ctx=audioCtx(); if(!ctx) return;
  try{
    var t=ctx.currentTime+(delay||0);
    var o=ctx.createOscillator(), g=ctx.createGain();
    o.type=type||"sine";
    o.frequency.setValueAtTime(freq,t);
    if(slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30,slideTo),t+dur);
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(vol||0.04,t+0.012);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(t); o.stop(t+dur+0.03);
  }catch(e){}
}
function noiseHit(dur,vol,delay,filterType,f0,f1){
  var ctx=audioCtx(); if(!ctx) return;
  try{
    if(!_noiseBuf){
      _noiseBuf=ctx.createBuffer(1,ctx.sampleRate,ctx.sampleRate);
      var data=_noiseBuf.getChannelData(0);
      for(var i=0;i<data.length;i++) data[i]=Math.random()*2-1;
    }
    var t=ctx.currentTime+(delay||0);
    var src=ctx.createBufferSource(); src.buffer=_noiseBuf; src.loop=true;
    var filter=ctx.createBiquadFilter(); filter.type=filterType||"bandpass"; filter.Q.value=0.9;
    filter.frequency.setValueAtTime(f0||1200,t);
    if(f1) filter.frequency.exponentialRampToValueAtTime(f1,t+dur);
    var g=ctx.createGain();
    g.gain.setValueAtTime(0.0001,t);
    g.gain.exponentialRampToValueAtTime(vol||0.03,t+0.015);
    g.gain.exponentialRampToValueAtTime(0.0001,t+dur);
    src.connect(filter); filter.connect(g); g.connect(ctx.destination);
    src.start(t); src.stop(t+dur+0.03);
  }catch(e){}
}
function beep(freq){ tone(freq||660,0.16,"sine",0.05,0,null); }
function sfx(name,isAI){
  if(!SETTINGS.sound || !HAS_DOM) return;
  var v=isAI?0.45:1;
  switch(name){
    case "pick":  /* 구슬을 집어 드는 팝 */
      tone(470,0.15,"sine",0.055*v,0,930);
      noiseHit(0.06,0.022*v,0,"highpass",1900,null); break;
    case "draw":
      tone(380,0.14,"sine",0.05*v,0,780);
      noiseHit(0.09,0.02*v,0,"bandpass",900,1900); break;
    case "land":  /* 홈에 구슬이 앉는 소리 */
      tone(190,0.1,"sine",0.045*v,0,92);
      noiseHit(0.045,0.018*v,0,"lowpass",520,null); break;
    case "tick":
      noiseHit(0.035,0.014*v,0,"highpass",2600,null);
      tone(1250,0.05,"triangle",0.012*v,0,null); break;
    case "file":  /* 카드가 미끄러져 들어가는 소리 */
      noiseHit(0.3,0.045*v,0,"bandpass",650,2500);
      tone(320,0.13,"triangle",0.02*v,0.05,540); break;
    case "thud":
      tone(155,0.11,"sine",0.04*v,0,82);
      noiseHit(0.05,0.016*v,0,"lowpass",420,null); break;
    case "build": /* 지불·조립 시작 */
      noiseHit(0.13,0.032*v,0,"highpass",2400,null);
      tone(220,0.13,"square",0.02*v,0,null);
      tone(330,0.14,"triangle",0.032*v,0.08,null);
      tone(440,0.14,"triangle",0.03*v,0.16,null); break;
    case "buildLand": /* 완성 차임 */
      tone(660,0.2,"triangle",0.042*v,0,null);
      tone(880,0.22,"triangle",0.042*v,0.09,null);
      tone(1320,0.3,"sine",0.04*v,0.18,null);
      noiseHit(0.16,0.016*v,0.05,"highpass",3400,null); break;
    case "research": /* 카드 넘기는 소리 */
      noiseHit(0.32,0.04*v,0,"bandpass",850,1900);
      noiseHit(0.2,0.03*v,0.14,"bandpass",1200,2400);
      tone(520,0.12,"triangle",0.02*v,0.12,700); break;
    case "trigger": /* 연쇄 발동 */
      tone(760,0.13,"sawtooth",0.016*v,0,1420);
      noiseHit(0.09,0.014*v,0,"highpass",3000,null); break;
    case "vp":
      tone(1180,0.2,"sine",0.045*v,0,null);
      tone(1560,0.28,"sine",0.042*v,0.09,null); break;
    case "turn":
      tone(587,0.13,"triangle",0.028,0,null);
      tone(880,0.18,"triangle",0.03,0.1,null); break;
    case "win":
      [523,659,784,1046].forEach(function(f,i){ tone(f,0.34,"triangle",0.045,i*0.13,null); });
      break;
    case "lose":
      [392,330,262].forEach(function(f,i){ tone(f,0.3,"triangle",0.032,i*0.16,null); });
      break;
  }
}

/* ---------- 애니메이션 엔진 ----------
   화면은 매번 통째로 다시 그려지므로, 상태가 바뀌기 전에 출발 요소의
   위치와 모습을 복사해 두고, 다시 그려진 뒤 도착 위치로 복제본을 날린다.
   도착 요소는 착지할 때까지 숨겨 두어 중복으로 보이지 않게 한다. */
var FX={hidden:{},hiddenEnergy:{},enterCards:{},enterMarbles:{},
  lastScores:null,lastLogSeq:0,promptSig:"",overSession:0,detailSeen:null,busyUntil:0,
  triggerName:null,nextCardRect:null};
/* 행동 알림은 하단 안내판(renderPrompt) 하나로만 보여준다.
   떠다니는 배너를 따로 띄우면 같은 내용이 두 번 보인다 (솔로판 수정 복원). */
/* 고른 구슬·카드를 출발 자리에서 잠깐 강조해 눈이 따라갈 수 있게 한다.
   전체 재렌더의 페인트도 이 시간에 끝나 비행 프레임이 끊기지 않는다. */
function fxHoldFor(p){
  if(!fxEnabled()) return 0;
  var base=p&&p!==G.players[0]?460:140;
  return Math.round(base*(SETTINGS.speed==="fast"?0.58:1));
}
var COLOR_HEX={red:"#e5484d",yellow:"#f2c531",blue:"#3e8ef7",black:"#8b98b4",generic:"#e8b44a"};
function fxReduced(){
  return HAS_DOM && window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function fxEnabled(){ return HAS_DOM && !fxReduced() && !(G && G.instant); }
function fxClear(){
  FX.hidden={}; FX.hiddenEnergy={}; FX.enterCards={}; FX.enterMarbles={};
  FX.lastScores=null; FX.lastLogSeq=0; FX.promptSig=""; FX.busyUntil=0;
  FX.triggerName=null; FX.nextCardRect=null;
  if(HAS_DOM){
    var l=document.getElementById("fx-layer");
    if(l && l.parentNode) l.parentNode.removeChild(l);
  }
}
function fxDuration(base){
  if(!fxEnabled()) return 0;
  return SETTINGS.speed==="fast" ? Math.round(base*0.62) : base;
}
/* 애니메이션 순서 큐: 재생 중인 연출의 종료 시각을 기록해 두고,
   게임 흐름이 fxSettle()로 그 시각까지 기다린 뒤에야 다음 행동을 시작한다.
   빨리감기(instant)·모션 줄이기·새 게임에서는 즉시 풀려 멈추지 않는다. */
function fxTrack(ms){
  if(ms>0 && fxEnabled())
    FX.busyUntil=Math.max(FX.busyUntil||0,Date.now()+ms);
}
function fxSettle(){
  if(!fxEnabled()) return Promise.resolve();
  var session=G?G.session:null;
  /* Date.now()만 믿지 않는다: 시계가 멈춰 있어도 실제로 기다린 시간으로 풀린다.
     재생 중 새 연출이 busyUntil을 늘리면 그만큼만 예산을 늘린다. */
  var waited=0, budget=Math.max(0,(FX.busyUntil||0)-Date.now()), lastBusy=FX.busyUntil||0;
  function check(){
    if(!fxEnabled()) return Promise.resolve();
    if(session!=null && (!G || G.session!==session)) return Promise.resolve();
    var remain=(FX.busyUntil||0)-Date.now();
    if(remain<=0 || waited>=budget+200) return Promise.resolve();
    var step=Math.min(remain,100);
    return sleep(step).then(function(){
      waited+=step;
      if((FX.busyUntil||0)!==lastBusy){
        lastBusy=FX.busyUntil||0;
        budget=Math.max(budget,waited+Math.max(0,lastBusy-Date.now()));
      }
      return check();
    });
  }
  return check();
}
function fxLayer(){
  var l=document.getElementById("fx-layer");
  if(!l){
    l=document.createElement("div");
    l.id="fx-layer"; l.className="fx-layer"; l.setAttribute("aria-hidden","true");
    document.body.appendChild(l);
  }
  return l;
}
/* 세로 고정 화면에서는 게임 화면 자체를 90도 돌려 그린다(theme.css).
   애니메이션 좌표도 화면 좌표가 아니라 돌린 레이아웃 좌표로 바꿔야
   날아가는 카드가 탁자 위 제자리로 간다. */
function fxRotated(){
  return HAS_DOM && !!window.matchMedia &&
    window.matchMedia("(orientation:portrait) and (max-width:900px) and (pointer:coarse)").matches &&
    document.body.classList.contains("in-game");
}
function fxVW(){ return fxRotated()?window.innerHeight:window.innerWidth; }
function fxVH(){ return fxRotated()?window.innerWidth:window.innerHeight; }
function fxRectOf(el){
  if(!el || !HAS_DOM) return null;
  var r=el.getBoundingClientRect();
  if(!r.width && !r.height) return null;
  if(fxRotated())
    return {left:r.top,top:window.innerWidth-(r.left+r.width),width:r.height,height:r.width};
  return {left:r.left,top:r.top,width:r.width,height:r.height};
}
function fxCapture(el){
  if(!fxEnabled()) return null;
  var rect=fxRectOf(el);
  if(!rect) return null;
  return {html:el.outerHTML,rect:rect};
}
function fxPlayerAnchorRect(p){
  var idx=G?G.players.indexOf(p):0;
  var el=document.querySelector('[data-act="inspect"][data-idx="'+idx+'"]');
  return fxRectOf(el) || {left:fxVW()/2-70,top:84,width:140,height:90};
}
function fxCaptureCard(card,p){
  var pendingRect=FX.nextCardRect; FX.nextCardRect=null;
  if(!fxEnabled()) return null;
  var sel='[data-card-id="'+card.id+'"]';
  var el=document.querySelector(".researchgrid "+sel) ||
         document.querySelector(".board "+sel) ||
         document.querySelector('.miniboard [data-dock-card-id="'+card.id+'"]') ||
         document.querySelector(".myboard "+sel) ||
         document.querySelector(sel);
  if(el && !el.closest(".fx-layer")) return fxCapture(el);
  if(pendingRect)
    return {html:cardHTML(card,{mini:true}),
      rect:{left:pendingRect.left+pendingRect.width/2-66,
            top:pendingRect.top+pendingRect.height/2-83,width:132,height:166}};
  /* 보관함·연구처럼 화면에 없는 카드는 그 플레이어 패널에서 꺼내 온다 */
  var r=fxPlayerAnchorRect(p);
  return {html:cardHTML(card,{mini:true}),
    rect:{left:r.left+r.width/2-66,top:r.top+r.height/2-83,width:132,height:166}};
}
function fxCaptureMarble(color,rowIdx){
  if(!fxEnabled()) return null;
  var el=document.querySelector('.energyrow .marble[data-idx="'+rowIdx+'"]');
  if(el) return fxCapture(el);
  return fxSyntheticMarble(color,fxRectOf(document.querySelector(".dispenser")),0);
}
function fxSyntheticMarble(color,rect,i){
  if(!fxEnabled()) return null;
  var cx=rect?rect.left+rect.width/2:fxVW()/2;
  var cy=rect?rect.top+rect.height/2:150;
  cx+=(i||0)*16-8;
  return {html:'<span class="marble '+color+'">'+ENERGY_ICON[color]+'</span>',
    rect:{left:cx-26,top:cy-26,width:52,height:52}};
}
function fxCaptureStar(card,p){
  if(!fxEnabled()) return null;
  var sel='[data-card-id="'+card.id+'"]';
  var el=document.querySelector(".prompt "+sel) ||
         document.querySelector('.miniboard [data-dock-card-id="'+card.id+'"]') ||
         (UI.dockVisible?document.querySelector('.miniboard'):null) ||
         document.querySelector(".myboard "+sel) ||
         document.querySelector(sel);
  var r=(el && !el.closest(".fx-layer")) ? fxRectOf(el) : fxPlayerAnchorRect(p);
  return {html:'<span class="fx-star-token">'+ICON.star+'</span>',
    rect:{left:r.left+r.width/2-23,top:r.top+r.height/2-23,width:46,height:46}};
}
function fxCapturePayment(p,plan){
  if(!fxEnabled() || !plan || !plan.spend.length) return [];
  var usedIdx={}, caps=[], idx=G.players.indexOf(p);
  plan.spend.forEach(function(color){
    var eIdx=-1;
    p.energy.forEach(function(c,i){ if(eIdx<0 && c===color && !usedIdx[i]) eIdx=i; });
    if(eIdx<0) return;
    usedIdx[eIdx]=true;
    var el=null;
    if(idx===0){
      var dots=document.querySelectorAll(UI.dockVisible
        ? ".miniboard .mb-well .dot" : ".myboard .wells .well .dot");
      el=dots[eIdx]||null;
    }else{
      var pdots=document.querySelectorAll('[data-act="inspect"][data-idx="'+idx+'"] .dot');
      el=pdots[eIdx]||null;
    }
    var cap=fxCapture(el);
    if(!cap){
      var r=fxPlayerAnchorRect(p);
      cap=fxSyntheticMarble(color,r,caps.length);
    }else{
      /* 작은 점 구슬을 날아갈 크기로 키운다 */
      var cx=cap.rect.left+cap.rect.width/2, cy=cap.rect.top+cap.rect.height/2;
      cap.rect={left:cx-20,top:cy-20,width:40,height:40};
    }
    cap.color=color;
    caps.push(cap);
  });
  return caps;
}
function fxPaymentFlights(caps,cardCap,p,baseDelay){
  if(!caps.length) return;
  var target=cardCap
    ? {x:cardCap.rect.left+cardCap.rect.width/2,y:cardCap.rect.top+cardCap.rect.height/2}
    : null;
  caps.forEach(function(cap,i){
    fxFly(cap,{targetPoint:target,duration:430,delay:(baseDelay||0)+i*64,hideUntilStart:true,
      endScale:0.45,spin:200,finalRotate:200,burstColor:COLOR_HEX[cap.color],
      burstCount:3,onLand:function(){ sfx("tick",p.isAI); }});
  });
}
function fxMarbleRects(){
  if(!fxEnabled()) return [];
  var out=[];
  document.querySelectorAll(".energyrow .marble").forEach(function(el){
    out.push(fxRectOf(el));
  });
  return out;
}
function fxFlipMarbles(oldRects,pickedIdx,hold){
  if(!fxEnabled() || !oldRects.length) return;
  fxTrack((hold||0)+fxDuration(440)+140);
  requestAnimationFrame(function(){ requestAnimationFrame(function(){
    var els=document.querySelectorAll(".energyrow .marble");
    els.forEach(function(el,i){
      if(i>=oldRects.length-1) return; /* 마지막은 새로 채워진 구슬 */
      var oldIdx=i<pickedIdx?i:i+1;
      var oldR=oldRects[oldIdx], newR=fxRectOf(el);
      if(!oldR || !newR) return;
      var dx=oldR.left-newR.left;
      if(Math.abs(dx)<2 || !el.animate) return;
      el.animate([
        {transform:"translateX("+dx+"px)"},
        {transform:"translateX("+(-dx*0.08)+"px)",offset:0.72},
        {transform:"translateX(0)"}
      ],{duration:fxDuration(440),delay:(hold||0)+i*26,easing:"cubic-bezier(.22,1.25,.36,1)"});
    });
  });});
}
function fxHideCard(card,dur){
  if(dur>0) FX.hidden[card.id]=Date.now()+dur+100;
}
function fxCardHidden(card){
  return !!(typeof FX!=="undefined" && FX && FX.hidden[card.id] &&
    FX.hidden[card.id]>Date.now());
}
function fxHideEnergy(p,idx,dur){
  if(dur>0 && G) FX.hiddenEnergy[G.players.indexOf(p)+":"+idx]=Date.now()+dur+100;
}
function fxEnergyHidden(playerIdx,idx){
  var key=playerIdx+":"+idx;
  return !!(typeof FX!=="undefined" && FX && FX.hiddenEnergy[key] &&
    FX.hiddenEnergy[key]>Date.now());
}
function fxEnergySelector(p,idx){
  var pi=G.players.indexOf(p);
  return '[data-act="inspect"][data-idx="'+pi+'"]';
}
function fxCardTargetSelector(p,card){
  return '[data-act="inspect"][data-idx="'+G.players.indexOf(p)+'"]';
}
function fxRevealCard(card){
  delete FX.hidden[card.id];
  if(!HAS_DOM) return;
  document.querySelectorAll('[data-card-id="'+card.id+'"],[data-dock-card-id="'+card.id+'"]').forEach(function(el){
    if(el.closest(".fx-layer")) return;
    el.classList.remove("fx-hidden-arrival");
    el.classList.add("fx-arrive");
  });
}
function fxRevealEnergy(p,idx){
  if(!G) return;
  var key=G.players.indexOf(p)+":"+idx;
  delete FX.hiddenEnergy[key];
  if(!HAS_DOM) return;
  var dockSel=key.indexOf("0:")===0?',.miniboard [data-dock-energy="'+key.slice(2)+'"]':"";
  document.querySelectorAll('[data-energy-slot="'+key+'"]'+dockSel).forEach(function(el){
    var dot=el.classList.contains("dot")?el:el.querySelector(".dot");
    if(dot){
      dot.classList.remove("fx-hidden-arrival");
      dot.classList.add("fx-arrive");
    }
  });
}
function fxClamp(v,lo,hi){ return Math.max(lo,Math.min(hi,v)); }
function fxBurst(x,y,color,count,star){
  if(!fxEnabled()) return;
  var layer=fxLayer(), n=count||12;
  for(var i=0;i<n;i++){
    (function(){
      var size=star?9+Math.random()*8:5+Math.random()*6;
      var el=document.createElement("span");
      el.className="fx-particle"+(star?" star":"");
      el.style.left=(x-size/2)+"px"; el.style.top=(y-size/2)+"px";
      el.style.width=size+"px"; el.style.height=size+"px";
      el.style.background=color||"#e8b44a";
      layer.appendChild(el);
      var angle=Math.random()*Math.PI*2;
      var dist=34+Math.random()*62;
      var dx=Math.cos(angle)*dist, dy=Math.sin(angle)*dist-16;
      var dur=fxDuration(520+Math.random()*320);
      if(el.animate){
        el.animate([
          {transform:"translate(0,0) rotate(0deg) scale(1)",opacity:1},
          {transform:"translate("+dx+"px,"+(dy+44)+"px) rotate("+
            (Math.random()*260-130)+"deg) scale(0.15)",opacity:0}
        ],{duration:dur,delay:Math.random()*60,easing:"cubic-bezier(.17,.84,.44,1)",fill:"both"});
      }
      setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); },dur+140);
    })();
  }
}
function fxRing(x,y,color,size){
  if(!fxEnabled()) return;
  var el=document.createElement("span");
  el.className="fx-ring";
  var s=size||64;
  el.style.left=(x-s/2)+"px"; el.style.top=(y-s/2)+"px";
  el.style.width=s+"px"; el.style.height=s+"px";
  el.style.borderColor=color||"#e8b44a";
  fxLayer().appendChild(el);
  var ringDur=fxDuration(560);
  if(el.animate){
    el.animate([
      {transform:"scale(0.35)",opacity:0.95},
      {transform:"scale(1.9)",opacity:0}
    ],{duration:ringDur,easing:"cubic-bezier(.17,.84,.44,1)",fill:"both"});
  }
  setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); },ringDur+120);
}
function fxLabel(x,y,text){
  if(!fxEnabled() || !text) return;
  var el=document.createElement("div");
  el.className="fx-label"; el.textContent=text;
  el.style.left=fxClamp(x,82,fxVW()-82)+"px";
  el.style.top=fxClamp(y,56,fxVH()-44)+"px";
  fxLayer().appendChild(el);
  var labelDur=fxDuration(780);
  if(el.animate){
    el.animate([
      {transform:"translate(-50%,-50%) scale(0.8)",opacity:0},
      {transform:"translate(-50%,-95%) scale(1.07)",opacity:1,offset:0.18},
      {transform:"translate(-50%,-150%) scale(1)",opacity:1,offset:0.68},
      {transform:"translate(-50%,-205%) scale(0.98)",opacity:0}
    ],{duration:labelDur,easing:"cubic-bezier(.22,.9,.3,1)",fill:"both"});
  }
  setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); },labelDur+90);
}
function fxFly(cap,opts){
  opts=opts||{};
  var reveal=function(){
    if(opts.revealCard) fxRevealCard(opts.revealCard);
    if(opts.revealEnergy) fxRevealEnergy(opts.revealEnergy.p,opts.revealEnergy.idx);
  };
  if(!cap || !fxEnabled()){ reveal(); return 0; }
  var duration=fxDuration(opts.duration||600);
  var delay=opts.delay||0;
  var hold=opts.hold||0;
  /* 착지 후 라벨을 읽을 틈까지 포함해 기록 — 다음 행동은 이 뒤에 시작한다 */
  fxTrack(delay+hold+duration+(SETTINGS.speed==="fast"?220:420));
  var clone=document.createElement("div");
  clone.className="fx-clone"+(opts.glow?" fx-glow":"");
  clone.innerHTML=cap.html;
  /* 날아가는 복제본에서는 선택 표시(제작 가능·발동 태그, 펄스)를 뺀다 */
  var inner=clone.firstElementChild;
  if(inner && inner.classList)
    inner.classList.remove("pickable","target","pending","afford","clickable");
  clone.querySelectorAll(".affordtag,.gt-badge").forEach(function(el){
    if(el.parentNode) el.parentNode.removeChild(el);
  });
  var scx=cap.rect.left+cap.rect.width/2, scy=cap.rect.top+cap.rect.height/2;
  /* 출발지가 화면 밖이어도 복제본 전체가 보이도록 크기를 감안해 가둔다 */
  var hw=Math.min(cap.rect.width/2,fxVW()/2-6);
  var hh=Math.min(cap.rect.height/2,fxVH()/2-6);
  var startCx=fxClamp(scx,hw+4,fxVW()-hw-4);
  var startCy=fxClamp(scy,hh+4,fxVH()-hh-4);
  clone.style.left=(startCx-cap.rect.width/2)+"px";
  clone.style.top=(startCy-cap.rect.height/2)+"px";
  clone.style.width=cap.rect.width+"px";
  clone.style.height=cap.rect.height+"px";
  if(opts.hideUntilStart) clone.style.opacity="0";
  fxLayer().appendChild(clone);
  if(hold>0 && !opts.hideUntilStart)
    fxRing(startCx,startCy,opts.burstColor,cap.rect.width<70?64:Math.max(84,cap.rect.width*0.9));
  var done=false;
  function finish(tx,ty){
    if(done) return; done=true;
    if(clone.parentNode) clone.parentNode.removeChild(clone);
    reveal();
    fxRing(tx,ty,opts.burstColor,cap.rect.width<70?56:88);
    fxBurst(tx,ty,opts.burstColor||"#e8b44a",opts.burstCount||8,!!opts.star);
    if(opts.label) fxLabel(tx,ty-30,opts.label);
    if(opts.onLand) opts.onLand();
  }
  requestAnimationFrame(function(){ requestAnimationFrame(function(){
   function startFly(){
    var targetRect=null;
    if(opts.targetSelector){
      var tel=document.querySelector(opts.targetSelector);
      if(tel && !tel.closest(".fx-layer")) targetRect=fxRectOf(tel);
    }
    var rawTx,rawTy;
    if(targetRect){
      rawTx=targetRect.left+targetRect.width/2;
      rawTy=targetRect.top+targetRect.height/2;
    }else if(opts.targetPoint){
      rawTx=opts.targetPoint.x; rawTy=opts.targetPoint.y;
    }else{
      rawTx=fxVW()/2; rawTy=fxVH()/2;
    }
    var tx=fxClamp(rawTx,hw+4,fxVW()-hw-4);
    var ty=fxClamp(rawTy,hh+4,fxVH()-hh-4);
    var offscreen=(tx!==rawTx||ty!==rawTy);
    var dx=tx-startCx, dy=ty-startCy;
    var dist=Math.sqrt(dx*dx+dy*dy);
    var endScale=opts.endScale!=null?opts.endScale
      :(targetRect?fxClamp(targetRect.width/cap.rect.width,0.3,1.05):0.6);
    if(offscreen) endScale=Math.min(endScale,0.55);
    var midScale=opts.midScale||(cap.rect.width<70?1.2:1.06);
    var arc=opts.arc!=null?opts.arc:Math.min(150,42+dist*0.16);
    var spin=opts.spin!=null?opts.spin:(dx>=0?6:-6);
    var finalRotate=opts.finalRotate!=null?opts.finalRotate:0;
    var finalOpacity=(opts.fadeOut||offscreen)?0:1;
    if(!clone.animate){ finish(tx,ty); return; }
    var anim=clone.animate([
      {transform:"translate(0,0) rotate(0deg) scale(1,1)",opacity:1},
      {transform:"translate("+(dx*0.48)+"px,"+(dy*0.48-arc)+"px) rotate("+
        (spin*0.55)+"deg) scale("+midScale+","+midScale+")",opacity:1,offset:0.45},
      {transform:"translate("+(dx*0.87)+"px,"+(dy*0.87-arc*0.2)+"px) rotate("+
        (spin*0.9)+"deg) scale("+(endScale*1.08)+","+(endScale*0.92)+")",
        opacity:1,offset:0.8},
      {transform:"translate("+dx+"px,"+dy+"px) rotate("+finalRotate+"deg) scale("+
        endScale+","+endScale+")",opacity:finalOpacity}
    ],{duration:duration,delay:delay,easing:"cubic-bezier(.22,.9,.28,1)",fill:"both"});
    if(anim) anim.onfinish=function(){ finish(tx,ty); };
    setTimeout(function(){ finish(tx,ty); },duration+delay+320);
   }
   if(hold>0 && clone.animate && !opts.hideUntilStart){
     /* 출발 자리에서 한 번 커졌다가 날아간다 — 뭘 골랐는지 먼저 보인다 */
     clone.animate([
       {transform:"scale(1)"},
       {transform:"scale(1.14)",offset:0.55},
       {transform:"scale(1.04)"}
     ],{duration:hold,easing:"ease-in-out",fill:"both"});
     setTimeout(startFly,hold);
   }else{
     startFly();
   }
  });});
  return duration+delay+hold;
}
function fxTriggerFx(p,card){
  if(!fxEnabled()) return;
  fxTrack(fxDuration(650));
  var sel='[data-card-id="'+card.id+'"]';
  var el=document.querySelector(".prompt "+sel) ||
         document.querySelector('.miniboard [data-dock-card-id="'+card.id+'"]') ||
         (UI.dockVisible?document.querySelector('.miniboard'):null) ||
         document.querySelector(".myboard "+sel) ||
         document.querySelector(sel);
  var r=(el && !el.closest(".fx-layer")) ? fxRectOf(el) : fxPlayerAnchorRect(p);
  var cx=fxClamp(r.left+r.width/2,56,fxVW()-56);
  var cy=fxClamp(r.top+r.height/2,70,fxVH()-70);
  fxRing(cx,cy,"#e8b44a",92);
  fxBurst(cx,cy,COLOR_HEX[card.color]||"#e8b44a",8,false);
  fxLabel(cx,cy-r.height/2-6,"발동! 「"+card.name+"」");
}
function fxGameOverFx(){
  var rank=finalRanking();
  var humanWon=rank[0] && rank[0].p===G.players[0];
  sfx(humanWon?"win":"lose",false);
  if(!fxEnabled()) return;
  var colors=["#e5484d","#f2c531","#3e8ef7","#e8b44a","#43d17c"];
  for(var i=0;i<6;i++){
    (function(i){
      setTimeout(function(){
        fxBurst(fxVW()*(0.14+i*0.145),120+Math.random()*130,
          colors[i%colors.length],12,true);
      },i*170);
    })(i);
  }
}
/* 다시 그려진 직후: 리필 등장, 점수 팝, 새 로그, 차례 안내를 한 번씩만 재생 */
function fxPostRender(){
  if(!HAS_DOM) return;
  if(!G){
    UI._animated=true; FX.lastScores=null; FX.promptSig="";
    return;
  }
  var entered=false;
  Object.keys(FX.enterCards).forEach(function(id){
    var el=document.querySelector('.board [data-card-id="'+id+'"]');
    if(el){ el.classList.add("fx-enter-card"); entered=true; }
    delete FX.enterCards[id];
  });
  Object.keys(FX.enterMarbles).forEach(function(idx){
    var els=document.querySelectorAll(".energyrow .marble");
    var el=els[parseInt(idx,10)];
    if(el){ el.classList.add("fx-enter-marble"); entered=true; }
    delete FX.enterMarbles[idx];
  });
  if(entered && fxEnabled()){
    fxTrack(640); /* 리필 카드·구슬 등장(CSS 0.58~0.62초)이 끝날 때까지 */
    setTimeout(function(){ sfx("tick",false); },180);
  }
  var scores=G.players.map(function(p){ return scoreOf(p); });
  if(FX.lastScores){
    scores.forEach(function(sc,i){
      if(sc>FX.lastScores[i]){
        document.querySelectorAll('[data-score-owner="'+i+'"]').forEach(function(el){
          el.classList.add("fx-score-pop");
        });
      }
    });
  }
  FX.lastScores=scores;
  if(G.logSeq<FX.lastLogSeq) FX.lastLogSeq=0;
  if(G.logSeq>FX.lastLogSeq){
    var items=document.querySelectorAll("#logbox .li");
    if(items.length) items[items.length-1].classList.add("fx-log-in");
    FX.lastLogSeq=G.logSeq;
  }
  var sig=G.prompt
    ? G.prompt.kind+"|"+G.turnCount+"|"+G.chain+"|"+(G.prompt.left||"") : "";
  if(sig && sig!==FX.promptSig){
    var pr=document.querySelector(".prompt");
    if(pr) pr.classList.add("fx-prompt-in");
    if(G.prompt.kind==="main" && !G.prompt.player.isAI && FX.promptSig)
      sfx("turn",false);
  }
  FX.promptSig=sig;
  if(G.menu) G.menu._animated=true;
  if(G.research) G.research._animated=true;
  FX.detailSeen=G.detail?G.detail.id:null;
  if(G.endTriggered) G._endBannerAnimated=true;
  if(G.over && FX.overSession!==G.session){
    FX.overSession=G.session;
    fxGameOverFx();
  }
}

/* ---------- 클릭 처리 ---------- */

/* ---------- 클릭 처리 (선택은 서버로 보낸다) ---------- */
function sendChoice(choice){
  if(CHOICE_LOCK || (G && G._replaying)) return;
  CHOICE_LOCK = true;
  G.menu = null;
  renderPromptOnly();
  Promise.resolve(CALLBACKS.onChoice(choice)).catch(function(){}).then(function(){
    CHOICE_LOCK = false;
  });
}
function onClick(ev){
  var el = ev.target.closest("[data-act]");
  if(!el || el.disabled) return;
  var act = el.getAttribute("data-act");
  if(!G) return;
  if(act === "toggleSpeed"){ SETTINGS.speed = SETTINGS.speed === "fast" ? "normal" : "fast"; render(); return; }
  if(act === "toggleSound"){ SETTINGS.sound = !SETTINGS.sound; render(); return; }
  if(act === "hudMenu"){ G.hudMenu = true; render(); return; }
  if(act === "closeHudMenu"){ G.hudMenu = false; render(); return; }
  if(act === "help"){ G.showHelp = true; render(); return; }
  if(act === "closeHelp"){ G.showHelp = false; render(); return; }
  if(act === "leaveGame"){ CALLBACKS.onLeave(); return; }
  if(act === "rematch"){ beep(760); CALLBACKS.onRematch(); return; }
  if(act === "skipReplay"){ skipReplay(); return; }
  if(act === "inspect"){ G.inspect = parseInt(el.getAttribute("data-idx"), 10); render(); return; }
  if(act === "closeInspect"){ G.inspect = null; render(); return; }
  if(act === "cardDetail"){
    var owner = G.players[parseInt(el.getAttribute("data-owner"), 10)];
    var cid = el.getAttribute("data-id");
    if(owner){
      G.detail = owner.built.concat(owner.archive).filter(function(c){ return c.id === cid; })[0] || null;
      if(G.detail){ beep(540); render(); }
    }
    return;
  }
  if(act === "closeDetail"){ G.detail = null; render(); return; }
  if(act === "dockArchive"){
    var az = document.querySelector(".myboard .archive-zone") || document.querySelector(".myboard");
    if(az) az.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  if(act === "menuCancel"){ G.menu = null; render(); return; }

  var pr = G.prompt;
  if(!pr || pr.player !== human() || G._replaying || CHOICE_LOCK) return;
  var p = human();
  if(act === "pass" && pr.kind === "main"){ beep(300); sendChoice({ kind: "pass" }); return; }
  if(act === "marble"){
    var rowIdx = parseInt(el.getAttribute("data-idx"), 10);
    if(p.energy.length >= stats(p).storage) return;
    if(pr.kind === "pickTarget"){ sendChoice({ rowIdx: rowIdx }); return; }
    if(pr.kind === "main"){ sendChoice({ kind: "pick", rowIdx: rowIdx }); return; }
    return;
  }
  if(act === "deck"){
    var lv = parseInt(el.getAttribute("data-level"), 10);
    if(!G.deckCounts[lv] || stats(p).negResearch) return;
    if(pr.kind === "researchDeck"){ sendChoice({ level: lv }); return; }
    if(pr.kind === "main"){ sendChoice({ kind: "research", level: lv }); return; }
    return;
  }
  if(act === "displayCard"){
    var level = parseInt(el.getAttribute("data-level"), 10);
    var idx = parseInt(el.getAttribute("data-idx"), 10);
    var card = G.display[level][idx];
    if(!card) return;
    if(pr.kind === "fileTarget"){ sendChoice({ level: level, idx: idx }); return; }
    if(pr.kind === "buildFreeTarget"){
      if(level !== 1) return;
      sendChoice({ source: "display", idx: idx }); return;
    }
    if(pr.kind !== "main") return;
    G.menu = { card: card, source: "display", level: level, idx: idx };
    beep(540); render();
    return;
  }
  if(act === "archiveCard"){
    var aidx = parseInt(el.getAttribute("data-idx"), 10);
    var acard = p.archive[aidx];
    if(!acard) return;
    if(pr.kind === "buildFreeTarget"){
      if(acard.level !== 1) return;
      sendChoice({ source: "archive", archiveIdx: aidx }); return;
    }
    if(pr.kind !== "main") return;
    G.menu = { card: acard, source: "archive", archiveIdx: aidx };
    beep(540); render();
    return;
  }
  if(act === "menuFile" && G.menu){
    var m = G.menu;
    sendChoice({ kind: "file", level: m.level, idx: m.idx }); return;
  }
  if(act === "menuBuild" && G.menu){
    var m2 = G.menu;
    sendChoice({ kind: "build", source: m2.source, level: m2.level, idx: m2.idx, archiveIdx: m2.archiveIdx });
    return;
  }
  if(act === "trigger" && pr.kind === "trigger"){
    sendChoice({ cardId: el.getAttribute("data-id") }); return;
  }
  if(act === "skipTriggers" && pr.kind === "trigger"){ beep(300); sendChoice({ cardId: null }); return; }
  if(act === "skipSub"){ beep(300); sendChoice(null); return; }
  if(act === "researchBuild" && pr.kind === "researchChoice"){
    sendChoice({ type: "build", idx: parseInt(el.getAttribute("data-idx"), 10) }); return;
  }
  if(act === "researchFile" && pr.kind === "researchChoice"){
    sendChoice({ type: "file", idx: parseInt(el.getAttribute("data-idx"), 10) }); return;
  }
  if(act === "researchNone" && pr.kind === "researchChoice"){
    sendChoice({ type: "none" }); return;
  }
}

/* ---------- 서버 상태 적용 + 이벤트 재생 큐 ----------
   상대(AI 포함)의 행동이 한 번에 여러 개 도착해도, 애니메이션은
   순서대로 하나씩 재생하고 끝나기 전에는 다음 행동으로 넘어가지 않는다. */
var REPLAY = { queue: [], playing: false, skip: false, lastCardEvent: {} };

function rotateView(view, meta){
  var n = view.players.length;
  var mySeat = meta.mySeat;
  function rot(seat){ return seat == null ? null : (seat - mySeat + n) % n; }
  var order = [];
  for(var i = 0; i < n; i++) order.push((mySeat + i) % n);
  var players = order.map(function(seat){
    var p = view.players[seat];
    var s = meta.seats[seat] || {};
    return {
      name: p.name, isAI: p.isAI, style: p.style, energy: p.energy,
      archive: p.archive, built: p.built, vpTokens: p.vpTokens, used: p.used,
      online: !!s.online, host: !!s.host, me: seat === mySeat, seat: seat,
    };
  });
  var prompt = null;
  if(view.prompt){
    prompt = {
      kind: view.prompt.kind, seat: rot(view.prompt.seat),
      left: view.prompt.left, fromCardId: view.prompt.fromCardId,
    };
    prompt.player = players[prompt.seat];
    if(prompt.fromCardId){
      var owner = players[prompt.seat];
      prompt.fromCard = owner.built.filter(function(c){ return c.id === prompt.fromCardId; })[0] ||
        { name: "기즈모" };
    }
  }
  var research = null;
  if(view.research){
    research = {
      seat: rot(view.research.seat), level: view.research.level,
      count: view.research.count, cards: view.research.cards,
    };
    research.player = players[research.seat];
  }
  return {
    players: players, display: view.display, deckCounts: view.deckCounts,
    bagCount: view.bagCount, row: view.row,
    first: rot(view.first), current: rot(view.current),
    round: view.round, turnCount: view.turnCount,
    pending: view.pending || [], prompt: prompt, research: research,
    endTriggered: view.endTriggered, endBy: rot(view.endBy), over: view.over,
    log: view.log || [], logSeq: (view.log || []).length, chain: view.chain || 0,
    roomCode: meta.code, isHost: meta.isHost, mySeat: mySeat, n: n,
    menu: null, inspect: null, detail: null, showHelp: false, mode: null,
    instant: false, session: meta.session || 1,
    _replaying: false, _replaySeat: 0, _replayText: "",
    _hideOver: false, _hideResearch: false,
  };
}

function applyGameUpdate(view, events, meta){
  if(!view) return;
  var old = G;
  var next = rotateView(view, meta);
  if(old && old.session === next.session){
    next.inspect = old.inspect;
    next.detail = old.detail;
    next.showHelp = old.showHelp;
    if(old.menu && next.prompt && next.prompt.player === next.players[0] && next.prompt.kind === "main")
      next.menu = old.menu;
  } else {
    fxClear();
    REPLAY.queue = []; REPLAY.playing = false; REPLAY.skip = false;
  }
  G = next;
  events = events || [];
  if(events.length){
    G._replaying = true;
    G._hideOver = G.over;
    G._hideResearch = !!(G.research && G.research.cards);
    /* 도착 카드/구슬은 자기 이벤트가 재생될 때까지 숨긴다 */
    REPLAY.lastCardEvent = {};
    events.forEach(function(ev, i){
      if(ev.card) REPLAY.lastCardEvent[ev.card.id] = i;
    });
    events.forEach(function(ev){
      if(ev.card && (ev.kind === "file" || ev.kind === "build"))
        FX.hidden[ev.card.id] = Date.now() + 120000;
    });
    REPLAY.queue = REPLAY.queue.concat(events);
  }
  render();
  if(REPLAY.queue.length && !REPLAY.playing) playReplay();
}

function skipReplay(){
  REPLAY.skip = true;
  REPLAY.queue = [];
  fxClear();
  if(G){
    G._replaying = false; G._hideOver = false; G._hideResearch = false;
    render();
  }
}

function replaySeat(ev){
  var n = G.n;
  return (ev.seat - G.mySeat + n) % n;
}
function energyArrivalIdx(p, color){
  for(var i = p.energy.length - 1; i >= 0; i--)
    if(p.energy[i] === color) return i;
  return Math.max(0, p.energy.length - 1);
}
function slotRect(selector){
  var el = document.querySelector(selector);
  return fxRectOf(el);
}
function syntheticCardCap(card, rect){
  var r = rect || { left: fxVW() / 2 - 66, top: 140, width: 132, height: 166 };
  return {
    html: cardHTML(card, { mini: true }),
    rect: {
      left: r.left + r.width / 2 - 66, top: r.top + r.height / 2 - 83,
      width: 132, height: 166,
    },
  };
}

function playEvent(ev, indexInBatch){
  var r = replaySeat(ev);
  var p = G.players[r];
  var mine = r === 0;
  G._replaySeat = r;
  G._replayText = ev.announce || "";
  renderPromptOnly(); /* 안내판이 이 행동을 한 번만 알린다 */
  var hold = fxHoldFor(p);

  switch(ev.kind){
    case "start":
      return sleep(fxEnabled() ? 500 : 0);
    case "turn":
      return sleep(fxEnabled() ? (mine ? 120 : 320) : 0);
    case "pick": {
      fly3D("marble", ev.color, rowPos3D(ev.rowIdx||0), boardPos3D(r));
      var marbleRect = slotRect('.energyrow .marble[data-idx="' + ev.rowIdx + '"]') ||
        slotRect(".dispenser");
      var cap = fxSyntheticMarble(ev.color, marbleRect, 0);
      var eIdx = energyArrivalIdx(p, ev.color);
      fxHideEnergy(p, eIdx, hold + fxDuration(620));
      sfx("pick", !mine);
      fxFly(cap, {
        targetSelector: fxEnergySelector(p, eIdx), duration: 620, hold: hold,
        spin: 240, finalRotate: 240, label: "+" + colorName(ev.color) + " 에너지",
        burstColor: COLOR_HEX[ev.color], revealEnergy: { p: p, idx: eIdx },
        onLand: function(){ sfx("land", !mine); },
      });
      return fxSettle();
    }
    case "file":
    case "build": {
      var card = ev.card;
      fly3D("card", card,
        ev.source==="display"?displayPos3D(ev.level,ev.idx):ev.source==="research"?deckPos3D(card.level):boardPos3D(r),
        boardPos3D(r));
      var capRect = null;
      if(ev.source === "display")
        capRect = slotRect('[data-act="displayCard"][data-level="' + ev.level + '"][data-idx="' + ev.idx + '"]');
      else if(ev.source === "research")
        capRect = slotRect('[data-act="deck"][data-level="' + card.level + '"]');
      else if(ev.source === "archive" && mine)
        capRect = slotRect('.miniboard [data-dock-card-id="' + card.id + '"]') ||
          slotRect('.myboard [data-card-id="' + card.id + '"]');
      if(!capRect) capRect = fxPlayerAnchorRect(p);
      var ccap = syntheticCardCap(card, capRect);
      var isLastForCard = REPLAY.lastCardEvent[card.id] === indexInBatch;
      if(isLastForCard) fxHideCard(card, hold + fxDuration(700));
      var delay = 0;
      if(ev.kind === "build" && ev.spend && ev.spend.length){
        var payCaps = ev.spend.map(function(color, i){
          var anchor = fxPlayerAnchorRect(p);
          var c = fxSyntheticMarble(color, anchor, i);
          if(c) c.color = color;
          return c;
        }).filter(Boolean);
        fxPaymentFlights(payCaps, ccap, p, hold);
        delay = Math.round(fxDuration(430) * 0.62);
      }
      sfx(ev.kind === "build" ? "build" : "file", !mine);
      fxFly(ccap, {
        targetSelector: fxCardTargetSelector(p, card), duration: 660,
        delay: delay, hold: hold, glow: ev.kind === "build", star: ev.kind === "build",
        endScale: mine ? null : 0.42, fadeOut: !mine,
        label: ev.kind === "build"
          ? (ev.free ? "무료 제작 완료" : "제작 완료") +
            (card.vpStar ? " +*★" : card.vp ? " +" + card.vp + "★" : "") +
            (ev.converters ? " · 변환 사용" : "") + (ev.justEnded ? " · 종료 선언!" : "")
          : "보관 완료",
        burstColor: COLOR_HEX[card.color],
        revealCard: isLastForCard ? card : null,
        onLand: function(){ sfx(ev.kind === "build" ? "buildLand" : "thud", !mine); },
      });
      return fxSettle();
    }
    case "draw": {
      var dispRect = slotRect(".dispenser");
      sfx("draw", !mine);
      (ev.colors || []).forEach(function(color, i){
        var idx2 = Math.max(0, p.energy.length - ev.colors.length + i);
        var d = Math.round(fxDuration(560) * 0.24) * i;
        fxHideEnergy(p, idx2, d + fxDuration(560));
        fxFly(fxSyntheticMarble(color, dispRect, i), {
          targetSelector: fxEnergySelector(p, idx2), duration: 560, delay: d,
          spin: 240, finalRotate: 240, burstColor: COLOR_HEX[color],
          label: i === ev.colors.length - 1
            ? "+" + ev.colors.map(colorName).join("·") + " 에너지" : null,
          revealEnergy: { p: p, idx: idx2 },
          onLand: function(){ sfx("land", !mine); },
        });
      });
      return fxSettle();
    }
    case "vp": {
      sfx("vp", !mine);
      fxFly(fxCaptureStar(ev.card, p), {
        targetSelector: '[data-act="inspect"][data-idx="' + r + '"]',
        duration: 620, hold: Math.round(hold * 0.5), spin: 200, finalRotate: 200,
        endScale: 0.72, star: true, label: "승리점 +" + ev.n + "★", burstColor: "#f2b01e",
      });
      return fxSettle();
    }
    case "trigger":
      fxTriggerFx(p, ev.card);
      sfx("trigger", !mine);
      return fxSettle();
    case "research": {
      sfx("research", !mine);
      var deckRect = slotRect('[data-act="deck"][data-level="' + ev.level + '"]');
      if(deckRect && fxEnabled()){
        fxTrack(fxDuration(560));
        var cx = deckRect.left + deckRect.width / 2;
        var cy = deckRect.top + deckRect.height / 2;
        fxRing(cx, cy, "#e8b44a", 54);
        fxBurst(cx, cy, "#e8b44a", 6, false);
        fxLabel(cx, cy - 34, "연구 Lv" + ev.level);
      }
      return fxSettle();
    }
    case "researchNone":
    case "researchEmpty":
    case "pass": {
      var anchor = fxPlayerAnchorRect(p);
      if(fxEnabled()){
        fxTrack(fxDuration(520));
        fxLabel(anchor.left + anchor.width / 2, anchor.top - 6,
          ev.kind === "pass" ? "턴 넘김" : "연구 종료");
      }
      return fxSettle();
    }
    case "gameOver":
      return sleep(fxEnabled() ? 450 : 0);
    default:
      return sleep(0);
  }
}

function playReplay(){
  if(REPLAY.playing) return;
  REPLAY.playing = true;
  REPLAY.skip = false;
  var batch = REPLAY.queue;
  REPLAY.queue = [];
  var i = 0;
  function step(){
    if(REPLAY.skip || !G){
      REPLAY.playing = false;
      return;
    }
    if(i >= batch.length){
      /* 재생 중 새로 도착한 이벤트가 있으면 이어서 재생 */
      if(REPLAY.queue.length){
        batch = REPLAY.queue; REPLAY.queue = []; i = 0;
        REPLAY.lastCardEvent = {};
        batch.forEach(function(ev, j){ if(ev.card) REPLAY.lastCardEvent[ev.card.id] = j; });
        step();
        return;
      }
      REPLAY.playing = false;
      G._replaying = false;
      G._hideOver = false;
      G._hideResearch = false;
      FX.hidden = {}; FX.hiddenEnergy = {};
      render();
      if(G.over) fxGameOverFx();
      else if(G.prompt && G.prompt.player === human() && G.prompt.kind === "main") sfx("turn", false);
      return;
    }
    var ev = batch[i];
    var idx = i;
    i++;
    Promise.resolve(playEvent(ev, idx)).then(function(){
      return sleep(fxEnabled() ? (SETTINGS.speed === "fast" ? 60 : 140) : 0);
    }).then(step);
  }
  step();
}


/* ---------- 3D 탁자 연동 ---------- */
var STAGE_EL=null;
function artURL3D(card){
  var noun=card.noun||card.name.replace(/^(열|전기|원자|배터리|만능) /,"").replace(/ Mk\.\d+$/,"");
  return CARD_ART_BY_NOUN[noun]||CARD_ART_FALLBACK;
}
function barText3D(card){
  var t=card.trigger, cond="";
  if(!t) cond=TYPES[card.type];
  else if(t.kind==="file") cond="보관 시";
  else if(t.kind==="pick") cond="획득 시"+(t.colors?" "+t.colors.map(colorName).join("·"):"");
  else if(t.kind==="build") cond="제작 시"+(t.source==="archive"?" 보관함":t.level?" Lv"+t.level:t.colors?" "+t.colors.map(colorName).join("·"):"");
  return cond+" → "+effectText(card);
}
function syncStage3D(){
  if(!STAGE_EL||!G||STAGE_FAILED) return;
  try{
    sync3D(G,{
      artURL:artURL3D, barText:barText3D,
      descText:function(c){return cardDescPlain(c);},
      score:function(p){return scoreOf(p);},
      stats:function(p){return stats(p);},
      canAfford:function(c){return canAfford(human(),c,"display");},
    });
  }catch(e){ stageFailed(); }
}
/* 3D를 못 그리면 빈 화면 대신 2D 공개장 보드를 열어 그대로 플레이하게 한다 */
var STAGE_FAILED=false;
function stageFailed(){
  STAGE_FAILED=true;
  if(STAGE_EL){
    STAGE_EL.classList.add("stage-failed");
    var msg=STAGE_EL.querySelector(".stage-msg");
    if(msg) msg.textContent="3D 탁자를 표시할 수 없어 2D 보드로 전환했습니다. 아래 공개장에서 구슬·카드·덱을 눌러 행동하세요.";
  }
  if(ROOT_EL) ROOT_EL.classList.add("no3d");
  document.body.classList.remove("in-game"); /* 2D 폴백은 스크롤해서 본다 */
}
function stageReady(){
  STAGE_FAILED=false;
  if(STAGE_EL){
    STAGE_EL.classList.remove("stage-failed");
    var msg=STAGE_EL.querySelector(".stage-msg");
    if(msg) msg.remove();
  }
  if(ROOT_EL) ROOT_EL.classList.remove("no3d");
  document.body.classList.add("in-game");
  syncStage3D();
}
function onTap3D(tap){
  if(!tap) return;
  var sel=null;
  if(tap.act==="marble") sel='.energyrow .marble[data-idx="'+tap.idx+'"]';
  else if(tap.act==="deck") sel='[data-act="deck"][data-level="'+tap.level+'"]';
  else if(tap.act==="displayCard") sel='[data-act="displayCard"][data-level="'+tap.level+'"][data-idx="'+tap.idx+'"]';
  else if(tap.act==="archiveCard") sel='[data-act="archiveCard"][data-idx="'+tap.idx+'"]';
  else if(tap.act==="trigger") sel='[data-act="trigger"][data-id="'+tap.id+'"]';
  else if(tap.act==="cardDetail") sel='[data-act="cardDetail"][data-owner="'+tap.owner+'"][data-id="'+tap.id+'"]';
  var el=sel&&document.querySelector(sel);
  if(el) el.click();
}

/* ---------- 외부 인터페이스 ---------- */
export function initGame(rootEl, callbacks){
  ROOT_EL = rootEl;
  document.body.classList.add("in-game");
  CALLBACKS = callbacks;
  document.addEventListener("click", onClick);
  document.addEventListener("click", onView3DClick);
  if(!STAGE_EL){
    STAGE_EL=document.createElement("div");
    STAGE_EL.id="stage3d"; STAGE_EL.setAttribute("aria-label","3D 게임 탁자");
    STAGE_EL.innerHTML='<div class="stage-msg" role="status">3D 탁자를 불러오는 중입니다…</div>';
    rootEl.parentNode.insertBefore(STAGE_EL, rootEl);
    STAGE_FAILED=false;
    try{
      init3D(STAGE_EL, onTap3D, {
        onReady: stageReady,
        onFail: stageFailed,
        onRestore: stageReady,
      });
    }catch(e){
      /* WebGL 자체를 못 만드는 기기: 게임 화면 전체가 사라지지 않게 2D로 간다 */
      try{ destroy3D(); }catch(_e){}
      stageFailed();
    }
  }
  syncStage3D();
}
function onView3DClick(ev){
  var el=ev.target.closest&&ev.target.closest("[data-view3d]");
  if(el) goView3D(el.getAttribute("data-view3d"));
}
export function destroyGame(){
  document.body.classList.remove("in-game");
  document.removeEventListener("click", onClick);
  document.removeEventListener("click", onView3DClick);
  destroy3D();
  if(STAGE_EL&&STAGE_EL.parentNode) STAGE_EL.parentNode.removeChild(STAGE_EL);
  STAGE_EL=null; STAGE_FAILED=false;
  if(ROOT_EL) ROOT_EL.classList.remove("no3d");
  skipReplay();
  G = null;
  if(ROOT_EL) ROOT_EL.innerHTML = "";
  ROOT_EL = null;
}
export { applyGameUpdate };
export function helpHtml(){ return rulesHTML(); }
export function energyIconHtml(color){
  return '<span class="marble ' + color + '">' + ENERGY_ICON[color] + "</span>";
}
