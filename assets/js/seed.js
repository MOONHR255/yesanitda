"use strict";
/* ============================================================
   seed.js — 처음 상태(초기화) 데이터와 예시 신청 4건
   예시 신청은 관리자 화면(미응답·정산)과 시간표·서류 화면을
   시연 시간 안에 바로 보여 주기 위한 가상 데이터입니다.
   ============================================================ */
function freshStore(withSamples) {
  const store = {
    version: APP_VERSION, resetAt: stamp(),
    admins: [{ id: "a01", name: "운영 관리자", pw: hashPw("a01", DEMO_PW.admin) }],
    schools: seedSchools(), vendors: seedVendors(), programs: seedPrograms(),
    applications: [], projects: [], seen: [], adminLogs: [{ id: uid("log"), text: "시연 데이터 초기화", by: "시스템", at: stamp() }]
  };
  if (withSamples) { seedSampleApps(store); seedSampleProject(store); }
  return store;
}

/* 예시 사업: 한빛초 · 지침 요약·예산안 v1→v2(확정)·일정 안내(가까운 마감 D-1·D-6) */
function seedSampleProject(store) {
  const prev = db; db = store; // 추천 점수 계산이 db를 쓰므로 잠시 바꿔 끼움
  try {
    const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + ". " + (x.getMonth() + 1) + ". " + x.getDate() + "."; };
    const text = ["동부교육지원청(가상) — 디지털 시민성·AI 교육 지원사업 운영 지침(예시)", "가. 사업 기간: " + d(-120) + " ~ " + d(10), "나. 지원 대상: 관내 초등학교 5학년", "다. 지원 금액: 학교당 1,500,000원", "라. 편성 가능 항목: 강사비, 재료비, 렌털비, 차량 임차료", "마. 강사비는 총액의 80% 이내로 편성한다.", "바. 재료비는 총액의 30% 이내로 편성한다.", "사. 업무추진비, 식비는 편성 불가", "아. 운영 계획서 제출: " + d(-90) + "까지", "자. 중간 점검(운영 현황 보고): " + d(-30) + "까지", "차. 예산 집행 마감: " + d(1), "카. 결과 보고서 및 정산서 제출: " + d(6) + "까지"].join(String.fromCharCode(10));
    const segs = toSegments(text, "");
    const s = store.schools.find(x => x.id === "s01");
    const p = { id: "proj-sample1", sample: true, schoolId: s.id, schoolName: s.name, title: "디지털 시민성·AI 교육 지원사업(예시)", createdBy: s.contactName, createdAt: new Date(Date.now() - 100 * 864e5).toISOString(), updatedAt: new Date(Date.now() - 2 * 864e5).toISOString(), guide: { docs: [{ name: "운영지침_예시.hwpx", at: stamp(), lines: segs.length, found: 0, masked: 0 }], items: ensureNeeded(extractGuide(segs, "운영지침_예시.hwpx")), confirmedAt: new Date(Date.now() - 99 * 864e5).toISOString(), confirmedBy: s.contactName }, cond: { region: "동부", grade: 5, students: 75, classes: 3, mode: "class", topic: "미디어·디지털 리터러시" }, budget: { versions: [], draft: null }, schedule: { optIn: true, offsets: [7, 1], off: {}, custom: [], includeClasses: false }, notes: {}, log: [] };
    p.guide.items.forEach(i => { i.ok = true; }); p.guide.docs[0].found = p.guide.items.length;
    const a1 = store.applications.find(a => a.id === "app-sample1"), a2 = store.applications.find(a => a.id === "app-sample2");
    [[a1, { region: "동부", grade: 5, students: 75, classes: 3, mode: "class", topic: "미디어·디지털 리터러시", budget: 1500000, extraCost: 0, sessions: "", date: "" }], [a2, { region: "동부", grade: 5, students: 48, classes: 2, mode: "class", topic: "미래교육(AI·코딩)", budget: 1500000, extraCost: 0, sessions: "", date: "" }]].forEach(x => {
      const list = rankPrograms(x[1]), r = list.find(y => y.program.id === x[0].programId);
      if (r) x[0].selection = selectionSnapshot(r, list, x[1]);
      x[0].projectId = p.id;
    });
    const v1 = linesFromQuote(agreedQuote(a1), a1), v2 = v1.concat(linesFromQuote(agreedQuote(a2), a2)).concat([{ id: uid("b"), cat: "프로그램 외 비용", label: "차량 임차료(버스)", amount: 0, basis: "학교 버스 이용(무료)" }]);
    const ago = n => new Date(Date.now() - n * 864e5).toISOString();
    p.budget.versions.push({ v: 1, at: ago(70), by: "시스템 초안", reason: a1.vendorName + " 합의 견적 기준 자동 작성", lines: v1, confirmed: false });
    p.budget.versions.push({ v: 2, at: ago(36), by: s.contactName, reason: "코드숲 로봇 수업 합의분 추가, 버스는 학교 차량 이용", lines: v2, confirmed: true, confirmedAt: ago(35), confirmedBy: s.contactName });
    p.budget.draft = clone(v2);
    p.notes[a1.id] = "작년 운영 만족도가 높았고 월·수 오전 일정 확보가 가능함";
    p.log = [{ at: ago(100), by: s.contactName, text: "사업 등록" }, { at: ago(100), by: s.contactName, text: "지침 읽기: 운영지침_예시.hwpx → 조건 " + p.guide.items.length + "개 추출" }, { at: ago(99), by: s.contactName, text: "지침 요약 교사 확인" }, { at: ago(70), by: "시스템", text: "예산안 v1(시스템 초안) 작성" }, { at: ago(36), by: s.contactName, text: "예산안 v2 저장: 코드숲 로봇 수업 합의분 추가" }, { at: ago(35), by: s.contactName, text: "예산안 v2 확정" }, { at: ago(30), by: s.contactName, text: "일정 안내 받기 선택 (D-7·D-1)" }];
    store.projects.push(p);
  } finally { db = prev; }
}

function seedSampleApps(store) {
  const H = 36e5, now = Date.now();
  const ago = hrs => new Date(now - hrs * H).toISOString();
  const S = id => store.schools.find(s => s.id === id), V = id => store.vendors.find(v => v.id === id), PR = id => store.programs.find(p => p.id === id);
  const seen = (app, role, at) => store.seen.push({ id: role + "__" + app.id, appId: app.id, role: role, at: at, createdAt: at });
  const ev = (app, from, to, type, actor, name, note, at) => app.events.push({ id: uid("evt"), from, to, type, actor, actorName: name, note: note || "", at });
  function base(id, schoolId, programId, req, createdHrs) {
    const s = S(schoolId), p = PR(programId), v = V(p.vendorId), e = planFor(p, req);
    return {
      id, programId: p.id, programTitle: p.title, kind: p.kind, vendorId: v.id, vendorName: v.name, schoolId: s.id, schoolName: s.name, teacherName: s.contactName,
      region: req.region, grade: req.grade, students: e.students, classes: e.classes, perClass: e.perClass, mode: e.mode, groups: e.groups, sessions: e.sessions,
      estimate: { instructor: e.instructor, material: e.material, total: e.total }, extraCost: 0, offerBudget: req.offer || 0, wishDate: "", wishDays: p.days.slice(0, 2), wishPeriods: [1, 2, 3, 4, 5],
      status: "신청", thread: [], events: [], agreedQuoteId: null, schedule: null, instructors: [], docs: [], cancelRequest: null, fee: null, review: null, adminNote: "",
      sample: true, // 초기화 때 넣은 예시 신청 표시
      createdAt: ago(createdHrs), updatedAt: ago(createdHrs)
    };
  }
  function quote(app, p, hrs, validUntil, extra) {
    const q = Object.assign({ id: uid("q"), type: "quote", by: "vendor", revision: app.thread.filter(t => t.type === "quote").length + 1, groups: app.groups, sessions: app.sessions, instructorUnit: p.instructorFee, materialType: p.materialType, materialUnitPrice: p.materialFee, materialUnit: p.materialUnit, etcLabel: "", etcAmount: 0, students: app.students, validUntil, text: "", at: ago(hrs) }, extra || {});
    app.thread.push(q); return q;
  }
  function request(app, hrs, memo) { app.thread.push({ id: uid("m"), type: "request", by: "school", name: app.schoolName + " · " + app.teacherName, offerBudget: app.offerBudget, wishDate: "", wishDays: app.wishDays, wishPeriods: app.wishPeriods, text: memo || "", at: ago(hrs) }); }
  function weekdaysFrom(startIso, n) { const out = [], d = new Date(startIso + "T00:00:00"); while (out.length < n) { if (d.getDay() >= 1 && d.getDay() <= 5) out.push(isoDate(d)); d.setDate(d.getDate() + 1); } return out; }

  /* 예시 1: 한빛초 ↔ 다온(디지털 시민성) · 합의 후 시간표·서류 진행 중
     ※ 시연에서 실제로 신청할 가능성이 큰 조합(한빛초 ↔ AI 수업, 새봄중·푸른고 ↔ 전환기 진로)은 일부러 비워 둠 */
  {
    const p = PR("p02"), app = base("app-sample1", "s01", "p02", { region: "동부", grade: 5, students: 75, classes: 3, mode: "class", offer: 650000 }, 72);
    request(app, 72, "5학년 3개 반, 컴퓨터실 사용 가능합니다.");
    ev(app, "", "신청", "신청 접수", "school", app.schoolName + " · " + app.teacherName, "", ago(72));
    const q = quote(app, p, 60, addDays(5), { text: "3개 반 × 3차시 기준입니다." });
    ev(app, "신청", "견적", "견적 제안", "vendor", app.vendorName, "합계 " + money(quoteTotals(q).total), ago(60));
    app.thread.push({ id: uid("m"), type: "msg", by: "school", name: app.schoolName + " · " + app.teacherName, text: "월·수요일 1~3교시 위주로 가능할까요?", at: ago(50) });
    app.thread.push({ id: uid("m"), type: "msg", by: "vendor", text: "네, 월·수요일 오전으로 맞춰 드리겠습니다.", at: ago(49) });
    startAgreement(app, q);
    app.thread.push({ id: uid("m"), type: "system", by: "system", text: "학교가 견적(" + money(quoteTotals(q).total) + ")을 수락했습니다. 연락처가 공개되고 시간표·서류 탭이 열렸습니다.", at: ago(48) });
    app.status = "합의"; app.updatedAt = ago(20);
    ev(app, "견적", "합의", "견적 수락·합의", "school", app.schoolName + " · " + app.teacherName, money(quoteTotals(q).total), ago(48));
    const days = weekdaysFrom(addDays(7), 10).filter(d => ["월", "수"].includes(dayOf(d)));
    app.schedule.slots.forEach((s, i) => {
      const sessionIdx = s.session - 1, day = days[sessionIdx] || days[days.length - 1], groupIdx = ["1반", "2반", "3반"].indexOf(s.group);
      if (s.session <= 2) Object.assign(s, { date: day, start: String(1 + groupIdx), span: "1", by: "vendor", okSchool: true, okVendor: true });
      else if (s.session === 3) Object.assign(s, { date: day, start: String(1 + groupIdx), span: "1", by: "vendor", okSchool: false, okVendor: true });
    });
    addInstructor(app, "김강사(가상)");
    const set = (key, status, ins) => { const d = app.docs.find(x => x.key === key && (!ins || x.instructorId)); if (d) { d.status = status; if (status !== "미제출" && DOC_DEFS[key].mode === "file") d.file = { name: key + "_예시.pdf", size: 180000, type: "application/pdf", at: ago(22) }; } };
    set("bizcert", "확인"); set("material", "제출"); set("card", "확인", true); set("consent", "제출", true);
    seen(app, "school", ago(48)); seen(app, "vendor", ago(20));
    store.applications.push(app);
  }
  /* 예시 2: 한빛초 ↔ 코드숲 · 완료(후기·수수료 납부 완료) */
  {
    const p = PR("p03"), app = base("app-sample2", "s01", "p03", { region: "동부", grade: 5, students: 48, classes: 2, mode: "class", offer: 600000 }, 24 * 40);
    request(app, 24 * 40, "");
    ev(app, "", "신청", "신청 접수", "school", app.schoolName + " · " + app.teacherName, "", ago(24 * 40));
    const q1 = quote(app, p, 24 * 39, addDays(-32));
    app.thread.push({ id: uid("m"), type: "counter", by: "school", name: app.schoolName + " · " + app.teacherName, items: ["렌털비"], wantTotal: 600000, text: "예산이 60만원입니다. 렌털비 조정 가능할까요?", at: ago(24 * 38) });
    const q2 = quote(app, p, 24 * 37, addDays(-30), { materialUnitPrice: 20000, text: "렌털비를 그룹당 2만원으로 조정했습니다." });
    ev(app, "신청", "견적", "견적 제안", "vendor", app.vendorName, "합계 " + money(quoteTotals(q1).total), ago(24 * 39));
    ev(app, "견적", "조율", "수정 요청", "school", app.schoolName + " · " + app.teacherName, "렌털비 조정", ago(24 * 38));
    ev(app, "조율", "견적", "재견적 제안", "vendor", app.vendorName, "합계 " + money(quoteTotals(q2).total), ago(24 * 37));
    startAgreement(app, q2);
    const days = weekdaysFrom(addDays(-28), 8).filter(d => ["월", "화", "목"].includes(dayOf(d)));
    app.schedule.slots.forEach((s, i) => Object.assign(s, { date: days[s.session - 1] || days[0], start: s.group === "1반" ? "3" : "4", span: "1", by: "school", okSchool: true, okVendor: true }));
    addInstructor(app, "박강사(가상)");
    app.docs.forEach(d => { d.status = "확인"; if (DOC_DEFS[d.key].mode === "file") d.file = { name: d.key + "_예시.pdf", size: 150000, type: "application/pdf", at: ago(24 * 33) }; });
    app.status = "완료"; app.review = { rating: 5, text: "아이들이 매우 즐거워했습니다.", at: ago(24 * 10) };
    app.fee = { status: "납부 완료", amount: Math.round(quoteTotals(q2).total * FEE_RATE), billedAt: ago(24 * 9), paidAt: ago(24 * 5) };
    app.purgeAt = new Date(now + 20 * 864e5).toISOString();
    ev(app, "견적", "합의", "견적 수락·합의", "school", app.schoolName + " · " + app.teacherName, money(quoteTotals(q2).total), ago(24 * 36));
    ev(app, "합의", "확정", "계약·수업 확정", "school", app.schoolName + " · " + app.teacherName, "", ago(24 * 30));
    ev(app, "확정", "진행", "수업 시작", "vendor", app.vendorName, "", ago(24 * 28));
    ev(app, "진행", "완료", "수업 완료·후기", "school", app.schoolName + " · " + app.teacherName, "5점", ago(24 * 10));
    ev(app, "완료", "완료", "수수료 청구", "admin", "운영 관리자", money(app.fee.amount), ago(24 * 9));
    ev(app, "완료", "완료", "수수료 납부 확인", "admin", "운영 관리자", money(app.fee.amount), ago(24 * 5));
    app.thread.push({ id: uid("m"), type: "system", by: "system", text: "수업 완료 · 후기 5점", at: ago(24 * 10) });
    seen(app, "school", ago(24 * 10)); seen(app, "vendor", ago(24 * 10)); app.updatedAt = ago(24 * 5);
    store.applications.push(app);
  }
  /* 예시 3: 한빛초 ↔ 그린클래스 · 견적 도착(유효기간 내일 만료 → D-1 알림) */
  {
    const p = PR("p05"), app = base("app-sample3", "s01", "p05", { region: "동부", grade: 4, students: 150, classes: 6, mode: "class", offer: 1000000 }, 30);
    request(app, 30, "4학년 6개 반 생태 수업 희망합니다.");
    ev(app, "", "신청", "신청 접수", "school", app.schoolName + " · " + app.teacherName, "", ago(30));
    const q = quote(app, p, 26, addDays(1), { text: "운영 지역 밖이라 출장비가 포함됩니다.", etcLabel: "출장비", etcAmount: 60000 });
    app.status = "견적"; app.updatedAt = ago(26);
    ev(app, "신청", "견적", "견적 제안", "vendor", app.vendorName, "합계 " + money(quoteTotals(q).total) + " · " + dateLabel(q.validUntil) + "까지 유효", ago(26));
    seen(app, "school", ago(30)); seen(app, "vendor", ago(26));
    store.applications.push(app);
  }
  /* 예시 4: 푸른고 ↔ 내일설계 · 업체 미응답(관리자 '처리 필요') */
  {
    const app = base("app-sample4", "s03", "p15", { region: "강서양천", grade: 10, students: 200, classes: 8, mode: "class", offer: 1500000 }, 50);
    request(app, 50, "고1 8개 반 과목 선택 코칭, 3월 넷째 주 희망합니다.");
    ev(app, "", "신청", "신청 접수", "school", app.schoolName + " · " + app.teacherName, "", ago(50));
    seen(app, "school", ago(50));
    store.applications.push(app);
  }
}
