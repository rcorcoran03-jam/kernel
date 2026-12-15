// KernelPush: the browser half of push alerts, with no HQ in it. The page
// passes in how to talk to its own server, so Studio Desk or a client app can
// reuse this file with a different `save` and `remove`.
//
//   KernelPush.register('/hq/sw.js', '/hq/');
//   KernelPush.state()  -> 'unsupported' | 'homescreen' | 'denied' | 'off' | 'on'
//   KernelPush.enable({ publicKey, save: (subscription, label) => Promise })
//   KernelPush.disable({ remove: (endpoint) => Promise })
//
// iPhone and iPad only allow web push from an app added to the Home Screen
// (iOS 16.4 and later), which is what 'homescreen' means.
(function () {
  var reg = null;

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent)
      || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }
  function standalone() {
    return window.navigator.standalone === true
      || (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);
  }
  function supported() {
    return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  }
  function keyBytes(b64) {
    var s = String(b64).trim().replace(/-/g, "+").replace(/_/g, "/");
    s += "===".slice((s.length + 3) % 4);
    var raw = atob(s), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  function deviceLabel() {
    var ua = navigator.userAgent;
    var device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) || (isIOS() && !/iPhone/.test(ua)) ? "iPad"
      : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Computer";
    var browser = isIOS() ? (standalone() ? "Home Screen app" : "Safari")
      : /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "browser";
    return device + " · " + browser;
  }

  function register(url, scope) {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register(url, { scope: scope }).then(function (r) { reg = r; return r; })
      .catch(function (e) { console.warn("service worker:", e && e.message); return null; });
  }
  function ready() {
    if (reg) return Promise.resolve(reg);
    return navigator.serviceWorker.ready.then(function (r) { reg = r; return r; });
  }
  function current() {
    if (!supported()) return Promise.resolve(null);
    return ready().then(function (r) { return r.pushManager.getSubscription(); });
  }
  function state() {
    if (isIOS() && !standalone()) return Promise.resolve("homescreen");
    if (!supported()) return Promise.resolve("unsupported");
    if (Notification.permission === "denied") return Promise.resolve("denied");
    return current().then(function (s) { return s && Notification.permission === "granted" ? "on" : "off"; });
  }

  // Must run from a tap: Safari refuses a permission prompt that wasn't.
  function enable(opts) {
    if (!supported()) return Promise.reject(new Error(isIOS() ? "Add HQ to your Home Screen first, then open it from there." : "This browser can't do push alerts."));
    if (!opts || !opts.publicKey) return Promise.reject(new Error("Alerts aren't set up on the server yet."));
    return Notification.requestPermission().then(function (p) {
      if (p !== "granted") throw new Error(p === "denied" ? "Notifications are blocked for this site. Allow them in settings, then try again." : "Notifications weren't allowed.");
      return ready();
    }).then(function (r) {
      return r.pushManager.getSubscription().then(function (old) {
        // A subscription made with a different key can't receive our pushes.
        if (old && old.options && old.options.applicationServerKey) {
          var a = new Uint8Array(old.options.applicationServerKey), b = keyBytes(opts.publicKey), same = a.length === b.length;
          for (var i = 0; same && i < a.length; i++) same = a[i] === b[i];
          if (same) return old;
          return old.unsubscribe().then(function () { return null; });
        }
        return old;
      }).then(function (sub) {
        return sub || r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(opts.publicKey) });
      });
    }).then(function (sub) {
      return Promise.resolve(opts.save(sub.toJSON(), deviceLabel())).then(function (out) { return { subscription: sub, result: out }; });
    });
  }

  function disable(opts) {
    return current().then(function (sub) {
      if (!sub) return null;
      var endpoint = sub.endpoint;
      return sub.unsubscribe().then(function () { return opts && opts.remove ? opts.remove(endpoint) : null; });
    });
  }

  // Asks the service worker's "open this" messages to land in the page.
  function onOpen(handler) {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.addEventListener("message", function (e) {
      if (e.data && e.data.type === "open" && e.data.url) handler(e.data.url);
    });
  }

  // Makes a VAPID key pair in this browser, for setups with no terminal to
  // hand. The private half is shown once, to paste into a secret.
  function makeKeys() {
    var b64 = function (buf) {
      var b = new Uint8Array(buf), s = "";
      for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
      return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    return crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]).then(function (pair) {
      return Promise.all([crypto.subtle.exportKey("raw", pair.publicKey), crypto.subtle.exportKey("jwk", pair.privateKey)]);
    }).then(function (k) { return { publicKey: b64(k[0]), privateKey: k[1].d }; });
  }

  window.KernelPush = { register: register, state: state, enable: enable, disable: disable, current: current,
    onOpen: onOpen, makeKeys: makeKeys, isIOS: isIOS, standalone: standalone, supported: supported };
})();
