// Hardware lookup: our hardware part numbers matched to Richelieu, Würth and Häfele, with photos and prices.
export default ({ $, el, fill, rpc, toast, money2, fmtDate, openPart, canPart }) => {
  let d = null, tab = "m", who = "", q = "", sort = "name", max = 60, open = new Set(), pics = new Map();
  const M = [], N = [], root = $("hardware"), find = el("input", { type: "search", placeholder: "Name, our part number, supplier number or brand", autocomplete: "off", ariaLabel: "Find hardware" });
  const pick = el("select", { ariaLabel: "Sort" }, el("option", { value: "name", textContent: "By name" }), el("option", { value: "lo", textContent: "Cheapest first" }), el("option", { value: "hi", textContent: "Most expensive first" }));
  const tabs = el("div", { className: "chips" }), chips = el("div", { className: "chips" }), note = el("p", { className: "soft small" }), list = el("div");
  fill(root, el("h2", { textContent: "Hardware lookup" }), note, el("div", { className: "row" }, find, pick), tabs, chips, list);
  find.oninput = () => { q = find.value; max = 60; draw(); }; pick.onchange = () => { sort = pick.value; max = 60; draw(); };
  const plain = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""), store = (s) => (s ?? "").split(" ")[0];
  const copy = (t, what) => el("button", { className: "btn ghost", textContent: `Copy ${what}`, onclick: async (e) => { e.stopPropagation(); try { await navigator.clipboard.writeText(t); toast(`Copied ${t}`); } catch { toast(t); } } });
  const pic = (x) => { const src = pics.get(x.r); return el("span", { className: "hw-pic" }, src ? el("img", { src, alt: "", loading: "lazy" }) : el("span", { className: "soft small", textContent: x.ph ? "" : "No photo" })); };
  const more = (x) => { const web = /^https:\/\//.test(x.l ?? "") ? x.l : null;
    return el("div", { className: "hw-more" }, el("dl", {}, ...[["Supplier's name for it", x.sn], ["Price breaks / retail", x.qb], ["Pack", x.pk], ["Brand", x.b], ["Finish", x.f], ["Material", x.mt], ["Details", x.sp]].filter((a) => a[1]).flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })])),
      el("div", { className: "row" }, web ? el("a", { className: "btn ok", href: web, target: "_blank", rel: "noopener", textContent: `Open at ${store(x.s)}` }) : null, x.si ? copy(x.si, "supplier number") : null, x.p ? copy(x.p, "our number") : null, x.item && canPart() ? el("button", { className: "btn ghost", textContent: "See it in Inventory", onclick: () => openPart(x.item) }) : null)); };
  const hit = (x) => el("div", { className: "hw-item" }, el("button", { className: "hw-row", ariaExpanded: String(open.has(x.r)), onclick: () => { open.has(x.r) ? open.delete(x.r) : open.add(x.r); draw(); } }, pic(x),
    el("span", { className: "cab-main" }, el("b", { textContent: x.n }), el("span", { className: "small", textContent: `Ours ${x.p ?? "(none)"}` }), el("span", { className: "small", textContent: `${x.s} ${x.si}` }), el("span", { className: "small soft", textContent: x.sn ?? "" })),
    el("span", { className: "hw-price" }, el("b", { textContent: x.pr != null ? money2(x.pr) : "No price" }), el("span", { className: "small soft", textContent: x.pr != null ? (x.u ?? "") : "" }))), open.has(x.r) ? more(x) : null);
  const miss = (x) => el("div", { className: "hw-item hw-miss" }, el("span", { className: "cab-main" }, el("b", { textContent: x.n }), el("span", { className: "small", textContent: [`Ours ${x.p ?? "(none)"}`, x.mf].filter(Boolean).join(" · ") }), el("span", { className: "small soft", textContent: (x.w ?? "").replace(/^Part # not found at .*/, "Not at Richelieu, Würth or Häfele").replace(/^No real part # to search/, "No real part number to look up") })), x.item && canPart() ? el("button", { className: "btn ghost", textContent: "See it in Inventory", onclick: () => openPart(x.item) }) : null);
  function draw() {
    const src = tab === "m" ? M : N, key = (x) => (tab === "m" ? x.s : x.mf) || "No maker listed", words = plain(q).trim().split(/\s+/).filter(Boolean), ok = (x) => words.every((w) => x.h.includes(w));
    fill(tabs, ...[["m", "Found at a supplier", M], ["n", "Not found", N]].map(([k, t, l]) => el("button", { className: `chip${tab === k ? " on" : ""}`, ariaPressed: String(tab === k), textContent: `${t} (${l.filter(ok).length})`, onclick: () => { tab = k; who = ""; max = 60; draw(); } })));
    const c = {}; for (const x of src) c[key(x)] = (c[key(x)] ?? 0) + 1; const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 12);
    fill(chips, ...[["", "All"], ...top.map(([k, n]) => [k, `${k} (${n})`])].map(([k, t]) => el("button", { className: `chip${who === k ? " on" : ""}`, ariaPressed: String(who === k), textContent: t, onclick: () => { who = k; max = 60; draw(); } })));
    pick.hidden = tab !== "m"; const l = src.filter((x) => (!who || key(x) === who) && ok(x)); if (tab === "m" && sort !== "name") l.sort((a, b) => sort === "lo" ? (a.pr ?? 1e9) - (b.pr ?? 1e9) : (b.pr ?? -1) - (a.pr ?? -1));
    const other = l.length ? 0 : (tab === "m" ? N : M).filter(ok).length;
    fill(list, l.length ? el("p", { className: "soft small", textContent: `${l.length} of ${src.length} parts` }) : el("p", { className: "soft", textContent: other ? `Nothing here. ${other} under "${tab === "m" ? "Not found" : "Found at a supplier"}".` : "No parts match that." }), ...l.slice(0, max).map(tab === "m" ? hit : miss),
      l.length > max ? el("button", { className: "btn ghost", textContent: `Show more (${l.length - max} left)`, onclick: () => { max += 120; draw(); } }) : null);
  }
  async function load() {
    if (d) return draw();
    fill(list, el("p", { className: "soft", textContent: "Loading…" })); d = await rpc("hw_list");
    for (const x of d.rows) { x.h = plain([x.n, x.p, x.s, x.si, x.sn, x.b, x.f, x.mt, x.sp, x.mf].filter(Boolean).join(" ")); (x.s ? M : N).push(x); }
    note.textContent = `Our hardware part numbers matched to Richelieu, Würth and Häfele. Most prices are from 11/9/26. Newer ones show their own date. Check the supplier's site before you order.`; draw();
    rpc("hw_photos").then((r) => { for (const p of r) for (const n of p.rows) pics.set(n, p.img); draw(); }).catch(() => {});
  }
  return { load };
};
