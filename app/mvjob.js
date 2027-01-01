// Make a Microvellum job file: pick a job, pick cabinets, type sizes, download. A person imports the file in Microvellum. (Tyler 12/31/2026)
export default ({ root, el, fill, rpc, toast, inch, back }) => {
  const soft = (t) => el("p", { className: "soft small", textContent: t }), plain = (s) => (s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(), words = (s) => plain(s).split(" ").filter(Boolean);
  // "34 13/16", "34-13/16", 13/16 or 34.8125 all work.
  const size = (s) => { const m = String(s ?? "").replace(/["”″]|in\b/g, "").trim().match(/^(\d+(?:\.\d+)?|\.\d+)?(?:(?:^|[\s-]+)(\d+)\/(\d+))?$/); if (!m || (m[1] == null && m[2] == null) || m[3] === "0") return null; const v = Number(m[1] ?? 0) + (m[2] ? m[2] / m[3] : 0); return v > 0 && v <= 200 ? v : null; };
  const show = (v) => (v == null ? "" : inch(v).replace(/"$/, ""));
  let cabs = [], more = [], jobs = null, F = null, dirty = false, saveT = 0, saving = null, turn = 0;

  async function open(id, job) {
    const me = ++turn; clearTimeout(saveT); dirty = false; saving = null; fill(root, soft("Loading…")); scrollTo(0, 0);
    try { const d = await rpc("mv_file_get", { p_id: id ?? null }); if (me !== turn) return; cabs = d.cabs ?? []; more = d.more ?? []; F = d.file ?? { id: null, name: "", material: "", lines: [], job_id: null, job: "" }; } catch (e) { toast(e.message); return back(); }
    F.lines = F.lines.map((l) => ({ ...l })); if (job && !F.id) setJob(job); draw();
  }
  const setJob = (j) => { F.job_id = j.id; F.job = `${j.job_number} ${j.name ?? ""}`.trim(); if (!F.name || F.auto) { F.name = F.job.replace(/^P-/, "").replace(/[<>:"/\\|?*]/g, " ").slice(0, 100); F.auto = true; } };
  const title = (t) => { const c = cabs.find((x) => x.t === t); return c ? c.n : t; };
  const bad = (l) => ["w", "h", "d"].filter((k) => !l[k]).length || !(l.q >= 1 && l.q <= 500);
  // Outside anything we've built is worth a second look. It isn't an error.
  const odd = (l) => { const b = cabs.find((x) => x.t === l.t)?.b; if (!b) return ""; const N = { w: "wide", h: "high", d: "deep" }; return ["w", "h", "d"].filter((k) => l[k] && b[k] && (l[k] < b[k][0] * .8 || l[k] > b[k][1] * 1.2)).map((k) => `We've built these ${show(b[k][0])} to ${show(b[k][1])} inches ${N[k]}.`).join(" "); };

  const say = el("span", { className: "soft small", role: "status" });
  function touch() { dirty = true; say.textContent = "Not saved yet"; clearTimeout(saveT); saveT = setTimeout(() => save().catch(() => {}), 1200); }
  async function save() {
    clearTimeout(saveT); if (saving) { await saving.catch(() => {}); }
    if (!dirty) return; if (!F.name.trim() || !F.lines.length) { say.textContent = "Saves once it has a name and a cabinet"; return; } if (F.lines.some(bad)) { say.textContent = "Saves once every size is filled in"; return; }
    const at = F; dirty = false; saving = rpc("mv_file_save", { p: { id: F.id, name: F.name, job_id: F.job_id, material: F.material, lines: F.lines } });
    try { at.id = await saving; if (F === at) say.textContent = dirty ? "Not saved yet" : "Saved"; } catch (e) { dirty = true; if (F === at) say.textContent = e.message; throw e; } finally { saving = null; }
  }

  function picker() {
    const list = el("div", { className: "mj-hits" }), inp = el("input", { type: "search", placeholder: "Add a cabinet: base 3 drawer, sink, U 2DO…", autocomplete: "off", ariaLabel: "Add a cabinet" });
    const hits = () => { const w = words(inp.value); if (!w.length) return []; const has = (t) => { const k = ` ${t} `; return w.every((x) => k.includes(` ${x}`)); };
      return [...cabs.filter((c) => has(plain(`${c.n} ${c.t} ${c.g}`))), ...more.filter((t) => has(plain(t))).map((t) => ({ t, n: t, raw: true }))].slice(0, 12); };
    const add = (c) => { const last = F.lines.at(-1); F.lines.push({ t: c.t, q: 1, w: c.w ?? null, h: c.h ?? null, d: c.d ?? null, r: last?.r ?? "", c: "" }); touch(); draw(); const row = root.querySelector(".mj-line:last-of-type"); row?.scrollIntoView({ block: "nearest" }); row?.querySelector(".mj-w")?.select(); };
    const drawHits = () => { const h = hits(); fill(list, ...h.map((c) => el("button", { type: "button", className: "mj-hit", onclick: () => add(c) }, el("b", { textContent: c.n }), el("span", { className: "small soft", textContent: c.raw ? "Not used much. Type its size." : `${c.t.trim()} · ${show(c.w)} wide, ${show(c.h)} high, ${show(c.d)} deep` }))), !h.length && inp.value.trim() ? soft("Nothing by that name in Microvellum.") : null); };
    inp.oninput = drawHits; inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); const h = hits(); if (h[0]) add(h[0]); } }; return el("div", { className: "mj-add" }, inp, list);
  }

  function line(l, i) {
    const note = el("div", { className: "small warn" }), check = () => { note.textContent = bad(l) ? "Fill in the size and how many." : odd(l); };
    const dim = (k, name) => { const x = el("input", { className: `mj-${k}`, value: show(l[k]), inputMode: "text", autocomplete: "off" }); x.onfocus = () => x.select(); x.onchange = () => { const v = size(x.value); l[k] = v; if (v) x.value = show(v); else if (x.value.trim()) toast("Type a size like 34 13/16 or 34.8125."); x.classList.toggle("mj-bad", !v); check(); touch(); }; x.classList.toggle("mj-bad", !l[k]); return el("label", {}, name, x); };
    const q = el("input", { type: "number", min: 1, max: 500, step: 1, value: l.q ?? 1 }); q.onchange = () => { l.q = Math.floor(Number(q.value)) || 0; check(); touch(); };
    const r = el("input", { value: l.r ?? "", placeholder: "Room 1", maxLength: 60, autocomplete: "off" }); r.setAttribute("list", "mjRooms"); r.onchange = () => { l.r = r.value.trim(); touch(); rooms(); };
    const c = el("input", { value: l.c ?? "", maxLength: 200, autocomplete: "off" }); c.onchange = () => { l.c = c.value.trim(); touch(); };
    check(); const t = title(l.t);
    return el("div", { className: "card mj-line" }, el("div", { className: "row between" }, el("b", { textContent: `${i + 1}. ${t}` }), el("span", { className: "row mj-btns" }, el("button", { type: "button", className: "chip", textContent: "Copy", onclick: () => { F.lines.splice(i + 1, 0, { ...l }); touch(); draw(); } }), el("button", { type: "button", className: "chip", textContent: "Remove", onclick: () => { F.lines.splice(i, 1); touch(); draw(); toast(`${t} removed.`, { label: "Undo", run: () => { F.lines.splice(i, 0, l); touch(); draw(); } }); } }))),
      el("div", { className: "mj-dims" }, el("label", {}, "How many", q), dim("w", "Wide"), dim("h", "High"), dim("d", "Deep"), el("label", { className: "mj-r" }, "Room", r), el("label", { className: "mj-c" }, "Note", c)), note);
  }
  const roomList = el("datalist", { id: "mjRooms" }), rooms = () => fill(roomList, ...[...new Set(F.lines.map((l) => l.r).filter(Boolean))].map((v) => el("option", { value: v })));

  function jobPick() {
    const list = el("div", { className: "mj-hits" }), inp = el("input", { type: "search", value: F.job ?? "", placeholder: "Job number or customer", autocomplete: "off" });
    inp.oninput = async () => { try { jobs ??= await rpc("jobs_list", { p_all: false }); } catch (e) { return toast(e.message); } const w = words(inp.value); if (!w.length) { fill(list); if (F.job_id) { F.job_id = null; F.job = ""; touch(); } return; }
      fill(list, ...jobs.filter((j) => w.every((x) => plain(`${j.job_number} ${j.name} ${j.customer}`).includes(x))).slice(0, 8).map((j) => el("button", { type: "button", className: "mj-hit", onclick: () => { setJob(j); touch(); draw(); } }, el("b", { textContent: j.job_number }), el("span", { className: "small soft", textContent: j.name ?? "" })))); };
    return el("div", { className: "mj-add" }, el("label", {}, "Job", inp), list);
  }

  // Once Microvellum has it, compare what's there with what was typed.
  function arrived() {
    const at = el("div", {}, soft("Checking it came in right…"));
    rpc("mv_file_arrived", { p_id: F.id }).then((r) => fill(at, ...(r.state === "ok" ? [el("p", { className: "ok", textContent: `All ${r.n} lines came in right: same cabinets, counts and sizes. Finish it there.` })] : r.state === "off" ? [el("p", { className: "neg", textContent: `${r.bad.length} of ${r.n} lines don't match the file. Fix them before anything is cut.` }), ...r.bad.slice(0, 30).map((b) => el("div", { className: "small", textContent: `${Number(b.no)}. ${title(b.t)}: ${b.why}` }))] : [soft("It came through. Once it has a work order, this checks every cabinet.")]))).catch((e) => fill(at, soft(e.message)));
    return at;
  }
  function steps() {
    const S = [`Open Microvellum and press Continue.`, `Microvellum Settings, then Import File. Press "…" and pick "${F.name}.xml" from Downloads.`, `Leave Append off. Turn Rename Missing Products on. It stops without that one.`, `Press Import. The job shows up under Projects.`, F.material ? `Open the job and set the material: ${F.material}.` : `Open the job and set the material. It starts as Architectural.`, `When you make the work order, tick the job first, then type the name.${F.job_id ? ` Start the name with ${F.job.replace(/^P-/, "").split(" ")[0]} so it lands on the job here.` : ""}`];
    return el("div", { className: "card" }, el("h3", { textContent: F.in_mv ? "✓ Microvellum has this job" : "Now bring it into Microvellum" }), F.in_mv ? arrived() : null, el("ol", { className: "mj-steps" }, ...S.map((t) => el("li", { textContent: t }))), F.in_mv ? null : soft("Give it about 5 minutes after you import, then open this page again. It says when Microvellum has the job."));
  }
  async function make(b) {
    if (!F.name.trim()) return toast("Give the job a name."); if (!F.lines.length) return toast("Add at least one cabinet."); if (F.lines.some(bad)) return toast("Fill in every size first.");
    b.disabled = true; try { dirty = true; await save(); const r = await rpc("mv_file_make", { p_id: F.id }); const a = el("a", { href: URL.createObjectURL(new Blob([r.xml], { type: "application/xml" })), download: r.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); F.made = new Date().toISOString(); toast("Downloaded."); draw(); root.querySelector(".mj-steps")?.scrollIntoView({ block: "center" }); } catch (e) { toast(e.message); } b.disabled = false;
  }
  const leave = async () => { if (dirty) { try { await save(); } catch { /* said on the page */ } if (dirty && F.lines.length && !confirm("The last changes aren't saved. Leave anyway?")) return; } turn++; clearTimeout(saveT); dirty = false; back(); };

  function draw() {
    const name = el("input", { value: F.name, maxLength: 100, autocomplete: "off" }); name.oninput = () => { F.name = name.value; F.auto = false; touch(); };
    const mat = el("input", { value: F.material ?? "", maxLength: 200, placeholder: "White melamine inside, Como Ash doors", autocomplete: "off" }); mat.oninput = () => { F.material = mat.value; touch(); };
    const n = F.lines.reduce((a, l) => a + (l.q || 0), 0), mk = el("button", { type: "button", className: "btn", textContent: F.made ? "Make the file again" : "Make the file" }); mk.onclick = () => make(mk); rooms();
    fill(root, el("button", { type: "button", className: "link", textContent: "‹ Microvellum", onclick: leave }), el("h2", { textContent: "Make a Microvellum job" }),
      el("div", { className: "card mj-top" }, jobPick(), el("label", {}, "Name in Microvellum", name), el("label", {}, "Material (a note, you pick it in Microvellum)", mat)), roomList,
      ...F.lines.map(line), picker(), el("div", { className: "row between mj-go" }, el("span", {}, el("b", { textContent: `${n} piece${n === 1 ? "" : "s"}` }), " ", say), mk), F.made ? steps() : null);
  }
  return { open };
};
