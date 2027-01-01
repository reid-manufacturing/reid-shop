// Late orders, running low and price changes (on Buying), where a job stands (on the job), and follow-up emails to check (on a lead). 12/30/2026
// Nothing here places an order or sends an email.
export default ({ $, el, fill, rpc, toast, money2, day, goTab, sales, item }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), n_ = (n) => String(Math.round(Number(n) * 1000) / 1000), many = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  let want = [], timer; const thumb = (b, f) => { want.push([b, f]); clearTimeout(timer); timer = setTimeout(async () => { const w = want; want = []; for (let k = 0; k < w.length; k += 60) try { const r = await rpc("mat_thumbs", { p_files: [...new Set(w.slice(k, k + 60).map((x) => x[1]))] }); for (const [x, n] of w.slice(k, k + 60)) if (r[n]) fill(x, el("img", { src: r[n], alt: "" })); } catch { return; } }, 30); };
  const each = (u) => !u || /^(ea|each|pce|piece|pcs|pc)$/i.test(u), unit = (u) => each(u) ? "" : ` ${u.toLowerCase()}`, open = new Set();
  const fold = (k, title, kids, bad) => { const d = el("details", { className: "card ex-f", open: open.has(k) }, el("summary", { className: bad ? "neg" : "", textContent: title }), ...kids); d.ontoggle = () => d.open ? open.add(k) : open.delete(k); return d; };
  const more = (rows, draw, n = 12) => { const box = el("div"); fill(box, ...rows.slice(0, n).map(draw)); if (rows.length > n) box.append(el("button", { className: "chip", textContent: `Show all ${rows.length}`, onclick: () => fill(box, ...rows.map(draw)) })); return box; };

  // Claude's one-line answer to "where is it?", from our own email, papers and books.
  const WH = { came: "Looks like it came", coming: "On the way", late: "Late", call: "Check on it", new: "Just ordered" };
  const whereIs = (x) => x ? el("div", { className: `small ow ${x.s}` }, el("b", { textContent: `✦ ${WH[x.s]}${x.eta ? `, ${x.s === "late" ? "was due" : "due"} ${day(x.eta)}` : ""}. ` }), x.say) : null;
  async function buying() {
    const box = $("buyMore"), S = await sales(), [w, l, p, ow] = await Promise.all([rpc("orders_waiting").catch(() => null), rpc("running_low").catch(() => null), rpc("price_changes").catch(() => []), rpc("order_watch").catch(() => ({}))]), out = [];
    if (w?.can) {
      const late = w.rows.filter((r) => r.late), old = w.rows.filter((r) => !r.late && (r.due == null) && (r.old == null || r.old > 14));
      const row = (r) => el("div", { className: "in-item" }, el("div", { className: "mt-m" }, el("b", { textContent: `${r.po} ${r.vendor ?? ""}` }), el("div", { className: r.late ? "neg small" : "soft small", textContent: [r.late ? `${many(r.late, "day")} late` : r.old ? `ordered ${many(r.old, "day")} ago, no date` : "no order date", r.part ? "some of it came" : null, r.job, r.who].filter(Boolean).join(" · ") }),
        ...r.lines.slice(0, 4).map((x) => el("div", { className: "small", textContent: `${n_(x.left)}${x.left < x.of ? ` of ${n_(x.of)}` : ""}  ${x.what}` })), r.lines.length > 4 ? soft(`and ${r.lines.length - 4} more`) : null, r.num ? soft(`Their order: ${r.num}`) : null, whereIs(ow[r.po])),
        w.can_receive ? S.btn("It's here", "chip", async () => { await goTab("receiving"); const f = $("rcvFind"); f.value = r.po; f.oninput?.(); }) : null);
      if (late.length + old.length) out.push(fold("late", `Late orders (${late.length + old.length})`, [soft("Past the date they gave us, or over two weeks old with no date."), more(late.concat(old), row)], late.length));
    }
    if (l?.can) {
      const job = l.rows.filter((r) => r.kind === "job" && r.counted), un = l.rows.filter((r) => r.kind === "job" && !r.counted), low = l.rows.filter((r) => r.kind !== "job");
      const row = (r) => { const q = S.inp({ inputMode: "decimal", placeholder: "How many", ariaLabel: `How many ${r.name}`, className: "ex-q" }), pic = el("button", { type: "button", className: "ex-p", ariaLabel: `Open ${r.name}`, onclick: () => item(r.id) }); if (r.pic) thumb(pic, r.pic);
        return el("div", { className: "in-item" }, pic, el("div", { className: "mt-m" }, el("b", { textContent: r.name }), el("div", { className: "small", textContent: [r.need ? `Jobs need ${n_(r.need)}` : null, r.counted ? `${n_(r.have)}${unit(r.unit)} here` : "never counted", r.coming > 0 ? `${n_(r.coming)} coming` : null].filter(Boolean).join(" · ") }), soft([r.part, r.card, r.jobs?.map((j) => j.name || j.job).slice(0, 3).join(", ")].filter(Boolean).join(" · "))),
          el("div", { className: "row ex-a" }, q, S.btn("Ask for it", "chip", async () => { if (!/^\d+(\.\d+)?$/.test(q.value.trim()) || !(+q.value > 0)) { q.focus(); return toast("Type how many first."); } await rpc("ask_save", { p: { job: null, lines: [{ what: r.name, part: r.part, qty: q.value.trim(), unit: r.unit }], note: r.jobs?.length ? `For ${r.jobs.map((j) => j.job).join(", ")}` : null } }); q.value = ""; toast("The buyers can see it now. Nothing was ordered."); await asks(); }))); };
      if (job.length + low.length + un.length) out.push(fold("low", `Running low (${job.length + low.length + un.length})`, [soft("Stock counts aren't perfect. Look on the shelf before you ask. You type how many; nothing gets ordered by itself."),
        job.length ? el("h4", { textContent: `Not enough for the jobs (${job.length})` }) : null, job.length ? more(job, row) : null, low.length ? el("h4", { textContent: `Empty or nearly empty (${low.length})` }) : null, low.length ? more(low, row) : null,
        un.length ? el("h4", { textContent: `On a job's list, but never counted (${un.length})` }) : null, un.length ? more(un, row, 6) : null].filter(Boolean)));
    }
    if (p?.length) { const up = p.filter((x) => x.pct > 0).length, row = (x) => el("button", { type: "button", className: "in-item ex-r", onclick: () => item(x.id) }, el("div", { className: "mt-m" }, el("b", { textContent: x.name }), soft([x.vendor, x.part].filter(Boolean).join(" · ")), soft(`${money2(x.was)} on ${day(x.was_on.slice(0, 10))}, then ${money2(x.now)} on ${day(x.now_on.slice(0, 10))} (${x.po})`), x.odd ? soft("That's a big jump. It may be a different pack size.") : null),
        el("b", { className: x.pct > 0 ? "neg" : "", textContent: `${x.pct > 0 ? "▲ up" : "▼ down"} ${Math.abs(x.pct)}%` }));
      out.push(fold("price", `Prices that changed (${up} up, ${p.length - up} down)`, [soft("The last two times we bought the same part at the same place."), more(p, row)], up)); }
    fill(box, ...out);
  }
  let asks = async () => {}; const onAsk = (f) => { asks = f; };

  async function catchup(id) {
    const box = $("jCatch"); if (box.dataset.job !== id) { fill(box); box.dataset.job = id; } let d; try { d = await rpc("job_catchup", { p_job: id }); } catch { return; } if (box.dataset.job !== id) return; const c = d.c, S = await sales();
    const edit = () => { const a = (v, t) => S.inp ? el("textarea", { rows: 3, maxLength: 1500, value: v ?? "", ariaLabel: t }) : null, s = a(c?.stands, "Where it stands"), h = a(c?.holding, "What's holding it up"), n = a(c?.next, "What's next"); S.form("Where this job stands", [S.lab("Where it stands", s), S.lab("What's holding it up", h), S.lab("What's next", n)], "Save", async () => { await rpc("job_catchup_save", { p: { job: id, stands: s.value, holding: h.value, next: n.value } }); await catchup(id); return "Saved"; }); };
    const part = (t, v, cls = "") => v ? el("div", {}, el("b", { className: cls, textContent: `${t} ` }), v) : null; if (!c?.stands && !c?.next && !c?.holding) return fill(box, d.can_edit && c ? S.btn("Write where this job stands", "link small", edit) : null);
    fill(box, el("div", { className: "card ex-c" }, el("div", { className: "row between wrap" }, el("h3", { textContent: "Where this job stands" }), d.can_edit ? S.btn("Change", "link small", edit) : null), part("Now:", c.stands), part("Held up by:", c.holding, "neg"), part("Next:", c.next), part("Not sure:", c.unknown), soft(`As of ${day(c.as_of)}, ${c.by ? `by ${c.by}` : "written by Claude from work orders and email. Things may have changed since."}`)));
  }

  async function lead(box, id, again) {
    const d = await rpc("lead_draft", { p_lead: id }).catch(() => null); if (!d) return; const S = await sales(), t = el("textarea", { rows: 9, value: d.body ?? "", ariaLabel: "Email" }), s = S.inp({ value: d.subject ?? "", ariaLabel: "Subject" });
    const copy = async (v, say) => { try { await navigator.clipboard.writeText(v); toast(say); } catch { toast("Couldn't copy. Select the words and copy them."); } }, done = async (v) => { await rpc("lead_draft_done", { p_lead: id, p_done: v }); };
    fill(box, el("section", { className: "card ex-c" }, el("h3", { textContent: "Follow-up email, not sent" }), d.why ? el("div", { textContent: d.why }) : null, d.check ? el("div", {}, el("b", { textContent: "Check first: " }), d.check) : null, S.lab("Subject", s), t, el("div", { className: "row wrap" }, S.btn("Copy the email", "btn", () => copy(t.value, "Copied. Paste it into Outlook.")), S.btn("Copy the subject", "btn ghost", () => copy(s.value, "Subject copied")),
      S.btn("Done with this", "link small", async () => { await done(true); fill(box); toast("Put away", { label: "Undo", run: () => done(false).then(() => lead(box, id, again)) }); })), soft(`Written ${day(d.as_of)}${d.from ? ` for ${d.from} to send` : ""}. Nothing goes out unless you send it.`)));
  }
  return { whereIs, buying, onAsk, catchup, lead };
};
