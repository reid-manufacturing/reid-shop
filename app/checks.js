// Printing checks from the app (Tyler 12/29/2026: build it, leave it off for now). QuickBooks prints them until an owner switches this on.
// Voucher style paper: the check on top, two stubs under it. The bank line and the check number are already on the paper.
export default ({ el, fill, rpc, toast, money2, btn, sure, soft, words, addr, aDay }) => {
  let d = null, box = null, off = new Set(), start = {}, open = false;
  const paper = el("div", { id: "ckPaper" }); document.body.append(paper);
  const usd = (n) => Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), us = (s) => s ? new Date(`${s}T12:00`).toLocaleDateString("en-US") : "";
  const at = (x, y, t, cls = "") => { const n = el("div", { className: `ck-t ${cls}`, textContent: t }); n.style.left = `${x}in`; n.style.top = `${y}in`; return n; };
  const ROWS = 12;
  function sheet(k, no) {
    const p = el("div", { className: "ck-page" }), move = el("div", { className: "ck-move" }); move.style.transform = `translate(${d.x}in, ${d.y}in)`; p.append(move);
    const A = addr(k.addr) ?? [k.who], w = words(k.amt);
    move.append(at(6.95, 0.62, us(k.dt)), at(0.95, 1.13, k.who), at(6.95, 1.13, `**${usd(k.amt)}`), at(0.4, 1.47, `${w} ${"*".repeat(Math.max(0, 88 - w.length))}`, "ck-words"), at(0.95, 1.85, A.join("\n"), "ck-addr"), at(0.7, 2.75, (k.memo ?? "").slice(0, 60)));
    const L = k.stub ?? [], show = L.length > ROWS ? L.slice(0, ROWS - 1) : L, rest = L.slice(show.length);
    for (const y of [3.5, 7]) { move.append(at(0.4, y + 0.2, `${k.who}`, "ck-b"), at(5.4, y + 0.2, us(k.dt)), at(6.6, y + 0.2, no ? `Check ${no}` : "", "ck-b"));
      [...show, ...(rest.length ? [{ no: `and ${rest.length} more`, amt: rest.reduce((s, r) => s + Math.round(r.amt * 100), 0) / 100 }] : [])].forEach((r, i) => move.append(at(0.4, y + 0.5 + i * 0.19, us(r.dt)), at(1.5, y + 0.5 + i * 0.19, String(r.no ?? "").slice(0, 52)), at(6.1, y + 0.5 + i * 0.19, usd(r.amt), "ck-r")));
      move.append(at(0.4, y + 3, "Reid Manufacturing LLC"), at(6.1, y + 3, usd(k.amt), "ck-r ck-b")); }
    return p;
  }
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
      el("div", { className: "row" }, el("label", {}, "First check number", no), tot, btn("Print these", async () => { const G = go(), n = Number(no.value); if (!G.length) return toast("Tick at least one check."); if (!Number.isInteger(n) || n < 1) return toast("Type the number on the first check in the printer."); await send(G.map((k, i) => sheet(k, n + i))); after(b.id, G, n); }, "btn ok")), soft("Look at the number on the top check in the printer. It has to match. Take leftover check paper out of the printer when you're done."));
  }
  function draw() {
    if (!box?.isConnected) return; const x = el("input", { type: "number", step: "0.05", value: d.x, ariaLabel: "Move right" }), y = el("input", { type: "number", step: "0.05", value: d.y, ariaLabel: "Move down" });
    const T = { who: "TEST - NOT A CHECK", addr: { Addr1: "TEST - NOT A CHECK", Addr2: "123 Practice Street", City: "Oklahoma City", State: "OK", PostalCode: "73100" }, dt: new Date().toLocaleDateString("en-CA"), amt: 1234.56, memo: "Test page", stub: [{ dt: new Date().toLocaleDateString("en-CA"), no: "TEST-1", amt: 1000 }, { dt: null, no: "TEST-2", amt: 234.56 }] };
    const set = el("details", { className: "card ck-box", open, ontoggle: (e) => { open = e.target.open; } }, el("summary", {}, el("b", { textContent: "Print checks from this app" }), el("span", { className: `small ${d.on ? "pos" : "soft"}`, textContent: d.on ? "  On" : "  Off. QuickBooks prints them." })),
      soft("Before switching this on, print a test page on plain paper and hold it up to the light against one of our blank checks. If the words are off, move them and print it again."),
      el("div", { className: "row" }, btn("Print a test page", async () => send([sheet(T, "00000")])), el("label", {}, "Move right (inches)", x), el("label", {}, "Move down (inches)", y), btn("Save the move", async () => { await call({ do: "nudge", x: x.value || 0, y: y.value || 0 }); toast("Saved. Print another test page."); })),
      el("div", { className: "row" }, d.on ? sure("Switch it off", "Yes, let QuickBooks print them", () => call({ do: "switch", on: false }), "btn ghost") : sure("Switch it on", "Yes, print checks here", () => call({ do: "switch", on: true }), "btn ghost")));
    fill(box, ...(d.on ? d.banks.map(pile) : []).filter(Boolean), set);
  }
  return async (into) => { box = into; try { d = await rpc("acct_checks", { p: {} }); draw(); } catch (e) { fill(box, soft(e.message)); } };
};
