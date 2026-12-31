// Pick a cabinet or part, see its drawing, set the size and finish, and get a draft price from our own numbers. Used by the quote and the website order test. (Tyler 12/30/2026)
// The prices live in the database, never here. If there's no good number, the price stays blank and it says why.
export default ({ el, fill, rpc, toast, money2, sales }) => {
  let all = null, cab = null; const last = { line: "", color: "", level: "retail", box: "white", edge: "door" };
  const get = async () => { cab ??= await import(`./drawcab.js${new URL(import.meta.url).search}`); all ??= await rpc("quick_products"); return all; };
  const picture = (code, size, shaker) => { const n = el("div", { className: "qq-pic" }); n.innerHTML = cab.draw(code, { ...size, shaker }); return n; };
  const shaker = (line) => all.lines.find((l) => l.key === line)?.kind === "shaker";
  const inches = (n) => { const a = Math.round(n * 16), i = Math.floor(a / 16); let s = a % 16, q = 16; while (s && s % 2 === 0) { s /= 2; q /= 2; } return s ? `${i ? `${i} ` : ""}${s}/${q}` : String(i); };
  // Takes 34.8125, 34 13/16 or 13/16, with or without the inch mark.
  const read = (t) => { const m = String(t).trim().replace(/["”]|in\.?$/g, "").trim().match(/^(\d*\.?\d+)?(?:(?:^|[\s-]+)(\d+)\/(\d+))?$/); if (!m || (m[1] == null && m[2] == null) || m[3] === "0") return NaN; return Number(m[1] ?? 0) + (m[2] ? m[2] / m[3] : 0); };

  // add(line) gets one finished quote line. customer: true hides our price levels and the math.
  async function pick({ add, customer = false, done = "Done" }) {
    const S = await sales(), D = await get(), { btn, lab, inp, sel, soft } = S, p = S.pop("Pick products", "sl-quote qq"), groups = [...new Set(D.products.map((x) => x.grp))]; let grp = groups[0], find = "", n = 0, seen = 0;
    const list = () => {
      p.h.textContent = "Pick products"; const grid = el("div", { className: "qq-grid" }), chips = el("div", { className: "chips qq-chips" });
      const show = () => { const w = find.toLowerCase().split(/\s+/).filter(Boolean), rows = D.products.filter((x) => w.length ? w.every((k) => `${x.name} ${x.code} ${x.grp}`.toLowerCase().includes(k)) : x.grp === grp);
        fill(chips, ...groups.map((g) => btn(g, `chip${!w.length && g === grp ? " on" : ""}`, () => { grp = g; find = f.value = ""; show(); })));
        fill(grid, ...rows.map((x) => el("button", { type: "button", className: "qq-card", onclick: () => one(x) }, picture(x.code, x, shaker(last.line)), el("b", { textContent: x.name }), x.how ? null : soft("No price yet"))), rows.length ? null : soft("Nothing by that name. Try one word, like sink or drawer.")); };
      const f = inp({ type: "search", value: find, placeholder: "Find one, like: 3 drawers", ariaLabel: "Find a product", oninput: () => { find = f.value; show(); } });
      fill(p.body, f, chips, grid, el("div", { className: "sl-foot" }, el("div", { className: "row wrap" }, btn(n ? `${done} (${n} added)` : done, n ? "btn" : "btn ghost", () => p.d.close())))); show(); p.d.scrollTo(0, 0);
    };
    const one = (x) => {
      p.h.textContent = x.name; const v = { w: x.w, h: x.h, d: x.d }, pic = el("div"), price = el("div", { className: "qq-price", ariaLive: "polite" }), warn = el("div", { className: "soft small" }); let qty = 1, tm; const cabinet = ["base", "wall", "tall"].includes(x.how), noFin = x.how === "top";
      const ask = () => ({ code: x.code, ...v, qty, ...(noFin ? {} : { line: last.line || null }), color: last.color, level: customer ? "retail" : last.level, ...(cabinet ? { box: last.box, edge: last.edge } : {}) }), bad = () => [...p.body.querySelectorAll(".bad")][0];
      const draw = () => { if (!bad()) fill(pic, picture(x.code, v, shaker(last.line))); const o = [["w", "wide"], ["h", "high"], ["d", "deep"]].filter(([k]) => x.built[k][0] != null && (v[k] < x.built[k][0] - 0.01 || v[k] > x.built[k][1] + 0.01)).map(([k, t]) => `${inches(x.built[k][0])}" to ${inches(x.built[k][1])}" ${t}`); warn.textContent = o.length ? `The ones we've built were ${o.join(", ")}.` : ""; };
      const say = (r) => { const k = r.pick ?? {}; fill(price, r.price == null ? el("b", { textContent: "No price" }) : el("b", { className: "qq-big", textContent: money2(r.price) }), r.price == null ? soft(`${k.why ?? ""} ${customer ? "We'd get back to you with one." : "You'll type the price on the quote."}`) : customer ? soft("each, before tax") : el("div", {}, el("span", { className: "qq-tag", textContent: "Draft price, check it" }), soft(k.how), k.note ? soft(k.note) : null, soft(`From: ${k.src}`))); };
      const look = () => { clearTimeout(tm); const me = ++seen; draw(); if (bad()) return fill(price, soft("Fix the size to see a price.")); if (!noFin && !last.line) return fill(price, soft("Pick a finish to see a price.")); tm = setTimeout(async () => { try { const r = await rpc("quick_price", { p: ask() }); if (me === seen) say(r); } catch (e) { if (me === seen) fill(price, soft(e.message)); } }, 350); };
      const size = (k, t) => { const f = inp({ value: inches(v[k]), inputMode: "text", ariaLabel: `${t} in inches`, oninput: () => { const z = read(f.value), ok = z > 0 && z <= 400; f.classList.toggle("bad", !ok); if (ok) v[k] = z; look(); } }); return lab(`${t}, inches`, f); };
      const drop = (k, t, o) => { const s = sel(o, last[k], { onchange: () => { last[k] = s.value; look(); } }); return lab(t, s); }, makers = [...new Set(D.lines.map((l) => l.maker))];
      const fin = el("select", { onchange: () => { last.line = fin.value; look(); } }, el("option", { value: "", textContent: "Pick one" }), ...makers.map((m) => el("optgroup", { label: m === "Reid" ? "Made here" : m }, ...D.lines.filter((l) => l.maker === m).map((l) => el("option", { value: l.key, textContent: l.name }))))); fin.value = last.line;
      const q = inp({ inputMode: "numeric", value: "1", ariaLabel: "How many", oninput: () => { const z = Number(q.value), ok = Number.isInteger(z) && z > 0 && z <= 1000; q.classList.toggle("bad", !ok); if (ok) qty = z; } }), step = (by) => btn(by > 0 ? "+" : "−", "btn ghost qq-step", () => { qty = Math.min(1000, Math.max(1, qty + by)); q.value = qty; q.classList.remove("bad"); }, { ariaLabel: by > 0 ? "One more" : "One less" });
      const back = () => { clearTimeout(tm); seen++; list(); };
      fill(p.body, btn("← All products", "link", back), el("div", { className: "qq-one" }, el("div", { className: "qq-form" }, pic, price, warn), el("div", { className: "qq-form" }, el("div", { className: "qq-3" }, size("w", "Width"), size("h", "Height"), size("d", "Depth")), noFin ? null : lab("Finish", fin),
        noFin ? null : lab("Color (optional)", inp({ value: last.color, maxLength: 100, placeholder: "Like: Arctic White", oninput: (e) => { last.color = e.target.value; } })), cabinet ? drop("box", "Inside of the cabinet", [["white", "White"], ["dark", "Black or gray"]]) : null, cabinet && !customer ? drop("edge", "Box edges", [["door", "Match the door"], ["box", "Match the box"]]) : null,
        customer ? null : drop("level", "Price level", [["retail", "Retail"], ["dealer", "Dealer"], ["showroom", "Showroom"]]), el("div", {}, el("div", { textContent: "How many" }), el("div", { className: "row qq-qty" }, step(-1), q, step(1))))),
        el("div", { className: "sl-foot" }, el("div", { className: "row wrap" }, btn(customer ? "Add to the order" : "Add to the quote", "btn", async () => { const b = bad(); if (b) { b.focus(); return toast("Check that number first."); } if (!noFin && !last.line && x.how) { fin.focus(); return toast("Pick a finish first."); } const r = await rpc("quick_price", { p: ask() }); add(r); n++; toast(r.price == null ? "Added. It still needs a price." : "Added"); back(); }), btn("Back", "btn ghost", back)))); look(); p.d.scrollTo(0, 0);
    };
    list();
  }
  return { pick, get, picture, shaker, inches };
};
