// Reid Buy screens (web side). Tyler 12/15/2026: the screens live here on reidshop.com (GitHub), so a fix reaches
// every computer the moment it's pushed. They run inside the Reid Buy Chrome add-on, which does the store-page work
// and keeps the sign-in; this file talks to it. Opened on its own (not inside the add-on), nothing works.
// No keys or data in this file: it's a public repo.

const shellWin = window.parent !== window ? window.parent : null;
const SHELL_ORIGIN = /^chrome-extension:\/\/[a-p]{32}$/;
let shellOrigin = null, seq = 0;
const waiting = new Map();
const listeners = { "tabs.onActivated": new Set(), "tabs.onUpdated": new Set(), "runtime.onMessage": new Set() };

window.addEventListener("message", (e) => {
  if (e.source !== shellWin || !SHELL_ORIGIN.test(e.origin)) return;
  if (shellOrigin && e.origin !== shellOrigin) return;
  const m = e.data || {};
  if (m.rb === "ret") {
    shellOrigin = shellOrigin || e.origin;
    const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id);
    m.ok ? w.resolve(m.value) : w.reject(new Error(m.error || "Reid Buy add-on error"));
    return;
  }
  if (m.rb === "evt") {
    const set = listeners[m.kind]; if (!set) return;
    if (m.kind === "runtime.onMessage") {
      let answered = false, kept = false;
      const reply = (v) => { if (answered || !m.rid) return; answered = true; shellWin.postMessage({ rb: "reply", rid: m.rid, value: v }, shellOrigin); };
      for (const fn of set) { try { if (fn(m.data[0], m.data[1], reply) === true) kept = true; } catch (err) { console.error(err); } }
      if (!kept) reply(undefined);
      return;
    }
    for (const fn of set) { try { fn(...m.data); } catch (err) { console.error(err); } }
  }
});

function call(op, ...args) {
  if (!shellWin) return Promise.reject(new Error("Open Reid Buy from its button in Chrome's toolbar."));
  const id = ++seq;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    shellWin.postMessage({ rb: "call", id, op, args }, shellOrigin || "*");   // before the hello reply, the origin isn't known yet
  });
}

// Wait for the add-on before the screens start.
const hello = shellWin ? await Promise.race([call("hello"), new Promise((r) => setTimeout(() => r(null), 8000))]) : null;
export const SHELL = hello || { shell: "", id: "" };
export const WEB_VERSION = document.querySelector('meta[name="reid-buy-version"]')?.content || "";

// ---- the same names the screens always used ----
export const getSession = () => call("session");
export const sendSignInLink = (...a) => call("lib", "sendSignInLink", a);
export const signOut = (...a) => call("lib", "signOut", a);
export const rpc = (...a) => call("lib", "rpc", a);
export const select = (...a) => call("lib", "select", a);
export const service = (...a) => call("lib", "service", a);
export const poFill = (...a) => call("lib", "poFill", a);
export const coding = (...a) => call("lib", "coding", a);
export const store = { get: (k) => call("store.get", k), set: (k, v) => call("store.set", k, v), del: (k) => call("store.del", k) };
// The ✦ Place order tap happens on the add-on's own green button; this asks it to show that button.
export const placeOrder = (o) => call("placeOrder", o);
export const cancelPlace = () => call("placeCancel");
export const openMic = () => call("openMic");
export const reloadAddon = () => call("reloadAddon");   // add-on 1.0.3+
export const openBoard = () => call("openBoard");   // add-on 1.0.2+: the job buy list full page in a tab

export const domainOf = (u) => {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\./, "").split(".").slice(-2).join("."); }
  catch { return ""; }
};
// Tyler/Claude 12/29: also a vendor's order-status page (store.ui.com/.../order/<id>/status), so it's recorded instead of asking to Place order again.
export const looksLikeConfirmation = (url, title) =>
  (/(thank|confirm|order-?complete|order-?received|order-?placed|receipt|success|buy\/thankyou|checkout\/done)/i.test(`${url} ${title}`)
    || /\/orders?\/[^/?#]+\/(status|summary|details?)\/?(\?|#|$)/i.test(url))
  && !/(cart|basket)(\/|\?|$)/i.test(new URL(url).pathname);

// Store-page actions: named stand-ins. The add-on runs its own copy of each (and only those it allows).
const named = (n) => ({ [n]: function () {} })[n];
export const readPageInTab = named("readPageInTab"), findCartLinkInTab = named("findCartLinkInTab"), fillPoFieldInTab = named("fillPoFieldInTab"),
  checkoutSnapshotInTab = named("checkoutSnapshotInTab"), checkoutActInTab = named("checkoutActInTab"), markFinalButtonInTab = named("markFinalButtonInTab"),
  cardLast4InTab = named("cardLast4InTab"), robotShownInTab = named("robotShownInTab"), confirmTextInTab = named("confirmTextInTab");   // confirmTextInTab: add-on 1.0.3+

// ---- chrome.* as the screens used it, passed through the add-on ----
const ev = (kind) => ({ addListener: (f) => listeners[kind].add(f), removeListener: (f) => listeners[kind].delete(f) });
export const chrome = {
  storage: { local: {
    get: async (k) => ({ [k]: await store.get(k) }),
    set: async (o) => { for (const [k, v] of Object.entries(o)) await store.set(k, v); },
    remove: (k) => store.del(k),
  } },
  tabs: {
    get: (id) => call("tabs.get", id), query: (q) => call("tabs.query", q), update: (id, p) => call("tabs.update", id, p),
    create: (p) => call("tabs.create", p), remove: (id) => call("tabs.remove", id),
    onActivated: ev("tabs.onActivated"), onUpdated: ev("tabs.onUpdated"),
  },
  scripting: { executeScript: ({ target, func, args }) => call("exec", target.tabId, func.name, args || []) },
  runtime: {
    sendMessage: (m) => call("send", m),
    onMessage: ev("runtime.onMessage"),
    getManifest: () => ({ version: `${WEB_VERSION}${SHELL.shell ? ` (add-on ${SHELL.shell})` : ""}` }),
  },
};
