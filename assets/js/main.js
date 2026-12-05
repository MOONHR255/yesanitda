"use strict";
/* main.js — 모든 스크립트를 읽은 뒤 데이터를 불러오고 첫 화면을 그립니다(맨 마지막에 로드) */
/* ============================================================
   시작
   ============================================================ */
(function boot() {
  if (IN_PANE) document.body.classList.add("in-pane");
  $("#app").innerHTML = '<div class="empty" style="margin-top:30px">데이터를 불러오는 중…' + (window.FIREBASE_CONFIG ? "<br>(Firebase 연결 중, 최대 9초)" : "") + '</div>';
  Store.init({ version: APP_VERSION, fresh: () => freshStore(true), onRemote: handleRemote, onStatus: handleStoreStatus }).then(loaded => {
    db = loaded;
    parseRoute();
    const me = currentAccount("school");
    query = defaultQuery(me);
    rankedResults = rankPrograms(query);
    render();
    if (Store.info().mode === "fallback") showToast("Firebase에 연결하지 못해 이 브라우저 저장으로 동작합니다.");
  }).catch(err => {
    console.error(err);
    $("#app").innerHTML = '<div class="empty">데이터를 불러오지 못했습니다: ' + h(err && err.message) + '<br>주소 끝에 ?local=1 을 붙여 다시 열어 보세요.</div>';
  });
})();
