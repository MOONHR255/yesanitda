"use strict";
/* ============================================================
   project.js — 학교의 "내 사업"(목적사업 1건) 단위 기능
   사업계획서 흐름: ① 지침 업로드(S1) → ② 예산안 v1·업체 후보(S2·S3)
   → ③ 업체 선택·의견 → v2(S4) → ④ 예산안·선정 사유서 내려받기(S4)
   → ⑤ 일정 안내 선택·캘린더 등록(S5)
   + 업체 구독 기능: 지역 수요 리포트(익명 집계)
   원칙: AI 호출 없음(규칙으로 찾고 원문 문장을 함께 표시) · 교사 클릭으로만 확정·등록
   ============================================================ */

const GUIDE_KINDS = { total: "총액", period: "사업 기간", target: "대상", topic: "주제", allowed: "편성 가능 항목", ratio: "비율 제한", banned: "편성 불가", deadline: "일정·기한", deliverable: "제출물" };
const GUIDE_ORDER = ["total", "period", "target", "topic", "allowed", "ratio", "banned", "deadline", "deliverable"];
const BUDGET_CATS = ["강사비", "재료비·렌털비", "프로그램 외 비용", "기타"];
const NOTIFY_CHOICES = [7, 3, 1];
const PDFJS_BASE = "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/";
ui.openProject = ""; ui.projectTab = "guide"; ui.activeProject = ""; ui.budgetCompare = null;

const findProject = id => (db.projects || []).find(p => p.id === id) || null;
const myProjects = schoolId => (db.projects || []).filter(p => p.schoolId === schoolId).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
const projectApps = p => db.applications.filter(a => a.projectId === p.id);
function projLog(p, text) { p.log = p.log || []; p.log.push({ at: stamp(), by: actorName("school"), text: text }); p.updatedAt = stamp(); }
function guideItems(p, kind) { return ((p.guide && p.guide.items) || []).filter(i => !kind || i.kind === kind); }
function guideTotal(p) { const t = guideItems(p, "total").find(i => Number(i.num) > 0); return t ? Number(t.num) : 0; }

/* ============================================================
   S1. 지침 읽기 — 파일(PDF·HWPX·DOCX·TXT)·붙여넣기 → 문장 → 규칙 추출
   ============================================================ */
function maskPII(text) {
  let n = 0; const rep = (re, tag) => { text = text.replace(re, () => { n++; return tag; }); };
  rep(/\d{6}\s*-\s*[1-4]\d{6}/g, "[주민번호 가림]");
  rep(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, "[휴대폰 가림]");
  rep(/\b0\d{1,2}[-)\s.]\d{3,4}[-\s.]\d{4}\b/g, "[전화 가림]");
  rep(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[이메일 가림]");
  return { text: text, n: n };
}
function toSegments(text, where) {
  return String(text).replace(/\r/g, "").split("\n").map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean).map((s, i) => ({ text: s, where: (where ? where + " · " : "") + (i + 1) + "번째 줄" }));
}
let pdfjsPromise = null;
function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfjsPromise) pdfjsPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script"); s.src = PDFJS_BASE + "build/pdf.min.js";
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_BASE + "build/pdf.worker.min.js"; resolve(window.pdfjsLib); };
    s.onerror = () => { pdfjsPromise = null; reject(new Error("PDF 읽기 도구를 불러오지 못했습니다(인터넷 연결 확인).")); };
    document.head.appendChild(s);
  });
  return pdfjsPromise;
}
async function unzipText(buf, wanted) {
  const dv = new DataView(buf), dec = new TextDecoder(); let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("파일 구조를 읽을 수 없습니다.");
  const count = dv.getUint16(eocd + 10, true); let p = dv.getUint32(eocd + 16, true); const out = {};
  for (let k = 0; k < count; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen)); p += 46 + nlen + xlen + clen;
    if (!wanted.test(name)) continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true), data = new Uint8Array(buf, start, csize);
    let bytes = null;
    if (method === 0) bytes = data;
    else if (method === 8) bytes = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
    if (bytes) out[name] = dec.decode(bytes);
  }
  return out;
}
function xmlParagraphs(xml, pTag, tTag) {
  const decode = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, "&");
  const tRe = new RegExp("<" + tTag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tTag + ">", "g");
  return xml.split("</" + pTag + ">").map(chunk => { let m, s = ""; tRe.lastIndex = 0; while ((m = tRe.exec(chunk))) s += m[1]; return decode(s.replace(/<[^>]+>/g, "")); }).filter(x => x.trim());
}
async function readGuideFile(file) {
  const name = file.name.toLowerCase();
  if (/\.hwp$/.test(name)) throw new Error("구형 HWP는 아직 읽지 못합니다. 한글에서 ‘다른 이름으로 저장 → HWPX 또는 PDF’로 바꿔 올려 주세요.");
  if (/\.(txt|md|csv)$/.test(name)) return toSegments(await file.text(), "");
  if (/\.(hwpx|docx)$/.test(name)) {
    const hwpx = /\.hwpx$/.test(name);
    const files = await unzipText(await file.arrayBuffer(), hwpx ? /^Contents\/section\d+\.xml$/i : /^word\/document\.xml$/);
    const keys = Object.keys(files).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!keys.length) throw new Error("본문을 찾지 못했습니다.");
    return keys.flatMap((k, si) => xmlParagraphs(files[k], hwpx ? "hp:p" : "w:p", hwpx ? "hp:t" : "w:t").map((t, i) => ({ text: t.replace(/\s+/g, " ").trim(), where: (keys.length > 1 ? "구역 " + (si + 1) + " · " : "") + (i + 1) + "번째 문단" }))).filter(s => s.text);
  }
  if (/\.pdf$/.test(name)) {
    const lib = await loadPdfJs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), cMapUrl: PDFJS_BASE + "cmaps/", cMapPacked: true, standardFontDataUrl: PDFJS_BASE + "standard_fonts/" }).promise;
    const segs = [];
    for (let n = 1; n <= Math.min(pdf.numPages, 60); n++) {
      const tc = await (await pdf.getPage(n)).getTextContent(); let line = "", idx = 0;
      const push = () => { const t = line.replace(/\s+/g, " ").trim(); if (t) segs.push({ text: t, where: n + "쪽 · " + (++idx) + "번째 줄" }); line = ""; };
      tc.items.forEach(it => { line += it.str; if (it.hasEOL) push(); }); push();
    }
    if (!segs.length) throw new Error("PDF에서 글자를 찾지 못했습니다(스캔 이미지 PDF일 수 있습니다).");
    return segs;
  }
  throw new Error("PDF·HWPX·DOCX·TXT 파일만 읽을 수 있습니다.");
}

/* ---------- 규칙 추출 ---------- */
function guideYear(segs) { const m = segs.map(s => s.text).join(" ").match(/(20\d{2})\s*학년도|(20\d{2})\s*년도/); if (m) return Number(m[1] || m[2]); const d = new Date(); return d.getFullYear() + (d.getMonth() >= 9 ? 1 : 0); }
function parseWon(num, unit) { let n = Number(String(num).replace(/,/g, "")); if (/억/.test(unit)) n *= 1e8; else if (/천만/.test(unit)) n *= 1e7; else if (/백만/.test(unit)) n *= 1e6; else if (/만/.test(unit)) n *= 1e4; else if (/천/.test(unit)) n *= 1e3; return Math.round(n); }
function findDates(text, year) {
  const out = []; let rest = text;
  const full = /(20\d{2})\s*[.년\-\/]\s*(\d{1,2})\s*[.월\-\/]\s*(\d{1,2})\s*일?\.?/g; let m;
  while ((m = full.exec(text))) { out.push({ iso: m[1] + "-" + String(m[2]).padStart(2, "0") + "-" + String(m[3]).padStart(2, "0"), at: m.index }); }
  rest = text.replace(full, s => " ".repeat(s.length));
  const md = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/g;
  while ((m = md.exec(rest))) out.push({ iso: year + "-" + String(m[1]).padStart(2, "0") + "-" + String(m[2]).padStart(2, "0"), at: m.index });
  return out.filter(d => !isNaN(new Date(d.iso + "T00:00:00"))).sort((a, b) => a.at - b.at);
}
const DEADLINE_LABELS = [[/연수|설명회|워크숍|협의회/, "담당자 연수·설명회"], [/계획서/, "운영 계획서 제출"], [/중간|현황\s*보고/, "중간 점검"], [/집행\s*(마감|완료|기한)|정산\s*마감/, "예산 집행 마감"], [/결과\s*보고|정산서/, "결과 보고서·정산서 제출"], [/신청\s*(마감|기한|서)/, "사업 신청 마감"], [/교부|배정/, "예산 교부"]];
const TOPIC_WORDS = [[/진로|전환기|진학/, "진로"], [/미디어|리터러시|시민성/, "미디어·디지털 리터러시"], [/AI|인공지능|코딩|소프트웨어|SW|디지털\s*새싹/i, "미래교육(AI·코딩)"], [/생태|환경|탄소/, "생태·환경"], [/예술|문화|악기|음악|미술/, "문화예술"], [/인성|정서|심리|관계/, "심리정서·인성"]];
const BANNED_WORDS = ["업무추진비", "식비", "간식비", "다과", "자산 취득비", "자산 취득", "자산성 물품", "상품권", "시상금", "기념품"];
function ratioCat(item) { return /강사|인건비/.test(item) ? "강사비" : /재료|물품/.test(item) ? "재료비·렌털비" : /임차|입장|차량|버스/.test(item) ? "프로그램 외 비용" : "기타"; }
function cleanLabel(t) { return t.replace(/^[\s가-하]\.\s*|^\d+\.\s*|^[-·○●□■※]\s*/g, "").replace(/(20\d{2})\s*[.년\-\/]\s*\d{1,2}\s*[.월\-\/]\s*\d{1,2}\s*일?\.?/g, "").replace(/\(\s*[월화수목금토일]\s*\)/g, "").replace(/[:：]\s*$/, "").replace(/\s+/g, " ").trim().slice(0, 40); }
function extractGuide(segs, docName) {
  const items = [], year = guideYear(segs);
  const add = (kind, o, seg) => items.push(Object.assign({ id: uid("g"), kind: kind, status: "추출", ok: false, source: seg ? { text: seg.text.slice(0, 180), where: seg.where, doc: docName } : null }, o));
  segs.forEach(seg => {
    const t = seg.text, dates = findDates(t, year);
    // 총액
    if (/(지원\s*금액|지원액|교부\s*(금)?액|총\s*사업비|총\s*예산|사업비|배정\s*(금)?액|학교당)/.test(t)) {
      const m = t.match(/([\d,]+(?:\.\d+)?)\s*(억|천만|백만|만|천)?\s*원/);
      if (m && !items.some(i => i.kind === "total")) { const n = parseWon(m[1], m[2] || ""); if (n >= 10000) add("total", { label: "사업 총액", value: money(n), num: n }, seg); }
    }
    // 사업 기간
    if (/기간/.test(t) && dates.length >= 2 && /[~∼\-–]/.test(t)) { add("period", { label: "사업 기간", value: dateLabel(dates[0].iso) + " ~ " + dateLabel(dates[1].iso), start: dates[0].iso, end: dates[1].iso }, seg); return; }
    // 대상
    const g = t.match(/(초등학교|중학교|고등학교|초|중|고)\s*(\d)\s*학년/);
    if (g && /대상|학년/.test(t) && !items.some(i => i.kind === "target")) { const lv = g[1][0], n = Number(g[2]); add("target", { label: "지원 대상", value: g[0], grade: lv === "중" ? n + 6 : lv === "고" ? n + 9 : n }, seg); }
    // 주제
    if (/주제|사업명|운영 지침|지원사업/.test(t) && !items.some(i => i.kind === "topic")) { const w = TOPIC_WORDS.find(x => x[0].test(t)); if (w) add("topic", { label: "운영 주제", value: w[1] }, seg); }
    // 편성 가능 항목
    if (/(편성|집행|사용)\s*가능|지원\s*항목/.test(t) && /[:：]/.test(t)) {
      t.split(/[:：]/).slice(1).join(":").split(/[,，·\/]|및/).map(x => x.replace(/\s*등\s*$/, "").replace(/[.。]$/, "").trim()).filter(x => x && x.length <= 15).forEach(x => { if (!items.some(i => i.kind === "allowed" && i.value === x)) add("allowed", { label: "편성 가능", value: x }, seg); });
    }
    // 비율 제한
    const rre = /(강사비|강사\s*수당|인건비|재료비|물품\s*구입비|운영비|차량\s*임차료|임차료|입장료)[^.\n%]{0,30}?(\d{1,3})\s*%\s*(이내|이하|미만|까지|이상|초과)/g; let r;
    while ((r = rre.exec(t))) add("ratio", { label: r[1].replace(/\s/g, "") + " 비율", value: r[2] + "% " + r[3], cat: ratioCat(r[1]), pct: Number(r[2]), op: r[3] }, seg);
    // 편성 불가
    if (/(편성|집행|사용|지출)\s*(이\s*)?(불가|제외|금지)|불가\s*항목/.test(t)) BANNED_WORDS.forEach(w => { if (t.replace(/\s/g, "").includes(w.replace(/\s/g, "")) && !items.some(i => i.kind === "banned" && i.value.replace(/\s/g, "").includes(w.replace(/\s/g, "")))) add("banned", { label: "편성 불가", value: w }, seg); });
    // 일정·기한
    if (dates.length) {
      const lab = (DEADLINE_LABELS.find(x => x[0].test(t)) || [null, cleanLabel(t) || "일정"])[1];
      dates.slice(0, 2).forEach(d => { if (!items.some(i => i.kind === "deadline" && i.date === d.iso && i.label === lab)) add("deadline", { label: lab, value: dateLabel(d.iso), date: d.iso, due: /까지|마감|제출|기한/.test(t) }, seg); });
    }
    // 제출물
    if (/제출/.test(t)) {
      const dre = /(운영\s*계획서|결과\s*보고서|정산서|집행\s*내역(서)?|사진\s*자료|만족도\s*조사|강사\s*카드|계획서)/g; let dm;
      while ((dm = dre.exec(t))) { const v = dm[1].replace(/\s+/g, " "); if (v === "계획서" && /운영\s*계획서/.test(t)) continue; if (!items.some(i => i.kind === "deliverable" && i.value === v)) add("deliverable", { label: "제출물", value: v, date: dates[0] ? dates[0].iso : "" }, seg); }
    }
  });
  return items;
}
/* 자료에 없는 핵심 값은 만들지 않고 '확인 필요'로 표시 */
function ensureNeeded(items) {
  [["total", "사업 총액"], ["deadline", "결과 보고 기한"], ["ratio", "항목별 비율 제한"]].forEach(k => { if (!items.some(i => i.kind === k[0])) items.push({ id: uid("g"), kind: k[0], label: k[1], value: "", status: "확인 필요", ok: false, source: null }); });
  return items;
}
function exampleGuideText() {
  const d = new Date(), Y = d.getFullYear() + (d.getMonth() >= 9 ? 1 : 0);
  return [
    "○○교육지원청(가상) — " + Y + "학년도 중학교 진로 전환기 교육 지원사업 운영 지침(예시)",
    "※ 예산잇다 시연용 가상 지침입니다.",
    "1. 사업 개요",
    "가. 사업 기간: " + Y + ". 3. 2. ~ " + Y + ". 12. 10.",
    "나. 지원 대상: 관내 중학교 3학년(학교당 1개 학년)",
    "다. 지원 금액: 학교당 2,000,000원(목적사업비)",
    "라. 운영 주제: 진로 전환기 교육(진로 탐색·고교 진학 준비)",
    "2. 예산 편성 기준",
    "가. 편성 가능 항목: 강사비, 재료비, 체험처 입장료, 차량 임차료",
    "나. 강사비는 총액의 80% 이내로 편성한다.",
    "다. 재료비는 총액의 30% 이내로 편성한다.",
    "라. 업무추진비, 식비, 자산 취득비는 편성 불가",
    "3. 추진 일정",
    "가. 담당자 연수: " + Y + ". 3. 12. 14:00",
    "나. 운영 계획서 제출: " + Y + ". 4. 2.까지",
    "다. 중간 점검(운영 현황 보고): " + Y + ". 7. 9.까지",
    "라. 예산 집행 마감: " + Y + ". 11. 30.",
    "마. 결과 보고서 및 정산서 제출: " + Y + ". 12. 10.까지",
    "4. 제출 서류",
    "가. 운영 계획서(서식 1), 결과 보고서(서식 2), 정산서 및 집행 내역을 기한 내 제출",
    "나. 외부 강사 성범죄 경력 조회는 학교에서 실시하고 결과는 학교에서 보관",
    "5. 문의: 담당 장학사(가상) 02-000-0000, guide@example.kr"
  ].join("\n");
}
function applyGuideText(p, segs, docName, maskedCount) {
  p.guide = p.guide || { docs: [], items: [] };
  const found = extractGuide(segs, docName);
  // 같은 종류의 '확인 필요' 자리는 실제로 찾은 값으로 대체
  p.guide.items = p.guide.items.filter(i => !(i.status === "확인 필요" && !i.value && found.some(f => f.kind === i.kind)));
  found.forEach(f => { if (!p.guide.items.some(i => i.kind === f.kind && i.value === f.value && (i.date || "") === (f.date || ""))) p.guide.items.push(f); });
  ensureNeeded(p.guide.items);
  p.guide.docs.push({ name: docName, at: stamp(), lines: segs.length, found: found.length, masked: maskedCount });
  p.guide.confirmedAt = ""; // 새 문서가 들어오면 다시 확인
  // 지침의 주제·학년을 사업 조건에 반영(교사가 3단계에서 고칠 수 있음)
  const tg = found.find(i => i.kind === "target"), tp = found.find(i => i.kind === "topic");
  if (tg && tg.grade) p.cond.grade = tg.grade;
  if (tp) p.cond.topic = tp.value;
  if (!p.title || /^새 사업/.test(p.title)) { const first = segs.find(s => /지원사업|운영 지침|사업/.test(s.text)); if (first) p.title = cleanLabel(first.text.replace(/^.*?—\s*/, "")).replace(/\s*(운영\s*)?(지침|계획\s*\(안\)|계획|공문)\s*(\([^)]*\))?\s*$/, "").slice(0, 40) || p.title; }
  syncScheduleFromGuide(p);
  projLog(p, "지침 읽기: " + docName + " → 조건 " + found.length + "개 추출" + (maskedCount ? " (개인정보 패턴 " + maskedCount + "건 가림)" : ""));
  return found.length;
}
function segsFromText(text, where) { const m = maskPII(text); return { segs: toSegments(m.text, where), masked: m.n }; }
async function processGuideFiles(p, files) {
  let total = 0, masked = 0;
  for (const file of files) {
    showToast("‘" + file.name + "’ 읽는 중…");
    try {
      const raw = await readGuideFile(file); let n = 0;
      const segs = raw.map(s => { const m = maskPII(s.text); n += m.n; return { text: m.text, where: s.where }; });
      masked += n; total += applyGuideText(p, segs, file.name, n);
    } catch (err) { console.warn(err); showToast("‘" + file.name + "’: " + (err.message || err)); saveStore(); render(); return; }
  }
  saveStore(); render();
  showToast("조건 " + total + "개를 찾았습니다." + (masked ? " 개인정보 패턴 " + masked + "건은 가렸습니다." : "") + " 원문과 대조해 확인해 주세요.");
}

/* ============================================================
   S2. 예산안 — 규칙 검사(합계·비율·상한·편성 불가)
   ============================================================ */
function latestVersion(p) { const v = p.budget && p.budget.versions; return v && v.length ? v[v.length - 1] : null; }
function draftLines(p) { if (!p.budget) p.budget = { versions: [], draft: null }; if (!p.budget.draft) p.budget.draft = latestVersion(p) ? clone(latestVersion(p).lines) : []; return p.budget.draft; }
function linesTotal(lines) { return lines.reduce((n, l) => n + (Number(l.amount) || 0), 0); }
/* 산출 근거 → 금액 자동 계산
   예) "80,000원 × 4차시 × 5그룹" → 1,600,000 · "2,000원 × 125명 + 50,000원" → 300,000
   - 곱하기: × x X * ✕ / 더하기 + / 빼기 - / 나누기 ÷ (‘원/시간’처럼 / 뒤가 글자면 단위로 봄)
   - 200만원·3천원·2만 5천원·1.5만원, 10% 인식 · 괄호 안이 계산식이면 묶음, ‘(예상)’ 같은 메모는 무시
   - ‘=’ 뒤(이미 적어 둔 결과)는 무시 · 계산식이 아니면 금액을 바꾸지 않음 */
function calcBasis(text) {
  const src = String(text || "");
  if (!/\d/.test(src)) return { ok: false, empty: true };
  let s = src.split(/=|＝/)[0];
  s = s.replace(/[（(]([^()（）]*)[)）]/g, (m, inner) => /\d/.test(inner) && /[×xX*✕＊+＋\-－÷]/.test(inner) ? "(" + inner + ")" : " ");
  s = s.replace(/[×✕＊]/g, "*").replace(/[＋]/g, "+").replace(/[－−–]/g, "-").replace(/÷/g, "/");
  s = s.replace(/([\d가-힣%)])\s*[xX]\s*(?=[\d(])/g, "$1*");
  const MULT = { "억": 1e8, "천만": 1e7, "백만": 1e6, "만": 1e4, "천": 1e3 };
  const toks = []; let i = 0, hasOp = false, moneyLike = false;
  while (i < s.length) {
    const rest = s.slice(i), c = s[i];
    if (/\s|[:：,·]/.test(c)) { i++; continue; }
    const num = rest.match(/^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?/);
    if (num) {
      let v = Number((num[1] + (num[2] || "")).replace(/,/g, "")); i += num[0].length;
      let r2 = s.slice(i), m = r2.match(/^\s*(억|천만|백만|만|천)/), big = 0;
      if (m) { v *= MULT[m[1]]; big = MULT[m[1]]; i += m[0].length; moneyLike = true; r2 = s.slice(i); }
      const pc = r2.match(/^\s*%/); if (pc) { v /= 100; i += pc[0].length; r2 = s.slice(i); }
      const unit = r2.match(/^\s*([가-힣]+)/); if (unit) { if (/^원/.test(unit[1])) moneyLike = true; i += unit[0].length; }
      const prev = toks[toks.length - 1];
      // '2만 5천원'처럼 큰 단위 뒤에 작은 단위가 붙으면 합침
      if (prev && prev.t === "n" && prev.big && (!big || big < prev.big) && v < prev.big) { prev.v += v; prev.big = big; continue; }
      toks.push({ t: "n", v: v, big: big }); continue;
    }
    if (c === "/" && /^\/\s*[가-힣]/.test(rest)) { const w = rest.match(/^\/\s*[가-힣]+/); i += w[0].length; continue; } // '원/시간'
    if ("*/+-()".includes(c)) { toks.push({ t: c }); if (c !== "(" && c !== ")") hasOp = true; i++; continue; }
    if (/[가-힣A-Za-z]/.test(c)) { const w = rest.match(/^[가-힣A-Za-z]+/); i += w[0].length; continue; } // '강사비', '단가' 같은 말
    return { ok: false, reason: "알 수 없는 기호 ‘" + c + "’" };
  }
  if (!toks.some(t => t.t === "n")) return { ok: false, empty: true };
  if (!hasOp && !moneyLike) return { ok: false, reason: "단가 × 수량 형태가 아님" };
  let k = 0;
  const peek = () => toks[k], take = () => toks[k++];
  function factor() { const t = take(); if (!t) throw 0; if (t.t === "n") return t.v; if (t.t === "(") { const v = expr(); if (!peek() || take().t !== ")") throw 0; return v; } if (t.t === "-") return -factor(); throw 0; }
  function term() { let v = factor(); while (peek() && (peek().t === "*" || peek().t === "/")) { const op = take().t, r = factor(); if (op === "/" && !r) throw 0; v = op === "*" ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() && (peek().t === "+" || peek().t === "-")) { const op = take().t, r = term(); v = op === "+" ? v + r : v - r; } return v; }
  try { const v = expr(); if (k !== toks.length || !isFinite(v) || v < 0) return { ok: false, reason: "계산식을 끝까지 읽지 못함" }; return { ok: true, value: Math.round(v) }; }
  catch (e) { return { ok: false, reason: "계산식을 끝까지 읽지 못함" }; }
}
function basisHint(l) {
  const r = calcBasis(l.basis);
  if (r.empty) return '<span class="bcalc" id="bcalc-' + l.id + '"></span>';
  if (!r.ok) return '<span class="bcalc muted" id="bcalc-' + l.id + '">계산식으로 읽지 못해 금액은 그대로 둡니다 (예: 80,000원 × 4차시 × 5그룹)</span>';
  if (r.value === (Number(l.amount) || 0)) return '<span class="bcalc ok" id="bcalc-' + l.id + '">= ' + money(r.value) + ' 자동 계산</span>';
  return '<span class="bcalc warn" id="bcalc-' + l.id + '">근거로 계산하면 ' + money(r.value) + ' · 금액과 다름 <button class="link-btn" data-action="budget-apply-basis" data-proj="__P__" data-id="' + l.id + '">금액에 반영</button></span>';
}
function sameLines(a, b) { return JSON.stringify((a || []).map(l => [l.cat, l.label, Number(l.amount) || 0, l.basis || ""])) === JSON.stringify((b || []).map(l => [l.cat, l.label, Number(l.amount) || 0, l.basis || ""])); }
function wordHit(label, list) { const toks = String(label).split(/[\s·,()\/]+/).filter(w => w.length >= 2); return list.some(a => toks.some(w => a.includes(w) || w.includes(a.replace(/\s/g, "")))); }
function budgetChecks(p, lines) {
  const out = [], total = linesTotal(lines), cap = guideTotal(p), base = cap || total;
  if (!lines.length) return [{ level: "warn", text: "예산 행이 없습니다." }];
  if (cap) out.push(total > cap ? { level: "error", text: "총액 초과: 합계 " + money(total) + " > 지침 총액 " + money(cap) + " (+" + money(total - cap) + ")", source: (guideItems(p, "total")[0] || {}).source } : { level: "ok", text: "총액 안: 합계 " + money(total) + " / " + money(cap) + " (잔액 " + money(cap - total) + ")", source: (guideItems(p, "total")[0] || {}).source });
  else out.push({ level: "warn", text: "지침 총액이 없어 상한을 검사하지 못했습니다(1단계에서 ‘사업 총액’ 확인 필요)." });
  guideItems(p, "ratio").filter(r => r.pct).forEach(r => {
    const sum = linesTotal(lines.filter(l => l.cat === r.cat)), pct = base ? sum / base * 100 : 0;
    const over = /이상/.test(r.op) ? pct < r.pct : /미만/.test(r.op) ? pct >= r.pct : /초과/.test(r.op) ? false : pct > r.pct + 1e-9;
    out.push({ level: over ? "error" : "ok", text: r.cat + " " + money(sum) + " = 총액의 " + pct.toFixed(1) + "% (기준 " + r.value + ")", source: r.source });
  });
  const banned = guideItems(p, "banned").map(b => b.value);
  lines.forEach(l => { const hit = banned.find(b => String(l.label).replace(/\s/g, "").includes((b.replace(/\s/g, "").length > 3 ? b.replace(/\s/g, "").replace(/비$/, "") : b.replace(/\s/g, "")))); if (hit) out.push({ level: "error", text: "편성 불가 항목: ‘" + l.label + "’ (" + hit + ")", source: (guideItems(p, "banned").find(b => b.value === hit) || {}).source }); });
  const allowed = guideItems(p, "allowed").map(a => a.value);
  if (allowed.length) lines.forEach(l => { if (!wordHit(l.label, allowed) && !wordHit(l.cat, allowed)) out.push({ level: "warn", text: "‘" + l.label + "’은(는) 편성 가능 항목 목록에 없습니다 — 지침 확인 필요" }); });
  lines.forEach(l => { if (!(Number(l.amount) > 0)) out.push({ level: "warn", text: "‘" + (l.label || l.cat) + "’ 금액이 0원입니다." }); });
  return out;
}
function linesFromQuote(q, app) {
  const t = quoteTotals(q), out = [];
  out.push({ id: uid("b"), cat: "강사비", label: "강사비(" + app.vendorName + ")", amount: t.instructorTotal, basis: money(q.instructorUnit) + " × " + q.sessions + "차시 × " + q.groups + "그룹" });
  if (q.materialType !== "없음") out.push({ id: uid("b"), cat: "재료비·렌털비", label: q.materialType, amount: t.materialTotal, basis: money(q.materialUnitPrice) + " × " + t.materialQty + (q.materialUnit === "인당" ? "명" : q.materialUnit === "그룹당" ? "그룹" : "식") });
  if (t.etc) out.push({ id: uid("b"), cat: "기타", label: q.etcLabel || "기타", amount: t.etc, basis: "업체 견적" });
  return out;
}
function linesFromPlan(r) {
  const p = r.program, e = r.plan, out = [{ id: uid("b"), cat: "강사비", label: "강사비(" + r.vendor.name + ")", amount: e.instructor, basis: money(p.instructorFee) + " × " + e.sessions + "차시 × " + e.groups + "그룹 (예상)" }];
  if (p.materialType !== "없음") out.push({ id: uid("b"), cat: "재료비·렌털비", label: p.materialType, amount: e.material, basis: money(p.materialFee) + " × " + e.materialQty + (p.materialUnit === "인당" ? "명" : p.materialUnit === "그룹당" ? "그룹" : "식") + " (예상)" });
  return out;
}
function projectQuery(p) {
  const c = p.cond || {}, outside = linesTotal(draftLines(p).filter(l => l.cat === "프로그램 외 비용"));
  return { region: c.region, grade: Number(c.grade) || 4, students: Number(c.students) || 100, classes: Number(c.classes) || 4, mode: c.mode || "class", topic: c.topic || TOPICS[0], budget: guideTotal(p) || 0, extraCost: outside, sessions: "", date: "" };
}
function editRate(p) {
  const v = p.budget && p.budget.versions; if (!v || v.length < 2) return null;
  const first = v[0].lines, last = v[v.length - 1].lines, key = l => l.cat + "|" + l.label;
  const keys = new Set(first.map(key).concat(last.map(key)));
  let changed = 0; keys.forEach(k => { const a = first.find(l => key(l) === k), b = last.find(l => key(l) === k); if (!a || !b || Number(a.amount) !== Number(b.amount)) changed++; });
  return { changed: changed, total: keys.size, rate: keys.size ? Math.round(changed / keys.size * 100) : 0 };
}

/* ============================================================
   S5. 일정 — 지침의 기한 + 직접 추가 + (선택) 확정 수업 일정
   ============================================================ */
function syncScheduleFromGuide(p) {
  p.schedule = p.schedule || { optIn: null, offsets: [7, 1], off: {}, custom: [], includeClasses: false };
}
function scheduleItems(p) {
  syncScheduleFromGuide(p);
  const items = guideItems(p, "deadline").filter(i => i.date).map(i => ({ id: i.id, label: i.label, date: i.date, kind: "지침", source: i.source }));
  (p.schedule.custom || []).forEach(c => items.push({ id: c.id, label: c.label, date: c.date, kind: "직접 추가" }));
  if (p.schedule.includeClasses) projectApps(p).forEach(a => ((a.schedule && a.schedule.slots) || []).filter(slotOk).forEach(s => items.push({ id: "c_" + s.id, label: a.programTitle + " · " + s.group + " " + s.session + "차시 (" + s.start + "교시)", date: s.date, kind: "수업" })));
  return items.filter(i => i.date).sort((a, b) => a.date.localeCompare(b.date));
}
function notifyItems(p) { if (!p.schedule || p.schedule.optIn !== true) return []; return scheduleItems(p).filter(i => !p.schedule.off[i.id]); }
function dueNotices(schoolId) {
  const out = [];
  myProjects(schoolId).forEach(p => { const max = Math.max.apply(null, (p.schedule && p.schedule.offsets && p.schedule.offsets.length ? p.schedule.offsets : [0])); notifyItems(p).forEach(i => { const d = daysUntil(i.date); if (d >= 0 && d <= max) out.push({ p: p, i: i, d: d }); }); });
  return out.sort((a, b) => a.d - b.d);
}
function ddayLabel(d) { return d === 0 ? "D-day" : d > 0 ? "D-" + d : "D+" + (-d); }
function ddayTone(d, offsets) { if (d < 0) return "gray"; if (d <= 1) return "bad"; if (d <= Math.max.apply(null, offsets && offsets.length ? offsets : [7])) return "warn"; return "good"; }
function googleCalUrl(p, i) {
  const s = i.date.replace(/-/g, ""), e = addDays(1, i.date).replace(/-/g, "");
  return "https://calendar.google.com/calendar/render?action=TEMPLATE&text=" + encodeURIComponent("[" + p.title + "] " + i.label) + "&dates=" + s + "/" + e + "&details=" + encodeURIComponent("예산잇다 일정 안내" + (i.source ? "\n근거: " + i.source.text : ""));
}
function exportProjectIcs(p) {
  const items = notifyItems(p); if (!items.length) return showToast("안내 받기로 고른 일정이 없습니다.");
  const esc = s => String(s).replace(/[\\,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Edu-it//Yesanitda//KO", "CALSCALE:GREGORIAN"];
  items.forEach(i => {
    L.push("BEGIN:VEVENT", "UID:" + i.id + "@yesanitda", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z", "DTSTART;VALUE=DATE:" + i.date.replace(/-/g, ""), "DTEND;VALUE=DATE:" + addDays(1, i.date).replace(/-/g, ""), "SUMMARY:" + esc("[" + p.title + "] " + i.label), "DESCRIPTION:" + esc("예산잇다 일정 안내" + (i.source ? " · 근거: " + i.source.text : "")));
    (p.schedule.offsets || []).forEach(o => L.push("BEGIN:VALARM", "TRIGGER:-PT" + (o * 24 - 9) + "H", "ACTION:DISPLAY", "DESCRIPTION:" + esc("D-" + o + " " + i.label), "END:VALARM"));
    L.push("END:VEVENT");
  });
  L.push("END:VCALENDAR");
  exportFile("예산잇다_" + p.title + "_일정.ics", L.join("\r\n"), "text/calendar;charset=utf-8");
  projLog(p, "일정 캘린더 파일 내려받기 (" + items.length + "건, 알림 " + (p.schedule.offsets || []).map(o => "D-" + o).join("·") + ")"); saveStore();
  showToast(items.length + "건을 캘린더 파일로 내려받았습니다. 파일을 열면 캘린더에 등록됩니다(알림 " + (p.schedule.offsets || []).map(o => "D-" + o).join("·") + " · 오전 9시).");
}

/* ============================================================
   S4. 선정 사유서 (기안 첨부용 초안)
   ============================================================ */
function selectionReasons(app) {
  const s = app.selection; if (!s) return ["추천 점수 기록이 없는 신청입니다(사업 기능 이전에 만든 신청)."];
  const P = s.parts || {}, out = [];
  out.push("공개 배점 합계 " + s.score + "점(지역 " + P.region + "/20 · 주제 " + P.topic + "/25 · 학년 " + P.grade + "/15 · 인원 " + P.capacity + "/15 · 예산 " + P.budget + "/20 · 요일 " + P.schedule + "/5)으로 후보 " + (s.candidates || []).length + "곳 중 " + (s.rank || "-") + "위.");
  if (P.region === 20) out.push("업체 운영 지역에 학교 지역이 포함되어 이동·출장 부담이 적음.");
  if (P.capacity === 15) out.push("회당 정원 안에서 " + (app.mode === "class" ? "학급당 " + app.perClass + "명" : app.students + "명") + "이 수업 가능(분반 불필요).");
  if (P.grade === 15) out.push("대상 학년(" + formatGrade(app.grade) + "학년)이 프로그램 권장 학년에 포함.");
  if (P.budget === 20) out.push("예상 금액이 예산 상한 안에 있음.");
  if (s.tied) out.push("동점 후보가 있어 공개 기준(예상 금액 낮은 순)을 적용함.");
  const q = agreedQuote(app); if (q) out.push("업체와 " + app.thread.filter(t => t.type === "quote").length + "회 견적 협의 후 " + money(quoteTotals(q).total) + "으로 합의.");
  out.push("업체 구독 여부·수수료는 점수에 반영되지 않음(수수료 요율표는 모든 업체 동일: 첫 계약 " + pct(FEE_RATES.first) + " · 같은 학교 재계약 " + pct(FEE_RATES.repeat) + ").");
  return out;
}
function downloadSelectionDoc(app) {
  const p = app.projectId ? findProject(app.projectId) : null, s = app.selection || {}, q = agreedQuote(app) || latestQuote(app);
  const note = p && p.notes && p.notes[app.id] ? p.notes[app.id] : "";
  const tr = (a, b) => "<tr><th>" + a + "</th><td>" + b + "</td></tr>";
  let body = "<h1>교육 프로그램 운영 업체 선정 사유서(초안)</h1><p class='muted'>작성: " + h(app.schoolName) + " · " + h(app.teacherName || "") + " · " + new Date().toLocaleDateString("ko-KR") + " · 예산잇다 규칙 엔진 초안(교사 검토 후 기안 첨부)</p>";
  body += "<h2>1. 사업 개요</h2><table>" + tr("사업명", h(p ? p.title : "(사업 미연결)")) + (p ? tr("지침 총액", guideTotal(p) ? money(guideTotal(p)) : "확인 필요") + tr("사업 기간", h((guideItems(p, "period")[0] || {}).value || "확인 필요")) : "") + tr("대상", formatGrade(app.grade) + "학년 " + app.students + "명 / " + app.classes + "학급 (" + (app.mode === "class" ? "학급별" : "합반") + ")") + "</table>";
  if (p && guideItems(p).some(i => i.source)) body += "<p class='muted'>지침 근거: " + Array.from(new Set(guideItems(p).filter(i => i.source && ["total", "ratio", "banned"].includes(i.kind)).map(i => "“" + h(i.source.text) + "”(" + h(i.source.where) + ")"))).join(" / ") + "</p>";
  body += "<h2>2. 선정 기준(공개 배점)</h2><p>지역 20 · 주제 25 · 학년 15 · 회당 인원 15 · 예산 20 · 요일 5 = 100점. 동점이면 예상 금액이 낮은 순. AI가 아닌 공개 규칙으로 계산.</p>";
  body += "<h2>3. 후보 비교</h2><table><tr><th>순위</th><th>프로그램</th><th>업체</th><th>점수</th><th>예상 금액</th><th>비고</th></tr>" + (s.candidates || []).map((c, i) => "<tr" + (c.id === app.programId ? " class='sel'" : "") + "><td>" + (i + 1) + "</td><td>" + h(c.title) + "</td><td>" + h(c.vendor) + "</td><td>" + c.score + "</td><td>" + money(c.total) + "</td><td>" + (c.id === app.programId ? "선정" : c.allFit ? "" : "조건 밖 대안") + "</td></tr>").join("") + "</table>";
  body += "<h2>4. 선정 결과</h2><table>" + tr("업체 · 프로그램", h(app.vendorName) + " · " + h(app.programTitle)) + tr(agreedQuote(app) ? "합의 금액" : "최근 견적", q ? money(quoteTotals(q).total) + " (강사비 " + money(quoteTotals(q).instructorTotal) + (quoteTotals(q).materialTotal ? " · " + h(q.materialType) + " " + money(quoteTotals(q).materialTotal) : "") + (quoteTotals(q).etc ? " · " + h(q.etcLabel || "기타") + " " + money(quoteTotals(q).etc) : "") + ")" : "견적 전") + tr("진행 상태", h(APP_STATUS[app.status].label)) + "</table>";
  body += "<h2>5. 선정 사유</h2><ol>" + selectionReasons(app).map(x => "<li>" + h(x) + "</li>").join("") + (note ? "<li><b>담당 교사 의견:</b> " + h(note) + "</li>" : "") + "</ol>";
  if (p && latestVersion(p)) { const v = latestVersion(p); body += "<h2>6. 예산안 (v" + v.v + (v.confirmed ? " · 확정" : " · 미확정") + ")</h2><table><tr><th>구분</th><th>항목</th><th>산출 근거</th><th>금액</th></tr>" + v.lines.map(l => "<tr><td>" + h(l.cat) + "</td><td>" + h(l.label) + "</td><td>" + h(l.basis || "") + "</td><td class='r'>" + money(l.amount) + "</td></tr>").join("") + "<tr><th colspan='3'>합계</th><th class='r'>" + money(linesTotal(v.lines)) + "</th></tr></table><ul>" + budgetChecks(p, v.lines).map(c => "<li>" + (c.level === "error" ? "⚠ " : c.level === "warn" ? "△ " : "✓ ") + h(c.text) + "</li>").join("") + "</ul>"; }
  body += "<h2>7. 협의 경과</h2><ul>" + (app.events || []).filter(e => e.type !== "관리자 열람").map(e => "<li>" + new Date(e.at).toLocaleDateString("ko-KR") + " · " + h(e.type) + " · " + h(e.actorName || "") + (e.note ? " · " + h(e.note) : "") + "</li>").join("") + "</ul>";
  const html = "<!doctype html><html lang='ko'><head><meta charset='utf-8'><title>업체 선정 사유서</title><style>body{font-family:'Malgun Gothic',sans-serif;max-width:760px;margin:30px auto;font-size:13px;line-height:1.6;color:#222}h1{font-size:20px}h2{font-size:15px;margin-top:22px;border-bottom:1px solid #ccc;padding-bottom:3px}table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f3f3f3}tr.sel td{background:#eef7f1;font-weight:bold}.r{text-align:right}.muted{color:#777;font-size:11px}@media print{body{margin:0}}</style></head><body>" + body + "<p class='muted'>※ 이 문서는 예산잇다(시제품)가 기록을 바탕으로 만든 초안입니다. 실제 기안·계약은 학교 규정과 행정실 절차를 따릅니다. 브라우저에서 열어 인쇄(Ctrl+P) → PDF로 저장할 수 있습니다.</p></body></html>";
  exportFile("선정사유서_" + app.programTitle + ".html", html, "text/html;charset=utf-8");
  if (p) { projLog(p, "선정 사유서 내려받기: " + app.vendorName + " · " + app.programTitle); saveStore(); }
  showToast("선정 사유서 초안을 내려받았습니다. 열어서 인쇄하면 PDF로 저장할 수 있습니다.");
}
function exportBudgetCsv(p) {
  const v = latestVersion(p); if (!v) return showToast("저장된 예산안이 없습니다.");
  const rows = [["사업명", p.title], ["버전", "v" + v.v + (v.confirmed ? " (확정)" : "")], [], ["구분", "항목", "산출 근거", "금액(원)"]].concat(v.lines.map(l => [l.cat, l.label, l.basis || "", Number(l.amount) || 0]), [["합계", "", "", linesTotal(v.lines)], ["지침 총액", "", "", guideTotal(p) || ""]]);
  const csv = "﻿" + rows.map(r => r.map(x => { const s = String(x == null ? "" : x); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",")).join("\n");
  exportFile("예산안_" + p.title + "_v" + v.v + ".csv", csv, "text/csv;charset=utf-8");
}

/* ============================================================
   화면: 학교 홈(내 사업 · 다가오는 마감)
   ============================================================ */
function renderProjectHome(me) {
  if (ui.openProject) { const p = findProject(ui.openProject); if (p && p.schoolId === me.id) return renderProject(p, me); ui.openProject = ""; }
  const projects = myProjects(me.id);
  let html = '<div class="layout home-layout"><section class="panel"><div class="results-head"><div><h2>내 사업</h2><p>목적사업 1건마다 지침 → 예산안 → 업체 선정 → 기록 → 일정 알림을 한 흐름으로 처리합니다.</p></div><button class="btn primary small" data-action="new-project">+ 새 사업 (지침 올리기)</button></div><div class="application-list">';
  if (!projects.length) html += '<div class="empty">아직 등록한 사업이 없습니다.<br>‘+ 새 사업’을 눌러 공문·지침 파일을 올리거나 예시 지침으로 시작해 보세요.</div>';
  html += projects.map(p => {
    const v = latestVersion(p), apps = projectApps(p), st = projectSteps(p), n = notifyItems(p).length;
    return '<article class="app-card' + (p.sample ? " is-sample" : "") + '"><div class="app-top"><div><h3>' + h(p.title) + (p.sample ? ' <span class="tag gray">예시 데이터</span>' : '') + '</h3><div class="app-meta">' + h(p.createdBy || "") + ' · 등록 ' + fmtD(p.createdAt) + ' · 최근 ' + fmtDT(p.updatedAt) + '</div></div></div><div class="step-chips">' + st.map(s => '<span class="tag ' + (s.done ? "good" : "") + '">' + (s.done ? "✓ " : "") + h(s.label) + '</span>').join("") + '</div><div class="app-details"><div class="app-detail"><span>지침 총액</span><b>' + (guideTotal(p) ? money(guideTotal(p)) : "확인 필요") + '</b></div><div class="app-detail"><span>예산안</span><b>' + (v ? "v" + v.v + " " + money(linesTotal(v.lines)) + (v.confirmed ? " · 확정" : "") : "미작성") + '</b></div><div class="app-detail"><span>업체 · 일정 안내</span><b>' + apps.length + '건 · ' + (p.schedule && p.schedule.optIn === true ? n + "건 받는 중" : p.schedule && p.schedule.optIn === false ? "받지 않음" : "선택 전") + '</b></div></div><div class="app-actions"><button class="btn primary small" data-action="open-project" data-id="' + p.id + '">열기</button></div></article>';
  }).join("");
  html += '</div></section><section class="stack">' + renderUpcoming(me) + '</section></div>';
  return html;
}
function projectSteps(p) {
  const v = latestVersion(p), apps = projectApps(p);
  return [{ key: "guide", label: "1 지침 요약", done: !!(p.guide && p.guide.confirmedAt) }, { key: "budget", label: "2 예산안", done: !!(v && v.confirmed) }, { key: "vendor", label: "3 업체 선정", done: apps.some(a => !PRE_AGREE.includes(a.status) && !["거절", "취소", "만료"].includes(a.status)) }, { key: "record", label: "4 기록·사유서", done: (p.log || []).some(l => /선정 사유서/.test(l.text)) }, { key: "schedule", label: "5 일정 알림", done: !!(p.schedule && p.schedule.optIn !== null && p.schedule.optIn !== undefined) }];
}
function renderUpcoming(me) {
  const rows = [];
  myProjects(me.id).forEach(p => notifyItems(p).forEach(i => { const d = daysUntil(i.date); if (d >= 0) rows.push({ p: p, i: i, d: d }); }));
  rows.sort((a, b) => a.d - b.d);
  const classes = [];
  db.applications.filter(a => a.schoolId === me.id && a.schedule).forEach(a => a.schedule.slots.filter(slotOk).forEach(s => { const d = daysUntil(s.date); if (d >= 0 && d <= 21) classes.push({ a: a, s: s, d: d }); }));
  classes.sort((x, y) => x.d - y.d || Number(x.s.start) - Number(y.s.start));
  let html = '<section class="panel"><h2>다가오는 마감</h2><p class="panel-intro">‘일정 안내 받기’를 고른 사업의 기한만 보입니다. 알림 기간에 들어오면 접속할 때 알려 드립니다.</p>';
  html += rows.length ? '<div class="deadline-list">' + rows.slice(0, 10).map(r => '<div class="deadline"><span class="tag ' + ddayTone(r.d, r.p.schedule.offsets) + '">' + ddayLabel(r.d) + '</span><div><b>' + h(r.i.label) + '</b><span class="small-muted">' + dateLabel(r.i.date) + ' · ' + h(r.p.title) + '</span></div><button class="btn small" data-action="open-project" data-id="' + r.p.id + '" data-tab="schedule">보기</button></div>').join("") + '</div>' : '<div class="empty">안내 받기로 고른 일정이 없습니다.<br>사업을 열고 ‘5 일정 알림’에서 고르세요.</div>';
  html += '</section><section class="panel"><h2>다가오는 수업 (3주)</h2>' + (classes.length ? '<div class="deadline-list">' + classes.slice(0, 8).map(c => '<div class="deadline"><span class="tag ' + (c.d <= 1 ? "bad" : "blue") + '">' + ddayLabel(c.d) + '</span><div><b>' + h(c.a.programTitle) + ' · ' + h(c.s.group) + ' ' + c.s.session + '차시</b><span class="small-muted">' + dateLabel(c.s.date) + ' ' + c.s.start + '교시 · ' + h(c.a.vendorName) + '</span></div></div>').join("") + '</div>' : '<p class="small-muted">양측이 확정한 수업 시간이 생기면 여기에 보입니다.</p>') + '</section>';
  return html;
}

/* ---------- 사업 상세 ---------- */
function renderProject(p, me) {
  const steps = projectSteps(p);
  let html = '<section class="panel"><div class="detail-head"><div><button class="btn small" data-action="close-project">← 내 사업</button><h2>' + h(p.title) + (p.sample ? ' <span class="tag gray">예시 데이터</span>' : '') + '</h2><div class="app-meta">' + h(me.name) + ' · ' + h(p.createdBy || "") + ' · 등록 ' + fmtD(p.createdAt) + '</div></div><button class="btn small" data-action="rename-project" data-id="' + p.id + '">이름 바꾸기</button></div>';
  html += '<div class="stepper">' + steps.map(s => '<div class="step ' + (s.done ? "done" : ui.projectTab === s.key ? "now" : "") + '">' + h(s.label) + '</div>').join("") + '</div></section>';
  html += '<div style="margin-top:14px">' + renderTabs(steps.map(s => [s.key, (s.done ? "✓ " : "") + s.label]), ui.projectTab, "project-tab") + '</div>';
  const t = ui.projectTab;
  if (t === "budget") return html + renderBudgetTab(p);
  if (t === "vendor") return html + renderVendorTab(p, me);
  if (t === "record") return html + renderRecordTab(p);
  if (t === "schedule") return html + renderScheduleTab(p);
  return html + renderGuideTab(p);
}
function renderGuideTab(p) {
  const items = guideItems(p), docs = (p.guide && p.guide.docs) || [];
  let html = '<section class="panel"><div class="results-head"><div><h2>1. 지침 요약 카드</h2><p>공문·지침을 올리면 총액·비율 제한·편성 불가 항목·기한·제출물을 <b>규칙으로</b> 찾아 원문 문장과 함께 보여 줍니다. AI가 만들지 않으며, 찾지 못한 값은 ‘확인 필요’로 남깁니다.</p></div></div>';
  html += '<div class="upload-box"><div class="row-flex"><label class="btn primary small file-btn">📎 지침 파일 올리기<input type="file" data-guide-file="' + p.id + '" accept=".pdf,.hwpx,.docx,.txt,.hwp" multiple hidden></label><button class="btn small" data-action="guide-example" data-id="' + p.id + '">예시 지침으로 해 보기</button><button class="btn small" data-action="guide-paste" data-id="' + p.id + '">내용 붙여넣기</button></div><p class="small-muted" style="margin:8px 0 0">PDF·HWPX·DOCX·TXT (구형 HWP는 HWPX·PDF로 저장 후). <b>공개 문서(공문·지침)만</b> 올리세요. 휴대폰·주민번호·이메일 패턴은 자동으로 가리고, <b>원문 파일은 저장하지 않습니다</b> — 찾은 조건과 그 문장만 남깁니다(정책서).</p>' + (docs.length ? '<p class="small-muted" style="margin:6px 0 0">읽은 문서: ' + docs.map(d => h(d.name) + " (" + d.lines + "줄 → " + d.found + "개" + (d.masked ? ", 가림 " + d.masked : "") + ")").join(" · ") + '</p>' : '') + '</div>';
  if (!items.length) return html + '</section>';
  const okN = items.filter(i => i.ok).length;
  html += '<div class="results-head" style="margin-top:14px"><div><h3 style="margin:0">찾은 조건 ' + items.length + '개 · 확인 ' + okN + '/' + items.length + '</h3><p>값을 고치면 ‘교사 수정’으로 표시됩니다. 원문 문장과 대조한 뒤 ‘확인’에 체크하세요.</p></div><div class="row-flex"><select class="control" data-guide-addkind="' + p.id + '" style="width:auto">' + optionList(GUIDE_ORDER.map(k => [k, "+ " + GUIDE_KINDS[k] + " 추가"]), "") + '</select>' + (p.guide.confirmedAt ? '<span class="tag good">교사 확인 완료 · ' + fmtDT(p.guide.confirmedAt) + '</span>' : '<button class="btn primary small" data-action="guide-confirm" data-id="' + p.id + '">요약 확인 완료</button>') + '</div></div>';
  GUIDE_ORDER.forEach(k => {
    const list = items.filter(i => i.kind === k); if (!list.length) return;
    html += '<div class="guide-group"><h4>' + GUIDE_KINDS[k] + '</h4>' + list.map(i => guideRow(p, i)).join("") + '</div>';
  });
  return html + '</section>';
}
function guideRow(p, i) {
  const a = 'data-gitem="' + i.id + '" data-proj="' + p.id + '"';
  let input;
  if (i.kind === "total") input = '<input class="control" type="number" min="0" step="10000" ' + a + ' data-field="num" value="' + h(i.num || "") + '" placeholder="원">';
  else if (i.kind === "deadline") input = '<input class="control" ' + a + ' data-field="label" value="' + h(i.label) + '" maxlength="40" style="flex:2"><input class="control" type="date" ' + a + ' data-field="date" value="' + h(i.date || "") + '" style="flex:1">';
  else if (i.kind === "ratio") input = '<select class="control" ' + a + ' data-field="cat" style="flex:1">' + optionList(BUDGET_CATS, i.cat || "강사비") + '</select><input class="control" type="number" min="0" max="100" ' + a + ' data-field="pct" value="' + h(i.pct || "") + '" style="width:80px">%<select class="control" ' + a + ' data-field="op" style="width:auto">' + optionList(["이내", "이하", "미만", "이상"], i.op || "이내") + '</select>';
  else if (i.kind === "target") input = '<input class="control" ' + a + ' data-field="value" value="' + h(i.value) + '" maxlength="40" style="flex:2"><select class="control" ' + a + ' data-field="grade" style="flex:1">' + optionList([["", "학년"]].concat(Array.from({ length: 12 }, (_, n) => [n + 1, formatGrade(n + 1) + "학년"])), i.grade || "") + '</select>';
  else if (i.kind === "topic") input = '<select class="control" ' + a + ' data-field="value">' + optionList([["", "주제 선택"]].concat(TOPICS), i.value) + '</select>';
  else if (i.kind === "deliverable") input = '<input class="control" ' + a + ' data-field="value" value="' + h(i.value) + '" maxlength="40" style="flex:2"><input class="control" type="date" ' + a + ' data-field="date" value="' + h(i.date || "") + '" style="flex:1">';
  else input = '<input class="control" ' + a + ' data-field="value" value="' + h(i.value) + '" maxlength="60">';
  const tone = i.status === "확인 필요" ? "bad" : i.status === "교사 수정" || i.status === "교사 추가" ? "blue" : "";
  return '<div class="guide-row ' + (i.ok ? "ok" : "") + '"><div class="row-flex grow-row">' + input + '</div><div class="guide-meta"><span class="tag ' + tone + '">' + h(i.status === "추출" ? "규칙 추출" : i.status) + '</span><label class="checkline"><input type="checkbox" ' + a + ' data-field="ok" ' + (i.ok ? "checked" : "") + '>확인</label><button class="link-btn" data-action="guide-remove" data-proj="' + p.id + '" data-id="' + i.id + '">삭제</button></div>' + (i.source ? '<p class="source">원문 ' + h(i.source.where) + (i.source.doc ? " · " + h(i.source.doc) : "") + ': “' + h(i.source.text) + '”</p>' : '<p class="source">원문에서 찾지 못했습니다 — 지침을 보고 직접 입력하세요.</p>') + '</div>';
}
function renderBudgetTab(p) {
  const lines = draftLines(p), versions = (p.budget && p.budget.versions) || [], last = latestVersion(p);
  const checks = budgetChecks(p, lines), errors = checks.filter(c => c.level === "error").length, dirty = !last || !sameLines(lines, last.lines);
  const apps = projectApps(p).filter(a => latestQuote(a));
  let html = '<section class="panel"><div class="results-head"><div><h2>2. 예산안 편성·검증</h2><p>합계·비율·상한·편성 불가 검사는 <b>규칙 엔진</b>이 하고, 확정은 교사가 합니다. 고칠 때마다 버전과 변경 사유가 남습니다(S4).</p></div><div class="calc-total">' + money(linesTotal(lines)) + (guideTotal(p) ? '<span class="small-muted"> / 총액 ' + money(guideTotal(p)) + '</span>' : '') + '</div></div>';
  if (!versions.length && !lines.length) {
    html += '<div class="notice-card"><strong>예산안 v1(시스템 초안) 만들기</strong>' + (apps.length ? '' : '아직 이 사업에 연결된 업체 견적이 없습니다. 추천 1순위의 예상 금액으로 초안을 만들 수 있습니다.') + '</div><div class="row-flex">' + apps.map(a => '<button class="btn primary small" data-action="budget-from-app" data-proj="' + p.id + '" data-id="' + a.id + '">' + h(a.vendorName) + ' ' + (agreedQuote(a) ? "합의" : "견적") + ' ' + money(displayAmount(a)[0]) + '으로</button>').join("") + '<button class="btn small" data-action="budget-from-top" data-id="' + p.id + '">추천 1순위 예상액으로</button><button class="btn small" data-action="budget-blank" data-id="' + p.id + '">빈 표로 시작</button></div></section>';
    return html;
  }
  html += '<div style="overflow:auto"><table class="data-table budget-table"><thead><tr><th>구분</th><th>항목</th><th>산출 근거</th><th style="text-align:right">금액(원)</th><th></th></tr></thead><tbody>' + lines.map(l => { const a = 'data-bline="' + l.id + '" data-proj="' + p.id + '"'; return '<tr><td><select class="control" ' + a + ' data-field="cat">' + optionList(BUDGET_CATS, l.cat) + '</select></td><td><input class="control" ' + a + ' data-field="label" value="' + h(l.label) + '" maxlength="30"></td><td><input class="control" ' + a + ' data-field="basis" value="' + h(l.basis || "") + '" maxlength="80" placeholder="예: 80,000원 × 4차시 × 5그룹">' + basisHint(l).replace("__P__", p.id) + '</td><td><input class="control num" type="number" min="0" step="1000" ' + a + ' data-field="amount" value="' + h(l.amount) + '"></td><td><button class="link-btn" data-action="budget-remove" data-proj="' + p.id + '" data-id="' + l.id + '">삭제</button></td></tr>'; }).join("") + '<tr class="total"><th colspan="3">합계</th><th style="text-align:right">' + money(linesTotal(lines)) + '</th><th></th></tr></tbody></table></div><p class="small-muted" style="margin:6px 0 0">💡 산출 근거에 ‘80,000원 × 4차시 × 5그룹’처럼 적으면 금액이 자동으로 계산됩니다. (× x * + − ÷ · 200만원·3천원·10% 인식 · 금액은 직접 고칠 수도 있어요)</p>';
  html += '<div class="row-flex" style="margin-top:8px"><select class="control" data-budget-add="' + p.id + '" style="width:auto">' + optionList([["", "+ 행 추가"]].concat(BUDGET_CATS.map(c => [c, "+ " + c + (c === "프로그램 외 비용" ? " (버스 임차·입장료)" : "")])), "") + '</select>' + apps.filter(a => agreedQuote(a)).map(a => '<button class="btn small" data-action="budget-from-app" data-proj="' + p.id + '" data-id="' + a.id + '" data-merge="1">' + h(a.vendorName) + ' 합의 견적 반영</button>').join("") + '</div>';
  html += '<div class="check-list">' + checks.map(c => '<div class="check ' + c.level + '"><b>' + (c.level === "error" ? "⚠ 위반" : c.level === "warn" ? "△ 확인" : "✓ 통과") + '</b> ' + h(c.text) + (c.source ? '<span class="source">근거: “' + h(c.source.text) + '”</span>' : '') + '</div>').join("") + '</div>';
  html += '<div class="app-actions">' + (dirty ? '<button class="btn primary small" data-action="budget-save" data-id="' + p.id + '">변경 사항을 v' + (versions.length + 1) + '(으)로 저장</button>' + (last ? '<button class="btn small" data-action="budget-revert" data-id="' + p.id + '">v' + last.v + '로 되돌리기</button>' : '') : '') + (!dirty && last && !last.confirmed ? '<button class="btn primary small" data-action="budget-confirm" data-id="' + p.id + '" ' + (errors ? 'disabled title="위반 항목을 먼저 고치세요"' : '') + '>v' + last.v + ' 예산 확정</button>' : '') + (last && last.confirmed && !dirty ? '<span class="tag good">v' + last.v + ' 확정 · ' + fmtDT(last.confirmedAt) + '</span>' : '') + (last ? '<button class="btn small" data-action="budget-csv" data-id="' + p.id + '">예산안 CSV(엑셀)</button>' : '') + '</div>';
  if (dirty && last) html += '<p class="small-muted">저장하지 않은 변경이 있습니다. 확정하려면 먼저 새 버전으로 저장하세요.</p>';
  html += '</section>' + renderVersionPanel(p);
  return html;
}
function renderVersionPanel(p) {
  const vs = (p.budget && p.budget.versions) || []; if (!vs.length) return "";
  const er = editRate(p);
  const pair = ui.budgetCompare && ui.budgetCompare.proj === p.id ? ui.budgetCompare : { a: Math.max(1, vs.length - 1), b: vs.length };
  const A = vs.find(v => v.v === Number(pair.a)) || vs[0], B = vs.find(v => v.v === Number(pair.b)) || vs[vs.length - 1];
  const key = l => l.cat + "|" + l.label, keys = [];
  A.lines.concat(B.lines).forEach(l => { if (!keys.includes(key(l))) keys.push(key(l)); });
  let html = '<section class="panel" style="margin-top:14px"><div class="results-head"><div><h2>버전 기록 · 비교</h2><p>' + (er ? '시스템 초안(v1) 대비 교사가 고친 항목 <b>' + er.changed + '/' + er.total + '</b> (예산안 수정률 ' + er.rate + '%)' : '버전을 하나 더 저장하면 비교할 수 있습니다.') + '</p></div><div class="row-flex">v<select class="control" data-bcompare="a" data-proj="' + p.id + '" style="width:auto">' + optionList(vs.map(v => [v.v, v.v]), A.v) + '</select> ↔ v<select class="control" data-bcompare="b" data-proj="' + p.id + '" style="width:auto">' + optionList(vs.map(v => [v.v, v.v]), B.v) + '</select></div></div>';
  html += '<div style="overflow:auto"><table class="data-table"><thead><tr><th>구분 · 항목</th><th style="text-align:right">v' + A.v + '</th><th style="text-align:right">v' + B.v + '</th><th style="text-align:right">차이</th></tr></thead><tbody>' + keys.map(k => { const a = A.lines.find(l => key(l) === k), b = B.lines.find(l => key(l) === k), da = a ? Number(a.amount) : 0, dbv = b ? Number(b.amount) : 0, diff = dbv - da; return '<tr class="' + (diff || !a || !b ? "changed" : "") + '"><td>' + h(k.replace("|", " · ")) + (!a ? ' <span class="tag blue">추가</span>' : !b ? ' <span class="tag bad">삭제</span>' : '') + '</td><td style="text-align:right">' + (a ? money(da) : "-") + '</td><td style="text-align:right">' + (b ? money(dbv) : "-") + '</td><td style="text-align:right">' + (diff ? (diff > 0 ? "+" : "") + money(diff) : "") + '</td></tr>'; }).join("") + '<tr class="total"><th>합계</th><th style="text-align:right">' + money(linesTotal(A.lines)) + '</th><th style="text-align:right">' + money(linesTotal(B.lines)) + '</th><th style="text-align:right">' + (linesTotal(B.lines) - linesTotal(A.lines) ? money(linesTotal(B.lines) - linesTotal(A.lines)) : "") + '</th></tr></tbody></table></div>';
  html += '<div class="event-list" style="margin-top:10px">' + vs.slice().reverse().map(v => '<div class="event"><b>v' + v.v + '</b>' + (v.confirmed ? ' <span class="tag good">확정</span>' : '') + ' · ' + h(v.by || "") + ' · ' + fmtDT(v.at) + ' · ' + money(linesTotal(v.lines)) + ' · ' + h(v.reason || "") + '</div>').join("") + '</div></section>';
  return html;
}
function renderVendorTab(p, me) {
  const c = p.cond || {}, q = projectQuery(p), apps = projectApps(p);
  const others = db.applications.filter(a => a.schoolId === me.id && !a.projectId && !CLOSED.includes(a.status));
  let html = '<section class="panel"><div class="results-head"><div><h2>3. 업체 선정</h2><p>지침의 주제·학년과 우리 학교 인원으로 프로그램을 찾습니다. 예산 상한은 <b>지침 총액</b>, 프로그램 외 비용은 <b>예산안의 ‘프로그램 외 비용’ 행</b>을 씁니다.</p></div></div><form id="projectCondForm" data-id="' + p.id + '"><div class="form-grid four-col">';
  html += '<div class="field"><label>운영 지역</label><select name="region">' + optionList(REGIONS, c.region) + '</select></div><div class="field"><label>대상 학년</label><select name="grade">' + optionList(Array.from({ length: 12 }, (_, i) => [i + 1, formatGrade(i + 1) + "학년"]), c.grade) + '</select></div><div class="field"><label>학생 수 <span class="em">(학년 전체)</span></label><input name="students" type="number" min="1" max="1000" value="' + h(c.students || "") + '"></div><div class="field"><label>학급 수</label><input name="classes" type="number" min="1" max="30" value="' + h(c.classes || "") + '"></div><div class="field"><label>운영 방식</label><select name="mode">' + optionList([["class", "학급별"], ["joint", "합반"]], c.mode || "class") + '</select></div><div class="field"><label>주제</label><select name="topic">' + optionList(TOPICS, c.topic) + '</select></div><div class="field"><label>예산 상한(지침 총액)</label><input value="' + (guideTotal(p) ? money(guideTotal(p)) : "1단계에서 확인") + '" disabled></div><div class="field"><label>프로그램 외 비용</label><input value="' + money(q.extraCost) + '" disabled></div>';
  html += '</div><div class="app-actions"><button class="btn small" type="submit">조건 저장</button><button class="btn primary small" type="button" data-action="project-find" data-id="' + p.id + '">이 조건으로 프로그램 찾기 →</button></div></form></section>';
  html += '<section class="panel" style="margin-top:14px"><h2>이 사업에 연결된 신청 ' + apps.length + '건</h2><p class="panel-intro">‘이 조건으로 프로그램 찾기’에서 신청하면 자동으로 연결됩니다. 추천 순위·후보 비교가 함께 기록되어 선정 사유서에 쓰입니다.</p>' + (apps.length ? '<div class="application-list">' + apps.map(a => '<div class="list-row"><div><h3>' + h(a.programTitle) + ' · ' + h(a.vendorName) + '</h3><p>' + formatGrade(a.grade) + '학년 ' + a.students + '명 · ' + displayAmount(a)[1] + ' ' + money(displayAmount(a)[0]) + (a.selection ? ' · 추천 ' + a.selection.score + '점(' + a.selection.rank + '위)' : '') + '</p></div><div class="row-flex">' + renderStatus(a.status) + '<button class="btn small" data-action="goto-app" data-id="' + a.id + '">협의 열기</button></div></div>').join("") + '</div>' : '<div class="empty">아직 연결된 신청이 없습니다.</div>');
  if (others.length) html += '<div class="row-flex" style="margin-top:10px"><select class="control" data-link-app="' + p.id + '" style="width:auto">' + optionList([["", "기존 신청을 이 사업에 연결…"]].concat(others.map(a => [a.id, a.programTitle + " · " + a.vendorName])), "") + '</select></div>';
  return html + '</section>';
}
function renderRecordTab(p) {
  const apps = projectApps(p);
  let html = '<section class="panel"><h2>4. 기록 · 선정 사유서</h2><p class="panel-intro">왜 이 업체·이 금액인지 남깁니다. 사유서는 추천 점수·후보 비교·협의 경과·예산안을 모아 만든 <b>초안</b>이며, 교사 의견을 더해 기안에 첨부합니다.</p>';
  html += apps.length ? apps.map(a => { const note = (p.notes && p.notes[a.id]) || ""; return '<div class="record-card"><div class="row-flex" style="justify-content:space-between"><b>' + h(a.programTitle) + ' · ' + h(a.vendorName) + '</b>' + renderStatus(a.status) + '</div><ol class="small-muted">' + selectionReasons(a).map(x => '<li>' + h(x) + '</li>').join("") + '</ol><div class="field"><label>담당 교사 의견(사유서에 들어감)</label><textarea data-note-app="' + a.id + '" data-proj="' + p.id + '" maxlength="400" placeholder="예: 작년 운영 만족도가 높았고, 3월 일정 확보가 가능함">' + h(note) + '</textarea></div><div class="app-actions"><button class="btn primary small" data-action="selection-doc" data-id="' + a.id + '">📄 선정 사유서 받기</button></div></div>'; }).join("") : '<div class="empty">연결된 신청이 없습니다. ‘3 업체 선정’에서 신청하세요.</div>';
  html += '<div class="app-actions"><button class="btn small" data-action="budget-csv" data-id="' + p.id + '" ' + (latestVersion(p) ? "" : "disabled") + '>예산안 CSV(엑셀)</button></div></section>';
  html += '<section class="panel" style="margin-top:14px"><h2>사업 기록</h2><div class="event-list">' + ((p.log || []).slice().reverse().map(l => '<div class="event"><b>' + h(l.text) + '</b> · ' + h(l.by || "") + ' · ' + new Date(l.at).toLocaleString("ko-KR") + '</div>').join("") || '<div class="event">기록이 없습니다.</div>') + '</div></section>';
  return html;
}
function renderScheduleTab(p) {
  syncScheduleFromGuide(p);
  const sc = p.schedule, items = scheduleItems(p), on = sc.optIn === true;
  let html = '<section class="panel"><div class="results-head"><div><h2>5. 일정 안내 받기</h2><p>지침에서 찾은 연수·계획서·중간 점검·집행 마감·결과 보고 기한입니다. <b>받을지 직접 고르세요.</b> 교사가 고르기 전에는 어떤 알림·캘린더 등록도 하지 않습니다.</p></div></div>';
  html += '<div class="optin"><label class="radio-card ' + (sc.optIn === true ? "on" : "") + '"><input type="radio" name="optin-' + p.id + '" data-optin="' + p.id + '" value="yes" ' + (sc.optIn === true ? "checked" : "") + '><b>일정 안내 받기</b><span>홈 ‘다가오는 마감’, 접속 시 알림, 캘린더 등록</span></label><label class="radio-card ' + (sc.optIn === false ? "on" : "") + '"><input type="radio" name="optin-' + p.id + '" data-optin="' + p.id + '" value="no" ' + (sc.optIn === false ? "checked" : "") + '><b>받지 않기</b><span>언제든 다시 바꿀 수 있습니다</span></label></div>';
  html += '<div class="row-flex" style="margin:10px 0"><span class="label">알림 시점</span>' + NOTIFY_CHOICES.map(o => '<label class="checkline"><input type="checkbox" data-offset="' + o + '" data-proj="' + p.id + '" ' + (sc.offsets.includes(o) ? "checked" : "") + ' ' + (on ? "" : "disabled") + '>D-' + o + '</label>').join("") + '<span class="grow"></span><label class="checkline"><input type="checkbox" data-include-classes="' + p.id + '" ' + (sc.includeClasses ? "checked" : "") + '>확정된 수업 일정도 포함</label></div>';
  html += '<div style="overflow:auto"><table class="data-table"><thead><tr><th>안내</th><th>일정</th><th>날짜</th><th>D-day</th><th>출처</th><th>캘린더</th></tr></thead><tbody>' + (items.length ? items.map(i => { const d = daysUntil(i.date); return '<tr class="' + (on && !sc.off[i.id] ? "" : "muted-row") + '"><td><input type="checkbox" data-sched-item="' + i.id + '" data-proj="' + p.id + '" ' + (!sc.off[i.id] ? "checked" : "") + ' ' + (on ? "" : "disabled") + '></td><td><b>' + h(i.label) + '</b>' + (i.source ? '<br><span class="small-muted">“' + h(i.source.text.slice(0, 60)) + '”</span>' : '') + '</td><td>' + dateLabel(i.date) + '</td><td><span class="tag ' + ddayTone(d, sc.offsets) + '">' + ddayLabel(d) + '</span></td><td>' + h(i.kind) + (i.kind === "직접 추가" ? ' <button class="link-btn" data-action="sched-remove" data-proj="' + p.id + '" data-id="' + i.id + '">삭제</button>' : '') + '</td><td>' + (on && !sc.off[i.id] && d >= 0 ? '<a class="btn small" target="_blank" rel="noopener" href="' + h(googleCalUrl(p, i)) + '">구글 캘린더</a>' : '-') + '</td></tr>'; }).join("") : '<tr><td colspan="6">일정이 없습니다. 1단계에서 지침을 올리거나 아래에서 직접 추가하세요.</td></tr>') + '</tbody></table></div>';
  html += '<form id="schedAddForm" data-id="' + p.id + '" class="row-flex" style="margin-top:10px"><input class="control" name="label" maxlength="40" placeholder="일정 이름 (예: 학부모 안내문 발송)" style="max-width:260px" required><input class="control" name="date" type="date" style="width:auto" required><button class="btn small" type="submit">+ 일정 추가</button></form>';
  html += '<div class="app-actions"><button class="btn primary small" data-action="project-ics" data-id="' + p.id + '" ' + (on ? "" : "disabled") + '>📅 고른 일정 캘린더(.ics) 받기</button></div><p class="small-muted">‘구글 캘린더’는 일정이 채워진 등록 화면을 새 창으로 열고, 교사가 저장을 눌러야 등록됩니다(정책서: 교사 동의 후 등록, 일정 등록 권한만). .ics 파일은 알림(' + sc.offsets.map(o => "D-" + o).join("·") + ', 오전 9시)이 들어 있어 구글·네이버·아웃룩 캘린더에서 열면 바로 등록됩니다.</p></section>';
  return html;
}

/* ============================================================
   업체: 지역 수요 리포트 (구독 · 익명 집계)
   ============================================================ */
function renderDemandReport(me) {
  if (!me.subscribed && !vendorRecord(me.id).certified) return '<section class="panel"><h2>지역 수요 리포트 <span class="tag blue">구독·인증 업체 전용</span></h2><p class="panel-intro">학교들이 어떤 지역·주제·학년·예산으로 프로그램을 찾고 신청하는지 <b>학교를 알 수 없는 익명 집계</b>로 보여 줍니다. 구독 업체(월 2만원, 시연)와 예산잇다에서 수업을 완료한 <b>인증 업체</b>가 볼 수 있습니다. 추천 순위에는 영향을 주지 않습니다.</p><div class="app-actions"><button class="btn blue small" data-action="vendor-subscribe">구독 시작(시연)</button></div></section>';
  const apps = db.applications, K = 2;
  const cell = n => n === 0 ? '<span class="small-muted">0</span>' : n < K ? '<span class="small-muted" title="2건 미만은 학교가 드러날 수 있어 가립니다">소수</span>' : '<b>' + n + '</b>';
  const regions = REGIONS.filter(r => apps.some(a => a.region === r) || me.regions.includes(r));
  const topicOf = a => (programById(a.programId) || {}).topic || "기타";
  let html = '<section class="panel"><div class="results-head"><div><h2>지역 수요 리포트 ' + (me.subscribed ? '<span class="tag good">구독 중</span>' : '<span class="tag good">✔ 인증 업체 열람</span>') + '</h2><p>전체 신청 ' + apps.length + '건 · 최근 30일 ' + apps.filter(a => hoursSince(a.createdAt) <= 720).length + '건. 2건 미만인 칸은 학교가 드러나지 않도록 ‘소수’로 가립니다. 학교 이름은 보이지 않습니다.</p></div>' + (me.subscribed ? '<button class="btn small" data-action="vendor-unsubscribe">구독 해지</button>' : '') + '</div>';
  html += '<h3>지역 × 주제 (신청 건수)</h3><div style="overflow:auto"><table class="data-table"><thead><tr><th>지역</th>' + TOPICS.map(t => '<th>' + h(t) + '</th>').join("") + '</tr></thead><tbody>' + regions.map(r => '<tr><th>' + h(r) + (me.regions.includes(r) ? ' <span class="tag blue">운영</span>' : '') + '</th>' + TOPICS.map(t => '<td>' + cell(apps.filter(a => a.region === r && topicOf(a) === t).length) + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>';
  const lv = ["초", "중", "고"], buckets = [[0, 1e6, "100만원 미만"], [1e6, 2e6, "100~200만원"], [2e6, 3e6, "200~300만원"], [3e6, 1e12, "300만원 이상"]];
  html += '<div class="admin-grid" style="margin-top:12px"><div><h3>학교급</h3><table class="data-table"><tbody>' + lv.map(l => '<tr><th>' + l + '</th><td>' + cell(apps.filter(a => formatGrade(a.grade)[0] === l).length) + '</td></tr>').join("") + '</tbody></table></div><div><h3>학교 제시 예산</h3><table class="data-table"><tbody>' + buckets.map(b => '<tr><th>' + b[2] + '</th><td>' + cell(apps.filter(a => a.offerBudget >= b[0] && a.offerBudget < b[1]).length) + '</td></tr>').join("") + '</tbody></table></div></div>';
  html += '<p class="small-muted" style="margin-top:10px">정책서: 지역 수요 리포트는 구독 업체에만, 학교를 알 수 없는 익명 집계로 제공합니다. 해지는 언제든 한 번에 할 수 있습니다.</p></section>';
  return html;
}

/* ============================================================
   신청과 사업 연결 · 선정 기록 스냅숏
   ============================================================ */
function selectionSnapshot(r, ranked, q) {
  ranked = ranked || rankedResults; q = q || query;
  const rankedResults_ = ranked, list = ranked.slice(0, 5);
  if (!list.some(x => x.program.id === r.program.id)) list.push(r);
  return { score: r.score, parts: Object.assign({}, r.parts), allFit: r.allFit, tied: rankedResults_.filter(x => x.score === r.score).length > 1, rank: rankedResults_.findIndex(x => x.program.id === r.program.id) + 1, total: r.plan.total, candidates: list.map(x => ({ id: x.program.id, title: x.program.title, vendor: x.vendor.name, score: x.score, total: x.plan.total, allFit: x.allFit })), query: clone(q), at: stamp() };
}
function linkAppToProject(app, me) {
  const p = ui.activeProject && findProject(ui.activeProject);
  if (!p || p.schoolId !== me.id) return;
  app.projectId = p.id; projLog(p, "업체 신청 연결: " + app.vendorName + " · " + app.programTitle + " (추천 " + (app.selection ? app.selection.score + "점" : "-") + ")");
}
function activeProjectBanner(me) {
  const p = ui.activeProject && findProject(ui.activeProject);
  if (!p || p.schoolId !== me.id) return "";
  return '<div class="project-banner">📁 <b>' + h(p.title) + '</b>에 연결해 신청합니다 · 예산 상한 = 지침 총액 ' + (guideTotal(p) ? money(guideTotal(p)) : "(확인 필요)") + ' <span class="grow"></span><button class="btn small" data-action="open-project" data-id="' + p.id + '" data-tab="vendor">사업으로 돌아가기</button><button class="link-btn" data-action="project-unlink">연결 해제</button></div>';
}

/* ============================================================
   동작 등록 (기존 ACTIONS·FORMS에 추가)
   ============================================================ */
function newProject(me) {
  const id = uid("proj");
  const p = { id: id, schoolId: me.id, schoolName: me.name, title: "새 사업 " + (myProjects(me.id).length + 1), createdBy: teacherName(), createdAt: stamp(), updatedAt: stamp(), guide: { docs: [], items: [], confirmedAt: "" }, cond: { region: me.region, grade: me.level === "중" ? 9 : me.level === "고" ? 10 : 4, students: me.level === "중" ? 125 : me.level === "고" ? 200 : 150, classes: me.level === "중" ? 5 : me.level === "고" ? 8 : 6, mode: "class", topic: me.level === "초" ? TOPICS[0] : "진로" }, budget: { versions: [], draft: null }, schedule: { optIn: null, offsets: [7, 1], off: {}, custom: [], includeClasses: false }, notes: {}, log: [] };
  projLog(p, "사업 등록");
  db.projects = db.projects || []; db.projects.push(p);
  return p;
}
function withProject(t, fn) { const p = findProject(t.dataset.proj || t.dataset.id); if (!p) return; fn(p); }
Object.assign(ACTIONS, {
  "new-project": () => { const me = currentAccount("school"); if (!me) return; const p = newProject(me); ui.openProject = p.id; ui.projectTab = "guide"; saveAndRender("새 사업을 만들었습니다. 공문·지침을 올려 주세요."); },
  "open-project": t => { ui.schoolTab = "home"; ui.openProject = t.dataset.id; ui.projectTab = t.dataset.tab || "guide"; render(); window.scrollTo(0, 0); },
  "close-project": () => { ui.openProject = ""; render(); },
  "project-tab": t => { ui.projectTab = t.dataset.tab; render(); },
  "rename-project": t => withProject(t, p => askReason({ title: "사업 이름 바꾸기", label: "사업 이름", button: "저장", required: true, value: p.title, onSubmit: v => { p.title = v.slice(0, 40); projLog(p, "이름 변경: " + p.title); saveAndRender("이름을 바꿨습니다."); } })),
  "guide-example": t => withProject(t, p => { const s = segsFromText(exampleGuideText(), ""); const n = applyGuideText(p, s.segs, "예시 지침(가상).txt", s.masked); saveAndRender("예시 지침에서 조건 " + n + "개를 찾았습니다." + (s.masked ? " 연락처 " + s.masked + "건은 가렸습니다." : "")); }),
  "guide-paste": t => withProject(t, p => openModal('<form id="guidePasteForm" data-id="' + p.id + '"><h2 id="modalTitle">지침 내용 붙여넣기</h2><p>공문·지침의 글자를 복사해 붙여 넣으세요. 휴대폰·주민번호·이메일 패턴은 자동으로 가리고, 원문은 저장하지 않습니다.</p><div class="field"><textarea name="text" rows="12" maxlength="60000" required placeholder="예: 다. 지원 금액: 학교당 2,000,000원"></textarea></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">조건 찾기</button></div></form>', true)),
  "guide-confirm": t => withProject(t, p => { const need = guideItems(p).filter(i => i.status === "확인 필요" && !i.value && !i.num && !i.date && !i.pct).length; askConfirm("지침 요약을 확인했나요?", "원문 문장과 대조해 값을 확인했다면 확정합니다." + (need ? " <b>‘확인 필요’ " + need + "개가 비어 있습니다.</b> 지침에 없는 항목이면 삭제하세요." : ""), "확인 완료", () => { guideItems(p).forEach(i => { i.ok = true; }); p.guide.confirmedAt = stamp(); p.guide.confirmedBy = teacherName(); projLog(p, "지침 요약 교사 확인"); ui.projectTab = "budget"; saveAndRender("지침 요약을 확정했습니다. 다음: 예산안"); }); }),
  "guide-remove": t => withProject(t, p => { p.guide.items = p.guide.items.filter(i => i.id !== t.dataset.id); p.guide.confirmedAt = ""; saveAndRender(); }),
  "budget-from-app": t => withProject(t, p => { const a = findApp(t.dataset.id); const q = a && (agreedQuote(a) || latestQuote(a)); if (!q) return; const add = linesFromQuote(q, a); const draft = draftLines(p); const keep = t.dataset.merge ? draft.filter(l => l.cat === "프로그램 외 비용" || (l.cat === "기타" && !/견적/.test(l.basis || ""))) : []; p.budget.draft = add.concat(keep); if (!p.budget.versions.length) { p.budget.versions.push({ v: 1, at: stamp(), by: "시스템 초안", reason: a.vendorName + " " + (agreedQuote(a) ? "합의 견적" : "견적") + " 기준 자동 작성", lines: clone(p.budget.draft), confirmed: false }); projLog(p, "예산안 v1(시스템 초안) 작성"); } saveAndRender(t.dataset.merge ? "합의 견적을 반영했습니다. 확인 후 새 버전으로 저장하세요." : "예산안 v1을 만들었습니다."); }),
  "budget-from-top": t => withProject(t, p => { const list = rankPrograms(projectQuery(p)); const r = list.find(x => x.allFit) || list[0]; if (!r) return showToast("추천할 프로그램이 없습니다."); p.budget.draft = linesFromPlan(r); p.budget.versions.push({ v: 1, at: stamp(), by: "시스템 초안", reason: "추천 1순위(" + r.program.title + ") 예상 금액 기준", lines: clone(p.budget.draft), confirmed: false }); projLog(p, "예산안 v1(시스템 초안) 작성: 추천 1순위 " + r.program.title); saveAndRender("추천 1순위 예상 금액으로 v1을 만들었습니다."); }),
  "budget-blank": t => withProject(t, p => { p.budget.draft = [{ id: uid("b"), cat: "강사비", label: "강사비", amount: 0, basis: "" }]; saveAndRender(); }),
  "budget-apply-basis": t => withProject(t, p => { const l = draftLines(p).find(x => x.id === t.dataset.id); const r = l && calcBasis(l.basis); if (r && r.ok) { l.amount = r.value; saveAndRender("산출 근거대로 " + money(r.value) + "을 반영했습니다."); } }),
  "budget-remove": t => withProject(t, p => { p.budget.draft = draftLines(p).filter(l => l.id !== t.dataset.id); saveAndRender(); }),
  "budget-revert": t => withProject(t, p => { p.budget.draft = clone(latestVersion(p).lines); saveAndRender("마지막 저장 버전으로 되돌렸습니다."); }),
  "budget-save": t => withProject(t, p => { const n = p.budget.versions.length + 1; const save = reason => { p.budget.versions.push({ v: n, at: stamp(), by: n === 1 ? teacherName() + "(직접 작성)" : teacherName(), reason: reason || (n === 1 ? "직접 작성" : ""), lines: clone(draftLines(p)), confirmed: false }); projLog(p, "예산안 v" + n + " 저장" + (reason ? ": " + reason : "")); saveAndRender("v" + n + "(으)로 저장했습니다."); }; if (n === 1) save(""); else askReason({ title: "v" + n + " 저장 — 변경 사유", desc: "왜 바꿨는지 남기면 담당자가 바뀌어도 결정 과정을 다시 볼 수 있습니다(S4).", label: "변경 사유", button: "저장", required: true, placeholder: "예: 재료비 줄이고 체험처 입장료 추가", onSubmit: save }); }),
  "budget-confirm": t => withProject(t, p => { const v = latestVersion(p); if (budgetChecks(p, v.lines).some(c => c.level === "error")) return showToast("위반 항목을 먼저 고치세요."); askConfirm("v" + v.v + " 예산을 확정할까요?", "합계 " + money(linesTotal(v.lines)) + (guideTotal(p) ? " / 총액 " + money(guideTotal(p)) : "") + ". 규칙 검사를 통과했습니다. 확정 후에도 새 버전을 만들 수 있습니다. (교사 클릭 없이는 확정되지 않습니다)", "확정", () => { v.confirmed = true; v.confirmedAt = stamp(); v.confirmedBy = teacherName(); projLog(p, "예산안 v" + v.v + " 확정 (" + money(linesTotal(v.lines)) + ")"); saveAndRender("예산을 확정했습니다."); }); }),
  "budget-csv": t => withProject(t, p => exportBudgetCsv(p)),
  "project-find": t => withProject(t, p => { const f = $("#projectCondForm"); if (f) readProjectCond(p, f); query = projectQuery(p); compareIds = []; rankedResults = rankPrograms(query); ui.activeProject = p.id; ui.schoolTab = "find"; saveStore(); render(); window.scrollTo(0, 0); showToast("‘" + p.title + "’ 조건으로 찾습니다. 여기서 신청하면 사업에 연결됩니다."); }),
  "project-unlink": () => { ui.activeProject = ""; render(); },
  "goto-app": t => { ui.schoolTab = "mine"; ui.openApp.school = t.dataset.id; ui.detailTab = "talk"; render(); window.scrollTo(0, 0); },
  "selection-doc": t => { const a = findApp(t.dataset.id); if (a) downloadSelectionDoc(a); },
  "sched-remove": t => withProject(t, p => { p.schedule.custom = (p.schedule.custom || []).filter(c => c.id !== t.dataset.id); saveAndRender(); }),
  "project-ics": t => withProject(t, p => exportProjectIcs(p)),
  "vendor-subscribe": () => { const me = currentAccount("vendor"); if (!me) return; me.subscribed = true; me.subscribedAt = stamp(); addAdminLog(me.name + " 구독 시작(시연)"); saveAndRender("구독을 시작했습니다(시연). 추천 순위에는 영향이 없습니다."); },
  "vendor-unsubscribe": () => { const me = currentAccount("vendor"); if (!me) return; askConfirm("구독을 해지할까요?", "해지해도 무료 기본 등록으로 바뀔 뿐, 프로그램 노출과 추천 순위는 그대로입니다(정책서).", "해지", () => { me.subscribed = false; addAdminLog(me.name + " 구독 해지"); saveAndRender("구독을 해지했습니다."); }); }
});
function readProjectCond(p, f) { const d = new FormData(f); p.cond = { region: String(d.get("region")), grade: Number(d.get("grade")), students: Math.max(1, Number(d.get("students")) || 1), classes: Math.max(1, Number(d.get("classes")) || 1), mode: String(d.get("mode")), topic: String(d.get("topic")) }; p.updatedAt = stamp(); }
Object.assign(FORMS, {
  guidePasteForm(f) { const p = findProject(f.dataset.id), text = String(new FormData(f).get("text") || ""); if (!p || !text.trim()) return showToast("내용을 붙여 넣어 주세요."); const s = segsFromText(text, ""); const n = applyGuideText(p, s.segs, "붙여넣은 지침", s.masked); saveAndRender("조건 " + n + "개를 찾았습니다." + (s.masked ? " 개인정보 패턴 " + s.masked + "건은 가렸습니다." : "")); },
  projectCondForm(f) { const p = findProject(f.dataset.id); if (!p) return; readProjectCond(p, f); projLog(p, "업체 찾기 조건 저장"); saveAndRender("조건을 저장했습니다."); },
  schedAddForm(f) { const p = findProject(f.dataset.id); if (!p) return; const d = new FormData(f), label = String(d.get("label") || "").trim(), date = String(d.get("date") || ""); if (!label || !date) return showToast("일정 이름과 날짜를 넣어 주세요."); p.schedule.custom = p.schedule.custom || []; p.schedule.custom.push({ id: uid("cs"), label: label, date: date }); projLog(p, "일정 추가: " + label + " " + dateLabel(date)); saveAndRender("일정을 추가했습니다."); }
});

/* ---------- 입력값 바로 저장 (지침 항목·예산 행·일정 선택) ---------- */
document.addEventListener("change", e => {
  const t = e.target;
  if (t.dataset.guideFile) { const p = findProject(t.dataset.guideFile); const files = Array.from(t.files || []); t.value = ""; if (p && files.length) processGuideFiles(p, files); return; }
  if (t.dataset.gitem) {
    const p = findProject(t.dataset.proj), i = p && p.guide.items.find(x => x.id === t.dataset.gitem); if (!i) return;
    const f = t.dataset.field;
    if (f === "ok") i.ok = t.checked;
    else {
      if (f === "num") { i.num = Math.max(0, Number(t.value) || 0); i.value = i.num ? money(i.num) : ""; }
      else if (f === "date") { i.date = t.value; if (i.kind === "deadline") i.value = dateLabel(t.value); }
      else if (f === "pct") { i.pct = Number(t.value) || 0; i.value = i.pct + "% " + (i.op || "이내"); }
      else if (f === "op") { i.op = t.value; i.value = (i.pct || 0) + "% " + i.op; }
      else if (f === "cat") { i.cat = t.value; i.label = t.value + " 비율"; }
      else if (f === "grade") i.grade = Number(t.value) || "";
      else i[f] = t.value;
      if (i.status !== "교사 추가") i.status = "교사 수정";
      p.guide.confirmedAt = "";
      if (i.kind === "topic" && i.value) p.cond.topic = i.value;
      if (i.kind === "target" && i.grade) p.cond.grade = i.grade;
    }
    p.updatedAt = stamp(); saveStore(); render(); return;
  }
  if (t.dataset.guideAddkind) { const p = findProject(t.dataset.guideAddkind), k = t.value; if (!p || !k) return; p.guide.items.push({ id: uid("g"), kind: k, label: GUIDE_KINDS[k], value: "", status: "교사 추가", ok: false, source: null, cat: "강사비", op: "이내" }); p.guide.confirmedAt = ""; saveStore(); render(); return; }
  if (t.dataset.bline) {
    const p = findProject(t.dataset.proj), l = p && draftLines(p).find(x => x.id === t.dataset.bline); if (!l) return;
    l[t.dataset.field] = t.dataset.field === "amount" ? Math.max(0, Number(t.value) || 0) : t.value;
    if (t.dataset.field === "basis") { const r = calcBasis(t.value); if (r.ok) l.amount = r.value; } // 산출 근거 → 금액 자동 계산
    p.updatedAt = stamp(); saveStore(); render(); return;
  }
  if (t.dataset.budgetAdd) { const p = findProject(t.dataset.budgetAdd); if (!p || !t.value) return; draftLines(p).push({ id: uid("b"), cat: t.value, label: t.value === "프로그램 외 비용" ? "차량 임차료(버스)" : t.value === "재료비·렌털비" ? "재료비" : t.value, amount: 0, basis: "" }); saveStore(); render(); return; }
  if (t.dataset.bcompare) { const p = findProject(t.dataset.proj); const vs = p.budget.versions; const cur = ui.budgetCompare && ui.budgetCompare.proj === p.id ? ui.budgetCompare : { proj: p.id, a: Math.max(1, vs.length - 1), b: vs.length }; cur[t.dataset.bcompare] = Number(t.value); ui.budgetCompare = cur; render(); return; }
  if (t.dataset.optin) { const p = findProject(t.dataset.optin); if (!p) return; syncScheduleFromGuide(p); p.schedule.optIn = t.value === "yes"; projLog(p, p.schedule.optIn ? "일정 안내 받기 선택 (" + p.schedule.offsets.map(o => "D-" + o).join("·") + ")" : "일정 안내 받지 않기 선택"); saveAndRender(p.schedule.optIn ? "일정 안내를 받습니다. 홈 ‘다가오는 마감’에 표시됩니다." : "일정 안내를 받지 않습니다."); return; }
  if (t.dataset.offset) { const p = findProject(t.dataset.proj); const o = Number(t.dataset.offset); p.schedule.offsets = t.checked ? Array.from(new Set(p.schedule.offsets.concat([o]))).sort((a, b) => b - a) : p.schedule.offsets.filter(x => x !== o); p.updatedAt = stamp(); saveStore(); render(); return; }
  if (t.dataset.includeClasses) { const p = findProject(t.dataset.includeClasses); p.schedule.includeClasses = t.checked; saveStore(); render(); return; }
  if (t.dataset.schedItem) { const p = findProject(t.dataset.proj); if (t.checked) delete p.schedule.off[t.dataset.schedItem]; else p.schedule.off[t.dataset.schedItem] = true; p.updatedAt = stamp(); saveStore(); render(); return; }
  if (t.dataset.noteApp) { const p = findProject(t.dataset.proj); p.notes = p.notes || {}; p.notes[t.dataset.noteApp] = t.value.trim(); p.updatedAt = stamp(); saveStore(); return; }
  if (t.dataset.linkApp) { const p = findProject(t.dataset.linkApp), a = findApp(t.value); if (!p || !a) return; a.projectId = p.id; projLog(p, "기존 신청 연결: " + a.vendorName + " · " + a.programTitle); saveAndRender("신청을 이 사업에 연결했습니다."); return; }
});

/* 산출 근거를 입력하는 동안 계산 결과 미리 보기 */
document.addEventListener("input", e => {
  const t = e.target;
  if (!t.dataset || !t.dataset.bline || t.dataset.field !== "basis") return;
  const el = document.getElementById("bcalc-" + t.dataset.bline); if (!el) return;
  const r = calcBasis(t.value);
  el.className = "bcalc " + (r.ok ? "ok" : r.empty ? "" : "muted");
  el.textContent = r.ok ? "= " + money(r.value) + " (입력을 마치면 금액에 반영)" : r.empty ? "" : "계산식 확인 중… 예: 80,000원 × 4차시 × 5그룹";
});
