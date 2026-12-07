"use strict";
/* ============================================================
   views.js — 화면 그리기 (학교 / 업체 / 관리자)
   ============================================================ */

/* ---------- 화면 상태 ---------- */
const PANE = (new URLSearchParams(location.search).get("pane") || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 8);
const IN_PANE = !!PANE || window.self !== window.top;
const SESSION_KEY = "yesanitda.session.v3" + (PANE ? "." + PANE : "");
let db = null;
let portal = "";
const ui = {
  loginMode: { school: "login", vendor: "login" }, loginPrefill: { school: {}, vendor: {} },
  schoolTab: "home", vendorTab: "inbox", adminTab: "overview",
  openApp: { school: "", vendor: "", admin: "" }, detailTab: "talk",
  listFilter: { school: "", vendor: "", admin: "" }, programFilter: "", adminAppView: "queue"
};
let query = null;
let filters = { region: false, topic: false, grade: true, capacity: true, budget: false };
let sortBy = "score";
let rankedResults = [];
let compareIds = [];
const FILES = new Map(); // 업로드 파일 본문: 이 탭 메모리에만(저장소에 쓰지 않음)

/* 로그인 세션: 탭(분할 화면은 칸)마다 따로 → 한 노트북에서 학교·업체 동시 접속 */
function loadSession() { try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)) || {}; } catch (e) { return {}; } }
let session = loadSession();
function saveSession() { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (e) {} }
function accountList(role) { return role === "school" ? db.schools : role === "vendor" ? db.vendors : db.admins; }
function currentAccount(role) { const s = session[role]; if (!s || !s.id) return null; return accountList(role).find(u => u.id === s.id) || null; }
function teacherName() { const s = session.school || {}, me = currentAccount("school"); return s.teacher || (me && me.contactName) || "담당 교사"; }
function actorName(role) {
  if (role === "school") { const me = currentAccount("school"); return (me ? me.name : "학교") + " · " + teacherName(); }
  if (role === "vendor") { const me = currentAccount("vendor"); return me ? me.name : "업체"; }
  if (role === "admin") { const me = currentAccount("admin"); return me ? me.name : "운영팀"; }
  return "시스템";
}
function defaultQuery(school) {
  const region = school ? school.region : "동부", lv = school ? school.level : "초";
  if (lv === "중") return { region, grade: 9, students: 125, classes: 5, mode: "class", budget: 2000000, extraCost: 0, topic: "진로", sessions: "", date: "" };
  if (lv === "고") return { region, grade: 10, students: 200, classes: 8, mode: "class", budget: 3000000, extraCost: 0, topic: "진로", sessions: "", date: "" };
  return { region, grade: 4, students: 150, classes: 6, mode: "class", budget: 3000000, extraCost: 0, topic: "미래교육(AI·코딩)", sessions: "", date: "" };
}

/* ---------- 공통 조각 ---------- */
function renderStatus(s) { const i = APP_STATUS[s] || { label: s, tone: "gray" }; return '<span class="status tone-' + i.tone + '">' + h(i.label) + '</span>'; }
function renderStats(items) { return '<div class="stats">' + items.map(i => '<div class="stat"><div class="label">' + h(i[0]) + '</div><div class="value">' + h(i[1]) + '</div><div class="hint">' + h(i[2] || "") + '</div></div>').join("") + '</div>'; }
function renderTabs(items, active, action) { return '<nav class="tabs" aria-label="화면 메뉴">' + items.map(i => '<button type="button" data-action="' + action + '" data-tab="' + h(i[0]) + '" aria-selected="' + (active === i[0]) + '">' + h(i[1]) + (i[2] ? '<span class="count">' + h(i[2]) + '</span>' : '') + '</button>').join("") + '</nav>'; }
function hero(eyebrow, title, desc, actions) { return '<div class="hero"><div><div class="eyebrow">' + eyebrow + '</div><h1>' + title + '</h1>' + (desc ? '<p>' + desc + '</p>' : '') + '</div>' + (actions ? '<div class="hero-actions">' + actions + '</div>' : '') + '</div>'; }

/* ============================================================
   처음 화면
   ============================================================ */
function renderLanding() {
  let html = '<section class="hero home-hero"><div class="home-hero-text"><div class="eyebrow">학교 목적사업 예산 · 업체 선정 도우미</div>' +
    '<h1>공문 지침부터 업체 계약까지,<br>예산잇다에서 한 번에.</h1>' +
    '<p>지침을 올리면 예산안을 만들고, 조건에 맞는 교육 프로그램을 찾아 견적을 받을 수 있어요.</p>' +
    '<div class="hero-actions"><button type="button" class="btn primary big" data-action="start-task" data-tab="home">새 사업 시작하기</button>' +
    '<button type="button" class="btn big" data-action="start-task" data-tab="find">교육 프로그램 찾기</button></div>' +
    '<p class="hero-note">학교 계정으로 접속한 뒤 이어서 진행합니다.</p></div>' +
    '<img class="hero-symbol" src="assets/img/symbol.png" alt="" aria-hidden="true"></section>';
  html += '<h2 class="section-title">무엇을 하시겠어요?</h2><div class="task-grid">' + [
    ["school", "home", "📄", "새 사업 시작하기", "공문·지침 파일을 올리면 예산 제한과 마감일을 정리하고 예산안을 만들어요.", "학교"],
    ["school", "find", "🔎", "교육 프로그램 찾기", "학년·인원·예산을 넣으면 맞는 프로그램을 공개 점수로 추천해요.", "학교"],
    ["school", "mine", "💬", "견적 확인·협의하기", "업체가 보낸 견적을 수락하거나 수정 요청하고, 시간표·서류를 맞춰요.", "학교"],
    ["vendor", "", "✉️", "받은 신청에 견적 보내기", "학교 신청을 확인하고 강사비·재료비를 나눠 견적을 보내요.", "업체"]
  ].map(t => (t[0] === "school" ? '<button type="button" class="task-card" data-action="start-task" data-tab="' + t[1] + '">' : '<a class="task-card" href="#/vendor">') +
    '<span class="task-icon" aria-hidden="true">' + t[2] + '</span><span class="task-body"><span class="task-who">' + t[5] + '</span><b>' + t[3] + '</b><span>' + t[4] + '</span></span><span class="task-go" aria-hidden="true">›</span>' + (t[0] === "school" ? '</button>' : '</a>')).join("") + '</div>';
  html += '<div class="sub-links"><a href="#/vendor">업체로 접속</a><a href="#/admin">관리자(운영팀) 접속</a>' + (IN_PANE ? '' : '<a href="split.html">학교·업체 화면 나란히 보기(시연용)</a>') + '</div>';
  html += '<details class="flow-details"><summary>처음이신가요? 진행 순서 6단계 보기</summary><ol class="flow-row">' + [["추천·신청", "학교가 조건 입력 → 공개 배점 추천 → 신청"], ["견적", "업체가 강사비·재료비 구분 견적(유효기간)"], ["협의", "수정 요청 ↔ 재견적 반복 · 메시지"], ["합의", "학교가 견적 수락 → 시간표·서류 시작"], ["시간표·서류", "날짜·교시 맞추고 서류 체크"], ["확정·수업", "계약·수업 확정 → 연락처 공개 → 완료·후기"]].map((s, i) => '<li><b>' + (i + 1) + '. ' + s[0] + '</b>' + s[1] + '</li>').join("") + '</ol>' +
    '<p class="small-muted">학교·업체·관리자 화면이 나뉘어 있고 각자 비밀번호로 접속합니다. 로그인은 탭(창)마다 따로 유지되어 한 노트북에서 학교와 업체를 동시에 시연할 수 있습니다.</p></details>';
  return html;
}

/* ============================================================
   로그인(비밀번호 접속)
   ============================================================ */
function loginInfoPanel(role) {
  return '<section class="panel"><h2>시연용 비밀번호</h2><p class="panel-intro">모든 학교·업체는 가상 예시입니다.</p>' +
    '<table class="data-table"><tbody><tr><th>학교</th><td>학교 이름 선택 + <span class="kbd">' + DEMO_PW.school + '</span></td></tr><tr><th>업체</th><td>업체 선택 + <span class="kbd">' + DEMO_PW.vendor + '</span></td></tr><tr><th>관리자</th><td><span class="kbd">' + DEMO_PW.admin + '</span></td></tr></tbody></table>' +
    '<details><summary>두 계정을 동시에 쓰려면</summary><p>' + (IN_PANE ? "이 칸은 분할 화면의 한쪽입니다. 다른 칸에서는 다른 계정으로 접속하세요." : '<a href="split.html">분할 화면</a>을 열거나, 창을 두 개 띄워 한쪽은 학교, 다른 쪽은 업체로 접속하세요. 로그인은 창마다 따로 유지되고 데이터는 실시간으로 공유됩니다.') + '</p></details>' +
    '<details><summary>보안 안내</summary><p>이 시제품의 비밀번호 접속은 시연용입니다. 실제 서비스는 서버 인증과 행 단위 권한(RLS)이 필요합니다(정책서 “데이터 보안과 접근 통제”). 실제 개인정보는 입력하지 마세요.</p></details></section>';
}
function renderLogin(role) {
  const lock = loginLock(role);
  const lockNote = lock ? '<div class="cancel-banner" style="margin-bottom:10px">비밀번호를 ' + MAX_LOGIN_FAIL + '회 틀려 ' + lock + '초 동안 잠겼습니다(정책서: 5회 실패 시 일시 잠금).</div>' : "";
  let left = '<section class="panel auth-card">';
  if (role === "school") {
    if (ui.loginMode.school === "signup") {
      const pre = ui.loginPrefill.school || {};
      left += '<h2>새 학교 계정 만들기</h2><p class="panel-intro">교사는 본인 확인 후 바로 사용합니다(정책서). 학교 단위 계정이라 담당자가 바뀌어도 기록이 학교에 남습니다.</p><form id="schoolSignupForm" novalidate><div class="form-grid">' +
        '<div class="field full"><label>학교 이름</label><input name="name" maxlength="40" value="' + h(pre.name || "") + '" placeholder="예: 가온초등학교" required></div>' +
        '<div class="field"><label>학교급</label><select name="level">' + optionList(LEVELS, "초") + '</select></div>' +
        '<div class="field"><label>지역(교육지원청)</label><select name="region">' + optionList(REGIONS, "동부") + '</select></div>' +
        '<div class="field full"><label>담당 교사 이름</label><input name="contactName" maxlength="20" placeholder="가상 이름으로 입력하세요" required></div>' +
        '<div class="field"><label>비밀번호(4자 이상)</label><input name="pw" type="password" minlength="4" required></div>' +
        '<div class="field"><label>비밀번호 확인</label><input name="pw2" type="password" required></div>' +
        '<label class="checkline field full"><input type="checkbox" name="agree">서비스 이용약관 · 개인정보 수집·이용(학교명·담당 교사 이름)에 동의합니다. 학생 이름·연락처는 입력하지 않습니다.</label>' +
        '</div><div class="form-submit"><button class="btn primary" type="submit">학교 계정 만들고 접속</button></div></form><p class="small-muted" style="margin-top:12px"><button class="link-btn" data-action="login-mode" data-role="school" data-mode="login">← 접속 화면으로</button></p>';
    } else {
      const pre = ui.loginPrefill.school || {};
      left += '<h2>학교로 접속</h2><p class="panel-intro">학교 이름을 고르거나 입력하고 비밀번호를 넣으세요. 우리 학교의 신청·협의 화면이 열립니다.</p>' + lockNote +
        '<div class="pick-list">' + db.schools.map(s => '<button type="button" class="pick ' + (pre.name === s.name ? "on" : "") + '" data-action="pick-school" data-name="' + h(s.name) + '"><b>' + h(s.name) + '</b><span>' + h(s.region) + (s.status === "정지" ? " · 정지" : "") + '</span></button>').join("") + '</div>' +
        '<form id="schoolLoginForm" novalidate><div class="form-grid">' +
        '<div class="field full"><label for="sl-name">학교 이름</label><input id="sl-name" name="name" list="schoolNames" autocomplete="off" maxlength="40" value="' + h(pre.name || "") + '" required><datalist id="schoolNames">' + db.schools.map(s => '<option value="' + h(s.name) + '">').join("") + '</datalist></div>' +
        '<div class="field"><label for="sl-pw">비밀번호</label><input id="sl-pw" name="pw" type="password" autocomplete="off" ' + (lock ? "disabled" : "") + ' required></div>' +
        '<div class="field"><label for="sl-teacher">담당 교사 이름(선택)</label><input id="sl-teacher" name="teacher" maxlength="20" placeholder="기록에 남을 이름"></div>' +
        '</div><div class="form-submit"><button class="btn primary" type="submit" ' + (lock ? "disabled" : "") + '>접속</button></div></form>' +
        '<p class="small-muted" style="margin-top:12px">목록에 없는 학교인가요? <button class="link-btn" data-action="login-mode" data-role="school" data-mode="signup">새 학교 계정 만들기</button></p>';
    }
  } else if (role === "vendor") {
    if (ui.loginMode.vendor === "signup") {
      left += '<h2>새 업체 등록 신청</h2><p class="panel-intro">약관 동의 → 사업자 정보 등록 → 프로그램 등록 → 관리자 승인 순서입니다. 승인 전에는 학교 추천에 나오지 않습니다(정책서).</p><form id="vendorSignupForm" novalidate>' + vendorFields({}) +
        '<div class="form-grid" style="margin-top:11px"><div class="field"><label>비밀번호(4자 이상)</label><input name="pw" type="password" minlength="4" required></div><div class="field"><label>비밀번호 확인</label><input name="pw2" type="password" required></div><label class="checkline field full"><input type="checkbox" name="agree">서비스 이용약관 · 업체 정보 수집·이용 및 관리자 심사에 동의합니다.</label></div><div class="form-submit"><button class="btn primary" type="submit">등록 신청하고 접속</button></div></form><p class="small-muted" style="margin-top:12px"><button class="link-btn" data-action="login-mode" data-role="vendor" data-mode="login">← 접속 화면으로</button></p>';
    } else {
      const pre = ui.loginPrefill.vendor || {};
      left += '<h2>업체로 접속</h2><p class="panel-intro">업체를 고르고 비밀번호를 넣으세요. 우리 업체에 온 신청만 보입니다.</p>' + lockNote +
        '<form id="vendorLoginForm" novalidate><div class="form-grid"><div class="field full"><label for="vl-id">업체</label><select id="vl-id" name="vendorId">' + optionList(db.vendors.map(v => [v.id, v.name + " · " + v.status]), pre.id || "v08") + '</select></div>' +
        '<div class="field full"><label for="vl-pw">비밀번호</label><input id="vl-pw" name="pw" type="password" autocomplete="off" ' + (lock ? "disabled" : "") + ' required></div></div><div class="form-submit"><button class="btn blue" type="submit" ' + (lock ? "disabled" : "") + '>접속</button></div></form>' +
        '<p class="small-muted" style="margin-top:12px">처음 오셨나요? <button class="link-btn" data-action="login-mode" data-role="vendor" data-mode="signup">새 업체 등록 신청</button></p>';
    }
  } else {
    left += '<h2>관리자(운영팀) 접속</h2><p class="panel-intro">관리자 계정은 운영팀에만 발급합니다. 관리자가 신청을 열람하면 기록이 남습니다(정책서).</p>' + lockNote +
      '<form id="adminLoginForm" novalidate><div class="field"><label for="al-pw">관리자 비밀번호</label><input id="al-pw" name="pw" type="password" autocomplete="off" ' + (lock ? "disabled" : "") + ' required></div><div class="form-submit"><button class="btn purple" type="submit" ' + (lock ? "disabled" : "") + '>접속</button></div></form>';
  }
  left += '</section>';
  const name = { school: "학교", vendor: "업체", admin: "관리자" }[role];
  return hero(name + " 화면", name === "관리자" ? "관리자(운영팀) 접속" : name + " 계정으로 접속", role === "school" ? "접속하면 내 사업·프로그램 찾기·견적 협의를 이어서 할 수 있어요." : role === "vendor" ? "접속하면 학교가 보낸 신청을 확인하고 견적을 보낼 수 있어요." : "", "") + '<div class="auth-wrap">' + left + loginInfoPanel(role) + '</div>';
}
function vendorFields(v) {
  return '<div class="form-grid"><div class="field"><label>업체명</label><input name="name" maxlength="40" value="' + h(v.name || "") + '" ' + (v.id ? "disabled" : "") + ' required></div><div class="field"><label>사업자등록번호</label><input name="bizNo" maxlength="12" placeholder="000-00-00000" value="' + h(v.bizNo || "") + '" ' + (v.id ? "disabled" : "") + ' required></div><div class="field"><label>대표자명</label><input name="ceo" maxlength="20" value="' + h(v.ceo || "") + '" required></div><div class="field"><label>담당자명</label><input name="manager" maxlength="20" value="' + h(v.manager || "") + '" required></div><div class="field"><label>업체 대표번호</label><input name="phone" maxlength="20" value="' + h(v.phone || "") + '" placeholder="가상 번호"></div><div class="field"><label>교육 경력(년)</label><input name="years" type="number" min="0" max="60" value="' + h(v.years == null ? "" : v.years) + '"></div><div class="field full"><label>운영 지역</label>' + checkGroup("regions", REGIONS, v.regions || []) + '</div><div class="field full"><label>업체 소개</label><textarea name="summary" maxlength="200">' + h(v.summary || "") + '</textarea></div></div>';
}

/* ============================================================
   학교 페이지
   ============================================================ */
function renderSchool() {
  const me = currentAccount("school"); if (!me) return renderLogin("school");
  const myApps = db.applications.filter(a => a.schoolId === me.id);
  let html = hero("학교 페이지 · " + h(me.name) + " · " + h(teacherName()) + " 선생님", "오늘 할 일", "", "");
  const unread = myApps.reduce((n, a) => n + unreadCount(a, "school"), 0);
  html += renderStats([["견적 확인 필요", myApps.filter(a => a.status === "견적").length, "수락 또는 수정 요청"], ["시간표·서류", myApps.filter(a => a.status === "합의").length, "합의 후 준비 중"], ["확정·수업", myApps.filter(a => ["확정","진행"].includes(a.status)).length, "수업 예정·진행"], ["새 메시지", unread, "업체·운영팀 메시지"]]);
  html += renderTabs([["home", "내 사업·마감일", myProjects(me.id).length || ""], ["find", "프로그램 찾기·신청"], ["mine", "견적 확인·협의", myApps.length], ["profile", "학교 정보"]], ui.schoolTab, "school-tab");
  if (ui.schoolTab === "home") return html + renderProjectHome(me);
  if (ui.schoolTab === "mine") {
    const app = ui.openApp.school && findApp(ui.openApp.school);
    if (app && app.schoolId === me.id) return html + renderAppDetail(app, "school");
    return html + renderAppList(myApps, "school");
  }
  if (ui.schoolTab === "profile") return html + renderSchoolProfile(me);
  html += activeProjectBanner(me);
  html += '<div class="layout"><section class="panel"><h2>요청 조건</h2><p class="panel-intro">학생 이름·연락처는 입력하지 않습니다. 인원은 <b>학년 전체</b> 학생 수로 넣으면 학급당 인원이 자동 계산됩니다.</p><form id="searchForm" novalidate><div class="form-grid">';
  html += '<div class="field"><label for="q-region">운영 지역</label><select id="q-region" name="region">' + optionList(REGIONS, query.region) + '</select></div>';
  html += '<div class="field"><label for="q-grade">대상 학년</label><select id="q-grade" name="grade">' + optionList(Array.from({ length: 12 }, (_, i) => [i + 1, formatGrade(i + 1) + "학년"]), query.grade) + '</select></div>';
  html += '<div class="field"><label for="q-students">학생 수 <span class="em">(학년 전체)</span></label><input id="q-students" name="students" type="number" min="1" max="1000" value="' + h(query.students) + '"></div>';
  html += '<div class="field"><label for="q-classes">학급 수</label><input id="q-classes" name="classes" type="number" min="1" max="30" value="' + h(query.classes) + '"></div>';
  html += '<div class="field full"><label for="q-mode">운영 방식</label><select id="q-mode" name="mode">' + optionList([["class", "학급별 운영 (한 학급씩 따로 수업)"], ["joint", "합반 운영 (학년 전체가 한 번에)"]], query.mode) + '</select><div class="headcount-hint" id="headcountHint">' + headcountHint() + '</div></div>';
  html += '<div class="field full"><label for="q-topic">희망 주제</label><select id="q-topic" name="topic">' + optionList(TOPICS, query.topic) + '</select></div>';
  html += '<div class="field"><label for="q-budget">예산 상한(원)</label><input id="q-budget" name="budget" type="number" min="0" step="10000" value="' + h(query.budget) + '"></div>';
  html += '<div class="field"><label for="q-extra">프로그램 외 비용(원)</label><input id="q-extra" name="extraCost" type="number" min="0" step="10000" value="' + h(query.extraCost || 0) + '" title="버스 임차·입장료 등"><span class="field-note">버스 임차·입장료 등 · 예산에서 먼저 뺍니다</span></div>';
  html += '<div class="field"><label for="q-sessions">학급당 차시(선택)</label><input id="q-sessions" name="sessions" type="number" min="1" max="30" value="' + h(query.sessions) + '" placeholder="기본 차시"></div>';
  html += '<div class="field"><label for="q-date">희망 시작일(선택)</label><input id="q-date" name="date" type="date" value="' + h(query.date) + '"></div>';
  html += '</div><p class="field-note" style="margin-top:8px">조건을 바꾸면 결과가 바로 다시 계산됩니다. 계산은 AI가 아닌 공개 규칙으로 합니다.</p></form></section><section class="stack" id="resultsArea">' + renderSearchResults() + '</section></div>';
  return html;
}
function headcountHint() {
  const s = Math.max(1, Number(query.students) || 1), c = Math.max(1, Number(query.classes) || 1), per = Math.ceil(s / c);
  return query.mode === "joint" ? "합반: 1회 수업에 " + s + "명이 함께 참여 → 프로그램 회당 정원과 비교합니다." : "학년 전체 " + s + "명 ÷ " + c + "학급 = 학급당 약 " + per + "명 → 1회 수업 " + per + "명 기준으로 정원과 비교합니다.";
}
function renderSearchResults() {
  const results = filteredResults();
  const scoreCount = {}; results.forEach(r => { scoreCount[r.score] = (scoreCount[r.score] || 0) + 1; });
  results.forEach(r => { r.tied = sortBy === "score" && scoreCount[r.score] > 1; });
  const fitN = results.filter(r => r.allFit).length;
  const hasBudget = Number(query.budget) > 0, pb = programBudget(query);
  let html = '<section class="panel"><div class="results-head"><div><h2>조건에 맞는 프로그램</h2><p>관리자 승인을 받은 프로그램 ' + visiblePrograms().length + '개를 같은 기준으로 비교합니다.' + (hasBudget && Number(query.extraCost) > 0 ? ' 프로그램에 쓸 수 있는 예산 <b>' + money(pb) + '</b> (상한 ' + money(query.budget) + ' − 외 비용 ' + money(query.extraCost) + ')' : '') + '</p></div><select class="control" id="sortBy" aria-label="정렬">' + optionList([["score", "추천 점수순"], ["cost", "예상 금액순"]], sortBy) + '</select></div>';
  html += '<div class="notice-card"><strong>추천 점수 = 지역 20 · 주제 25 · 학년 15 · 회당 인원 15 · 예산 20 · 요일 5 (100점)</strong>점수가 같으면 <b>예상 금액이 낮은 순</b>으로 보여 줍니다. 1회 수업 인원이 회당 정원을 넘거나 학년이 맞지 않으면 최대 60점으로 제한하고, 조건을 하나라도 벗어나면 ‘조건 밖 대안’으로 표시합니다. 업체 구독·수수료는 점수에 들어가지 않습니다.</div>';
  html += '<div class="toolbar"><span class="label">필터</span>' + [["region", "운영 지역 일치"], ["topic", "주제 일치"], ["grade", "학년 적합"], ["capacity", "회당 인원 수용"], ["budget", "예산 안"]].map(f => '<label class="checkline"><input type="checkbox" data-filter="' + f[0] + '" ' + (filters[f[0]] ? "checked" : "") + '>' + f[1] + '</label>').join("") + '<span class="grow"></span><span class="small-muted">조건 충족 ' + fitN + '개 · 조건 밖 대안 ' + (results.length - fitN) + '개</span></div>';
  if (!results.length) html += '<div class="empty">선택한 필터에 맞는 프로그램이 없습니다.<br>필터나 운영 방식을 조정해 보세요.</div>';
  html += '<div class="result-list">' + results.map(renderProgramCard).join("") + '</div>';
  html += '<div class="result-foot"><span>예상액 = 강사비(1차시 단가 × 차시 × 그룹) + 재료비/렌털비</span><span>업체 최종 견적과 다를 수 있음</span></div>';
  if (compareIds.length) html += renderCompare();
  return html + '</section>';
}
function filteredResults() {
  return rankedResults.filter(r => !(filters.region && !r.regionFit) && !(filters.topic && !r.topicFit) && !(filters.grade && !r.gradeFit) && !(filters.capacity && !r.capacityFit) && !(filters.budget && !r.budgetFit))
    .sort((a, b) => sortBy === "cost" ? a.plan.total - b.plan.total || b.score - a.score : b.score - a.score || a.plan.total - b.plan.total);
}
function renderProgramCard(r) {
  const p = r.program, v = r.vendor, e = r.plan, sel = compareIds.includes(p.id);
  const tags = [];
  if (!r.allFit) tags.push('<span class="tag bad">조건 밖 대안</span>');
  if (p.kind === "강사 초청형") tags.push('<span class="tag blue">강사 초청형</span>');
  tags.push(r.regionFit ? '<span class="tag good">지역 운영 범위</span>' : '<span class="tag warn">지역 별도 확인</span>');
  tags.push(r.gradeFit ? '<span class="tag good">학년 적합</span>' : '<span class="tag bad">학년 범위 밖</span>');
  tags.push(r.capacityFit ? '<span class="tag good">회당 ' + e.headcount + '명 / 정원 ' + e.cap + '명</span>' : '<span class="tag bad">회당 ' + e.headcount + '명 &gt; 정원 ' + e.cap + '명 · 분반 필요</span>');
  tags.push(!r.hasDate ? '<span class="tag">희망일 미입력 · 요일 무관</span>' : r.dayFit ? '<span class="tag good">희망 요일 운영</span>' : '<span class="tag warn">희망 요일 운영 안 함</span>');
  if (!r.budgetFit) tags.push('<span class="tag warn">예산 초과</span>');
  if (r.tied) tags.push('<span class="tag blue">동점 · 예상 금액 낮은 순</span>');
  tags.push('<span class="tag">' + h(p.topic) + '</span>');
  return '<article class="program-card ' + (sel ? "selected" : "") + '"><div class="score-ring" style="--score:' + r.score + '" aria-label="추천 점수 ' + r.score + '점"><span>' + r.score + '</span></div><div class="program-main"><h3 class="program-title">' + h(p.title) + '</h3><div class="program-vendor">' + h(v.name) + ' ' + vendorBadge(v.id) + ' · 운영 ' + h(p.regions.join(", ")) + ' · ' + h(p.days.join("·")) + '요일</div><p class="program-desc">' + h(p.summary) + '</p><div class="tags">' + tags.join("") + '</div><div class="score-breakdown"><span>지역 <b>' + r.parts.region + '/20</b></span><span>주제 <b>' + r.parts.topic + '/25</b></span><span>학년 <b>' + r.parts.grade + '/15</b></span><span>인원 <b>' + r.parts.capacity + '/15</b></span><span>예산 <b>' + r.parts.budget + '/20</b></span><span>요일 <b>' + r.parts.schedule + '/5</b></span></div><details><summary>인원·비용 계산 보기</summary><ul><li>대상 ' + formatGrade(p.gradeMin) + '~' + formatGrade(p.gradeMax) + ' · 회당 최대 ' + p.capacity + '명 · 기본 ' + p.sessions + '차시</li><li>운영: ' + (e.mode === "class" ? "학급별 · 학급당 " + e.perClass + "명" : "합반 · " + e.students + "명") + ' → ' + e.groups + '개 그룹 × ' + e.sessions + '차시 = 총 ' + (e.groups * e.sessions) + '회 수업</li><li>강사비: ' + money(p.instructorFee) + ' × ' + e.sessions + '차시 × ' + e.groups + '그룹 = <b>' + money(e.instructor) + '</b></li><li>' + (p.materialType === "없음" ? "재료비·렌털비 없음" : h(p.materialType) + ': ' + money(p.materialFee) + ' × ' + e.materialQty + (p.materialUnit === "인당" ? "명" : p.materialUnit === "그룹당" ? "그룹" : "식") + ' = <b>' + money(e.material) + '</b>') + '</li></ul></details></div><div class="card-side"><div class="price">' + money(e.total) + '<small>강사비 ' + money(e.instructor) + (e.material ? ' + ' + h(p.materialType) + ' ' + money(e.material) : '') + '</small></div><button class="btn small" type="button" data-action="compare" data-id="' + h(p.id) + '">' + (sel ? "비교에서 빼기" : "비교 담기") + '</button><button class="btn primary small" type="button" data-action="apply" data-id="' + h(p.id) + '">신청하기</button></div></article>';
}
function renderCompare() {
  const sel = rankedResults.filter(r => compareIds.includes(r.program.id)); if (!sel.length) return "";
  const rows = [["업체", r => r.vendor.name], ["점수", r => r.score + "점"], ["유형", r => r.program.kind], ["대상 학년", r => formatGrade(r.program.gradeMin) + "~" + formatGrade(r.program.gradeMax)], ["회당 정원", r => r.program.capacity + "명 (필요 " + r.plan.headcount + "명)"], ["그룹×차시", r => r.plan.groups + "그룹 × " + r.plan.sessions + "차시"], ["강사비", r => money(r.plan.instructor)], ["재료비/렌털비", r => r.program.materialType === "없음" ? "없음" : r.program.materialType + " " + money(r.plan.material)], ["예상 합계", r => money(r.plan.total)]];
  return '<div class="compare-box"><div class="results-head"><div><h3 style="margin:0">선택 프로그램 비교 (' + sel.length + ')</h3></div><button class="btn small" data-action="clear-compare">비교 비우기</button></div><div style="overflow:auto"><table><thead><tr><th>항목</th>' + sel.map(r => '<th>' + h(r.program.title) + '</th>').join("") + '</tr></thead><tbody>' + rows.map(row => '<tr><th>' + row[0] + '</th>' + sel.map(r => '<td>' + h(row[1](r)) + '</td>').join("") + '</tr>').join("") + '</tbody></table></div></div>';
}
function renderSchoolProfile(me) {
  const apps = db.applications.filter(a => a.schoolId === me.id);
  return '<div class="admin-grid"><section class="panel"><h2>학교 정보</h2><p class="panel-intro">학교 단위 계정입니다. 담당 교사가 바뀌어도 신청·협의 기록은 학교에 남습니다. 공개 시연 사이트이므로 실제 연락처는 넣지 마세요.</p><form id="schoolProfileForm"><div class="form-grid"><div class="field full"><label>학교 이름</label><input value="' + h(me.name) + '" disabled></div><div class="field"><label>학교급</label><select name="level">' + optionList(LEVELS, me.level) + '</select></div><div class="field"><label>지역(교육지원청)</label><select name="region">' + optionList(REGIONS, me.region) + '</select></div><div class="field"><label>대표 담당 교사</label><input name="contactName" maxlength="20" value="' + h(me.contactName) + '"></div><div class="field"><label>연락처(계약 업체에만 공개)</label><input name="contactPhone" maxlength="20" value="' + h(me.contactPhone || "") + '"></div><div class="field"><label>새 비밀번호(변경 시)</label><input name="pw" type="password" minlength="4" autocomplete="new-password"></div><div class="field"><label>새 비밀번호 확인</label><input name="pw2" type="password" autocomplete="new-password"></div></div><div class="form-submit"><button class="btn primary" type="submit">저장</button></div></form></section><section class="panel"><h2>우리 학교 기록</h2><table class="data-table"><tbody><tr><th>전체 신청</th><td>' + apps.length + '건</td></tr><tr><th>진행 중</th><td>' + apps.filter(a => !CLOSED.includes(a.status)).length + '건</td></tr><tr><th>완료</th><td>' + apps.filter(a => a.status === "완료").length + '건</td></tr><tr><th>계약(확정 이후) 금액 합계</th><td>' + money(apps.filter(a => CONTRACTED.includes(a.status)).reduce((n, a) => n + agreedTotal(a), 0)) + '</td></tr><tr><th>지금 접속한 교사</th><td>' + h(teacherName()) + '</td></tr></tbody></table><p class="small-muted" style="margin-top:10px">학교 대금은 지금처럼 에듀파인으로 학교가 업체에 직접 지급합니다. 예산잇다는 학교 대금을 다루지 않습니다(정책서).</p></section></div>';
}

/* ============================================================
   업체 페이지
   ============================================================ */
function renderVendor() {
  const me = currentAccount("vendor"); if (!me) return renderLogin("vendor");
  const apps = db.applications.filter(a => a.vendorId === me.id);
  const progs = db.programs.filter(p => p.vendorId === me.id);
  let html = hero("업체 페이지 · " + h(me.name), "오늘 할 일", "", '<button class="btn primary" data-action="new-program">+ 프로그램 등록하기</button>');
  if (me.status !== "승인") html += '<div class="vendor-banner"><b>업체 심사 상태: ' + h(me.status) + '</b> · ' + (me.status === "반려" ? "반려 사유: " + h(me.statusReason || "-") + " · 업체 정보를 고쳐 저장하면 재심사를 요청합니다." : "관리자 승인 전에는 프로그램이 학교 추천에 나오지 않습니다. 프로그램은 미리 등록해 둘 수 있습니다.") + '</div>';
  html += renderStats([["새 신청", apps.filter(a => a.status === "신청" || a.status === "조율").length, "견적 작성 필요"], ["진행 중", apps.filter(a => ["견적","합의","확정","진행"].includes(a.status)).length, "협의·준비·수업"], ["노출 프로그램", progs.filter(p => p.status === "승인" && !p.hidden).length + " / " + progs.length, "심사 중 " + progs.filter(p => p.status === "대기").length + "개"], ["새 메시지", apps.reduce((n, a) => n + unreadCount(a, "vendor"), 0), "학교·운영팀 메시지"]]);
  html += renderTabs([["inbox", "받은 신청·견적 보내기", apps.length], ["programs", "내 프로그램", progs.length], ["report", "지역 수요 리포트" + (me.subscribed || vendorRecord(me.id).certified ? "" : " (구독·인증)")], ["profile", "업체 정보"]], ui.vendorTab, "vendor-tab");
  if (ui.vendorTab === "report") return html + renderDemandReport(me);
  if (ui.vendorTab === "inbox") {
    const app = ui.openApp.vendor && findApp(ui.openApp.vendor);
    if (app && app.vendorId === me.id) return html + renderAppDetail(app, "vendor");
    return html + renderAppList(apps, "vendor");
  }
  if (ui.vendorTab === "programs") return html + renderVendorPrograms(me, progs);
  return html + vendorRecordPanel(me) + '<section class="panel" style="margin-top:14px"><h2>업체 정보</h2><p class="panel-intro">업체명·사업자등록번호 변경은 관리자 재승인이 필요합니다(정책서). 상태: ' + h(me.status) + ' · 가입 ' + fmtD(me.createdAt) + '</p><form id="vendorProfileForm">' + vendorFields(me) + '<div class="form-grid" style="margin-top:11px"><div class="field"><label>새 비밀번호(변경 시)</label><input name="pw" type="password" minlength="4" autocomplete="new-password"></div><div class="field"><label>새 비밀번호 확인</label><input name="pw2" type="password" autocomplete="new-password"></div></div><div class="form-submit"><button class="btn primary" type="submit">' + (me.status === "반려" ? "수정 후 재심사 요청" : "저장") + '</button></div></form></section>';
}
function vendorRecordPanel(me) {
  const r = vendorRecord(me.id), left = Math.max(0, CERTIFIED_MIN - r.done);
  return '<section class="panel"><h2>예산잇다 실적과 수수료</h2><div class="app-details four"><div class="app-detail"><span>예산잇다 계약</span><b>' + r.contracted + '건</b></div><div class="app-detail"><span>수업 완료</span><b>' + r.done + '건</b></div><div class="app-detail"><span>후기</span><b>' + (r.reviews ? '★' + r.avg + ' (' + r.reviews + '건)' : '아직 없음') + '</b></div><div class="app-detail"><span>인증 업체</span><b>' + (r.certified ? '✔ 인증됨' : '수업 완료 ' + left + '건 더') + '</b></div></div>' +
    '<p class="panel-intro" style="margin:10px 0 6px">실적·후기·인증 배지는 <b>예산잇다에서 맺은 계약만</b> 반영됩니다. 학교 추천 목록에 업체 이름과 함께 표시됩니다.</p>' +
    '<table class="data-table"><thead><tr><th>계약 수수료</th><th class="num">요율</th></tr></thead><tbody><tr><td>학교와 첫 계약</td><td class="num">' + pct(FEE_RATES.first) + '</td></tr><tr><td>같은 학교와 재계약</td><td class="num">' + pct(FEE_RATES.repeat) + '</td></tr></tbody></table></section>';
}
function renderVendorPrograms(me, progs) {
  const tone = { "승인": "good", "대기": "warn", "반려": "bad" };
  return '<section class="panel"><div class="results-head"><div><h2>내 프로그램</h2><p>등록 → 관리자 심사 → 승인되면 학교 추천에 노출됩니다. 승인된 프로그램을 수정하면 다시 심사합니다.</p></div><button class="btn primary small" data-action="new-program">+ 새 프로그램 등록</button></div><div class="application-list">' + (progs.length ? progs.map(p => '<div class="app-card"><div class="app-top"><div><h3>' + h(p.title) + '</h3><div class="app-meta">' + h(p.kind) + ' · ' + h(p.topic) + ' · ' + h(p.regions.join(", ")) + ' · ' + h(p.days.join("·")) + '요일</div></div><div class="row-flex"><span class="tag ' + tone[p.status] + '">' + (p.status === "대기" ? "심사 중" : p.status) + '</span>' + (p.status === "승인" ? '<span class="tag ' + (p.hidden ? "warn" : "good") + '">' + (p.hidden ? "노출 중지" : "학교에 노출") + '</span>' : '') + '</div></div><div class="app-details four"><div class="app-detail"><span>대상 학년</span><b>' + formatGrade(p.gradeMin) + '~' + formatGrade(p.gradeMax) + '</b></div><div class="app-detail"><span>회당 정원 · 기본 차시</span><b>' + p.capacity + '명 · ' + p.sessions + '차시</b></div><div class="app-detail"><span>강사비</span><b>' + money(p.instructorFee) + ' / 1차시·1그룹</b></div><div class="app-detail"><span>재료비·렌털비</span><b>' + h(materialLabel(p)) + '</b></div></div>' + (p.status === "반려" ? '<div class="cancel-banner"><b>반려 사유:</b> ' + h(p.rejectReason) + '</div>' : '') + (p.hidden && p.hideReason ? '<div class="cancel-banner"><b>노출 중지 사유:</b> ' + h(p.hideReason) + '</div>' : '') + '<p class="small-muted">' + h(p.summary) + '</p><div class="app-actions"><button class="btn small" data-action="edit-program" data-id="' + p.id + '">수정</button>' + (p.status === "승인" ? '<button class="btn small" data-action="toggle-hidden" data-id="' + p.id + '">' + (p.hidden ? "다시 노출" : "숨기기") + '</button>' : '<button class="btn small" data-action="delete-program" data-id="' + p.id + '">삭제</button>') + '</div></div>').join("") : '<div class="empty">아직 등록한 프로그램이 없습니다.</div>') + '</div></section>';
}

/* ============================================================
   신청 목록 (학교·업체·관리자 공용)
   ============================================================ */
function renderAppList(apps, viewer, opts) {
  opts = opts || {};
  const f = ui.listFilter[viewer] || "";
  const list = apps.filter(a => !f || a.status === f).sort((a, b) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)));
  let html = '<section class="panel"><div class="results-head"><div><h2>' + (opts.title || (viewer === "vendor" ? "받은 신청" : viewer === "school" ? "우리 학교 신청" : "전체 신청")) + '</h2><p>카드를 열면 견적 협의·메시지·시간표·서류를 한 곳에서 처리합니다.</p></div><select class="control" data-list-filter="' + viewer + '" style="width:auto"><option value="">전체 상태</option>' + Object.keys(APP_STATUS).map(s => '<option value="' + s + '" ' + (f === s ? "selected" : "") + '>' + APP_STATUS[s].label + '</option>').join("") + '</select></div><div class="application-list">';
  if (!list.length) html += '<div class="empty">' + (viewer === "school" ? "아직 신청이 없습니다. ‘프로그램 찾기·신청’에서 신청해 보세요." : viewer === "vendor" ? "아직 받은 신청이 없습니다." : "신청이 없습니다.") + '</div>';
  html += list.map(a => {
    const amt = displayAmount(a), un = unreadCount(a, viewer);
    const lq = a.status === "견적" ? quoteValidity(latestQuote(a)) : null;
    const flags = viewer === "admin" ? adminFlags(a) : [];
    return '<article class="app-card' + (a.sample ? ' is-sample' : '') + '"><div class="app-top"><div><h3>' + h(a.programTitle) + (un ? '<span class="unread">새 ' + un + '</span>' : '') + (a.sample ? ' <span class="tag gray" title="초기화할 때 미리 넣어 둔 예시 신청">예시 데이터</span>' : '') + '</h3><div class="app-meta">' + h(a.schoolName) + ' · ' + h(a.vendorName) + ' · 신청 ' + fmtD(a.createdAt) + '</div></div><div class="row-flex">' + flags.map(x => '<span class="tag ' + x.tone + '">' + h(x.label) + '</span>').join("") + (lq && lq.label && viewer !== "admin" ? '<span class="tag ' + lq.tone + '">견적 ' + h(lq.label) + '</span>' : '') + renderStatus(a.status) + '</div></div><div class="app-details"><div class="app-detail"><span>대상</span><b>' + formatGrade(a.grade) + '학년 ' + a.students + '명 / ' + a.classes + '학급 · ' + (a.mode === "class" ? "학급별" : "합반") + '</b></div><div class="app-detail"><span>' + amt[1] + '</span><b>' + money(amt[0]) + '</b></div><div class="app-detail"><span>다음 할 일</span><b>' + h(nextAction(a, viewer)) + '</b></div></div><div class="app-actions"><button class="btn primary small" data-action="open-app" data-id="' + a.id + '">열기</button></div></article>';
  }).join("");
  return html + '</div></section>';
}

/* ============================================================
   신청 상세: 협의·메시지 / 시간표 / 서류 / 이력
   ============================================================ */
function renderAppDetail(app, viewer) {
  const st = APP_STATUS[app.status] || { step: 0 };
  const amt = displayAmount(app), r = readiness(app);
  let html = '<section class="panel"><div class="detail-head"><div><button class="btn small" data-action="close-app">← 목록</button><h2>' + h(app.programTitle) + '</h2><div class="app-meta">' + h(app.schoolName) + ' · ' + h(app.vendorName) + ' · 신청 ' + fmtD(app.createdAt) + (app.kind === "강사 초청형" ? ' · <span class="tag blue">강사 초청형</span>' : '') + '</div></div>' + renderStatus(app.status) + '</div>';
  html += '<div class="stepper">' + STEPS.map((s, i) => '<div class="step ' + (st.step < 0 ? "" : i < st.step || st.step === 6 ? "done" : i === st.step ? "now" : "") + '">' + (i + 1) + '. ' + s + '</div>').join("") + '</div>';
  html += '<div class="app-details four"><div class="app-detail"><span>대상</span><b>' + formatGrade(app.grade) + '학년 ' + app.students + '명 / ' + app.classes + '학급</b></div><div class="app-detail"><span>운영</span><b>' + (app.mode === "class" ? "학급별 · 학급당 " + app.perClass + "명" : "합반") + ' · ' + app.groups + '그룹 × ' + app.sessions + '차시</b></div><div class="app-detail"><span>' + amt[1] + '</span><b>' + money(amt[0]) + '</b></div><div class="app-detail"><span>학교 제시 예산</span><b>' + (app.offerBudget ? money(app.offerBudget) : "미제시") + '</b></div></div>';
  if (app.sample) html += '<p class="small-muted" style="margin:8px 0 0">ⓘ 초기화할 때 미리 넣어 둔 <b>예시 신청</b>입니다. 시연 중에 새로 신청한 건과는 별개입니다.</p>';
  if (app.rejectReason) html += '<div class="cancel-banner"><b>업체 거절 사유:</b> ' + h(app.rejectReason) + '</div>';
  if (app.closeReason) html += '<div class="cancel-banner"><b>종료 사유(운영팀):</b> ' + h(app.closeReason) + '</div>';
  if (app.cancelRequest) html += '<div class="cancel-banner"><b>취소 요청(' + sideLabel(app.cancelRequest.by) + '):</b> ' + h(app.cancelRequest.reason) + '</div>';
  if (app.status === "견적") {
    const v = quoteValidity(latestQuote(app));
    if (v.expired || (v.days != null && v.days <= 1)) html += '<div class="cancel-banner"><b>⏰ 견적·일정 ' + h(v.label) + '</b> · ' + (v.expired ? (viewer === "vendor" ? "학교가 수락할 수 없습니다. 일정을 다시 확인해 재견적을 보내 주세요." : "업체가 일정을 보장하지 않습니다. 수정 요청으로 재견적을 받으세요.") : "기간 안에 수락하지 않으면 업체가 일정을 다른 학교에 배정할 수 있습니다.") + '</div>';
  }
  html += contactBox(app, viewer);
  if (viewer === "school" && !["거절","취소","만료"].includes(app.status)) html += platformDocsCard(app);
  if (viewer === "school" && app.projectId && findProject(app.projectId)) html += '<p class="small-muted" style="margin:8px 0 0">📁 연결된 사업: <button class="link-btn" data-action="open-project" data-id="' + h(app.projectId) + '" data-tab="record">' + h(findProject(app.projectId).title) + '</button></p>';
  if (viewer === "admin") html += adminAppPanel(app);
  if (app.status === "합의") html += '<div class="notice-card"><strong>계약·수업 확정까지 남은 일</strong><ul class="todo"><li class="' + (r.slotsTotal && r.scheduleOk === r.slotsTotal ? "done" : "") + '">시간표 양측 확인 ' + r.scheduleOk + '/' + r.slotsTotal + '</li><li class="' + (r.hasInstructor ? "done" : "") + '">업체 강사 등록</li><li class="' + (r.docsTotal && r.docsOk === r.docsTotal ? "done" : "") + '">서류 확인 ' + r.docsOk + '/' + r.docsTotal + '</li></ul></div>';
  const acts = detailActions(app, viewer, r);
  if (acts) html += '<div class="app-actions">' + acts + '</div>';
  html += '</section>';
  const un = unreadCount(app, viewer);
  const agreed = !PRE_AGREE.includes(app.status) && !!app.schedule;
  html += '<div style="margin-top:14px">' + renderTabs([["talk", "협의·메시지", un ? ("새 " + un) : ""], ["schedule", "시간표" + (agreed ? "" : " 🔒")], ["docs", "서류" + (agreed ? "" : " 🔒"), agreed ? (r.docsOk + "/" + r.docsTotal) : ""], ["history", "진행 이력"]], ui.detailTab, "detail-tab") + '</div>';
  if (ui.detailTab === "talk") html += renderThread(app, viewer);
  else if (ui.detailTab === "schedule") html += agreed ? renderSchedule(app, viewer) : lockedPanel("시간표");
  else if (ui.detailTab === "docs") html += agreed ? renderDocs(app, viewer) : lockedPanel("서류");
  else html += renderHistory(app);
  return html;
}
function contactBox(app, viewer) {
  if (!contactOpen(app)) return viewer === "admin" ? "" : ["거절","취소","만료"].includes(app.status) ? "" : '<div class="lock-note">🔒 <b>연락처는 계약·수업 확정 뒤에 공개됩니다.</b> 그전까지는 아래 메시지로 대화해 주세요. 메시지에 쓴 전화번호·이메일·메신저 아이디는 자동으로 가려집니다.</div>';
  const v = vendorById(app.vendorId), s = schoolById(app.schoolId);
  const vendorLine = '<div><span class="small-muted">업체 담당</span><br><b>' + h(v.manager || "-") + '</b> · ' + h(v.phone || "-") + '</div>';
  const schoolLine = '<div><span class="small-muted">학교 담당</span><br><b>' + h(app.teacherName || s.contactName || "-") + ' 선생님</b> · ' + h(s.contactPhone || "-") + '</div>';
  return '<div class="contact-box">' + (viewer === "school" ? vendorLine : viewer === "vendor" ? schoolLine : schoolLine + vendorLine) + '<span class="small-muted">계약 확정 후 공개된 연락처(가상)</span></div>';
}
/* 예산잇다로 계약하면 자동으로 준비되는 행정 서류 */
function platformDocsCard(app) {
  const agreed = !PRE_AGREE.includes(app.status);
  const items = [["📄", "선정 사유서", "공개 배점·후보 비교·선정 사유를 담은 초안"], ["📊", "견적 비교", "추천 후보와 합의 견적 금액 비교"], ["💬", "협의 기록", "견적·수정 요청·합의 과정을 날짜순으로"], ["✅", "서류 체크리스트", "강사 서류·시간표 확인 현황"]];
  return '<div class="platform-docs"><div class="pd-head"><b>예산잇다에서 계약하면 자동으로 준비돼요</b><span class="tag ' + (agreed ? "good" : "gray") + '">' + (agreed ? "지금 받을 수 있음" : "견적 합의 후 생성") + '</span></div><ul>' + items.map(i => '<li><span aria-hidden="true">' + i[0] + '</span><span><b>' + i[1] + '</b> ' + i[2] + '</span></li>').join("") + '</ul><p class="small-muted">따로 계약하면 이 서류를 직접 작성해야 합니다.</p></div>';
}
function vendorBadge(vendorId) {
  const r = vendorRecord(vendorId);
  if (!r.contracted && !r.reviews) return '<span class="vbadge new">예산잇다 신규</span>';
  return (r.certified ? '<span class="vbadge cert">✔ 인증 업체</span>' : '') + '<span class="vbadge">예산잇다 계약 ' + r.contracted + '건' + (r.reviews ? ' · 후기 ★' + r.avg + ' (' + r.reviews + ')' : '') + '</span>';
}
function lockedPanel(what) { return '<section class="panel"><div class="empty">' + what + '는 견적이 합의된 뒤에 열립니다.<br>학교가 업체 견적을 수락하면 시간표 조정과 서류 교환이 시작됩니다.</div></section>'; }
function detailActions(app, viewer, r) {
  let a = ""; const id = h(app.id);
  if (viewer === "admin") return "";
  if (app.cancelRequest) {
    if (app.cancelRequest.by !== viewer) a += '<button class="btn danger small" data-action="resolve-cancel" data-id="' + id + '" data-answer="agree">취소에 동의</button><button class="btn small" data-action="resolve-cancel" data-id="' + id + '" data-answer="deny">취소 요청 거절</button>';
    else a += '<span class="tag warn">상대 응답 대기 · 운영팀이 중재할 수 있습니다</span>';
    return a;
  }
  if (viewer === "school") {
    if (app.status === "견적") { const v = quoteValidity(latestQuote(app)); a += '<button class="btn primary small" data-action="accept-quote" data-id="' + id + '" ' + (v.expired ? 'disabled title="유효기간이 지난 견적은 수락할 수 없습니다"' : '') + '>최신 견적 수락</button><button class="btn small" data-action="counter" data-id="' + id + '">' + (v.expired ? "재견적 요청" : "수정 요청") + '</button>'; }
    if (PRE_AGREE.includes(app.status)) a += '<button class="btn small" data-action="cancel-before" data-id="' + id + '">신청 취소</button>';
    if (app.status === "합의") a += '<button class="btn primary small" data-action="finalize" data-id="' + id + '" ' + (r.ready ? "" : 'disabled title="시간표·강사·서류가 모두 완료되어야 합니다"') + '>계약·수업 확정</button>';
    if (app.status === "진행") a += '<button class="btn primary small" data-action="complete" data-id="' + id + '">수업 완료·후기</button>';
    if (!PRE_AGREE.includes(app.status) && !["거절", "취소", "만료"].includes(app.status)) a += '<button class="btn small" data-action="selection-doc" data-id="' + id + '">📄 선정 사유서</button>';
  } else {
    if (app.status === "신청" || app.status === "조율") a += '<button class="btn primary small" data-action="quote" data-id="' + id + '">' + (app.status === "조율" ? "재견적 보내기" : "견적 보내기") + '</button>';
    if (app.status === "견적") a += '<button class="btn small" data-action="quote" data-id="' + id + '">견적 고쳐서 다시 보내기</button>';
    if (PRE_AGREE.includes(app.status)) a += '<button class="btn danger small" data-action="reject" data-id="' + id + '">신청 거절</button>';
    if (app.status === "확정") a += '<button class="btn primary small" data-action="start-class" data-id="' + id + '">수업 시작 기록</button>';
  }
  if (["합의","확정","진행"].includes(app.status)) a += '<button class="btn small" data-action="request-cancel" data-id="' + id + '">취소 요청</button>';
  return a;
}
/* 관리자 전용: 신청 관리 버튼 */
function adminAppPanel(app) {
  const id = h(app.id), closed = CLOSED.includes(app.status);
  let b = '<button class="btn small purple" data-action="admin-notice" data-id="' + id + '">운영 안내 보내기</button>';
  if (app.status === "신청" || app.status === "조율") b += '<button class="btn small" data-action="admin-nudge" data-id="' + id + '" data-to="vendor">업체에 응답 요청</button>';
  if (app.status === "견적") b += '<button class="btn small" data-action="admin-nudge" data-id="' + id + '" data-to="school">학교에 응답 요청</button>';
  if (app.cancelRequest) b += '<button class="btn small danger" data-action="admin-cancel-decide" data-id="' + id + '" data-answer="cancel">중재: 취소 처리</button><button class="btn small" data-action="admin-cancel-decide" data-id="' + id + '" data-answer="keep">중재: 계속 진행</button>';
  if (PRE_AGREE.includes(app.status)) b += '<button class="btn small" data-action="admin-expire" data-id="' + id + '">기한 만료로 종료</button>';
  if (CONTRACTED.includes(app.status)) {
    const fee = app.fee || { status: "청구 전" };
    if (fee.status === "청구 전") b += '<button class="btn small purple" data-action="fee-bill" data-id="' + id + '">수수료 청구 (' + money(feeAmount(app)) + ')</button>';
    if (fee.status === "청구됨") b += '<button class="btn small purple" data-action="fee-paid" data-id="' + id + '">수수료 납부 확인</button>';
  }
  b += '<button class="btn small" data-action="admin-note" data-id="' + id + '">내부 메모</button>';
  const flags = adminFlags(app);
  return '<div class="admin-box"><div class="row-flex" style="justify-content:space-between"><b>운영팀 관리</b><span class="row-flex">' + flags.map(x => '<span class="tag ' + x.tone + '">' + h(x.label) + '</span>').join("") + (CONTRACTED.includes(app.status) ? '<span class="tag">수수료 ' + h(feeRateLabel(app)) + ' ' + money(feeAmount(app)) + ' · ' + h((app.fee && app.fee.status) || "청구 전") + '</span>' : '') + '</span></div>' + (app.adminNote ? '<p class="small-muted" style="margin:6px 0 0">📝 내부 메모(학교·업체에 안 보임): ' + h(app.adminNote) + '</p>' : '') + '<div class="app-actions">' + (closed && !CONTRACTED.includes(app.status) ? '<button class="btn small purple" data-action="admin-note" data-id="' + id + '">내부 메모</button>' : b) + '</div><p class="small-muted" style="margin:6px 0 0">관리자는 견적·일정을 대신 제안하거나 학교 계약을 대신하지 않습니다. 모든 처리는 사유와 함께 진행 이력·운영 기록에 남습니다.</p></div>';
}
function quoteTable(q) {
  const t = quoteTotals(q);
  const unitWord = q.materialUnit === "인당" ? "명" : q.materialUnit === "그룹당" ? "그룹" : "식";
  return '<table class="quote-table"><tr><td>강사비<br><span class="small-muted">' + money(q.instructorUnit) + ' × ' + q.sessions + '차시 × ' + q.groups + '그룹</span></td><td>' + money(t.instructorTotal) + '</td></tr>' + (q.materialType === "없음" ? '<tr><td>재료비·렌털비</td><td>없음</td></tr>' : '<tr><td>' + h(q.materialType) + '<br><span class="small-muted">' + money(q.materialUnitPrice) + ' × ' + t.materialQty + unitWord + '</span></td><td>' + money(t.materialTotal) + '</td></tr>') + (t.etc ? '<tr><td>' + h(q.etcLabel || "기타") + '</td><td>' + money(t.etc) + '</td></tr>' : '') + '<tr class="total"><td>합계</td><td>' + money(t.total) + '</td></tr></table>';
}
function renderThread(app, viewer) {
  const lq = latestQuote(app);
  let html = '<section class="panel"><div class="results-head"><div><h2>견적 협의 · 메시지</h2><p>업체 견적 → 학교 수정 요청 → 업체 재견적을 합의될 때까지 반복할 수 있습니다. 메시지로 자유롭게 문의하세요.</p></div></div><div class="thread" id="thread">';
  html += app.thread.map(t => {
    if (t.type === "system") return '<div class="bubble system">' + h(t.text) + ' · ' + fmtDT(t.at) + '</div>';
    if (t.type === "admin") return '<div class="bubble admin"><div class="who">운영팀 안내 · ' + fmtDT(t.at) + '</div>' + h(t.text) + '</div>';
    const side = viewer === "admin" ? (t.by === "school" ? "theirs" : "mine") : (t.by === viewer ? "mine" : "theirs");
    const who = (t.by === "school" ? "학교 · " + (t.name || app.schoolName) : "업체 · " + app.vendorName) + " · " + fmtDT(t.at);
    if (t.type === "request") return '<div class="bubble card-like ' + side + '"><div class="who">' + h(who) + '</div><span class="quote-kind">신청</span><b>' + h(app.programTitle) + '</b><table class="quote-table"><tr><td>학교 제시 예산</td><td>' + (t.offerBudget ? money(t.offerBudget) : "미제시") + '</td></tr><tr><td>시스템 예상액</td><td>' + money(app.estimate.total) + '</td></tr><tr><td>희망 시작일</td><td>' + h(dateLabel(t.wishDate)) + '</td></tr><tr><td>희망 요일 · 교시</td><td>' + h((t.wishDays || []).join("·") || "무관") + ' · ' + h((t.wishPeriods || []).join(",") || "무관") + '교시</td></tr></table>' + (t.text ? '<div>' + h(t.text) + '</div>' : '') + '</div>';
    if (t.type === "quote") {
      const isLatest = lq && lq.id === t.id, isAgreed = app.agreedQuoteId === t.id, v = quoteValidity(t);
      let b = '<div class="bubble card-like ' + side + '"><div class="who">' + h(who) + '</div><span class="quote-kind">' + (t.revision > 1 ? "재견적 #" + t.revision : "견적") + '</span>' + (isAgreed ? '<span class="tag good">합의된 견적</span>' : (!isLatest ? '<span class="tag">이전 견적</span>' : (v.label ? '<span class="tag ' + v.tone + '">' + h(v.label) + '</span>' : ''))) + quoteTable(t) + (t.text ? '<div>' + h(t.text) + '</div>' : '');
      if (isLatest && viewer === "school" && app.status === "견적" && !app.cancelRequest) b += '<div class="actions"><button class="btn primary small" data-action="accept-quote" data-id="' + app.id + '" ' + (v.expired ? "disabled" : "") + '>이 견적 수락</button><button class="btn small" data-action="counter" data-id="' + app.id + '">' + (v.expired ? "재견적 요청" : "수정 요청") + '</button></div>';
      return b + '</div>';
    }
    if (t.type === "counter") return '<div class="bubble card-like ' + side + '"><div class="who">' + h(who) + '</div><span class="quote-kind">수정 요청</span>' + (t.wantTotal ? '<b>희망 합계 ' + money(t.wantTotal) + '</b>' : '') + (t.items && t.items.length ? '<div class="tags" style="margin:6px 0">' + t.items.map(i => '<span class="tag warn">' + h(i) + '</span>').join("") + '</div>' : '') + '<div>' + h(t.text) + '</div></div>';
    return '<div class="bubble ' + side + '"><div class="who">' + h(who) + '</div>' + h(t.text) + '</div>';
  }).join("");
  html += '</div>';
  if (viewer !== "admin" && !CLOSED.includes(app.status)) html += '<div class="composer"><textarea id="msgText" maxlength="1000" placeholder="메시지를 입력하세요 (Ctrl+Enter 전송). 학생 개인정보·주민번호·계좌번호는 쓰지 마세요.' + (contactOpen(app) ? '' : ' 계약 확정 전에는 연락처가 자동으로 가려집니다.') + '"></textarea><button class="btn primary" data-action="send-msg" data-id="' + app.id + '">보내기</button></div>';
  else if (viewer === "admin") html += '<p class="small-muted">관리자는 분쟁 확인 목적으로 열람합니다. 안내가 필요하면 위의 ‘운영 안내 보내기’를 쓰세요.</p>';
  else html += '<p class="small-muted">종료된 신청입니다.</p>';
  return html + '</section>';
}

/* ---------- 시간표 ---------- */
function slotConflicts(slots) {
  const bad = new Set();
  for (let i = 0; i < slots.length; i++) for (let j = i + 1; j < slots.length; j++) {
    const a = slots[i], b = slots[j];
    if (!a.date || !b.date || a.date !== b.date || !a.start || !b.start) continue;
    const a1 = Number(a.start), a2 = a1 + Number(a.span) - 1, b1 = Number(b.start), b2 = b1 + Number(b.span) - 1;
    if (a1 <= b2 && b1 <= a2) { bad.add(a.id); bad.add(b.id); }
  }
  return bad;
}
function renderSchedule(app, viewer) {
  const slots = app.schedule.slots, editable = viewer !== "admin" && app.status === "합의" && !app.cancelRequest;
  const conflicts = slotConflicts(slots), instructors = Math.max(1, (app.instructors || []).length);
  const okN = slots.filter(slotOk).length, mine = slots.filter(s => needsMyOk(s, viewer)).length;
  const prog = programById(app.programId);
  let html = '<section class="panel"><div class="results-head"><div><h2>시간표 조정</h2><p>학급(그룹)별 차시마다 날짜·교시를 정합니다. 한쪽이 입력·수정하면 상대가 확인해야 확정됩니다. 확정 ' + okN + '/' + slots.length + '칸</p></div><div class="row-flex">' + (editable ? '<button class="btn small" data-action="auto-schedule" data-id="' + app.id + '">자동 배치</button>' + (mine ? '<button class="btn primary small" data-action="confirm-all-slots" data-id="' + app.id + '">상대 제안 모두 확인 (' + mine + ')</button>' : '') : '') + (okN ? '<button class="btn small" data-action="export-ics" data-id="' + app.id + '">📅 캘린더(.ics) 받기</button>' : '') + '</div></div>';
  html += '<div class="notice-card"><strong>참고</strong>업체 운영 가능 요일: ' + h(prog ? prog.days.join("·") : "-") + ' · 학교 희망: ' + h((app.wishDays || []).join("·") || "무관") + '요일 ' + h((app.wishPeriods || []).join(",") || "무관") + '교시 · 희망 시작일 ' + h(dateLabel(app.wishDate)) + (conflicts.size ? '<br><b style="color:var(--red)">같은 날 같은 교시에 겹치는 수업 ' + conflicts.size + '칸</b> — 강사 ' + instructors + '명 기준' + (instructors > 1 ? " (강사가 여러 명이면 동시 진행 가능)" : ", 강사를 추가하거나 시간을 옮기세요.") : '') + '</div>';
  html += '<div style="overflow:auto"><table class="slot-table"><thead><tr><th>학급(그룹)</th><th>차시</th><th>날짜</th><th>시작 교시</th><th>교시 수</th><th>상태</th><th></th></tr></thead><tbody>';
  html += slots.map(s => {
    const st = slotOk(s) ? '<span class="tag good">양측 확정</span>' : (!s.date || !s.start) ? '<span class="tag">미정</span>' : '<span class="tag warn">' + sideLabel(s.by) + ' 제안 · ' + sideLabel(other(s.by)) + ' 확인 대기</span>';
    const dis = editable ? "" : "disabled";
    return '<tr class="' + (conflicts.has(s.id) ? "conflict" : "") + '"><td><b>' + h(s.group) + '</b></td><td>' + s.session + '차시</td><td><input type="date" data-slot="' + s.id + '" data-field="date" value="' + h(s.date) + '" ' + dis + '> <span class="small-muted">' + h(dayOf(s.date)) + '</span></td><td><select data-slot="' + s.id + '" data-field="start" ' + dis + '><option value="">-</option>' + optionList(PERIODS.map(p => [p, p + "교시"]), s.start) + '</select></td><td><select data-slot="' + s.id + '" data-field="span" ' + dis + '>' + optionList([[1, "1교시"], [2, "2교시(블록)"]], s.span) + '</select></td><td>' + st + (conflicts.has(s.id) ? ' <span class="tag bad">시간 겹침</span>' : '') + '</td><td>' + (editable && needsMyOk(s, viewer) ? '<button class="btn small" data-action="confirm-slot" data-id="' + app.id + '" data-slot="' + s.id + '">확인</button>' : '') + '</td></tr>';
  }).join("");
  html += '</tbody></table></div>' + renderWeeks(slots, conflicts) + '</section>';
  return html;
}
function renderWeeks(slots, conflicts) {
  const dated = slots.filter(s => s.date && s.start); if (!dated.length) return '<p class="small-muted" style="margin-top:12px">날짜가 정해지면 주간 시간표가 여기에 표시됩니다.</p>';
  const weeks = {};
  dated.forEach(s => { const d = new Date(s.date + "T00:00:00"); const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const k = isoDate(mon); (weeks[k] = weeks[k] || []).push(s); });
  return Object.keys(weeks).sort().map(k => {
    const mon = new Date(k + "T00:00:00"); const days = WEEKDAYS.map((_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return isoDate(d); });
    let g = '<div class="week"><h4>' + (mon.getMonth() + 1) + '월 ' + mon.getDate() + '일 주간</h4><div class="week-grid"><div class="wh">교시</div>' + days.map((d, i) => '<div class="wh">' + WEEKDAYS[i] + ' ' + dateLabel(d).split("(")[0] + '</div>').join("");
    PERIODS.forEach(p => { g += '<div class="wh">' + p + '</div>' + days.map(d => '<div>' + weeks[k].filter(s => s.date === d && Number(s.start) <= p && p < Number(s.start) + Number(s.span)).map(s => '<span class="chip ' + (conflicts.has(s.id) ? "clash" : slotOk(s) ? "ok" : "wait") + '">' + h(s.group) + ' ' + s.session + '차시</span>').join("") + '</div>').join(""); });
    return g + '</div></div>';
  }).join("") + '<p class="small-muted">초록: 양측 확정 · 노랑: 확인 대기 · 빨강: 시간 겹침</p>';
}

/* ---------- 서류 체크리스트 ---------- */
function renderDocs(app, viewer) {
  const canEdit = viewer !== "admin" && ["합의","확정","진행"].includes(app.status);
  let html = '<section class="panel"><div class="results-head"><div><h2>서류 체크리스트</h2><p>계약에 필요한 서류를 한 카드에서 챙깁니다. 제출 → 받는 쪽 확인 → 완료. 민감 서류는 플랫폼에 올리지 않고 ‘제출 완료’만 표시합니다.</p></div></div>';
  html += '<details class="privacy-box" ' + (viewer === "vendor" ? "open" : "") + '><summary><b>🔒 개인정보 처리 원칙 (정책서 기준)</b></summary><ul><li><b>주민등록번호·통장 사본은 받지 않습니다.</b> 강사료 지급 서류는 학교 행정실 안내에 따라 공문·업무메일로 직접 제출하고, 여기에는 ‘제출 완료’만 표시합니다.</li><li><b>성범죄 경력 조회</b>는 학교가 조회한 뒤 ‘조회 완료’ 여부만 남기고 결과 문서는 저장하지 않습니다.</li><li><b>열람 범위:</b> 서류는 해당 신청의 학교·업체만 봅니다. 관리자는 제출 상태만 봅니다.</li><li><b>시제품 한계:</b> 파일 본문은 서버에 올리지 않고 올린 사람의 탭 메모리에만 둡니다(파일명·크기만 공유). 실서비스는 암호화 저장소·짧은 만료 링크가 필요합니다.</li><li><b>메시지 금지:</b> 주민번호·계좌번호를 채팅에 쓰지 마세요.</li></ul></details>';
  html += '<div class="doc-section"><h3>학교가 준비</h3>' + app.docs.filter(d => d.owner === "school" && !d.instructorId).map(d => docRow(app, d, viewer, canEdit)).join("") + '</div>';
  html += '<div class="doc-section"><h3>업체(강사)가 준비</h3>';
  if (viewer === "vendor" && canEdit) html += '<form id="instructorForm" data-id="' + app.id + '" class="row-flex"><input class="control" name="iname" maxlength="20" placeholder="강사 이름 (가상, 예: 홍길동)" style="max-width:240px" required><button class="btn small primary" type="submit">+ 강사 추가</button><span class="small-muted">강사마다 서류 칸이 생깁니다. 동시에 여러 학급을 맡으면 강사를 추가하세요.</span></form>';
  if (!app.instructors.length) html += '<div class="empty" style="margin-top:10px">아직 등록된 강사가 없습니다.' + (viewer === "vendor" ? " 위에서 강사를 추가하세요." : " 업체가 강사를 등록하면 서류 칸이 생깁니다.") + '</div>';
  app.instructors.forEach(ins => {
    const docs = app.docs.filter(d => d.instructorId === ins.id);
    html += '<div class="instructor-card"><div class="ihead"><b>강사 · ' + h(ins.name) + '</b><span class="row-flex"><span class="small-muted">' + docs.filter(d => d.status === "확인").length + '/' + docs.length + ' 확인</span>' + (viewer === "vendor" && canEdit && app.status === "합의" ? '<button class="btn small" data-action="remove-instructor" data-id="' + app.id + '" data-ins="' + ins.id + '">삭제</button>' : '') + '</span></div>' + docs.map(d => docRow(app, d, viewer, canEdit)).join("") + '</div>';
  });
  html += '<div class="instructor-card">' + app.docs.filter(d => d.owner === "vendor" && !d.instructorId).map(d => docRow(app, d, viewer, canEdit)).join("") + '</div></div>';
  if (app.purgeAt) html += '<div class="cancel-banner">이 신청의 서류 기록은 <b>' + fmtD(app.purgeAt) + '</b>에 파기 예정입니다.</div>';
  return html + '</section>';
}
function docRow(app, d, viewer, canEdit) {
  const def = DOC_DEFS[d.key]; if (!def) return "";
  const tone = { "미제출": "", "제출": "warn", "확인": "good", "보완요청": "bad", "파기": "" }[d.status];
  const statusText = def.mode === "check" ? (d.status === "확인" ? "조회 완료" : "조회 전") : def.mode === "offline" && d.status === "제출" ? "제출 완료(플랫폼 밖)" : d.status;
  let btn = "";
  const isOwner = viewer === d.owner;
  if (viewer !== "admin") {
    if (isOwner && canEdit && d.status !== "확인" && d.status !== "파기") {
      if (def.mode === "file") btn += '<button class="btn small ' + (d.status === "미제출" || d.status === "보완요청" ? "primary" : "") + '" data-action="upload-doc" data-id="' + app.id + '" data-doc="' + d.id + '">' + (d.file ? "다시 제출" : "파일 제출") + '</button>';
      else if (d.status !== "제출") btn += '<button class="btn small primary" data-action="mark-doc" data-id="' + app.id + '" data-doc="' + d.id + '">' + (def.mode === "check" ? "조회 완료 표시" : "제출 완료 표시") + '</button>';
    }
    if (isOwner && def.template) btn += '<button class="btn small" data-action="doc-template" data-kind="' + def.template + '" data-id="' + app.id + '">양식 받기</button>';
    if (d.file && d.status !== "파기" && FILES.has(d.id)) btn += '<button class="btn small" data-action="view-doc" data-id="' + app.id + '" data-doc="' + d.id + '">열람</button>';
    if (!isOwner && d.status === "제출" && canEdit) btn += '<button class="btn small primary" data-action="approve-doc" data-id="' + app.id + '" data-doc="' + d.id + '">' + (def.mode === "offline" ? "수령 확인" : "확인 완료") + '</button><button class="btn small" data-action="revise-doc" data-id="' + app.id + '" data-doc="' + d.id + '">보완 요청</button>';
  } else btn = '<span class="small-muted">관리자: 상태만 확인</span>';
  return '<div class="doc-row"><div><h4>' + h(def.label) + ' <span class="lv ' + def.level + '">' + def.level + '</span> <span class="tag ' + tone + '">' + h(statusText) + '</span></h4><p>' + h(def.desc) + '</p>' + (d.file ? '<p>📎 ' + h(d.file.name) + ' · ' + fileSize(d.file.size) + ' · ' + sideLabel(d.owner) + ' 제출 ' + fmtDT(d.file.at) + '</p>' : '') + (d.status === "보완요청" ? '<p style="color:var(--red)">보완 요청: ' + h(d.note) + '</p>' : '') + '</div><div class="doc-actions">' + btn + '</div></div>';
}
function renderHistory(app) {
  const ev = (app.events || []).slice().sort((a, b) => a.at.localeCompare(b.at));
  return '<section class="panel"><h2>진행 이력</h2><p class="panel-intro">누가·언제·무엇을 바꿨는지 자동으로 남습니다(S4 결정 근거 기록).</p><div class="event-list">' + (ev.length ? ev.map(e => '<div class="event"><b>' + h(e.type) + '</b>' + (e.to && e.to !== e.from ? ' → ' + h(APP_STATUS[e.to] ? APP_STATUS[e.to].label : e.to) : '') + ' · ' + h(e.actorName || sideLabel(e.actor)) + ' · ' + new Date(e.at).toLocaleString("ko-KR") + (e.note ? ' · ' + h(e.note) : '') + '</div>').join("") : '<div class="event">이력이 없습니다.</div>') + '</div></section>';
}

/* ============================================================
   관리자 페이지
   ============================================================ */
function renderAdmin() {
  const me = currentAccount("admin"); if (!me) return renderLogin("admin");
  const pv = db.vendors.filter(v => v.status === "대기").length, pp = db.programs.filter(p => p.status === "대기").length;
  const flagged = db.applications.filter(a => adminFlags(a).length).length;
  let html = hero("관리자 페이지 · " + h(me.name), "처리할 일", "", "");
  html += renderStats([["업체 승인 대기", pv, "전체 업체 " + db.vendors.length], ["프로그램 심사 대기", pp, "전체 " + db.programs.length], ["신청 처리 필요", flagged, "미응답·분쟁·수수료"], ["진행 중 신청", db.applications.filter(a => !CLOSED.includes(a.status)).length, "전체 " + db.applications.length]]);
  html += renderTabs([["overview", "현황"], ["applications", "신청 관리", flagged || ""], ["vendors", "업체 승인", pv || ""], ["programs", "프로그램 심사", pp || ""], ["schools", "학교 계정"], ["fees", "수수료 정산"], ["docs", "서류·개인정보"], ["data", "데이터·설정"]], ui.adminTab, "admin-tab");
  const t = ui.adminTab;
  if (t === "applications") { const app = ui.openApp.admin && findApp(ui.openApp.admin); return html + (app ? renderAppDetail(app, "admin") : renderAdminApplications()); }
  if (t === "vendors") return html + renderAdminVendors();
  if (t === "programs") return html + renderAdminPrograms();
  if (t === "schools") return html + renderAdminSchools();
  if (t === "fees") return html + renderAdminFees();
  if (t === "docs") return html + renderAdminDocs();
  if (t === "data") return html + renderAdminData();
  return html + renderAdminOverview(pv, pp);
}
function renderAdminOverview(pv, pp) {
  const apps = db.applications;
  const count = key => apps.filter(a => adminFlags(a).some(f => f.key === key)).length;
  const todo = [["vendors", "업체 승인 대기", pv], ["programs", "프로그램 심사 대기", pp], ["applications", "업체 미응답 신청", count("vendorLate")], ["applications", "취소 요청 중재", count("cancel")], ["applications", "견적 유효기간 임박·만료", count("expiring") + count("expired")], ["fees", "수수료 청구 대기", count("fee")]];
  return '<div class="admin-grid"><section class="panel"><h2>처리할 일</h2>' + todo.map(x => '<div class="list-row"><div><h3>' + x[1] + '</h3><p>' + (x[2] ? "처리가 필요합니다" : "대기 없음") + '</p></div><button class="btn small ' + (x[2] ? "purple" : "") + '" data-action="admin-tab" data-tab="' + x[0] + '">' + x[2] + '건 보기</button></div>').join("") + '<h3>신청 상태</h3>' + Object.keys(APP_STATUS).map(s => '<div class="list-row"><div><h3>' + APP_STATUS[s].label + '</h3></div><b>' + apps.filter(a => a.status === s).length + '</b></div>').join("") + '</section><section class="panel"><h2>최근 운영 기록</h2><p class="panel-intro">승인·반려·정지·중재·관리자 열람 기록이 남습니다.</p>' + (db.adminLogs.length ? db.adminLogs.slice(0, 14).map(l => '<div class="list-row"><div><h3>' + h(l.text) + '</h3><p>' + new Date(l.at).toLocaleString("ko-KR") + (l.by ? " · " + h(l.by) : "") + '</p></div></div>').join("") : '<div class="empty">운영 기록이 없습니다.</div>') + '</section></div>';
}
function renderAdminApplications() {
  const flagged = db.applications.filter(a => adminFlags(a).length).sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
  let html = '<div class="row-flex" style="margin-bottom:12px"><button class="btn small ' + (ui.adminAppView === "queue" ? "purple" : "") + '" data-action="admin-app-view" data-view="queue">처리 필요 (' + flagged.length + ')</button><button class="btn small ' + (ui.adminAppView === "all" ? "purple" : "") + '" data-action="admin-app-view" data-view="all">전체 신청 (' + db.applications.length + ')</button></div>';
  if (ui.adminAppView === "all") return html + renderAppList(db.applications, "admin");
  html += '<section class="panel"><div class="results-head"><div><h2>처리가 필요한 신청</h2><p>업체 미응답(' + OVERDUE_HOURS + '시간 이상) · 취소 분쟁 · 견적 유효기간 · 계약 수수료 청구를 여기서 처리합니다. 처리 내용은 사유와 함께 진행 이력에 남습니다.</p></div></div>';
  if (!flagged.length) html += '<div class="empty">지금 처리할 신청이 없습니다.</div>';
  html += '<div style="overflow:auto"><table class="data-table"><thead><tr><th>신청</th><th>학교 ↔ 업체</th><th>상태</th><th>처리 필요</th><th>바로 처리</th></tr></thead><tbody>' + flagged.map(a => {
    const flags = adminFlags(a), id = h(a.id);
    let q = '<button class="btn small" data-action="open-app" data-id="' + id + '">열기</button>';
    flags.forEach(f => {
      if (f.key === "vendorLate") q += '<button class="btn small" data-action="admin-nudge" data-id="' + id + '" data-to="vendor">응답 요청</button><button class="btn small" data-action="admin-expire" data-id="' + id + '">만료 종료</button>';
      if (f.key === "cancel") q += '<button class="btn small danger" data-action="admin-cancel-decide" data-id="' + id + '" data-answer="cancel">취소 처리</button><button class="btn small" data-action="admin-cancel-decide" data-id="' + id + '" data-answer="keep">계속 진행</button>';
      if (f.key === "expired" || f.key === "expiring") q += '<button class="btn small" data-action="admin-nudge" data-id="' + id + '" data-to="' + (f.key === "expired" ? "vendor" : "school") + '">' + (f.key === "expired" ? "업체에 재견적 요청" : "학교에 알림") + '</button>';
      if (f.key === "fee") q += '<button class="btn small purple" data-action="fee-bill" data-id="' + id + '">수수료 청구</button>';
    });
    return '<tr><td><b>' + h(a.programTitle) + '</b><br><span class="small-muted">신청 ' + fmtD(a.createdAt) + ' · 최근 ' + fmtDT(a.updatedAt) + '</span></td><td>' + h(a.schoolName) + '<br><span class="small-muted">' + h(a.vendorName) + '</span></td><td>' + renderStatus(a.status) + '</td><td>' + flags.map(f => '<span class="tag ' + f.tone + '">' + h(f.label) + '</span>').join(" ") + '</td><td><div class="row-flex">' + q + '</div></td></tr>';
  }).join("") + '</tbody></table></div></section>';
  return html;
}
function renderAdminVendors() {
  const rows = db.vendors.slice().sort((a, b) => (a.status === "대기" ? 0 : 1) - (b.status === "대기" ? 0 : 1));
  return '<section class="panel"><div class="results-head"><div><h2>업체 승인·관리</h2><p>업체 가입 심사(승인·반려), 정지·복구를 처리합니다. 반려·정지는 사유가 필수이며 업체 화면에 표시됩니다. 승인된 업체의 승인된 프로그램만 학교 추천에 나옵니다.</p></div><button class="btn purple small" data-action="admin-add-vendor">+ 업체 직접 등록</button></div><div class="application-list">' + rows.map(v => {
    const progs = db.programs.filter(p => p.vendorId === v.id), apps = db.applications.filter(a => a.vendorId === v.id);
    const tone = v.status === "승인" ? "good" : v.status === "대기" ? "warn" : "bad";
    let b = "";
    if (v.status === "대기" || v.status === "반려") b += '<button class="btn purple small" data-action="member" data-kind="vendor" data-op="approve" data-id="' + v.id + '">승인</button>';
    if (v.status === "대기") b += '<button class="btn small" data-action="member" data-kind="vendor" data-op="reject" data-id="' + v.id + '">반려</button>';
    if (v.status === "승인") b += '<button class="btn small" data-action="member" data-kind="vendor" data-op="suspend" data-id="' + v.id + '">정지</button>';
    if (v.status === "정지") b += '<button class="btn small purple" data-action="member" data-kind="vendor" data-op="restore" data-id="' + v.id + '">복구</button>';
    b += '<button class="btn small" data-action="member" data-kind="vendor" data-op="resetpw" data-id="' + v.id + '">비밀번호 초기화</button>';
    return '<div class="app-card"><div class="app-top"><div><h3>' + h(v.name) + '</h3><div class="app-meta">사업자 ' + h(v.bizNo) + ' · 대표 ' + h(v.ceo) + ' · 담당 ' + h(v.manager) + ' ' + h(v.phone) + '</div></div><span class="tag ' + tone + '">' + h(v.status) + '</span></div><div class="app-details four"><div class="app-detail"><span>운영 지역</span><b>' + h(v.regions.join(", ")) + '</b></div><div class="app-detail"><span>경력</span><b>' + h(v.years) + '년</b></div><div class="app-detail"><span>프로그램</span><b>승인 ' + progs.filter(p => p.status === "승인").length + ' · 심사 ' + progs.filter(p => p.status === "대기").length + '</b></div><div class="app-detail"><span>신청 · 완료</span><b>' + apps.length + ' · ' + apps.filter(a => a.status === "완료").length + '</b></div></div><p class="small-muted">' + h(v.summary) + (v.statusReason && v.status !== "승인" ? ' · <b>' + h(v.status) + ' 사유:</b> ' + h(v.statusReason) : '') + '</p><div class="app-actions">' + b + '</div></div>';
  }).join("") + '</div></section>';
}
function renderAdminPrograms() {
  const f = ui.programFilter;
  const list = db.programs.filter(p => !f || p.status === f).sort((a, b) => (a.status === "대기" ? 0 : 1) - (b.status === "대기" ? 0 : 1) || String(b.submittedAt || "").localeCompare(String(a.submittedAt || "")));
  return '<section class="panel"><div class="results-head"><div><h2>프로그램 심사</h2><p>업체가 등록·수정한 프로그램을 승인하면 학교 추천에 노출됩니다. 반려·노출 중지는 사유를 남깁니다.</p></div><select class="control" data-program-filter style="width:auto">' + optionList([["", "전체"], ["대기", "심사 대기"], ["승인", "승인"], ["반려", "반려"]], f) + '</select></div><div class="application-list">' + (list.length ? list.map(p => {
    const v = vendorById(p.vendorId);
    return '<div class="app-card"><div class="app-top"><div><h3>' + h(p.title) + '</h3><div class="app-meta">' + h(v.name) + ' (업체 ' + h(v.status) + ') · ' + h(p.kind) + ' · 제출 ' + fmtDT(p.submittedAt) + '</div></div><span class="tag ' + (p.status === "승인" ? "good" : p.status === "대기" ? "warn" : "bad") + '">' + h(p.status === "대기" ? "심사 대기" : p.status) + (p.hidden ? " · 노출 중지" : "") + '</span></div><div class="app-details four"><div class="app-detail"><span>주제 · 학년</span><b>' + h(p.topic) + ' · ' + formatGrade(p.gradeMin) + '~' + formatGrade(p.gradeMax) + '</b></div><div class="app-detail"><span>정원 · 차시</span><b>회당 ' + p.capacity + '명 · ' + p.sessions + '차시</b></div><div class="app-detail"><span>강사비</span><b>' + money(p.instructorFee) + '</b></div><div class="app-detail"><span>재료비·렌털비</span><b>' + h(materialLabel(p)) + '</b></div></div><p class="small-muted">' + h(p.summary) + ' · 지역 ' + h(p.regions.join(", ")) + ' · ' + h(p.days.join("·")) + '요일</p>' + (p.status === "반려" ? '<div class="cancel-banner">반려 사유: ' + h(p.rejectReason) + '</div>' : '') + (p.hidden && p.hideReason ? '<div class="cancel-banner">노출 중지 사유: ' + h(p.hideReason) + '</div>' : '') + (v.status !== "승인" && p.status === "대기" ? '<p class="small-muted">※ 업체가 아직 승인되지 않아, 프로그램을 승인해도 업체 승인 전까지는 노출되지 않습니다.</p>' : '') + '<div class="app-actions">' + (p.status !== "승인" ? '<button class="btn purple small" data-action="program-review" data-op="approve" data-id="' + p.id + '">승인</button>' : '') + (p.status === "대기" ? '<button class="btn small" data-action="program-review" data-op="reject" data-id="' + p.id + '">반려</button>' : '') + (p.status === "승인" ? '<button class="btn small" data-action="program-review" data-op="' + (p.hidden ? "show" : "hide") + '" data-id="' + p.id + '">' + (p.hidden ? "노출 재개" : "노출 중지") + '</button>' : '') + '</div></div>';
  }).join("") : '<div class="empty">해당하는 프로그램이 없습니다.</div>') + '</div></section>';
}
function renderAdminSchools() {
  return '<section class="panel"><div class="results-head"><div><h2>학교 계정</h2><p>교사는 본인 확인 후 바로 사용합니다(정책서). 관리자는 정지·복구(사유 필수)와 비밀번호 초기화만 합니다.</p></div><button class="btn purple small" data-action="admin-add-school">+ 학교 계정 발급</button></div><div style="overflow:auto"><table class="data-table"><thead><tr><th>학교</th><th>지역 · 학교급</th><th>대표 담당</th><th>상태</th><th>신청</th><th>가입 · 최근 접속</th><th>관리</th></tr></thead><tbody>' + db.schools.map(s => {
    const n = db.applications.filter(a => a.schoolId === s.id).length;
    return '<tr><td><b>' + h(s.name) + '</b></td><td>' + h(s.region) + ' · ' + h(s.level) + '</td><td>' + h(s.contactName) + '</td><td><span class="tag ' + (s.status === "정상" ? "good" : "bad") + '">' + h(s.status) + '</span>' + (s.statusReason ? '<br><span class="small-muted">' + h(s.statusReason) + '</span>' : '') + '</td><td>' + n + '건</td><td>' + fmtD(s.createdAt) + '<br><span class="small-muted">' + (s.lastLoginAt ? fmtDT(s.lastLoginAt) : "-") + '</span></td><td><div class="row-flex">' + (s.status === "정상" ? '<button class="btn small" data-action="member" data-kind="school" data-op="suspend" data-id="' + s.id + '">정지</button>' : '<button class="btn small purple" data-action="member" data-kind="school" data-op="restore" data-id="' + s.id + '">복구</button>') + '<button class="btn small" data-action="member" data-kind="school" data-op="resetpw" data-id="' + s.id + '">비밀번호 초기화</button>' + (n ? '' : '<button class="btn small" data-action="member" data-kind="school" data-op="delete" data-id="' + s.id + '">삭제</button>') + '</div></td></tr>';
  }).join("") + '</tbody></table></div></section>';
}
function renderAdminFees() {
  const rows = db.applications.filter(a => CONTRACTED.includes(a.status) || (a.fee && a.fee.status !== "청구 전"));
  const sum = (fn) => rows.reduce((n, a) => n + fn(a), 0);
  const st = a => (a.fee && a.fee.status) || "청구 전";
  const contractSum = sum(a => agreedTotal(a)), feeSum = sum(a => feeAmount(a));
  const paid = sum(a => st(a) === "납부 완료" ? feeAmount(a) : 0), billed = sum(a => st(a) === "청구됨" ? feeAmount(a) : 0);
  let html = renderStats([["계약 성사 금액", money(contractSum), rows.length + "건"], ["수수료 합계", money(feeSum), "계약 성사 건만"], ["청구됨(미납)", money(billed), ""], ["납부 완료", money(paid), ""]]);
  html += '<section class="panel"><div class="results-head"><div><h2>계약 수수료 정산</h2><p>예산잇다를 통해 계약이 성사된 경우(계약·수업 확정 이후)에만 업체에 수수료를 청구합니다. 요율: 첫 계약 ' + pct(FEE_RATES.first) + ' · 같은 학교 재계약 ' + pct(FEE_RATES.repeat) + '(구독 여부와 무관). 청구한 뒤에는 요율이 고정되며, 추천 순위와 무관합니다. 학교 대금은 에듀파인으로 학교가 업체에 직접 지급합니다.</p></div></div><div style="overflow:auto"><table class="data-table"><thead><tr><th>신청</th><th>업체</th><th>학교</th><th>상태</th><th class="num">합의 금액</th><th>요율</th><th class="num">수수료</th><th>정산 상태</th><th>처리</th></tr></thead><tbody>' + (rows.length ? rows.map(a => '<tr><td>' + h(a.programTitle) + '</td><td>' + h(a.vendorName) + '</td><td>' + h(a.schoolName) + '</td><td>' + renderStatus(a.status) + '</td><td class="num">' + money(agreedTotal(a)) + '</td><td>' + h(feeRateLabel(a)) + '</td><td class="num"><b>' + money(feeAmount(a)) + '</b></td><td><span class="tag ' + (st(a) === "납부 완료" ? "good" : st(a) === "청구됨" ? "warn" : "") + '">' + h(st(a)) + '</span>' + (a.fee && a.fee.billedAt ? '<br><span class="small-muted">청구 ' + fmtD(a.fee.billedAt) + (a.fee.paidAt ? ' · 납부 ' + fmtD(a.fee.paidAt) : '') + '</span>' : '') + '</td><td>' + (st(a) === "청구 전" ? '<button class="btn small purple" data-action="fee-bill" data-id="' + a.id + '">청구</button>' : st(a) === "청구됨" ? '<button class="btn small purple" data-action="fee-paid" data-id="' + a.id + '">납부 확인</button>' : '-') + '</td></tr>').join("") : '<tr><td colspan="8">아직 계약이 성사된 신청이 없습니다.</td></tr>') + '</tbody></table></div></section>';
  return html;
}
function renderAdminDocs() {
  const rows = [];
  db.applications.forEach(a => (a.docs || []).forEach(d => rows.push([a, d])));
  return '<section class="panel"><div class="results-head"><div><h2>서류 현황</h2><p>관리자는 제출 상태만 봅니다. 파일 본문은 시제품 서버에 저장하지 않습니다.</p></div><button class="btn danger small" data-action="purge-docs">완료·취소 건 서류 기록 파기</button></div><div style="overflow:auto"><table class="data-table"><thead><tr><th>신청</th><th>서류</th><th>등급</th><th>담당</th><th>방식</th><th>상태</th><th>파기 예정</th></tr></thead><tbody>' + (rows.length ? rows.map(r => { const a = r[0], d = r[1], def = DOC_DEFS[d.key] || { label: d.key, level: "일반", mode: "file" }, ins = d.instructorId && a.instructors.find(i => i.id === d.instructorId); return '<tr><td>' + h(a.schoolName) + '<br><span class="small-muted">' + h(a.programTitle) + '</span></td><td>' + h(def.label) + (ins ? '<br><span class="small-muted">강사 ' + h(ins.name) + '</span>' : '') + '</td><td><span class="lv ' + def.level + '">' + def.level + '</span></td><td>' + sideLabel(d.owner) + '</td><td>' + ({ file: "파일(메타만)", check: "조회 여부만", offline: "플랫폼 밖 제출" }[def.mode]) + '</td><td>' + h(d.status) + '</td><td>' + (a.purgeAt ? fmtD(a.purgeAt) : '-') + '</td></tr>'; }).join("") : '<tr><td colspan="7">아직 서류가 없습니다.</td></tr>') + '</tbody></table></div><div class="schema-grid" style="margin-top:14px"><article class="schema-card"><h3>주민등록번호는 받지 않음</h3><p>정책서 “회원 정보 항목”: 주민등록번호는 어떤 경우에도 받지 않습니다. 강사료 지급 서류는 학교 행정실 절차로 직접 제출합니다.</p></article><article class="schema-card"><h3>성범죄 경력 조회</h3><p>조회 여부만 표시하고 결과 문서는 저장하지 않습니다.</p></article><article class="schema-card"><h3>보관·파기</h3><p>완료·취소 후 ' + RETENTION_DAYS + '일 뒤 파기 예정일을 표시합니다. 회계 증빙은 학교 시스템(에듀파인)에 보관합니다.</p></article></div></section>';
}
function renderAdminData() {
  const inf = Store.info();
  const modeText = { firebase: "Firebase Firestore 실시간 공유", local: "이 브라우저 저장(localStorage)", fallback: "Firebase 연결 실패 → 이 브라우저 저장", memory: "임시 저장(새로고침 시 사라짐)" }[inf.mode];
  const counts = [["schools", db.schools.length], ["vendors", db.vendors.length], ["programs", db.programs.length], ["applications", db.applications.length], ["projects(학교 사업)", (db.projects || []).length], ["messages+quotes", db.applications.reduce((n, a) => n + a.thread.length, 0)], ["schedule_slots", db.applications.reduce((n, a) => n + (a.schedule ? a.schedule.slots.length : 0), 0)], ["documents", db.applications.reduce((n, a) => n + (a.docs || []).length, 0)], ["application_events", db.applications.reduce((n, a) => n + (a.events || []).length, 0)], ["admin_logs", db.adminLogs.length]];
  return '<div class="admin-grid"><section class="panel"><h2>저장 방식</h2><table class="data-table"><tbody><tr><th>현재</th><td><b>' + h(modeText) + '</b></td></tr>' + (inf.mode === "firebase" ? '<tr><th>프로젝트</th><td>' + h(inf.detail) + '</td></tr><tr><th>컬렉션</th><td>' + h(inf.collection) + '</td></tr>' : '') + (inf.mode === "fallback" ? '<tr><th>실패 이유</th><td>' + h(inf.detail) + '</td></tr>' : '') + '</tbody></table><p class="small-muted" style="margin-top:10px">' + (inf.mode === "firebase" ? "모든 기기에서 같은 데이터를 봅니다. 인터넷이 불안하면 주소 끝에 ?local=1 을 붙여 이 브라우저 저장으로 시연할 수 있습니다." : "같은 브라우저의 탭·창·분할 화면끼리만 공유됩니다. 다른 기기와 공유하려면 README의 ‘Firebase 연결하기’를 따라 firebase-config.js를 채우세요.") + '</p><h3>백업·초기화</h3><div class="row-flex"><button class="btn small" data-action="export-json">JSON 백업</button><button class="btn small" data-action="export-csv">신청 CSV</button><button class="btn small danger" data-action="reset-demo">시연 데이터 초기화</button></div><p class="small-muted" style="margin-top:8px">초기화는 ' + (inf.mode === "firebase" ? "Firebase의 공유 데이터 전체" : "이 브라우저의 데이터") + '를 처음 상태로 되돌립니다. 시연 직전에 한 번 실행하세요.</p></section><section class="panel"><h2>현재 레코드</h2><table class="data-table"><thead><tr><th>테이블</th><th>레코드</th></tr></thead><tbody>' + counts.map(r => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join("") + '</tbody></table><h3>권한 원칙(정식 출시 기준)</h3><ul class="small-muted"><li>학교: 자기 학교 신청만 · 업체: 자기에게 온 신청만</li><li>관리자: 승인·반려·노출 중지, 신청 열람(열람 기록), 서류는 상태만</li><li>이 시제품의 비밀번호 접속·공유 저장은 접근 통제가 아님 → 로그인 + 행 단위 권한(RLS) 필요</li></ul></section></div>';
}
