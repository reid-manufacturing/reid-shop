// The top of a job: what's next, who has it, what it's waiting on, and holds that stop it. (Tyler 12/31/2026)
export default ({ $, el, fill, rpc, toast, day, openTask, changed }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), plain = (s) => (s ?? "").replace(/^[\d.]+\s*-?\s*/, ""), many = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const STOPS = { ship: "Don't let it leave", shop: "Don't build it", both: "Don't build it or let it leave" };
  let job = null, run = 0, map = null, mapAt = 0;
  // Which jobs are on hold, for lists. Asked for at most every 20 seconds.
  const holds = () => { if (!map || Date.now() - mapAt > 2e4) { mapAt = Date.now(); map = rpc("holds_on").catch(() => { map = null; return {}; }); } return map; };
  const flag = (h) => h ? el("div", { className: "hold-line", textContent: `✋ HOLD: ${h.why ?? h}` }) : null;
  const after = async (id) => { map = null; if (job === id) await draw(id); changed?.(); };
  const btn = (t, cls, fn) => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };

  async function draw(id) {
    const at = $("jNext"), me = ++run; if (job !== id) fill(at); job = id;
    let d; try { d = await rpc("job_next", { p_job: id }); } catch (e) { if (me === run) fill(at, soft(`What's next didn't load: ${e.message}`)); return; } if (me !== run) return;
    const bars = d.holds.map((h) => el("div", { className: "hold-bar" }, el("div", {}, el("b", { textContent: `✋ ON HOLD: ${h.why}` }), el("div", { className: "small", textContent: `${STOPS[h.stops]}. ${h.by ?? "Someone"} put this on ${day(h.at.slice(0, 10))}.` })),
      h.can_off ? btn("Take the hold off", "btn", async () => { await rpc("hold_off", { p_id: h.id }); toast("The hold is off.", { label: "Undo", run: async () => { try { await rpc("hold_put", { p: { job: id, stops: h.stops, why: h.why } }); await after(id); } catch (e) { toast(e.message); } } }); await after(id); }) : el("span", { className: "small", textContent: "An owner takes it off" })));
    const late = (x) => x && x < d.today, S = d.steps, first = 3;
    const step = (s) => el("div", { className: "nx-row" }, el("div", { className: "nx-b" }, el("b", { textContent: s.stations ? `${s.todo}. Next stop: ${s.stations}` : s.todo }), soft([s.name ?? s.no, `now at ${plain(s.step) || "no step"}`].join(" · "))),
      el("div", { className: "nx-r" }, s.on_it ? el("div", { className: "nx-on", textContent: `● ${s.on_it} on it now` }) : d.pm ? soft(`PM: ${d.pm}`) : soft("Nobody named"), s.due ? el("div", { className: `small${late(s.due) ? " neg" : ""}`, textContent: `${late(s.due) ? "was due" : "due"} ${day(s.due)}` }) : null));
    const task = (t) => el("button", { type: "button", className: "nx-row tap", onclick: () => openTask(t.id) }, el("div", { className: "nx-b", textContent: t.title }), el("div", { className: "nx-r" }, soft(t.who ?? "Nobody has it"), t.due ? el("div", { className: `small${t.late ? " neg" : ""}`, textContent: `${t.late ? "was due" : "due"} ${day(t.due)}` }) : null));
    const wait = [...d.pos.map((p) => ({ t: `${p.some ? "The rest of" : "Order"} ${p.no}${p.vendor ? ` from ${p.vendor}` : ""}`, s: p.due ? `${p.late ? "was due" : "due"} ${day(p.due)}` : "no date from them", bad: p.late })),
      ...(d.install ? [{ t: d.install.going ? "Install is going on" : `Install${d.install.crew ? ` with ${d.install.crew}` : ""}`, s: d.install.on ? `${d.install.going ? "started" : "set for"} ${day(d.install.on)}` : "no date set" }] : []), ...(d.item_left ? [{ t: `${many(d.item_left, "thing")} left to do on site`, s: "" }] : [])];
    const part = (t, ...k) => el("div", { className: "nx-part" }, el("h4", { textContent: t }), ...k), nothing = !S.length && !d.tasks.length && !wait.length;
    const more = S.length > first ? el("details", {}, el("summary", { className: "small", textContent: `${S.length - first} more` }), ...S.slice(first).map(step)) : null;
    const formAt = el("div"), put = d.can_hold && !d.closed ? el("button", { type: "button", className: "chip", textContent: "✋ Put a hold on it", onclick: () => form(id, formAt) }) : null;
    const past = d.past.length ? el("details", {}, el("summary", { className: "small soft", textContent: `Old holds (${d.past.length})` }), ...d.past.map((h) => soft(`${h.why} · ${h.by ?? "Someone"} ${day(h.at.slice(0, 10))}, taken off by ${h.off_name ?? "someone"} ${day(h.off_at.slice(0, 10))}`))) : null;
    if (d.closed && !bars.length) return fill(at, past);
    fill(at, ...bars, el("div", { className: "card nx" }, el("div", { className: "row between" }, el("h3", { textContent: "What's next" }), put), formAt,
      S.length ? part("In the works", ...S.slice(0, first).map(step), more) : null, d.tasks.length ? part("Tasks", ...d.tasks.map(task)) : null,
      wait.length ? part("Waiting on", ...wait.map((w) => el("div", { className: "nx-row" }, el("div", { className: "nx-b", textContent: w.t }), el("div", { className: `nx-r small${w.bad ? " neg" : ""}`, textContent: w.s })))) : null,
      nothing ? soft(d.gone ? "The work is finished. What's left is billing and closing it." : "Nothing is open on this job. If it's finished, close it.") : null, past));
  }

  function form(id, at) {
    if (at.childNodes.length) return fill(at); let stops = "ship";
    const why = el("input", { maxLength: 160, placeholder: "Waiting on a check", autocomplete: "off", required: true }), pick = el("div", { className: "chips" });
    const picks = () => fill(pick, ...Object.entries(STOPS).map(([k, t]) => el("button", { type: "button", className: `chip${stops === k ? " on" : ""}`, ariaPressed: String(stops === k), textContent: t, onclick: () => { stops = k; picks(); } }))); picks();
    const quick = el("div", { className: "chips" }, ...["Waiting on a check", "Waiting on the customer's OK", "Something is wrong with it"].map((t) => el("button", { type: "button", className: "chip", textContent: t, onclick: () => { why.value = t; } })));
    const go = el("button", { className: "btn", textContent: "Put it on hold" }), f = el("form", { className: "nx-form" }, el("b", { textContent: "What should stop?" }), pick, el("label", {}, "Why", why), quick, soft("Everyone who works here sees this. Leave out dollar amounts."), go);
    f.onsubmit = async (e) => { e.preventDefault(); go.disabled = true; try { await rpc("hold_put", { p: { job: id, stops, why: why.value } }); toast("It's on hold."); await after(id); } catch (x) { toast(x.message); } go.disabled = false; };
    fill(at, f); why.focus();
  }
  return { draw, holds, flag };
};
