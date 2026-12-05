/* ============================================================
   예산잇다 · 데이터 저장소 (store.js)
   ------------------------------------------------------------
   - 기본(설정 없음): 이 브라우저(localStorage)에 저장합니다.
     같은 브라우저의 탭·창·분할 화면(split.html)끼리 실시간으로 공유됩니다.
   - firebase-config.js에 Firebase 설정을 넣으면 Firestore에 저장합니다.
     → 다른 노트북·휴대폰에서도 같은 데이터를 보게 됩니다.
   - 주소 끝에 ?local=1 을 붙이면 Firebase 설정이 있어도 이 브라우저 저장으로 동작합니다.
     (시연장 인터넷이 불안할 때 비상용)

   데이터는 "문서" 단위로 나눠 저장합니다.
   meta / admins / school_<id> / vendor_<id> / prog_<id> / app_<id> / log_<id>
   → 학교와 업체가 서로 다른 신청을 동시에 고쳐도 덮어쓰지 않습니다.
   ============================================================ */
(function () {
  "use strict";
  var LS_PREFIX = "yesanitda.v3.";
  var FIREBASE_SDK = "10.12.2";
  var CONNECT_TIMEOUT = 9000;

  var backend = null;
  var last = {};          // 마지막으로 저장소와 맞춘 문서 문자열 (key -> JSON 문자열)
  var info = { mode: "local", detail: "", collection: "" };
  var statusListener = null;

  /* ---------- db <-> 문서 나누기/합치기 ---------- */
  var ENTITY = [
    ["schools", "school_"],
    ["vendors", "vendor_"],
    ["programs", "prog_"],
    ["applications", "app_"],
    ["adminLogs", "log_"],
    ["projects", "proj_"],   // 학교의 목적사업(지침·예산안·일정)
    ["seen", "seen_"]       // 읽음 표시는 신청 문서와 따로 저장(동시에 써도 메시지가 덮이지 않게)
  ];
  function split(db) {
    var parts = { meta: { version: db.version, resetAt: db.resetAt || "" }, admins: db.admins || [] };
    ENTITY.forEach(function (e) {
      (db[e[0]] || []).forEach(function (item) { parts[e[1] + item.id] = item; });
    });
    return parts;
  }
  function byCreated(a, b) {
    return String(a.createdAt || "").localeCompare(String(b.createdAt || "")) || String(a.id).localeCompare(String(b.id));
  }
  function join(parts) {
    var meta = parts.meta || {};
    var db = { version: meta.version, resetAt: meta.resetAt || "", admins: parts.admins || [] };
    ENTITY.forEach(function (e) {
      db[e[0]] = Object.keys(parts)
        .filter(function (k) { return k.indexOf(e[1]) === 0 && parts[k]; })
        .map(function (k) { return parts[k]; });
    });
    ["schools", "vendors", "programs", "applications"].forEach(function (k) { db[k].sort(byCreated); });
    db.adminLogs.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return db;
  }
  function parseRaw(raw) {
    var out = {};
    Object.keys(raw).forEach(function (k) {
      try { out[k] = JSON.parse(raw[k]); } catch (e) { /* 손상된 문서는 건너뜀 */ }
    });
    return out;
  }

  /* ---------- 저장소 1: 이 브라우저(localStorage) ---------- */
  function localBackend() {
    try {
      var t = LS_PREFIX + "__test";
      localStorage.setItem(t, "1");
      localStorage.removeItem(t);
    } catch (e) {
      return memoryBackend();
    }
    return {
      readAll: function () {
        var raw = {};
        for (var i = 0; i < localStorage.length; i++) {
          var k = localStorage.key(i);
          if (k && k.indexOf(LS_PREFIX) === 0) raw[k.slice(LS_PREFIX.length)] = localStorage.getItem(k);
        }
        return raw;
      },
      put: function (k, s) {
        try { localStorage.setItem(LS_PREFIX + k, s); }
        catch (e) { report("error", "브라우저 저장 공간이 가득 찼습니다."); }
      },
      del: function (k) { try { localStorage.removeItem(LS_PREFIX + k); } catch (e) {} },
      listen: function (cb) {
        window.addEventListener("storage", function (e) {
          if (!e.key || e.key.indexOf(LS_PREFIX) !== 0) return;
          cb(e.key.slice(LS_PREFIX.length), e.newValue);
        });
      }
    };
  }
  /* 저장이 막힌 브라우저(사생활 보호 모드 등): 새로고침하면 사라짐 */
  function memoryBackend() {
    var mem = {};
    return {
      memory: true,
      readAll: function () { return Object.assign({}, mem); },
      put: function (k, s) { mem[k] = s; },
      del: function (k) { delete mem[k]; },
      listen: function () {}
    };
  }

  /* ---------- 저장소 2: Firebase Firestore ---------- */
  function firebaseBackend(cfg, colName) {
    var base = "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK + "/";
    return Promise.all([import(base + "firebase-app.js"), import(base + "firebase-firestore.js")]).then(function (mods) {
      var appMod = mods[0], fs = mods[1];
      var app = appMod.initializeApp(cfg, "yesanitda");
      var fdb = fs.getFirestore(app);
      var col = fs.collection(fdb, colName);
      var listener = null;
      var initial = new Promise(function (resolve, reject) {
        var first = true;
        fs.onSnapshot(col, { includeMetadataChanges: true }, function (snap) {
          if (first) {
            // 서버에서 받은 첫 결과만 믿습니다(오프라인 캐시가 비어 있다고 초기화하면 안 되므로).
            if (snap.metadata.fromCache) return;
            first = false;
            var raw = {};
            snap.forEach(function (d) { var v = d.data(); if (v && typeof v.json === "string") raw[d.id] = v.json; });
            resolve(raw);
            return;
          }
          snap.docChanges().forEach(function (ch) {
            if (!listener) return;
            var v = ch.doc.data();
            listener(ch.doc.id, ch.type === "removed" ? null : (v && typeof v.json === "string" ? v.json : null));
          });
        }, function (err) {
          if (first) { first = false; reject(err); }
          else report("error", "Firebase 연결 오류: " + (err && (err.code || err.message)));
        });
      });
      return initial.then(function (raw) {
        return {
          readAll: function () { return raw; },
          put: function (k, s) {
            return fs.setDoc(fs.doc(col, k), { json: s, updatedAt: fs.serverTimestamp() })
              .catch(function (err) { report("error", "Firebase 저장 실패: " + (err && (err.code || err.message))); });
          },
          del: function (k) {
            return fs.deleteDoc(fs.doc(col, k))
              .catch(function (err) { report("error", "Firebase 삭제 실패: " + (err && (err.code || err.message))); });
          },
          listen: function (cb) { listener = cb; }
        };
      });
    });
  }

  function withTimeout(promise, ms) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("연결 시간 초과(" + ms / 1000 + "초)")); }, ms);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }
  function report(level, message) {
    if (statusListener) statusListener(level, message);
  }

  /* ---------- 공개 API ---------- */
  var Store = {
    /* opts: { version, fresh(): 새 db, onRemote(db), onStatus(level,msg) } */
    init: function (opts) {
      statusListener = opts.onStatus || null;
      var cfg = window.FIREBASE_CONFIG;
      var forceLocal = /[?&]local=1(&|$)/.test(location.search);
      var colName = String(window.FIREBASE_COLLECTION || "yesanitda_demo");
      var start;
      if (cfg && cfg.apiKey && cfg.projectId && !forceLocal) {
        start = withTimeout(firebaseBackend(cfg, colName), CONNECT_TIMEOUT).then(function (b) {
          info = { mode: "firebase", detail: cfg.projectId, collection: colName };
          return b;
        }).catch(function (err) {
          console.warn("[예산잇다] Firebase 연결 실패 → 이 브라우저 저장으로 전환", err);
          info = { mode: "fallback", detail: String((err && (err.code || err.message)) || err), collection: colName };
          return localBackend();
        });
      } else {
        start = Promise.resolve(localBackend()).then(function (b) {
          info = { mode: b.memory ? "memory" : "local", detail: forceLocal ? "?local=1" : "", collection: "" };
          return b;
        });
      }
      return start.then(function (b) {
        backend = b;
        var raw = backend.readAll();
        last = Object.assign({}, raw);
        var parts = parseRaw(raw);
        var db = null;
        if (parts.meta && parts.meta.version === opts.version) db = join(parts);
        if (!db) {
          db = opts.fresh();
          Store.replaceAll(db);
        }
        backend.listen(function (key, str) {
          if (str === last[key]) return;          // 내가 방금 쓴 내용이면 무시
          if (str == null) delete last[key]; else last[key] = str;
          opts.onRemote(key, str);
        });
        return db;
      });
    },
    /* 바뀐 문서만 저장 */
    save: function (db) {
      if (!backend) return;
      var parts = split(db);
      Object.keys(parts).forEach(function (k) {
        var s = JSON.stringify(parts[k]);
        if (last[k] !== s) { last[k] = s; backend.put(k, s); }
      });
      Object.keys(last).forEach(function (k) {
        if (!(k in parts)) { delete last[k]; backend.del(k); }
      });
    },
    /* 전체 교체(초기화) */
    replaceAll: function (db) {
      if (!backend) return;
      var parts = split(db);
      var existing = Object.keys(backend.readAll ? Object.assign({}, last, backend.readAll()) : last);
      existing.forEach(function (k) { if (!(k in parts)) { delete last[k]; backend.del(k); } });
      Object.keys(parts).forEach(function (k) { var s = JSON.stringify(parts[k]); last[k] = s; backend.put(k, s); });
    },
    /* 다른 탭·기기에서 바뀐 문서를 현재 db에 반영 */
    applyRemote: function (db, key, str) {
      var parts = split(db);
      if (str == null) delete parts[key];
      else { try { parts[key] = JSON.parse(str); } catch (e) { return db; } }
      return join(parts);
    },
    info: function () { return info; }
  };
  window.Store = Store;
})();
