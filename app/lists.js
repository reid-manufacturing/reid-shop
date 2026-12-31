// Lists: the master list of every part and material, with its photo, part numbers, places to buy and prices. Other sections read from it.
export default ({ $, el, fill, rpc, toast, money2, fmtDate, openPart, openCard }) => {
  let d = null, by = new Map(), kids = new Map(), cur = "all", q = "", flt = "", sort = "name", max = 60, sel = null, vendors = null, tm = 0;
  const thumbs = new Map(), asked = new Set(), opened = new Set(), root = $("lists"), dlg = el("dialog", { className: "page ml-dlg" }); document.body.append(dlg);
  const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), tight = (s) => plain(s).replace(/[^a-z0-9]/g, "");
  const find = el("input", { type: "search", placeholder: "Name, part number, maker or supplier", autocomplete: "off", ariaLabel: "Find a material" });
  const pick = el("select", { ariaLabel: "Sort" }, ...[["name", "By name"], ["lo", "Cheapest first"], ["hi", "Most expensive first"]].map(([value, textContent]) => el("option", { value, textContent })));
  const head = el("h2"), about = el("p", { className: "soft small" }), tree = el("nav", { className: "ml-tree", ariaLabel: "Lists" }), jump = el("select", { className: "ml-jump", ariaLabel: "Which list" }), chips = el("div", { className: "chips" }), grid = el("div", { className: "ml-grid" }), more = el("div"), acts = el("div", { className: "row" });
  fill(root, el("div", { className: "row between" }, head, acts), about, el("div", { className: "ml-wrap" }, tree, el("div", { className: "ml-main" }, jump, el("div", { className: "row" }, find, pick), chips, grid, more)));
  find.oninput = () => { clearTimeout(tm); tm = setTimeout(() => { q = find.value; max = 60; draw(); }, 120); }; pick.onchange = () => { sort = pick.value; max = 60; draw(); }; jump.onchange = () => go(jump.value);
  const EST = "est", under = (k) => [k, ...(kids.get(k) ?? []).map((x) => x.k)], isEst = (k) => k === EST || by.get(k)?.up === EST;
  const inList = (k) => { if (k === "all") return d.items.filter((x) => !isEst(x.l)); const s = new Set(under(k)); return d.items.filter((x) => s.has(x.l)); };
  const price = (x) => (x.c != null ? `${money2(x.c)}${x.u ? ` ${x.u.toLowerCase() === "each" ? "each" : `per ${x.u.toLowerCase()}`}` : ""}` : "No price yet");
  const F = [["", "Everything", () => true], ["nf", "No photo", (x) => !x.f], ["nl", "No buy link", (x) => !x.w], ["np", "No price", (x) => x.c == null], ["two", "2 or more places", (x) => x.np > 1], ["k", "Has a kanban card", (x) => x.k], ["q", "In stock", (x) => x.q > 0], ["ck", "Needs a look", (x) => x.ck]];
  function menu() { document.querySelectorAll("#gb-lists button").forEach((b) => b.classList.toggle("on", !root.hidden && b.dataset.list === (by.get(cur)?.up ?? cur))); }
  function go(k) { cur = k; max = 60; flt = ""; const up = by.get(k)?.up; if (up) opened.add(up); else if (k !== "all") opened.add(k); draw(); menu(); history.replaceState(null, "", k === "all" ? location.pathname : `${location.pathname}#list=${k}`); }
  function drawTree() {
    const n = {}; for (const x of d.items) { n[x.l] = (n[x.l] ?? 0) + 1; const u = by.get(x.l)?.up; if (u) n[u] = (n[u] ?? 0) + 1; }
    const row = (l, sub) => { const c = l.k === "all" ? inList("all").length : n[l.k] ?? 0, has = kids.get(l.k)?.length, op = opened.has(l.k);
      return el("div", { className: `ml-t${sub ? " sub" : ""}${cur === l.k ? " on" : ""}` }, has ? el("button", { className: "ml-fold", ariaExpanded: String(op), ariaLabel: `${op ? "Fold" : "Open"} ${l.n}`, textContent: op ? "▾" : "▸", onclick: () => { op ? opened.delete(l.k) : opened.add(l.k); drawTree(); } }) : el("span", { className: "ml-fold" }), el("button", { className: "ml-name", ariaCurrent: cur === l.k ? "true" : null, onclick: () => go(l.k) }, el("span", { textContent: l.n }), el("span", { className: "soft small", textContent: c.toLocaleString() }))); };
    const top = [{ k: "all", n: "All materials" }, ...d.lists.filter((l) => !l.up)];
    fill(tree, ...top.flatMap((l) => [row(l), ...(opened.has(l.k) ? (kids.get(l.k) ?? []).map((s) => row(s, 1)) : [])]));
    fill(jump, ...top.flatMap((l) => [el("option", { value: l.k, textContent: l.n, selected: cur === l.k }), ...(kids.get(l.k) ?? []).map((s) => el("option", { value: s.k, textContent: `\u2003${s.n} (${n[s.k] ?? 0})`, selected: cur === s.k }))]));
  }
  // Products we sell have no photos, so they get a drawing that says it's a drawing.
  const drawing = (part, box) => { import(`./drawcab.js${new URL(import.meta.url).search}`).then((m) => { box.innerHTML = m.draw(part); box.classList.add("qq-pic"); }).catch(() => {}); return box; }, sold = (p) => /^MV /.test(p ?? "");
  const pic = (x) => !x.f && sold(x.p) ? drawing(x.p, el("span", { className: "ml-pic" })) : el("span", { className: "ml-pic" }, thumbs.get(x.f) ? el("img", { src: thumbs.get(x.f), alt: "" }) : el("span", { className: "soft small", textContent: x.f ? "" : "No photo yet" }));
  const tidy = (n, ...nums) => { const m = n.match(/^(.*\S)\s*\[([^\]]+)\]\s*$/); return m && nums.some((v) => v && tight(v) === tight(m[2])) ? m[1] : n; }; // the number is on its own line
  const card = (x) => { const p = pic(x); if (x.f) p.dataset.f = x.f; return el("button", { className: "ml-card", onclick: () => open(x.i) }, p, el("span", { className: "ml-in" }, el("b", { textContent: tidy(x.n, x.m, x.p) }), el("span", { className: "small", textContent: x.m || x.p || "No part number" }), el("span", { className: "small soft", textContent: [x.b, x.v && x.v !== x.b ? x.v : null].filter(Boolean).join(" · ") || "No supplier yet" }), el("span", { className: "row between small" }, el("b", { textContent: price(x) }), x.ck ? el("span", { className: "pill ml-warn", textContent: "Needs a look" }) : x.q > 0 ? el("span", { className: "soft", textContent: `${x.q} here` }) : null))); };
  function draw() {
    if (!d) return; const l = by.get(cur), all = inList(cur); head.textContent = l?.n ?? "Master materials list";
    about.textContent = isEst(cur) ? "Placeholder items used for estimating. They aren't real parts, so they don't have photos." : "One list of every part we use. Hardware pulls, kanban, inventory and Reid Buy all read from it.";
    fill(acts, d.can_edit ? el("button", { className: "btn ok", textContent: "Add an item", onclick: addItem }) : null, d.can_edit ? el("button", { className: "btn ghost", textContent: "New list", onclick: addList }) : null);
    const w = plain(q).trim().split(/\s+/).filter(Boolean), whole = tight(q), ok = (x) => !w.length || w.every((a) => x.h.includes(a)) || (whole.length > 3 && x.t.includes(whole)), m = all.filter(ok);
    fill(chips, ...F.map(([k, t, f]) => [k, t, m.filter(f).length]).filter(([k, , n]) => !k || n || flt === k).map(([k, t, n]) => el("button", { className: `chip${flt === k ? " on" : ""}`, ariaPressed: String(flt === k), textContent: `${t} (${n.toLocaleString()})`, onclick: () => { flt = k; max = 60; draw(); } })));
    const s = m.filter(F.find((f) => f[0] === flt)[2]); if (sort !== "name") s.sort((a, b) => sort === "lo" ? (a.c ?? 1e9) - (b.c ?? 1e9) : (b.c ?? -1) - (a.c ?? -1));
    const other = s.length || !w.length || cur === "all" ? 0 : inList("all").filter(ok).length;
    fill(grid, ...s.slice(0, max).map(card)); if (!s.length) fill(grid, el("p", { className: "soft", textContent: "Nothing here matches that." }), other ? el("button", { className: "btn ghost", textContent: `Look in all materials (${other})`, onclick: () => go("all") }) : null);
    fill(more, s.length > max ? el("button", { className: "btn ghost", textContent: `Show more (${(s.length - max).toLocaleString()} left)`, onclick: () => { max += 60; draw(); } }) : null);
    drawTree(); getThumbs([...new Set(s.slice(0, max).map((x) => x.f).filter((f) => f && !thumbs.has(f) && !asked.has(f)))]);
  }
  async function getThumbs(l) {
    l.forEach((f) => asked.add(f));
    await Promise.all(Array.from({ length: Math.ceil(l.length / 45) }, (_, n) => l.slice(n * 45, n * 45 + 45)).map(async (part) => { try { for (const [f, src] of Object.entries(await rpc("mat_thumbs", { p_files: part }))) thumbs.set(f, src); } catch (_) { part.forEach((f) => asked.delete(f)); } }));
    for (const p of grid.querySelectorAll(".ml-pic[data-f]")) if (!p.querySelector("img") && thumbs.get(p.dataset.f)) fill(p, el("img", { src: thumbs.get(p.dataset.f), alt: "" }));
  }
  async function load(want) {
    if (want) { cur = want; const u = by.get(want)?.up; if (u) opened.add(u); }
    menu(); if (d && !want) draw(); else if (!d) fill(grid, el("p", { className: "soft", textContent: "Loading…" }));
    const r = await rpc("mat_list"); by = new Map(r.lists.map((l) => [l.k, l])); kids = new Map(); for (const l of r.lists) if (l.up) (kids.get(l.up) ?? kids.set(l.up, []).get(l.up)).push(l);
    for (const x of r.items) { x.h = plain([x.n, x.p, x.m, x.b, x.v, x.s, x.k, by.get(x.l)?.n].filter(Boolean).join(" ")); x.t = tight([x.n, x.p, x.m, x.s].filter(Boolean).join("|")); }
    d = r; if (cur !== "all" && !by.has(cur)) cur = "all"; if (cur !== "all") opened.add(by.get(cur).up ?? cur); draw(); menu();
  }
  // ---------- One item ----------
  const say = (e) => toast(e.message), when = (t) => (t ? fmtDate(t.slice(0, 10)) : ""), unitKey = (u) => ((u ?? "each").toLowerCase().replace(/^(ea|each|per each|piece|pc)$/, "each"));
  const copy = (t) => el("button", { className: "link", textContent: t, title: "Copy", onclick: async () => { try { await navigator.clipboard.writeText(t); toast(`Copied ${t}`); } catch { toast(t); } } });
  const save = async (p, msg) => { await rpc("mat_save", { p }); if (msg) toast(msg); await open(p.id); load().catch(() => {}); };
  const btn = (t, f, cls = "btn ghost") => el("button", { className: cls, type: "button", textContent: t, onclick: async (e) => { e.target.disabled = true; try { await f(); } catch (x) { say(x); } e.target.disabled = false; } });
  const inp = (v, o = {}) => el("input", { value: v ?? "", autocomplete: "off", ...o }), lab = (t, n) => el("label", { className: "ml-f" }, el("span", { className: "small", textContent: t }), n);
  const listPick = (v) => el("select", {}, ...d.lists.filter((l) => !l.up).flatMap((l) => [el("option", { value: l.k, textContent: l.n, selected: v === l.k }), ...(kids.get(l.k) ?? []).map((s) => el("option", { value: s.k, textContent: `\u2003${s.n}`, selected: v === s.k }))]));
  const top = (t) => el("div", { className: "row between ml-top" }, el("h2", { textContent: t, style: "margin:0" }), el("button", { className: "link", textContent: "Close", onclick: () => dlg.close() }));
  dlg.addEventListener("close", () => { sel = null; if (/#mat=/.test(location.hash)) history.replaceState(null, "", location.pathname); });
  async function shrink(f) {
    const b = await createImageBitmap(f).catch(() => { throw new Error("That picture didn't open. Try a JPG or take a new one."); });
    const at = (mx, qy) => { const k = Math.min(1, mx / Math.max(b.width, b.height)), c = el("canvas", { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", qy); };
    return { data: at(1000, .82), thumb: at(170, .75) };
  }
  function photo(i) {
    const file = el("input", { type: "file", accept: "image/*", style: "display:none", onchange: async (e) => { const f = e.target.files[0]; if (!f) return; try { toast("Saving the photo…"); await save({ op: "photo", id: i.id, ...(await shrink(f)) }, "Photo saved. It shows everywhere this part is used."); } catch (x) { say(x); } } });
    return el("div", { className: "ml-photo" }, i.photo ? el("img", { src: i.photo, alt: i.photo_what || i.name }) : sold(i.part) ? drawing(i.part, el("div", {})) : el("div", { className: "ml-none soft", textContent: "No photo yet" }), i.photo_note ? el("p", { className: "small ml-note", textContent: i.photo_note }) : null, i.photo_from ? el("p", { className: "small soft", textContent: `Photo from ${i.photo_from}` }) : null,
      d.can_edit ? el("div", { className: "row" }, file, btn(i.photo ? "Change photo" : "Add a photo", async () => file.click()), i.photo ? btn("Wrong photo", () => save({ op: "bad_photo", id: i.id }, "Took it off. It won't come back by itself.")) : null) : null);
  }
  function places(i) {
    const L = (i.places ?? []).map((p) => { const web = p.web != null, c = web ? p.web : p.paid; return { ...p, c, u: web ? p.web_unit ?? i.unit : i.unit, when: web ? p.web_on : p.paid_on, how: web ? "" : c != null ? "what we paid" : "" }; }).concat((i.web ?? []).map((w) => ({ other: true, name: w.site, url: w.url, num: w.part, c: w.price, u: w.unit ?? i.unit, when: w.on, how: "", note: w.note })));
    const c = L.filter((p) => p.c > 0); for (const p of L) if (!(p.c > 0)) p.c = null; // a zero means nobody typed a price
    const same = c.length > 1 && c.every((p) => unitKey(p.u) === unitKey(c[0].u)), lo = same ? Math.min(...c.map((p) => p.c)) : null;
    const row = (p) => el("div", { className: `ml-place${!p.other && p.v === i.pref ? " pref" : ""}` }, el("div", { className: "ml-in" }, el("b", { textContent: p.name }), el("span", { className: "row small" }, !p.other && p.v === i.pref ? el("span", { className: "pill", textContent: "Usual place" }) : p.other ? el("span", { className: "pill", textContent: "Other store" }) : null, lo != null && p.c === lo ? el("span", { className: "pill ml-good", textContent: "Cheapest" }) : null), p.num ? el("span", { className: "small" }, "Their number: ", copy(p.num)) : null, p.note && p.other ? el("span", { className: "small soft", textContent: p.note }) : null),
      el("div", { className: "ml-cost" }, el("b", { textContent: p.c != null ? money2(p.c) : "No price yet" }), el("span", { className: "small soft", textContent: p.c != null ? [unitKey(p.u) === "each" ? "each" : `per ${p.u.toLowerCase()}`, p.how, when(p.when)].filter(Boolean).join(" · ") : "" })),
      el("div", { className: "row" }, p.url ? el("a", { className: "btn ok", href: p.url, target: "_blank", rel: "noopener", textContent: "Buy page" }) : null, d.can_edit && !p.other && p.v !== i.pref ? btn("Make usual", () => save({ op: "prefer", id: i.id, vendor: p.v }, `${p.name} is the usual place now.`)) : null, d.can_edit && !p.other ? btn("Change", () => placeForm(i, p)) : null));
    return el("section", {}, el("h3", { textContent: "Where to buy it" }), ...L.map(row), !L.length ? el("p", { className: "soft", textContent: "No place to buy it yet." }) : null, c.length > 1 && !same ? el("p", { className: "small soft", textContent: "Some of these are priced by a different unit or pack, so no cheapest is marked." }) : null, d.can_edit ? btn("Add a place", () => placeForm(i)) : null);
  }
  async function placeForm(i, p) {
    vendors ??= await rpc("mat_vendors"); const v = el("select", { disabled: !!p }, el("option", { value: "", textContent: "Pick a place" }), ...vendors.map((x) => el("option", { value: x.id, textContent: x.name, selected: x.id === p?.v }))), num = inp(p?.num), url = inp(p?.url, { type: "url", placeholder: "https://" }), pr = inp(p?.web, { type: "number", step: "0.0001", min: "0", inputMode: "decimal" });
    fill(dlg, top(p ? p.name : "Add a place to buy it"), el("p", { className: "soft", textContent: i.name }), lab("Place", v), lab("Their part number", num), lab("Link to the page to buy it", url), lab(`Price per ${i.unit ?? "each"}`, pr), el("div", { className: "row" }, btn("Save", () => save({ op: "place", id: i.id, vendor: v.value || null, num: num.value, url: url.value, price: pr.value }, "Saved."), "btn ok"), btn("Cancel", () => open(i.id))));
  }
  function editForm(i) {
    const n = inp(i.name), mp = inp(i.maker_part), mk = inp(i.maker), un = inp(i.unit), ls = listPick(i.list), ab = el("textarea", { rows: 3, value: i.about ?? "" }), sp = el("textarea", { rows: 4, value: i.specs ?? "" });
    const was = { name: i.name, maker_part: i.maker_part ?? "", maker: i.maker ?? "", unit: i.unit ?? "", list: i.list, about: i.about ?? "", specs: i.specs ?? "" };
    fill(dlg, top("Change this item"), lab("Name", n), lab("Maker's part number", mp), lab("Maker", mk), lab("Unit", un), lab("List", ls), lab("What it is", ab), lab("Details", sp), el("div", { className: "row" }, btn("Save", () => { const now = { name: n.value, maker_part: mp.value, maker: mk.value, unit: un.value, list: ls.value, about: ab.value, specs: sp.value }, ch = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== was[k])); return Object.keys(ch).length ? save({ op: "edit", id: i.id, ...ch }, "Saved. It changes everywhere this part is used.") : open(i.id); }, "btn ok"), btn("Cancel", () => open(i.id))));
  }
  function addItem() {
    const n = inp(""), mp = inp(""), ls = listPick(cur === "all" ? "hwother" : cur);
    fill(dlg, top("Add an item"), lab("Name", n), lab("Maker's part number", mp), lab("List", ls), el("p", { className: "small soft", textContent: "You can add the photo, places and prices next." }), btn("Add it", async () => { const r = await rpc("mat_save", { p: { op: "new", name: n.value, maker_part: mp.value, list: ls.value } }); toast(r.had ? "We already have that one. Here it is." : "Added."); await load(); await open(r.id); }, "btn ok")); if (!dlg.open) dlg.showModal();
  }
  function addList() {
    const n = inp(""), up = el("select", {}, el("option", { value: "", textContent: "On its own" }), ...d.lists.filter((l) => !l.up).map((l) => el("option", { value: l.k, textContent: `Inside ${l.n}`, selected: l.k === cur })));
    fill(dlg, top("New list"), lab("Name", n), lab("Where it goes", up), btn("Make the list", async () => { const r = await rpc("mat_save", { p: { op: "new_list", name: n.value, parent: up.value } }); dlg.close(); await load(r.key); toast("List made. Open an item and tap Change to put it here."); }, "btn ok")); if (!dlg.open) dlg.showModal();
  }
  const facts = (i) => el("dl", { className: "ml-dl" }, ...[["Our number", i.part && copy(i.part)], ["Maker's number", i.maker_part && copy(i.maker_part)], ["Maker", i.maker], ["List", by.get(i.list)?.n], ["Sold by", i.unit], ["On hand", i.on_hand != null ? String(i.on_hand) : null], ["Last known cost", i.cost != null ? money2(i.cost) + (i.cost_note && i.cost_note !== "Innergy" ? ` (${i.cost_note})` : "") : null], ["Name in Microvellum", (i.names ?? []).join(", ")], ["What it is", i.about], ["Details", i.specs]].filter((a) => a[1]).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, v)]));
  const checks = (i) => (i.checks ?? []).map((c) => el("div", { className: "card ml-check" }, el("b", { textContent: "Needs a look" }), el("p", { textContent: c.why }), c.other_name ? el("p", {}, "The other one: ", el("button", { className: "link", textContent: c.other_name, onclick: () => open(c.other).catch(say) })) : null, d.can_edit ? el("div", { className: "row" }, c.other ? btn("Same part, join them", () => save({ op: "check", id: i.id, check: c.id, answer: "same" }, "Joined.")) : null, btn(c.other ? "Different parts" : "It's fine now", () => save({ op: "check", id: i.id, check: c.id, answer: "different" }, "Got it."))) : null));
  async function open(id) {
    if (!d) await load(); const i = await rpc("mat_item", { p_id: id }); sel = i;
    fill(dlg, top(i.name), ...checks(i), el("div", { className: "ml-two" }, photo(i), el("div", {}, facts(i), el("div", { className: "row" }, d.can_edit ? btn("Change", async () => editForm(i)) : null, ...(i.cards ?? []).map((c) => btn(`Kanban card ${c.no}`, async () => { dlg.close(); openCard(c.no); })), i.on_hand != null && d.can_part ? btn("See it in Inventory", async () => { dlg.close(); await openPart(i.id); }) : null))), places(i),
      i.buys?.length ? el("section", {}, el("h3", { textContent: "Last times we bought it" }), ...i.buys.map((b) => el("div", { className: "row between small ml-buy" }, el("span", { textContent: [when(b.at), b.vendor, b.po].filter(Boolean).join(" · ") }), el("span", { textContent: `${b.qty} ${b.unit ?? ""} at ${money2(b.cost)}` })))) : null);
    if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; history.replaceState(null, "", `${location.pathname}#mat=${id}`);
  }
  return { load, open, go: (k) => load(k), menu };
};
