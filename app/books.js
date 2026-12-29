// Accounting home and reports (Tyler 12/29/2026): laid out the way people know from QuickBooks. Menus on top, shortcuts on the side, work steps in the middle.
// Everything here only reads. Screens we haven't built yet say so and send people to QuickBooks.
export default ({ $, el, fill, rpc, toast, money2, aFresh, aSection, goTab, acct, links }) => {
  const NS = "http://www.w3.org/2000/svg", c = (n) => Math.round(Number(n ?? 0) * 100), amt = (n) => n < 0 ? `-${money2(-n / 100)}` : money2(n / 100), plain = (n) => amt(n).replace("$", "");
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`, long = (s) => new Date(`${s}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const icon = (d) => { const s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); s.append(p); return s; };
  const can = (t) => { const b = document.querySelector(`#tabs [data-tab="${t}"]`); return !!b && !b.hidden; }, books = () => can("ledger"), dollars = () => can("owed");
  const I = { po: "M3 4h2.500l2.500 11h10l2-8H6.500M9.500 20h.01M17 20h.01", truck: "M2 7h11v9H2zM13 10h4l4 3.500V16h-8M6 19h.01M17 19h.01", bill: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6", pay: "M3 7h18v10H3zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z", so: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5", inv: "M6 3h12v18H6zM9 8h6M9 12h6M9 16h3", recv: "M12 3v11M8 10l4 4 4-4M4 16v4h16v-4", stmt: "M4 6h16v12H4zM4 7l8 6 8-6", dep: "M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18", chk: "M3 7h18v10H3zM6 14h6M15 14h3M6 10h4", print: "M6 9V4h12v5M6 17H3V9h18v8h-3M7 14h10v6H7z", reg: "M5 3h14v18H5zM9 3v18M12 8h4M12 12h4", rec: "M4 12l5 5L20 6", acc: "M4 6h16M4 12h16M4 18h16", item: "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8", cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", cab: "M5 3h14v18H5zM5 9h14M5 15h14M10 6h4M10 12h4M10 18h4", rep: "M4 20V4M4 20h16M8 16l4-5 3 3 5-7", home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z", ask: "M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" };

  // Where each thing goes. "tab" is a page we have. No tab: still done in QuickBooks.
  const later = (n) => toast(`${n} isn't built here yet. Keep doing it in QuickBooks for now.`);
  const ledger = () => acct().then((a) => a.showLedger(null));
  const go = (x) => x.run ? x.run() : x.rep ? openReport(x.rep) : !x.tab ? later(x.n) : !can(x.tab) ? toast(`${x.n} isn't turned on for you. You can ask for it on the Permissions page.`) : goTab(x.tab);
  const T = (n, tab, i) => ({ n, tab, i }), R = (n, rep) => ({ n, rep, i: "rep" });
  const FLOW = [
    ["Vendors", "v", [T("Purchase orders", "buying", "po"), T("Receive inventory", "receiving", "truck"), T("Enter bills", null, "bill"), T("Pay bills", "pay", "pay")], true],
    ["Customers", "c", [T("Sales orders", null, "so"), T("Create invoices", null, "inv"), T("Receive payments", null, "recv"), T("Statements", null, "stmt")], true],
    ["Banking", "b", [T("Record deposits", null, "dep"), T("Write checks", null, "chk"), T("Print checks", "checks", "print"), { n: "Check register", run: ledger, i: "reg", need: books }, T("Reconcile", null, "rec")]],
    ["Company", "o", [{ n: "Chart of accounts", run: ledger, i: "acc", need: books }, T("Items and services", "inventory", "item"), T("Calendar", "cal", "cal"), T("File cabinet", "cabinet", "cab")]]];
  const REPORTS = { pl: ["Profit and loss", "What came in, what it cost, and what was left", books], bs: ["Balance sheet", "What the company has and what it owes on one day", books], tb: ["Trial balance", "Every account on one page, both sides adding up", books], ar: ["Who owes us", "Customers' open balances by how late they are (A/R aging)", dollars], ap: ["Who we owe", "Vendors' open balances by how late they are (A/P aging)", dollars] };
  const MENUS = () => [
    ["Lists", [{ n: "Chart of accounts", run: ledger, need: books }, T("Items and services", "inventory"), T("Hardware lookup", "hardware")]],
    ["Company", [T("Cash flow", "cash"), T("Profit charts", "profit"), T("Double-check", "dcheck"), T("Job money", "money"), T("Commission", "comm"), T("Calendar", "cal"), T("File cabinet", "cabinet")]],
    ["Customers", [T("Owed to us", "owed"), R("Who owes us, by how late", "ar"), T("Sales orders", null), T("Create invoices", null), T("Receive payments", null), T("Statements", null)]],
    ["Vendors", [T("Bills to pay", "bills"), T("Pay bills", "pay"), R("Who we owe, by how late", "ap"), T("Purchase orders", "buying"), T("Receive inventory", "receiving"), T("Enter bills", null)]],
    ["Banking", [T("Bank and card feeds", "bank"), { n: "Check register", run: ledger, need: books }, T("Print checks", "checks"), T("Record deposits", null), T("Write checks", null), T("Reconcile", null)]],
    ["Reports", [...Object.entries(REPORTS).map(([k, r]) => R(r[0], k)), { n: "General ledger", run: ledger, need: books }]]];
  const allowed = (x) => x.need ? x.need() : x.rep ? REPORTS[x.rep][2]() : !x.tab || can(x.tab);

  let openMenu = null;
  const shut = () => { openMenu?.classList.remove("open"); openMenu?.querySelector("button").setAttribute("aria-expanded", "false"); openMenu = null; };
  document.addEventListener("click", (e) => { if (openMenu && !openMenu.contains(e.target)) shut(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && openMenu) { const b = openMenu.querySelector("button"); shut(); b.focus(); } });
  function bar() {
    const q = el("input", { type: "search", placeholder: "Name, number or amount", ariaLabel: "Find in the books" });
    const find = el("form", { className: "bk-find", onsubmit: (e) => { e.preventDefault(); if (q.value.trim()) acct().then((a) => a.findLedger(q.value.trim())); } }, q, el("button", { className: "chip", textContent: "Find" }));
    return el("div", { className: "bk-bar" }, ...MENUS().map(([n, L]) => { const S = L.filter(allowed); if (!S.length) return null;
      const w = el("div", { className: "bk-menu" }), b = el("button", { textContent: n, ariaExpanded: "false", onclick: () => { const was = openMenu === w; shut(); if (!was) { openMenu = w; w.classList.add("open"); b.setAttribute("aria-expanded", "true"); } } });
      w.append(b, el("div", { className: "bk-drop" }, ...S.map((x) => el("button", { onclick: () => { shut(); go(x); } }, el("span", { textContent: x.n }), x.tab || x.rep || x.run ? null : el("span", { className: "soft small", textContent: "in QuickBooks" }))))); return w; }), books() ? find : null);
  }
  const side = (on) => el("nav", { className: "bk-side", ariaLabel: "Accounting shortcuts" }, ...[["Home", "home", { tab: "books" }], ["Customers", "so", { n: "Owed to us", tab: "owed" }], ["Vendors", "bill", { n: "Bills to pay", tab: "bills" }], ["Bank feeds", "dep", { n: "Bank feeds", tab: "bank" }], ["Reports", "rep", { tab: "reports", run: () => { rep = null; goTab("reports"); } }], ["Accounts", "acc", { run: ledger, need: books }], ["Ask Claude", "ask", { run: () => $("cbOpen").click() }]].filter(([, , x]) => allowed(x)).map(([n, i, x]) => el("button", { className: n === on ? "on" : "", onclick: () => go(x) }, icon(I[i]), el("span", { textContent: n }))));

  // ---------- Home ----------
  const closed = (id) => books() || dollars() ? false : (fill($(id), el("h2", { textContent: "Accounting" }), el("p", { textContent: "This isn't turned on for you. You can ask for it on the Permissions page." }), el("button", { className: "btn", textContent: "Ask for it", onclick: () => goTab("perms") })), true);
  async function loadHome() {
    if (closed("books")) return;
    const bal = el("aside", { className: "bk-bal" }), L = links();
    fill($("books"), el("h2", { textContent: "Accounting" }), bar(), el("div", { className: "bk-body" }, side("Home"), el("div", { className: "bk-flow" }, ...FLOW.map(([n, k, S, arrows]) => el("section", { className: `bk-lane k-${k}` }, el("h3", { textContent: n }), el("div", { className: `bk-steps${arrows ? " go" : ""}` }, ...S.filter((x) => !x.need || x.need()).map((x) => { const ready = x.run || x.tab; return el("button", { className: `bk-step${ready ? "" : " later"}`, onclick: () => go(x) }, el("span", { className: "bk-ico" }, icon(I[x.i])), el("b", { textContent: x.n }), ready ? null : el("span", { className: "soft small", textContent: "in QuickBooks" })); })))),
      L.length ? el("div", { className: "chips" }, el("span", { className: "soft small", textContent: "More things we use" }), ...L.map((x) => el("a", { className: "chip", href: x.u, target: "_blank", rel: "noopener", textContent: x.n, title: x.w ?? "" }))) : null), bal));
    const [a, ar, ap] = await Promise.all([books() ? rpc("acct_accounts").catch(() => null) : null, dollars() ? rpc("acct_aging", { p_side: "customers" }).catch(() => null) : null, dollars() ? rpc("acct_aging", { p_side: "vendors" }).catch(() => null) : null]);
    const line = (n, v, run, bad) => el("button", { onclick: run }, el("span", { textContent: n }), el("b", { className: bad ? "neg" : "", textContent: amt(v) }));
    const acc = (t, h) => { const S = (a?.rows ?? []).filter((x) => x.t === t && c(x.bal)); return S.length ? [el("h4", { textContent: h }), ...S.map((x) => line(x.n, c(x.bal), () => acct().then((m) => m.showLedger(x.id)), t === "Bank" && c(x.bal) < 0))] : []; };
    fill(bal, ...(ar || ap ? [el("h4", { textContent: "Right now" }), ar && line("Customers owe us", c(ar.ledger), () => openReport("ar")), ap && line("We owe vendors", c(ap.ledger), () => openReport("ap"))] : []), ...acc("Bank", "Bank accounts, in the books"), ...acc("CreditCard", "Credit cards"), a || ar || ap ? aFresh((a ?? ar ?? ap).as_of) : null);
  }

  // ---------- Reports ----------
  const now = new Date(), y = now.getFullYear(), m = now.getMonth(), D = (a, b, d) => iso(new Date(a, b, d, 12)), Q = Math.floor(m / 3) * 3;
  const SPANS = { month: ["This month", D(y, m, 1), D(y, m + 1, 0)], lastm: ["Last month", D(y, m - 1, 1), D(y, m, 0)], qtr: ["This quarter", D(y, Q, 1), D(y, Q + 3, 0)], lastq: ["Last quarter", D(y, Q - 3, 1), D(y, Q, 0)], ytd: ["This year so far", D(y, 0, 1), iso(now)], year: ["This year", D(y, 0, 1), D(y, 11, 31)], prior: ["Last year", D(y - 1, 0, 1), D(y - 1, 11, 31)] };
  let rep = null, span = "ytd", from = SPANS.ytd[1], to = SPANS.ytd[2], run = 0;
  const openReport = (k) => { rep = k; goTab("reports"); };
  async function loadReports() {
    if (closed("reports")) return;
    if (!rep || !REPORTS[rep][2]()) { rep = null; return fill($("reports"), el("h2", { textContent: "Reports" }), bar(), el("div", { className: "bk-body" }, side("Reports"), el("div", { className: "bk-list" }, ...Object.entries(REPORTS).filter(([, r]) => r[2]()).map(([k, r]) => el("button", { className: "card", onclick: () => openReport(k) }, el("b", { textContent: r[0] }), el("span", { className: "soft small", textContent: r[1] })))))); }
    const age = rep === "ar" || rep === "ap", one = rep === "bs", paper = el("div", { className: "rpt" }, el("p", { className: "soft", textContent: "Adding it up..." }));
    const inp = (v, set, label) => el("label", { textContent: label }, el("input", { type: "date", value: v, onchange: (e) => { if (!e.target.value) return; set(e.target.value); span = "custom"; loadReports(); } }));
    const pick = el("select", { ariaLabel: "Dates", onchange: (e) => { span = e.target.value; if (SPANS[span]) [, from, to] = SPANS[span]; loadReports(); } }, ...Object.entries(SPANS).map(([k, v]) => el("option", { value: k, textContent: v[0] })), el("option", { value: "custom", textContent: "Pick dates" })); pick.value = span;
    fill($("reports"), el("h2", { textContent: REPORTS[rep][0] }), bar(), el("div", { className: "bk-body" }, side("Reports"), el("div", { className: "bk-rpt" }, el("div", { className: "row bk-tools" }, el("button", { className: "chip", textContent: "← All reports", onclick: () => openReport(null) }), age ? null : el("label", { textContent: "Dates" }, pick), age || one ? null : inp(from, (v) => (from = v), "From"), age ? null : inp(to, (v) => (to = v), one ? "As of" : "To"), el("button", { className: "btn", textContent: "Print", onclick: () => { document.body.classList.add("printing-rpt"); window.addEventListener("afterprint", () => document.body.classList.remove("printing-rpt"), { once: true }); print(); } })), paper)));
    const n = ++run; let d;
    try { d = age ? await rpc("acct_aging", { p_side: rep === "ar" ? "customers" : "vendors" }) : await rpc("acct_statement", { p_from: one && from > to ? to : from, p_to: to }); } catch (e) { if (n === run) fill(paper, el("p", { className: "soft", textContent: e.message })); return; }
    if (n !== run) return;
    const head = [el("div", { className: "rpt-head" }, el("b", { textContent: "Reid Manufacturing LLC" }), el("h3", { textContent: REPORTS[rep][0] }), el("span", { textContent: age ? `As of ${long(d.on)}` : one || rep === "tb" ? `As of ${long(to)}` : `${long(from)} through ${long(to)}` }), age ? null : el("span", { className: "soft small", textContent: "Accrual basis" }))];
    fill(paper, ...head, ...(age ? aging(d) : { pl: profit, bs: balance, tb: trial }[rep](d)), aFresh(d.as_of));
  }
  const drill = (r, v, f, t) => r.id ? () => acct().then((a) => a.showLedger(r.id, f, t, { id: r.id, n: r.n.split(":").pop(), t: r.t, bal: v / 100 })) : null; // opens the entries behind that number, for the same dates
  const row = (label, v, lv, cls = "", open) => el(open ? "button" : "div", { className: `rl ${cls}`, style: `--lv:${lv}`, onclick: open ?? null, title: open ? "See what this is made of" : "" }, el("span", { textContent: label }), v == null ? null : el("b", { className: v < 0 ? "neg" : "", textContent: plain(v) }));
  // One heading's accounts, nested the way QuickBooks nests them: sub-accounts, then the parent's own entries as "Other", then the total.
  function tree(L, heads, val, lv, open) {
    const root = { kids: new Map() }; for (const r of L) { const v = val(r); if (!v) continue; let k = root, path = ""; for (const p of r.n.split(":")) { path = path ? `${path}:${p}` : p; if (!k.kids.has(p)) k.kids.set(p, { name: p, path, kids: new Map() }); k = k.kids.get(p); } k.v = (k.v ?? 0) + v; k.r = r; }
    const no = (k) => k.r?.no ?? heads[k.path], label = (k) => no(k) ? `${no(k)} · ${k.name}` : k.name, total = (k) => (k.v ?? 0) + [...k.kids.values()].reduce((s, x) => s + total(x), 0);
    const out = (k, l) => [...k.kids.values()].sort((a, b) => String(no(a) ?? "~").localeCompare(String(no(b) ?? "~"), "en", { numeric: true }) || a.name.localeCompare(b.name)).flatMap((x) => x.kids.size ? [row(label(x), null, l), ...out(x, l + 1), x.v ? row(`${label(x)}, other`, x.v, l + 1, "", open(x.r)) : null, row(`Total ${label(x)}`, total(x), l, "sub")] : [row(label(x), x.v, l, "", open(x.r))]);
    return { rows: out(root, lv), total: total(root) };
  }
  const PL = ["Income", "CostOfGoodsSold", "Expense", "OtherIncome", "OtherExpense"], of = (d, ...t) => d.rows.filter((r) => t.includes(r.t));
  function profit(d) {
    const part = (t, name, lv, s) => { const x = tree(of(d, t), d.heads, (r) => s * c(r.per), lv + 1, (r) => drill(r, s * c(r.per), from, to)); return { t: x.total, rows: x.rows.length ? [row(name, null, lv, "h"), ...x.rows, row(`Total ${name}`, x.total, lv, "sub h")] : [] }; };
    const inc = part("Income", "Income", 1, -1), cog = part("CostOfGoodsSold", "Cost of goods sold", 1, 1), ex = part("Expense", "Expense", 1, 1), oi = part("OtherIncome", "Other income", 1, -1), oe = part("OtherExpense", "Other expense", 1, 1), gross = inc.t - cog.t, ord = gross - ex.t, oth = oi.t - oe.t;
    return [row("Ordinary income and expense", null, 0, "h"), ...inc.rows, ...cog.rows, row("Gross profit", gross, 1, "sub h"), ...ex.rows, row("Net ordinary income", ord, 0, "sub h"), ...(oi.rows.length || oe.rows.length ? [row("Other income and expense", null, 0, "h"), ...oi.rows, ...oe.rows, row("Net other income", oth, 0, "sub h")] : []), row("Net income", ord + oth, 0, "grand")];
  }
  function balance(d) {
    const g = (name, s, ...t) => { const x = tree(of(d, ...t), d.heads, (r) => s * c(r.bal), 3, (r) => drill(r, s * c(r.bal), null, to)); return { t: x.total, rows: x.rows.length ? [row(name, null, 2, "h"), ...x.rows, row(`Total ${name.toLowerCase()}`, x.total, 2, "sub h")] : [] }; };
    const bank = g("Checking and savings", 1, "Bank"), ar = g("Accounts receivable", 1, "AccountsReceivable"), oca = g("Other current assets", 1, "OtherCurrentAsset"), fa = g("Fixed assets", 1, "FixedAsset"), oa = g("Other assets", 1, "OtherAsset"), ap = g("Accounts payable", -1, "AccountsPayable"), cc = g("Credit cards", -1, "CreditCard"), ocl = g("Other current liabilities", -1, "OtherCurrentLiability"), lt = g("Long term liabilities", -1, "LongTermLiability");
    // Profit from earlier years rolls into the account QuickBooks closes into (ours is Members Equity). This year's is its own line.
    const prior = -of(d, ...PL).reduce((s, r) => s + c(r.prior), 0), net = -of(d, ...PL).reduce((s, r) => s + c(r.ytd), 0), eqs = of(d, "Equity"), re = eqs.some((r) => r.sp === "RetainedEarnings") ? eqs : [...eqs, { n: "Members Equity", no: "3700", sp: "RetainedEarnings", bal: 0 }];
    const eq = tree(re, d.heads, (r) => -c(r.bal) + (r.sp === "RetainedEarnings" ? prior : 0), 2, (r) => r.sp === "RetainedEarnings" ? null : drill(r, -c(r.bal), null, to)), ca = bank.t + ar.t + oca.t, A = ca + fa.t + oa.t, cl = ap.t + cc.t + ocl.t, li = cl + lt.t, E = eq.total + net;
    return [row("Assets", null, 0, "h"), row("Current assets", null, 1, "h"), ...bank.rows, ...ar.rows, ...oca.rows, row("Total current assets", ca, 1, "sub h"), ...fa.rows, ...oa.rows, row("Total assets", A, 0, "grand"), row("Liabilities and equity", null, 0, "h"), row("Liabilities", null, 1, "h"), ...ap.rows, ...cc.rows, ...ocl.rows, row("Total current liabilities", cl, 1, "sub h"), ...lt.rows, row("Total liabilities", li, 1, "sub h"), row("Equity", null, 1, "h"), ...eq.rows, row("Net income, this year", net, 2), row("Total equity", E, 1, "sub h"), row("Total liabilities and equity", li + E, 0, "grand"),
      el("p", { className: `small ${A === li + E ? "soft" : "neg"}`, textContent: A === li + E ? "Both sides match." : `The two sides are off by ${amt(Math.abs(A - li - E))}. Tell Claude.` })];
  }
  const table = (heads, rows, foot) => el("div", { className: "rpt-x" }, el("table", { className: "rpt-t" }, el("thead", {}, el("tr", {}, ...heads.map((h) => el("th", { textContent: h })))), el("tbody", {}, ...rows), el("tfoot", {}, ...foot)));
  const cells = (name, vals, open, cls = "") => el("tr", { className: cls }, el("td", {}, open ? el("button", { className: "link", textContent: name, onclick: open }) : name), ...vals.map((v) => el("td", { className: v < 0 ? "neg" : "", textContent: v ? plain(v) : "" })));
  function trial(d) {
    const prior = of(d, ...PL).reduce((s, r) => s + c(r.prior), 0); let dr = 0, cr = 0, hasRe = false;
    const rows = d.rows.map((r) => { const pl = PL.includes(r.t), v = pl ? c(r.ytd) : c(r.bal) + (r.sp === "RetainedEarnings" ? (hasRe = true, prior) : 0); return [r, v, pl]; }); if (!hasRe && prior) rows.push([{ n: "Members Equity", no: "3700" }, prior]);
    const T = rows.filter(([, v]) => v).map(([r, v, pl]) => { v > 0 ? (dr += v) : (cr -= v); return cells(r.no ? `${r.no} · ${r.n.replace(/:/g, " : ")}` : r.n.replace(/:/g, " : "), [v > 0 ? v : 0, v < 0 ? -v : 0], r.sp === "RetainedEarnings" ? null : drill(r, ["Income", "OtherIncome", "AccountsPayable", "CreditCard", "OtherCurrentLiability", "LongTermLiability", "Equity"].includes(r.t) ? -v : v, pl ? d.year_start : null, to)); });
    return [table(["Account", "Debit", "Credit"], T, [cells("Total", [dr, cr], null, "grand")]), el("p", { className: `small ${dr === cr ? "soft" : "neg"}`, textContent: dr === cr ? "Both sides match. Income and cost accounts count from January 1 of that year." : `The two sides are off by ${amt(Math.abs(dr - cr))}. Tell Claude.` })];
  }
  function aging(d) {
    const K = ["cur", "d30", "d60", "d90", "old", "total"], S = K.map((k) => d.rows.reduce((s, r) => s + c(r[k]), 0)), other = c(d.ledger) - S[5], us = rep === "ar";
    return [table([us ? "Customer" : "Vendor", "Not due yet", "1 to 30 days", "31 to 60", "61 to 90", "Over 90", "Total"], d.rows.map((r) => cells(r.who, K.map((k) => c(r[k])), () => goTab(us ? "owed" : "bills"))), [cells("Total", S, null, "grand"), ...(other ? [cells(`Other entries, not on ${us ? "an invoice" : "a bill"}`, [0, 0, 0, 0, 0, other]), cells("Balance in the books", [0, 0, 0, 0, 0, c(d.ledger)], null, "grand")] : [])]),
      el("p", { className: "small soft", textContent: us ? "Payments and credits not matched to an invoice count as minus." : "Vendor credits not used yet count as minus." })];
  }
  return { loadHome, loadReports };
};
