// Files, photos and notes on a job, and its folder on the office server (Tyler 12/29/2026). Files live in the file cabinet; a job points at them.
export default ({ talkOn, $, el, fill, rpc, sb, toast, when, LEVELS, openPaper }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const btn = (t, cls, fn) => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  const ext = (n) => (n.match(/\.(\w+)$/)?.[1] ?? "file").toLowerCase(), last = (p) => p.split("\\").at(-1);
  let D = null, job = null, run = 0, going = [], forWo = "", draft = {}, allNotes = false, srv = null;

  // ---------- putting things in ----------
  const pic = async (f, max, q) => { const b = await createImageBitmap(f), k = Math.min(1, max / Math.max(b.width, b.height)), c = el("canvas", { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); b.close?.(); return [c, q]; };
  const small = async (f) => { if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 1.5e6) return f; try { const [c, q] = await pic(f, 2400, .85), o = await new Promise((r) => c.toBlob(r, "image/jpeg", q)); return o && o.size < f.size ? new File([o], `${f.name.replace(/\.\w+$/, "")}.jpg`, { type: "image/jpeg" }) : f; } catch { return f; } };
  const thumb = async (f) => { try { const [c] = await pic(f, 260, .7); for (const q of [.7, .5, .3]) { const u = c.toDataURL("image/jpeg", q); if (u.length < 39000) return u; } } catch {} return null; };
  const done = (to) => to.done ? to.done() : load(to.job);
  async function put(list, to) {
    const mine = [...list].map((f) => ({ f, name: f.name, text: "Waiting its turn…", job: to.job })); if (!mine.length) return; going.unshift(...mine); drawGoing(); if (job !== to.job || !$("jobDlg").open) toast("Uploading…");
    const one = async (g) => { const say = (t) => { g.text = t; drawGoing(); };
      try {
        say("Uploading…"); const photo = /^image\//.test(g.f.type), f = await small(g.f), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join("");
        const u = await ask({ action: "up", name: f.name, mime: f.type, size: f.size, sha256: sha }); if (u.dup && !u.name) throw new Error("We already have this exact file, but it isn't open to you.");
        if (!u.dup) { const { error } = await sb.storage.from("cabinet").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined }); if (error) throw error; }
        const read = !photo && /^(pdf|txt|csv|docx|xlsx)$/.test(ext(f.name)), id = u.dup || u.id; // Claude names and files papers; photos and drawing files go straight in
        const more = { id, photo, direct: !read, thumb: photo ? await thumb(f) : null }; await (to.add ? to.add(more) : rpc("job_file_add", { p: { job: to.job, wo: to.wo || null, ...more } }));
        if (read && !u.dup) { say("It's saved. Claude is reading it…"); done(to); await ask({ action: "file", id }).catch(() => toast(`${g.name} is saved. Claude couldn't read it, so it's in the file cabinet under "Needs a look".`)); }
        going.splice(going.indexOf(g), 1); g.ok = true; drawGoing();
      } catch (e) { g.bad = true; g.f = null; say(`Didn't go in: ${e.message}`); if (job !== to.job || !$("jobDlg").open) toast(`${g.name} didn't go in: ${e.message}`); } };
    const line = [...mine]; await Promise.all([0, 1, 2].map(async () => { while (line.length) await one(line.shift()); }));
    const n = mine.filter((g) => g.ok).length; if (n) toast(`${n === 1 ? "1 file is" : `${n} files are`} saved`); done(to);
  }
  const drawGoing = () => { const b = $("jfGoing"); if (b) fill(b, ...going.filter((g) => g.job === job).map((g) => el("div", { className: `jf-go${g.bad ? " bad" : ""}` }, el("b", { textContent: g.name }), ` ${g.text} `, g.bad ? el("button", { type: "button", className: "link small", textContent: "Hide", onclick: () => { going.splice(going.indexOf(g), 1); drawGoing(); } }) : null))); };
  const pick = (cam, to) => { const i = el("input", { type: "file", multiple: !cam, ...(cam ? { accept: "image/*" } : {}) }); if (cam) i.setAttribute("capture", "environment"); i.style.display = "none"; i.onchange = () => { put(i.files, to); i.remove(); }; (document.querySelector("dialog[open]:last-of-type") ?? document.body).append(i); i.click(); };

  // ---------- looking at things ----------
  const openUrl = async (body) => { const w = window.open("", "_blank"); try { const { url } = await ask(body); if (w) { w.opener = null; w.location = url; } else location.href = url; } catch (e) { w?.close(); throw e; } };
  function look(f, files = D.files, takeOff = off) { const l = files.filter((x) => x.photo); let i = l.findIndex((x) => x.link === f.link), me = 0; const img = el("img", { alt: "" }), cap = el("div"), note = el("div", { className: "soft small" }), acts = el("div", { className: "row wrap" });
    const d = el("dialog", { className: "jf-look" }, el("div", { className: "row between" }, cap, el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => d.close() })), img, note, acts); d.setAttribute("aria-label", "Photo");
    const go = async (n) => { i = (n + l.length) % l.length; const p = l[i], k = ++me; img.src = p.thumb ?? ""; img.alt = p.caption ?? p.name; fill(cap, el("b", { textContent: p.caption ?? p.name.replace(/\.\w+$/, "") })); note.textContent = [p.wo, p.who, when(p.at), `${i + 1} of ${l.length}`].filter(Boolean).join(" · ");
      fill(acts, l.length > 1 ? btn("‹ Back", "btn ghost", () => go(i - 1)) : null, l.length > 1 ? btn("Next ›", "btn ghost", () => go(i + 1)) : null, btn("Save a copy", "btn ghost", async () => { location.href = (await ask({ action: "url", id: p.id, save: true })).url; }), p.can ? btn("Take it off", "link", async () => { await takeOff(p); d.close(); }) : null);
      try { const { url } = await ask({ action: "url", id: p.id }); if (k === me) { img.onerror = () => { img.onerror = null; img.src = p.thumb ?? ""; note.textContent = "The full photo didn't load. This is the small copy."; }; img.src = url; } } catch (e) { if (k === me) note.textContent = e.message; } };
    d.onkeydown = (e) => { if (e.key === "ArrowRight") go(i + 1); if (e.key === "ArrowLeft") go(i - 1); }; d.addEventListener("close", () => { me++; d.remove(); }); document.body.append(d); d.showModal(); go(i); }
  const off = async (f) => { const j = job, x = await rpc("job_file_off", { p_link: f.link }); toast("Off this job. It's still in the file cabinet.", { label: "Undo", run: () => rpc("job_file_add", { p: x }).then(() => load(j), (e) => toast(e.message)) }); await load(j); };
  const row = (name, sub, open, more) => el("div", { className: "jf-row" }, el("button", { type: "button", className: "jf-open", onclick: async (e) => { const b = e.currentTarget; if (b.disabled) return; b.disabled = true; try { await open(); } catch (x) { toast(x.message); } finally { b.disabled = false; } } }, el("span", { className: "cab-ext", textContent: sub.dir ? "📁" : ext(name).toUpperCase().slice(0, 4) }), el("span", { className: "cab-main" }, el("b", { textContent: sub.dir ? name : name.replace(/\.\w+$/, "") }), sub.t ? soft(sub.t) : null)), more ?? null);
  const paper = (f) => row(f.name, { t: [f.status === "reading" ? "Claude is reading it" : f.status === "check" ? "Needs a look" : f.summary, f.wo, f.who, f.access && f.access !== "everyone" ? `${LEVELS[f.access]} only` : null].filter(Boolean).join(" · ") }, () => openUrl({ action: "url", id: f.id }), el("span", { className: "jf-more" }, btn("Details", "link small", () => openPaper(f.id)), f.can ? btn("Take off", "link small", () => off(f)) : null));

  // Files copied out of Innergy keep the folders they were in. A few just show; more than that open folder by folder.
  const old = (files, one) => { if (!files.length) return []; const g = new Map(); for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) g.set(f.dir, [...(g.get(f.dir) ?? []), f]);
    if (files.length <= 6) return files.map(one); const fold = (t, make) => { const d = el("details", {}, el("summary", { textContent: t })); d.addEventListener("toggle", () => { if (d.open && d.childElementCount === 1) d.append(...make()); }); return d; };
    const dirs = [...g].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true })), all = () => dirs.flatMap(([k, l]) => k ? [fold(`${k} (${l.length})`, () => l.map(one))] : l.map(one));
    return [fold(`From Innergy (${files.length})`, all)]; };

  // ---------- notes ----------
  const lvl = (v) => el("select", { ariaLabel: "Who can see it" }, ...D.levels.map((k) => el("option", { value: k, textContent: k === "everyone" ? "Everyone can see it" : `${LEVELS[k] ?? k} only`, selected: k === v })));
  function noteRow(n) {
    const box = el("div", { className: `jf-note${n.pin ? " pin" : ""}` }), save = async (p, say, undo) => { const j = job; await rpc("job_note_save", { p: { id: n.id, ...p } }); if (say) toast(say, undo ? { label: "Undo", run: () => rpc("job_note_save", { p: { id: n.id, ...undo } }).then(() => load(j), (e) => toast(e.message)) } : undefined); await load(j); };
    const show = () => fill(box, el("div", { className: "jf-body", textContent: n.body }), soft([n.pin ? "📌 Pinned" : null, n.wo, n.who, n.innergy ? "from Innergy" : null, when(n.at), n.edited ? "changed" : null, n.level !== "everyone" ? `${LEVELS[n.level] ?? n.level} only` : null].filter(Boolean).join(" · ")),
      n.can ? el("div", { className: "row wrap" }, btn(n.pin ? "Unpin" : "Pin", "link small", () => save({ pin: !n.pin })), n.mine ? btn("Change", "link small", edit) : null, btn("Remove", "link small", () => save({ gone: true }, "Note removed", { gone: false }))) : null);
    const edit = () => { const t = el("textarea", { value: n.body, rows: 3, maxLength: 4000, ariaLabel: "Note" }), l = lvl(n.level); fill(box, t, el("div", { className: "row wrap" }, l, btn("Save", "btn", () => save({ body: t.value, level: l.value }, "Saved")), btn("Never mind", "btn ghost", show))); t.focus(); };
    show(); return box;
  }

  // ---------- the office server ----------
  async function folder(box, path, top) { fill(box, soft("Looking on the office server…")); const items = (await rpc("cabinet_server", { p_path: path })).items, up = path === top ? null : path.split("\\").slice(0, -1).join("\\"); srv = { path, top };
    fill(box, el("div", { className: "row between wrap" }, el("b", { textContent: path.split("\\").slice(top.split("\\").length - 1).join(" › ") }), up ? btn("‹ Up", "link small", () => folder(box, up, top)) : null), ...(items.length ? items.map((x) => row(x.name, { dir: x.dir }, () => x.dir ? folder(box, x.path, top) : openUrl({ action: "server", path: x.path }))) : [soft("This folder is empty.")]), items.length === 200 ? soft("Only the first 200 show here. The rest are in the file cabinet under Office server.") : null); }
  function server() {
    const box = el("div"), wrap = el("div", { className: "jf-srv" }, el("h3", { textContent: "Folder on the office server" })), j = job;
    const find = async (q) => { fill(box, soft("Looking for this job's folder…")); const l = await rpc("job_folder_find", { p_job: j, q: q || null }), i = el("input", { value: q ?? "", placeholder: "Customer or job name", ariaLabel: "Find a folder" }), go = btn("Find", "btn ghost", () => find(i.value)); i.onkeydown = (e) => { if (e.key === "Enter") go.click(); };
      fill(box, soft(l.length ? "Tap the right one. You only have to do this once." : "No folder looks like this job. Try another name."), ...l.map((p) => row(last(p), { dir: true, t: p.split("\\").slice(1, -1).join(" › ") }, async () => { await rpc("job_folder_set", { p_job: j, p_path: p, p_on: true }); toast("Linked to this job"); await load(j); })), el("div", { className: "row" }, i, go)); };
    fill(wrap, wrap.firstChild, ...D.folders.map((p) => el("div", { className: "row between" }, btn(`📁 ${last(p)}`, "chip", () => folder(box, p, p)), btn("Not this job's", "link small", async () => { await rpc("job_folder_set", { p_job: j, p_path: p, p_on: false }); toast("Unlinked", { label: "Undo", run: () => rpc("job_folder_set", { p_job: j, p_path: p, p_on: true }).then(() => load(j), (e) => toast(e.message)) }); await load(j); }))), btn(D.folders.length ? "Link another folder" : "Find this job's folder", D.folders.length ? "link small" : "btn ghost", () => find()), box);
    if (srv && D.folders.includes(srv.top)) folder(box, srv.path, srv.top).catch(() => {}); return wrap;
  }

  function draw() {
    const root = $("jFiles"), to = () => ({ job, wo: forWo }), t = el("textarea", { rows: 2, maxLength: 4000, value: draft[job] ?? "", placeholder: "Write a note about this job", ariaLabel: "New note" }), l = lvl("everyone"), wo = el("select", { ariaLabel: "What is it for?" }, el("option", { value: "", textContent: "The whole job" }), ...D.wos.map((w) => el("option", { value: w.id, textContent: `${w.no.replace(/^P-/, "")} ${w.name ?? ""}`.slice(0, 60), selected: w.id === forWo }))); if (!D.wos.some((w) => w.id === forWo)) forWo = "";
    t.oninput = () => { draft[job] = t.value; }; wo.onchange = () => { forWo = wo.value; };
    const add = btn("Save note", "btn", async () => { if (!t.value.trim()) return t.focus(); const j = job; await rpc("job_note_save", { p: { job: j, wo: forWo || null, body: t.value, level: l.value } }); draft[j] = ""; toast("Note saved"); await load(j); });
    const pics = D.files.filter((f) => f.photo), files = D.files.filter((f) => !f.photo && f.dir == null), inn = D.files.filter((f) => !f.photo && f.dir != null), notes = allNotes ? D.notes : D.notes.slice(0, 4);
    const grid = el("div", { className: "jf-pics" }, ...pics.map((f) => { const b = el("button", { type: "button", className: "jf-pic", title: f.caption ?? f.name, ariaLabel: `Photo ${f.caption ?? f.name}`, onclick: () => look(f) }); b.append(f.thumb ? el("img", { src: f.thumb, alt: "", loading: "lazy" }) : el("span", { textContent: "Photo" })); return b; }));
    fill(root, D.wos.length ? el("label", { className: "jf-for" }, "Add to ", wo) : null, el("div", { className: "jf-two" },
      el("section", {}, el("h3", { textContent: `Notes${D.notes.length ? ` (${D.notes.length})` : ""}` }), t, talkOn(t, "a note on a job for coworkers"), el("div", { className: "row wrap" }, D.levels.length > 1 ? l : null, add), ...notes.map(noteRow), D.notes.length > 4 ? btn(allNotes ? "Show fewer" : `Show all ${D.notes.length} notes`, "link small", () => { allNotes = !allNotes; draw(); }) : null),
      el("section", {}, el("h3", { textContent: `Photos and files${D.files.length ? ` (${D.files.length})` : ""}` }), el("div", { className: "row wrap" }, btn("Take a photo", "btn", () => pick(true, to())), btn("Add photos or files", "btn ghost", () => pick(false, to()))), el("div", { id: "jfGoing", ariaLive: "polite" }), pics.length ? grid : null, ...files.map(paper), ...old(inn, paper),
        D.files.length ? null : soft("Nothing here yet. You can also drag files onto this box."),
        D.found.length ? el("details", {}, el("summary", { textContent: `Also in the file cabinet for this job (${D.found.length})` }), ...D.found.map((f) => row(f.name, { t: f.folder }, () => openUrl({ action: "url", id: f.id }), btn("Details", "link small", () => openPaper(f.id))))) : null, D.server ? server() : null))); drawGoing();
  }
  async function load(id) { if (id !== job) return; const me = ++run, d = await rpc("job_files", { p_job: id }); if (me !== run || id !== job) return; D = d; draw(); }
  const root = $("jFiles"); root.addEventListener("dragover", (e) => { if (![...e.dataTransfer.types].includes("Files")) return; e.preventDefault(); root.classList.add("over"); }); root.addEventListener("dragleave", (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove("over"); });
  root.addEventListener("drop", (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); root.classList.remove("over"); put(e.dataTransfer.files, { job, wo: forWo }); });
  // On a scanned work order: its notes, and one button to add a photo to it.
  const brief = async (jobId, w) => { const d = await rpc("job_files", { p_job: jobId }), n = d.notes.filter((x) => x.wo === w.no || x.pin).slice(0, 4), k = d.files.filter((f) => f.wo === w.no).length;
    return [...n.map((x) => el("div", { className: "jf-note" }, el("div", { className: "jf-body", textContent: x.body }), soft([x.who, x.innergy ? "from Innergy" : null].filter(Boolean).join(" · ")))), btn(`Add a photo${k ? ` (${plural(k, "file")} so far)` : ""}`, "btn ghost", () => pick(true, { job: jobId, wo: w.id }))]; };
  return { put, pick, look, old, openFile: (id) => openUrl({ action: "url", id }), draw: (id) => { if (id !== job) { job = id; D = null; forWo = ""; allNotes = false; srv = null; fill(root, soft("Getting notes and files…")); } return load(id).catch((e) => { if (id === job) fill(root, soft(e.message)); }); }, brief };
};
