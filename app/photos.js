// Job photos: every photo on every job, for staff. 12/30/2026
export default ({ $, el, fill, rpc, toast, when, openJob, files }) => {
  let d, q = "", show = "all", n = 60; const small = new Map(); let seen;
  const list = () => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return d.rows.filter((r) => (show === "star" ? r.star : show === "hide" ? r.hide : !r.hide) && w.every((x) => `${r.no} ${r.jn} ${r.cust} ${r.cap ?? ""} ${r.name}`.toLowerCase().includes(x))); };
  async function pics(box) { const want = [...box.querySelectorAll("[data-l]")].filter((b) => !small.has(b.dataset.l)).map((b) => +b.dataset.l); for (let k = 0; k < want.length; k += 24) { try { for (const [i, s] of Object.entries(await rpc("photos_small", { p_links: want.slice(k, k + 24) }))) small.set(i, s); } catch { return; } put(box); } put(box); }
  const put = (box) => box.querySelectorAll("[data-l]").forEach((b) => { const s = small.get(b.dataset.l); if (s && !b.firstChild) b.append(el("img", { src: s, alt: "", loading: "lazy" })); });
  function draw() {
    const L = list(), jobs = new Map(); for (const r of L.slice(0, n)) jobs.set(r.job, [...(jobs.get(r.job) ?? []), r]); const out = $("phOut"), chip = (k, t) => el("button", { type: "button", className: `chip${show === k ? " on" : ""}`, ariaPressed: String(show === k), textContent: t, onclick: () => { show = k; n = 60; draw(); } });
    fill($("phChips"), chip("all", `All (${d.rows.filter((r) => !r.hide).length})`), chip("star", `★ Best (${d.rows.filter((r) => r.star).length})`), d.rows.some((r) => r.hide) ? chip("hide", "Put away") : null);
    const mark = async (r, what, on, say) => { await rpc("photo_mark", { p_id: r.id, p_what: what, p_on: on }); r[what] = on; draw(); if (say) toast(say, { label: "Undo", run: () => mark(r, what, !on) }); };
    fill(out, ...[...jobs.values()].map((R) => el("section", { className: "ph-job" }, el("div", { className: "row between wrap" }, el("h3", { textContent: R[0].jn || R[0].no }), el("button", { type: "button", className: "link small", textContent: "Open the job", onclick: () => openJob(R[0].job) })), el("div", { className: "ph-grid" }, ...R.map((r) => { const b = el("button", { type: "button", className: "ph-pic", ariaLabel: `Photo ${r.cap ?? r.name}`, onclick: async () => { const all = L.map((x) => ({ link: x.link, id: x.id, name: x.name, caption: x.cap ?? x.jn, photo: true, thumb: small.get(String(x.link)), at: x.at, wo: x.no })); (await files()).look(all.find((x) => x.link === r.link), all); } }); b.dataset.l = r.link;
        return el("div", { className: "ph-one" }, b, d.can_star ? el("button", { type: "button", className: `ph-star${r.star ? " on" : ""}`, textContent: r.star ? "★" : "☆", ariaLabel: r.star ? "Take off the best list" : "Mark as one of the best", onclick: () => mark(r, "star", !r.star).catch((e) => toast(e.message)) }) : null, d.can_star ? el("button", { type: "button", className: "ph-x", textContent: r.hide ? "Bring back" : "Put away", onclick: () => mark(r, "hide", !r.hide, r.hide ? null : "Put away. It's still on the job.").catch((e) => toast(e.message)) }) : null); })))),
      L.length > n ? el("button", { type: "button", className: "btn ghost", textContent: `Show more (${L.length - n} left)`, onclick: () => { n += 60; draw(); } }) : null, !L.length ? el("p", { className: "soft", textContent: q ? "No photos match that." : "No photos here yet. Add them on a job with Take a photo." }) : null);
    pics(out);
  }
  async function load() {
    const box = $("photos"); if (!$("phOut")) { const f = el("input", { type: "search", placeholder: "Find a job, customer or word", ariaLabel: "Find photos", oninput: () => { q = f.value; n = 60; clearTimeout(seen); seen = setTimeout(draw, 200); } }); fill(box, el("h2", { textContent: "Job photos" }), el("p", { className: "soft small", textContent: "Only people who work here can see these." }), f, el("div", { id: "phChips", className: "chips" }), el("div", { id: "phOut" }, el("p", { className: "soft", textContent: "Loading…" }))); }
    d = await rpc("photos_home"); d.rows ??= []; draw();
  }
  return { load };
};
