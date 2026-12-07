"use strict";
/* ============================================================
   actions.js — 버튼·폼 동작, 실시간 반영, 시작
   ============================================================ */

/* ---------- 기록 ---------- */
function addAdminLog(text) { db.adminLogs.unshift({ id: uid("log"), text: text, by: actorName(portal || "admin"), at: stamp() }); db.adminLogs = db.adminLogs.slice(0, 100); }
function addEvent(app, from, to, type, actor, note) { app.events = app.events || []; app.events.push({ id: uid("evt"), from: from || "", to: to || "", type: type || "상태변경", actor: actor, actorName: actorName(actor), note: note || "", at: stamp() }); app.updatedAt = stamp(); }
function sysMsg(app, text) { app.thread.push({ id: uid("m"), type: "system", by: "system", text: text, at: stamp() }); }
function setStatus(app, to, actor, type, note) { const from = app.status; app.status = to; addEvent(app, from, to, type, actor, note); }
function viewer() { return portal; }

/* ---------- 저장·그리기 ---------- */
let modalOpen = false, pendingRefresh = false, toastTimer = null;
function saveStore() { Store.save(db); }
function showToast(m) { const r = $("#toastRoot"); r.innerHTML = '<div class="toast" role="status">' + h(m) + '</div>'; clearTimeout(toastTimer); toastTimer = setTimeout(() => { r.innerHTML = ""; }, 3200); }
function openModal(content, wide) { modalOpen = true; $("#modalRoot").innerHTML = '<div class="modal-backdrop"><section class="modal ' + (wide ? "wide" : "") + '" role="dialog" aria-modal="true" aria-labelledby="modalTitle" tabindex="-1">' + content + '</section></div>'; const d = $("#modalRoot .modal"); if (d) { const f = d.querySelector("input:not([type=hidden]):not([disabled]),textarea,select"); (f || d).focus(); } }
function closeModal() { $("#modalRoot").innerHTML = ""; modalOpen = false; pendingAsk = null; if (pendingRefresh) { pendingRefresh = false; render(); } }
function saveAndRender(msg) { saveStore(); closeModal(); render(); if (msg) showToast(msg); }

/* 공용 모달: 사유 입력 / 확인 */
let pendingAsk = null;
function askReason(o) {
  pendingAsk = o.onSubmit;
  openModal('<form id="reasonForm"><h2 id="modalTitle">' + h(o.title) + '</h2><p>' + (o.desc || "") + '</p><div class="field"><label>' + h(o.label || "사유") + (o.required ? "" : " (선택)") + '</label><textarea name="reason" maxlength="400" ' + (o.required ? "required" : "") + ' placeholder="' + h(o.placeholder || "") + '">' + h(o.value || "") + '</textarea></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">돌아가기</button><button class="btn ' + (o.danger ? "danger" : "purple") + '" type="submit">' + h(o.button || "확인") + '</button></div></form>');
  const f = $("#reasonForm"); if (f) f.dataset.required = o.required ? "1" : "";
}
function askConfirm(title, desc, button, onYes, danger) {
  pendingAsk = onYes;
  openModal('<form id="confirmForm"><h2 id="modalTitle">' + h(title) + '</h2><p>' + desc + '</p><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn ' + (danger ? "danger" : "primary") + '" type="submit">' + h(button) + '</button></div></form>');
}

/* ---------- 라우팅·그리기 ---------- */
function parseRoute() { const m = (location.hash || "").match(/^#\/(school|vendor|admin)/); portal = m ? m[1] : ""; }
function render() {
  document.body.classList.toggle("portal-school", portal === "school");
  document.body.classList.toggle("portal-vendor", portal === "vendor");
  document.body.classList.toggle("portal-admin", portal === "admin");
  document.querySelectorAll(".portal-nav a").forEach(a => { if (a.dataset.portal === portal) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  let me = portal ? currentAccount(portal) : null;
  if (me && (me.status === "정지")) { delete session[portal]; saveSession(); showToast("계정이 정지되어 접속이 종료되었습니다. 사유: " + (me.statusReason || "-")); me = null; }
  $("#userArea").innerHTML = me ? '<div class="user-chip"><span><b>' + h(me.name) + '</b>' + (portal === "school" ? " · " + h(teacherName()) : "") + '</span><button class="btn small" data-action="logout">나가기</button></div>' : "";
  updateStorageBadge();
  markSeen();
  const keepMsg = $("#msgText") ? $("#msgText").value : "";
  const hadFocus = document.activeElement && document.activeElement.id === "msgText";
  const threadEl = $("#thread"); const keepScroll = threadEl ? threadEl.scrollHeight - threadEl.scrollTop : null;
  $("#app").innerHTML = portal === "school" ? renderSchool() : portal === "vendor" ? renderVendor() : portal === "admin" ? renderAdmin() : renderLanding();
  if (keepMsg && $("#msgText")) $("#msgText").value = keepMsg;
  if (hadFocus && $("#msgText")) $("#msgText").focus();
  const t = $("#thread"); if (t) t.scrollTop = keepScroll == null ? t.scrollHeight : Math.max(0, t.scrollHeight - keepScroll);
}
/* 지금 메시지 창을 보고 있으면 화면을 그리기 전에 읽음 처리 */
function markSeen() {
  if (portal !== "school" && portal !== "vendor") return;
  const tabOk = portal === "school" ? ui.schoolTab === "mine" : ui.vendorTab === "inbox";
  if (!tabOk || ui.detailTab !== "talk") return;
  const me = currentAccount(portal), app = findApp(ui.openApp[portal]); if (!me || !app) return;
  if ((portal === "school" ? app.schoolId : app.vendorId) !== me.id) return;
  if (unreadCount(app, portal) > 0) { setSeen(app.id, portal); saveStore(); }
}
function updateStorageBadge() {
  const b = $("#storageBadge"); if (!b) return;
  const inf = Store.info();
  const map = { firebase: ["ok", "Firebase 실시간 공유"], local: ["local", "이 브라우저 저장 · 탭끼리 공유"], fallback: ["bad", "Firebase 연결 실패 → 이 브라우저 저장"], memory: ["bad", "임시 저장(새로고침 시 사라짐)"] };
  const m = map[inf.mode] || map.local;
  b.className = "storage-badge " + m[0];
  b.querySelector(".storage-text").textContent = m[1];
  b.title = inf.mode === "firebase" ? "프로젝트 " + inf.detail + " · 컬렉션 " + inf.collection : inf.mode === "fallback" ? "실패 이유: " + inf.detail : "같은 브라우저의 탭·창·분할 화면끼리 공유됩니다.";
}

/* ---------- 로그인 잠금(탭마다): 5회 실패 → 30초 ---------- */
const loginFail = {};
function loginLock(role) { const f = loginFail[role]; if (!f || !f.until) return 0; const s = Math.ceil((f.until - Date.now()) / 1000); if (s <= 0) { loginFail[role] = { n: 0, until: 0 }; return 0; } return s; }
function failLogin(role, msg) {
  const f = loginFail[role] = loginFail[role] || { n: 0, until: 0 };
  f.n++;
  if (f.n >= MAX_LOGIN_FAIL) { f.until = Date.now() + LOCK_SECONDS * 1000; f.n = 0; render(); setTimeout(() => { if (portal === role && !currentAccount(role)) render(); }, LOCK_SECONDS * 1000 + 200); showToast("비밀번호를 " + MAX_LOGIN_FAIL + "회 틀려 " + LOCK_SECONDS + "초 동안 잠겼습니다."); return; }
  showToast(msg + " (" + f.n + "/" + MAX_LOGIN_FAIL + ")");
}
function loginOk(role, account, extra) {
  loginFail[role] = { n: 0, until: 0 };
  session[role] = Object.assign({ id: account.id }, extra || {}); saveSession();
  account.lastLoginAt = stamp(); saveStore();
  if (role === "school") { query = defaultQuery(account); compareIds = []; rankedResults = rankPrograms(query); ui.schoolTab = ui.nextSchoolTab || "home"; ui.nextSchoolTab = ""; ui.openProject = ""; ui.activeProject = ""; }
  ui.openApp[role] = "";
  render();
  if (role === "school") { const due = dueNotices(account.id); if (due.length) setTimeout(() => showToast("🔔 일정 안내: " + due[0].i.label + " " + ddayLabel(due[0].d) + " (" + due[0].p.title + ")" + (due.length > 1 ? " 외 " + (due.length - 1) + "건" : "")), 1600); }
}

/* ============================================================
   모달 열기
   ============================================================ */
/* 같은 프로그램에 진행 중인 신청이 있어도, 입력한 조건을 버리지 않고 학교가 고르게 합니다 */
function openApply(pid, skipDupCheck) {
  const me = currentAccount("school"); if (!me) return;
  const r = rankedResults.find(x => x.program.id === pid); if (!r) return;
  const dup = !skipDupCheck && db.applications.find(a => a.schoolId === me.id && a.programId === pid && !CLOSED.includes(a.status));
  if (dup) {
    const amt = displayAmount(dup);
    openModal('<form id="dupForm" data-id="' + h(pid) + '"><h2 id="modalTitle">이 프로그램으로 진행 중인 신청이 이미 있습니다</h2><p>기존 신청과 지금 입력한 조건이 다르면 <b>새로 신청</b>하세요. 새 신청은 지금 입력한 조건 그대로 업체에 전달됩니다.</p><table class="data-table"><thead><tr><th></th><th>기존 신청' + (dup.sample ? ' <span class="tag gray">예시 데이터</span>' : '') + '</th><th>지금 입력한 조건</th></tr></thead><tbody><tr><th>대상</th><td>' + formatGrade(dup.grade) + '학년 ' + dup.students + '명 / ' + dup.classes + '학급</td><td><b>' + formatGrade(query.grade) + '학년 ' + r.plan.students + '명 / ' + r.plan.classes + '학급</b></td></tr><tr><th>운영</th><td>' + dup.groups + '그룹 × ' + dup.sessions + '차시</td><td><b>' + r.plan.groups + '그룹 × ' + r.plan.sessions + '차시</b></td></tr><tr><th>금액</th><td>' + amt[1] + ' ' + money(amt[0]) + '</td><td><b>예상 ' + money(r.plan.total) + '</b></td></tr><tr><th>상태</th><td>' + h(APP_STATUS[dup.status].label) + ' · ' + fmtD(dup.createdAt) + '</td><td>-</td></tr></tbody></table><div class="modal-actions"><button class="btn" type="button" data-action="open-dup" data-id="' + h(dup.id) + '">기존 신청 보기</button><button class="btn primary" type="submit">지금 조건으로 새로 신청</button></div></form>', true);
    return;
  }
  const p = r.program, e = r.plan;
  openModal('<form id="applyForm" data-id="' + h(p.id) + '"><h2 id="modalTitle">프로그램 신청</h2><p>' + h(p.title) + ' · ' + h(r.vendor.name) + '<br>업체가 신청을 보고 강사비와 재료비/렌털비를 나눈 견적을 보냅니다. 견적이 맞지 않으면 수정 요청을 반복할 수 있습니다. 교사가 고르기 전에는 업체에 연락하지 않습니다.</p><div class="app-details four"><div class="app-detail"><span>업체에 전달할 대상</span><b>' + formatGrade(query.grade) + '학년 ' + e.students + '명 / ' + e.classes + '학급</b></div><div class="app-detail"><span>운영</span><b>' + (e.mode === "class" ? "학급별" : "합반") + ' · ' + e.groups + '그룹 × ' + e.sessions + '차시</b></div><div class="app-detail"><span>예상 강사비</span><b>' + money(e.instructor) + '</b></div><div class="app-detail"><span>예상 ' + (p.materialType === "없음" ? "재료비" : h(p.materialType)) + '</span><b>' + money(e.material) + '</b></div></div>' + (r.capacityFit ? '' : '<div class="cancel-banner">1회 수업 인원(' + e.headcount + '명)이 정원(' + e.cap + '명)을 넘습니다. 업체와 분반 여부를 협의하세요.</div>') + '<div class="form-grid"><div class="field"><label>학교 제시 예산(선택)</label><input name="offerBudget" type="number" min="0" step="10000" value="' + h(programBudget(query) || "") + '"></div><div class="field"><label>희망 시작일</label><input name="wishDate" type="date" value="' + h(query.date) + '"></div><div class="field full"><label>희망 요일 (업체 운영: ' + h(p.days.join("·")) + ')</label>' + checkGroup("wishDays", WEEKDAYS, p.days) + '</div><div class="field full"><label>희망 교시</label>' + checkGroup("wishPeriods", PERIODS, [1, 2, 3, 4, 5]) + '</div><div class="field full"><label>업체에 전달할 요청(선택)</label><textarea name="memo" maxlength="400" placeholder="공간, 준비물, 일정 등. 학생 이름·연락처는 쓰지 마세요."></textarea></div></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">돌아가기</button><button class="btn primary" type="submit">신청 보내기</button></div></form>', true);
}
function openQuote(app) {
  const prev = latestQuote(app), p = programById(app.programId) || {};
  const q = prev || { groups: app.groups, sessions: app.sessions, instructorUnit: p.instructorFee || 0, materialType: p.materialType || "재료비", materialUnitPrice: p.materialFee || 0, materialUnit: p.materialUnit || "인당", etcLabel: "", etcAmount: 0 };
  const valid = prev && prev.validUntil && daysUntil(prev.validUntil) >= QUOTE_VALID_DAYS - 1 ? prev.validUntil : addDays(QUOTE_VALID_DAYS);
  openModal('<form id="quoteForm" data-id="' + app.id + '"><h2 id="modalTitle">' + (prev ? "재견적" : "견적") + ' 보내기</h2><p>' + h(app.schoolName) + ' · ' + formatGrade(app.grade) + '학년 ' + app.students + '명 / ' + app.classes + '학급 (' + (app.mode === "class" ? "학급별" : "합반") + ') · 학교 제시 예산 ' + (app.offerBudget ? money(app.offerBudget) : "미제시") + '</p><h3>강사비</h3><div class="form-grid"><div class="field"><label>1차시·1그룹 강사비</label><input name="instructorUnit" type="number" min="0" step="1000" value="' + h(q.instructorUnit) + '"></div><div class="field"><label>그룹 수 × 차시</label><div class="row-flex"><input name="groups" type="number" min="1" max="60" value="' + h(q.groups) + '" style="width:80px"> 그룹 × <input name="sessions" type="number" min="1" max="30" value="' + h(q.sessions) + '" style="width:80px"> 차시</div></div></div><h3>재료비 / 렌털비</h3><div class="form-grid"><div class="field"><label>구분</label><select name="materialType">' + optionList(["재료비", "렌털비", "없음"], q.materialType) + '</select></div><div class="field"><label>단가 · 산정 단위</label><div class="row-flex"><input name="materialUnitPrice" type="number" min="0" step="500" value="' + h(q.materialUnitPrice) + '" style="flex:1"><select name="materialUnit" style="width:auto">' + optionList([["인당", "인당 (" + app.students + "명)"], ["그룹당", "그룹당"], ["일괄", "일괄 1식"]], q.materialUnit) + '</select></div></div></div><h3>기타 · 유효기간</h3><div class="form-grid"><div class="field"><label>기타 항목명(선택)</label><input name="etcLabel" maxlength="20" placeholder="예: 출장비" value="' + h(q.etcLabel || "") + '"></div><div class="field"><label>기타 금액</label><input name="etcAmount" type="number" min="0" step="1000" value="' + h(q.etcAmount || 0) + '"></div><div class="field full"><label>견적·일정 유효기간 (이 날까지 강사 일정을 비워 둡니다)</label><input name="validUntil" type="date" min="' + isoDate(new Date()) + '" value="' + h(valid) + '" required><span class="field-note">학교 화면에 D-day로 표시되고, 지나면 학교가 수락할 수 없습니다. 업체 일정 선점 문제를 막기 위한 장치입니다.</span></div><div class="field full"><label>학교에 전달할 설명</label><textarea name="note" maxlength="500" placeholder="견적 근거, 조정 내용, 포함·불포함 항목 등"></textarea></div></div><div id="quotePreview" style="margin-top:12px"></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">학교에 보내기</button></div></form>', true);
  updateQuotePreview();
}
function readQuoteForm(f, app) { const d = new FormData(f); return { groups: Math.max(1, Number(d.get("groups")) || 1), sessions: Math.max(1, Number(d.get("sessions")) || 1), instructorUnit: Math.max(0, Number(d.get("instructorUnit")) || 0), materialType: String(d.get("materialType")), materialUnitPrice: Math.max(0, Number(d.get("materialUnitPrice")) || 0), materialUnit: String(d.get("materialUnit")), etcLabel: String(d.get("etcLabel") || "").trim(), etcAmount: Math.max(0, Number(d.get("etcAmount")) || 0), validUntil: String(d.get("validUntil") || ""), students: app.students, text: String(d.get("note") || "").trim() }; }
function updateQuotePreview() { const f = $("#quoteForm"); if (!f) return; const app = findApp(f.dataset.id); if (!app) return; const q = readQuoteForm(f, app); const v = quoteValidity(q); $("#quotePreview").innerHTML = '<div class="notice-card" style="margin:0"><strong>미리보기</strong>' + quoteTable(q) + (app.offerBudget ? '<span class="small-muted">학교 제시 예산 ' + money(app.offerBudget) + ' 대비 ' + (quoteTotals(q).total > app.offerBudget ? "+" : "") + money(quoteTotals(q).total - app.offerBudget) + '</span><br>' : '') + (v.label ? '<span class="tag ' + v.tone + '">' + h(v.label) + '</span>' : '') + '</div>'; }
function openCounter(app) {
  const lq = latestQuote(app); const t = lq ? quoteTotals(lq).total : 0;
  openModal('<form id="counterForm" data-id="' + app.id + '"><h2 id="modalTitle">견적 수정 요청</h2><p>현재 견적 합계 ' + money(t) + '. 원하는 조건을 보내면 업체가 재견적을 보냅니다. 합의될 때까지 몇 번이든 반복할 수 있습니다.</p><div class="form-grid"><div class="field full"><label>조정이 필요한 항목</label>' + checkGroup("items", ["강사비", "재료비/렌털비", "차시 수", "그룹(분반) 수", "기타 항목", "일정·유효기간"], []) + '</div><div class="field"><label>희망 합계(선택)</label><input name="wantTotal" type="number" min="0" step="10000" value="' + h(app.offerBudget || "") + '"></div><div class="field full"><label>요청 내용</label><textarea name="text" maxlength="500" required placeholder="예: 재료비를 렌털로 바꿀 수 있을까요? 예산이 150만원입니다."></textarea></div></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">수정 요청 보내기</button></div></form>');
}
function openAccept(app) {
  const q = latestQuote(app); if (!q) return;
  if (quoteValidity(q).expired) { showToast("유효기간이 지난 견적은 수락할 수 없습니다. 재견적을 요청하세요."); return; }
  openModal('<form id="acceptForm" data-id="' + app.id + '"><h2 id="modalTitle">이 견적으로 합의할까요?</h2><p>수락하면 견적이 고정되고 시간표 조정과 서류 체크가 시작됩니다. 서로의 연락처는 <b>계약·수업 확정 뒤</b>에 공개됩니다. (학교 내부 결재·계약 절차를 대신하지 않습니다.)</p>' + quoteTable(q) + '<label class="checkline"><input type="checkbox" name="ok" required>강사비·재료비(렌털비)·기타 금액과 그룹·차시 수를 확인했습니다.</label><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">견적 수락</button></div></form>');
}
function openReject(app) {
  openModal('<form id="rejectForm" data-id="' + app.id + '"><h2 id="modalTitle">신청을 거절합니다</h2><p>' + h(app.schoolName) + ' · ' + h(app.programTitle) + '<br>거절 사유는 학교에 그대로 전달됩니다.</p><div class="field"><label>거절 사유</label><select name="reason">' + optionList(["희망 일정에 운영이 어렵습니다", "요청 인원(정원)을 수용하기 어렵습니다", "제시 예산으로 운영이 어렵습니다", "운영 지역 밖입니다", "요청 내용과 프로그램이 맞지 않습니다", "기타"], "") + '</select></div><div class="field" style="margin-top:10px"><label>상세 사유 · 대안 제안(선택)</label><textarea name="note" maxlength="300" placeholder="예: 3월은 어렵지만 4월 둘째 주부터 가능합니다."></textarea></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">돌아가기</button><button class="btn danger" type="submit">거절 처리</button></div></form>');
}
function openComplete(app) {
  openModal('<form id="completeForm" data-id="' + app.id + '"><h2 id="modalTitle">수업 완료와 후기</h2><p>완료 처리 후 서류 기록은 ' + RETENTION_DAYS + '일 뒤 파기 예정으로 표시됩니다.</p><div class="field"><label>별점</label><select name="rating">' + optionList([5, 4, 3, 2, 1].map(n => [n, n + "점"]), 5) + '</select></div><div class="field" style="margin-top:10px"><label>후기(선택)</label><textarea name="text" maxlength="300"></textarea></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">완료로 기록</button></div></form>');
}
function openUpload(app, doc) {
  const def = DOC_DEFS[doc.key], ins = doc.instructorId && app.instructors.find(i => i.id === doc.instructorId);
  openModal('<form id="uploadForm" data-id="' + app.id + '" data-doc="' + doc.id + '"><h2 id="modalTitle">' + h(def.label) + ' 제출</h2><p>' + (ins ? "강사 " + h(ins.name) + " · " : "") + h(def.desc) + '<br><b>시제품: 파일 본문은 서버에 올리지 않고 파일명·크기만 상대에게 공유합니다.</b></p><div class="field"><label>파일 (PDF·이미지·HWP·문서, 20MB 이하)</label><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.hwp,.hwpx,.doc,.docx,.ppt,.pptx,.zip" required></div>' + (def.level !== "일반" ? '<div class="privacy-box"><b>민감 서류 제출 확인</b><label class="checkline" style="margin-top:6px"><input type="checkbox" name="c1" required>강사 본인에게 수집 목적·학교 제공 사실을 알리고 동의를 받았습니다. 주민등록번호는 가렸습니다.</label></div>' : '') + '<div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">제출</button></div></form>');
}
function openMarkDoc(app, doc) {
  const def = DOC_DEFS[doc.key], ins = doc.instructorId && app.instructors.find(i => i.id === doc.instructorId);
  const check = def.mode === "check";
  openModal('<form id="markDocForm" data-id="' + app.id + '" data-doc="' + doc.id + '"><h2 id="modalTitle">' + h(def.label) + (check ? " · 조회 완료 표시" : " · 제출 완료 표시") + '</h2><p>' + (ins ? "강사 " + h(ins.name) + " · " : "") + h(def.desc) + '</p><div class="privacy-box"><label class="checkline"><input type="checkbox" name="c1" required>' + (check ? "강사 동의를 받아 성범죄 경력 조회를 마쳤습니다. 조회 결과 문서는 이곳에 올리지 않습니다." : "학교 행정실이 안내한 방법(공문·업무메일 등)으로 직접 제출했습니다. 주민등록번호·계좌번호는 이곳에 적지 않습니다.") + '</label></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">' + (check ? "조회 완료로 표시" : "제출 완료로 표시") + '</button></div></form>');
}
function openProgramForm(pid) {
  const me = currentAccount("vendor");
  const p = pid ? programById(pid) : { title: "", kind: KINDS[0], topic: TOPICS[0], gradeMin: 3, gradeMax: 6, capacity: 25, sessions: 4, instructorFee: 60000, materialType: "재료비", materialFee: 3000, materialUnit: "인당", regions: (me || {}).regions || [], days: ["화", "목"], summary: "" };
  const grades = Array.from({ length: 12 }, (_, i) => [i + 1, formatGrade(i + 1) + "학년"]);
  openModal('<form id="programForm" data-id="' + h(pid || "") + '"><h2 id="modalTitle">' + (pid ? "프로그램 수정" : "새 프로그램 등록") + '</h2><p>제출하면 관리자 심사 후 학교 추천에 노출됩니다.' + (pid && p.status === "승인" ? " <b>수정하면 재심사 동안 노출이 중단됩니다.</b>" : "") + '</p><div class="form-grid"><div class="field full"><label>프로그램명</label><input name="title" maxlength="40" value="' + h(p.title) + '" required></div><div class="field"><label>운영 형태</label><select name="kind">' + optionList(KINDS, p.kind) + '</select></div><div class="field"><label>주제</label><select name="topic">' + optionList(TOPICS, p.topic) + '</select></div><div class="field"><label>대상 학년(부터)</label><select name="gradeMin">' + optionList(grades, p.gradeMin) + '</select></div><div class="field"><label>대상 학년(까지)</label><select name="gradeMax">' + optionList(grades, p.gradeMax) + '</select></div><div class="field"><label>회당 최대 인원(정원)</label><input name="capacity" type="number" min="1" max="300" value="' + h(p.capacity) + '"></div><div class="field"><label>기본 차시(학급당)</label><input name="sessions" type="number" min="1" max="30" value="' + h(p.sessions) + '"></div><div class="field"><label>강사비(1차시·1그룹)</label><input name="instructorFee" type="number" min="0" step="1000" value="' + h(p.instructorFee) + '"></div><div class="field"><label>재료비/렌털비 구분</label><select name="materialType">' + optionList(["재료비", "렌털비", "없음"], p.materialType) + '</select></div><div class="field full"><label>재료비/렌털비 단가</label><div class="row-flex"><input name="materialFee" type="number" min="0" step="500" value="' + h(p.materialFee) + '" style="flex:1"><select name="materialUnit" style="width:auto">' + optionList(["인당", "그룹당", "일괄"], p.materialUnit) + '</select></div></div><div class="field full"><label>운영 지역</label>' + checkGroup("regions", REGIONS, p.regions) + '</div><div class="field full"><label>운영 가능 요일</label>' + checkGroup("days", WEEKDAYS, p.days) + '</div><div class="field full"><label>프로그램 소개</label><textarea name="summary" maxlength="300" required>' + h(p.summary) + '</textarea></div></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">심사 요청</button></div></form>', true);
}
function openAutoSchedule(app) {
  const prog = programById(app.programId);
  const days = (app.wishDays && app.wishDays.length ? app.wishDays.filter(d => !prog || prog.days.includes(d)) : []);
  const useDays = days.length ? days : (prog ? prog.days : WEEKDAYS);
  const periods = app.wishPeriods && app.wishPeriods.length ? app.wishPeriods.map(Number) : [1, 2, 3, 4, 5, 6];
  let start = app.wishDate; if (!start || daysUntil(start) < 0) { const d = new Date(); d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); start = isoDate(d); }
  openModal('<form id="autoForm" data-id="' + app.id + '"><h2 id="modalTitle">시간표 자동 배치</h2><p>고른 요일·교시에 차시 순서대로(1차시 전 학급 → 2차시 전 학급…) 겹치지 않게 채웁니다. 이후 표에서 칸별로 고칠 수 있고, 상대가 확인해야 확정됩니다.</p><div class="form-grid"><div class="field"><label>시작일</label><input name="start" type="date" value="' + h(start) + '" required></div><div class="field"><label>1차시 길이</label><select name="span">' + optionList([[1, "1교시"], [2, "2교시(블록)"]], 1) + '</select></div><div class="field full"><label>요일</label>' + checkGroup("days", WEEKDAYS, useDays) + '</div><div class="field full"><label>사용할 교시</label>' + checkGroup("periods", PERIODS, periods) + '</div><label class="checkline field full"><input type="checkbox" name="keep" checked>이미 양측 확정된 칸은 그대로 둡니다.</label></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn primary" type="submit">배치하기</button></div></form>');
}
function autoFill(app, opt, who) {
  const slots = app.schedule.slots;
  const pending = slots.filter(s => !(opt.keep && slotOk(s))).sort((a, b) => a.session - b.session || slots.indexOf(a) - slots.indexOf(b));
  const fixed = slots.filter(s => opt.keep && slotOk(s));
  const periods = opt.periods.map(Number).sort((a, b) => a - b), span = Number(opt.span) || 1;
  const d = new Date(opt.start + "T00:00:00"); let guard = 0, i = 0;
  const groupDays = {}; // 같은 학급은 하루 1차시
  while (i < pending.length && guard++ < 400) {
    const ds = isoDate(d), dn = DAY_NAMES[d.getDay()];
    if (opt.days.includes(dn)) {
      for (let k = 0; k < periods.length && i < pending.length; k++) {
        const p = periods[k]; let okBlock = true;
        for (let x = 0; x < span; x++) if (!periods.includes(p + x)) okBlock = false;
        if (!okBlock) continue;
        if (fixed.some(f => f.date === ds && Number(f.start) <= p + span - 1 && p <= Number(f.start) + Number(f.span) - 1)) continue;
        let idx = -1; for (let j = i; j < pending.length; j++) { if (!groupDays[pending[j].group + "|" + ds]) { idx = j; break; } }
        if (idx < 0) break;
        const s = pending.splice(idx, 1)[0]; pending.splice(i, 0, s);
        s.date = ds; s.start = String(p); s.span = String(span); s.by = who; s.okSchool = who === "school"; s.okVendor = who === "vendor";
        groupDays[s.group + "|" + ds] = 1; i++; k += span - 1;
      }
    }
    d.setDate(d.getDate() + 1);
  }
  return pending.length - i;
}
function openAdminVendor() {
  openModal('<form id="adminVendorForm"><h2 id="modalTitle">업체 직접 등록</h2><p>관리자가 등록한 업체는 바로 승인 상태가 되며 비밀번호 ' + DEMO_PW.vendor + '가 발급됩니다(시연).</p>' + vendorFields({}) + '<div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn purple" type="submit">등록</button></div></form>', true);
}
function openAdminSchool() {
  openModal('<form id="adminSchoolForm"><h2 id="modalTitle">학교 계정 발급</h2><p>비밀번호 ' + DEMO_PW.school + '로 발급됩니다(시연). 학교가 ‘학교 정보’에서 바꿀 수 있습니다.</p><div class="form-grid"><div class="field full"><label>학교 이름</label><input name="name" maxlength="40" required></div><div class="field"><label>학교급</label><select name="level">' + optionList(LEVELS, "초") + '</select></div><div class="field"><label>지역</label><select name="region">' + optionList(REGIONS, "동부") + '</select></div><div class="field full"><label>대표 담당 교사(가상)</label><input name="contactName" maxlength="20" required></div></div><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn purple" type="submit">발급</button></div></form>');
}

/* ---------- 서류 양식·내보내기 ---------- */
function exportFile(name, content, type) { const b = new Blob([content], { type: type || "application/json;charset=utf-8" }); const u = URL.createObjectURL(b); const a = document.createElement("a"); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
function downloadTemplate(kind, app) {
  const title = kind === "consent" ? "개인정보 수집·이용 및 제3자 제공 동의서" : "강사카드";
  let body;
  if (kind === "consent") body = '<h1>' + title + '</h1><p>' + h(app.vendorName) + '은(는) ' + h(app.schoolName) + ' 교육 프로그램(' + h(app.programTitle) + ') 강사 운영을 위해 아래와 같이 개인정보를 수집·이용하고 학교에 제공합니다.</p><table><tr><th>수집 항목</th><td>성명, 연락처, 학력·경력</td></tr><tr><th>수집·이용 목적</th><td>강사 이력 확인, 수업 운영 연락</td></tr><tr><th>제공받는 자</th><td>' + h(app.schoolName) + '</td></tr><tr><th>보유·이용 기간</th><td>목적 달성 후 지체 없이 파기(관계 법령에 따른 회계 증빙 보존 기간 제외)</td></tr><tr><th>동의 거부 권리</th><td>동의를 거부할 수 있으나, 거부 시 강의 배정이 어려울 수 있습니다.</td></tr></table><p>※ 강사료 지급에 필요한 주민등록번호·계좌 정보는 학교 행정실 양식으로 별도 제출합니다.</p><p>□ 개인정보 수집·이용에 동의합니다.<br>□ 학교(제3자) 제공에 동의합니다.</p><p style="margin-top:40px">20&nbsp;&nbsp;&nbsp;&nbsp;년&nbsp;&nbsp;&nbsp;&nbsp;월&nbsp;&nbsp;&nbsp;&nbsp;일 &nbsp;&nbsp; 성명: ____________ (서명)</p>';
  else body = '<h1>' + title + '</h1><p>프로그램: ' + h(app.programTitle) + ' / 업체: ' + h(app.vendorName) + ' / 학교: ' + h(app.schoolName) + '</p><table><tr><th>성명</th><td></td><th>연락처</th><td></td></tr><tr><th>최종 학력</th><td colspan="3"></td></tr><tr><th>관련 자격</th><td colspan="3"></td></tr><tr><th>주요 경력</th><td colspan="3" style="height:120px"></td></tr><tr><th>담당 과목·주제</th><td colspan="3"></td></tr><tr><th>성범죄 경력 조회 동의</th><td colspan="3">□ 동의 (학교가 조회, 결과 문서는 예산잇다에 저장하지 않음)</td></tr></table>';
  const html = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>' + title + '</title><style>body{font-family:sans-serif;max-width:720px;margin:30px auto;font-size:14px}table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:8px;text-align:left}th{background:#f2f2f2;width:22%}</style></head><body>' + body + '<p style="color:#888;font-size:11px;margin-top:30px">예산잇다 시제품 양식 예시 · 학교 양식이 있으면 학교 양식을 우선 사용하세요.</p></body></html>';
  exportFile(title + ".html", html, "text/html;charset=utf-8");
}
function exportIcs(app) {
  const slots = app.schedule.slots.filter(slotOk);
  if (!slots.length) return showToast("양측이 확정한 시간표 칸이 없습니다.");
  const pad = n => String(n).padStart(2, "0");
  const endOf = (start, span) => { const hh = Number(start.slice(0, 2)), mm = Number(start.slice(2)); const t = hh * 60 + mm + PERIOD_MIN * Number(span) + 10 * (Number(span) - 1); return pad(Math.floor(t / 60)) + pad(t % 60); };
  const esc = s => String(s).replace(/[\\,;]/g, m => "\\" + m).replace(/\n/g, "\\n");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Edu-it//Yesanitda//KO", "CALSCALE:GREGORIAN"];
  slots.forEach(s => {
    const st = PERIOD_START[Number(s.start)] || "0900", day = s.date.replace(/-/g, "");
    lines.push("BEGIN:VEVENT", "UID:" + s.id + "@yesanitda", "DTSTAMP:" + new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z", "DTSTART:" + day + "T" + st + "00", "DTEND:" + day + "T" + endOf(st, s.span) + "00", "SUMMARY:" + esc(app.programTitle + " · " + s.group + " " + s.session + "차시"), "DESCRIPTION:" + esc(app.schoolName + " · " + app.vendorName + " · " + s.start + "교시 시작"), "BEGIN:VALARM", "TRIGGER:-P1D", "ACTION:DISPLAY", "DESCRIPTION:" + esc("내일 수업: " + app.programTitle), "END:VALARM", "END:VEVENT");
  });
  lines.push("END:VCALENDAR");
  exportFile("예산잇다_" + app.programTitle + "_시간표.ics", lines.join("\r\n"), "text/calendar;charset=utf-8");
  showToast("확정된 " + slots.length + "칸을 캘린더 파일로 내려받았습니다(D-1 알림 포함). 교시 시각은 학교 일과에 맞게 조정하세요.");
}
function exportJSON() { const safe = clone(db); [safe.schools, safe.vendors, safe.admins].forEach(l => l.forEach(u => { u.pw = "(생략)"; })); exportFile("예산잇다_시연데이터.json", JSON.stringify(safe, null, 2)); showToast("시연 데이터를 내려받았습니다(비밀번호 해시 제외)."); }
function exportCSV() { const rows = [["신청ID", "학교", "담당 교사", "프로그램", "업체", "상태", "예상액", "합의/최근 견적", "강사비", "재료비/렌털비", "수수료 요율", "수수료", "신청일"]]; db.applications.forEach(a => { const q = agreedQuote(a) || latestQuote(a), t = q ? quoteTotals(q) : null; rows.push([a.id, a.schoolName, a.teacherName, a.programTitle, a.vendorName, APP_STATUS[a.status].label, a.estimate.total, t ? t.total : "", t ? t.instructorTotal : "", t ? (q.materialType + " " + t.materialTotal) : "", CONTRACTED.includes(a.status) ? pct(feeRate(a)) : "", CONTRACTED.includes(a.status) ? feeAmount(a) : "", a.createdAt]); }); const csv = "﻿" + rows.map(r => r.map(v => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(",")).join("\n"); exportFile("예산잇다_신청목록.csv", csv, "text/csv;charset=utf-8"); }

/* ---------- 합의 시작 ---------- */
function newDoc(key, owner, insId) { return { id: uid("doc"), key: key, owner: owner, instructorId: insId || null, status: "미제출", file: null, note: "", log: [] }; }
function findDoc(app, docId) { return (app.docs || []).find(d => d.id === docId) || null; }
function startAgreement(app, q) {
  app.agreedQuoteId = q.id; app.groups = q.groups; app.sessions = q.sessions;
  const slots = []; groupLabels(app, q.groups).forEach(g => { for (let s = 1; s <= q.sessions; s++) slots.push({ id: uid("slot"), group: g, session: s, date: "", start: "", span: "1", by: "", okSchool: false, okVendor: false }); });
  app.schedule = { slots: slots };
  app.instructors = [];
  app.docs = [newDoc("bizcert", "school"), newDoc("material", "vendor")];
}
function addInstructor(app, name) {
  const ins = { id: uid("ins"), name: name }; app.instructors.push(ins);
  INSTRUCTOR_DOCS.forEach(x => app.docs.push(newDoc(x[0], x[1], ins.id)));
  return ins;
}

/* ============================================================
   폼 제출
   ============================================================ */
const FORMS = {
  schoolLoginForm(f) {
    if (loginLock("school")) return;
    const d = new FormData(f), name = String(d.get("name") || "").trim(), pw = String(d.get("pw") || ""), teacher = String(d.get("teacher") || "").trim();
    if (!name) return showToast("학교 이름을 고르거나 입력해 주세요.");
    const s = db.schools.find(x => x.name.replace(/\s/g, "").toLowerCase() === name.replace(/\s/g, "").toLowerCase());
    if (!s) { ui.loginPrefill.school = { name: name }; askConfirm("등록되지 않은 학교입니다", "‘" + h(name) + "’ 계정이 없습니다. 새 학교 계정을 만들까요?", "새 학교 계정 만들기", () => { ui.loginMode.school = "signup"; closeModal(); render(); }); return; }
    if (s.pw !== hashPw(s.id, pw)) { ui.loginPrefill.school = { name: s.name }; return failLogin("school", "비밀번호가 올바르지 않습니다."); }
    if (s.status === "정지") return showToast("정지된 학교 계정입니다. 사유: " + (s.statusReason || "-"));
    ui.loginPrefill.school = { name: s.name };
    loginOk("school", s, { teacher: teacher });
    showToast(s.name + " · " + teacherName() + " 선생님, 환영합니다.");
  },
  schoolSignupForm(f) {
    const d = new FormData(f), v = k => String(d.get(k) || "").trim();
    if (!v("name") || !v("contactName")) return showToast("학교 이름과 담당 교사 이름을 입력해 주세요.");
    if (db.schools.some(s => s.name.replace(/\s/g, "") === v("name").replace(/\s/g, ""))) return showToast("이미 있는 학교입니다. 접속 화면에서 비밀번호로 들어가세요.");
    if (v("pw").length < 4 || v("pw") !== String(d.get("pw2"))) return showToast("비밀번호는 4자 이상, 확인 값과 같아야 합니다.");
    if (!d.get("agree")) return showToast("이용약관·개인정보 수집에 동의해 주세요.");
    const id = uid("s");
    const s = { id: id, name: v("name"), region: v("region"), level: v("level"), contactName: v("contactName"), contactPhone: "", pw: hashPw(id, v("pw")), status: "정상", statusReason: "", createdAt: stamp(), lastLoginAt: "" };
    db.schools.push(s); addAdminLog("새 학교 계정: " + s.name);
    ui.loginMode.school = "login"; ui.loginPrefill.school = { name: s.name };
    loginOk("school", s, { teacher: s.contactName });
    showToast("학교 계정을 만들었습니다. 바로 사용할 수 있습니다.");
  },
  vendorLoginForm(f) {
    if (loginLock("vendor")) return;
    const d = new FormData(f), v = db.vendors.find(x => x.id === d.get("vendorId"));
    if (!v) return showToast("업체를 골라 주세요.");
    ui.loginPrefill.vendor = { id: v.id };
    if (v.pw !== hashPw(v.id, String(d.get("pw") || ""))) return failLogin("vendor", "비밀번호가 올바르지 않습니다.");
    if (v.status === "정지") return showToast("정지된 업체입니다. 사유: " + (v.statusReason || "-"));
    loginOk("vendor", v); showToast(v.name + "님, 환영합니다.");
  },
  vendorSignupForm(f) {
    const v = readVendorFields(f), d = new FormData(f), pw = String(d.get("pw") || "");
    const err = validVendor(v); if (err) return showToast(err);
    if (db.vendors.some(x => x.bizNo.replace(/-/g, "") === v.bizNo.replace(/-/g, ""))) return showToast("이미 등록된 사업자등록번호입니다.");
    if (db.vendors.some(x => x.name === v.name)) return showToast("이미 등록된 업체명입니다.");
    if (pw.length < 4 || pw !== String(d.get("pw2"))) return showToast("비밀번호는 4자 이상, 확인 값과 같아야 합니다.");
    if (!d.get("agree")) return showToast("동의 항목을 확인해 주세요.");
    const id = uid("v");
    const nv = Object.assign(v, { id: id, pw: hashPw(id, pw), status: "대기", statusReason: "", createdAt: stamp(), approvedAt: "", lastLoginAt: "" });
    db.vendors.push(nv); addAdminLog("업체 등록 신청: " + nv.name);
    ui.loginMode.vendor = "login"; ui.vendorTab = "programs";
    loginOk("vendor", nv); showToast("등록 신청 완료. 관리자 승인 전에도 프로그램을 미리 등록할 수 있습니다.");
  },
  adminLoginForm(f) {
    if (loginLock("admin")) return;
    const pw = String(new FormData(f).get("pw") || ""), a = db.admins[0];
    if (!a || a.pw !== hashPw(a.id, pw)) return failLogin("admin", "관리자 비밀번호가 올바르지 않습니다.");
    loginOk("admin", a); showToast("운영 관리자로 접속했습니다.");
  },
  schoolProfileForm(f) {
    const me = currentAccount("school"), d = new FormData(f), pw = String(d.get("pw") || "");
    if (pw && (pw.length < 4 || pw !== String(d.get("pw2")))) return showToast("새 비밀번호는 4자 이상, 확인 값과 같아야 합니다.");
    Object.assign(me, { level: String(d.get("level")), region: String(d.get("region")), contactName: String(d.get("contactName") || "").trim() || me.contactName, contactPhone: String(d.get("contactPhone") || "").trim() });
    if (pw) me.pw = hashPw(me.id, pw);
    saveAndRender("학교 정보를 저장했습니다." + (pw ? " 비밀번호도 바꿨습니다." : ""));
  },
  vendorProfileForm(f) {
    const me = currentAccount("vendor"), v = readVendorFields(f), d = new FormData(f), pw = String(d.get("pw") || ""); v.name = me.name; v.bizNo = me.bizNo;
    const err = validVendor(v); if (err) return showToast(err);
    if (pw && (pw.length < 4 || pw !== String(d.get("pw2")))) return showToast("새 비밀번호는 4자 이상, 확인 값과 같아야 합니다.");
    Object.assign(me, { ceo: v.ceo, manager: v.manager, phone: v.phone, years: v.years, summary: v.summary, regions: v.regions });
    if (pw) me.pw = hashPw(me.id, pw);
    if (me.status === "반려") { me.status = "대기"; me.statusReason = ""; addAdminLog(me.name + " 업체가 정보 수정 후 재심사 요청"); }
    saveAndRender("업체 정보를 저장했습니다.");
  },
  programForm(f) {
    const me = currentAccount("vendor"), d = new FormData(f), pid = f.dataset.id;
    const data = { title: String(d.get("title") || "").trim(), kind: String(d.get("kind")), topic: String(d.get("topic")), gradeMin: Number(d.get("gradeMin")), gradeMax: Number(d.get("gradeMax")), capacity: Math.max(1, Number(d.get("capacity")) || 1), sessions: Math.max(1, Number(d.get("sessions")) || 1), instructorFee: Math.max(0, Number(d.get("instructorFee")) || 0), materialType: String(d.get("materialType")), materialFee: Math.max(0, Number(d.get("materialFee")) || 0), materialUnit: String(d.get("materialUnit")), regions: checkedValues(f, "regions"), days: checkedValues(f, "days"), summary: String(d.get("summary") || "").trim() };
    if (!data.title || !data.summary) return showToast("프로그램명과 소개를 입력해 주세요.");
    if (data.gradeMin > data.gradeMax) return showToast("대상 학년 범위를 확인해 주세요.");
    if (!data.regions.length || !data.days.length) return showToast("운영 지역과 요일을 골라 주세요.");
    if (data.materialType === "없음") data.materialFee = 0;
    if (pid) { const p = programById(pid); Object.assign(p, data, { status: "대기", rejectReason: "", submittedAt: stamp() }); addAdminLog(me.name + " 프로그램 수정·재심사 요청: " + p.title); }
    else { db.programs.push(Object.assign(data, { id: uid("p"), vendorId: me.id, status: "대기", rejectReason: "", hidden: false, hideReason: "", createdAt: stamp(), submittedAt: stamp(), reviewedAt: "" })); addAdminLog(me.name + " 새 프로그램 심사 요청: " + data.title); }
    ui.vendorTab = "programs"; rankedResults = rankPrograms(query || defaultQuery(null)); saveAndRender("심사 요청을 보냈습니다. 관리자 승인 후 학교 추천에 노출됩니다.");
  },
  applyForm(f) {
    const me = currentAccount("school"), r = rankedResults.find(x => x.program.id === f.dataset.id); if (!me || !r) return;
    const d = new FormData(f), p = r.program, e = r.plan;
    const app = { id: uid("app"), programId: p.id, programTitle: p.title, kind: p.kind, vendorId: p.vendorId, vendorName: r.vendor.name, schoolId: me.id, schoolName: me.name, teacherName: teacherName(), region: query.region, grade: query.grade, students: e.students, classes: e.classes, perClass: e.perClass, mode: e.mode, groups: e.groups, sessions: e.sessions, estimate: { instructor: e.instructor, material: e.material, total: e.total }, extraCost: Number(query.extraCost) || 0, offerBudget: Number(d.get("offerBudget")) || 0, wishDate: String(d.get("wishDate") || ""), wishDays: checkedValues(f, "wishDays"), wishPeriods: checkedValues(f, "wishPeriods").map(Number), status: "신청", thread: [], events: [], agreedQuoteId: null, schedule: null, instructors: [], docs: [], cancelRequest: null, fee: null, review: null, adminNote: "", createdAt: stamp(), updatedAt: stamp() };
    app.thread.push({ id: uid("m"), type: "request", by: "school", name: me.name + " · " + teacherName(), offerBudget: app.offerBudget, wishDate: app.wishDate, wishDays: app.wishDays, wishPeriods: app.wishPeriods, text: maskContact(String(d.get("memo") || "").trim()).text, at: stamp() });
    addEvent(app, "", "신청", "신청 접수", "school", "추천 " + r.score + "점 · 예상 " + money(e.total));
    app.selection = selectionSnapshot(r); linkAppToProject(app, me);
    db.applications.push(app); setSeen(app.id, "school");
    ui.schoolTab = "mine"; ui.openApp.school = app.id; ui.detailTab = "talk";
    saveAndRender("신청을 보냈습니다. 업체 견적이 오면 여기에서 확인합니다.");
  },
  quoteForm(f) {
    const app = findApp(f.dataset.id); if (!app) return;
    const q = readQuoteForm(f, app); delete q.students;
    const qm = maskIfPreContract(app, q.text); q.text = qm.text; if (qm.n) showToast("견적 메모의 연락처 " + qm.n + "건을 가렸습니다. " + "연락처는 계약·수업 확정 뒤에 공개됩니다. 그전까지는 예산잇다 메시지로 대화해 주세요.");
    if (!q.validUntil || daysUntil(q.validUntil) < 0) return showToast("유효기간을 오늘 이후로 정해 주세요.");
    const rev = app.thread.filter(t => t.type === "quote").length + 1;
    const entry = Object.assign({ id: uid("q"), type: "quote", by: "vendor", revision: rev, students: app.students, at: stamp() }, q);
    app.thread.push(entry); setStatus(app, "견적", "vendor", rev > 1 ? "재견적 제안" : "견적 제안", "합계 " + money(quoteTotals(entry).total) + " · " + dateLabel(q.validUntil) + "까지 유효");
    saveAndRender("견적을 학교에 보냈습니다." + (qm.n ? " 메모의 연락처 " + qm.n + "건은 가렸습니다(계약·수업 확정 뒤 공개)." : ""));
  },
  counterForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; const d = new FormData(f);
    const cm = maskIfPreContract(app, String(d.get("text") || "").trim()), text = cm.text; if (!text) return showToast("요청 내용을 적어 주세요.");
    if (cm.n) showToast("연락처 " + cm.n + "건을 가렸습니다. " + "연락처는 계약·수업 확정 뒤에 공개됩니다. 그전까지는 예산잇다 메시지로 대화해 주세요.");
    app.thread.push({ id: uid("m"), type: "counter", by: "school", name: actorName("school"), items: checkedValues(f, "items"), wantTotal: Number(d.get("wantTotal")) || 0, text: text, at: stamp() });
    setStatus(app, "조율", "school", "수정 요청", text.slice(0, 60)); saveAndRender("수정 요청을 보냈습니다. 업체 재견적을 기다립니다." + (cm.n ? " 연락처 " + cm.n + "건은 가렸습니다(계약·수업 확정 뒤 공개)." : ""));
  },
  acceptForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; if (!f.querySelector('[name="ok"]').checked) return showToast("금액과 조건을 확인해 주세요.");
    const q = latestQuote(app); if (!q || quoteValidity(q).expired) return showToast("유효기간이 지난 견적은 수락할 수 없습니다.");
    startAgreement(app, q); app.teacherName = teacherName();
    sysMsg(app, "학교가 견적(" + money(quoteTotals(q).total) + ")을 수락했습니다. 시간표·서류 탭이 열렸습니다(연락처는 계약·수업 확정 뒤 공개).");
    setStatus(app, "합의", "school", "견적 수락·합의", money(quoteTotals(q).total));
    ui.detailTab = "schedule"; saveAndRender("합의되었습니다. 이제 시간표와 서류를 맞춰 주세요.");
  },
  rejectForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; const d = new FormData(f);
    app.rejectReason = String(d.get("reason")) + (String(d.get("note") || "").trim() ? " · " + String(d.get("note")).trim() : "");
    sysMsg(app, "업체가 신청을 거절했습니다: " + app.rejectReason);
    setStatus(app, "거절", "vendor", "신청 거절", app.rejectReason); saveAndRender("신청을 거절했습니다. 사유가 학교에 전달됩니다.");
  },
  completeForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; const d = new FormData(f);
    app.review = { rating: Number(d.get("rating")), text: String(d.get("text") || "").trim(), at: stamp() };
    app.purgeAt = new Date(Date.now() + RETENTION_DAYS * 864e5).toISOString();
    sysMsg(app, "수업 완료 · 후기 " + d.get("rating") + "점"); setStatus(app, "완료", "school", "수업 완료·후기", app.review.rating + "점"); saveAndRender("완료와 후기를 기록했습니다.");
  },
  autoForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; const d = new FormData(f);
    const opt = { start: String(d.get("start")), span: String(d.get("span")), days: checkedValues(f, "days"), periods: checkedValues(f, "periods"), keep: !!d.get("keep") };
    if (!opt.start || !opt.days.length || !opt.periods.length) return showToast("시작일·요일·교시를 골라 주세요.");
    const left = autoFill(app, opt, viewer());
    sysMsg(app, sideLabel(viewer()) + "이(가) 시간표를 자동 배치했습니다. 상대 확인이 필요합니다."); addEvent(app, app.status, app.status, "시간표 자동 배치", viewer(), "");
    saveAndRender(left > 0 ? "교시가 부족해 " + left + "칸을 배치하지 못했습니다. 요일·교시를 늘려 보세요." : "배치했습니다. 상대가 확인하면 확정됩니다.");
  },
  instructorForm(f) {
    const app = findApp(f.dataset.id); if (!app) return; const name = String(new FormData(f).get("iname") || "").trim(); if (!name) return;
    addInstructor(app, name);
    sysMsg(app, "업체가 강사(" + name + ")를 등록했습니다."); addEvent(app, app.status, app.status, "강사 등록", "vendor", name); saveAndRender("강사를 추가했습니다. 강사별 서류를 챙겨 주세요.");
  },
  uploadForm(f) {
    const app = findApp(f.dataset.id), doc = app && findDoc(app, f.dataset.doc); if (!doc) return;
    const file = f.querySelector('[name="file"]').files[0];
    if (!file) return showToast("파일을 골라 주세요.");
    if (file.size > 20 * 1048576) return showToast("20MB 이하 파일만 제출할 수 있습니다.");
    for (const c of f.querySelectorAll('input[type="checkbox"][required]')) if (!c.checked) return showToast("제출 확인 항목에 체크해 주세요.");
    FILES.set(doc.id, file);
    doc.file = { name: file.name, size: file.size, type: file.type, at: stamp() }; doc.status = "제출"; doc.note = "";
    doc.log.push({ who: viewer(), action: "제출", at: stamp() });
    sysMsg(app, sideLabel(viewer()) + "이(가) 서류를 제출했습니다: " + DOC_DEFS[doc.key].label);
    app.updatedAt = stamp(); saveAndRender("서류를 제출했습니다. 상대가 확인하면 완료됩니다.");
  },
  markDocForm(f) {
    const app = findApp(f.dataset.id), doc = app && findDoc(app, f.dataset.doc); if (!doc) return;
    if (!f.querySelector('[name="c1"]').checked) return showToast("확인 항목에 체크해 주세요.");
    const def = DOC_DEFS[doc.key];
    doc.status = def.mode === "check" ? "확인" : "제출"; doc.note = "";
    doc.log.push({ who: viewer(), action: def.mode === "check" ? "조회 완료 표시" : "플랫폼 밖 제출 표시", at: stamp() });
    sysMsg(app, sideLabel(viewer()) + ": " + def.label + (def.mode === "check" ? " 조회 완료" : " 제출 완료(플랫폼 밖)"));
    app.updatedAt = stamp(); saveAndRender("표시했습니다.");
  },
  dupForm(f) { const pid = f.dataset.id; closeModal(); openApply(pid, true); },
  reasonForm(f) {
    const reason = String(new FormData(f).get("reason") || "").trim();
    if (f.dataset.required && !reason) return showToast("사유를 적어 주세요.");
    const cb = pendingAsk; pendingAsk = null; if (cb) cb(reason);
  },
  confirmForm() { const cb = pendingAsk; pendingAsk = null; if (cb) cb(); },
  adminVendorForm(f) {
    const v = readVendorFields(f); const err = validVendor(v); if (err) return showToast(err);
    if (db.vendors.some(x => x.bizNo.replace(/-/g, "") === v.bizNo.replace(/-/g, ""))) return showToast("이미 등록된 사업자등록번호입니다.");
    const id = uid("v");
    db.vendors.push(Object.assign(v, { id: id, pw: hashPw(id, DEMO_PW.vendor), status: "승인", statusReason: "", createdAt: stamp(), approvedAt: stamp(), lastLoginAt: "" }));
    addAdminLog("관리자가 업체 직접 등록: " + v.name); saveAndRender("업체를 등록했습니다. 비밀번호: " + DEMO_PW.vendor);
  },
  adminSchoolForm(f) {
    const d = new FormData(f), name = String(d.get("name") || "").trim();
    if (!name || db.schools.some(s => s.name === name)) return showToast("학교 이름을 확인해 주세요(중복 불가).");
    const id = uid("s");
    db.schools.push({ id: id, name: name, region: String(d.get("region")), level: String(d.get("level")), contactName: String(d.get("contactName") || "").trim(), contactPhone: "", pw: hashPw(id, DEMO_PW.school), status: "정상", statusReason: "", createdAt: stamp(), lastLoginAt: "" });
    addAdminLog("학교 계정 발급: " + name); saveAndRender("학교 계정을 발급했습니다. 비밀번호: " + DEMO_PW.school);
  },
  resetForm(f) {
    const withSamples = !!new FormData(f).get("samples");
    FILES.clear(); db = freshStore(withSamples); Store.replaceAll(db);
    // 시연 기본 계정(id 고정)의 접속은 유지. 새로 만든 계정은 사라지므로 자동으로 접속 화면이 됩니다.
    ui.openApp = { school: "", vendor: "", admin: "" }; compareIds = [];
    rankedResults = rankPrograms(query || defaultQuery(null)); saveAndRender("시연 데이터를 초기화했습니다." + (withSamples ? " (예시 신청 포함)" : ""));
  }
};
function readVendorFields(form) { const d = new FormData(form); return { name: String(d.get("name") || "").trim(), bizNo: String(d.get("bizNo") || "").trim(), ceo: String(d.get("ceo") || "").trim(), manager: String(d.get("manager") || "").trim(), phone: String(d.get("phone") || "").trim(), years: Number(d.get("years") || 0), summary: String(d.get("summary") || "").trim(), regions: checkedValues(form, "regions") }; }
function validVendor(v) { if (!v.name || !v.ceo || !v.manager) return "업체명·대표자·담당자를 입력해 주세요."; if (!/^\d{3}-?\d{2}-?\d{5}$/.test(v.bizNo)) return "사업자등록번호 10자리를 확인해 주세요."; if (!v.regions.length) return "운영 지역을 하나 이상 골라 주세요."; return ""; }

/* ============================================================
   버튼 동작
   ============================================================ */
function adminAct(app, type, note, fn) { fn(); addEvent(app, app.status, app.status, type, "admin", note); addAdminLog(type + ": " + app.schoolName + " ↔ " + app.vendorName + (note ? " · " + note : "")); saveAndRender(type + " 처리했습니다."); }
const ACTIONS = {
  "close-modal": () => closeModal(),
  "logout": () => { const me = currentAccount(portal); delete session[portal]; saveSession(); ui.openApp[portal] = ""; render(); showToast((me ? me.name + " · " : "") + "접속을 종료했습니다."); },
  "login-mode": t => { ui.loginMode[t.dataset.role] = t.dataset.mode; render(); },
  "pick-school": t => { ui.loginPrefill.school = { name: t.dataset.name }; render(); const pw = $("#sl-pw"); if (pw) pw.focus(); },
  /* 처음 화면 업무 버튼: 학교 화면을 열고, 접속 뒤 해당 탭을 바로 보여 줌 */
  "start-task": t => { const tab = t.dataset.tab || "home"; if (currentAccount("school")) { ui.schoolTab = tab; ui.openApp.school = ""; } else ui.nextSchoolTab = tab; if (location.hash === "#/school") render(); else location.hash = "#/school"; },
  "school-tab": t => { ui.schoolTab = t.dataset.tab; ui.openApp.school = ""; render(); },
  "vendor-tab": t => { ui.vendorTab = t.dataset.tab; ui.openApp.vendor = ""; render(); },
  "admin-tab": t => { ui.adminTab = t.dataset.tab; ui.openApp.admin = ""; render(); },
  "admin-app-view": t => { ui.adminAppView = t.dataset.view; render(); },
  "detail-tab": t => { ui.detailTab = t.dataset.tab; render(); },
  "open-app": t => {
    const app = findApp(t.dataset.id); if (!app) return;
    if (portal === "admin") {
      ui.adminTab = "applications";
      adminViewed = adminViewed || new Set();
      if (!adminViewed.has(app.id)) { adminViewed.add(app.id); addEvent(app, app.status, app.status, "관리자 열람", "admin", "감사 목적 열람"); addAdminLog("신청 열람: " + app.schoolName + " ↔ " + app.vendorName); saveStore(); }
    }
    ui.openApp[portal] = app.id; ui.detailTab = app.status === "합의" && portal !== "admin" ? "schedule" : "talk"; render(); window.scrollTo(0, 0);
  },
  "close-app": () => { ui.openApp[portal] = ""; render(); },
  "open-dup": t => { closeModal(); ui.schoolTab = "mine"; ui.openApp.school = t.dataset.id; ui.detailTab = "talk"; render(); window.scrollTo(0, 0); },
  "compare": t => { const id = t.dataset.id; compareIds = compareIds.includes(id) ? compareIds.filter(x => x !== id) : compareIds.concat([id]).slice(-3); refreshResults(); },
  "clear-compare": () => { compareIds = []; refreshResults(); },
  "apply": t => openApply(t.dataset.id),
  "quote": t => openQuote(findApp(t.dataset.id)),
  "counter": t => openCounter(findApp(t.dataset.id)),
  "accept-quote": t => openAccept(findApp(t.dataset.id)),
  "reject": t => openReject(findApp(t.dataset.id)),
  "cancel-before": t => { const app = findApp(t.dataset.id); askReason({ title: "신청을 취소할까요?", desc: "아직 합의 전이라 바로 취소됩니다.", button: "신청 취소", danger: true, onSubmit: reason => { sysMsg(app, "학교가 신청을 취소했습니다." + (reason ? " 사유: " + reason : "")); setStatus(app, "취소", "school", "합의 전 취소", reason); saveAndRender("신청을 취소했습니다."); } }); },
  "request-cancel": t => { const app = findApp(t.dataset.id); askReason({ title: "취소 요청", desc: "합의 이후에는 상대가 동의해야 취소됩니다. 상대가 응답하지 않으면 운영팀이 중재합니다.<br><br>" + (viewer() === "school" ? "취소하면 이 건의 <b>선정 사유서·견적 비교·협의 기록·서류 체크리스트</b>를 예산잇다에서 만들 수 없습니다. 따로 계약하면 이 서류를 직접 작성해야 합니다." : "취소된 건은 <b>예산잇다 계약 실적·후기·인증 업체 배지</b>에 반영되지 않습니다."), button: "상대에게 요청", danger: true, required: true, onSubmit: reason => { app.cancelRequest = { by: viewer(), reason: reason, at: stamp() }; sysMsg(app, sideLabel(viewer()) + "이(가) 취소를 요청했습니다: " + reason); addEvent(app, app.status, app.status, "취소 요청", viewer(), reason); saveAndRender("취소 요청을 보냈습니다."); } }); },
  "resolve-cancel": t => {
    const app = findApp(t.dataset.id); if (!app || !app.cancelRequest) return; const v = viewer();
    if (t.dataset.answer === "agree") { app.cancelRequest = null; app.purgeAt = new Date(Date.now() + RETENTION_DAYS * 864e5).toISOString(); sysMsg(app, "양측 합의로 취소되었습니다."); setStatus(app, "취소", v, "상호 합의 취소", ""); saveAndRender("취소에 동의했습니다."); }
    else askReason({ title: "취소 요청 거절", desc: "계속 진행하는 이유를 상대에게 알려 주세요.", button: "거절하고 계속 진행", onSubmit: note => { app.cancelRequest = null; sysMsg(app, sideLabel(v) + "이(가) 취소 요청을 거절했습니다." + (note ? " " + note : "")); addEvent(app, app.status, app.status, "취소 요청 거절", v, note); saveAndRender("취소 요청을 거절했습니다."); } });
  },
  "finalize": t => { const app = findApp(t.dataset.id); if (!app || !readiness(app).ready) return showToast("시간표·강사·서류가 모두 완료되어야 합니다."); askConfirm("계약·수업을 확정할까요?", "시간표·서류가 모두 준비되었습니다. 확정하면 양측 연락처가 공개되고, 운영팀이 업체에 계약 수수료(" + h(feeRateLabel(app)) + ")를 청구합니다(학교 부담 없음). 실제 계약은 학교 규정과 행정실 절차를 따릅니다.", "확정", () => { sysMsg(app, "학교가 계약·수업을 확정했습니다. 이제 양측 연락처가 공개됩니다."); setStatus(app, "확정", "school", "계약·수업 확정", "합의 금액 " + money(agreedTotal(app))); app.fee = { status: "청구 전", amount: feeAmount(app), billedAt: "", paidAt: "" }; saveAndRender("계약·수업을 확정했습니다."); }); },
  "start-class": t => { const app = findApp(t.dataset.id); if (!app) return; sysMsg(app, "업체가 수업 시작을 기록했습니다."); setStatus(app, "진행", "vendor", "수업 시작", ""); saveAndRender("수업 진행 상태로 바꿨습니다."); },
  "complete": t => openComplete(findApp(t.dataset.id)),
  "send-msg": t => {
    const app = findApp(t.dataset.id), box = $("#msgText"); if (!app || !box) return; const text = box.value.trim(); if (!text) return;
    if (/\d{6}\s*-\s*[1-4]\d{6}/.test(text)) { showToast("주민등록번호로 보이는 내용은 보낼 수 없습니다."); return; }
    if (/\d{2,6}-\d{2,6}-\d{2,8}/.test(text) && /계좌|통장|은행/.test(text)) { showToast("계좌번호로 보이는 내용은 메시지로 보낼 수 없습니다."); return; }
    const mm = maskIfPreContract(app, text);
    app.thread.push({ id: uid("m"), type: "msg", by: viewer(), name: viewer() === "school" ? actorName("school") : "", text: mm.text, masked: mm.n || undefined, at: stamp() }); app.updatedAt = stamp(); setSeen(app.id, viewer()); box.value = ""; saveStore(); render();
    if (mm.n) showToast("연락처 " + mm.n + "건을 가려서 보냈습니다. " + "연락처는 계약·수업 확정 뒤에 공개됩니다. 그전까지는 예산잇다 메시지로 대화해 주세요.");
  },
  "auto-schedule": t => openAutoSchedule(findApp(t.dataset.id)),
  "confirm-slot": t => { const app = findApp(t.dataset.id); const s = app && app.schedule.slots.find(x => x.id === t.dataset.slot); if (!s) return; if (viewer() === "school") s.okSchool = true; else s.okVendor = true; app.updatedAt = stamp(); saveStore(); render(); },
  "confirm-all-slots": t => { const app = findApp(t.dataset.id); if (!app) return; let n = 0; app.schedule.slots.forEach(s => { if (needsMyOk(s, viewer())) { if (viewer() === "school") s.okSchool = true; else s.okVendor = true; n++; } }); sysMsg(app, sideLabel(viewer()) + "이(가) 시간표 " + n + "칸을 확인했습니다."); addEvent(app, app.status, app.status, "시간표 확인", viewer(), n + "칸"); saveAndRender(n + "칸을 확인했습니다."); },
  "export-ics": t => exportIcs(findApp(t.dataset.id)),
  "remove-instructor": t => { const app = findApp(t.dataset.id); if (!app) return; askConfirm("강사를 삭제할까요?", "해당 강사의 서류 칸도 함께 삭제됩니다.", "삭제", () => { app.instructors = app.instructors.filter(i => i.id !== t.dataset.ins); app.docs.filter(d => d.instructorId === t.dataset.ins).forEach(d => FILES.delete(d.id)); app.docs = app.docs.filter(d => d.instructorId !== t.dataset.ins); saveAndRender("강사를 삭제했습니다."); }, true); },
  "upload-doc": t => { const app = findApp(t.dataset.id); const d = app && findDoc(app, t.dataset.doc); if (d) openUpload(app, d); },
  "mark-doc": t => { const app = findApp(t.dataset.id); const d = app && findDoc(app, t.dataset.doc); if (d) openMarkDoc(app, d); },
  "doc-template": t => downloadTemplate(t.dataset.kind, findApp(t.dataset.id)),
  "view-doc": t => { const app = findApp(t.dataset.id), d = app && findDoc(app, t.dataset.doc); if (!d) return; const blob = FILES.get(d.id); if (!blob) return showToast("파일 본문은 올린 탭에만 있습니다(시제품)."); d.log.push({ who: viewer(), action: "열람", at: stamp() }); saveStore(); const u = URL.createObjectURL(blob); window.open(u, "_blank", "noopener"); setTimeout(() => URL.revokeObjectURL(u), 60000); },
  "approve-doc": t => { const app = findApp(t.dataset.id), d = app && findDoc(app, t.dataset.doc); if (!d) return; d.status = "확인"; d.note = ""; d.log.push({ who: viewer(), action: "확인 완료", at: stamp() }); sysMsg(app, "서류 확인 완료: " + DOC_DEFS[d.key].label); app.updatedAt = stamp(); saveAndRender("확인 완료로 표시했습니다."); },
  "revise-doc": t => { const app = findApp(t.dataset.id), d = app && findDoc(app, t.dataset.doc); if (!d) return; askReason({ title: "서류 보완 요청", desc: "무엇이 부족한지 적어 주세요. (개인정보는 적지 마세요)", button: "보완 요청", required: true, onSubmit: reason => { d.status = "보완요청"; d.note = reason; d.log.push({ who: viewer(), action: "보완 요청", at: stamp() }); sysMsg(app, "서류 보완 요청: " + DOC_DEFS[d.key].label); app.updatedAt = stamp(); saveAndRender("보완을 요청했습니다."); } }); },
  "new-program": () => openProgramForm(""),
  "edit-program": t => openProgramForm(t.dataset.id),
  "toggle-hidden": t => { const p = programById(t.dataset.id); if (!p) return; p.hidden = !p.hidden; p.hideReason = p.hidden ? "업체가 직접 숨김" : ""; rankedResults = rankPrograms(query || defaultQuery(null)); saveAndRender(p.hidden ? "학교 추천에서 숨겼습니다." : "다시 노출합니다."); },
  "delete-program": t => askConfirm("프로그램을 삭제할까요?", "심사 중이거나 반려된 프로그램만 삭제할 수 있습니다.", "삭제", () => { db.programs = db.programs.filter(p => p.id !== t.dataset.id); saveAndRender("삭제했습니다."); }, true),
  "member": t => {
    const kind = t.dataset.kind, op = t.dataset.op, list = kind === "school" ? db.schools : db.vendors, u = list.find(x => x.id === t.dataset.id); if (!u) return;
    const label = (kind === "school" ? "학교 " : "업체 ") + u.name;
    const done = (msg) => { rankedResults = rankPrograms(query || defaultQuery(null)); saveAndRender(msg || "처리했습니다."); };
    if (op === "approve") { u.status = "승인"; u.statusReason = ""; u.approvedAt = stamp(); addAdminLog(label + " 승인"); return done(u.name + " 업체를 승인했습니다. 승인된 프로그램이 학교 추천에 나옵니다."); }
    if (op === "reject") return askReason({ title: "업체 반려", desc: h(u.name) + " 등록 신청을 반려합니다. 사유는 업체 화면에 표시됩니다.", button: "반려", danger: true, required: true, onSubmit: r => { u.status = "반려"; u.statusReason = r; addAdminLog(label + " 반려 · " + r); done(); } });
    if (op === "suspend") return askReason({ title: label + " 정지", desc: "정지하면 접속할 수 없고, 업체라면 추천에서도 빠집니다. 사유는 필수로 기록됩니다(정책서).", button: "정지", danger: true, required: true, onSubmit: r => { u.status = "정지"; u.statusReason = r; addAdminLog(label + " 정지 · " + r); done(); } });
    if (op === "restore") return askReason({ title: label + " 복구", desc: "복구 사유를 기록합니다(정책서).", button: "복구", required: true, onSubmit: r => { u.status = kind === "school" ? "정상" : "승인"; u.statusReason = ""; addAdminLog(label + " 복구 · " + r); done(); } });
    if (op === "resetpw") return askConfirm(label + " 비밀번호 초기화", "비밀번호를 " + (kind === "school" ? DEMO_PW.school : DEMO_PW.vendor) + "(으)로 초기화합니다.", "초기화", () => { u.pw = hashPw(u.id, kind === "school" ? DEMO_PW.school : DEMO_PW.vendor); addAdminLog(label + " 비밀번호 초기화"); done(); });
    if (op === "delete") return askConfirm(label + " 삭제", "신청 기록이 없는 계정만 삭제할 수 있습니다.", "삭제", () => { db.schools = db.schools.filter(x => x.id !== u.id); addAdminLog(label + " 삭제"); done(); }, true);
  },
  "admin-add-vendor": () => openAdminVendor(),
  "admin-add-school": () => openAdminSchool(),
  "program-review": t => {
    const p = programById(t.dataset.id); if (!p) return; const op = t.dataset.op;
    const done = msg => { p.reviewedAt = stamp(); rankedResults = rankPrograms(query || defaultQuery(null)); saveAndRender(msg); };
    if (op === "approve") { p.status = "승인"; p.rejectReason = ""; p.hidden = false; p.hideReason = ""; addAdminLog("프로그램 승인: " + p.title); return done("승인했습니다. " + (vendorById(p.vendorId).status === "승인" ? "학교 추천에 바로 나옵니다." : "업체 승인 후 노출됩니다.")); }
    if (op === "reject") return askReason({ title: "프로그램 반려", desc: h(p.title) + " 심사를 반려합니다. 사유는 업체에 표시됩니다.", button: "반려", danger: true, required: true, onSubmit: r => { p.status = "반려"; p.rejectReason = r; addAdminLog("프로그램 반려: " + p.title + " · " + r); done("반려했습니다."); } });
    if (op === "hide") return askReason({ title: "노출 중지", desc: h(p.title) + "을(를) 학교 추천에서 내립니다. 사유는 업체에 표시됩니다.", button: "노출 중지", danger: true, required: true, onSubmit: r => { p.hidden = true; p.hideReason = r; addAdminLog("프로그램 노출 중지: " + p.title + " · " + r); done("노출을 중지했습니다."); } });
    if (op === "show") { p.hidden = false; p.hideReason = ""; addAdminLog("프로그램 노출 재개: " + p.title); return done("노출을 재개했습니다."); }
  },
  "admin-notice": t => { const app = findApp(t.dataset.id); askReason({ title: "운영 안내 보내기", desc: "학교와 업체 모두에게 보이는 운영팀 메시지입니다.", label: "안내 내용", button: "보내기", required: true, placeholder: "예: 견적 유효기간이 내일 끝납니다. 일정 확인 부탁드립니다.", onSubmit: text => adminAct(app, "운영 안내", text.slice(0, 40), () => { app.thread.push({ id: uid("m"), type: "admin", by: "admin", text: text, at: stamp() }); }) }); },
  "admin-nudge": t => { const app = findApp(t.dataset.id), to = t.dataset.to; const text = to === "vendor" ? (app.status === "견적" ? "견적 유효기간이 지났습니다. 일정을 다시 확인해 재견적을 보내 주세요." : "학교 신청에 아직 견적이 없습니다. 견적 또는 거절(사유)로 회신해 주세요.") : "업체 견적 유효기간이 곧 끝납니다. 수락하거나 수정 요청을 보내 주세요."; adminAct(app, (to === "vendor" ? "업체" : "학교") + "에 응답 요청", "", () => { app.thread.push({ id: uid("m"), type: "admin", by: "admin", text: text, at: stamp() }); }); },
  "admin-expire": t => { const app = findApp(t.dataset.id); askReason({ title: "기한 만료로 종료", desc: "합의 전 신청을 운영팀이 종료합니다. 학교는 다른 업체에 다시 신청할 수 있습니다.", button: "종료", danger: true, required: true, value: "업체 미응답으로 종료합니다.", onSubmit: r => { app.closeReason = r; sysMsg(app, "운영팀이 신청을 종료했습니다: " + r); setStatus(app, "만료", "admin", "기한 만료 종료", r); addAdminLog("신청 만료 종료: " + app.schoolName + " ↔ " + app.vendorName + " · " + r); saveAndRender("종료했습니다."); } }); },
  "admin-cancel-decide": t => { const app = findApp(t.dataset.id); if (!app || !app.cancelRequest) return; const cancel = t.dataset.answer === "cancel"; askReason({ title: cancel ? "중재: 취소 처리" : "중재: 계속 진행", desc: "운영팀 중재 결과와 사유는 양쪽에 보이고 분쟁 처리 기록으로 남습니다.", button: cancel ? "취소 처리" : "계속 진행", danger: cancel, required: true, onSubmit: r => { app.cancelRequest = null; if (cancel) { app.closeReason = r; app.purgeAt = new Date(Date.now() + RETENTION_DAYS * 864e5).toISOString(); sysMsg(app, "운영팀 중재로 취소되었습니다: " + r); setStatus(app, "취소", "admin", "중재 취소", r); } else { sysMsg(app, "운영팀 중재: 계속 진행합니다. " + r); addEvent(app, app.status, app.status, "중재 · 계속 진행", "admin", r); } addAdminLog("취소 중재(" + (cancel ? "취소" : "계속") + "): " + app.schoolName + " ↔ " + app.vendorName + " · " + r); saveAndRender("중재 결과를 기록했습니다."); } }); },
  "fee-bill": t => { const app = findApp(t.dataset.id); if (!app) return; askConfirm("수수료를 청구할까요?", h(app.vendorName) + "에 계약금액 " + money(agreedTotal(app)) + "의 " + h(feeRateLabel(app)) + " = <b>" + money(feeAmount(app)) + "</b>을 청구합니다. (학교 부담 없음)", "청구", () => adminAct(app, "수수료 청구", money(feeAmount(app)), () => { const rate = feeRate(app), amount = feeAmount(app); app.fee = Object.assign(app.fee || {}, { status: "청구됨", rate: rate, amount: amount, billedAt: stamp() }); })); },
  "fee-paid": t => { const app = findApp(t.dataset.id); if (!app) return; adminAct(app, "수수료 납부 확인", money(feeAmount(app)), () => { app.fee = Object.assign(app.fee || {}, { status: "납부 완료", paidAt: stamp() }); }); },
  "admin-note": t => { const app = findApp(t.dataset.id); askReason({ title: "내부 메모", desc: "운영팀만 보는 메모입니다(학교·업체에 안 보임).", label: "메모", button: "저장", value: app.adminNote || "", onSubmit: text => { app.adminNote = text; app.updatedAt = stamp(); saveAndRender("메모를 저장했습니다."); } }); },
  "purge-docs": () => askConfirm("서류 기록 파기", "완료·취소·거절·만료된 신청의 서류 파일 기록을 지웁니다. (시연: 보관 기한과 관계없이 즉시 실행)", "파기", () => { let n = 0; db.applications.filter(a => CLOSED.includes(a.status)).forEach(a => (a.docs || []).forEach(d => { if (d.file || d.status !== "파기") { FILES.delete(d.id); d.file = null; d.status = "파기"; d.log.push({ who: "admin", action: "파기", at: stamp() }); n++; } })); addAdminLog("서류 기록 파기: " + n + "건"); saveAndRender(n + "건을 파기했습니다."); }, true),
  "export-json": () => exportJSON(), "export-csv": () => exportCSV(),
  "reset-demo": () => { openModal('<form id="resetForm"><h2 id="modalTitle">시연 데이터 초기화</h2><p>' + (Store.info().mode === "firebase" ? "<b>Firebase에 저장된 공유 데이터 전체</b>" : "이 브라우저의 데이터") + '를 처음 상태로 되돌립니다. 시연용 기본 계정의 접속은 그대로 유지되고, 새로 만든 학교·업체 계정은 사라집니다.</p><label class="checkline"><input type="checkbox" name="samples" checked>예시 신청 4건 포함 (협의 중·시간표 진행 중·완료·업체 미응답)</label><div class="modal-actions"><button class="btn" type="button" data-action="close-modal">취소</button><button class="btn danger" type="submit">초기화</button></div></form>'); }
};
let adminViewed = null;

/* ---------- 검색 결과만 다시 그리기 ---------- */
function readSearchForm() { const f = $("#searchForm"); if (!f) return query; const d = new FormData(f); return { region: String(d.get("region")), grade: Number(d.get("grade")), students: Math.max(1, Number(d.get("students")) || 1), classes: Math.max(1, Number(d.get("classes")) || 1), mode: String(d.get("mode")), topic: String(d.get("topic")), budget: Math.max(0, Number(d.get("budget")) || 0), extraCost: Math.max(0, Number(d.get("extraCost")) || 0), sessions: String(d.get("sessions") || ""), date: String(d.get("date") || "") }; }
function refreshResults() { rankedResults = rankPrograms(query); const area = $("#resultsArea"); if (area) area.innerHTML = renderSearchResults(); const hint = $("#headcountHint"); if (hint) hint.textContent = headcountHint(); }

/* ---------- 이벤트 연결 ---------- */
document.addEventListener("submit", e => { const fn = FORMS[e.target.id]; if (fn) { e.preventDefault(); fn(e.target); } });
document.addEventListener("click", e => {
  if (e.target.classList && e.target.classList.contains("modal-backdrop")) { closeModal(); return; }
  const t = e.target.closest("[data-action]"); if (!t || t.disabled) return;
  const fn = ACTIONS[t.dataset.action]; if (fn) { e.preventDefault(); fn(t); }
});
let searchTimer = null;
document.addEventListener("input", e => {
  if (e.target.closest("#searchForm")) { clearTimeout(searchTimer); searchTimer = setTimeout(() => { query = readSearchForm(); refreshResults(); }, 150); }
  if (e.target.closest("#quoteForm")) updateQuotePreview();
});
document.addEventListener("change", e => {
  const t = e.target;
  if (t.closest("#searchForm")) { query = readSearchForm(); refreshResults(); return; }
  if (t.closest("#quoteForm")) { updateQuotePreview(); return; }
  if (t.id === "sortBy") { sortBy = t.value; refreshResults(); return; }
  if (t.dataset.filter) { filters[t.dataset.filter] = t.checked; refreshResults(); return; }
  if (t.dataset.listFilter) { ui.listFilter[t.dataset.listFilter] = t.value; render(); return; }
  if (t.hasAttribute("data-program-filter")) { ui.programFilter = t.value; render(); return; }
  if (t.dataset.slot) {
    const app = findApp(ui.openApp[portal]); const s = app && app.schedule && app.schedule.slots.find(x => x.id === t.dataset.slot); if (!s) return;
    s[t.dataset.field] = t.value; const v = viewer(); s.by = v; s.okSchool = v === "school"; s.okVendor = v === "vendor";
    app.updatedAt = stamp(); saveStore(); render();
  }
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && modalOpen) closeModal();
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target.id === "msgText") { const b = document.querySelector('[data-action="send-msg"]'); if (b) b.click(); }
});
window.addEventListener("hashchange", () => { parseRoute(); render(); window.scrollTo(0, 0); });

/* ---------- 다른 탭·기기에서 바뀐 내용 반영 ---------- */
let remoteTimer = null;
function isEditing() {
  const a = document.activeElement; if (!a || !a.closest || !a.closest("#app")) return false;
  if (a.id === "msgText") return false; // 메시지 입력 중에도 새 메시지는 바로 보여 줌(입력 내용은 유지)
  return /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
}
/* 다른 칸·탭에서 내 신청에 무언가 도착하면 알림(실시간 반영이 눈에 보이게) */
const NOTICE_LABEL = { request: "새 신청", quote: "견적 도착", counter: "수정 요청 도착", msg: "새 메시지", admin: "운영팀 안내" };
function remoteNotice(oldApp, newApp) {
  if (!newApp || newApp.sample || (portal !== "school" && portal !== "vendor")) return "";
  const me = currentAccount(portal); if (!me) return "";
  if ((portal === "school" ? newApp.schoolId : newApp.vendorId) !== me.id) return "";
  if (!oldApp) return portal === "vendor" ? "📥 새 신청 도착: " + newApp.schoolName + " · " + newApp.programTitle + " (" + formatGrade(newApp.grade) + "학년 " + newApp.students + "명 / " + newApp.classes + "학급)" : "";
  const added = newApp.thread.slice(oldApp.thread.length).filter(t => t.by === other(portal) || t.by === "admin");
  if (added.length) { const t = added[added.length - 1]; return "🔔 " + (NOTICE_LABEL[t.type] || "새 소식") + ": " + (portal === "school" ? newApp.vendorName : newApp.schoolName) + " · " + newApp.programTitle; }
  if (oldApp.status !== newApp.status) return "🔔 상태 변경: " + newApp.programTitle + " → " + (APP_STATUS[newApp.status] || { label: newApp.status }).label;
  return "";
}
function handleRemote(key, str) {
  const oldApp = key.indexOf("app_") === 0 ? findApp(key.slice(4)) : null;
  const oldCopy = oldApp ? { thread: oldApp.thread.slice(), status: oldApp.status } : null;
  db = Store.applyRemote(db, key, str);
  if (key.indexOf("app_") === 0) { const note = remoteNotice(oldCopy, findApp(key.slice(4))); if (note) setTimeout(() => showToast(note), 120); }
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(() => {
    if (query) rankedResults = rankPrograms(query);
    if (modalOpen) { pendingRefresh = true; return; }
    const a = document.activeElement;
    if (a && a.closest && a.closest("#searchForm")) { refreshResults(); return; }
    if (isEditing()) { pendingRefresh = true; return; }
    render();
  }, 80);
}
document.addEventListener("focusout", () => { setTimeout(() => { if (pendingRefresh && !modalOpen && !isEditing()) { pendingRefresh = false; render(); } }, 120); });
function handleStoreStatus(level, msg) { if (level === "error") showToast(msg); }
/* 시작(boot)은 main.js에 있습니다 — 모든 기능 파일을 읽은 뒤 실행 */
