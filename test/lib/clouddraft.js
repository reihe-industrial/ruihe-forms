// ============================================================
// 瑞禾業務系統：新增物件、新增客需的草稿（115/11/09）
// 草稿同時存在這台電腦（localStorage）和雲端（物件後端 draftCloudSave…，存在 Google 雲端硬碟「表單雲端草稿」資料夾），
// 換電腦、換手機、過幾天回來都能接著填。只有自己看得到自己的草稿；送出成功就刪掉。
// 已上傳的檔案（照片、謄本、委託書）記在草稿的 uploads，後端暫存時搬進「附件__…」資料夾，接著填時自動回到清單（115/12/09）。
// 用法：var D = RuiheDrafts.create({ key, kind: 'listing'|'client', apiUrl: 字串或函式, keepDays, onStatus })
// ============================================================
(function() {
  var LOGIN_KEY = 'ruihe_login_v1';
  function login_() { try { var a = JSON.parse(localStorage.getItem(LOGIN_KEY) || 'null'); return a && a.name && a.code ? a : null; } catch (e) { return null; } }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function(c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function newId() { return 'd' + Date.now() + Math.random().toString(36).slice(2, 6); }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function when(t) { var d = new Date(t); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()); }

  function create(o) {
    var keepDays = o.keepDays || 60, max = o.max || 20;
    var api = function() { return typeof o.apiUrl === 'function' ? o.apiUrl() : o.apiUrl; };
    var status = o.onStatus || function() {};
    var self = { id: newId(), cloud: null, picked: false, origin: null };
    function call(fn, args, keepalive) {
      return fetch(api(), { method: 'POST', body: JSON.stringify({ fn: fn, args: args }), keepalive: !!keepalive })
        .then(function(r) { return r.json(); })
        .then(function(res) { if (!res.ok) throw new Error(res.message || '後端發生錯誤'); return res.result; });
    }

    // ---- 這台電腦 ----
    self.all = function() { try { var a = JSON.parse(localStorage.getItem(o.key) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } };
    self.save = function(a) {
      var lim = Date.now() - keepDays * 864e5;
      a = a.filter(function(x) { return x && x.at >= lim && x.draft; }).sort(function(x, y) { return y.at - x.at; }).slice(0, max);
      try { localStorage.setItem(o.key, JSON.stringify(a)); } catch (e) {}
    };

    // ---- 雲端（存的動作排隊：一次只送一份，停手 5 秒後送）----
    var pending = null, timer = null, busy = false, lastSent = {}, forceId = {};
    function send(keepalive) {
      if (!pending || busy) return Promise.resolve(false);
      var a = login_(); if (!a) { status('nologin'); return Promise.resolve(false); }
      var p = pending; pending = null;
      var json = JSON.stringify(p.draft);
      if (lastSent[p.id] === json) { status('saved', lastSent[p.id + '@']); return Promise.resolve(true); }
      busy = true; status('saving');
      var base = lastSent[p.id + '@'] || null, force = !!forceId[p.id];
      var req = self.origin
        ? call('draftCloudAdminSave', [a.name, a.code, o.kind, self.origin.owner, p.id, p.title, p.sub, json, force ? null : base, force], keepalive && json.length < 60000)
        : call('draftCloudSave', [a.name, a.code, o.kind, p.id, p.title, p.sub, json, force ? null : base], keepalive && json.length < 60000);
      return req.then(function(r) {
        if (r && r.conflict) { // 雲端那份比我開啟的新（業務或秘書又存過）：先問，不直接蓋掉對方的修改
          busy = false; pending = p; delete forceId[p.id];
          var who = self.origin ? '業務' : '秘書或另一台電腦';
          if (keepalive) return false;
          if (confirm('這份暫存在 ' + when(r.at) + ' 被' + who + '更新過了。\n\n按「確定」：用你現在畫面上的內容蓋過去（對方改的會不見）\n按「取消」：先不存；請把畫面上要留的記下來，重新整理頁面再從暫存打開最新的')) {
            forceId[p.id] = true; return send();
          }
          status('conflict'); return false;
        }
        delete forceId[p.id];
        busy = false; lastSent[p.id] = json; lastSent[p.id + '@'] = r && r.at || Date.now(); status('saved', lastSent[p.id + '@']);
        if (pending) return send();
        return true;
      }).catch(function(err) {
        busy = false; if (!pending) pending = p; status('error', err && err.message);
        return false;
      });
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(function() { timer = null; send(); }, o.delay || 5000); }

    self.put = function(draft, title, sub) {
      if (self.origin && draft && typeof draft === 'object') draft._origin = self.origin;
      var a = self.all().filter(function(x) { return x.id !== self.id; });
      a.unshift({ id: self.id, at: Date.now(), title: title || '', sub: sub || '', draft: draft });
      self.save(a);
      pending = { id: self.id, title: title || '', sub: sub || '', draft: draft };
      schedule();
    };
    // 馬上存到雲端（「暫存」按鈕、離開頁面）；回傳 Promise<是否成功>
    self.flush = function(keepalive) {
      clearTimeout(timer); timer = null;
      if (!pending) return Promise.resolve(lastSent[self.id] !== undefined);
      if (busy) return new Promise(function(ok) { var t = setInterval(function() { if (!busy) { clearInterval(t); ok(send(keepalive)); } }, 200); });
      return send(keepalive);
    };
    self.hasPending = function() { return !!pending; };
    function cloudDel(id) {
      delete lastSent[id]; if (pending && pending.id === id) pending = null;
      var a = login_(); if (!a) return Promise.resolve();
      return call('draftCloudDelete', [a.name, a.code, o.kind, id]).catch(function() {});
    }
    self.removeCurrent = function() { // 送出成功：只刪這一份（電腦和雲端都刪）
      var old = self.id;
      self.save(self.all().filter(function(x) { return x.id !== old; }));
      if (self.cloud) self.cloud = self.cloud.filter(function(x) { return x.id !== old; });
      if (!self.origin) cloudDel(old);
      if (self.origin) { // 直接改業務暫存的：送出成功，刪掉業務那一份（只有這一份，沒有複本）
        var og = self.origin, ag = login_(); self.origin = null;
        if (ag) call('draftCloudAdminDelete', [ag.name, ag.code, o.kind, og.owner, og.id, 0]).catch(function() {});
      }
      self.id = newId();
    };
    // 讀雲端清單（不含內容）
    self.loadCloud = function() {
      var a = login_(); if (!a) return Promise.resolve([]);
      return call('draftCloudList', [a.name, a.code, o.kind]).then(function(r) { self.cloud = (r && r.items) || []; return self.cloud; })
        .catch(function() { self.cloud = []; return []; });
    };

    // 這台電腦＋雲端合在一起的清單
    function merged() {
      var map = {}, out = [];
      self.all().forEach(function(x) { map[x.id] = { id: x.id, at: x.at, title: x.title, sub: x.sub, local: x, cloud: null }; out.push(map[x.id]); });
      (self.cloud || []).forEach(function(c) {
        var m = map[c.id];
        if (m) { m.cloud = c; if (c.at > m.at + 1000) { m.at = c.at; m.title = c.title || m.title; m.sub = c.sub || m.sub; } }
        else out.push({ id: c.id, at: c.at, title: c.title, sub: c.sub, local: null, cloud: c });
      });
      var lim = Date.now() - keepDays * 864e5;
      return out.filter(function(x) { return x.at >= lim; }).sort(function(x, y) { return y.at - x.at; });
    }

    // 草稿橫幅；回傳有沒有草稿
    self.banner = function(onPick, onNew, newLabel) {
      var box = document.getElementById(o.boxId || 'draftBanner'), list = merged();
      if (!list.length) { box.style.display = 'none'; return false; }
      var cloudOn = !!login_();
      box.innerHTML = '<div style="font-weight:700;margin-bottom:6px;">有 ' + list.length + ' 份還沒送出的草稿（保留 ' + keepDays + ' 天）</div>' +
        list.slice(0, 10).map(function(x) {
          var where = x.cloud ? '雲端和這台電腦都有' : (cloudOn ? '只存在這台電腦' : '存在這台電腦');
          if (x.cloud && !x.local) where = '存在雲端';
          return '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px dashed #e0c341;"><div style="flex:1;min-width:0;"><b>' + esc(x.title || '（還沒填名稱）') + '</b>' +
            (x.sub ? '<span style="color:#7a6a20;">｜' + esc(x.sub) + '</span>' : '') + '<div style="font-size:12.5px;color:#7a6a20;">最後儲存 ' + when(x.at) + '・' + where + '</div></div>' +
            '<button type="button" data-draft="' + esc(x.id) + '" style="padding:7px 14px;background:#2f6f4e;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">繼續這一份</button>' +
            '<button type="button" data-draft-del="' + esc(x.id) + '" style="padding:7px 10px;background:#fff;color:#B3261E;border:1px solid #E8B4B0;border-radius:8px;cursor:pointer;">刪除</button></div>';
        }).join('') +
        (self.cloud === null && cloudOn ? '<div style="font-size:12.5px;color:#7a6a20;margin-top:6px;" data-cloud-loading>雲端草稿讀取中…</div>' : '') +
        '<div style="margin-top:8px;"><button type="button" data-draft-new style="width:100%;padding:9px;background:#fff;color:#2f6f4e;border:1px solid #2f6f4e;border-radius:8px;cursor:pointer;font-weight:600;">' + esc(newLabel) + '（草稿會留著）</button></div>';
      box.style.display = 'block';
      box.onclick = function(e) {
        var del = e.target.closest('[data-draft-del]');
        if (del) { // 只刪這一份（先確認，刪掉就找不回來）
          var did = del.getAttribute('data-draft-del'), dx = merged().filter(function(y) { return y.id === did; })[0];
          if (dx && confirm('確定要刪除「' + (dx.title || '（還沒填名稱）') + '」這份草稿嗎？刪掉就找不回來（雲端的也會一起刪）。')) {
            self.save(self.all().filter(function(y) { return y.id !== did; }));
            if (self.cloud) self.cloud = self.cloud.filter(function(y) { return y.id !== did; });
            cloudDel(did);
            if (!self.banner(onPick, onNew, newLabel)) { self.picked = true; onNew(); }
          }
          return;
        }
        var b = e.target.closest('[data-draft]');
        if (b) {
          var id = b.getAttribute('data-draft'), x = merged().filter(function(y) { return y.id === id; })[0];
          if (!x) return;
          var useCloud = x.cloud && (!x.local || x.cloud.at > x.local.at + 1000);
          if (!useCloud) { self.id = x.id; self.picked = true; self.origin = (x.local.draft && x.local.draft._origin) || null; box.style.display = 'none'; onPick(x.local.draft); return; }
          var a = login_(); if (!a) return;
          b.disabled = true; b.textContent = '讀取中…';
          call('draftCloudGet', [a.name, a.code, o.kind, id]).then(function(r) {
            self.id = id; self.picked = true; self.origin = (r.draft && r.draft._origin) || null; box.style.display = 'none';
            var arr = self.all().filter(function(y) { return y.id !== id; });
            arr.unshift({ id: id, at: r.at || Date.now(), title: r.title || '', sub: r.sub || '', draft: r.draft });
            self.save(arr);
            lastSent[id] = JSON.stringify(r.draft); lastSent[id + '@'] = r.at;
            onPick(r.draft);
          }).catch(function(err) {
            b.disabled = false; b.textContent = '繼續這一份';
            alert('讀不到這份雲端草稿：' + (err && err.message || err));
          });
          return;
        }
        if (e.target.closest('[data-draft-new]')) { self.picked = true; box.style.display = 'none'; onNew(); }
      };
      return true;
    };
    // 秘書、管理員：看業務的暫存，直接打開來改（改的就是業務那一份）。box 是放這一塊的容器；onPick(draft) 同「繼續這一份」
    self.adminBox = function(box, onPick) {
      var a = login_(); if (!box) return;
      if (!a || (a.role !== '秘書' && a.role !== '管理員')) { box.style.display = 'none'; return; }
      box.style.display = 'block';
      box.innerHTML = '<button type="button" data-ad-open style="padding:8px 14px;background:#fff;color:#2f6f4e;border:1px solid #2f6f4e;border-radius:8px;cursor:pointer;font-weight:600;">看業務的暫存</button><div data-ad-list style="margin-top:8px;"></div>';
      var list = box.querySelector('[data-ad-list]'), items = [];
      function render() {
        if (!items.length) { list.innerHTML = '<div style="font-size:13px;color:#7a6a20;">目前沒有業務的暫存。</div>'; return; }
        list.innerHTML = '<div style="font-size:12.5px;color:#7a6a20;margin-bottom:4px;">按「打開來改」直接改業務那一份，不會複製；你按「暫存」，業務下次打開就是改過的；你送出成功後，這份暫存就會刪掉。</div>' +
          items.map(function(x, i) {
            return '<div style="display:flex;align-items:center;gap:8px;padding:6px 0;border-top:1px dashed #cfd8d2;"><div style="flex:1;min-width:0;"><b>' + esc(x.title || '（還沒填名稱）') + '</b>' + (x.sub ? '<span style="color:#667;">｜' + esc(x.sub) + '</span>' : '') +
              '<div style="font-size:12.5px;color:#667;">' + esc(x.owner) + '・最後儲存 ' + when(x.at) + '</div></div>' +
              '<button type="button" data-ad-take="' + i + '" style="padding:7px 14px;background:#2f6f4e;color:#fff;border:none;border-radius:8px;cursor:pointer;font-weight:600;">複製來接手</button></div>';
          }).join('');
      }
      box.onclick = function(e) {
        var op = e.target.closest('[data-ad-open]');
        if (op) {
          op.disabled = true; list.innerHTML = '<div style="font-size:13px;color:#667;">讀取中…</div>';
          call('draftCloudAdminList', [a.name, a.code, o.kind]).then(function(r) { items = (r && r.items) || []; op.disabled = false; op.textContent = '重新整理業務的暫存'; render(); })
            .catch(function(err) { op.disabled = false; list.innerHTML = '<div style="font-size:13px;color:#B3261E;">讀不到：' + esc(err && err.message || err) + '</div>'; });
          return;
        }
        var tk = e.target.closest('[data-ad-take]');
        if (tk) {
          var it = items[+tk.getAttribute('data-ad-take')]; if (!it) return;
          tk.disabled = true; tk.textContent = '讀取中…';
          call('draftCloudAdminGet', [a.name, a.code, o.kind, it.owner, it.id]).then(function(r) {
            self.id = it.id; self.picked = true; self.origin = { owner: r.owner || it.owner, id: it.id, at: r.at };
            if (r.draft && typeof r.draft === 'object') r.draft._origin = self.origin;
            lastSent[self.id] = JSON.stringify(r.draft); lastSent[self.id + '@'] = r.at;
            var arr = self.all().filter(function(y) { return y.id !== self.id; }); arr.unshift({ id: self.id, at: Date.now(), title: r.title || '', sub: r.sub || '', draft: r.draft }); self.save(arr);
            var bn = document.getElementById(o.boxId || 'draftBanner'); if (bn) bn.style.display = 'none';
            box.style.display = 'none';
            onPick(r.draft);
          }).catch(function(err) { tk.disabled = false; tk.textContent = '打開來改'; alert('讀不到這份草稿：' + (err && err.message || err)); });
        }
      };
    };
    // 頁面離開：還沒送到雲端的馬上送（keepalive）
    window.addEventListener('pagehide', function() { if (pending) self.flush(true); });
    return self;
  }
  // 「暫存」按鈕旁的狀態文字
  function statusText(st, x) {
    if (st === 'saving') return '雲端暫存中…';
    if (st === 'saved') return '已暫存到雲端 ' + (x ? when(x) : '') + '，換電腦也能接著填';
    if (st === 'conflict') return '這份暫存被別人更新過，這次沒有存；請重新整理後再開最新的';
    if (st === 'error') return '雲端暫存失敗（這台電腦還有存），稍後會再試';
    if (st === 'nologin') return '沒有登入，只存在這台電腦';
    if (st === 'empty') return '還沒填內容，不用暫存';
    return '';
  }
  window.RuiheDrafts = { create: create, statusText: statusText };
})();
