// Make and change jobs and work orders here instead of in Innergy (Tyler 12/29/2026).
// The database decides what sticks: the newest change wins, whichever system it was made in.
export default ({ $, el, fill, rpc, toast, day, openJob, reload }) => {
  let run = 0, lists = null;
  const lab = (t, n, note) => el("label", {}, t, n, note ? el("span", { className: "soft small je-note", textContent: note }) : null);
  const inp = (o = {}) => el("input", { type: "text", autocomplete: "off", ...o });
  const sel = (opts, v) => { const s = el("select", {}, ...[...new Set(v && !opts.includes(v) ? [v, ...opts] : opts)].map((x) => el("option", { value: x, textContent: x }))); s.value = v ?? opts[0]; return s; };
  const list = (id, names) => el("datalist", { id }, ...names.map((n) => el("option", { value: n })));
  const btn = (t, cls, fn) => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = () => fn(b); return b; };

  // One pop-up form. save() returns what to say when it worked, or nothing to stay open.
  function box(title, body, saveText, save) {
    const msg = el("p", { className: "je-msg", role: "alert", hidden: true }), f = el("form", { noValidate: true }), ok = el("button", { className: "btn", textContent: saveText });
    const d = el("dialog", { className: "mini je" }); d.setAttribute("aria-label", title);
    const start = () => JSON.stringify([...f.querySelectorAll("input,select")].map((x) => x.type === "checkbox" ? x.checked : x.value)); let first = "", sure = false;
    const leave = () => { if (start() !== first && !sure) { sure = true; say("You haven't saved this yet. Close again to throw it away."); return; } d.close(); };
    const say = (t) => { msg.textContent = t ?? ""; msg.hidden = !t; };
    f.append(...body.filter(Boolean), el("div", { className: "je-acts" }, msg, el("div", { className: "row" }, ok, btn("Cancel", "btn ghost", leave))));
    f.oninput = () => { sure = false; };
    f.onsubmit = async (e) => { e.preventDefault(); if (ok.disabled) return; ok.disabled = true; say(); try { const done = await save(say); if (done) { d.close(); toast(done); } } catch (x) { say(x.message); } finally { ok.disabled = false; } };
    d.append(el("div", { className: "row between" }, el("h2", { textContent: title }), btn("✕ Close", "link", leave)), f);
    d.addEventListener("cancel", (e) => { e.preventDefault(); leave(); }); d.addEventListener("close", () => d.remove());
    document.body.append(d); d.showModal(); first = start(); return d;
  }
  const changed = (was, now) => { const o = { set: {}, was: {} }; for (const k in now) if ((now[k] || null) !== (was[k] ?? null)) { o.set[k] = now[k] || null; o.was[k] = was[k] ?? null; } return o; };
  const heldNote = (held, row, k) => { const h = held.find((x) => x.row === row && x.field === k); if (!h) return null; const v = h.innergy ?? "nothing", d = /^\d{4}-\d\d-\d\d$/.test(v) ? day(v) : v; return `Innergy still says ${d}. Changed here${h.by ? ` by ${h.by}` : ""}.`; };

  const people = (L) => [list("jeCust", L.customers.map((c) => c.n)), list("jePm", L.pms)];
  const jobFields = (L, j = {}, note = () => null) => {
    const f = { name: inp({ value: j.name ?? "", maxLength: 200 }), customer_name: inp({ value: j.customer_name ?? "", maxLength: 200 }), project_manager: inp({ value: j.project_manager ?? "", maxLength: 100 }), address: inp({ value: j.address ?? "", maxLength: 300, placeholder: "Street, city, state" }) };
    f.customer_name.setAttribute("list", "jeCust"); f.project_manager.setAttribute("list", "jePm");
    return { f, ui: [lab("Customer", f.customer_name, note("customer_name")), lab("Job name", f.name, note("name")), lab("Project manager", f.project_manager, note("project_manager")), lab("Job address", f.address, note("address"))], get: () => Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value.trim()])) };
  };

  function editJob(L) {
    const j = L.job, F = jobFields(L, j, (k) => heldNote(L.held, j.id, k)), st = sel(["Open", "On hold", "Closed", "Cancelled"], j.state), open = L.wos.filter((w) => w.status !== "Closed").length;
    const also = el("input", { type: "checkbox" }), alsoBox = el("label", { className: "tick", hidden: true }, also, `Close its ${open} open work order${open === 1 ? "" : "s"} too`);
    st.onchange = () => { alsoBox.hidden = !open || !["Closed", "Cancelled"].includes(st.value); if (alsoBox.hidden) also.checked = false; };
    box(`Edit ${j.no}`, [...people(L), ...F.ui, lab("The job is", st, heldNote(L.held, j.id, "innergy_status")), alsoBox], "Save", async () => {
      const c = changed(j, { ...F.get(), state: st.value }); if (!Object.keys(c.set).length) return "Nothing changed";
      await rpc("job_save", { p: { id: j.id, ...c, close_wos: also.checked } }); after(j.id); return "Saved";
    });
  }

  const KIND = ["Production", "Drafting", "Installation"];
  const woFields = (L, w = {}, note = () => null) => {
    const f = { name: inp({ value: w.name ?? "", maxLength: 200 }), wo_type: sel(KIND, w.wo_type), step: sel(L.steps, w.step ?? L.steps.find((s) => s.startsWith("08")) ?? L.steps[0]), material_needed: inp({ type: "date", value: w.material_needed ?? "" }), planned_end: inp({ type: "date", value: w.planned_end ?? "" }) };
    return { f, ui: [lab("What is it?", f.name, note("name")), el("div", { className: "je-2" }, lab("Material needed by", f.material_needed, note("material_needed")), lab("Ships or done by", f.planned_end, note("planned_end")), lab("Kind of work", f.wo_type, note("wo_type")), lab("Step", f.step, note("step")))], get: () => Object.fromEntries(Object.entries(f).map(([k, i]) => [k, i.value.trim()])) };
  };

  function editWo(L, w) {
    const F = woFields(L, w, (k) => heldNote(L.held, w.id, k)), done = el("input", { type: "checkbox", checked: w.status === "Closed" });
    box(w.no, [...F.ui, el("label", { className: "tick" }, done, "This work order is closed"), el("p", { className: "soft small je-note", textContent: heldNote(L.held, w.id, "status") ?? "" })], "Save", async () => {
      const c = changed(w, { ...F.get(), status: done.checked ? "Closed" : "Open" }); if (!Object.keys(c.set).length) return "Nothing changed";
      await rpc("wo_save", { p: { id: w.id, ...c } }); after(L.job.id); return "Saved";
    });
  }
  function addWo(L) {
    const F = woFields(L, { name: L.wos.length ? "" : L.job.name });
    box(`New work order for ${L.job.no}`, F.ui, "Add it", async () => { const r = await rpc("wo_save", { p: { job_id: L.job.id, set: F.get() } }); after(L.job.id); return `Added ${r.no}`; });
  }

  async function newJob() {
    const L = await rpc("job_form"), F = jobFields(L), wos = [], holder = el("div"); let sure = false, mine = {};
    // A customer we know fills in who runs their jobs and where the last one was. Never over something typed.
    F.f.customer_name.onchange = () => { const v = F.f.customer_name.value.trim().toLowerCase(), c = L.customers.find((x) => x.n.toLowerCase() === v); if (!c) return; for (const [k, x] of [["project_manager", c.pm], ["address", c.a]]) if (!F.f[k].value || F.f[k].value === mine[k]) F.f[k].value = mine[k] = x ?? ""; };
    const add = () => { const W = woFields(L), one = { W, box: el("fieldset", { className: "je-wo" }) }; one.box.append(...W.ui); one.box.append(btn("Remove this one", "link", () => { wos.splice(wos.indexOf(one), 1); one.box.remove(); name(); })); wos.push(one); holder.append(one.box); name(); };
    const name = () => wos.forEach((o, i) => { let l = o.box.querySelector("legend"); if (!l) o.box.prepend(l = el("legend")); l.textContent = `Work order ${i + 1}`; o.W.f.name.placeholder = i ? "" : "Same as the job name"; });
    add();
    const again = el("p", { className: "je-same", hidden: true });
    F.f.name.addEventListener("input", () => { sure = false; again.hidden = true; });
    box("New job", [...people(L), ...F.ui, holder, btn("+ Another work order", "chip", add), again], "Make the job", async () => {
      const set = F.get(), rows = wos.map((o, i) => { const v = o.W.get(); return { ...v, name: v.name || (i ? "" : set.name) }; });
      const r = await rpc("job_save", { p: { set, wos: rows, sure } });
      if (r.same) { fill(again, `There's already a job like that: ${r.same.no} ${r.same.name}. Tap Make the job again if this is a different one, or `, btn("open that one", "link", () => { again.closest("dialog").close(); openJob(r.same.id); }), "."); again.hidden = false; again.scrollIntoView({ block: "center" }); sure = true; return; }
      reload(); openJob(r.id); return `Made ${r.no}`;
    }).querySelector("form input").focus();
  }

  const after = (id) => { openJob(id, true); reload(); };

  // On the job's page: the edit buttons, and tap a work order to change it. People who can't change jobs see no buttons.
  async function draw(id) {
    const me = ++run; if ($("jEdit").dataset.job !== id) { fill($("jEdit")); fill($("jAddWo")); $("jEdit").dataset.job = id; }
    let L; try { L = await rpc("job_form", { p_job: id }); } catch { if (me === run) { fill($("jEdit")); fill($("jAddWo")); } return; }
    if (me !== run || !L.job) return;
    const shut = ["Closed", "Cancelled"].includes(L.job.state);
    fill($("jEdit"), L.can ? btn("Edit job", "btn", () => editJob(L)) : null); fill($("jAddWo"), L.can && !shut ? btn("+ Work order", "chip", () => addWo(L)) : null);
    for (const row of $("jWos").querySelectorAll("[data-wo]")) {
      const w = L.wos.find((x) => x.no === row.dataset.wo); if (!w) continue;
      const held = L.held.some((h) => h.row === w.id); if (held || w.ours) row.firstChild.append(el("div", { className: "soft small", textContent: w.ours ? "Only in the Reid app" : "Changed here, not in Innergy" }));
      if (L.can) row.append(Object.assign(btn("Edit", "chip", () => editWo(L, w)), { ariaLabel: `Edit ${w.no}` }));
    }
    if (L.job.ours || L.held.some((h) => h.row === id)) $("jMeta").append(` · ${L.job.ours ? "Only in the Reid app" : "Changed here, not in Innergy"}`);
  }
  const show = async () => { if (lists) return; lists = true; try { $("jobNew").hidden = !(await rpc("job_form")).can; } catch { lists = null; } };
  $("jobNew").onclick = () => newJob().catch((e) => toast(e.message));
  return { draw, show };
};
