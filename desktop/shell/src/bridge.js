// The desktop bridge: `window.northemDesktop`, on the app's own pages only.
// Injected by the Rust shell before any page script runs. The web apps feature-
// detect it (`if (window.northemDesktop)`) and work exactly as before without it.
(function () {
  'use strict';
  var TRUSTED = __TRUSTED_ORIGINS__;
  var APP = __APP__;
  var MIME = 'application/x-northem-flow+json';
  var MARK = /<!--northem-flow:([0-9a-f-]{36})-->/;
  var origin = location.origin;
  var trusted = TRUSTED.indexOf(origin) >= 0 || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin) || location.protocol === 'northem:';
  if (!trusted || window.northemDesktop) return;

  function invoke(cmd, args) {
    var t = window.__TAURI_INTERNALS__;
    if (!t) return Promise.reject(new Error('Desktop bridge not ready'));
    return t.invoke(cmd, args || {});
  }

  var receivers = [];
  var queued = [];

  // Rust calls this when items arrive in this app's inbox (another app sent
  // them). Each comes with the native shape for this app already worked out.
  window.__northemFlowArrived = function (deliveries) {
    if (!receivers.length) { queued.push.apply(queued, deliveries); return; }
    deliveries.forEach(function (d) { receivers.forEach(function (fn) { try { fn(d); } catch (e) { console.error(e); } }); });
  };

  var api = {
    app: APP,
    isDesktop: true,
    info: function () { return invoke('app_info'); },
    openApp: function (app) { return invoke('open_app', { app: app }); },
    flow: {
      MIME: MIME,
      /** Send an item to another app. Lands there at once, or when it next opens. */
      send: function (to, item) { return invoke('flow_send', { to: to, item: item }); },
      shelf: function (limit) { return invoke('flow_shelf', { limit: limit || 30 }); },
      get: function (id) { return invoke('flow_get', { id: id }); },
      /** The shape `item` takes in this app: { sps: SpsDrop } | { cinderra: card } | { graphite: blocks }. */
      convert: function (item) { return invoke('flow_convert', { item: item }); },
      /** Called with { item, native } for every item another app sends here. */
      onReceive: function (fn) {
        receivers.push(fn);
        if (queued.length) { var q = queued.splice(0); window.__northemFlowArrived(q); }
        invoke('flow_take').then(function (d) { if (d && d.length) window.__northemFlowArrived(d); });
        return function () { receivers = receivers.filter(function (f) { return f !== fn; }); };
      },
      /**
       * Start a drag that other Northem apps understand. Call from dragstart
       * with a Flow item. Plain text and HTML ride along for every other app.
       */
      drag: function (event, item) {
        var dt = event.dataTransfer;
        if (!dt || !item) return;
        item.id = item.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
        item.created_at = item.created_at || Date.now();
        item.source = item.source || { app: APP };
        dt.effectAllowed = 'copy';
        // Custom types do not survive every cross-app drag, so the item also
        // goes on the shared shelf and its id rides in the HTML as a comment.
        try { dt.setData(MIME, JSON.stringify(item)); } catch (e) { /* not allowed on this platform */ }
        dt.setData('text/plain', item.text || item.title || '');
        dt.setData('text/html', '<!--northem-flow:' + item.id + '-->' + (item.html || escapeHtml(item.text || '')));
        invoke('flow_put_shelf', { item: item }).catch(function () {});
      },
    },
    pro: {
      status: function () { return invoke('pro_status'); },
      setToken: function (token) { return invoke('pro_set_token', { token: token }); },
      /** Fetch a fresh entitlement from Screenplay Studio (signed in by cookie or bearer). */
      refresh: function (accessToken) {
        var headers = accessToken ? { Authorization: 'Bearer ' + accessToken } : {};
        return fetch('https://screenplaystudio.fun/api/desktop/entitlement', { credentials: 'include', headers: headers })
          .then(function (r) { return r.ok ? r.json() : { pro: false }; })
          .then(function (j) { return invoke('pro_set_token', { token: j && j.pro ? j.token : null }); });
      },
    },
    /** A native OS notification. */
    notify: function (title, body) { return invoke('notify', { title: String(title), body: body == null ? null : String(body) }); },
    /** The number on the dock or taskbar icon. 0 clears it. */
    badge: function (count) { return invoke('badge', { count: Math.max(0, count | 0) }); },
    store: {
      get: function (key) { return invoke('store_get', { key: key }); },
      set: function (key, value) { return invoke('store_set', { key: key, value: value }); },
    },
    docs: {
      get: function (kind, id) { return invoke('doc_get', { kind: kind, id: id }); },
      put: function (kind, id, body) { return invoke('doc_put', { kind: kind, id: id, body: body }); },
      list: function (kind) { return invoke('doc_list', { kind: kind }); },
    },
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  function flowFrom(dt) {
    if (!dt) return Promise.resolve(null);
    var raw = '';
    try { raw = dt.getData(MIME); } catch (e) { /* ignore */ }
    if (raw) { try { return Promise.resolve(JSON.parse(raw)); } catch (e) { /* fall through */ } }
    var html = dt.getData('text/html') || '';
    var m = html.match(MARK);
    return m ? invoke('flow_get', { id: m[1] }) : Promise.resolve(null);
  }

  // A drop from another Northem app becomes a `northem:flow-drop` event on the
  // element it landed on, carrying the item and this app's native shape. If the
  // page does not handle it, the plain text/HTML drop goes ahead as usual.
  document.addEventListener('dragover', function (e) {
    var types = e.dataTransfer ? Array.prototype.slice.call(e.dataTransfer.types || []) : [];
    if (types.indexOf(MIME) >= 0) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  }, true);
  document.addEventListener('drop', function (e) {
    var dt = e.dataTransfer;
    var types = dt ? Array.prototype.slice.call(dt.types || []) : [];
    var html = types.indexOf('text/html') >= 0 ? dt.getData('text/html') : '';
    if (types.indexOf(MIME) < 0 && !MARK.test(html)) return;
    var target = e.target, x = e.clientX, y = e.clientY;
    var probe = new CustomEvent('northem:flow-drop', { bubbles: true, cancelable: true, detail: { pending: true, x: x, y: y } });
    if (target.dispatchEvent(probe)) return; // nobody claimed it: let the normal drop happen
    e.preventDefault();
    e.stopPropagation();
    flowFrom(dt).then(function (item) {
      if (!item) return;
      return invoke('flow_convert', { item: item }).then(function (native) {
        target.dispatchEvent(new CustomEvent('northem:flow-item', { bubbles: true, detail: { item: item, native: native, x: x, y: y } }));
      });
    });
  }, true);

  // The web apps already use the Web Notification API. In the desktop app it
  // becomes a native notification, with permission already settled by the OS.
  function DesktopNotification(title, options) {
    options = options || {};
    this.title = title; this.body = options.body || ''; this.onclick = null; this.onclose = null;
    api.notify(title, options.body || '').catch(function () {});
  }
  DesktopNotification.permission = 'granted';
  DesktopNotification.requestPermission = function (cb) { if (cb) cb('granted'); return Promise.resolve('granted'); };
  DesktopNotification.prototype.close = function () {};
  DesktopNotification.prototype.addEventListener = function () {};
  DesktopNotification.prototype.removeEventListener = function () {};
  try { Object.defineProperty(window, 'Notification', { value: DesktopNotification, configurable: true, writable: true }); } catch (e) { /* keep the webview's own */ }

  Object.defineProperty(window, 'northemDesktop', { value: Object.freeze(api), enumerable: false });
  document.documentElement && document.documentElement.setAttribute('data-desktop', APP);
})();
