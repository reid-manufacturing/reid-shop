// Today (Tyler 12/30/2026): each person's list for the day, made from the open work orders. Leads see everyone, move things and hand the lists out.
// The list is a suggestion until a lead hands it out. Start and Done use the same calls as Stations and Tasks, so there is one record of the work.
export default ({ $, el, fill, rpc, toast, day, openJob, openTask, goTab, stations, flow }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, first = (n) => (n ?? "").split(" ")[0];
  const hm = (m) => { m = Math.round(m); if (m < 60) return `${m} min`; const q = Math.round(m / 15) / 4, h = Math.floor(q), f = { 0: "", .25: "¼", .5: "½", .75: "¾" }[q - h]; return `${h || ""}${f} hour${q > 1 ? "s" : ""}`; };
  const keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} }, kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const btn = (t, cls, fn, more = {}) => { const b = el("button", { type: "button", className: cls, textContent: t, ...more }); b.onclick = async (e) => { e.stopPropagation(); if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (x) { toast(x.message); } finally { b.disabled = false; } }; return b; };
  const mini = (title, ...k) => { const d = el("dialog", { className: "mini bd-mini" }, el("div", { className: "row between" }, el("h2", { textContent: title }), el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => d.close() })), ...k); d.setAttribute("aria-label", title); d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal(); return d; };
  const LEVEL = ["No", "Learning", "Good", "Best"];
  let D = null, all = kept("dy_all") !== "0", at = null, run = 0, timer = null, tried = null, drag = null;
  const P = (id) => D.people?.find((p) => p.id === id), live = () => D.items.filter((i) => i.state !== "skipped"), of = (id) => live().filter((i) => (i.person ?? null) === id), sum = (l) => l.filter((i) => !i.done).reduce((n, i) => n + i.min, 0);
  const undo = (id) => ({ label: "Undo", run: async () => { try { await rpc("day_undo", { p_log: id }); toast("Put back"); } catch (e) { toast(e.message); } load(); } });
  const shift = (d, n) => { const x = new Date(`${d}T12:00Z`); do x.setUTCDate(x.getUTCDate() + n); while ([0, 6].includes(x.getUTCDay())); return x.toISOString().slice(0, 10); };
  const long = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });

  async function load() {
    const me = ++run; let d; try { d = await rpc("day_home", { p_day: at }); } catch (e) { if (me === run && !D) fill($("day"), el("h2", { textContent: "Today" }), el("p", { textContent: e.message })); else if (me === run) toast(e.message); return; }
    if (me !== run) return; D = d;
    // Nobody has made this day's list yet: a lead opening the page makes the suggestion. It stays a suggestion.
    if (D.lead && !D.made && tried !== D.day && D.day >= D.today) { tried = D.day; try { await rpc("day_make", { p_day: D.day }); if (me === run) return load(); } catch (e) { toast(e.message); } if (me !== run) return; }
    draw(); clearTimeout(timer); timer = setTimeout(function next() { if (!$("day").hidden && !document.hidden && !drag && !document.querySelector("dialog[open]")) return load(); timer = setTimeout(next, 3e4); }, 3e4);
  }

  // ---- doing the work ----
  async function start(i) {
    if (i.kind === "step") { const x = await rpc("station_start", { p: { step: i.step, person: D.me } }); toast(x.was ? `You're on it. Clocked out of ${x.was}` : "You're on it"); }
    else { let x = await rpc("task_clock", { p_task: i.task }); if (x?.why_needed) x = await rpc("task_clock", { p_task: i.task, p_why: "switched" }); toast("You're on it"); }
    await load();
  }
  async function done(i, ok) {
    if (i.station === "ship") return void goTab("shipping");
    if (i.kind === "step") {
      const x = await rpc("station_done", { p: { step: i.step, person: i.ons?.length === 1 ? i.ons[0].id : i.person ?? D.me, ...(ok ? { ok: true } : {}) } });
      if (x.ask) { const d = mini("Mark these done too?", el("p", { textContent: `Nobody marked ${x.ask} done on this job. If this is done, those are too.` }), el("div", { className: "row wrap" }, btn("Yes, all done", "btn", async () => { await done(i, true); d.close(); }), btn("Not yet", "btn ghost", async () => d.close()))); return; }
      toast(x.staged ? "Done. The whole job is ready to ship" : x.next ? `Done. Next: ${x.next}` : "Done", { label: "Undo", run: async () => { try { await rpc("station_undo", { p_log: x.undo }); toast("Put back"); } catch (e) { toast(e.message); } load(); } });
    } else if (i.kind === "task") { await rpc("task_done", { p_task: i.task }); toast("Done"); }
    else {
      const tick = async () => { await rpc("day_tick", { p_id: i.id }); toast("Done for today", { label: "Undo", run: async () => { try { await rpc("day_tick", { p_id: i.id, p_on: false }); } catch (e) { toast(e.message); } load(); } }); };
      if (!i.next || !D.can) await tick();
      else { const nx = i.next.replace(/^[\d.]+\s*-?\s*/, ""), d = mini("Is it ready for the next step?", el("p", { textContent: `${i.job}. The next step is "${nx}".` }), el("div", { className: "dy-pick" },
        btn(`Yes, move it to ${nx}`, "btn", async () => { const m = await rpc("wo_move", { p: { id: i.wo, was: i.wo_step, to: i.next } }); d.close(); toast(`Moved to ${nx}`, { label: "Undo", run: async () => { try { await rpc("wo_move_undo", { p_move: m.move }); toast("Put back"); } catch (e) { toast(e.message); } load(); } }); await load(); }),
        btn("No, but I'm done for today", "btn ghost", async () => { await tick(); d.close(); await load(); }))); return; }
    }
    await load();
  }
  const look = (i) => i.task ? openTask(i.task) : i.wo && (i.kind === "step" || /what we are making/.test(i.what)) ? stations(i.wo) : i.job_id ? openJob(i.job_id) : null;
  const flag = (i) => i.hold ? ["‖ On hold", "hold"] : i.late ? [`✕ ${n_(i.late, "day")} late`, "late"] : i.due ? [`${i.kind === "task" ? "Due" : "Job due"} ${day(i.due)}`, i.due <= shift(D.today, 3) ? "soon" : ""] : null;
  const facts = (i) => [i.pieces ? n_(i.pieces, "piece") : null, i.min ? `about ${hm(i.min)}${i.part ? " of it today" : ""}` : null].filter(Boolean).join(" · ");
  const chips = (i) => { const f = flag(i); return el("div", { className: "dy-chips" }, f ? el("span", { className: `dy-chip ${f[1]}`, textContent: f[0] }) : null, i.carried ? el("span", { className: "dy-chip", textContent: `↪ Carried over from ${day(i.carried)}` }) : null, i.lock ? el("span", { className: "dy-chip", textContent: "Locked" }) : null); };

  function big(i, n, now) {
    const mine = i.ons?.some((o) => o.id === D.me), acts = el("div", { className: "row wrap dy-acts" }), wait = i.before?.length && !i.ons?.length;
    if (!i.hold) {
      if ((i.kind === "task" || (i.kind === "step" && i.clock && D.can)) && !mine) acts.append(btn(wait ? "Start early" : "Start", wait || !now ? "btn ghost" : "btn", () => start(i), { ariaLabel: `Start ${i.what}` }));
      if ((i.kind !== "step" || D.can) && !wait) acts.append(btn(i.station === "ship" ? "Shipping papers" : "Done", mine || i.kind === "wo" ? "btn dy-ok" : "btn ghost", () => done(i), { ariaLabel: `${i.what} is done` }));
    }
    return el("article", { className: `card dy-big${now ? " now" : ""}` }, el("div", { className: "dy-n", textContent: n, ariaHidden: "true" }), el("div", { className: "dy-main" },
      el("button", { type: "button", className: "dy-open", onclick: () => look(i) }, el("b", { textContent: i.what }), i.job ? el("span", { textContent: i.job }) : null), facts(i) ? soft(facts(i)) : null, chips(i),
      wait ? el("div", { className: "dy-wait", textContent: `Wait for ${i.before.length > 2 ? `${n_(i.before.length, "station")} before it` : i.before.join(" and ")}` }) : null,
      ...(i.ons ?? []).map((o) => el("div", { className: "dy-onnow", textContent: `● ${o.id === D.me ? "You are" : `${first(o.name)} is`} on this now` })), acts.childNodes.length ? acts : null));
  }
  const bar = (pct, text, over) => el("div", { className: "dy-bar" }, el("div", { className: "dy-track", ariaHidden: "true" }, el("i", { className: over ? "over" : "", style: `width:${Math.min(100, pct)}%` })), el("span", { className: "small", textContent: text }));

  function mineView() {
    const l = (D.items ?? []).filter((i) => i.person === D.me && i.state === "given"), left = l.filter((i) => !i.done), fin = l.filter((i) => i.done), hi = `Hi ${first(D.my_name)}`;
    left.sort((a, b) => !!b.ons?.some((o) => o.id === D.me) - !!a.ons?.some((o) => o.id === D.me));
    if (!l.length) { const own = D.own ?? [];
      return [el("div", { className: "dy-hi" }, el("h3", { textContent: own.length ? `${hi}. Here are your tasks.` : `${hi}. Nothing on your list yet.` }), el("p", { className: "soft", textContent: D.day > D.today ? "Lists for that day aren't handed out yet." : "Today's list hasn't been handed out yet. It shows up here when it is." })),
        ...own.map((i, k) => big(i, k + 1, k === 0)), D.can ? el("div", { className: "row wrap" }, btn("See what's ready at the stations", "btn ghost", async () => goTab("stations"))) : null]; }
    return [el("div", { className: "dy-hi" }, el("h3", { textContent: left.length ? `${hi}. ${n_(left.length, "thing")} to do, about ${hm(sum(left))}.` : `${hi}. All done. Nice work!` }), bar(fin.length / l.length * 100, `${fin.length} of ${l.length} done`)),
      left.length ? el("h3", { className: "dy-h", textContent: left[0].ons?.some((o) => o.id === D.me) ? "You're on this" : "Do this first" }) : null, left.length ? big(left[0], 1, true) : null,
      left.length > 1 ? el("h3", { className: "dy-h", textContent: "Then" }) : null, ...left.slice(1).map((i, k) => big(i, k + 2, false)),
      fin.length ? el("details", { className: "dy-fin" }, el("summary", { textContent: `Done today (${fin.length})` }), ...fin.map((i) => el("div", { className: "dy-row done" }, el("span", { textContent: `✓ ${i.what}${i.job ? `, ${i.job}` : ""}` })))) : null];
  }

  // ---- everyone ----
  async function change(i, p, say) { const x = await rpc("day_change", { p: { id: i.id, ...p } }); toast(say, undo(x.undo)); await load(); }
  function edit(i) {
    const list = of(i.person ?? null).filter((x) => !x.done), k = list.findIndex((x) => x.id === i.id), out = i.state === "skipped", L = (p) => i.station ? p.skills?.[i.station] ?? 0 : 0;
    const ppl = D.people.filter((p) => p.crew !== "none" && p.id !== i.person).sort((a, b) => a.away - b.away || L(b) - L(a) || (i.kind === "step" ? (b.crew === "shop") - (a.crew === "shop") : (b.crew === "office") - (a.crew === "office")) || sum(of(a.id)) - sum(of(b.id)));
    let d; const go = (p, say) => async () => { await change(i, p, say); d.close(); }, mins = [15, 30, 60, 120, 240, 420];
    const give = (p) => { const b = btn("", "btn ghost", go({ person: p.id }, `Now on ${first(p.name)}'s list`), { disabled: p.away }); b.append(el("b", { textContent: p.name }), soft(p.away ? "Off today" : [L(p) ? LEVEL[L(p)] : null, sum(of(p.id)) ? `${hm(sum(of(p.id)))} so far` : "Nothing yet"].filter(Boolean).join(" · "))); return b; };
    d = mini(i.what, i.job ? el("p", { textContent: `${i.job}${i.no ? ` · ${i.no}` : ""}` }) : null, chips(i), soft([facts(i), i.guess ? "The time is a guess" : null, i.why].filter(Boolean).join(". ")),
      i.done ? el("p", { textContent: "✓ This is done." }) : el("div", {},
        el("h3", { textContent: i.person ? `${P(i.person)?.name ?? "Somebody"} has it. Give it to` : "Give it to" }), el("div", { className: "dy-ppl" }, ...ppl.map(give), i.person ? btn("Nobody yet", "btn ghost", go({ person: null }, "Taken off the list")) : null),
        el("h3", { textContent: "Or" }), el("div", { className: "row wrap" }, k > 0 ? btn("Do it first", "btn ghost", go({ before: list[0].id }, "Moved to the top")) : null, k > 1 ? btn("Move up one", "btn ghost", go({ before: list[k - 1].id }, "Moved up")) : null,
          out ? btn("Put it back", "btn ghost", go({ state: "back" }, "Back on the list")) : btn("Skip it today", "btn ghost", go({ state: "skipped" }, "Skipped for today")), i.state === "suggested" && i.person ? btn(i.lock ? "Unlock" : "Lock it here", "btn ghost", go({ lock: !i.lock }, i.lock ? "Unlocked" : "Locked. A new list won't move it")) : null, i.task || i.wo ? btn("Open it", "btn ghost", async () => { d.close(); look(i); }) : null),
        el("h3", { textContent: "How long should it take?" }), el("div", { className: "row wrap" }, ...mins.map((m) => btn(hm(m), `btn ghost${m === i.min ? " on" : ""}`, go({ minutes: m }, `Set to ${hm(m)}`))))));
  }
  function person(p) {
    let q = p; const body = el("div"); mini(p.name, body); const set = (x, say) => async () => { await rpc("day_person", { p: { person: p.id, day: D.day, ...x } }); toast(say); await load(); q = P(p.id) ?? q; paint(); };
    const pick = (opts, val, f) => el("div", { className: "dy-seg", role: "group" }, ...opts.map(([v, t]) => btn(t, v === val ? "on" : "", f(v, t), { ariaPressed: String(v === val) })));
    const office = [["drafting", "Drawings"], ["ordering", "Ordering material"], ["engineering", "Getting it ready for the shop"], ["install", "Installs"], ["ship", "Shipping"]].map(([key, name]) => ({ key, name }));
    const paint = () => fill(body, el("h3", { textContent: D.day === D.today ? "Here today?" : `Here ${day(D.day)}?` }), pick([[false, "Yes, here"], [true, "Off"]], q.away, (v) => set({ away: v }, v ? "Marked off. Make the list again to share out the work" : "Marked here")),
      el("h3", { textContent: "Works in" }), q.crew_guess ? soft(`My guess is the ${q.crew}. Pick one to make it certain.`) : null, pick([["shop", "The shop"], ["office", "The office"], ["none", "Not on lists"]], q.crew_guess ? null : q.crew, (v, t) => set({ crew: v }, `${first(p.name)}: ${t.toLowerCase()}`)),
      el("h3", { textContent: "Hours a day" }), pick([4, 6, 8, 10].map((h) => [h, String(h)]), (q.cap + 30) / 60, (h) => set({ hours: h }, `${h} hours`)),
      el("h3", { textContent: "What can they do?" }), el("div", { className: "dy-skills" }, ...(q.crew === "office" ? office : D.stations).map((s) => el("div", { className: "dy-skill" }, el("span", { textContent: s.name }),
        pick(LEVEL.map((t, v) => [v, t]), q.skills[s.key] ?? 0, (v) => async () => { await rpc("person_skill_set", { p_person: p.id, p_skill: s.key, p_level: v }); q.skills[s.key] = v; paint(); })))));
    paint();
  }

  function row(i, n) {
    const free = !i.done && !i.ons?.length, r = el("div", { className: `dy-row${i.done ? " done" : ""}${i.ons?.length ? " on" : ""}${i.state === "suggested" ? " sug" : ""}`, draggable: free }), f = flag(i);
    r.append(el("button", { type: "button", className: "dy-item", onclick: () => edit(i) }, el("span", { className: "dy-num", textContent: i.done ? "✓" : i.ons?.length ? "●" : n }), el("span", { className: "dy-txt" }, el("b", { textContent: i.what }), i.job ? el("span", { textContent: i.job }) : null,
      el("span", { className: "soft small", textContent: [i.ons?.length ? `${i.ons.map((o) => first(o.name)).join(", ")} on it now` : i.done ? "Done" : hm(i.min) + (i.part ? " of it" : ""), i.carried ? "↪ carried over" : null, i.lock ? "locked" : null, !i.person ? i.why : null].filter(Boolean).join(" · ") }), f && (f[1] || !i.job) && !i.done ? el("span", { className: `dy-chip ${f[1]}`, textContent: f[0] }) : null)));
    r.addEventListener("dragstart", (e) => { drag = i; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(i.id)); r.classList.add("drag"); }); r.addEventListener("dragend", () => { drag = null; document.querySelectorAll(".dy-col.over,.dy-row.over,.dy-row.drag").forEach((x) => x.classList.remove("over", "drag")); });
    r.addEventListener("dragover", (e) => { if (drag && drag.id !== i.id && !i.done) { e.preventDefault(); r.classList.add("over"); } }); r.addEventListener("dragleave", () => r.classList.remove("over"));
    r.addEventListener("drop", (e) => { if (!drag || drag.id === i.id || i.done) return; e.preventDefault(); e.stopPropagation(); const x = drag; drag = null; change(x, { ...((i.person ?? null) === (x.person ?? null) ? {} : { person: i.person ?? null }), before: i.id }, "Moved").catch((er) => { toast(er.message); load(); }); });
    return r;
  }
  function col(p) {
    const id = p?.id ?? null, l = of(id), left = l.filter((i) => !i.done), fin = l.filter((i) => i.done), m = sum(l), pct = p ? m / p.cap * 100 : 0, sug = left.filter((i) => i.state === "suggested").length;
    const c = el("section", { className: `dy-col${p ? "" : " none"}${p?.away ? " away" : ""}` }, el("header", {}, p ? el("button", { type: "button", className: "dy-name", onclick: () => person(p), title: "Skills, hours, off today" }, el("b", { textContent: p.name }), el("span", { textContent: "⋯", ariaHidden: "true" })) : el("b", { textContent: `Not on anyone's list (${left.length})` }),
        p ? p.on ? el("div", { className: "dy-onnow", textContent: `● On now: ${p.on}` }) : null : soft("Tap one to give it to somebody, or drag it."), p && !p.away ? bar(pct, m ? `${hm(m)} of work, ${hm(p.cap)} in the day${pct > 100 ? ". Too much!" : pct >= 90 ? ". Full" : ""}` : fin.length ? "All done" : "Nothing yet", pct > 100) : p ? soft("Off") : null, fin.length ? soft(`✓ ${fin.length} of ${l.length} done`) : null),
      ...left.map((i, n) => row(i, n + 1)), fin.length ? el("details", {}, el("summary", { textContent: `Done (${fin.length})` }), ...fin.map((i) => row(i))) : null, p && sug ? btn(`Hand out ${first(p.name)}'s list`, "btn ghost", () => hand(p)) : null);
    c.addEventListener("dragover", (e) => { if (drag) { e.preventDefault(); c.classList.add("over"); } }); c.addEventListener("dragleave", (e) => { if (!c.contains(e.relatedTarget)) c.classList.remove("over"); });
    c.addEventListener("drop", (e) => { if (!drag) return; e.preventDefault(); const x = drag; drag = null; c.classList.remove("over"); if ((x.person ?? null) === id) return; change(x, { person: id }, p ? `Now on ${first(p.name)}'s list` : "Taken off the list").catch((er) => { toast(er.message); load(); }); });
    return c;
  }
  async function hand(p) { const x = await rpc("day_hand", { p_day: D.day, p_person: p?.id ?? null }); toast(p ? `${first(p.name)} can see the list now` : `${n_(x.people, "list")} handed out`, undo(x.undo)); await load(); }
  function help() { const m = D.missing ?? {}, g = D.people.filter((p) => p.crew_guess && p.crew !== "none"), l = [];
    if (g.length) l.push(`Nobody has said who works in the shop and who works in the office, so I guessed for ${g.length === 1 ? g[0].name : `${g.length} people`}. Tap a name to fix it.`);
    if (m.skills) l.push(`${m.skills === m.stations ? "No station has anyone marked as able to run it." : `${m.skills} of ${m.stations} stations have nobody marked as able to run them.`} Until then that work is shared evenly in the shop. Tap a name, then look for "What can they do?"`);
    if (m.times) l.push("The times are guesses. They get better by themselves as people tap Start and Done."); if (m.no_list) l.push(`${n_(m.no_list, "work order")} near the shop ${m.no_list === 1 ? "has" : "have"} no station list, so only the office step shows.`); if (m.no_date) l.push(`${n_(m.no_date, "work order")} ${m.no_date === 1 ? "has" : "have"} no date.`);
    return l.length ? el("details", { className: "card dy-help" }, el("summary", { textContent: `What would make this list better (${l.length})` }), el("ul", {}, ...l.map((t) => el("li", { textContent: t })))) : null; }
  function allView() {
    const l = live(), given = l.filter((i) => i.person), fin = given.filter((i) => i.done), sug = given.filter((i) => i.state === "suggested" && !i.done).length, on = D.people.filter((p) => p.on).length, skip = D.items.filter((i) => i.state === "skipped"), none = of(null), it = sug === 1 ? "it" : "them";
    const act = D.people.filter((p) => p.crew !== "none" && (of(p.id).length || p.on)), idle = D.people.filter((p) => !act.includes(p));
    return [el("div", { className: "dy-top card" }, el("div", {}, el("b", { className: "dy-sum", textContent: !l.length ? "Nothing planned" : sug ? `${n_(sug, "thing")} suggested. Nobody sees ${it} until you hand ${it} out.` : `${fin.length} of ${given.length} done` }), given.length && !sug ? bar(fin.length / given.length * 100, on ? `${on} working right now` : "Nobody is clocked in right now") : null),
        el("div", { className: "row wrap" }, sug ? btn("Hand out all the lists", "btn", () => hand(null)) : null, D.day >= D.today ? btn("Make the list again", "btn ghost", async () => { await rpc("day_make", { p_day: D.day }); toast("New list made. Handed out and locked things stayed put"); await load(); }) : null)), help(),
      el("div", { className: "dy-cols" }, none.length ? col(null) : null, ...act.map(col)),
      idle.length ? el("div", { className: "dy-idle" }, el("h3", { textContent: "Nothing on their list" }), el("div", { className: "row wrap" }, ...idle.map((p) => btn(`${p.name}${p.away ? " (off)" : ""}`, "btn ghost", async () => person(p))))) : null,
      skip.length ? el("details", { className: "dy-fin" }, el("summary", { textContent: `Skipped today (${skip.length})` }), ...skip.map((i) => row(i, "–"))) : null];
  }

  function draw() {
    const y = scrollY, seg = (opts, val, f, label) => el("div", { className: "dy-seg", role: "group", ariaLabel: label }, ...opts.map(([v, t]) => el("button", { type: "button", className: v === val ? "on" : "", ariaPressed: String(v === val), textContent: t, onclick: () => f(v) }))), who = D.lead && all, next = shift(D.today, 1);
    fill($("day"), el("div", { className: "row between wrap dy-head" }, el("div", {}, el("h2", { textContent: D.day === D.today ? "Today" : D.day === next ? "Next work day" : "Day plan" }), soft(long(D.day))),
      el("div", { className: "row wrap" }, D.lead ? seg([[true, "Everyone"], [false, "My list"]], who, (v) => { all = v; keep("dy_all", v ? "1" : "0"); draw(); }, "Whose list") : null, D.lead ? seg([[D.today, "Today"], [next, day(next)]], D.day, (v) => { at = v === D.today ? null : v; load(); }, "Which day") : null, flow ? btn("See the jobs", "btn ghost", async () => flow()) : null)),
      ...(who ? allView() : mineView())); scrollTo(0, y);
  }
  return { load };
};
