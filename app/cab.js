// File cabinet: drop in a paper, Claude files it and makes the checklist; look through folders; look through the office server.
export default ({ $, el, fill, rpc, sb, toast, money2, when, fmtDate, openTask, LEVELS }) => {
  const soft = (t, c = "") => el("p", { className: `soft small ${c}`, textContent: t });
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  const busy = (b, run) => async () => { b.disabled = true; try { await run(); } catch (e) { toast(e.message); } finally { b.disabled = false; } };
  const btn = (t, run, cls = "btn ghost") => { const b = el("button", { className: cls, textContent: t }); b.onclick = busy(b, run); return b; };
  const kb = (n) => n == null ? "" : n < 1e6 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  let home = null, view = "todo", folder = null, files = null, srv = null, q = "", run = 0;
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
  const row = (f) => el("button", { className: "cab-row", onclick: () => openFile(f.id) },
    el("span", { className: "cab-ext", textContent: (f.name.match(/\.(\w+)$/)?.[1] ?? "file").toUpperCase().slice(0, 4) }),
    el("span", { className: "cab-main" }, el("b", { textContent: f.name.replace(/\.\w+$/, "") }),
      f.status === "check" ? el("span", { className: "small warn", textContent: `Needs a look: ${f.why ?? "pick a folder"}` }) : f.status === "reading" ? el("span", { className: "small soft", textContent: "Claude is still reading it" })
        : f.task && f.task.status !== "done" ? el("span", { className: "small", textContent: f.task.next ? `Next: ${f.task.next}` : "Everything is checked off" }) : el("span", { className: "small soft", textContent: [f.summary, f.sub].filter(Boolean).join(" · ") }),
      f.task ? bar(f.task) : null,
      el("span", { className: "small soft", textContent: [view !== "folder" || q ? f.folder : null, f.task ? (f.task.status === "done" ? "All done" : `${f.task.done} of ${f.task.steps} done`) : null, f.task && f.task.status !== "done" ? f.task.who : null].filter(Boolean).join(" · ") })),
    f.task?.due && f.task.status !== "done" ? el("span", { className: `small cab-due${late(f.task.due) ? " neg" : ""}`, textContent: `${late(f.task.due) ? "Late: " : "Due "}${fmtDate(f.task.due)}` }) : el("span", { className: "small soft cab-due", textContent: fmtDate(f.date ?? f.at?.slice(0, 10)) }));
  const srow = (x) => el("button", { className: "cab-row", onclick: (e) => x.dir ? goSrv(x.path) : openSrv(x, e.currentTarget) }, el("span", { className: `cab-ext${x.dir ? " dir" : ""}`, textContent: x.dir ? "📁" : (x.name.match(/\.(\w+)$/)?.[1] ?? "file").toUpperCase().slice(0, 4) }),
    el("span", { className: "cab-main" }, el("b", { textContent: x.name }), q ? el("span", { className: "small soft", textContent: x.path.split("\\").slice(0, -1).join(" › ") }) : null), el("span", { className: "small soft cab-due", textContent: [x.dir ? "" : kb(x.size), x.at ? new Date(x.at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : ""].filter(Boolean).join(" · ") }));
  function drawChips() {
    const n = home.todo.length, k = home.look.length, set = (v) => () => { view = v; folder = null; srv = null; q = ""; find.value = ""; show(); };
    const c = (v, t) => el("button", { className: `chip${view === v || (v === "folders" && view === "folder") ? " on" : ""}`, textContent: t, onclick: set(v) });
    fill(chips, c("todo", `To do (${n})`), k ? c("look", `Needs a look (${k})`) : null, c("folders", "Folders"), home.shares.length ? c("server", "Office server") : null);
  }
  async function show() {
    const me = ++run; drawChips(); find.placeholder = view === "server" ? "Find on the office server: file name or words inside" : "Find a paper: name, vendor, amount, PO or part";
    if (view === "server") return showSrv(me);
    if (q || view === "folder") { const f = view === "folder" ? folder : null; if (!files) fill(body, soft("Looking…")); const r = await rpc("cabinet_list", { p_folder: f, q: q || null }); if (me !== run) return; files = r.files; return drawFiles(r.n, me); }
    files = null;
    if (view === "folders") return fill(body, home.folders.length ? el("div", { className: "tiles cab-tiles" }, ...home.folders.map((d) => el("button", { className: "card tile pick", title: d.what, onclick: () => { view = "folder"; folder = d.name; files = null; show(); } }, el("b", { textContent: d.name }), el("div", { className: "soft small", textContent: plural(d.n, "file") }), d.open ? el("div", { className: "small warn", textContent: `${d.open} not finished` }) : null))) : soft("Nothing in the cabinet yet."));
    const l = view === "look" ? home.look : home.todo;
    fill(body, l.length ? el("div", {}, ...l.map(row)) : soft(view === "look" ? "Nothing needs a look." : "Nothing to do. Every paper in the cabinet is finished."));
  }
  function drawFiles(n, me) {
    const more = n > files.length ? btn("Show more", async () => { const r = await rpc("cabinet_list", { p_folder: view === "folder" ? folder : null, q: q || null, p_offset: files.length }); if (me !== run) return; files.push(...r.files); drawFiles(n, me); }) : null;
    fill(body, view === "folder" ? el("div", { className: "row between" }, el("button", { className: "link", textContent: "← All folders", onclick: () => { view = "folders"; folder = null; show(); } }), el("b", { textContent: folder })) : null, soft(n ? plural(n, "file") : "Nothing matches."), ...files.map(row), more);
  }

  // ---------- office server ----------
  const goSrv = (p) => { srv = p; if (q) { q = ""; find.value = ""; } show(); };
  async function showSrv(me) {
    if (q) { fill(body, soft("Looking on the office server…")); const l = await rpc("cabinet_server_find", { q }); if (me !== run) return; return fill(body, soft(l.length ? (l.length === 60 ? "The 60 best matches" : plural(l.length, "match").replace("matchs", "matches")) : "Nothing matches."), ...l.map(srow)); }
    if (!srv) return fill(body, soft("The shared drives on the office server. This only looks; it can't change anything there."), ...home.shares.map((s) => srow({ path: s, name: s, dir: true })));
    const parts = srv.split("\\"), path = srv; fill(body, soft("Opening…"));
    const crumbs = el("div", { className: "cab-crumbs small" }, el("button", { className: "link", textContent: "Office server", onclick: () => goSrv(null) }), ...parts.flatMap((p, i) => ["›", i === parts.length - 1 ? el("b", { textContent: p }) : el("button", { className: "link", textContent: p, onclick: () => goSrv(parts.slice(0, i + 1).join("\\")) })]));
    const items = (await rpc("cabinet_server", { p_path: path })).items; if (me !== run) return;
    const draw = (last) => fill(body, crumbs, items.length ? null : soft("This folder is empty."), ...items.map(srow), last === 200 ? btn("Show more", async () => { const r = (await rpc("cabinet_server", { p_path: path, p_offset: items.length })).items; if (me !== run) return; items.push(...r); draw(r.length); }) : null);
    draw(items.length);
  }

  // ---------- one file ----------
  const box = el("div"), dlg = el("dialog", { id: "cabDlg", className: "page" }, box); document.body.append(dlg); dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); dlg.addEventListener("close", () => { fill(box); load().catch(() => {}); });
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
    const list = el("div"), look = el("div", {}, soft("Loading the paper…")), info = el("div"), move = el("div");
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

  async function load() { home = await rpc("cabinet_home"); if (view === "look" && !home.look.length) view = "todo"; if (view === "todo" && !home.todo.length && !q && !load.once) view = "folders"; load.once = true; await show(); }
  return { load, openFile };
};
