// File cabinet: drop in a paper, Claude files it and makes the checklist. Drawers, folders and folders inside folders, by kind, A to Z, by job or by date,
// with the office server's drives beside them. Drawers are only a way of looking: nothing here moves, renames or copies a file.
export default ({ $, el, fill, rpc, sb, toast, money2, when, fmtDate, openTask, LEVELS }) => {
  const soft = (t, c = "") => el("p", { className: `soft small ${c}`, textContent: t });
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  const busy = (b, run) => async () => { b.disabled = true; try { await run(); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
  const btn = (t, run, cls = "btn ghost") => { const b = el("button", { className: cls, textContent: t }); b.onclick = busy(b, run); return b; };
  const kb = (n) => n == null ? "" : n < 1e6 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  let home = null, view = "drawers", q = "", run = 0;
  const jobs = []; // files going in right now

  // ---------- the page ----------
  const root = $("cabinet"), pick = el("input", { type: "file", multiple: true, style: "display:none" }), cam = el("input", { type: "file", accept: "image/*", style: "display:none" }); cam.setAttribute("capture", "environment");
  const going = el("div", { ariaLive: "polite" }), find = el("input", { type: "search", placeholder: "Find a paper: name, vendor, amount, PO or part", autocomplete: "off", ariaLabel: "Find a paper" }), chips = el("div", { className: "chips" }), body = el("div");
  const drop = el("div", { className: "cab-drop" }, el("b", { textContent: "Put a paper in" }), el("span", { className: "soft small", textContent: "Claude reads it, names it, files it, and lists what has to be done." }),
    el("div", { className: "row" }, el("button", { className: "btn ok", textContent: "Choose files", onclick: () => pick.click() }), el("button", { className: "btn ghost", textContent: "Take a photo", onclick: () => cam.click() })));
  fill(root, el("h2", { textContent: "File cabinet" }), drop, pick, cam, going, find, chips, body);
  for (const i of [pick, cam]) i.onchange = () => { const l = [...i.files]; i.value = ""; putIn(l); };
  root.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) drop.classList.remove("over"); });
  root.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); putIn([...e.dataTransfer.files]); });
  let ft; find.oninput = () => { clearTimeout(ft); ft = setTimeout(() => { q = find.value.trim(); show(); }, 300); };

  // ---------- putting papers in ----------
  const shrink = async (f) => { // phone photos: small enough for Claude to read, still sharp enough to print
    if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 3.5e6) return f;
    try { const b = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(b.width, b.height)), c = el("canvas", { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height);
      const o = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); return o ? new File([o], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f; } catch { return f; } };
  function drawGoing() { fill(going, ...jobs.map((j) => el("div", { className: `card cab-go ${j.bad ? "bad" : j.done ? "ok" : ""}` }, el("div", {}, el("b", { textContent: j.done?.name ?? j.name }), el("div", { className: "small", textContent: j.text })), el("div", { className: "row" }, j.id ? el("button", { className: "btn ghost", textContent: "Open", onclick: () => openFile(j.id) }) : null, j.bad || j.id ? el("button", { className: "link small", textContent: "Hide", onclick: () => { jobs.splice(jobs.indexOf(j), 1); drawGoing(); } }) : null)))); }
  async function putIn(list) {
    if (!list.length) return;
    const mine = list.map((f) => ({ name: f.name, text: "Waiting its turn…", f })); jobs.unshift(...mine); drawGoing();
    const one = async (j) => { const say = (t) => { j.text = t; drawGoing(); };
      try {
        say("Uploading…"); const f = await shrink(j.f); j.f = null;
        const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join("");
        const u = await ask({ action: "up", name: f.name, mime: f.type, size: f.size, sha256: sha });
        if (u.dup) { j.id = u.name ? u.dup : null; j.bad = !u.name; return say(u.name ? `We already have this one. It's in ${u.folder} as "${u.name}".` : "We already have this exact file, but it's in a folder that isn't open to you."); }
        const { error } = await sb.storage.from("cabinet").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined }); if (error) throw error;
        say("Claude is reading it…"); const d = await ask({ action: "file", id: u.id }); j.id = d.id; j.done = d;
        say(d.status === "check" ? `Needs a look: ${d.why ?? "pick a folder for it"}` : `Filed in ${d.folder}.${d.steps.length ? ` ${plural(d.steps.length, "thing")} to do.` : " Nothing to do, it's just for the record."}`);
      } catch (e) { j.bad = true; say(`Didn't go in: ${e.message}`); } };
    const line = [...mine]; await Promise.all([0, 1, 2].map(async () => { while (line.length) await one(line.shift()); })); // three at a time
    await load();
  }

  // ---------- lists ----------
  const bar = (t) => { const p = t.steps ? Math.round(100 * t.done / t.steps) : 0, d = el("div", { className: "cab-bar", role: "img", ariaLabel: `${t.done} of ${t.steps} done` }, el("i")); d.firstChild.style.width = `${p}%`; return d; };
  const late = (d) => d && d < new Date().toLocaleDateString("en-CA");
  const line = (f) => el("button", { className: "cab-row", onclick: () => openFile(f.id) },
    el("span", { className: "cab-ext", textContent: (f.name.match(/\.(\w+)$/)?.[1] ?? "file").toUpperCase().slice(0, 4) }),
    el("span", { className: "cab-main" }, el("b", { textContent: f.name.replace(/\.\w+$/, "") }),
      f.status === "check" ? el("span", { className: "small warn", textContent: `Needs a look: ${f.why ?? "pick a folder"}` }) : f.status === "reading" ? el("span", { className: "small soft", textContent: "Claude is still reading it" })
        : f.task && f.task.status !== "done" ? el("span", { className: "small", textContent: f.task.next ? `Next: ${f.task.next}` : "Everything is checked off" }) : el("span", { className: "small soft", textContent: [f.summary, f.sub].filter(Boolean).join(" · ") }),
      f.task ? bar(f.task) : null,
      el("span", { className: "small soft", textContent: [f.type ? typeName(f.type) : view === "drawers" ? null : f.folder, f.job ? `Job ${f.job.replace(/^P-/, "")}` : null, f.task ? (f.task.status === "done" ? "All done" : `${f.task.done} of ${f.task.steps} done`) : null, f.task && f.task.status !== "done" ? f.task.who : null].filter(Boolean).join(" · ") })),
    f.task?.due && f.task.status !== "done" ? el("span", { className: `small cab-due${late(f.task.due) ? " neg" : ""}`, textContent: `${late(f.task.due) ? "Late: " : "Due "}${fmtDate(f.task.due)}` }) : el("span", { className: "small soft cab-due", textContent: fmtDate(f.date ?? f.at?.slice(0, 10)) }));
  // A paper with no drawer: one tap puts it where Claude thinks it goes. The file itself doesn't move.
  const row = (f, lost) => { if (lost !== true || !f.pick) return line(f); const sel = el("select", { ariaLabel: "Another drawer" }, el("option", { value: "", textContent: "Another drawer…" }), ...dr.all_types.map((t) => el("option", { value: t.k, textContent: t.label }))), w = el("div", { className: "cab-lost" }, line(f));
    const put = async (t) => { await rpc("cabinet_pick", { p_id: f.id, p_type: t }); got.clear(); fill(w, el("div", { className: "row cab-put" }, el("span", { textContent: `${f.name.replace(/\.\w+$/, "")} is in ${typeName(t)}.` }), btn("Undo", async () => { await rpc("cabinet_pick", { p_id: f.id, p_type: null }); got.clear(); w.replaceWith(row(f, true)); }, "link"))); };
    sel.onchange = () => { if (sel.value) put(sel.value).catch((e) => { sel.value = ""; toast(e.message); }); }; w.append(el("div", { className: "row cab-put" }, btn(`Put it in ${typeName(f.guess)}`, () => put(f.guess), "btn"), sel)); return w; };
  const srow = (x, where) => el("button", { className: "cab-row", onclick: (e) => x.dir ? goSrv(x.path) : openSrv(x, e.currentTarget) }, el("span", { className: `cab-ext${x.dir ? " dir" : ""}`, textContent: x.dir ? "📁" : (x.name.match(/\.(\w+)$/)?.[1] ?? "file").toUpperCase().slice(0, 4) }),
    el("span", { className: "cab-main" }, el("b", { textContent: x.name }), where ? el("span", { className: "small soft", textContent: x.path.split("\\").slice(0, -1).join(" › ") }) : null), el("span", { className: "small soft cab-due", textContent: [x.dir ? "" : kb(x.size), x.at ? new Date(x.at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : ""].filter(Boolean).join(" · ") }));
  // ---------- drawers, folders, folders inside folders ----------
  // trail = where we are. Each stop is a way of looking (picked so far in f), never a real move.
  let dr = null, trail = [], ways = {}, letter = ""; const got = new Map(), typeName = (t) => dr?.all_types.find((x) => x.k === t)?.label ?? "Needs a home";
  const at = () => trail.at(-1), num = (n) => Number(n ?? 0).toLocaleString(), MONTH = (m) => new Date(`${m}-15T12:00`).toLocaleDateString([], { month: "long", year: "numeric" });
  const ask1 = (fn, p) => { const key = fn + JSON.stringify(p); if (!got.has(key)) { const r = rpc(fn, p); got.set(key, r); r.catch(() => got.delete(key)); } return got.get(key); };
  const go = (stop) => { trail.push(stop); letter = ""; clearQ(); show().then(topOf); }, back = (n) => { trail = trail.slice(0, n); letter = ""; clearQ(); show().then(topOf); }, clearQ = () => { q = ""; find.value = ""; };
  const topOf = () => { if (chips.getBoundingClientRect().top < 0) find.scrollIntoView({ block: "start" }); };
  const goSrv = (p, label) => go({ m: "srv", path: p, t: label ?? p.split("\\").at(-1) });
  function drawChips() {
    const n = home.todo.length, l = home.look.length, c = (v, t) => el("button", { className: `chip${view === v ? " on" : ""}`, textContent: t, onclick: () => { view = v; trail = []; letter = ""; clearQ(); show(); } });
    fill(chips, c("drawers", "Drawers"), c("todo", `To do (${n})`), l ? c("look", `Needs a look (${l})`) : null);
  }
  const crumbs = () => trail.length ? el("div", { className: "cab-crumbs" }, el("button", { className: "btn ghost cab-back", textContent: "← Back", onclick: () => back(trail.length - 1) }), el("button", { className: "link", textContent: "File cabinet", onclick: () => back(0) }), ...trail.flatMap((s, i) => ["›", i === trail.length - 1 ? el("b", { textContent: s.t }) : el("button", { className: "link", textContent: s.t, onclick: () => back(i + 1) })])) : null;
  const drawer = (label, n, title, f, cls = "") => el("button", { className: `dw ${cls}`, title: title ?? "", onclick: f }, el("span", { className: "dw-card" }, el("b", { textContent: label }), n ? el("span", { className: "small", textContent: n }) : null), el("i", { className: "dw-pull" }));
  const fold = (label, n, sub, f) => el("button", { className: "fo", onclick: f }, el("b", { textContent: label }), sub ? el("span", { className: "small", textContent: sub }) : null, n ? el("span", { className: "small fo-n", textContent: n }) : null);
  async function show() {
    const me = ++run; drawChips(); const s = at(); drop.hidden = !!s; // the box is for the front of the cabinet; dropping a paper anywhere still works
    find.placeholder = s ? (s.m === "srv" ? `Find a name in ${s.t}` : `Find in ${s.t}`) : "Find a paper: name, vendor, amount, PO or part";
    try {
      if (view !== "drawers" && !q) { const l = view === "look" ? home.look : home.todo; return fill(body, l.length ? el("div", {}, ...l.map(row)) : soft(view === "look" ? "Nothing needs a look." : "Nothing to do. Every paper in the cabinet is finished.")); }
      if (!s && !q) return await front(me);
      if (s?.m === "srv") return await srvIn(s, me); if (s?.m === "cust") return await srvCust(s, me); if (s?.m === "jobs") return await srvJobs(s, me);
      return await inside(s ?? { t: "everything", f: {} }, me);
    } catch (e) { if (me === run) fill(body, crumbs(), soft(e.message)); }
  }
  async function front(me) {
    if (!dr) fill(body, soft("Opening the cabinet…")); dr = await ask1("cabinet_drawers", {}); if (me !== run) return;
    const grp = {}; for (const t of dr.types) (grp[t.grp] ??= []).push(t); const row1 = (h, ...k) => [el("h3", { className: "dw-h", textContent: h }), el("div", { className: "dw-row" }, ...k)];
    fill(body, dr.n ? null : soft("Nothing in the cabinet yet."),
      ...(dr.n ? row1("Every paper, your way", drawer("Customers and vendors, A to Z", `${num(dr.who)} names`, "Every paper by whose it is", () => go({ t: "Customers and vendors", f: {}, by: "who" }), "band"), drawer("By job", `${num(dr.jobs)} jobs`, "Every paper by job number", () => go({ t: "Jobs", f: {}, by: "job" }), "band"), drawer("By date", `${MONTH(dr.from.slice(0, 7))} to now`, "Every paper by month", () => go({ t: "By date", f: {}, by: "date" }), "band"),
        dr.home ? drawer("Needs a home", plural(dr.home, "paper"), "Papers that couldn't sort themselves", () => go({ t: "Needs a home", f: { type: "" }, by: "all" }), "warn") : null) : []),
      ...["Shipping and buying", "Jobs", "Money", "Signed and official", "People and shop"].filter((g) => grp[g]).flatMap((g) => row1(g, ...grp[g].map((t) => drawer(t.label, plural2(t.n, "paper"), t.what, () => go({ t: t.label, f: { type: t.k } }))))),
      ...(dr.drives.length ? [...row1("Office server, sorted for you", ...(dr.smart ? [drawer("Customers on the server", "A to Z", "Every customer folder, from Company and Reid Quotes together", () => go({ m: "cust", t: "Customers on the server" }), "band")] : []), ...(dr.drives.some((x) => x.share === "Company") ? [drawer("Jobs on the server", "By job number", "Every job folder with a number in its name", () => go({ m: "jobs", t: "Jobs on the server" }), "band")] : [])),
        ...row1("Office server drives", ...dr.drives.map((x) => drawer(x.letter ? `${x.letter}: ${x.share}` : x.share, x.files != null ? `${num(x.files)} files` : "Open it", `Walk the ${x.share} drive folder by folder`, () => goSrv(x.share, x.letter ? `${x.letter}: ${x.share}` : x.share), "steel"))), soft("This only looks. Nothing here moves, renames or deletes a real file.")] : []));
  }
  const plural2 = (n, w) => `${num(n)} ${w}${n === 1 ? "" : "s"}`;
  const WAYS = [["who", "A to Z"], ["job", "By job"], ["type", "By kind"], ["date", "By date"], ["all", "All papers"]];
  const strip = (keys, on) => { const l = [...new Set(keys)]; return l.length < 2 ? null : el("div", { className: "az", role: "group", ariaLabel: "Jump to" }, el("button", { className: letter ? "" : "on", textContent: "All", onclick: () => { letter = ""; on(); } }), ...l.map((x) => el("button", { className: letter === x ? "on" : "", textContent: x, onclick: () => { letter = letter === x ? "" : x; on(); } }))); };
  const az = (n) => /^[a-z]/i.test(n) ? n[0].toUpperCase() : n ? "#" : "None";
  async function inside(s, me) {
    const open = (r) => { const f = s.f, L = []; if (!("who" in f) && r.who > 1) L.push("who"); if (!("job" in f) && r.job > 1) L.push("job"); if (!("type" in f) && r.type > 1) L.push("type"); if (!("ym" in f) && r.months > 1) L.push("date"); return L; };
    if (!body.childElementCount || s !== inside.s) fill(body, crumbs(), soft("Opening…")); inside.s = s;
    let by = q ? "all" : s.by ?? null, r;
    if (!by) { r = await ask1("cabinet_walk", { p: s.f }); if (me !== run) return; const can = open(r); by = r.n <= 12 || !can.length ? "all" : [ways[s.f.type ?? "-"], ...("job" in s.f ? ["type", "date"] : "type" in s.f ? ["who", "date", "job"] : ["type", "job", "date"])].find((x) => can.includes(x)); s.by = by; }
    if (by !== "all") { r = await ask1("cabinet_walk", { p: { ...s.f, by } }); if (me !== run) return;
      if (by === "date" && !s.f.y && r.folders.length === 1) { s.f = { ...s.f, y: r.folders[0].k }; r = await ask1("cabinet_walk", { p: { ...s.f, by } }); if (me !== run) return; } }
    else if (!r || q) { r = await ask1("cabinet_walk", { p: { ...s.f, ...(q ? { q } : {}) } }); if (me !== run) return; }
    const can = open(r), tabs = q || !can.length ? null : el("div", { className: "chips cab-ways" }, ...WAYS.filter(([w]) => w === "all" || can.includes(w) || w === by).map(([w, t]) => el("button", { className: `chip${by === w ? " on" : ""}`, textContent: t, onclick: () => { s.by = w; if (w !== "all" && "type" in s.f && !("who" in s.f)) ways[s.f.type] = w; letter = ""; show(); } })));
    const top = [crumbs(), tabs];
    if (by === "all") { const files = [...r.files], more = () => files.length < r.n ? btn("Show more", async () => { const x = await rpc("cabinet_walk", { p: { ...s.f, ...(q ? { q } : {}), off: files.length } }); if (me !== run) return; files.push(...x.files); paint(); }) : null, extra = el("div"), srv = q && !trail.length && home.shares.length ? el("button", { className: "btn ghost", textContent: "Look for a server folder too", onclick: async (e) => { e.target.disabled = true; try { const l = await rpc("cabinet_srv_find", { q }); if (me === run) fill(extra, el("h3", { className: "dw-h", textContent: "On the office server" }), l.length ? null : soft("Nothing matches there."), ...l.map((x) => srow(x, true))); } catch (x) { toast(x.message); } } }) : null;
      const paint = () => fill(body, ...top, soft(r.n ? plural2(r.n, "paper") : "Nothing matches."), srv, extra, ...files.map((f) => row(f, s.f.type === "")), more()); paint(); return nearby(s, me, extra); }
    const click = (label, add, next) => go({ t: label, f: { ...s.f, ...add }, by: next });
    if (by === "who") { const l = r.folders.map((x) => ({ ...x, a: az(x.k) })), paint = () => fill(body, ...top, l.length > 24 ? strip(l.map((x) => x.a).sort((a, b) => (a === "#") - (b === "#") || (a === "None") - (b === "None") || a.localeCompare(b)), paint) : null, el("div", { className: "fo-row" }, ...l.filter((x) => !letter || x.a === letter).map((x) => fold(x.k || "No name on it", num(x.n), null, () => click(x.k || "No name on it", { who: x.k }))))); return paint(); }
    if (by === "job") { const l = r.folders.map((x) => ({ ...x, a: x.k ? x.k.slice(0, 7).replace(/^P-/, "").replace(/^O-(.*)$/, "Quote $1") + "xx" : "None" })), paint = () => fill(body, ...top, l.length > 24 ? strip(l.map((x) => x.a), paint) : null, el("div", { className: "fo-row" }, ...l.filter((x) => !letter || x.a === letter).slice(0, letter ? 999 : 240).map((x) => fold(x.k ? x.k.replace(/^P-/, "").replace(/^O-/, "Quote ") : "Not on a job", num(x.n), [x.name, x.who && !x.name?.includes(x.who) ? x.who : null].filter(Boolean).join(" · "), () => click(x.k ? x.k.replace(/^P-/, "") : "Not on a job", { job: x.k })))), !letter && l.length > 240 ? soft("The newest 240. Pick a number above for the older ones.") : null); return paint(); }
    fill(body, ...top, el("div", { className: "fo-row" }, ...r.folders.map((x) => by === "type" ? fold(x.name, num(x.n), null, () => click(x.name, { type: x.k })) : fold(x.k.length === 4 ? x.k : MONTH(x.k), num(x.n), null, () => click(x.k.length === 4 ? x.k : MONTH(x.k), x.k.length === 4 ? { y: x.k } : { ym: x.k }, x.k.length === 4 ? "date" : undefined)))));
    return nearby(s, me, body.appendChild(el("div")));
  }
  // The same job or customer on the office server, for people who can open those drives.
  async function nearby(s, me, spot) {
    if (q || !home.shares.length || (!s.f.job && !(s.f.who && !("type" in s.f)))) return;
    const l = s.f.job ? await ask1("cabinet_srv_job", { p_job: s.f.job }) : (await ask1("cabinet_srv_customers", { p_who: s.f.who })).flatMap((c) => c.paths.map((p) => ({ path: p, name: p.split("\\").at(-1), dir: true })));
    if (me !== run || !l.length) return; const box2 = el("details", { className: "card owe cab-near", open: l.length <= 6 }, el("summary", {}, el("b", { className: "body", textContent: `Also on the office server (${l.length}${l.length === 60 ? "+" : ""})` })), ...l.map((x) => srow(x, true))); body.append(box2);
  }

  // ---------- office server ----------
  async function srvIn(s, me) {
    const path = s.path; if (path !== srvIn.p || q) fill(body, crumbs(), soft(q ? "Looking…" : "Opening…")); srvIn.p = path;
    if (q) { const all = (srvIn.got?.p === path ? srvIn.got.l : await ask1("cabinet_srv_list", { p_path: path })), w = q.toLowerCase(), l = all.filter((x) => x.name.toLowerCase().includes(w)); if (me !== run) return;
      const wide = el("div"), look = btn("Look for a customer or job folder", async () => { const r = await rpc("cabinet_srv_find", { q }); if (me === run) fill(wide, soft(r.length ? "Customer and job folders" : "Nothing matches."), ...r.map((x) => srow(x, true))); });
      return fill(body, crumbs(), soft((l.length ? `${num(l.length)} in this folder with that in the name.` : "Nothing in this folder has that in its name.") + (all.length >= 99 ? ` Looked at the first ${num(all.length)}. Clear the box and tap Show more to look at the rest.` : "")), ...l.map((x) => srow(x)), el("div", { className: "row" }, look), wide); }
    const items = [...await ask1("cabinet_srv_list", { p_path: path })]; if (me !== run) return; srvIn.got = { p: path, l: items };
    const draw = (last) => { const d = items.filter((x) => x.dir), f = items.filter((x) => !x.dir); fill(body, crumbs(), items.length ? null : soft("This folder is empty."), d.length ? el("div", { className: "fo-row" }, ...d.map((x) => fold(x.name, null, null, () => goSrv(x.path)))) : null, ...f.map((x) => srow(x)), last >= 99 ? btn("Show more", async () => { const r = await rpc("cabinet_srv_list", { p_path: path, p_offset: items.length }); if (me !== run) return; items.push(...r); draw(r.length); }) : null); };
    draw(items.length);
  }
  async function srvCust(s, me) {
    const l = await ask1("cabinet_srv_customers", {}); if (me !== run) return; const L = l.filter((x) => !q || x.k.toLowerCase().includes(q.toLowerCase())).map((x) => ({ ...x, a: az(x.k) }));
    const paint = () => fill(body, crumbs(), q ? null : strip(L.map((x) => x.a).sort((a, b) => (a === "#") - (b === "#") || a.localeCompare(b)), paint), L.length ? null : soft(l.length ? "No customer folder has that in its name." : "The office server list is still being put together. Check back tomorrow."), el("div", { className: "fo-row" }, ...L.filter((x) => !letter || q || x.a === letter).map((x) => fold(x.k, null, x.paths.length > 1 ? "Jobs and quotes" : x.paths[0].startsWith("Reid Quotes") ? "Quotes" : null, () => x.paths.length === 1 ? goSrv(x.paths[0], x.k) : go({ m: "cust", t: x.k, one: x }))))); 
    if (s.one) return fill(body, crumbs(), el("div", { className: "fo-row" }, ...s.one.paths.map((p) => fold(p.startsWith("Reid Quotes") ? "Quotes" : p.split("\\").at(-1).replace(/^_/, ""), null, p.split("\\").slice(0, -1).join(" › "), () => goSrv(p)))));
    paint();
  }
  async function srvJobs(s, me) {
    if (!s.b) { const l = await ask1("cabinet_srv_jobs", {}); if (me !== run) return; return fill(body, crumbs(), soft(!l.length ? "The office server list is still being put together. Check back tomorrow." : q ? "Pick a group first, then find inside it." : "Job folders with a number in the name."), el("div", { className: "fo-row" }, ...l.map((x) => { const t = x.k.includes("-") ? `${x.k.slice(0, 5)}xx` : x.k === "0" ? "Under 1000" : `${x.k} to ${Number(x.k) + 999}`; return fold(t, num(x.n), null, () => go({ m: "jobs", t, b: x.k })); }))); }
    const l = await ask1("cabinet_srv_jobs", { p_bucket: s.b }); if (me !== run) return; const w = q.toLowerCase(), L = l.filter((x) => !w || `${x.no} ${x.name} ${x.who}`.toLowerCase().includes(w));
    let n = 200; const paint = () => fill(body, crumbs(), L.length ? null : soft("Nothing here has that in its name."), el("div", { className: "fo-row" }, ...L.slice(0, n).map((x) => fold(x.no, null, x.who, () => goSrv(x.path, `${x.no} ${x.who}`)))), L.length > n ? el("button", { className: "btn ghost", textContent: `Show more (${num(L.length - n)} left)`, onclick: () => { n += 300; paint(); } }) : null); paint();
  }

  // ---------- one file ----------
  const box = el("div"), dlg = el("dialog", { id: "cabDlg", className: "page" }, box); document.body.append(dlg); dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); dlg.addEventListener("close", () => { const paper = dlg.dataset.paper; delete dlg.dataset.paper; fill(box); if (paper) load().catch(() => {}); });
  const preview = (url, mime, name) => /pdf/.test(mime) ? el("iframe", { src: url, title: name, className: "cab-view" }) : /^image\//.test(mime) ? el("img", { src: url, alt: name, className: "cab-view img" }) : /^text\//.test(mime) ? el("iframe", { src: url, title: name, className: "cab-view", sandbox: "" }) : null;
  const MT = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", txt: "text/plain", csv: "text/plain", log: "text/plain" };
  const top = (t) => el("div", { className: "row between" }, el("h2", { textContent: t, style: "margin:0;overflow-wrap:anywhere" }), el("button", { className: "link", textContent: "Close", onclick: () => dlg.close() }));
  async function openSrv(x, b) {
    if (x.size > 10485760) return toast("That file is over 10 MB. Open it from the server drive.");
    b.disabled = true; toast("Getting it from the office server…");
    try { const { url } = await ask({ action: "server", path: x.path }), e = (x.name.match(/\.(\w+)$/)?.[1] ?? "").toLowerCase();
      fill(box, top(x.name), soft([x.path.split("\\").slice(0, -1).join(" › "), kb(x.size)].join(" · ")), el("div", { className: "row" }, el("a", { className: "btn ghost", href: url, target: "_blank", rel: "noopener", textContent: "Open in its own window" })), preview(url, MT[e] ?? "", x.name) ?? soft("This kind of file can't be shown here. Open it to look at it.")); dlg.showModal(); dlg.scrollTop = 0; } catch (e) { toast(e.message); } finally { b.disabled = false; } }
  async function openFile(id) {
    let d; try { d = await rpc("cabinet_get", { p_id: id }); } catch (e) { return toast(e.message); }
    dlg.dataset.paper = id; const list = el("div"), look = el("div", {}, soft("Loading the paper…")), info = el("div"), move = el("div");
    const steps = () => { const t = d.task, add = el("input", { placeholder: "Add something to do", maxLength: 300, ariaLabel: "Add something to do" }), go = btn("Add", async () => { if (!add.value.trim()) return add.focus(); d = await rpc("cabinet_checklist", { p_id: id, p_step: add.value }); steps(); });
      add.onkeydown = (e) => { if (e.key === "Enter") go.click(); };
      fill(list, el("h3", { textContent: t ? (t.status === "done" ? "To do: all done" : `To do: ${t.done} of ${t.steps} done`) : "To do" }), t ? bar(t) : null, d.steps.length ? null : soft("Nothing to do. It's here for the record."),
        ...d.steps.map((s) => el("label", { className: "cab-step" }, el("input", { type: "checkbox", checked: s.done, disabled: !d.can_work, onchange: async (e) => { const c = e.target; c.disabled = true; try { d = await rpc("cabinet_step", { p_id: id, p_step: s.id, p_done: c.checked }); if (d.task?.status === "done") toast("That was the last one. This paper is finished."); } catch (x) { toast(x.message); } steps(); } }),
          el("span", {}, el("span", { className: s.done ? "struck" : "", textContent: s.title }), s.done && s.done_by ? el("span", { className: "small soft", textContent: ` ${s.done_by}, ${when(s.done_at)}` }) : null))),
        !t || d.can_work ? el("div", { className: "row cab-add" }, add, go) : null, t ? el("button", { className: "link small", textContent: "Open as a task (hand it off, talk about it)", onclick: () => { dlg.close(); openTask(t.id); } }) : null); };
    const head = () => { fill(info, top(d.name.replace(/\.\w+$/, "")), d.status === "check" ? el("p", { className: "warn", textContent: `Needs a look: ${d.why ?? ""} Pick a folder below to file it.` }) : null, d.summary ? el("p", { textContent: d.summary }) : null,
        soft([`In ${d.folder}`, `${LEVELS[d.access]} can see it`, d.amount != null ? money2(d.amount) : null, d.by ? `put in by ${d.by} ${when(d.at)}` : d.source === "perplexity" ? "saved from Perplexity" : null, kb(d.size)].filter(Boolean).join(" · ")));
      if (!d.can_change) return fill(move);
      const fo = el("select", {}, ...home.all_folders.map((x) => el("option", { value: x.name, textContent: x.name, selected: x.name === d.folder }))), ac = el("select", {}, ...Object.entries(LEVELS).filter(([k]) => home.all_folders.some((x) => x.access === k)).map(([k, t]) => el("option", { value: k, textContent: t, selected: k === d.access }))), nm = el("input", { value: d.name, maxLength: 200 });
      fo.onchange = () => { ac.value = home.all_folders.find((x) => x.name === fo.value)?.access ?? ac.value; };
      fill(move, el("details", { open: d.status === "check" }, el("summary", { textContent: "Wrong folder or name?" }), el("label", { textContent: "Name " }, nm), el("div", { className: "row" }, el("label", { textContent: "Folder " }, fo), el("label", { textContent: "Who can see it " }, ac)),
        el("div", { className: "row end" }, btn(d.status === "check" ? "File it" : "Save", async () => { d = await rpc("cabinet_change", { p_id: id, p: { name: nm.value, folder: fo.value, access: ac.value } }); toast(`Filed in ${d.folder}.`); head(); }, "btn ok")))); };
    head(); steps(); fill(box, info, el("div", { className: "cab-two" }, el("div", {}, list, move), look)); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0;
    try { const { url } = await ask({ action: "url", id }); fill(look, el("div", { className: "row" }, el("a", { className: "btn ghost", href: url, target: "_blank", rel: "noopener", textContent: "Open in its own window" }), btn("Save a copy", async () => { location.href = (await ask({ action: "url", id, save: true })).url; })), preview(url, d.mime ?? "", d.name) ?? soft("This kind of file can't be shown here. Save a copy to open it.")); } catch (e) { fill(look, soft(e.message)); }
  }

  async function load() { home = await rpc("cabinet_home"); got.clear(); if (view === "look" && !home.look.length) view = "drawers"; dr = await ask1("cabinet_drawers", {}); await show(); }
  return { load, openFile };
};
