/* ============================================================
   Firebase 설정 파일
   ------------------------------------------------------------
   ● Firebase를 쓰지 않을 때: 이 파일을 그대로 두세요.
     → 데이터가 "이 브라우저"에 저장되고, 같은 노트북의 탭·창·분할 화면끼리
       실시간으로 공유됩니다. (한 노트북 시연은 이것으로 충분합니다)

   ● 다른 노트북·휴대폰에서도 같은 데이터를 보고 싶을 때:
     README.md의 "Firebase 연결하기"를 따라 만든 설정값을
     아래 null 자리에 붙여 넣으세요. 예시는 맨 아래에 있습니다.
   ============================================================ */

window.FIREBASE_CONFIG = null;

/* 데이터를 담을 Firestore 컬렉션 이름 (보안 규칙의 이름과 같아야 합니다) */
window.FIREBASE_COLLECTION = "yesanitda_demo";


/* ---------------- 붙여 넣은 뒤 모양 예시 ----------------
window.FIREBASE_CONFIG = {
  apiKey: "AIza....",
  authDomain: "yesanitda-demo.firebaseapp.com",
  projectId: "yesanitda-demo",
  storageBucket: "yesanitda-demo.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abcdef123456"
};
   ※ apiKey는 비밀번호가 아니라 "어느 프로젝트인지" 알려 주는 공개 값이라
     GitHub에 올려도 됩니다. 대신 Firestore 보안 규칙으로 기간·범위를 제한하세요.
---------------------------------------------------------- */
