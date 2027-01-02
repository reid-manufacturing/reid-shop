// Scan the label on a part: what it is, how it looks, and remake it. Sending copies Microvellum's own program to the machine's folder; a person still loads and starts it. (Tyler 1/2/2027)
export default ({ el, fill, rpc, toast, openTask, openJob, drawPart, labels }) => {
  const soft = (t) => el("p", { className: "soft small", textContent: t }), inch = (v) => `${Math.round(Number(v) * 1000) / 1000}"`, day = (t) => (t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
  const M = { N500: "Homag N500 router", ANDI: "Anderson router", ANDIB: "Anderson, back side", D110: "Homag D110 drill and dowel", V200: "Homag V200", HBORE: "Accusystems edge drill" };
  const WHY = ["Chipped", "Scratched", "Cut wrong", "Drilled wrong", "Banding is bad", "Missing"], size = (p) => `${inch(p.len)} x ${inch(p.wid)}`;
  function box(title) { const b = el("div"), d = el("dialog", { className: "mini bd-mini" }, el("div", { className: "row between" }, el("h2", { textContent: title }), el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => d.close() })), b); d.addEventListener("close", () => d.remove()); document.body.append(d); d.showModal(); return [d, b]; }

  // One router to start with, the back side if it has one, and one machine for the edges.
  function picks(P) { const on = new Set(), flat = P.filter((g) => g.side === "front"), edge = P.filter((g) => /edge/.test(g.side)), first = ["N500", "ANDI", "V200", "ANDIB", "D110"].find((m) => flat.some((g) => g.m === m)), em = ["D110", "HBORE"].find((m) => edge.some((g) => g.m === m));
    for (const g of P) if ((g.side === "front" && g.m === first) || (g.side === "back" && !P.some((h) => on.has(h.id) && h.side === "back")) || (em && g.m === em && /edge/.test(g.side))) on.add(g.id); return on; }

  async function watch(at, id, d) { // the office PC copies it within a minute or so
    for (let i = 0; i < 60 && d.open; i++) { let r; try { r = await rpc("piece_sends", { p_id: id }); } catch { r = null; }
      if (r) fill(at, ...r.rows.map((x) => el("div", { className: `card${x.state === "sent" ? " scan-ok" : ""}`, role: "status" }, el("b", { textContent: `${x.state === "sent" ? "✓ " : ""}${M[x.m] ?? x.m}` }), el("div", { className: x.state === "failed" ? "neg" : "small", textContent: x.state === "waiting" ? (x.late ? "Still waiting. The office computer that sends it may be off." : "Sending…") : x.note }))));
      if (r && !r.rows.some((x) => x.state === "waiting")) return; await new Promise((s) => setTimeout(s, 4000)); } }

  function form(d, b, p) {
    const why = el("textarea", { rows: 2, placeholder: "What went wrong?", maxLength: 500, ariaLabel: "What went wrong?" }), n = el("input", { type: "number", min: 1, max: 500, value: 1, inputMode: "numeric" }), msg = el("div", { role: "status" }), on = picks(p.programs);
    fill(b, el("p", {}, el("b", { textContent: p.name }), el("br"), `${size(p)}, ${p.mat ?? ""}`),
      el("form", { className: "en-form", onsubmit: async (e) => { e.preventDefault(); const g = e.submitter; g.disabled = true;
        try { const r = await rpc("piece_remake", { p: { wo: p.wo, part: p.part, why: why.value, n: n.value, send: [...on] } }), at = el("div");
          fill(b, el("div", { className: "card scan-ok" }, el("b", { textContent: "✓ The remake is on the task list" }), el("div", { className: "small", textContent: `${p.name}, ${size(p)}` })), at, openTask ? el("button", { type: "button", className: "link", textContent: "Open the task", onclick: () => { d.close(); openTask(r.task); } }) : null, labels ? el("button", { type: "button", className: "chip", textContent: "Print a new label", onclick: () => labels(p.wo, p.part) }) : null); if (r.sent) watch(at, r.id, d);
        } catch (x) { g.disabled = false; fill(msg, el("p", { className: "neg", textContent: x.message })); } } },
        el("label", { textContent: "What went wrong?" }), el("div", { className: "chips" }, ...WHY.map((w) => el("button", { type: "button", className: "chip", textContent: w, onclick: () => { why.value = why.value.trim() ? `${why.value.trim()}, ${w.toLowerCase()}` : w; } }))), why,
        el("label", { textContent: "How many?" }, n),
        p.programs.length ? el("fieldset", {}, el("legend", { textContent: "Send its program to" }), ...p.programs.map((g) => el("label", { className: "tick" }, el("input", { type: "checkbox", checked: on.has(g.id), onchange: (e) => { e.target.checked ? on.add(g.id) : on.delete(g.id); } }), `${M[g.m] ?? g.m}${g.side === "front" ? "" : ` (${g.side})`}`)), soft("It lands in that machine's _Remakes folder. Check the board size before you run it.")) : soft("Microvellum never made a single-part program for this one, so engineering has to. It still goes on the task list."),
        msg, el("button", { className: "btn", textContent: "Remake it" }), el("button", { type: "button", className: "link", textContent: "‹ Back", onclick: () => card(d, b, p) })));
  }
  function card(d, b, p, all) {
    if (all) p.all = all; const pic = el("div"), L = (k, v) => (v ? el("div", { className: "small" }, el("b", { textContent: `${k}: ` }), v) : null), others = (p.all ?? []).filter((x) => x !== p);
    fill(b, el("h3", { textContent: p.name || "Part" }), el("div", { className: "big-n", textContent: size(p) }), L("Cabinet", [p.item, p.cab, p.room].filter(Boolean).join(" · ")), L("Material", p.mat), L("Edge banding", p.edges.join(", ")), L("Note", p.note), L("Work order", `${p.wo_name}${p.made ? `, made ${day(p.made)}` : ""}`), L("Job", p.job ? `${p.job.replace(/^P-/, "")} ${p.job_name}` : ""),
      el("div", { className: "row wrap" }, el("button", { type: "button", className: "btn", textContent: "Remake this part", onclick: () => form(d, b, p) }), labels ? el("button", { type: "button", className: "chip", textContent: "Print its label", onclick: () => labels(p.wo, p.part) }) : null, p.job_id && openJob ? el("button", { type: "button", className: "chip", textContent: "Open the job", onclick: () => { d.close(); openJob(p.job_id); } }) : null), pic,
      others.length ? el("details", {}, el("summary", { className: "small", textContent: `This label is also on ${others.length} other work order${others.length > 1 ? "s" : ""}. Check yours.` }), ...others.map((o) => el("button", { type: "button", className: "mv-row", onclick: () => { o.all = p.all; card(d, b, o); } }, el("span", { className: "mv-m" }, el("b", { textContent: o.wo_name }), el("span", { className: "small soft", textContent: [size(o), o.made && `made ${day(o.made)}`, o.programs.length ? null : "no single-part program"].filter(Boolean).join(" · ") }))))) : null);
    drawPart?.(pic, p.part).catch(() => fill(pic));
  }
  const show = (L) => { const [d, b] = box("Part"); card(d, b, L[0], L); };
  return {
    scanned: async (t) => { const L = await rpc("piece_find", { p: { code: t } }); if (!L.length) return false; show(L); return true; },
    // The square code on our own labels: work order, part, and the plain code in case Microvellum rebuilt the work order.
    exact: async (t) => { const [wo, part, code] = String(t).split(":"); let L = await rpc("piece_find", { p: { wo, part } }); if (!L.length && code) L = await rpc("piece_find", { p: { code } }); if (!L.length) return false; show(L); return true; },
    open: async (wo, part) => { const L = await rpc("piece_find", { p: { wo, part } }); if (!L.length) return toast("That part isn't in Microvellum anymore."); show(L); },
  };
};
