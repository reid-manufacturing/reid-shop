// Shop board, late list, scan-to-move and the wall screen (Tyler 12/29/2026). Tap or scan a work order and it moves to its next step.
export default ({ $, el, fill, rpc, toast, day, openJob, openScan, goTab, brief, stations }) => {
  const LANES = [["draft", "Drafting"], ["ready", "Getting ready"], ["shop", "In production"], ["staged", "Staged"], ["install", "Installing"], ["gone", "Finished, but still open"]];
  let D = null, show = "all", find = "", run = 0, scanTo = null, wallT = [], lock = null;
  const btn = (t, cls, fn, more = {}) => { const b = el("button", { type: "button", className: cls, textContent: t, ...more }); b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const soft = (t) => el("div", { className: "soft small", textContent: t }), n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const plain = (s) => (s ?? "No step").replace(/^[\d.]+\s*-?\s*/, ""), ago = (at) => at ? Math.max(0, Math.floor((Date.now() - new Date(at)) / 864e5)) : null;
  const who = (r) => [r.job_name === r.name ? null : r.name, r.customer].filter(Boolean).join(" · ");
  const when = (r) => r.hold ? "On hold" : r.late ? `${n_(r.late, "day")} late, was due ${day(r.due)}` : r.lane === "gone" ? `was due ${r.due ? day(r.due) : "with no date"}` : r.due ? `due ${day(r.due)}` : "no due date";
  const soon = (r) => !r.late && !r.hold && r.lane !== "gone" && r.due && (new Date(`${r.due}T12:00`) - new Date(`${D.today}T12:00`)) / 864e5 <= 7;
  const beep = (ok) => { try { const c = (beep.c ??= new AudioContext()), o = c.createOscillator(), g = c.createGain(); o.frequency.value = ok ? 880 : 220; g.gain.value = .15; o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + (ok ? .12 : .4)); } catch {} };

  async function move(r, to, how = "tap", quiet) {
    const x = await rpc("wo_move", { p: { id: r.id, was: r.step ?? null, how, ...(to ? { to } : {}) } });
    if (!quiet) toast(x.same ? `${r.no} is already at ${plain(r.step)}` : `${r.no} is now at ${plain(x.row.step)}`, x.move ? { label: "Undo", run: () => undo(x.move) } : undefined);
    refreshSoon(); return x;
  }
  const undo = async (id) => { try { const x = await rpc("wo_move_undo", { p_move: id }); toast(`${x.row.no} is back at ${plain(x.row.step)}`); } catch (e) { toast(e.message); } refreshSoon(); };
  const refreshSoon = () => { if (!$("board").hidden) load().catch(() => {}); };

  function card(r) {
    const d = ago(r.since), acts = el("div", { className: "bd-acts" });
    if (D.can_move && r.next) acts.append(btn(`Move to ${plain(r.next)}`, "btn", () => move(r), { ariaLabel: `Move ${r.no} to ${plain(r.next)}` }));
    if (D.can_edit && r.lane === "gone") acts.append(btn("Close it", r.next ? "btn ghost" : "btn", async () => { await rpc("wo_save", { p: { id: r.id, set: { status: "Closed" }, was: { status: "Open" } } }); toast(`${r.no} is closed`, { label: "Undo", run: () => rpc("wo_save", { p: { id: r.id, set: { status: "Open" } } }).then(refreshSoon, (e) => toast(e.message)) }); await load(); }));
    return el("div", { className: `bd-card${r.late ? " late" : soon(r) ? " soon" : ""}${r.hold ? " hold" : ""}` },
      el("button", { type: "button", className: "bd-open", onclick: () => open(r.no) }, el("b", { textContent: r.job_name ?? r.name ?? r.no }), soft([r.no, who(r)].filter(Boolean).join(" · ")),
        r.held ? el("div", { className: "hold-line", textContent: `✋ HOLD: ${r.held}` }) : null, el("div", { className: "bd-when", textContent: when(r) }), soft(`${plain(r.step)}${d == null ? "" : d === 0 ? " since today" : ` for ${n_(d, "day")}`}`)), acts.childNodes.length ? acts : null);
  }

  async function load() {
    const me = ++run; let d; try { d = await rpc("shop_board"); } catch (e) { if (me === run && !D) fill($("board"), el("h2", { textContent: "Shop board" }), el("p", { textContent: e.message })); else if (me === run) toast(e.message); return; }
    if (me !== run) return; D = d; draw();
  }
  function draw() {
    const root = $("board"), body = el("div", { className: "bd-lanes" }), done = el("div"), late = D.rows.filter((r) => r.late).sort((a, b) => b.late - a.late), week = D.rows.filter(soon), y = scrollY;
    const q = el("input", { value: find, placeholder: "Find a job, customer or number", ariaLabel: "Find", oninput: () => { find = q.value; rows(); } });
    const chip = (k, t) => el("button", { type: "button", className: `chip${show === k ? " on" : ""}`, ariaPressed: String(show === k), textContent: t, onclick: () => { show = k; draw(); } });
    const rows = () => {
      const f = find.trim().toLowerCase(), hit = (r) => !f || [r.no, r.name, r.job_name, r.customer, r.pm].join(" ").toLowerCase().includes(f), list = (show === "late" ? late : show === "week" ? week : D.rows).filter(hit);
      fill(done); if (show !== "all") return fill(body, list.length ? el("div", { className: "bd-lane flat" }, ...list.map(card)) : el("p", { className: "soft", textContent: show === "late" ? "Nothing is late." : "Nothing is due in the next 7 days." }));
      const L = LANES.map(([k, t]) => [k, t, list.filter((r) => r.lane === k)]).filter((x) => x[2].length);
      const lane = ([k, t, rs]) => el("details", { className: `bd-lane ${k}`, open: k !== "gone" || !!f }, el("summary", {}, el("h3", { textContent: `${t} (${rs.length})` })), k === "gone" ? soft("These shipped or got installed, but nobody closed them.") : null, el("div", { className: "bd-lane flat-in" }, ...rs.map(card)));
      fill(body, ...(L.length ? L.filter((x) => x[0] !== "gone").map(lane) : [el("p", { className: "soft", textContent: "Nothing matches." })])); fill(done, ...L.filter((x) => x[0] === "gone").map(lane));
    };
    fill(root, el("div", { className: "row between wrap" }, el("h2", { textContent: "Shop board" }), el("div", { className: "row wrap" }, D.can_move ? btn("Scan to move", "btn", scanSetup) : null, btn("Wall screen", "btn ghost", wall))),
      el("div", { className: "chips" }, chip("all", `Everything (${D.rows.length})`), chip("late", `Late (${late.length})`), chip("week", `Due in 7 days (${week.length})`)), q, body, done); rows(); scrollTo(0, y);
  }

  const mini = (title, ...k) => { const d = el("dialog", { className: "mini bd-mini" }, el("div", { className: "row between" }, el("h2", { textContent: title }), el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => d.close() })), ...k); d.setAttribute("aria-label", title); d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal(); return d; };

  // One work order: what it is, one big button for the next step, every other step below. A scanned job code shows its open work orders.
  async function open(code) {
    const c = await rpc("wo_card", { p_code: code });
    if (!c.rows.length) throw new Error(`I can't find an open work order for "${String(code).slice(0, 40)}".`);
    if (c.rows.length > 1) { const d = mini("Which work order?", ...c.rows.map((r) => el("button", { type: "button", className: "bd-card bd-open", onclick: () => { d.close(); open(r.no).catch((e) => toast(e.message)); } }, el("b", { textContent: r.name ?? r.no }), soft(`${r.no} · ${plain(r.step)}`)))); return; }
    const r = c.rows[0], more = el("div", { className: "bd-more" }), go = (to) => async () => { await move(r, to); d.close(); }, all = el("div", { className: "bd-steps" }, ...c.steps.map((s) => s === r.step ? el("div", { className: "bd-now", textContent: `${s} (it's here now)` }) : btn(s, "chip", go(s))));
    const d = mini(r.no, el("b", { textContent: r.job_name ?? r.name ?? "" }), soft(who(r)), el("div", { className: `bd-when${r.late ? " late" : ""}`, textContent: r.closed ? "Closed" : when(r) }), el("p", {}, "Now at ", el("b", { textContent: plain(r.step) })),
      r.innergy ? soft(`Innergy still says ${plain(r.innergy)}.`) : null,
      c.can_move && !r.closed && r.next ? btn(`Move to ${plain(r.next)}`, "btn bd-big", go(r.next)) : null,
      c.can_move && !r.closed ? el("details", {}, el("summary", { textContent: "Pick a different step" }), all) : null,
      !c.can_move ? soft("Moving work orders isn't turned on for you. You can ask for it on the Permissions page.") : null,
      c.history?.length ? el("details", {}, el("summary", { textContent: "Where it's been" }), ...c.history.map((h) => soft(`${day(h.at.slice(0, 10))} · ${plain(h.step)}${h.who ? ` · ${h.who}` : ""}${h.how === "ship" ? " (shipped)" : ""}`))) : null,
      r.type === "Production" ? btn("Its stations", "btn ghost", () => stations(r.id)) : null,
      more, btn("Open the job", "link", () => { d.close(); return openJob(r.job_id); }));
    brief(r.job_id, r).then((k) => fill(more, ...k)).catch(() => {});
  }

  // Scan a stack: pick where they're going once, then every scan moves one.
  function scanSetup() {
    const s = el("select", { ariaLabel: "Where are they going?" }, el("option", { value: "", textContent: "Whatever step is next" }), ...D.steps.map((x) => el("option", { value: x, textContent: x }))); s.value = scanTo ?? "";
    const d = mini("Scan to move", el("label", {}, "Move what I scan to", s), btn("Start scanning", "btn", () => { scanTo = s.value || null; d.close(); return openScan("step"); }));
  }
  const scanTitle = () => scanTo ? `Moving to ${plain(scanTo)}` : "Moving to the next step";
  async function scanned(code, box, msg) {
    try {
      const c = await rpc("wo_card", { p_code: code }); if (!c.rows.length) throw new Error(`"${String(code).slice(0, 40)}" isn't an open work order.`);
      if (c.rows.length > 1) { beep(false); return fill(box, el("h3", { textContent: "Which one?" }), el("div", { className: "bd-steps" }, ...c.rows.map((r) => btn(`${r.no} ${r.name ?? ""} (${plain(r.step)})`, "chip", () => one(r, box))))); }
      await one(c.rows[0], box);
    } catch (e) { beep(false); msg.textContent = e.message; }
  }
  async function one(r, box) {
    const x = await move(r, scanTo, "scan", true); beep(true);
    const say = x.same ? `${r.no} is already at ${plain(r.step)}` : `✓ ${r.no} is now at ${plain(x.row.step)}`;
    fill(box, el("div", { className: `card scan-ok${x.back ? " bd-back" : ""}` }, el("b", { textContent: say }), el("div", { textContent: r.job_name ?? r.name ?? "" }), x.back ? el("div", { textContent: `That's backwards. It was at ${plain(x.from)}.` }) : null, x.move ? btn("Undo", "chip", async (b) => { await undo(x.move); b.remove(); }) : null, soft("Scan the next one, or close if you're done.")));
  }

  // For a TV in the shop: big, dark, refreshes itself, no money. Long lists turn their own pages.
  function wall() {
    if ($("bdWall")) return; const clock = el("b"), note = el("span"), lanes = el("div", { className: "wl-lanes" }), lateN = el("span", { className: "wl-late" }), box = el("div", { id: "bdWall", className: "wl" }); let at = 0, born = Date.now();
    const stop = () => { wallT.forEach(clearInterval); wallT = []; lock?.release?.().catch(() => {}); lock = null; box.remove(); removeEventListener("keydown", key); document.fullscreenElement && document.exitFullscreen().catch(() => {}); if (location.hash === "#wall") history.replaceState(null, "", location.pathname); if ($("board").hidden) goTab("board"); };
    const key = (e) => { if (e.key === "Escape") stop(); };
    const row = (r) => el("div", { className: `wl-c${r.late ? " late" : soon(r) ? " soon" : ""}` }, el("b", { textContent: r.job_name ?? r.name ?? r.no }), el("div", { textContent: [r.no.replace(/^P-/, ""), r.job_name === r.name ? null : r.name].filter(Boolean).join(" · ") }), r.held ? el("div", { className: "hold-line", textContent: `✋ HOLD: ${r.held}` }) : null, el("div", { className: "wl-w", textContent: r.hold ? "On hold" : r.late ? `${n_(r.late, "day")} late` : r.due ? `Due ${day(r.due)}` : "No date" }), r.lane === "ready" || r.lane === "draft" ? el("div", { textContent: plain(r.step) }) : null);
    const paint = () => { const L = D.rows.filter((r) => r.lane !== "gone"), late = L.filter((r) => r.late).length; lateN.textContent = late ? `${late} late` : "Nothing late"; lateN.classList.toggle("ok", !late);
      fill(lanes, ...LANES.slice(0, 5).map(([k, t]) => { const rs = L.filter((r) => r.lane === k).sort((a, b) => (b.late ?? 0) - (a.late ?? 0) || String(a.due ?? "9").localeCompare(String(b.due ?? "9"))); return el("section", {}, el("h2", { textContent: `${t} ${rs.length}` }), el("div", { className: "wl-list" }, ...(rs.length ? rs.map(row) : [el("p", { textContent: "Nothing here" })]))); })); };
    const get = async () => { try { D = await rpc("shop_board"); at = Date.now(); if (at - born > 6 * 36e5) { location.hash = "wall"; return location.reload(); } paint(); } catch {} tick(); };
    const tick = () => { clock.textContent = new Date().toLocaleString([], { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }); const old = at && Date.now() - at > 18e4; note.textContent = !at ? "Getting the list…" : old ? `Not updating since ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. Check the internet.` : ""; };
    box.append(el("header", {}, clock, lateN, note, el("button", { type: "button", textContent: "✕ Close", onclick: stop })), lanes); document.body.append(box); addEventListener("keydown", key); tick(); get();
    wallT = [setInterval(get, 6e4), setInterval(tick, 1e4), setInterval(() => { for (const l of lanes.querySelectorAll(".wl-list")) { const end = l.scrollTop + l.clientHeight >= l.scrollHeight - 4; l.scrollTo({ top: end ? 0 : l.scrollTop + l.clientHeight - 40, behavior: "smooth" }); } }, 12e3)];
    const wake = () => navigator.wakeLock?.request("screen").then((l) => { if ($("bdWall")) lock = l; else l.release(); }).catch(() => {}); wake(); wallT.push(setInterval(() => { if (!document.hidden && (!lock || lock.released)) wake(); }, 6e4));
    box.requestFullscreen?.().catch(() => {});
  }
  setInterval(() => { if (!document.hidden && !$("board").hidden && !$("bdWall") && !document.querySelector("dialog[open]") && document.activeElement?.closest?.("#board input") == null) load(); }, 9e4);
  return { load, open, wall, scanned, scanTitle };
};
