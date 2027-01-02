// Microvellum: every work order in it, with its products, parts, cut layouts, hardware and edge banding. Read only. (Tyler 12/31/2026)
export default ({ $, el, fill, rpc, toast, openJob, openTab, build, sb, scan, labels }) => {
  const root = $("mv"), BIG = { sheets: 12 }; let d = null, q = "", max = 40, only = "", cur = null, tabNow = "products", tm = 0;
  const num = (n) => Number(n ?? 0).toLocaleString("en-US", { maximumFractionDigits: 2 }), many = (n, w) => `${num(n)} ${w}${Number(n) === 1 ? "" : "s"}`, plain = (s) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ");
  const day = (t) => (t ? new Date(`${t.slice(0, 10)}T12:00`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : ""), clock = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  // Shop inches: 23 1/4", to the nearest 16th when it is one, else decimals.
  const inch = (v) => { if (v == null) return ""; const n = Number(v), w = Math.floor(n + 1e-6), s = Math.round((n - w) * 16); if (Math.abs(n - w - s / 16) > .004) return `${num(n)}"`; if (!s) return `${w}"`; if (s === 16) return `${w + 1}"`; let a = s, b = 16; while (a % 2 === 0) { a /= 2; b /= 2; } return `${w ? `${w} ` : ""}${a}/${b}"`; };
  const words = (t) => plain(t).trim().split(/\s+/).filter(Boolean), hit = (h, w) => w.every((x) => h.includes(x)), soft = (t) => el("p", { className: "soft", textContent: t });
  const find = el("input", { type: "search", placeholder: "Job, work order or customer", autocomplete: "off", ariaLabel: "Find a work order" }); find.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { q = find.value; max = 40; list(); }, 120); };

  // The other views live in mvmore.js and load when first opened.
  let extra = null, view = "orders"; const X = async () => (extra ??= (await import(`./mvmore.js?v=${build}`)).default({ el, fill, rpc, toast, sb, inch, num, many, day, plain, openJob }));
  let cvx = null; const CV = async () => (cvx ??= (await import(`./cvision.js?v=${build}`)).default({ el, fill, rpc, toast, sb, inch, num, many, day, openJob }));
  let enx = null; const EN = async () => (enx ??= (await import(`./enroute.js?v=${build}`)).default({ el, fill, rpc, toast, sb, inch, num, many, day, openJob }));
  let rbx = null; const RB = async () => (rbx ??= (await import(`./rules.js?v=${build}`)).default({ el, fill, rpc, toast, inch, num }));
  let jcx = null; const JC = async () => (jcx ??= (await import(`./jobcalc.js?v=${build}`)).default({ el, fill, rpc, toast, inch, num, day, openJob }));
  const views = el("div", { className: "chips" }), VIEWS = [["orders", "Work orders"], ["drawn", "Drawn on jobs"], ["library", "Library"], ["materials", "Materials"], ["files", "Files"], ["cv", "Cabinet Vision"], ["en", "EnRoute"], ["rules", "Rule book"], ["calc", "Calculator"]], scanBtn = scan ? el("button", { className: "chip", textContent: "Scan a part", onclick: () => scan() }) : null;
  const look = (v) => { view = v; list(); }, lazy = (label, go) => { const b = el("div"), d = el("details", { className: "mvx-in", ontoggle: () => { if (d.open && !b.childNodes.length) X().then((x) => go(x, b)).catch((e) => toast(e.message)); } }, el("summary", { className: "small" }, label), b); return d; };

  // Job files made here for a person to import.
  let maker = null, files = null; const mk = async (id, job) => { cur = "file"; try { maker ??= (await import(`./mvjob.js?v=${build}`)).default({ root, el, fill, rpc, toast, inch, back }); await maker.open(id, job); } catch (e) { maker = null; toast(e.message); back(); } };
  const filesBox = el("div"); async function loadFiles() { try { files = await rpc("mv_files"); } catch { return; } const go = files.can ? el("button", { className: "btn", textContent: "+ Make a job file", onclick: () => mk() }) : null;
    const f = (x) => el("div", { className: "mj-file" }, el("button", { className: "mv-row", onclick: () => mk(x.id) }, el("span", { className: "mv-m" }, el("b", { textContent: x.name }), el("span", { className: "small soft", textContent: [many(x.n, "piece"), x.by, day(x.at)].filter(Boolean).join(" · ") })), el("span", { className: "small", textContent: x.in_mv ? "✓ In Microvellum" : x.made ? "File made, not imported yet" : "Not finished" })),
      el("button", { className: "chip", textContent: "Remove", ariaLabel: `Remove ${x.name}`, onclick: async () => { try { await rpc("mv_file_drop", { p_id: x.id }); await loadFiles(); toast("Removed from this list.", { label: "Undo", run: async () => { await rpc("mv_file_drop", { p_id: x.id, p_back: true }); loadFiles(); } }); } catch (e) { toast(e.message); } } }));
    fill(filesBox, go, files.files?.length ? el("details", { className: "card", open: files.files.some((x) => !x.in_mv) }, el("summary", {}, el("b", { textContent: `Job files made here (${files.files.length})` })), ...files.files.map(f)) : null); }

  async function load(id) {
    if (id) return open(id);
    if (cur === "file") return; loadFiles();
    if (!d && !cur) fill(root, el("h2", { textContent: "Microvellum" }), soft("Loading…"));
    d = await rpc("mv_list"); for (const o of d.orders) o.k = plain([o.name, o.job, o.job_name].filter(Boolean).join(" ")); if (!cur) list();
  }
  const status = () => [d.left ? `Still copying ${many(d.left, "work order")}.` : "", d.as_of ? `Last checked ${clock(d.as_of)}.` : "", d.live ? "" : "The reader is off, so new changes are waiting."].filter(Boolean).join(" ");
  const box = el("div", { className: "mv-list" }), chips = el("div", { className: "chips" }), top = el("p", { className: "soft small" });
  function list() {
    cur = null; fill(views, ...VIEWS.map(([k, t]) => el("button", { className: `chip${view === k ? " on" : ""}`, ariaPressed: String(view === k), textContent: t, onclick: () => look(k) })), scanBtn);
    if (view !== "orders") { const v = view, at = el("div"); fill(root, el("h2", { textContent: "Microvellum" }), views, at); return void (v === "rules" ? RB().then((x) => x.open(at)) : v === "calc" ? JC().then((x) => x.open(at)) : v === "cv" || v === "en" ? (v === "cv" ? CV() : EN()).then((x) => x.search(at)) : X().then((x) => x.V[v](at))).catch((e) => toast(e.message)); }
    const w = words(q), m = d.orders.filter((o) => hit(o.k, w)), F = [["", "All", () => true], ["job", "On a job", (o) => o.job], ["no", "No job number", (o) => !o.job]], s = m.filter(F.find((f) => f[0] === only)[2]); top.textContent = status();
    fill(chips, ...F.map(([k, t, f]) => el("button", { className: `chip${only === k ? " on" : ""}`, ariaPressed: String(only === k), textContent: `${t} (${m.filter(f).length})`, onclick: () => { only = k; max = 40; list(); } })));
    fill(box, ...s.slice(0, max).map(row), s.length ? null : soft("Nothing matches that."), s.length > max ? el("button", { className: "btn ghost", textContent: `Show more (${s.length - max} left)`, onclick: () => { max += 60; list(); } }) : null);
    if (!root.contains(box)) fill(root, el("h2", { textContent: "Microvellum" }), views, top, filesBox, find, chips, box);
  }
  const row = (o) => el("button", { className: "mv-row", onclick: () => open(o.id) }, el("span", { className: "mv-m" }, el("b", { textContent: o.name || o.id }), el("span", { className: "small soft", textContent: o.job ? `${o.job} ${o.job_name ?? ""}` : "No job number in the name" })),
    el("span", { className: "small mv-n", textContent: [o.products && many(o.products, "product"), o.parts && many(o.parts, "part")].filter(Boolean).join(", ") }), el("span", { className: "small soft mv-t", textContent: day(o.made) }));

  async function open(id) {
    cur = id; tabNow = "products"; fill(root, el("button", { className: "link", textContent: "‹ All work orders", onclick: back }), soft("Loading…")); scrollTo(0, 0);
    try { const o = await rpc("mv_order", { p_id: id }); if (cur !== id) return; if (!o) throw new Error("That work order isn't here."); show(o); } catch (e) { toast(e.message); back(); }
  }
  const back = () => { cur = null; if (d) { loadFiles(); list(); } else load().catch((e) => toast(e.message)); };
  function show(o) {
    let layout = null, f = ""; const body = el("div"), tabs = el("div", { className: "chips" }), T = [["products", `Products (${o.products.length})`], ["parts", `Parts (${o.parts.length})`], ["sheets", "Sheets"], ["hardware", `Hardware (${o.hardware.length})`], ["edge", `Edge banding (${o.edge.length})`]];
    const search = el("input", { type: "search", placeholder: "Find in this work order", autocomplete: "off", ariaLabel: "Find in this work order" }); search.oninput = () => { f = search.value; draw(); };
    const size = (p) => [p.w && `${inch(p.w)} wide`, p.h && `${inch(p.h)} high`, p.d && `${inch(p.d)} deep`].filter(Boolean).join(", "), by = new Map(); for (const p of o.parts) (by.get(p.p) ?? by.set(p.p, []).get(p.p)).push(p);
    const part = (p) => el("div", { className: "mv-part" }, el("b", { textContent: `${num(p.q)} × ${p.n}` }), el("span", { textContent: [p.l && `${inch(p.l)} × ${inch(p.w)}`, p.t && `${inch(p.t)} thick`].filter(Boolean).join(", ") }), el("span", { className: "small soft", textContent: [p.m, p.e.length && `Edge band on ${many(p.e.length, "side")}`, p.s, p.c].filter(Boolean).join(" · ") }), p.k ? lazy("Holes and cuts", (x, b) => x.part(b, p.k)) : null);
    const lines = (l, none) => (l.length ? l : [soft(none)]), cut = (l, one) => { const g = el("div"); let n = 0; const more = () => { g.querySelector(".mv-more")?.remove(); g.append(...l.slice(n, n + 80).map(one)); n += 80; if (n < l.length) g.append(el("button", { className: "btn ghost mv-more", textContent: `Show more (${l.length - n} left)`, onclick: more })); }; more(); return g; };
    const V = {
      products: (w) => lines(o.products.filter((p) => hit(plain(`${p.i} ${p.n} ${p.r} ${p.c}`), w)).map((p) => { const own = by.get(p.l) ?? []; return el("details", { className: "mv-prod", ontoggle: (e) => { const x = e.currentTarget; if (x.open && !x.dataset.in) { x.dataset.in = 1; x.append(lazy("Picture and options", (m, b) => m.cabinet(b, p, o.id)), own.length ? cut(own, part) : soft("No parts listed.")); } } }, el("summary", {}, el("b", { textContent: `${p.i ? `${p.i}. ` : ""}${p.n}${p.q > 1 ? ` (${num(p.q)})` : ""}` }), el("span", { className: "small soft", textContent: [p.r, size(p), many(own.length, "part")].filter(Boolean).join(" · ") }), p.c ? el("span", { className: "small", textContent: p.c }) : null)); }), "No products match."),
      parts: (w) => { const l = o.parts.filter((p) => hit(plain(`${p.n} ${p.m} ${p.b} ${p.c} ${p.s}`), w)); return l.length ? [cut(l, part)] : [soft("No parts match.")]; },
      hardware: (w) => lines(o.hardware.filter((h) => hit(plain(`${h.n} ${h.c}`), w)).map((h) => el("div", { className: "mv-part" }, el("b", { textContent: `${num(h.q)}${h.u === 3 ? " ft" : ""} × ${h.n}` }), el("span", { className: "small soft", textContent: h.c ?? "" }))), "No hardware matches."),
      edge: (w) => lines(o.edge.filter((e) => hit(plain(e.n), w)).map((e) => el("div", { className: "mv-part" }, el("b", { textContent: e.n }), el("span", { textContent: `${num(e.f)} ft` }))), "No edge banding matches."),
      sheets: (w) => layout ? (layout.length ? layout.map((r, i) => run(r, i, w)) : [soft("This work order hasn't been laid out on sheets.")]) : (rpc("mv_layout", { p_id: o.id }).then((r) => { layout = r; if (cur === o.id && tabNow === "sheets") draw(); }).catch((e) => toast(e.message)), [soft("Loading the layouts…")]),
    };
    const draw = () => { fill(tabs, ...T.map(([k, t]) => el("button", { className: `chip${tabNow === k ? " on" : ""}`, ariaPressed: String(tabNow === k), textContent: t, onclick: () => { tabNow = k; draw(); } }))); fill(body, ...V[tabNow](words(f))); };
    fill(root, el("button", { className: "link", textContent: "‹ All work orders", onclick: back }), el("h2", { textContent: o.name || o.id }), el("p", { className: "small soft", textContent: [o.made && `Last processed ${day(o.made)}`, o.project && `Microvellum project: ${o.project}`, o.note].filter(Boolean).join(" · ") }),
      o.job_id ? el("button", { className: "link", textContent: `Open job ${o.job} ${o.job_name ?? ""}`, onclick: () => openJob(o.job_id) }) : null, labels && o.parts.length ? el("div", { className: "row wrap" }, el("button", { className: "btn ghost", textContent: "Print part labels", onclick: () => labels(o.id) })) : null, tabs, search, body); draw();
  }
  // One run of the optimizer. The newest is open and the earlier ones are folded. A work order can be run in pieces, so all of them stay.
  function run(r, i, w) {
    const s = r.sheets.filter((x) => hit(plain(`${x.n} ${x.f} ${x.p.map((p) => p[0]).join(" ")}`), w)), g = el("div", { className: "mv-sheets" }); let n = 0;
    const more = () => { g.querySelector(".mv-more")?.remove(); g.append(...s.slice(n, n + BIG.sheets).map(sheet)); n += BIG.sheets; if (n < s.length) g.append(el("button", { className: "btn ghost mv-more", textContent: `Show more sheets (${s.length - n} left)`, onclick: more })); };
    const x = el("details", { className: "mv-run", ontoggle: () => { if (x.open && !n && s.length) more(); } }, el("summary", {}, el("b", { textContent: r.name || "Layout" }), el("span", { className: "small soft", textContent: [many(s.length, "sheet"), day(r.made), i ? "earlier run" : ""].filter(Boolean).join(" · ") })), g);
    if (!i) { x.open = true; if (s.length && !n) more(); } return x;
  }
  const NS = "http://www.w3.org/2000/svg", svg = (t, a, text) => { const e = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };
  function sheet(s) {
    const L = Number(s.l) || 1, W = Number(s.w) || 1, thin = W < L / 12, H = thin ? L / 12 : W, ky = H / W, v = svg("svg", { viewBox: `-0.5 -0.5 ${L + 1} ${H + 1}`, role: "img", "aria-label": `Cut layout, ${s.n}` }); v.append(svg("rect", { x: 0, y: 0, width: L, height: H, class: "mv-board" }));
    for (const [n, x, y, l, w, scrap] of s.p) { const g = svg("g", {}), h = w * ky, fs = Math.min(3.2, h * .6, (l / Math.max(3, n?.length ?? 3)) * 1.6); g.append(svg("title", {}, `${n}, ${inch(l)} × ${inch(w)}`), svg("rect", { x, y: H - y * ky - h, width: l, height: h, class: scrap ? "mv-scrap" : "mv-piece" })); if (fs > 1.1) g.append(svg("text", { x: x + l / 2, y: H - y * ky - h / 2 + fs * .35, "font-size": fs, "text-anchor": "middle" }, n)); v.append(g); }
    const k = s.p.filter((p) => !p[5]).length; return el("figure", { className: "mv-sheet" }, v, el("figcaption", {}, el("b", { textContent: s.n }), el("span", { className: "small soft", textContent: [`${inch(s.l)} × ${inch(s.w)}`, many(k, "piece"), s.y ? `${Math.round(s.y * 100)}% used` : "", s.f && `file ${s.f}`].filter(Boolean).join(" · ") })));
  }
  // On a job's page: its Microvellum work orders, if it has any.
  async function job(at, id) { if (!at) return; fill(at); const r = await rpc("mv_list", { p_job: id }); if (!at.isConnected) return; const mkBtn = r?.can_make ? el("button", { className: "chip", textContent: "+ Make a Microvellum job file", onclick: async () => { try { const j = (await rpc("jobs_list", { p_all: true })).find((x) => x.id === id); at.closest("dialog")?.close(); cur = "file"; openTab(); mk(null, j); } catch (e) { toast(e.message); } } }) : null; const mf = el("div"), cf = el("div"), nf = el("div"), fl = el("div", {}, mf, cf, nf); X().then((x) => x.jobFiles(mf, id)).catch(() => {}); CV().then((x) => x.onJob(cf, id)).catch(() => {}); EN().then((x) => x.onJob(nf, id)).catch(() => {}); if (!r?.orders?.length) return fill(at, fl, mkBtn); const go = (o) => { const b = row(o); b.onclick = () => { at.closest("dialog")?.close(); cur = o.id; openTab(); open(o.id); }; return b; }; fill(at, el("details", { className: "card" }, el("summary", {}, el("b", { textContent: `In Microvellum (${many(r.orders.length, "work order")})` })), ...r.orders.map(go)), fl, mkBtn); }
  return { load, open, job, part: async (at, l) => (await X()).part(at, l), openFile: async (f, b) => (await X()).openFile(f, b) };
};
