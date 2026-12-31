// Own and owe: what the company owns, what it owes, and what's left, month by month from the ledger, with what moved it.
export default ({ $, el, fill, rpc, toast, money2, openTxn, goTab }) => {
  const NS = "http://www.w3.org/2000/svg", sv = (t, a = {}, ...k) => { const n = document.createElementNS(NS, t); for (const [x, v] of Object.entries(a)) if (v != null) n.setAttribute(x, v); n.append(...k.filter((q) => q != null)); return n; };
  const txt = (x, y, t, c, an) => { const n = sv("text", { x, y, class: c, "text-anchor": an }); n.textContent = t; return n; };
  const soft = (t) => el("p", { className: "soft small", textContent: t });
  const $0 = (v) => `${v < -0.5 ? "-" : ""}$${Math.abs(Math.round(v)).toLocaleString()}`, up = (v) => `${v > 0.5 ? "+" : ""}${$0(v)}`;
  const k = (v) => { const a = Math.abs(v), s = v < -0.5 ? "-" : ""; return a >= 999500 ? `${s}$${(a / 1e6).toFixed(a >= 1e7 ? 0 : 2).replace(/\.?0+$/, "")}M` : a >= 1000 ? `${s}$${Math.round(a / 1000)}K` : `${s}$${Math.round(a)}`; };
  const mon = (m, l = "short") => new Date(`${m.slice(0, 7)}-15T12:00`).toLocaleDateString([], { month: l, year: "numeric" }), dayY = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  const OWN = { cash: ["Cash", "Bank accounts, plus money waiting to be deposited"], cust: ["Customers owe us", "Invoices not paid yet"], stock: ["Stock on the shelf", "What the books say materials are worth"], equip: ["Buildings and equipment", "What we paid, minus wear"], own: ["Other", "Deposits and money others owe us"] };
  const OWE = { vend: ["Vendors", "Bills not paid yet"], card: ["Credit cards", ""], loan: ["Bank and equipment loans", ""], owe: ["Other", "Sales tax, customer deposits and the rest"], lent: ["The owners", "Money the owners lent the company"] };
  const MOVE = { sales: "Sales", job: "Job costs", run: "Running the company", other: "Other money in or out", put: "Owners put in or took out", fix: "Fixes straight to the books" };
  const SPAN = { all: ["All years", 0], five: ["5 years", 60], two: ["2 years", 24] };
  let d = null, M = [], cur = 0, span = "all", end = null, noLent = false, whole = false, playing = null, run = 0, openPart = null; const seen = new Map();

  function shape() {
    M = d.months.map((m, i, a) => { const p = a[i - 1], own = m.cash + m.cust + m.stock + m.equip + m.own, owe = m.vend + m.card + m.loan + m.owe, f = { ...m.f };
      if (f.put * f.fix < 0) { const n = f.put + f.fix; if (Math.abs(f.put) < Math.abs(f.fix)) { f.fix = n; f.put = 0; } else { f.put = n; f.fix = 0; } } // a year-end entry that only moves money around inside equity
      const lentUp = m.lent - (p?.lent ?? 0); if (noLent) f.put += lentUp;
      const left = own - owe - (noLent ? 0 : m.lent); return { ...m, i, own$: own, owe$: owe, left, f, lentUp, profit: f.sales + f.job + f.run + f.other, ym: m.m.slice(0, 7) }; });
    M.forEach((x, i) => { x.chg = x.left - (M[i - 1]?.left ?? 0); });
  }
  const win = () => { const n = SPAN[span][1]; if (!n || n >= M.length) return [0, M.length - 1]; const e = Math.max(n - 1, Math.min(M.length - 1, end ?? M.length - 1)); return [e - n + 1, e]; };
  const picked = () => { if (!whole) return [M[cur], M[cur]]; const y = M[cur].ym.slice(0, 4), l = M.filter((x) => x.ym.startsWith(y)); return [l[0], l.at(-1)]; };
  const spanName = () => whole ? M[cur].ym.slice(0, 4) : mon(M[cur].m, "long");
  const sums = () => { const [a, b] = picked(), f = {}; for (const x of M.slice(a.i, b.i + 1)) for (const [q, v] of Object.entries(x.f)) f[q] = (f[q] ?? 0) + v; return { a, b, f, from: M[a.i - 1]?.left ?? 0, to: b.left }; };

  // ---------- the picture ----------
  let head, chart, tip, svg = null, pin = null;
  const nice = (lo, hi) => [1e4, 2.5e4, 5e4, 1e5, 2.5e5, 5e5, 1e6, 2e6, 5e6].find((q) => (hi - lo) / q <= 5) ?? 1e7;
  function draw() {
    const W = Math.max(300, chart.clientWidth || 900), small = W < 600, [a, b] = win(), L = M.slice(a, b + 1), pl = small ? 50 : 60, pr = 12, H1 = small ? 270 : 330, H2 = small ? 90 : 110, T = 26, G = 44, H = T + H1 + G + H2 + 24, bw = (W - pl - pr) / L.length, X = (i) => pl + (i - a + .5) * bw, w = Math.min(24, Math.max(1.5, bw - (bw > 7 ? 2 : bw > 4 ? 1 : .4)));
    const tops = L.map((x) => ({ x, up: [], dn: [] })); for (const t of tops) { const put = (v, c) => v >= 0 ? t.up.push([v, c]) : t.dn.push([-v, c]); put(t.x.own$, "own"); put(-t.x.owe$, "owe"); if (!noLent) put(-t.x.lent, "lent"); t.u = t.up.reduce((s, q) => s + q[0], 0); t.d = t.dn.reduce((s, q) => s + q[0], 0); }
    const hi = Math.max(...tops.map((t) => t.u), 1) * 1.05, lo = -Math.max(...tops.map((t) => t.d), 1) * 1.05, Y = (v) => T + (hi - v) / (hi - lo) * H1, st = nice(lo, hi);
    const ps = L.map((x) => x.profit).sort((p, q) => p - q), raw = Math.max(1000, Math.abs(ps[Math.floor(ps.length * .03)]), Math.abs(ps[Math.ceil(ps.length * .97) - 1])), cap = [1e3, 5e3, 1e4, 2.5e4, 5e4, 1e5, 1.5e5, 2e5, 2.5e5, 3e5, 4e5, 5e5, 7.5e5, 1e6, 2e6, 5e6].find((q) => q >= raw * .98) ?? raw, y2 = T + H1 + G, Z = (v) => y2 + (cap - Math.max(-cap, Math.min(cap, v))) / (2 * cap) * H2;
    svg = sv("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `What we own and owe, ${mon(L[0].m)} to ${mon(L.at(-1).m)}. ${mon(L.at(-1).m)}: ${$0(L.at(-1).left)} left over.` });
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) svg.append(sv("line", { x1: pl, x2: W - pr, y1: Y(v), y2: Y(v), class: Math.abs(v) < 1 ? "wo-zero" : "wo-gr" }), txt(pl - 6, Y(v) + 4, k(v), "wo-ax", "end"));
    svg.append(txt(pl, 13, "What we own (up), what we owe (down)", "wo-h"), txt(pl, y2 - 12, "Profit or loss each month", "wo-h"), sv("line", { x1: pl, x2: W - pr, y1: Z(0), y2: Z(0), class: "wo-zero" }), txt(pl - 6, y2 + 8, k(cap), "wo-ax", "end"), txt(pl - 6, y2 + H2, k(-cap), "wo-ax", "end"));
    const every = L.length > 100 ? (small ? 3 : 2) : 1; let last = -99;
    L.forEach((x, n) => { const [y, mm] = x.ym.split("-"); if (L.length <= 26 ? n % (small ? 6 : 3) === 0 : mm === "01" && (Number(y) % every === 0)) { const px = X(x.i); if (px - last < 34) return; last = px; svg.append(sv("line", { x1: px - bw / 2, x2: px - bw / 2, y1: T, y2: y2 + H2, class: "wo-gr" }), txt(px, H - 6, L.length <= 26 ? mon(x.m).replace(/ 20/, " ’") : y, "wo-ax", "middle")); } });
    svg.append(sv("rect", { class: "wo-pick", y: T, height: y2 + H2 - T, rx: 3 }));
    const seg = (x, y0, y1, c) => { const h = Math.abs(y1 - y0); if (h < .5) return; const gap = bw > 7 && h > 5 ? 1 : 0; svg.append(sv("rect", { x: X(x.i) - w / 2, y: Math.min(y0, y1) + gap, width: w, height: Math.max(.5, h - gap * 2), rx: bw > 9 ? 2 : 0, class: `wo-${c}` })); };
    for (const t of tops) { let s = 0; for (const [v, c] of t.up) { seg(t.x, Y(s), Y(s + v), c); s += v; } s = 0; for (const [v, c] of t.dn) { seg(t.x, Y(-s), Y(-s - v), c); s += v; } }
    for (const x of L) { const big = Math.abs(x.profit) > cap; seg(x, Z(0), Z(x.profit), x.profit >= 0 ? "up" : "dn"); if (big && bw > 3) svg.append(txt(X(x.i), x.profit > 0 ? y2 - 1 : y2 + H2 + 9, "…", "wo-ax", "middle")); }
    const P = L.map((x) => [X(x.i), Y(x.left)]), path = P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(""); svg.append(sv("path", { d: path, class: "wo-halo" }), sv("path", { d: path, class: "wo-line" }));
    pin = sv("circle", { r: 6, class: "wo-dot" }); svg.append(pin); svg._ = { X, Y, bw, a, b, pl };
    fill(chart, svg, tip); mark(cur >= a && cur <= b ? cur : b, true);
  }
  function mark(i, quiet) { cur = i; const s = svg._; if (!s) return; const x = M[i], [p, q] = picked(), r = svg.querySelector(".wo-pick"), x0 = Math.max(s.pl, s.X(Math.max(p.i, s.a)) - s.bw / 2), x1 = s.X(Math.min(q.i, s.b)) + s.bw / 2; r.setAttribute("x", x0 - (whole ? 0 : 1)); r.setAttribute("width", Math.max(3, x1 - x0 + 2)); pin.setAttribute("cx", s.X(i)); pin.setAttribute("cy", s.Y(x.left)); drawHead(); if (!quiet) detail(); }
  function drawHead() { const x = M[cur], owe = x.owe$ + (noLent ? 0 : x.lent);
    fill(head, el("div", {}, el("div", { className: "soft small", textContent: "End of" }), el("div", { className: "wo-big", textContent: mon(x.m, "long") })), el("div", {}, el("div", { className: "soft small" }, el("i", { className: "wo-key line" }), "What's left"), el("div", { className: `wo-big${x.left < 0 ? " neg" : ""}`, textContent: $0(x.left) })),
      el("div", {}, el("div", { className: "soft small", textContent: "We own" }), el("div", { className: "wo-mid", textContent: $0(x.own$) })), el("div", {}, el("div", { className: "soft small", textContent: "We owe" }), el("div", { className: "wo-mid", textContent: $0(owe) })), el("div", {}, el("div", { className: "soft small", textContent: x.profit < 0 ? "Lost that month" : "Made that month" }), el("div", { className: "wo-mid", textContent: $0(Math.abs(x.profit)) }))); }
  const near = (e) => { const s = svg._, r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * svg.viewBox.baseVal.width / r.width; return Math.max(s.a, Math.min(s.b, Math.round((px - s.pl) / s.bw - .5) + s.a)); };
  function hover(e) { if (e.pointerType !== "mouse" || !svg) return; const x = M[near(e)], s = svg._, W = chart.clientWidth, px = s.X(x.i); tip.hidden = false;
    fill(tip, el("b", { textContent: mon(x.m) }), ...[["line", "What's left", x.left], ["own", "We own", x.own$], ["owe", "We owe others", x.owe$], noLent ? null : ["lent", "We owe the owners", x.lent], [x.profit < 0 ? "dn" : "up", x.profit < 0 ? "Lost" : "Made", Math.abs(x.profit)]].filter(Boolean).map(([c, t, v]) => el("span", { className: "wo-tr" }, el("i", { className: `wo-key ${c}` }), el("span", { textContent: t }), el("b", { textContent: $0(v) }))));
    tip.style.left = `${px > W / 2 ? px - tip.offsetWidth - 14 : px + 14}px`; tip.style.top = "34px"; }

  // ---------- what moved it ----------
  const box = el("div"), notes = el("div");
  const inside = async (a, b) => { const key = `${a.ym}:${b.ym}`; if (!seen.has(key)) { const p = rpc("acct_worth_in", { p_from: a.m, p_to: b.m }); seen.set(key, p); p.catch(() => seen.delete(key)); } return seen.get(key); };
  const last = (n) => n.split(":").at(-1);
  function words(s, rows) {
    const chg = s.to - s.from, out = [], pr = s.f.sales + s.f.job + s.f.run + s.f.other, put = s.f.put, conv = !noLent && put > 1e5 && M.slice(s.a.i, s.b.i + 1).reduce((t, x) => t + x.lentUp, 0) < -put * .5;
    out.push(`What's left went ${chg < 0 ? "down" : "up"} ${$0(Math.abs(chg))} in ${spanName()}, from ${$0(s.from)} to ${$0(s.to)}.`);
    out.push(pr < 0 ? `Sales were ${$0(s.f.sales)}, and it cost ${$0(-(s.f.job + s.f.run))} to do the work and run the company${Math.abs(s.f.other) > 500 ? `, with ${$0(Math.abs(s.f.other))} of other ${s.f.other < 0 ? "costs" : "money in"}` : ""}. That's a loss of ${$0(-pr)}.` : `Sales of ${$0(s.f.sales)} covered every cost and made ${$0(pr)}.`);
    if (conv) out.push(`The big jump isn't profit. The owners turned about ${$0(put)} they had lent into ownership, so the company stopped owing it.`);
    else if (Math.abs(put) > 500) out.push(put > 0 ? `The owners put in ${$0(put)}.` : `The owners took out ${$0(-put)}.`);
    if (!noLent) { const u = M.slice(s.a.i, s.b.i + 1).reduce((t, x) => t + x.lentUp, 0); if (u > 500) out.push(`The owners also lent the company ${$0(u)} more. That adds cash and debt together, so it doesn't change what's left.`); }
    if (Math.abs(s.f.fix) > 500) out.push(`${$0(Math.abs(s.f.fix))} was ${s.f.fix > 0 ? "added" : "taken off"} straight in the books (year-end fixes, tax credits), not from work.`);
    if (rows) { const c = rows.filter((r) => ["job", "run", "other"].includes(r.p) && r.chg < -1).slice(0, 3); if (c.length) out.push(`Biggest costs: ${c.map((r) => `${last(r.n)} ${$0(-r.chg)}`).join(", ")}.`); }
    return out.join(" ");
  }
  async function detail() {
    const me = ++run, s = sums(), mx = Math.max(...Object.values(s.f).map(Math.abs), 1), say = el("p", { className: "wo-say", textContent: words(s) });
    const acc = (part, bal) => { const w = el("div", { className: "wo-in" }, soft("Opening…")); inside(s.a, s.b).then((r) => { const l = r.rows.filter((x) => x.p === part && (!bal || Math.abs(x.bal) >= 1 || Math.abs(x.chg) >= 1));
      fill(w, l.length ? null : soft("Nothing here."), ...l.slice(0, 40).map((x) => { const row = [el("span", { className: "body" }, x.n.split(":").slice(-2).join(" › "), bal ? el("span", { className: "soft small", textContent: Math.abs(x.chg) >= 1 ? `${up(x.chg)} in ${spanName()}` : "Didn't move" }) : el("span", { className: "soft small", textContent: `${x.c} ${x.c === 1 ? "entry" : "entries"}` })), el("b", { textContent: money(bal ? x.bal : x.chg) })];
        return x.id && x.c ? el("button", { className: "owe-row tap", onclick: (e) => list(x, s, e.currentTarget) }, ...row) : el("div", { className: "owe-row" }, ...row); }), l.length > 40 ? soft(`and ${l.length - 40} smaller ones.`) : null, part === "lent" || !bal ? null : soft("Tap one with movement to see the entries.")); }).catch((e) => fill(w, soft(e.message))); return w; };
    const pick = (id, b, mk) => { const wrap = b.parentElement, was = openPart === id; box.querySelectorAll(".wo-in").forEach((n) => n.remove()); box.querySelectorAll("[aria-expanded=true]").forEach((n) => n.setAttribute("aria-expanded", "false")); openPart = was ? null : id; if (!was) { b.setAttribute("aria-expanded", "true"); wrap.append(mk()); } };
    const part = (id, label, sub, v, mxv, cls, mk, sign) => { const b = el("button", { className: "wo-row", ariaExpanded: "false", onclick: () => pick(id, b, mk) }, el("span", { className: "wo-n" }, el("b", { textContent: label }), sub ? el("span", { className: "soft small", textContent: sub }) : null), el("span", { className: "wo-v", textContent: sign ? up(v) : $0(v) }), sign ? bridge(v, mxv) : el("span", { className: "wo-bar" }, el("i", { className: `wo-f ${cls}`, style: `width:${Math.max(0, v) / mxv * 100}%` }))); return el("div", { className: "wo-item" }, b); };
    const bridge = (v, m) => { const w = Math.abs(v) / m * 50; return el("span", { className: "wo-bar mid" }, el("i", { className: `wo-f ${v < 0 ? "dn" : "up"}`, style: v < 0 ? `right:50%;width:${w}%` : `left:50%;width:${w}%` })); };
    const x = s.b, mb = Math.max(...Object.keys(OWN).map((q) => x[q]), ...Object.keys(OWE).map((q) => x[q]), 1);
    const moves = Object.keys(MOVE).filter((q) => Math.abs(s.f[q] ?? 0) >= 1).map((q) => part(`f-${q}`, MOVE[q], q === "put" && noLent ? "Counts what they lent" : "", s.f[q], mx, "", () => acc(q), true));
    openPart = null;
    fill(box, el("div", { className: "row between wo-pickbar" }, el("h3", { textContent: `What moved it in ${spanName()}` }), el("div", { className: "chips" }, chip("One month", () => { whole = false; mark(cur); }, !whole), chip("Whole year", () => { whole = true; mark(cur); }, whole))), say,
      el("div", { className: "card" }, el("div", { className: "wo-row flat" }, el("span", { className: "wo-n" }, el("b", { textContent: "Started at" })), el("b", { className: "wo-v", textContent: $0(s.from) })), ...moves, el("div", { className: "wo-row flat" }, el("span", { className: "wo-n" }, el("b", { textContent: "Ended at" })), el("b", { className: `wo-v${s.to < 0 ? " neg" : ""}`, textContent: $0(s.to) }))),
      el("div", { className: "wo-two" }, el("div", { className: "card" }, el("h3", {}, el("i", { className: "wo-key own" }), `We own ${$0(x.own$)}`), ...Object.entries(OWN).map(([q, [t, u]]) => part(q, t, u, x[q], mb, "own", () => acc(q, true)))),
        el("div", { className: "card" }, el("h3", {}, el("i", { className: "wo-key owe" }), `We owe ${$0(x.owe$ + x.lent)}`), ...Object.entries(OWE).map(([q, [t, u]]) => part(q, t, q === "lent" && noLent ? `${u}. Left out of the line right now` : u, x[q], mb, q === "lent" ? "lent" : "owe", () => acc(q, true))))),
      soft(`At the end of ${mon(x.m, "long")}. A minus means the books show that piece backward.`));
    try { const r = await inside(s.a, s.b); if (me === run) say.textContent = words(s, r.rows); } catch (e) { if (me === run) toast(e.message); }
  }
  const money = (v) => `${v < 0 ? "-" : ""}${money2(Math.abs(v))}`;
  async function list(x, s, b) { const had = b.nextElementSibling; if (had?.classList.contains("wo-lines")) return had.remove(); const w = el("div", { className: "wo-lines" }, soft("Opening…")); b.after(w);
    try { const e = new Date(Date.UTC(+s.b.ym.slice(0, 4), +s.b.ym.slice(5), 0)).toISOString().slice(0, 10), r = await rpc("acct_ledger", { p_account: x.id, p_from: s.a.m, p_to: e });
      fill(w, ...r.rows.map((l) => el("button", { className: "owe-row tap", onclick: () => openTxn(l.k) }, el("span", { className: "body" }, l.who ?? l.typ ?? "Entry", el("span", { className: "soft small", textContent: [dayY(l.dt), l.memo].filter(Boolean).join(" · ") })), el("b", { textContent: money(l.amt) }))), r.rows.length === 300 ? soft("The newest 300.") : null); } catch (e) { fill(w, soft(e.message)); } }

  // ---------- where the books aren't clean ----------
  function drawNotes() { const n = d.notes, L = [];
    if (n.undep > 1) L.push([`${$0(n.undep)} is marked "received" but never shows as deposited.`, "Counted as cash here. Some of it may be old payments that were entered twice."]);
    if (Math.abs(n.stock ?? 0) > 1) L.push([`Stock is on the books at ${$0(n.stock)}, and that number can't be trusted.`, "In past months it jumped by hundreds of thousands, even below zero. Treat it as a guess."]);
    if (n.bankneg?.n) L.push([`${n.bankneg.n} bank ${n.bankneg.n === 1 ? "account shows" : "accounts show"} less than zero in the books (${$0(n.bankneg.v)} together).`, "If the real bank isn't, something is missing or was entered twice."]);
    for (const x of n.backward ?? []) L.push([`${x.n} shows ${$0(x.v)} the wrong way around.`, /inventory/i.test(x.n) ? "Stock coming in and the bills for it don't match up yet." : "It's a debt account, but the books say we've paid more than we borrowed. The borrowing side is probably missing, so we may owe more than this shows."]);
    for (const x of n.still ?? []) L.push([`${x.n}: ${$0(x.v)} has hardly moved in a year.`, "It's counted as money owed to us. If it isn't coming, what's left is lower by that much."]);
    if (n.uncoded?.n) L.push([`${n.uncoded.n} entries were never given a real place (${$0(n.uncoded.v)} in and out).`, "They sit in accounts like Ask My Accountant, Suspense and Uncategorized."]);
    if (n.flags) L.push([`${n.flags.toLocaleString()} entries are waiting in Double-check.`, "Each one could move these numbers a little."]);
    if (n.wear) L.push([`Wear on equipment was last booked ${dayY(n.wear)}.`, "Buildings and equipment show what the books say, not what they'd sell for."]);
    fill(notes, el("details", { className: "card wo-care", open: true }, el("summary", {}, el("b", { textContent: `Where the books aren't clean (${L.length})` })), ...L.map(([a, b]) => el("div", { className: "wo-note" }, el("b", { textContent: a }), el("span", { className: "soft small", textContent: b }))), el("div", { className: "row" }, el("button", { className: "btn ghost", textContent: "Open Double-check", onclick: () => goTab("dcheck") }))));
    return L.length; }

  // ---------- the page ----------
  const chip = (t, f, on) => el("button", { className: `chip${on ? " on" : ""}`, ariaPressed: String(!!on), textContent: t, onclick: f });
  const stop = () => { if (!playing) return; clearInterval(playing.id); playing.b.textContent = "▶ Watch it"; playing = null; detail(); };
  function page() {
    stop(); shape(); head = el("div", { className: "wo-head" }); chart = el("div", { className: "wo-chart", tabIndex: 0, role: "group", ariaLabel: "Month by month. Use the arrow keys to move." }); tip = el("div", { className: "wo-tip", hidden: true });
    const now = M.at(-1), n = drawNotes(), playB = el("button", { className: "btn", textContent: "▶ Watch it" }); playB.onclick = () => { if (playing) return stop(); const [a, b] = win(); let i = cur >= b ? a : cur; playing = { b: playB, id: setInterval(() => { if (!chart.isConnected || i > b) return stop(); mark(i++, true); }, b - a > 80 ? 90 : 260) }; playB.textContent = "❚❚ Stop"; };
    const slide = (v) => { const z = SPAN[span][1]; end = Math.max(z - 1, Math.min(M.length - 1, (end ?? M.length - 1) + v)); page(); }, [wa, wb] = win();
    fill($("worth"), el("h2", { textContent: "Own and owe" }),
      el("p", { className: "wo-say", textContent: `Today the books say the company owns ${$0(now.own$)} and owes ${$0(now.owe$ + now.lent)}. ${$0(now.lent)} of that is owed to the owners. ${noLent ? `Leaving the owners' loans out, what's left is ${$0(now.left)}.` : `What's left is ${$0(now.left)}.`}` }),
      n ? el("button", { className: "link small wo-warn", textContent: `Read these as rough: ${n} things in the books aren't clean`, onclick: () => notes.scrollIntoView({ behavior: "smooth" }) }) : null,
      el("div", { className: "chips" }, playB, ...Object.entries(SPAN).map(([q, [t]]) => chip(t, () => { span = q; end = Math.min(M.length - 1, Math.max(cur, M.length - 1)); page(); }, span === q)), span !== "all" ? chip("← Earlier", () => slide(-12)) : null, span !== "all" && wb < M.length - 1 ? chip("Later →", () => slide(12)) : null, chip(noLent ? "Owners' loans are left out" : "Leave out the owners' loans", () => { noLent = !noLent; page(); }, noLent)),
      el("div", { className: "card wo-card" }, head, chart, el("div", { className: "wo-leg small" }, ...[["line", "What's left"], ["own", "We own"], ["owe", "We owe others"], noLent ? null : ["lent", "We owe the owners"]].filter(Boolean).map(([c, t]) => el("span", {}, el("i", { className: `wo-key ${c}` }), t)))),
      soft("Tap any month. Everything below follows it."), box, el("div", { className: "row" }, el("button", { className: "btn ghost", textContent: "Open Profit and loss", onclick: () => goTab("profit") })), notes,
      el("details", { className: "card owe" }, el("summary", {}, el("b", { className: "body", textContent: "Show it as a list" })), el("div", { className: "tx-wrap" }, el("table", { className: "tx-t" }, el("thead", {}, el("tr", {}, ...["Month", "We own", "We owe", "What's left", "Made or lost"].map((t, i) => el("th", { textContent: t, className: i ? "r" : "" })))), el("tbody", {}, ...M.slice().reverse().map((x) => el("tr", {}, el("td", {}, el("button", { className: "link", textContent: mon(x.m), onclick: () => { if (x.i < win()[0] || x.i > win()[1]) { span = "all"; cur = x.i; page(); } else mark(x.i); chart.scrollIntoView({ block: "center" }); } })), el("td", { className: "r", textContent: $0(x.own$) }), el("td", { className: "r", textContent: $0(x.owe$ + (noLent ? 0 : x.lent)) }), el("td", { className: `r${x.left < 0 ? " neg" : ""}`, textContent: $0(x.left) }), el("td", { className: `r${x.profit < 0 ? " neg" : ""}`, textContent: $0(x.profit) }))))))),
      soft(`From the ledger, entries through ${dayY(d.last_entry)}. The books start ${mon(M[0].m, "long")}. This is what the books say, not what a buyer would pay.`));
    chart.addEventListener("pointermove", hover); chart.addEventListener("pointerleave", () => (tip.hidden = true)); chart.addEventListener("click", (e) => { if (playing) stop(); mark(near(e)); });
    chart.addEventListener("keydown", (e) => { const v = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!v) return; e.preventDefault(); const [a, b] = win(); mark(Math.max(a, Math.min(b, cur + v))); });
    draw(); detail();
  }
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (d && chart?.isConnected && !$("worth").hidden) draw(); }, 200); });
  async function load() { if (!d) fill($("worth"), el("h2", { textContent: "Own and owe" }), soft("Adding up the books…"));
    try { const r = await rpc("acct_worth"); const first = !d, keep = M[cur]?.ym; d = r; seen.clear(); shape(); cur = first ? M.length - 1 : Math.max(0, M.findIndex((x) => x.ym === keep)); page(); } catch (e) { fill($("worth"), el("h2", { textContent: "Own and owe" }), soft(e.message)); } }
  return { load };
};
