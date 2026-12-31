// One search box for everything (12/30/2026). The database only sends back what this person may see.
export default ({ $, el, fill, rpc, go, screens }) => {
  let run = 0, t = 0, at = -1; const box = $("findBox"), out = $("findOut"), dlg = $("findDlg"), seen = new Map();
  const soft = (s) => el("div", { className: "soft small", textContent: s });
  const recent = () => { try { return JSON.parse(localStorage.getItem("reidFinds") || "[]"); } catch (_) { return []; } };
  const keep = (q) => { try { localStorage.setItem("reidFinds", JSON.stringify([q, ...recent().filter((x) => x !== q)].slice(0, 6))); } catch (_) {} };
  const close = () => dlg.close();
  function rows() { return [...out.querySelectorAll(".fd-row")]; }
  function mark(n) { const r = rows(); if (!r.length) return; at = (n + r.length) % r.length; r.forEach((x, i) => x.classList.toggle("on", i === at)); r[at].scrollIntoView({ block: "nearest" }); }
  const row = (name, sub, act, tel) => el("div", { className: "fd-line" }, el("button", { type: "button", className: "fd-row", onclick: () => { keep(box.value.trim()); close(); act(); } }, el("b", { textContent: name }), sub ? el("span", { className: "soft small", textContent: sub }) : null), tel ? el("a", { className: "chip", href: `tel:${tel.replace(/[^\d+]/g, "")}`, textContent: "Call" }) : null);
  const group = (name, R) => el("section", { className: "fd-sec" }, el("h3", { textContent: name }), ...R);
  function start() { const R = recent(); at = -1; fill(out, R.length ? group("Looked for lately", R.map((q) => el("div", { className: "fd-line" }, el("button", { type: "button", className: "fd-row", onclick: () => { box.value = q; look(); } }, el("b", { textContent: q }))))) : soft("Type a job, a part, a person's name, an order number, anything. You'll see whatever you're allowed to see.")); }
  async function look() {
    const q = box.value.trim(), me = ++run; if (q.length < 2) return start();
    const w = q.toLowerCase().split(/\s+/), S = screens().filter((s) => w.every((x) => `${s.name} ${s.about}`.toLowerCase().includes(x))).slice(0, 4);
    const draw = (D, note) => { at = -1; fill(out, S.length ? group("Screens", S.map((s) => row(s.name, s.about, s.open))) : null, ...(D ?? []).map((g) => group(g.n, g.rows.map((r) => row(r.t, r.s, () => go(g.k, r), r.tel)))), note ? soft(note) : null); };
    const k = q.toLowerCase(); if (seen.has(k)) return draw(seen.get(k), seen.get(k).length || S.length ? "" : `Nothing by "${q}".`);
    if (!out.querySelector(".fd-row")) fill(out, soft("Looking…"));
    try { const D = await rpc("find_all", { p_q: q }); if (me !== run) return; seen.set(k, D); if (seen.size > 40) seen.delete(seen.keys().next().value); draw(D, D.length || S.length ? "" : `Nothing by "${q}". Try fewer letters, or a number.`); } catch (e) { if (me === run) draw([], e.message); }
  }
  box.oninput = () => { clearTimeout(t); t = setTimeout(look, 250); };
  box.onkeydown = (e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark(at + (e.key === "ArrowDown" ? 1 : -1)); } else if (e.key === "Enter") { e.preventDefault(); const r = rows(); (r[at] ?? r[0])?.click(); } };
  $("findX").onclick = close; dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
  return { open(q = "") { seen.clear(); box.value = q; if (!dlg.open) dlg.showModal(); box.focus(); q ? look() : start(); } };
};
