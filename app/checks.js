// Printing checks from the app (Tyler 12/29/2026: build it, leave it off for now). QuickBooks prints them until an owner switches this on.
// Voucher style paper: the check on top, two stubs under it. The bank line and the check number are already on the paper.
// Spots are in inches: x from the left edge (or the right end for amounts), y to the line the letters sit on.
// Measured 12/29/2026 from scans of checks QuickBooks printed on our Harland Clarke paper (21069-21078). The company, check number and bank line are already on the paper.
const SPOT = { date: [7.02, 1.03], amt: [6.97, 1.535], who: [1.205, 1.515], words: [0.525, 1.85], addr: [1.035, 2.19], memo: [0.905, 3.012],
  stub: [{ y: 0, x: -0.01, foot: 6.848 }, { y: 3.5, x: -0.022, foot: 6.83 }], s: { who: [0.86, 4.023], date: [6.02, 4.023], head: 4.197, row: 4.352, step: 0.158 } };
const usd = (n) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), us = (s) => s ? new Date(`${s}T12:00`).toLocaleDateString("en-US", { year: "numeric", month: "2-digit", day: "2-digit" }) : "";
const UP = 0.1176; // from the top of a 10 point line to where the letters sit
let pen = null; // a long name gets smaller so it is never cut off
const fit = (t, w) => { pen ??= Object.assign(document.createElement("canvas").getContext("2d"), { font: "100px Arial, Helvetica, sans-serif" }); return Math.max(6, Math.min(10, w * 72 * 0.985 / (pen.measureText(t).width / 100))); };
export function page(k, move = { x: 0, y: 0 }) {
  const div = (c) => { const n = document.createElement("div"); n.className = c; return n; }, p = div("ck-page"), m = div("ck-move"); m.style.transform = `translate(${move.x}in, ${move.y}in)`; p.append(m);
  const put = (x, y, t, o = {}) => { const n = div("ck-t"); n.textContent = t ?? ""; const pt = o.w && t && !o.cut ? fit(t, o.w) : 10; if (pt < 10) n.style.fontSize = `${pt}pt`; n.style.top = `${y - UP * pt / 10}in`; if (o.r) n.style.right = `${8.5 - x}in`; else n.style.left = `${x}in`; if (o.w) { n.style.width = `${o.w}in`; n.style.overflow = "hidden"; } m.append(n); };
  const S = SPOT, L = k.stub ?? [], MAX = 13, show = L.length > MAX ? L.slice(0, MAX - 1) : L, rest = L.slice(show.length), cents = (l) => l.reduce((a, r) => a + Math.round(r.amt * 100), 0) / 100;
  put(...S.date, us(k.dt)); put(...S.amt, `**${usd(k.amt)}`); put(...S.who, k.who, { w: 5.3 }); put(...S.words, k.words + "*".repeat(130), { w: 6.87, cut: 1 }); k.lines.slice(0, 5).forEach((t, i) => put(S.addr[0], S.addr[1] + i * 0.165, t, { w: 3.3 })); put(...S.memo, k.memo, { w: 4.1 });
  for (const o of S.stub) { const at = (x, y, t, q) => put(x + o.x, y + o.y, t, q), h = S.s.head;
    at(...S.s.who, k.who, { w: 5 }); at(...S.s.date, us(k.dt));
    at(0.53, h, "Date"); at(1.32, h, "Type"); at(1.735, h, "Reference"); at(4.42, h, "Original Amt.", { r: 1 }); at(5.57, h, "Balance Due", { r: 1 }); at(6.68, h, "Discount", { r: 1 }); at(7.8, h, "Payment", { r: 1 });
    const rows = [...show, ...(rest.length ? [{ no: `and ${rest.length} more`, amt: cents(rest) }] : [])];
    rows.forEach((r, i) => { const y = S.s.row + i * S.s.step; at(0.53, y, us(r.dt)); at(1.32, y, r.dt ? "Bill" : ""); at(1.735, y, String(r.no ?? ""), { w: r.dt ? 1.75 : 5 }); if (r.orig != null) at(4.42, y, usd(r.orig), { r: 1 }); if (r.dt) at(5.56, y, usd(r.amt), { r: 1 }); at(7.79, y, usd(r.amt), { r: 1 }); });
    at(6.625, S.s.row + rows.length * S.s.step + 0.015, "Check Amount", { r: 1 }); at(7.79, S.s.row + rows.length * S.s.step + 0.015, usd(k.amt), { r: 1 });
    at(0.51, o.foot, (k.bank ?? "").split(" - ")[0]); at(2, o.foot, k.memo, { w: 5 }); at(7.89, o.foot + 0.01, usd(k.amt), { r: 1 }); }
  return p;
}

// The check on screen, drawn like our paper (Tyler 12/29/2026: "actually look like the checks were printing"). Same spots as the printed one. What the paper says comes from the database, and the bank number line is never shown.
export function face(k, P = {}) {
  const div = (c, t) => { const n = document.createElement("div"); n.className = c; if (t != null) n.textContent = t; return n; }, box = div("cf"), sheet = div("cf-in"), edge = div("cf-edge"), S = SPOT;
  const put = (x, y, t, o = {}) => { if (!t) return; const n = div(`ck-t${o.c ? ` ${o.c}` : ""}`, t); let pt = o.pt ?? 10; if (o.w && !o.cut) pt = Math.min(pt, fit(t, o.w)); n.style.fontSize = `${pt}pt`; n.style.top = `${y - UP * pt / 10}in`; if (o.r) n.style.right = `${8.5 - x}in`; else if (o.mid) { n.style.left = `${x}in`; n.style.transform = "translateX(-50%)"; } else n.style.left = `${x}in`; if (o.w) { n.style.width = `${o.w}in`; n.style.overflow = "hidden"; } sheet.append(n); };
  const rule = (x, y, w, c = "") => { const n = div(`cf-rule ${c}`); Object.assign(n.style, { left: `${x}in`, top: `${y}in`, width: `${w}in` }); sheet.append(n); };
  sheet.append(edge);
  put(2.36, 0.66, P.co, { mid: 1, pt: 12, c: "b" }); (P.lines ?? []).forEach((t, i) => put(2.36, 0.795 + i * 0.125, t, { mid: 1, pt: 9 })); put(5.45, 0.41, P.bank, { mid: 1, c: "b" }); put(8, 0.47, k.no ? String(k.no) : "", { r: 1, pt: 14 });
  rule(6.9, 1.09, 1.27); put(0.25, 1.5, "PAY TO THE", { pt: 8.5 }); put(0.25, 1.61, "ORDER OF", { pt: 8.5 }); rule(0.85, 1.6, 5.78); put(6.75, 1.535, "$", { pt: 14 }); rule(0.25, 1.93, 7.38); put(7.7, 1.91, "DOLLARS", { pt: 8.5 }); put(0.3, 2.86, "MEMO", { pt: 8.5 }); rule(0.85, 3.05, 4.1); rule(5.12, 2.78, 3.02, "r"); put(5.12, 2.89, "AUTHORIZED SIGNATURE", { pt: 7, c: "r" });
  put(...S.date, us(k.dt)); if (k.amt != null) { put(S.amt[0], S.amt[1], `**${usd(k.amt)}`); put(S.words[0], S.words[1], k.words + "*".repeat(130), { w: 6.87, cut: 1 }); } put(...S.who, k.who, { w: 5.3 }); (k.lines ?? []).slice(0, 5).forEach((t, i) => put(S.addr[0], S.addr[1] + i * 0.145, t, { w: 3.3 })); put(...S.memo, k.memo, { w: 4 });
  if (k.stamp) sheet.append(div(`cf-stamp ${k.bad ? "bad" : ""}`, k.stamp));
  box.append(sheet); box.setAttribute("role", "img"); box.setAttribute("aria-label", `Check${k.no ? ` ${k.no}` : ""} to ${k.who ?? "nobody yet"}${k.amt != null ? ` for $${usd(k.amt)}` : ""}${k.stamp ? `, ${k.stamp}` : ""}`);
  new ResizeObserver(([e]) => { sheet.style.transform = `scale(${e.contentRect.width / 816})`; }).observe(box); return box;
}

export default ({ el, fill, rpc, toast, money2, btn, sure, soft, words, addr, aDay }) => {
  let d = null, box = null, off = new Set(), start = {}, open = false;
  const paper = el("div", { id: "ckPaper" }); document.body.append(paper);
  const sheet = (k, bank) => page({ ...k, words: words(k.amt), lines: addr(k.addr) ?? [k.who], bank }, d);
  const send = async (pages) => { fill(paper, ...pages); document.body.classList.add("printing-ck"); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); try { print(); } finally { setTimeout(() => { document.body.classList.remove("printing-ck"); }, 500); } };
  const call = async (p) => { d = await rpc("acct_checks", { p }); draw(); };

  function after(bank, L, first) { // paper came out: which ones are good?
    const ok = new Map(L.map((k) => [k.id, true])), dlg = el("dialog", { className: "page ck-box" });
    const save = async () => { let n = first, good = 0; try { for (const k of L) { d = await rpc("acct_checks", { p: ok.get(k.id) ? { do: "printed", start: n, ids: [k.id] } : { do: "spoiled", bank, no: n, why: "Didn't print right" } }); n++; if (ok.get(k.id)) good++; } toast(`${good} check${good === 1 ? "" : "s"} saved. ${good === 1 ? "It goes" : "They go"} into QuickBooks next.`); } catch (e) { toast(`${e.message} Stopped at check ${n}.`); } dlg.close(); delete start[bank]; await call({}); };
    dlg.append(el("h2", { textContent: "Did they print right?" }), soft("Untick any that came out wrong. Tear those up. That number is marked ruined and the check waits here to print again."), ...L.map((k, i) => el("label", { className: "owe-row tap" }, el("input", { type: "checkbox", checked: true, onchange: (e) => ok.set(k.id, e.target.checked) }), el("span", { className: "body" }, el("b", { textContent: `Check ${first + i}` }), el("span", { className: "soft small", textContent: k.who })), el("b", { textContent: money2(k.amt) }))),
      el("div", { className: "row" }, btn("Save these", save, "btn ok"), btn("Nothing printed", async () => dlg.close())));
    dlg.addEventListener("close", () => dlg.remove()); document.body.append(dlg); dlg.showModal();
  }
  function pile(b) {
    const L = d.checks.filter((k) => k.bank === b.id); if (!L.length) return null; const go = () => L.filter((k) => !k.stop && !off.has(k.id));
    const no = el("input", { inputMode: "numeric", value: start[b.id] ?? b.next ?? "", ariaLabel: "First check number", oninput: () => { start[b.id] = no.value; } }), tot = el("span", { className: "soft" });
    const count = () => { const G = go(); tot.textContent = `${G.length} check${G.length === 1 ? "" : "s"}, ${money2(G.reduce((s, k) => s + Math.round(k.amt * 100), 0) / 100)}`; }; count();
    return el("div", { className: "card ck-box" }, el("h3", { textContent: b.n }), ...L.map((k) => el("label", { className: "owe-row tap" }, el("input", { type: "checkbox", checked: !k.stop && !off.has(k.id), disabled: !!k.stop, onchange: (e) => { e.target.checked ? off.delete(k.id) : off.add(k.id); count(); } }), el("span", { className: "body" }, el("b", { textContent: k.who }), el("span", { className: "soft small", textContent: `${aDay(k.dt)}${k.memo ? ` · ${k.memo}` : ""}` }), k.stop ? el("span", { className: "neg small", textContent: k.stop }) : null), el("b", { textContent: money2(k.amt) }))),
      el("div", { className: "row" }, el("label", {}, "First check number", no), tot, btn("Print these", async () => { const G = go(), n = Number(no.value); if (!G.length) return toast("Tick at least one check."); if (!Number.isInteger(n) || n < 1) return toast("Type the number on the first check in the printer."); await send(G.map((k) => sheet(k, b.n))); after(b.id, G, n); }, "btn ok")), soft("Look at the number on the top check in the printer. It has to match. Take leftover check paper out of the printer when you're done."));
  }
  function draw() {
    if (!box?.isConnected) return; const x = el("input", { type: "number", step: "0.05", value: d.x, ariaLabel: "Move right" }), y = el("input", { type: "number", step: "0.05", value: d.y, ariaLabel: "Move down" });
    const T = { who: "TEST - NOT A CHECK", addr: { Addr1: "TEST - NOT A CHECK", Addr2: "123 Practice Street", City: "Oklahoma City", State: "OK", PostalCode: "73100" }, dt: new Date().toLocaleDateString("en-CA"), amt: 1234.56, memo: "Test page", stub: [{ dt: new Date().toLocaleDateString("en-CA"), no: "TEST-1", orig: 1000, amt: 1000 }, { dt: new Date().toLocaleDateString("en-CA"), no: "TEST-2", orig: 234.56, amt: 234.56 }] };
    const set = el("details", { className: "card ck-box", open, ontoggle: (e) => { open = e.target.open; } }, el("summary", {}, el("b", { textContent: "Print checks from this app" }), el("span", { className: `small ${d.on ? "pos" : "soft"}`, textContent: d.on ? "  On" : "  Off. QuickBooks prints them." })),
      soft("Everything is set to land where QuickBooks prints it. Before switching this on, print a test page on plain paper with the check printer, at 100% size, and hold it up to the light against a blank check. If it is off, move it and print it again."),
      el("div", { className: "row" }, btn("Print a test page", async () => send([sheet(T, "Test Bank")])), el("label", {}, "Move right (inches)", x), el("label", {}, "Move down (inches)", y), btn("Save the move", async () => { await call({ do: "nudge", x: x.value || 0, y: y.value || 0 }); toast("Saved. Print another test page."); })),
      el("div", { className: "row" }, d.on ? sure("Switch it off", "Yes, let QuickBooks print them", () => call({ do: "switch", on: false }), "btn ghost") : sure("Switch it on", "Yes, print checks here", () => call({ do: "switch", on: true }), "btn ghost")));
    fill(box, ...(d.on ? d.banks.map(pile) : []).filter(Boolean), set);
  }
  return async (into) => { box = into; try { d = await rpc("acct_checks", { p: {} }); draw(); } catch (e) { fill(box, soft(e.message)); } };
};
