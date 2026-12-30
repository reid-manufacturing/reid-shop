// Shop stations (Tyler 12/30/2026): pick your station, tap Start to clock in on a job, tap Done and it goes to the next station.
export default ({ $, el, fill, rpc, toast, day, openJob, openScan, goTab }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, hm = (m) => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h${Math.round(m % 60) ? ` ${Math.round(m % 60)} min` : ""}`;
  const keep = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} }, kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const btn = (t, cls, fn, more = {}) => { const b = el("button", { type: "button", className: cls, textContent: t, ...more }); b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const mini = (title, ...k) => { const d = el("dialog", { className: "mini bd-mini" }, el("div", { className: "row between" }, el("h2", { textContent: title }), el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => d.close() })), ...k); d.setAttribute("aria-label", title); d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal(); return d; };
  const KINDS = [["boxes", "Cabinet boxes"], ["drawers", "Drawers"], ["foil", "Thermofoil doors", 1], ["banded", "Edge-banded doors", 1], ["five", "5-piece doors", 1], ["table", "Table, trim or odd pieces"], ["slab", "Panels or slabs only", 1], ["ctop", "Countertops"]];
  const SRC = { rehau: "From Rehau's parts file", mv: "From Microvellum", name: "A guess from the name", person: "Picked by a person" };
  let D = null, at = kept("st_at"), who = kept("st_who"), run = 0, timer = null, again = null;
  const S = (k) => D.stations.find((s) => s.key === k), first = (n) => (n ?? "").split(" ")[0], refresh = () => { if (!$("stations").hidden) return load(); };
  const state = (r) => r.ons.length ? "on" : r.before.length ? "later" : "ready", when = (r) => r.hold ? "On hold" : r.late ? `${n_(r.late, "day")} late` : r.due ? `due ${day(r.due)}` : "no due date";

  async function load() {
    const me = ++run; let d; try { d = await rpc("stations_home"); } catch (e) { if (me === run && !D) fill($("stations"), el("h2", { textContent: "Stations" }), el("p", { textContent: e.message })); else if (me === run) toast(e.message); return; }
    if (me !== run) return; D = d; if (at && !S(at)) at = null; if (who && who !== "ask" && !D.people.some((p) => p.id === who)) who = null; if (!D.others) who = null;
    draw(); clearTimeout(timer); timer = setTimeout(function next() { if (!$("stations").hidden && !document.hidden && !document.querySelector("dialog[open]")) return load(); timer = setTimeout(next, 3e4); }, 3e4);
  }
  // Who is tapping: me, somebody picked, or ask every time (one shared screen).
  const askWho = () => new Promise((done) => { let got = null; const d = mini("Who are you?", el("div", { className: "st-people" }, ...D.people.map((p) => el("button", { type: "button", className: "btn ghost", onclick: () => { got = p.id; d.close(); } }, el("b", { textContent: p.name }), p.on ? soft(`On: ${p.on}`) : null)))); d.addEventListener("close", () => done(got)); });
  const person = async () => who === "ask" ? askWho() : who ?? D.me;

  async function start(r) { const p = await person(); if (!p) return; const x = await rpc("station_start", { p: { step: r.id, person: p } }), n = D.people.find((y) => y.id === p); toast(x.already ? `${first(n?.name)} is already on it` : `${first(n?.name ?? "You")} is on ${r.job}${x.was ? `. Clocked out of ${x.was}` : ""}`); await refresh(); }
  async function stop(o) { await rpc("clock_off", { p_person: o.id }); toast(`${first(o.name)} is clocked out. The work stays here.`); await refresh(); }
  async function finish(r, ok) {
    const p = who && who !== "ask" ? who : r.ons.length === 1 ? r.ons[0].id : D.me, x = await rpc("station_done", { p: { step: r.id, person: p, ...(ok ? { ok: true } : {}) } });
    if (x.ask) { const d = mini("Mark these done too?", el("p", { textContent: `Nobody marked ${x.ask} done on this job. If ${S(r.station)?.name ?? "this"} is done, those are too.` }), el("div", { className: "row wrap" }, btn("Yes, all done", "btn", async () => { await finish(r, true); d.close(); }), btn("Not yet", "btn ghost", async () => d.close()))); return; }
    toast(x.staged ? `${r.no} is done in the shop and staged` : x.next ? `Done. Next: ${x.next}` : "Done", { label: "Undo", run: async () => { try { await rpc("station_undo", { p_log: x.undo }); toast("Put back"); } catch (e) { toast(e.message); } refresh(); again?.(); } }); await refresh();
  }

  function card(r) {
    const s = S(r.station) ?? { name: "this station", clock: true }, st = state(r), mine = who && who !== "ask" ? who : D.me, me = r.ons.some((o) => o.id === mine), acts = el("div", { className: "bd-acts st-acts" });
    if (D.can && !r.hold) {
      if (s.clock && !(me && who !== "ask")) acts.append(btn(st === "later" ? "Start early" : r.ons.length ? "Start too" : "Start", st === "later" ? "btn ghost" : "btn", () => start(r), { ariaLabel: `Start ${r.job} at ${s.name}` }));
      if (r.station === "ship") acts.append(btn("Shipping papers", "btn ghost", async () => goTab("shipping"))); else if (st !== "later" || r.ons.length) acts.append(btn("Done", r.ons.length || !s.clock ? "btn st-done" : "btn ghost", () => finish(r), { ariaLabel: `${r.job} is done at ${s.name}` }));
    }
    return el("div", { className: `bd-card st-card ${st}${r.late ? " late" : ""}${r.hold ? " hold" : ""}` },
      el("button", { type: "button", className: "bd-open", onclick: () => open(r.wo).catch((e) => toast(e.message)) }, el("b", { textContent: r.job }), r.label ? el("div", { className: "st-what", textContent: `${r.label}${r.pieces ? ` (${n_(r.pieces, "piece")})` : ""}` }) : null,
        soft([r.no, r.name === r.job ? null : r.name].filter(Boolean).join(" · ")), el("div", { className: "bd-when", textContent: when(r) }), st === "later" ? soft(`Still to do: ${r.before.join(", ")}`) : null, r.min ? soft(`${hm(r.min)} so far`) : null, r.sure ? null : el("div", { className: "st-guess", textContent: "Claude guessed this station" })),
      ...r.ons.map((o) => el("div", { className: "row between st-on" }, el("span", { textContent: `⏱ ${o.name}, ${hm((Date.now() - new Date(o.since)) / 6e4)}` }), D.others || o.id === D.me ? btn("Stop", "chip", () => stop(o), { ariaLabel: `Clock out ${o.name}` }) : null)), acts.childNodes.length ? acts : null);
  }

  function draw() {
    const root = $("stations"), y = scrollY, rows = D.rows, at_ = (k) => rows.filter((r) => r.station === k);
    const sel = D.others ? el("select", { ariaLabel: "Who is using this screen", onchange: () => { who = sel.value === "me" ? null : sel.value; keep("st_who", who); draw(); } }, el("option", { value: "me", textContent: `${D.people.find((p) => p.id === D.me)?.name ?? "Me"} (me)` }), el("option", { value: "ask", textContent: "Shared screen: ask each time" }), ...D.people.filter((p) => p.id !== D.me).map((p) => el("option", { value: p.id, textContent: p.name }))) : null; if (sel) sel.value = who ?? "me";
    const top = el("div", { className: "row between wrap" }, el("h2", { textContent: at ? S(at).name : "Stations" }), el("div", { className: "row wrap" }, at ? btn("Scan a job", "btn ghost", async () => openScan("station")) : null, at ? btn("All stations", "btn ghost", async () => { at = null; keep("st_at", null); draw(); scrollTo(0, 0); }) : null));
    const whoRow = sel ? el("label", { className: "row st-who" }, el("span", { className: "soft small", textContent: "Clocking in" }), sel) : null;
    const pick = D.pick.length ? el("div", { className: "card st-pick" }, el("b", { textContent: "What are we making?" }), soft("These have no parts list yet, so tell the app and it fills in the stations."), ...D.pick.map((p) => el("div", { className: "row between" }, el("span", { textContent: `${p.job} · ${p.name ?? p.no}` }), D.can ? btn("Tell it", "chip", () => open(p.id)) : null))) : null;
    if (!at) {
      const areas = [...new Set(D.stations.map((s) => s.area))], tile = (s) => { const r = at_(s.key), on = r.reduce((n, x) => n + x.ons.length, 0), ready = r.filter((x) => state(x) === "ready").length, later = r.filter((x) => state(x) === "later").length, late = r.filter((x) => x.late && state(x) !== "later").length;
        return el("button", { type: "button", className: `st-tile${on ? " on" : ready ? " ready" : ""}`, onclick: () => { at = s.key; keep("st_at", at); draw(); scrollTo(0, 0); } }, el("b", { textContent: s.name }), el("div", { textContent: on ? `${n_(on, "person").replace("persons", "people")} working` : ready ? `${ready} ready` : "Nothing ready" }), soft([on && ready ? `${ready} ready` : null, later ? `${later} coming` : null, late ? `${late} late` : null].filter(Boolean).join(" · ") || " ")); };
      fill(root, top, whoRow, pick, ...areas.map((a) => el("section", {}, el("h3", { textContent: a }), el("div", { className: "st-tiles" }, ...D.stations.filter((s) => s.area === a).map(tile))))); return void scrollTo(0, y);
    }
    const r = at_(at), part = (k) => r.filter((x) => state(x) === k), on = part("on"), ready = part("ready"), later = part("later"), sec = (t, l) => l.length ? el("section", {}, el("h3", { textContent: `${t} (${l.length})` }), el("div", { className: "st-cards" }, ...l.map(card))) : null;
    fill(root, top, whoRow, sec("Working now", on), sec("Ready now", ready), !on.length && !ready.length ? el("p", { className: "soft", textContent: "Nothing is ready here right now." }) : null, later.length ? el("details", { className: "st-later", open: !on.length && !ready.length }, el("summary", {}, el("h3", { textContent: `Coming up (${later.length})` })), el("div", { className: "st-cards" }, ...later.map(card))) : null); scrollTo(0, y);
  }

  // One work order's stations: where it is, the time at each one, and changing the list.
  async function open(wo) {
    let R = await rpc("wo_route", { p_wo: wo }), edit = false; const body = el("div"), d = mini(R.no, body), back = again; again = async () => { try { R = await rpc("wo_route", { p_wo: wo }); if (d.isConnected) paint(); } catch {} }; d.addEventListener("close", () => { again = back; });
    const ch = (p) => async () => { R = await rpc("route_edit", { p: { wo, ...p } }); paint(); refresh(); };
    const form = (first_) => { const on = new Map(), go = btn("Fill in the stations", "btn", async () => { if (!on.size) throw new Error("Pick at least one."); await ch({ op: "make", make: [...on].map(([k, v]) => ({ k, ...v })) })(); });
      return el("div", { className: "card st-make" }, el("b", { textContent: first_ ? "What are we making?" : "Pick again" }), ...KINDS.map(([k, t, h]) => { const c = el("input", { type: "checkbox" }), hg = h ? el("input", { type: "checkbox" }) : null, hl = h ? el("label", { className: "st-hinge", hidden: true }, hg, "with hinge holes") : null; const set = () => { if (c.checked) on.set(k, h ? { hinge: hg.checked } : {}); else on.delete(k); if (hl) hl.hidden = !c.checked; }; c.onchange = set; if (hg) hg.onchange = set; return el("div", {}, el("label", {}, c, t), hl); }), go); };
    function step(s, i, L) {
      const mark = s.skipped ? "–" : s.done_at ? "✓" : s.ons.length ? "⏱" : "○", more = [s.done_at ? `${s.who ? `${first(s.who)}, ` : ""}${day(s.done_at.slice(0, 10))}` : null, s.minutes ? hm(s.minutes) : null, s.ons.length ? s.ons.map((o) => first(o.name)).join(", ") : null, s.skipped ? "skipped" : null, !s.sure && !s.done_at && !s.skipped ? "guess" : null].filter(Boolean).join(" · ");
      return el("div", { className: `st-step${s.done_at ? " done" : ""}${s.skipped ? " skip" : ""}` }, el("span", { className: "st-mark", textContent: mark, ariaHidden: "true" }), el("span", {}, el("b", { textContent: s.name }), more ? el("span", { className: "soft small", textContent: `  ${more}` }) : null),
        edit ? el("span", { className: "row" }, i ? btn("↑", "chip", ch({ op: "up", step: s.id }), { ariaLabel: `Move ${s.name} earlier` }) : null, i < L.length - 1 ? btn("↓", "chip", ch({ op: "down", step: s.id }), { ariaLabel: `Move ${s.name} later` }) : null, s.done_at || s.skipped ? btn("Put back", "chip", ch({ op: "back", step: s.id })) : btn("Skip", "chip", ch({ op: "skip", step: s.id }), { ariaLabel: `Skip ${s.name}` }), addAfter(s)) : null);
    }
    const addAfter = (s) => { const x = el("select", { ariaLabel: `Add a station after ${s.name}`, onchange: async () => { try { await ch({ op: "add", station: x.value, after: s.id })(); } catch (e) { toast(e.message); x.value = ""; } } }, el("option", { value: "", textContent: "+ Add" }), ...R.stations.map((k) => el("option", { value: k.key, textContent: k.name }))); return x; };
    function paint() {
      const groups = [...Map.groupBy ? Map.groupBy(R.steps, (s) => `${s.phase}${s.track}`).values() : Object.values(R.steps.reduce((a, s) => ((a[`${s.phase}${s.track}`] ??= []).push(s), a), {}))], i = R.info, begun = R.steps.some((s) => s.started_at || s.done_at), can = R.can && R.open && R.production;
      const [r0] = D?.rows.filter((r) => r.wo === wo) ?? [];
      fill(body, r0 ? el("b", { textContent: r0.job }) : null, i && R.steps.length ? soft(`${SRC[i.src]}${i.label ? ` (${i.label})` : ""}${i.edited ? ", then changed by hand" : ""}`) : null,
        i?.changed ? el("div", { className: "card st-guess" }, el("b", { textContent: "The design doesn't match these stations." }), can ? el("div", { className: "row wrap" }, !begun ? btn("Use the design", "btn", ch({ op: "refill" })) : null, btn("Keep these stations", "btn ghost", ch({ op: "keep" }))) : null) : null,
        !R.production ? soft("Only shop work orders have stations.") : !R.steps.length ? (can ? form(true) : soft("No stations yet.")) : null,
        ...groups.map((L) => el("section", { className: "st-group" }, el("h3", { textContent: `${L[0].label}${L[0].pieces ? ` (${n_(L[0].pieces, "piece")})` : ""}` }), ...L.map(step))),
        can && R.steps.length ? btn(edit ? "Finished changing" : "Change the stations", edit ? "btn" : "btn ghost", async () => { edit = !edit; paint(); }) : null, edit && !begun ? form(false) : null, edit && !begun && i?.src === "person" ? btn("Fill in from the design again", "link", ch({ op: "refill" })) : null,
        R.log.length ? el("details", {}, el("summary", { textContent: "What happened" }), ...R.log.map((l) => soft(`${day(l.at.slice(0, 10))} · ${l.what === "done" ? "Done: " : ""}${l.detail}${l.who ? ` · ${l.who}` : ""}${l.undone ? " (undone)" : ""}`))) : null, r0 ? btn("Open the job", "link", async () => { d.close(); await openJob(r0.job_id); }) : null);
    }
    paint(); return d;
  }

  const scanTitle = () => at ? `Scan a job for ${S(at)?.name ?? "this station"}` : "Scan a job";
  async function scanned(code, box, msg) {
    if (!D) await load(); const t = String(code).trim().toUpperCase(), hit = D.rows.filter((r) => [r.no.toUpperCase(), r.no.toUpperCase().replace(/^P-/, ""), String(r.job_id).toUpperCase()].includes(t) || r.no.toUpperCase().startsWith(`${t.startsWith("P-") ? t : `P-${t}`}-`)), here = hit.filter((r) => r.station === at);
    if (!hit.length) { msg.textContent = `"${String(code).slice(0, 40)}" isn't an open job in the shop.`; return; }
    if (!here.length) { msg.textContent = `${hit[0].job} has nothing left to do at ${S(at)?.name}.`; fill(box, btn("See its stations", "chip", () => open(hit[0].wo))); return; }
    msg.textContent = ""; fill(box, ...here.map(card));
  }
  return { load, open, scanned, scanTitle };
};
