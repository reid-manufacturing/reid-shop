// The app keeps itself up to date (Tyler 1/1/2027: "make it where our app updates itself, without having to exit out and reload it").
// Once a minute, and whenever you come back to it, it asks the website which version is live. A newer one loads by itself at a quiet moment:
// when you tap something on the menu, when the app has sat in the background for 2 minutes, or when nobody has touched it for 5.
// Then you're back on the same page at the same spot. It never does it while you have something typed, a window open, or work going on.
const KEY = "reidBack", MIN = 6e4, ms = window.__freshMs ?? { look: MIN, away: 2 * MIN, idle: 5 * MIN, picks: 10 * MIN, say: 10 * MIN };
export const newer = (a, b) => a.slice(0, 8) !== b.slice(0, 8) ? a.slice(0, 8) > b.slice(0, 8) : a.length !== b.length ? a.length > b.length : a > b;
const mem = { get: () => { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } }, set: (v) => { try { sessionStorage.setItem(KEY, JSON.stringify(v)); return true; } catch { return false; } } };
// Where they were before the update. Used once, right after it.
export const back = () => { const b = mem.get(); if (!b?.tab || Date.now() - b.at > 2 * MIN) return null; mem.set({ tried: b.tried, at: b.at }); return b; };

export default ({ build, toast, place, busy }) => {
  let want = null, since = 0, going = false, touched = Date.now(), hid = document.hidden ? Date.now() : 0; const typed = new Map();
  for (const k of ["pointerdown", "keydown", "wheel", "touchmove"]) addEventListener(k, () => (touched = Date.now()), { passive: true, capture: true });
  for (const k of ["input", "change"]) addEventListener(k, (e) => { if (e.target?.matches?.("input,textarea,select,[contenteditable]")) typed.set(e.target, Date.now()); }, true);
  // Words somebody typed are never thrown away. A search, a tick, a picked choice or a window that was closed counts for 10 minutes.
  const light = (n) => !!n.closest("dialog:not([open])") || n.matches("select,[type=search],[type=checkbox],[type=radio],[type=range]") || /search|filter|find/i.test(`${n.id} ${n.placeholder ?? ""}`);
  const writing = () => { for (const [n, t] of typed) { if (!n.isConnected || (light(n) ? Date.now() - t > ms.picks : !String(n.value ?? n.textContent ?? "").trim())) typed.delete(n); } return typed.size > 0 || [...document.querySelectorAll("textarea")].some((t) => t.checkVisibility?.() && t.value.trim() && t.value !== t.defaultValue); };
  const open = () => [...document.querySelectorAll("dialog[open]")];
  const free = () => { const p = place(), d = open(); return !going && !writing() && !busy() && !document.querySelector("#bdWall,.fl-tv") && !document.fullscreenElement && (!d.length || (d.length === 1 && !!p.hash)); };
  async function look() {
    try { const t = await (await fetch(`index.html?x=${Date.now()}`, { cache: "no-store" })).text(), v = t.match(/name="build" content="(\w+)"/)?.[1]; if (v && newer(v, build) && v !== want) { want = v; since ||= Date.now(); fetch(`app.js?v=${v}`).catch(() => {}); } } catch { /* no internet: next minute */ }
  }
  // Only once the plain address serves the new version too; otherwise the reload would bring the old one back.
  async function go(to = {}) {
    if (going) return; going = true;
    try { const m = mem.get(); if (m?.tried === want && Date.now() - m.at < 10 * MIN) return;
      const t = await (await fetch(location.pathname, { cache: "reload" })).text(); if (t.match(/name="build" content="(\w+)"/)?.[1] !== want) return;
      if (!to.tab) { going = false; if (!free()) return; going = true; }
      if (!mem.set({ ...place(), y: scrollY, ...to, tried: want, at: Date.now() })) return; if (!to.tab) { const h = place().hash; if (h) history.replaceState(null, "", location.pathname + h); }
      location.reload(); return await new Promise(() => {});
    } catch { /* try again in a minute */ } finally { going = false; }
  }
  // Tapping the menu leaves the page anyway, so that's the best time.
  document.getElementById("tabs")?.addEventListener("click", (e) => { const b = e.target.closest?.("button[data-tab]"); if (!b || b.dataset.list || !want || !free() || open().length) return; const m = mem.get(); if (m?.tried === want) return;
    e.stopPropagation(); e.preventDefault(); const plain = () => b.click(), to = { tab: b.dataset.tab, cat: null, y: 0, hash: "" }; Promise.race([go(to), new Promise((r) => setTimeout(r, 2500))]).then(() => { want = null; plain(); }); }, true);
  function bar() {
    let n = document.getElementById("freshBar"); if (!want || Date.now() - since < ms.say || document.hidden) { n?.remove(); return; } if (n) return;
    n = document.createElement("div"); n.id = "freshBar"; n.setAttribute("role", "status"); const b = document.createElement("button"); b.type = "button"; b.className = "btn ok"; b.textContent = "Update now";
    b.onclick = async () => { if (writing()) return toast("Save or clear what you typed first, so it isn't lost."); if (!free()) return toast("Close the open window first."); b.disabled = true; sessionStorage.removeItem(KEY); await go(); b.disabled = false; toast("Not ready yet. It will try again by itself."); };
    n.append("A new version is ready. ", b); document.body.append(n);
  }
  const quiet = () => (document.hidden ? Date.now() - hid > ms.away : Date.now() - touched > ms.idle);
  const turn = async () => { await look(); if (want && quiet() && free()) await go(); bar(); };
  document.addEventListener("visibilitychange", async () => { if (document.hidden) { hid = Date.now(); return; } const gone = Date.now() - hid; await look(); if (want && gone > ms.away && Date.now() - touched > 1000 && free()) await go(); bar(); });
  setInterval(turn, ms.look); look();
  return { turn };
};
