"use strict";
/* ============================================================
   예산잇다 · 시제품 v3 (에듀잇 Edu-it 팀)
   core.js — 상수, 가상 시드 데이터, 추천·견적 계산 규칙, 공통 함수
   ※ 화면의 학교·업체·프로그램·신청은 모두 가상 예시입니다.
   ============================================================ */
const APP_VERSION = 5;  // 데이터 구조·예시가 바뀌면 올립니다(올리면 저장된 시연 데이터가 한 번 초기화됨)
const SEED_TIME = "2026-11-02T09:00:00.000Z";
const REGIONS = ["동부","서부","남부","북부","중부","강동송파","강서양천","강남서초","동작관악","성동광진","성북강북"];
const TOPICS = ["미래교육(AI·코딩)","미디어·디지털 리터러시","생태·환경","문화예술","진로","심리정서·인성"];
const KINDS = ["업체 프로그램형","강사 초청형"];
const LEVELS = [["초","초등학교"],["중","중학교"],["고","고등학교"]];
const WEEKDAYS = ["월","화","수","목","금"];
const DAY_NAMES = ["일","월","화","수","목","금","토"];
const PERIODS = [1,2,3,4,5,6,7];
const PERIOD_START = {1:"0900",2:"0955",3:"1050",4:"1145",5:"1330",6:"1425",7:"1520"}; // 캘린더 내보내기용(학교 일과에 맞게 조정)
const PERIOD_MIN = 45;
const DEMO_PW = { school: "1111", vendor: "2222", admin: "3333" };
const FEE_RATE = 0.05;          // 계약 수수료 기본 5% (정책서·사업계획서) — 추천 순위와 무관
/* 수수료 요율표: 첫 계약 5%, 같은 학교와 재계약은 할인 (직거래 이탈 방지). 구독(지역 수요 리포트)과는 별개 */
const FEE_RATES = { first: 0.05, repeat: 0.025 };
const CERTIFIED_MIN = 1;        // 예산잇다에서 수업을 완료한 계약이 이 건수 이상이면 '인증 업체'
const QUOTE_VALID_DAYS = 7;     // 견적·일정 유효기간 기본값 (사업계획서 피드백 ③)
const OVERDUE_HOURS = 24;       // 업체 미응답 판단 기준(관리자 화면)
const RETENTION_DAYS = 30;
const MAX_LOGIN_FAIL = 5;       // 정책서: 5회 실패 시 일시 잠금
const LOCK_SECONDS = 30;

const APP_STATUS = {
  "신청": { label: "견적 대기", tone: "amber", step: 1 },
  "견적": { label: "견적 도착", tone: "amber", step: 1 },
  "조율": { label: "재견적 요청", tone: "amber", step: 1 },
  "합의": { label: "견적 합의 · 시간표·서류", tone: "blue", step: 2 },
  "확정": { label: "계약·수업 확정", tone: "blue", step: 3 },
  "진행": { label: "수업 중", tone: "blue", step: 4 },
  "완료": { label: "완료", tone: "green", step: 6 },
  "거절": { label: "업체 거절", tone: "red", step: -1 },
  "취소": { label: "취소", tone: "red", step: -1 },
  "만료": { label: "기한 만료 종료", tone: "gray", step: -1 }
};
const STEPS = ["신청","견적 협의","시간표·서류","계약·수업 확정","수업","완료"];
const PRE_AGREE = ["신청","견적","조율"];
const CLOSED = ["완료","거절","취소","만료"];
const CONTRACTED = ["확정","진행","완료"];

/* 서류 카드 — 정책서 기준: 주민등록번호·통장 사본은 플랫폼에 올리지 않음,
   성범죄 경력 조회는 "조회 여부"만 표시(결과 문서 저장 안 함) */
const DOC_DEFS = {
  bizcert:  { owner: "school", mode: "file",    label: "학교 사업자등록증(고유번호증)", level: "일반", desc: "업체의 세금계산서·영수증 발행에 사용합니다." },
  crime:    { owner: "school", mode: "check",   label: "강사 성범죄 경력 조회", level: "민감", desc: "학교가 강사 동의를 받아 조회한 뒤 ‘조회 완료’만 표시합니다. 조회 결과 문서는 저장하지 않습니다." },
  card:     { owner: "vendor", mode: "file",    label: "강사카드(학력·경력)", level: "민감", template: "card", desc: "강사 이력 확인용. 양식을 내려받아 쓸 수 있습니다." },
  consent:  { owner: "vendor", mode: "file",    label: "개인정보 수집·이용 동의서", level: "민감", template: "consent", desc: "강사 본인이 서명한 동의서. 양식을 내려받아 쓸 수 있습니다." },
  payinfo:  { owner: "vendor", mode: "offline", label: "강사료 지급 서류(통장 사본·주민등록번호 등)", level: "고유식별", desc: "플랫폼에 올리지 않습니다. 학교 행정실 안내대로 공문·업무메일로 직접 제출하고, 여기에는 ‘제출 완료’만 표시합니다." },
  material: { owner: "vendor", mode: "file",    label: "강의자료(수업 계획안·활동지)", level: "일반", desc: "수업 계획안·활동지·PPT 등." }
};
const INSTRUCTOR_DOCS = [["card","vendor"],["consent","vendor"],["payinfo","vendor"],["crime","school"]];

/* ---------- 비밀번호 해시(시연용 SHA-256, 순수 JS) ---------- */
const SHA_K = [], SHA_H = [];
(function () { let n = 2, c = 0; const prime = x => { for (let i = 2; i * i <= x; i++) if (x % i === 0) return false; return true; }; while (c < 64) { if (prime(n)) { if (c < 8) SHA_H.push((Math.pow(n, 1 / 2) % 1) * 4294967296 | 0); SHA_K.push((Math.pow(n, 1 / 3) % 1) * 4294967296 | 0); c++; } n++; } })();
function sha256(str) {
  const b = new TextEncoder().encode(str), l = b.length, total = ((l + 9 + 63) >> 6) << 4, words = new Array(total).fill(0);
  for (let i = 0; i < l; i++) words[i >> 2] |= b[i] << ((3 - i % 4) * 8);
  words[l >> 2] |= 0x80 << ((3 - l % 4) * 8);
  words[total - 1] = l * 8;
  const ror = (x, n) => (x >>> n) | (x << (32 - n));
  let hh = SHA_H.slice(); const w = new Array(64);
  for (let j = 0; j < total; j += 16) {
    for (let i = 0; i < 16; i++) w[i] = words[j + i] | 0;
    for (let i = 16; i < 64; i++) { const a = w[i - 15], d = w[i - 2]; w[i] = (w[i - 16] + (ror(a, 7) ^ ror(a, 18) ^ (a >>> 3)) + w[i - 7] + (ror(d, 17) ^ ror(d, 19) ^ (d >>> 10))) | 0; }
    let [A, B, C, D, E, F, G, H] = hh;
    for (let i = 0; i < 64; i++) { const t1 = (H + (ror(E, 6) ^ ror(E, 11) ^ ror(E, 25)) + ((E & F) ^ (~E & G)) + SHA_K[i] + w[i]) | 0; const t2 = ((ror(A, 2) ^ ror(A, 13) ^ ror(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) | 0; H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0; }
    hh = [hh[0] + A | 0, hh[1] + B | 0, hh[2] + C | 0, hh[3] + D | 0, hh[4] + E | 0, hh[5] + F | 0, hh[6] + G | 0, hh[7] + H | 0];
  }
  return hh.map(x => (x >>> 0).toString(16).padStart(8, "0")).join("");
}
const hashPw = (accountId, pw) => sha256("yesanitda:" + accountId + ":" + String(pw));

/* ---------- 공통 함수 ---------- */
const $ = s => document.querySelector(s);
const money = a => new Intl.NumberFormat("ko-KR").format(Math.round(Number(a) || 0)) + "원";
const h = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const stamp = () => new Date().toISOString();
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clone = v => JSON.parse(JSON.stringify(v));
const fmtDT = v => v ? new Date(v).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-";
const fmtD = v => v ? new Date(v).toLocaleDateString("ko-KR") : "-";
const isoDate = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
const addDays = (n, from) => { const d = from ? new Date(from + "T00:00:00") : new Date(); d.setDate(d.getDate() + n); return isoDate(d); };
const dateLabel = v => { if (!v) return "미정"; const d = new Date(v + "T00:00:00"); if (isNaN(d)) return h(v); return (d.getMonth() + 1) + "/" + d.getDate() + "(" + DAY_NAMES[d.getDay()] + ")"; };
const dayOf = v => { if (!v) return ""; const d = new Date(v + "T00:00:00"); return isNaN(d) ? "" : DAY_NAMES[d.getDay()]; };
const fileSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(n / 1024)) + "KB";
const hoursSince = v => v ? (Date.now() - new Date(v).getTime()) / 36e5 : 0;
function formatGrade(v) { v = Number(v); return v <= 6 ? "초" + v : v <= 9 ? "중" + (v - 6) : "고" + (v - 9); }
function daysUntil(dateStr) { if (!dateStr) return null; const t = new Date(isoDate(new Date()) + "T00:00:00"), d = new Date(dateStr + "T00:00:00"); return Math.round((d - t) / 864e5); }
function optionList(list, sel) { return list.map(o => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<option value="' + h(v) + '" ' + (String(sel) === String(v) ? "selected" : "") + '>' + h(l) + '</option>'; }).join(""); }
function checkGroup(name, options, selected) { return '<div class="checks-inline">' + options.map(o => '<label><input type="checkbox" name="' + name + '" value="' + h(o) + '" ' + ((selected || []).map(String).includes(String(o)) ? "checked" : "") + '>' + h(o) + (typeof o === "number" ? "교시" : "") + '</label>').join("") + '</div>'; }
function checkedValues(root, name) { return Array.from(root.querySelectorAll('input[name="' + name + '"]:checked')).map(i => i.value); }
const sideLabel = v => v === "school" ? "학교" : v === "vendor" ? "업체" : v === "admin" ? "운영팀" : "시스템";
const other = v => v === "school" ? "vendor" : "school";

/* ---------- 가상 시드 데이터 ---------- */
function seedSchools() {
  return [
    ["s01", "한빛초등학교(시연)", "동부", "초", "김한빛"],
    ["s02", "새봄중학교(시연)", "동작관악", "중", "이새봄"],
    ["s03", "푸른고등학교(시연)", "강서양천", "고", "박푸른"]
  ].map(r => ({ id: r[0], name: r[1], region: r[2], level: r[3], contactName: r[4], contactPhone: "02-000-00" + r[0].slice(1), pw: hashPw(r[0], DEMO_PW.school), status: "정상", statusReason: "", createdAt: SEED_TIME, lastLoginAt: "" }));
}
function seedVendors() {
  return [
    ["v01", "다온 디지털배움 연구소", "승인", ["동부","북부","성북강북"], 6, "초등 AI·코딩 수업을 운영하는 가상 교육업체"],
    ["v02", "코드숲 메이커교육", "승인", ["동부","중부","강동송파"], 8, "로봇·메이커 기반 프로젝트 수업을 운영하는 가상 교육업체"],
    ["v03", "그린클래스 생태교육", "승인", ["남부","강서양천","동작관악"], 5, "학교 주변 생태와 지속가능성을 다루는 가상 교육업체"],
    ["v04", "마을탐험 교육연구소", "승인", ["강동송파","동부","성동광진"], 4, "지역 자원과 진로 탐색을 연결하는 가상 교육업체"],
    ["v05", "예술과 놀이 연구소", "승인", ["서부","강서양천","중부","동부"], 7, "미술·놀이·악기 협력 활동을 운영하는 가상 교육업체"],
    ["v06", "마음열기 교육팀", "승인", ["남부","동작관악","강남서초"], 3, "관계·정서·의사소통 수업을 운영하는 가상 교육업체"],
    ["v07", "새싹 AI 프로젝트", "대기", ["강남서초","강동송파"], 2, "관리자 승인을 기다리는 가상 교육업체"],
    ["v08", "내일설계 진로연구소", "승인", ["동작관악","남부","강서양천"], 9, "중·고등학교 전환기 진로 수업을 운영하는 가상 교육업체"]
  ].map((r, i) => ({ id: r[0], name: r[1], status: r[2], regions: r[3], years: r[4], summary: r[5], bizNo: "000-00-0000" + (i + 1), ceo: "가상대표" + (i + 1), manager: "담당자 " + String.fromCharCode(65 + i), phone: "02-111-000" + (i + 1), pw: hashPw(r[0], DEMO_PW.vendor), statusReason: "", createdAt: SEED_TIME, approvedAt: r[2] === "승인" ? SEED_TIME : "", lastLoginAt: "" }));
}
function P(id, vendorId, title, topic, gMin, gMax, cap, sessions, fee, mType, mFee, mUnit, regions, days, summary, status, kind) {
  return { id, vendorId, title, kind: kind || "업체 프로그램형", topic, gradeMin: gMin, gradeMax: gMax, capacity: cap, sessions, instructorFee: fee, materialType: mType, materialFee: mFee, materialUnit: mUnit, regions, days, summary, status: status || "승인", rejectReason: "", hidden: false, hideReason: "", createdAt: SEED_TIME, submittedAt: SEED_TIME, reviewedAt: status === "대기" ? "" : SEED_TIME };
}
function seedPrograms() {
  return [
    P("p01","v01","AI로 만드는 우리 반 이야기","미래교육(AI·코딩)",3,6,30,4,65000,"재료비",3000,"인당",["동부","북부","성북강북"],["화","수","목"],"생성형 AI의 기본 원리를 배우고 학급 주제의 디지털 결과물을 만듭니다."),
    P("p02","v01","디지털 시민성 탐험대","미디어·디지털 리터러시",4,6,30,3,60000,"재료비",1000,"인당",["동부","북부"],["월","수","금"],"온라인 정보 확인과 안전한 디지털 소통을 사례 활동으로 연습합니다."),
    P("p03","v02","스마트 로봇 미션 챌린지","미래교육(AI·코딩)",4,6,24,4,70000,"렌털비",30000,"그룹당",["동부","중부","강동송파"],["월","화","목"],"센서와 순차 명령을 이용해 팀별 로봇 미션을 해결합니다."),
    P("p04","v02","코딩으로 움직이는 교실","미래교육(AI·코딩)",1,6,20,4,50000,"렌털비",20000,"그룹당",["동부","중부","강동송파"],["화","수","금"],"블록 코딩으로 움직임과 조건을 설계하는 기초 프로젝트입니다."),
    P("p05","v03","생태 업사이클링 탐험","생태·환경",3,6,30,2,45000,"재료비",4000,"인당",["남부","강서양천","동작관악"],["월","수","목"],"생활 속 자원 순환을 살펴보고 재사용 작품을 만듭니다."),
    P("p06","v03","학교 숲 작은 생태조사","생태·환경",3,9,25,3,55000,"렌털비",15000,"그룹당",["남부","강서양천"],["화","수","금"],"관찰 기록과 질문 만들기를 통해 학교 주변 생태를 탐색합니다."),
    P("p07","v04","우리 동네 진로 인터뷰","진로",5,9,30,2,75000,"없음",0,"인당",["강동송파","동부","성동광진"],["월","화","목"],"지역의 일과 직업을 조사하고 질문·인터뷰 활동을 진행합니다."),
    P("p08","v04","마을 문제 해결 프로젝트","진로",4,9,28,4,65000,"재료비",1500,"인당",["강동송파","성동광진"],["수","목","금"],"학생이 발견한 생활 속 문제를 팀별 해결 아이디어로 구체화합니다."),
    P("p09","v05","협력 보드게임 메이커","문화예술",3,6,28,4,50000,"재료비",5000,"인당",["서부","강서양천","중부"],["월","수","금"],"놀이 규칙을 분석하고 팀별 보드게임을 기획·제작합니다."),
    P("p10","v05","그림으로 읽는 감정 이야기","심리정서·인성",2,6,25,3,55000,"재료비",2000,"인당",["서부","강서양천"],["화","목","금"],"그림책과 표현 활동을 통해 감정 어휘와 경청을 연습합니다."),
    P("p11","v06","마음 온도와 대화 연습","심리정서·인성",3,6,25,4,65000,"없음",0,"인당",["남부","동작관악","강남서초"],["월","화","수"],"감정 알아차리기와 또래 간 대화 전략을 연습하는 수업입니다."),
    P("p12","v07","AI와 함께하는 상상 실험실","미래교육(AI·코딩)",3,6,24,3,80000,"렌털비",40000,"그룹당",["강남서초","강동송파"],["화","목"],"AI 활용 아이디어를 설계하는 가상 프로그램입니다.","대기"),
    P("p13","v01","AI 윤리 토론 교실","미래교육(AI·코딩)",5,9,30,2,60000,"재료비",1000,"인당",["동부","북부"],["화","목"],"AI가 만든 결과물의 공정성과 책임을 토론으로 탐구합니다.","대기"),
    P("p14","v08","전환기 진로 설계 워크숍","진로",7,10,30,4,80000,"없음",0,"인당",["동작관악","남부","강서양천"],["월","수","금"],"중3·고1 전환기에 맞춰 흥미 탐색 → 학과·직업 조사 → 진로 계획서 작성까지 4차시로 운영합니다."),
    P("p15","v08","고교학점제 과목 선택 코칭","진로",9,10,30,2,70000,"재료비",2000,"인당",["동작관악","남부"],["화","목"],"고교학점제 과목 구조를 이해하고 나에게 맞는 과목 선택 시나리오를 만듭니다."),
    P("p16","v05","1인1악기 코티칭 강사 파견","문화예술",1,6,30,8,35000,"없음",0,"인당",["동부","서부","중부"],["월","화","수","목","금"],"음악 수업에 악기 강사 1인이 들어가 담임교사와 함께 가르치는 강사 초청형 사업입니다. (2026 강사비 35,000원/시간 기준)",null,"강사 초청형")
  ];
}

/* ---------- 신청 단계 계산 ---------- */
/* 인원: 학생 수 = 대상 학년 '전체' 인원, 학급당 인원은 자동 계산 */
function planFor(program, req) {
  const students = Math.max(1, Number(req.students) || 1), classes = Math.max(1, Number(req.classes) || 1);
  const perClass = Math.ceil(students / classes);
  const mode = req.mode === "joint" ? "joint" : "class";
  const headcount = mode === "class" ? perClass : students; // 1회 수업에 함께 듣는 인원
  const cap = Math.max(1, Number(program.capacity) || 1);
  const capacityFit = headcount <= cap;
  const groups = mode === "class" ? classes * Math.ceil(perClass / cap) : Math.ceil(students / cap);
  const sessions = Math.max(1, Number(req.sessions) || Number(program.sessions) || 1);
  const instructor = Number(program.instructorFee || 0) * sessions * groups;
  const qty = program.materialUnit === "그룹당" ? groups : program.materialUnit === "일괄" ? 1 : students;
  const material = program.materialType === "없음" ? 0 : Number(program.materialFee || 0) * qty;
  return { students, classes, perClass, mode, headcount, groups, sessions, instructor, material, materialQty: qty, total: instructor + material, capacityFit, cap };
}
function programBudget(req) { const b = Number(req.budget) || 0; return b > 0 ? Math.max(0, b - (Number(req.extraCost) || 0)) : 0; }
/* 추천 점수(공개 배점): 지역 20 · 주제 25 · 학년 15 · 인원 15 · 예산 20 · 요일 5 = 100 */
function scoreProgram(program, req) {
  const vendor = vendorById(program.vendorId), plan = planFor(program, req);
  const regionFit = program.regions.includes(req.region), topicFit = program.topic === req.topic;
  const gradeFit = req.grade >= program.gradeMin && req.grade <= program.gradeMax;
  const pb = programBudget(req), hasBudget = Number(req.budget) > 0;
  const budgetFit = !hasBudget || plan.total <= pb;
  const day = dayOf(req.date), dayFit = !day || program.days.includes(day);
  const parts = {
    region: regionFit ? 20 : 0,
    topic: topicFit ? 25 : 0,
    grade: gradeFit ? 15 : 0,
    capacity: plan.capacityFit ? 15 : 0,
    budget: !hasBudget ? 10 : budgetFit ? 20 : Math.min(19, Math.max(0, Math.round(20 * pb / Math.max(1, plan.total)))),
    schedule: dayFit ? 5 : 0
  };
  let score = Object.values(parts).reduce((a, b) => a + b, 0);
  if (!plan.capacityFit || !gradeFit) score = Math.min(score, 60); // 정원 초과·학년 밖은 높은 적합도로 보이지 않게
  const allFit = regionFit && topicFit && gradeFit && plan.capacityFit && budgetFit && dayFit;
  return { program, vendor, plan, score: Math.min(100, score), parts, gradeFit, regionFit, topicFit, dayFit, budgetFit, allFit, hasDate: !!req.date, capacityFit: plan.capacityFit };
}
function visiblePrograms() { return db.programs.filter(p => p.status === "승인" && !p.hidden && vendorById(p.vendorId).status === "승인"); }
function rankPrograms(req) { return visiblePrograms().map(p => scoreProgram(p, req)).sort((a, b) => b.score - a.score || a.plan.total - b.plan.total || a.program.title.localeCompare(b.program.title, "ko")); }
function materialLabel(p) { if (p.materialType === "없음") return "재료비·렌털비 없음"; return p.materialType + " " + money(p.materialFee) + " / " + p.materialUnit; }

/* ---------- 조회 ---------- */
const vendorById = id => db.vendors.find(v => v.id === id) || { id, name: "정보 없는 업체", status: "대기", regions: [] };
const schoolById = id => db.schools.find(s => s.id === id) || { id, name: "정보 없는 학교", region: "", level: "초" };
const programById = id => db.programs.find(p => p.id === id) || null;
const findApp = id => db.applications.find(a => a.id === id) || null;

/* ---------- 견적 ---------- */
function quoteTotals(q) {
  const instructorTotal = (Number(q.instructorUnit) || 0) * (Number(q.sessions) || 0) * (Number(q.groups) || 0);
  const qty = q.materialUnit === "그룹당" ? Number(q.groups) || 0 : q.materialUnit === "일괄" ? 1 : Number(q.students) || 0;
  const materialTotal = q.materialType === "없음" ? 0 : (Number(q.materialUnitPrice) || 0) * qty;
  const etc = Number(q.etcAmount) || 0;
  return { instructorTotal, materialQty: qty, materialTotal, etc, total: instructorTotal + materialTotal + etc };
}
function latestQuote(app) { for (let i = app.thread.length - 1; i >= 0; i--) if (app.thread[i].type === "quote") return app.thread[i]; return null; }
function agreedQuote(app) { return app.thread.find(t => t.id === app.agreedQuoteId) || null; }
function agreedTotal(app) { const q = agreedQuote(app); return q ? quoteTotals(q).total : 0; }
function displayAmount(app) { const q = agreedQuote(app) || latestQuote(app); if (q) return [quoteTotals(q).total, agreedQuote(app) ? "합의 금액" : "업체 견적"]; return [app.estimate.total, "예상 금액"]; }
/* 견적·일정 유효기간: 업체 일정 선점 방지 */
function quoteValidity(q) {
  if (!q || !q.validUntil) return { days: null, expired: false, label: "", tone: "" };
  const d = daysUntil(q.validUntil);
  if (d < 0) return { days: d, expired: true, label: "유효기간 만료(" + dateLabel(q.validUntil) + ")", tone: "bad" };
  if (d === 0) return { days: 0, expired: false, label: "오늘(" + dateLabel(q.validUntil) + ")까지 유효 · D-day", tone: "bad" };
  if (d === 1) return { days: 1, expired: false, label: "내일(" + dateLabel(q.validUntil) + ") 만료 · D-1", tone: "bad" };
  return { days: d, expired: false, label: dateLabel(q.validUntil) + "까지 유효 · D-" + d, tone: d <= 3 ? "warn" : "good" };
}
function groupLabels(app, groups) {
  if (app.mode === "class" && groups === app.classes) return Array.from({ length: groups }, (_, i) => (i + 1) + "반");
  if (app.mode === "class" && groups % app.classes === 0) { const per = groups / app.classes, out = []; for (let c = 1; c <= app.classes; c++) for (let k = 0; k < per; k++) out.push(c + "반-" + String.fromCharCode(65 + k)); return out; }
  return Array.from({ length: groups }, (_, i) => (i + 1) + "그룹");
}

/* ---------- 합의 이후 준비 상태 ---------- */
function slotOk(s) { return s.date && s.start && s.okSchool && s.okVendor; }
function needsMyOk(s, viewer) { return s.date && s.start && !(viewer === "school" ? s.okSchool : s.okVendor); }
function readiness(app) {
  const slots = (app.schedule && app.schedule.slots) || [];
  const docs = app.docs || [];
  const scheduleOk = slots.filter(slotOk).length;
  const docsOk = docs.filter(d => d.status === "확인").length;
  const hasInstructor = (app.instructors || []).length > 0;
  return { slotsTotal: slots.length, scheduleOk, docsTotal: docs.length, docsOk, hasInstructor, ready: slots.length > 0 && scheduleOk === slots.length && hasInstructor && docsOk === docs.length };
}
function seenAt(appId, role) { const s = (db.seen || []).find(x => x.id === role + "__" + appId); return s ? s.at : ""; }
function setSeen(appId, role, at) {
  db.seen = db.seen || [];
  const id = role + "__" + appId, s = db.seen.find(x => x.id === id);
  if (s) s.at = at || stamp(); else db.seen.push({ id: id, appId: appId, role: role, at: at || stamp(), createdAt: at || stamp() });
}
function unreadCount(app, viewer) {
  if (viewer === "admin") return 0;
  const seen = seenAt(app.id, viewer);
  return app.thread.filter(t => (t.by === other(viewer) || t.by === "admin") && t.at > seen).length;
}
/* 학교·업체가 마지막으로 움직인 시각(운영팀 안내는 제외) */
function lastPartyActivity(app) { const ev = (app.events || []).filter(e => e.actor === "school" || e.actor === "vendor"); return ev.length ? ev[ev.length - 1].at : app.createdAt; }
function nextAction(app, viewer) {
  const s = app.status;
  if (app.cancelRequest) return viewer === "admin" ? "취소 요청 중재 가능" : app.cancelRequest.by === viewer ? "상대의 취소 동의 대기" : "취소 요청 응답 필요";
  if (viewer === "admin") return adminFlags(app).map(f => f.label).join(" · ") || (APP_STATUS[s] ? APP_STATUS[s].label : s);
  if (s === "신청") return viewer === "school" ? "업체 견적을 기다리는 중" : "견적 보내기 또는 거절";
  if (s === "견적") { const v = quoteValidity(latestQuote(app)); if (v.expired) return viewer === "school" ? "견적 유효기간 만료 · 재견적 요청" : "유효기간 만료 · 재견적 필요"; return viewer === "school" ? "견적 확인: 수락 또는 수정 요청" : "학교 검토 대기"; }
  if (s === "조율") return viewer === "school" ? "업체 재견적 대기" : "수정 요청 확인 후 재견적";
  if (s === "합의") {
    const r = readiness(app), slots = app.schedule.slots;
    const myOk = slots.filter(x => needsMyOk(x, viewer)).length, empty = slots.filter(x => !x.date || !x.start).length;
    const mySubmit = app.docs.filter(d => d.owner === viewer && ["미제출","보완요청"].includes(d.status)).length;
    const myReview = app.docs.filter(d => d.owner !== viewer && d.status === "제출").length;
    const parts = [];
    if (empty) parts.push("시간 미정 " + empty + "칸");
    if (myOk) parts.push("시간표 확인 " + myOk + "건");
    if (viewer === "vendor" && !r.hasInstructor) parts.push("강사 등록");
    if (mySubmit) parts.push("서류 " + mySubmit + "건");
    if (myReview) parts.push("서류 확인 " + myReview + "건");
    if (!parts.length) return r.ready ? (viewer === "school" ? "모두 완료 · 계약·수업 확정 가능" : "학교의 확정 대기") : "상대 확인 대기";
    return parts.join(" · ");
  }
  if (s === "확정") return viewer === "vendor" ? "수업 시작 시 기록" : "수업 대기";
  if (s === "진행") return viewer === "school" ? "수업 종료 후 완료·후기" : "수업 진행 중";
  return "종료된 건";
}
/* 관리자가 처리해야 할 신청인지 표시 */
function adminFlags(app) {
  const f = [];
  if (app.cancelRequest) f.push({ key: "cancel", label: "취소 중재", tone: "bad" });
  if ((app.status === "신청" || app.status === "조율") && hoursSince(lastPartyActivity(app)) >= OVERDUE_HOURS) f.push({ key: "vendorLate", label: "업체 " + Math.floor(hoursSince(lastPartyActivity(app))) + "시간 미응답" + ((app.events || []).some(e => e.actor === "admin" && /응답 요청/.test(e.type)) ? " · 요청함" : ""), tone: "warn" });
  if (app.status === "견적") { const v = quoteValidity(latestQuote(app)); if (v.expired) f.push({ key: "expired", label: "견적 유효기간 만료", tone: "warn" }); else if (v.days != null && v.days <= 1) f.push({ key: "expiring", label: "견적 " + (v.days === 0 ? "오늘" : "내일") + " 만료", tone: "warn" }); }
  if (CONTRACTED.includes(app.status) && (!app.fee || app.fee.status === "청구 전")) f.push({ key: "fee", label: "수수료 청구 대기", tone: "blue" });
  return f;
}
/* 같은 학교와 이전에 예산잇다로 계약(확정 이상)한 적이 있으면 재계약 */
function isRepeatContract(app) { return db.applications.some(a => a.id !== app.id && a.schoolId === app.schoolId && a.vendorId === app.vendorId && CONTRACTED.includes(a.status) && String(a.createdAt) < String(app.createdAt)); }
function feeRate(app) {
  if (app.fee && app.fee.rate != null && app.fee.status && app.fee.status !== "청구 전") return app.fee.rate; // 청구한 뒤에는 요율 고정
  return isRepeatContract(app) ? FEE_RATES.repeat : FEE_RATES.first;
}
function feeRateLabel(app) { return pct(feeRate(app)) + " (" + (isRepeatContract(app) ? "같은 학교 재계약" : "첫 계약") + ")"; }
function pct(r) { return (Math.round(r * 1000) / 10) + "%"; }
function feeAmount(app) { if (app.fee && app.fee.amount && app.fee.status && app.fee.status !== "청구 전") return app.fee.amount; return Math.round(agreedTotal(app) * feeRate(app)); }
/* 업체 실적: 예산잇다에서 맺은 계약만 셈 (취소·직거래 건은 들어가지 않음) */
function vendorRecord(vendorId) {
  const apps = db.applications.filter(a => a.vendorId === vendorId);
  const contracted = apps.filter(a => CONTRACTED.includes(a.status)).length, done = apps.filter(a => a.status === "완료");
  const rated = done.filter(a => a.review && a.review.rating);
  const avg = rated.length ? Math.round(rated.reduce((n, a) => n + a.review.rating, 0) / rated.length * 10) / 10 : 0;
  return { contracted, done: done.length, reviews: rated.length, avg, certified: done.length >= CERTIFIED_MIN };
}
/* 연락처 공개는 계약·수업 확정 이후 */
function contactOpen(app) { return CONTRACTED.includes(app.status); }
/* 계약 확정 전 메시지의 연락처(전화·이메일·메신저 아이디·링크)를 가림 */
function maskContact(text) {
  let n = 0; const rep = (re, to) => { text = text.replace(re, () => { n++; return to; }); };
  rep(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, "[연락처 가림]");
  rep(/\b0\d{1,2}[-)\s.]?\d{3,4}[-\s.]?\d{4}\b/g, "[연락처 가림]");
  rep(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[이메일 가림]");
  rep(/(https?:\/\/)?(open\.kakao\.com|pf\.kakao\.com|band\.us|forms\.gle)\/\S*/gi, "[외부 링크 가림]");
  rep(/(?<![가-힣A-Za-z])(카톡|카카오톡|카카오|kakao|텔레그램|라인)(?![가-힣])\s*(아이디|id|ID)?\s*[:：]?\s*(?=[A-Za-z0-9_.-]*[A-Za-z])[A-Za-z0-9_.-]{3,}/gi, "[메신저 아이디 가림]"); // 단어 속 '라인'(온라인 등) 제외, 아이디는 영문 포함
  return { text, n };
}
function maskIfPreContract(app, text) { if (!text || contactOpen(app)) return { text: text, n: 0 }; return maskContact(text); }
