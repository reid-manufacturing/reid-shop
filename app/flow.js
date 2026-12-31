// Job flow (Tyler 12/30/2026): every job on one line through the shop, like trains on a map. "Where it is" shows the stop, "Will it make it" shows the work left against the date.
export default ({ $, el, fill, rpc, toast, day, openJob, goTab }) => {
  const STOPS = [["draw", "Draw"], ["order", "Order"], ["engineer", "Engineer"], ["ready", "Ready"], ["cut", "Cut"], ["build", "Build"], ["finish", "Finish"], ["staged", "Staged"], ["shipped", "Shipped"], ["install", "Install"]], AT = Object.fromEntries(STOPS.map(([k], i) => [k, i]));
  const WORK = { draw: "Draw", order: "Order", engineer: "Engineer", ready: "Ready", shop: "Shop", staged: "Ship" };
  // Rank, mark and words for each state: never color alone.
  const ST = { late: [0, "✕", "Late"], now: [1, "!", "Start now"], soon: [2, "◔", "Starts soon"], ok: [3, "✓", "On time"], none: [4, "?", "No date"], hold: [5, "‖", "On hold"] };
  const n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, keep = (k, v) => { try { localStorage.setItem(k, v); } catch {} }, kept = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const dn = (s) => Math.round(Date.parse(`${s}T12:00Z`) / 864e5), soft = (t) => el("div", { className: "soft small", textContent: t }), clean = (s) => (s ?? "").replace(/^[\d.]+\s*-?\s*/, "");
  let D = null, view = kept("fl_view") === "dates" ? "dates" : "where", only = null, openIds = new Set(), run = 0, timer = null, tv = null;

  const state = (w) => w.hold ? "hold" : !w.due ? "none" : ["shipped"].includes(w.stage) ? "ok" : w.due < D.today ? "late" : w.start_by <= D.today ? "now" : dn(w.start_by) - dn(D.today) <= 4 ? "soon" : "ok";
  function jobs() { const m = new Map(); for (const w of D.wos) { w.st = state(w); if (!m.has(w.job_id)) m.set(w.job_id, { id: w.job_id, name: w.job, no: w.job_no, customer: w.customer, wos: [] }); m.get(w.job_id).wos.push(w); }
    return [...m.values()].map((j) => { j.wos.sort((a, b) => ST[a.st][0] - ST[b.st][0] || (a.due ?? "9") .localeCompare(b.due ?? "9")); j.top = j.wos[0]; j.st = j.top.st; j.ons = j.wos.flatMap((w) => w.ons ?? []); return j; }).sort((a, b) => ST[a.st][0] - ST[b.st][0] || (a.top.start_by ?? "9").localeCompare(b.top.start_by ?? "9")); }
  const pill = (w) => { const late = w.st === "late" ? dn(D.today) - dn(w.due) : 0; return el("span", { className: `fl-pill ${w.st}`, textContent: `${ST[w.st][1]} ${late ? `${n_(late, "day")} late` : ST[w.st][2]}` }); };
  // What has to happen on it today, in plain words.
  const today = (w) => w.hold ? "Waiting. The job is on hold" : w.now?.length ? w.now.join(" and ") : w.no_list ? "Say what we're making" : { draw: "Finish the drawings", order: "Order the material", engineer: "Get it ready for the shop", ready: "Start it in the shop", cut: "Cut parts", build: "Build it", finish: "Check and pack it", staged: "Ship it", shipped: "On its way", install: "Finish the install" }[w.stage];
  const needs = (w) => ["late", "now"].includes(w.st) || ["cut", "build", "finish"].includes(w.stage);

  async function load() {
    const me = ++run; let d; try { d = await rpc("flow_home"); } catch (e) { if (me === run && !D) fill($("flow"), el("h2", { textContent: "Job flow" }), el("p", { textContent: e.message })); else if (me === run) toast(e.message); return; }
    if (me !== run) return; D = d; draw(); clearTimeout(timer); timer = setTimeout(function next() { if (!$("flow").hidden && !document.hidden && !tv) return load(); timer = setTimeout(next, 6e4); }, 6e4);
  }

  // ---- where it is ----
  function track(ws, small) {
    const N = STOPS.length, pos = (i) => (i + .5) / N * 100, by = new Map(); for (const w of ws) { const i = AT[w.stage] ?? 0; (by.get(i) ?? by.set(i, []).get(i)).push(w); }
    const lo = Math.min(...by.keys()), hi = Math.max(...by.keys());
    return el("div", { className: `fl-track${small ? " small" : ""}`, role: "img", ariaLabel: [...by].map(([i, l]) => `${l.length > 1 ? `${l.length} at ` : "At "}${STOPS[i][1]}`).join(", ") }, el("i", { className: "rail", style: `left:${pos(0)}%;right:${100 - pos(N - 1)}%` }), el("i", { className: "past", style: `left:${pos(0)}%;width:${pos(lo) - pos(0)}%` }), hi > lo ? el("i", { className: "some", style: `left:${pos(lo)}%;width:${pos(hi) - pos(lo)}%` }) : null,
      ...STOPS.map(([k], i) => el("i", { className: `stop${i < lo ? " done" : ""}`, style: `left:${pos(i)}%` })),
      ...[...by].map(([i, l]) => { const s = l.reduce((a, w) => ST[w.st][0] < ST[a][0] ? w.st : a, "hold"), on = l.some((w) => w.ons?.length); return el("b", { className: `car ${s}${on ? " on" : ""}`, style: `left:${pos(i)}%`, title: l.map((w) => `${w.no}: ${clean(w.step)}`).join("\n"), textContent: l.length > 1 ? `×${l.length}` : ST[s][1] }); }));
  }
  // ---- will it make it: the bar is the work left, the flag is the date. The bar has to end before the flag. ----
  const span = () => innerWidth < 700 ? [7, 42] : [14, 77];
  function dates(ws, [back, fwd]) {
    const t = dn(D.today), all = back + fwd, X = (n) => Math.max(0, Math.min(100, (n - t + back) / all * 100)), w = ws.find((x) => x.left?.length) ?? ws[0], segs = []; let c = t; for (const [s, d] of w.left ?? []) { const e = c + d * 7 / 5; segs.push([s, c, e]); c = e; }
    const due = w.due ? dn(w.due) : null, over = due != null && w.left?.length ? Math.ceil(c - due) : 0;
    return [w, over, el("div", { className: "fl-dates", role: "img", ariaLabel: `${n_(w.need ?? 0, "work day")} of work left${w.due ? `, due ${day(w.due)}` : ", no due date"}` }, ...weeks(back, fwd, X), el("i", { className: "tday", style: `left:${X(t)}%` }),
      ...segs.map(([s, a, b]) => el("span", { className: `seg ${s}${due != null && b > due ? " past" : ""}`, style: `left:${X(a)}%;width:${Math.max(.6, X(b) - X(a))}%`, title: WORK[s], textContent: X(b) - X(a) > WORK[s].length * (innerWidth < 700 ? 2.9 : 1.1) ? WORK[s] : "" })),
      due != null ? el("b", { className: `flag${due < t - back ? " off" : ""}${due > t + fwd ? " far" : ""}`, style: `left:${X(due)}%`, textContent: `⚑ ${day(w.due).replace(/, \d{4}$/, "")}` }) : null)];
  }
  function weeks(back, fwd, X) { const t = dn(D.today), o = []; for (let n = t - back; n <= t + fwd; n++) if (new Date(n * 864e5).getUTCDay() === 1) o.push(el("i", { className: "wk", style: `left:${X(n)}%` })); return o; }

  function wline(w) { const l = dates([w], span()); return el("div", { className: "fl-wo" }, el("div", {}, el("b", { textContent: w.name && w.name !== w.job ? w.name : w.no }), soft([w.no, clean(w.step), w.all_n ? `${w.done_n} of ${w.all_n} stations done${w.guess ? " (some are guesses)" : ""}` : null].filter(Boolean).join(" · "))), pill(w), view === "where" ? track([w], true) : l[2], el("div", { className: "small", textContent: `Today: ${today(w)}${w.who?.length ? ` (${w.who.join(", ")})` : ""}. ${w.due ? `Due ${day(w.due)}${w.need ? `, needs about ${n_(w.need, "more work day")}` : ""}` : "No due date"}.` })); }
  function line(j, wall) {
    const w = j.top, [dw, over, chart] = view === "dates" ? dates(j.wos, span()) : [w, 0, track(j.wos)], open = !wall && openIds.has(j.id), who = [...new Set(j.wos.flatMap((x) => x.who ?? []))], todo = [...new Set(j.wos.filter(needs).map(today))];
    const say = view === "dates" ? w.st === "hold" ? "On hold" : !dw.due ? "No due date yet" : !dw.left?.length ? `Due ${day(dw.due)}` : dw.due < D.today ? `Late, with about ${n_(dw.need, "work day")} still to do` : over > 0 ? `The work ends about ${n_(over, "day")} after the date` : `${n_(-over, "day")} to spare` : todo.length ? `Today: ${todo.slice(0, 2).join("; ")}${todo.length > 2 ? ` and ${todo.length - 2} more` : ""}` : `Next: ${today(w)}`;
    const head = el(wall ? "div" : "button", { className: "fl-line", ...(wall ? {} : { type: "button", ariaExpanded: String(open), onclick: () => { open ? openIds.delete(j.id) : openIds.add(j.id); draw(); } }) }, el("div", { className: "fl-name" }, el("b", { textContent: j.name }), el("div", { className: "fl-meta" }, pill(w), j.wos.length > 1 ? el("span", { className: "soft small", textContent: `${j.wos.length} work orders` }) : null)), chart,
      el("div", { className: "fl-say" }, el("span", { textContent: say }), j.ons.length ? el("span", { className: "fl-on", textContent: `● ${j.ons.map((o) => `${o.name}: ${o.at ?? "working"}`).join(", ")}` }) : who.length ? el("span", { className: "soft small", textContent: `On the list for ${who.join(", ")}` }) : null));
    return el("article", { className: `fl-job ${j.st}` }, head, open ? el("div", { className: "fl-more" }, ...j.wos.map(wline), el("button", { type: "button", className: "btn ghost", textContent: "Open the job", onclick: () => openJob(j.id) })) : null);
  }
  function heads(js) {
    if (view === "dates") { const [b, f] = span(), t = dn(D.today), step = 2, ms = []; for (let n = t - b; n <= t + f; n++) if (new Date(n * 864e5).getUTCDay() === 1) ms.push(n);
      return el("div", { className: "fl-line fl-heads" }, el("span"), el("div", { className: "fl-axis" }, ...ms.filter((n, i) => i % step === 0 && Math.abs(n - t) > 4 * step).map((n) => el("span", { style: `left:${(n - t + b) / (b + f) * 100}%`, textContent: new Date(n * 864e5).toLocaleDateString([], { month: "short", day: "numeric", timeZone: "UTC" }) })), el("b", { style: `left:${b / (b + f) * 100}%`, textContent: "Today" })), el("span")); }
    const c = STOPS.map(([k]) => js.reduce((n, j) => n + j.wos.filter((w) => w.stage === k).length, 0)), max = Math.max(...c);
    return el("div", { className: "fl-line fl-heads" }, el("span"), el("div", { className: "fl-stops" }, ...STOPS.map(([, t], i) => el("div", { className: c[i] === max && max > 2 ? "most" : "" }, el("span", { textContent: innerWidth < 600 ? { Engineer: "Eng.", Shipped: "Sent" }[t] ?? t : t }), el("b", { textContent: c[i] || "·", title: c[i] === max && max > 2 ? "The most work is waiting here" : "" })))), el("span"));
  }
  const key = () => view === "where" ? "Each line is a job. The marker is where it is now, and it moves right as the work gets done. ×2 means two work orders are at that stop." : "The bar is the work still to do, starting today. The flag is the date. If the bar goes past the flag, it won't make it at normal speed. Times are typical, not exact.";

  function draw() {
    const root = $("flow"), y = scrollY, js = jobs(), cnt = (s) => js.filter((j) => j.st === s).length, l = only ? js.filter((j) => j.st === only) : js, seg = el("div", { className: "dy-seg", role: "group", ariaLabel: "View" }, ...[["where", "Where it is"], ["dates", "Will it make it?"]].map(([v, t]) => el("button", { type: "button", className: view === v ? "on" : "", ariaPressed: String(view === v), textContent: t, onclick: () => { view = v; keep("fl_view", v); draw(); } })));
    fill(root, el("div", { className: "row between wrap dy-head" }, el("h2", { textContent: "Job flow" }), el("div", { className: "row wrap" }, seg, el("button", { type: "button", className: "btn ghost", textContent: "TV screen", onclick: wall }), goTab ? el("button", { type: "button", className: "btn ghost", textContent: "Today's lists", onclick: () => goTab("day") }) : null)),
      el("div", { className: "fl-counts" }, ...Object.keys(ST).filter((s) => cnt(s)).map((s) => el("button", { type: "button", className: `fl-count ${s}${only === s ? " on" : ""}`, ariaPressed: String(only === s), onclick: () => { only = only === s ? null : s; draw(); } }, el("b", { textContent: cnt(s) }), el("span", { textContent: `${ST[s][1]} ${ST[s][2]}` })))),
      el("p", { className: "soft small fl-key", textContent: key() }), el("div", { className: `fl-list ${view}` }, heads(l), ...l.map((j) => line(j))), l.length ? null : el("p", { textContent: "No open jobs with work orders." }), D.idle ? el("p", { className: "soft small", textContent: `${n_(D.idle, "open job")} ${D.idle === 1 ? "has" : "have"} no open work order, so ${D.idle === 1 ? "it isn't" : "they aren't"} on this screen.` }) : null); scrollTo(0, y);
  }

  // ---- TV ----
  function wall() {
    if (tv) return; const was = view, body = el("div", { className: "fl-list" }), clock = el("b"), note = el("span"), sum = el("span"), box = el("div", { className: "fl-tv", id: "flTv" }, el("header", {}, el("b", { textContent: "Jobs today" }), sum, note, clock, el("button", { type: "button", textContent: "✕ Close" })), body); let page = 0, at = Date.now(), lock = null; const born = Date.now(), ts = [];
    const stop = () => { ts.forEach(clearInterval); removeEventListener("keydown", esc); removeEventListener("resize", paint); lock?.release?.().catch(() => {}); box.remove(); tv = null; view = was; document.fullscreenElement && document.exitFullscreen().catch(() => {}); if (location.hash === "#flowtv") history.replaceState(null, "", location.pathname); if ($("flow").hidden) goTab?.("flow"); else load(); }, esc = (e) => e.key === "Escape" && stop();
    const paint = () => { const js = jobs().filter((j) => j.st !== "hold"), H = box.querySelector("header").offsetHeight, size = parseFloat(getComputedStyle(box).fontSize), per = Math.max(3, Math.floor((innerHeight - H - size * 5.5) / (size * 5.95))), pages = Math.max(1, Math.ceil(js.length / per)); page %= pages * 2; view = page < pages ? "where" : "dates"; const p = page % pages;
      sum.textContent = Object.keys(ST).filter((s) => js.some((j) => j.st === s)).map((s) => `${ST[s][1]} ${js.filter((j) => j.st === s).length} ${ST[s][2].toLowerCase()}`).join("   "); body.className = `fl-list ${view}`; fill(body, heads(js), ...js.slice(p * per, p * per + per).map((j) => line(j, true)), el("div", { className: "fl-foot", textContent: `${view === "where" ? "Where each job is" : "Work left against the date"} · page ${p + 1} of ${pages}` })); };
    const tick = () => { clock.textContent = new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }); note.textContent = Date.now() - at > 18e4 ? `Not updating since ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""; };
    const get = async () => { try { D = await rpc("flow_home"); at = Date.now(); if (at - born > 6 * 36e5) { location.hash = "flowtv"; return location.reload(); } paint(); } catch {} tick(); }, wake = () => navigator.wakeLock?.request("screen").then((l) => { if (tv) lock = l; else l.release(); }).catch(() => {});
    tv = box; box.querySelector("button").onclick = stop; document.body.append(box); box.requestFullscreen?.().catch(() => {}); addEventListener("keydown", esc); addEventListener("resize", paint); wake(); if (D) paint(); get();
    ts.push(setInterval(get, 6e4), setInterval(tick, 1e4), setInterval(() => { page++; if (D) paint(); }, 2e4), setInterval(() => { if (!document.hidden && (!lock || lock.released)) wake(); }, 6e4));
  }
  return { load, wall };
};
