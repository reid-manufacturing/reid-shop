// The money on one job, on the job's own page (Tyler 12/29/2026: "integrate accounting and ERP into one").
// What it's worth, what we billed, what it cost, and every invoice, bill and order behind the numbers. Dollars only come back for people who can see money.
export default ({ $, el, fill, rpc, toast, money, money2, day, openTxn, panel, goTab, openEntry, canBuy, planNext }) => {
  let run = 0;
  const go = (t, run, cls = "btn") => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = async () => { b.disabled = true; try { await run(); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const row = (x, title, sub, amt, tag, bad) => el(x.k ? "button" : "div", { className: `owe-row jb-row${x.k ? " tap" : ""}`, onclick: x.k ? () => openTxn(x.k) : null }, el("span", { className: "body" }, title, el("span", { className: "soft small", textContent: sub.filter(Boolean).join(" · ") })), el("span", { className: "amt" }, el("b", { textContent: amt }), tag ? el("span", { className: `small ${bad ? "neg" : "soft"}`, textContent: tag }) : null));

  // Opens the invoice form with this job already filled in. Nothing is saved until the person taps Save there.
  async function bill(id) {
    if (await planNext(id)) return;
    const s = await rpc("job_bill_start", { p_job: id });
    for (const d of document.querySelectorAll("dialog[open]")) d.close();
    await openEntry("invoice", null, s);
    if (s.data?.lines?.some((l) => /^Change order \d+:/.test(l.desc))) toast("Approved change orders are on here too.");
    if (!s.customer) toast("Pick the customer. We don't know which QuickBooks customer this job is yet.");
  }

  const GOT = { all: "Received", some: "Some received", none: "Not here yet" };
  const orders = (d) => d.pos.length ? d.pos.map((p) => row({}, el("b", { textContent: p.no }), [p.who, day(p.dt), p.got !== "all" && p.due ? `due ${day(p.due)}` : null], p.total == null ? "" : money2(p.total), p.late ? "Late" : GOT[p.got], p.late)) : [el("p", { className: "soft small", textContent: "Nothing ordered for this job yet." })];

  async function draw(id, old) {
    const me = ++run, box = $("jMoney"); if (box.dataset.job !== id) { fill(box); box.dataset.job = id; }
    let d; try { d = await rpc("job_books", { p_job: id }); } catch { if (me === run) fill(box, old ? panel(old) : null); return; } // until the database has it, the old box still works
    if (me !== run) return;
    fill($("jPos"), ...orders(d));
    const acts = el("div", { className: "row jb-acts" }, d.money && d.enter ? go("Bill this", () => bill(id)) : null, canBuy() ? go("Order something", () => { $("jobDlg").close(); return goTab("buying"); }, "btn ghost") : null);
    if (!d.money) return fill(box, acts.childNodes.length ? acts : null);
    const list = (key, name, rows) => rows.length ? el("details", { className: "card owe jb-list", open: rows.length <= 4 }, el("summary", {}, el("b", { className: "body", textContent: `${name} (${rows.length})` })), ...rows) : null;
    const inv = list("inv", "Invoices", [...d.waiting.map((x) => row({}, `Invoice ${x.no}`, [day(x.dt), "Entered here"], money2(x.total), x.st === "problem" ? "Needs a look" : x.st === "draft" ? "Only here so far" : "Going into QuickBooks", x.st === "problem")), ...d.invoices.map((x) => row(x, `Invoice ${x.no ?? "(no number)"}`, [day(x.dt), x.open > 0 && x.due ? `due ${day(x.due)}` : null], money2(x.total), x.open > 0 ? (x.open < x.total ? `${money2(x.open)} still owed` : x.late ? "Past due" : "Not paid yet") : "Paid", x.late))]);
    const bil = list("bil", "Bills from vendors", d.bills.map((x) => row(x, x.who ?? "Vendor", [`Bill ${x.no ?? "(no number)"}`, day(x.dt), x.po, x.share !== x.total ? `this job's part of ${money2(x.total)}` : null], money2(x.share), x.open > 0 ? "We still owe it" : "Paid")));
    const spots = { inv, bil, pos: $("jPos").previousElementSibling }, cell = (k, v, to, cls = "", sub = "") => { const at = spots[to], b = el(at ? "button" : "div", { className: `jb-n ${cls}` }, el("span", { className: "soft small", textContent: k }), el("b", { textContent: v }), sub ? el("span", { className: "small", textContent: sub }) : null); if (at) { b.type = "button"; b.onclick = () => { if ("open" in at) at.open = true; at.scrollIntoView({ block: "center", behavior: "smooth" }); }; } return b; };
    const strip = el("div", { className: "card jb-strip" },
      el("div", { className: "jb-side" }, el("h3", { textContent: "Money in" }), el("div", { className: "jb-ns" }, cell("Order total", d.total == null ? "Not set" : money2(d.total)), cell("Billed", money2(d.billed), "inv", "", d.over >= 1 ? `${money2(d.over)} over the order` : ""), cell("Paid", money2(d.paid), "inv"), cell("Still to bill", d.left == null ? "–" : money2(d.left), null, d.left >= 1 ? "want" : ""))),
      el("div", { className: "jb-side" }, el("h3", { textContent: "Money out" }), el("div", { className: "jb-ns" }, cell("We ordered", money2(d.bought), "pos"), cell("Vendors billed us", money2(d.bills_total), "bil"), cell("Cost so far", money2(d.cost), null, "", "materials and labor"))));
    const maybe = d.maybe.length ? el("div", { className: "card jb-maybe" }, el("b", { textContent: d.maybe.length === 1 ? "Does this go with this job?" : "Do these go with this job?" }), ...d.maybe.map((x) => { const say = (yes) => async () => { await rpc("job_link_set", { p_id: x.id, p_yes: yes }); toast(yes ? "Okay, it's on this job." : "Okay, it's off this job."); await draw(id, old); };
      const name = x.kind === "customer" ? `${x.who} in QuickBooks` : x.kind === "bill" ? `${x.who ?? "Vendor"} bill ${x.no ?? ""}` : `Invoice ${x.no ?? ""}`;
      return el("div", { className: "owe-row jb-ask" }, el("span", { className: "body" }, x.k ? el("button", { type: "button", className: "link jb-open", textContent: name, onclick: () => openTxn(x.k) }) : name, el("span", { className: "soft small", textContent: [x.total != null ? money2(x.total) : null, x.share != null && x.share !== x.total ? `about ${money2(x.share)} is this job's` : null, x.dt ? day(x.dt) : null, x.how].filter(Boolean).join(" · ") })), d.enter ? el("span", { className: "chips" }, go("Yes", say(true), "chip"), go("No", say(false), "chip")) : null); })) : null;
    fill(box, strip, acts, maybe, inv, bil, el("details", { className: "jb-more" }, el("summary", { className: "small", textContent: "More about cost and profit" }), panel({ ...old, ...d.panel })));
  }
  return { draw, bill };
};
