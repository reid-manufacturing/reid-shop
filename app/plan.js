// Billing plan (12/29/2026): a job's price in parts, what each part waits on, and one tap to bill it. The invoice opens filled in; a person checks and saves it.
export default ({ $, el, fill, rpc, toast, day, money2, openJob, openEntry, sales }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), num = (v) => Number(String(v ?? "").replace(/[$,%\s]/g, "")) || 0, r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
  const WAITS = { now: "Right away", materials: "When every order for the job is in", shipped: "When it has all shipped", installed: "When the install is done", date: "On a day", hand: "When we say so" };
  const wait = (p) => p.waits === "date" ? `Waits until ${day(p.on)}` : { materials: "Waits on materials", shipped: "Waits on shipping", installed: "Waits on the install", hand: "Waits until you say it's ready", now: "Ready" }[p.waits];
  let run = 0;

  async function start(part) { const s = await rpc("plan_bill_start", { p_part: part.id }); for (const d of document.querySelectorAll("dialog[open]")) d.close(); await openEntry("invoice", null, s); toast(s.customer ? `This one is for: ${part.label}` : "Pick the customer. We don't know which QuickBooks customer this job is yet."); }
  // The "Bill this" button on a job uses the plan when there is one.
  async function next(job) { const d = await rpc("job_plan", { p_job: job }).catch(() => null), L = (d?.parts ?? []).filter((p) => !p.bill), p = L.find((x) => x.ready) ?? L[0]; if (!p) return false; await start(p); return true; }

  async function draw(id) {
    const me = ++run, box = $("jPlan"); if (box.dataset.job !== id) { fill(box); box.dataset.job = id; } let d; try { d = await rpc("job_plan", { p_job: id }); } catch { return; } if (me !== run) return; if (!d.money) return fill(box); const S = await sales(); if (me !== run) return;
    const again = () => draw(id);
    if (!d.parts.length) return fill(box, d.can ? el("div", {}, S.btn("Bill this job in parts", "chip", () => edit(S, id, d, again))) : null);
    const done = r2(d.parts.filter((p) => p.bill).reduce((s, p) => s + Number(p.amount), 0));
    fill(box, el("div", { className: "row between wrap" }, el("h3", { textContent: "Billing plan" }), d.can ? S.btn("Change it", "chip", () => edit(S, id, d, again)) : null), soft(`${money2(done)} of ${money2(d.price)} billed${d.taxable ? ", before tax" : ", no tax"}`),
      el("div", { className: "bp-bar" }, el("i", { style: `width:${Math.min(100, done / d.price * 100)}%` })),
      ...d.parts.map((p) => el("div", { className: "in-item" }, el("div", { className: "mt-m" }, el("b", { textContent: p.label }), el("div", { className: `small ${p.ready ? "bp-go" : "soft"}`, textContent: p.bill ? `Billed, invoice ${p.bill.no}${p.bill.st === "draft" ? " (only a draft so far)" : p.bill.st === "problem" ? " (needs a look)" : ""}` : p.ready ? "Ready to bill" : wait(p) })),
        el("div", { className: "bp-n" }, el("b", { textContent: money2(p.amount) }), p.pct ? soft(`${Number(p.pct)}%`) : null),
        d.can && !p.bill ? el("div", { className: "row wrap bp-a" }, S.btn("Bill it", p.ready ? "btn" : "chip", () => start(p)), S.btn("Bill some of it", "link small", () => some(S, p, again)), p.hand ? S.btn("Not ready yet", "link small", async () => { await rpc("plan_ready", { p_part: p.id, p_ready: false }); await again(); }) : p.ready ? null : S.btn("It's ready", "link small", async () => { await rpc("plan_ready", { p_part: p.id, p_ready: true }); await again(); })) : null)));
  }

  function some(S, p, again) {
    const pct = S.inp({ inputMode: "decimal", placeholder: "Like: 25" }), amt = S.inp({ inputMode: "decimal", placeholder: "Or dollars" }), note = soft("");
    const say = () => { const a = r2(num(amt.value)); note.textContent = a > 0 ? `${money2(a)} now, ${money2(r2(p.amount - a))} left for later` : ""; };
    pct.oninput = () => { amt.value = num(pct.value) ? String(r2(p.amount * num(pct.value) / 100)) : ""; say(); }; amt.oninput = () => { pct.value = ""; say(); };
    S.form("Bill some of it", [el("p", { textContent: `${p.label}: ${money2(p.amount)} to bill` }), el("div", { className: "je-2" }, S.lab("Percent of this part", pct), S.lab("Amount before tax", amt)), note], "Make the invoice", async () => { const id = await rpc("plan_split", { p_part: p.id, p_amount: r2(num(amt.value)) }); await again(); setTimeout(() => start({ id, label: p.label }).catch((e) => toast(e.message)), 0); });
  }

  function edit(S, job, d, again) {
    const st = d.start ?? {}, price = S.inp({ inputMode: "decimal", value: d.price ?? st.price ?? "" }), tax = el("input", { type: "checkbox", checked: d.taxable ?? st.taxable ?? true }), list = el("div", { className: "bp-list" }), sum = el("div", { className: "small" }), P = num;
    let rows = d.parts.map((p) => ({ ...p, how: p.pct ? "pct" : "amt", v: String(Number(p.pct ?? p.amount)), billed: p.bill && !p.bill.ours ? p.bill.no : "" }));
    const amtOf = (r) => r.bill?.ours ? Number(r.amount) : r.how === "pct" ? r2(P(price.value) * P(r.v) / 100) : r2(P(r.v));
    const total = () => { const t = r2(rows.reduce((s, r) => s + amtOf(r), 0)), left = r2(P(price.value) - t), ok = Math.abs(left) <= 0.05; sum.className = `small ${ok ? "bp-go" : "neg"}`; sum.textContent = !rows.length ? "" : ok ? "The parts add up." : left > 0 ? `${money2(left)} not in a part yet` : `${money2(-left)} too much`; list.querySelectorAll(".bp-calc").forEach((c, i) => { c.textContent = rows[i].how === "pct" ? money2(amtOf(rows[i])) : ""; }); };
    const from = (L) => { let used = 0; const out = []; for (const x of L ?? []) { if (x.pct != null) { used += Number(x.pct); out.push({ label: x.label, how: "pct", v: String(Number(x.pct)), waits: x.waits }); } else if (used < 100) { out.push({ label: x.label, how: "pct", v: String(r2(100 - used)), waits: x.waits }); used = 100; } } return out; };
    const paint = () => { fill(list, ...rows.map((r, i) => { const lock = !!r.bill?.ours, label = S.inp({ value: r.label ?? "", maxLength: 120, placeholder: "What it's for", ariaLabel: `Part ${i + 1}`, oninput: (e) => (r.label = e.target.value) }), v = S.inp({ inputMode: "decimal", value: r.v ?? "", disabled: lock, ariaLabel: `How much, part ${i + 1}`, oninput: (e) => { r.v = e.target.value; total(); } }),
        how = el("select", { disabled: lock, ariaLabel: "Percent or dollars", onchange: (e) => { const a = amtOf(r); r.how = e.target.value; r.v = a ? String(r.how === "pct" ? r2(a / (P(price.value) || 1) * 100) : a) : r.v; v.value = r.v; total(); } }, el("option", { value: "pct", textContent: "%" }), el("option", { value: "amt", textContent: "$" })), on = S.inp({ type: "date", value: r.on ?? "", hidden: r.waits !== "date", ariaLabel: "Day", oninput: (e) => (r.on = e.target.value) }),
        w = el("select", { ariaLabel: "When", onchange: (e) => { r.waits = e.target.value; on.hidden = r.waits !== "date"; } }, ...Object.entries(WAITS).map(([k, t]) => el("option", { value: k, textContent: t }))), b = el("select", { ariaLabel: "Already billed?", onchange: (e) => (r.billed = e.target.value) }, el("option", { value: "", textContent: "Not billed yet" }), ...[...new Set([...d.invoices.map((x) => x.no), r.billed].filter((x) => x && x !== "before"))].map((n) => { const x = d.invoices.find((z) => z.no === n); return el("option", { value: n, textContent: `Billed on ${n}${x ? ` (${money2(x.total)})` : ""}` }); }), el("option", { value: "before", textContent: "Already billed another way" }));
      how.value = r.how; w.value = r.waits ?? "hand"; r.waits ??= "hand"; b.value = r.billed ?? "";
      return el("div", { className: "bp-row" }, label, el("div", { className: "bp-v" }, v, how, el("span", { className: "bp-calc soft small" })), w, on, lock ? soft(`On invoice ${r.bill.no}`) : b, lock ? null : S.btn("Take out", "link small", () => { rows.splice(i, 1); paint(); })); })); total(); };
    const set = (L) => () => { // earlier invoices that match a part to the dollar are picked for you
      rows = from(L); const free = [...d.invoices]; for (const r of rows) { const k = free.findIndex((x) => Math.abs(Number(x.sub) - amtOf(r)) <= 1); if (k >= 0) r.billed = free.splice(k, 1)[0].no; } paint(); };
    price.oninput = total; const f = st.forms ?? {}, picks = d.parts.length ? null : el("div", { className: "chips" }, ...[[st.quote?.length ? "Like their quote" : null, st.quote], ["60 / 30 / 10", f.home], ["Half and half", f.parts], ["Half, then monthly", f.business?.slice(0, 2)], ["All at once", [{ label: "Whole job", pct: 100, waits: "shipped" }]]].filter(([n, L]) => n && L?.length).map(([n, L]) => S.btn(n, "chip", set(L))));
    S.form(d.parts.length ? "Change the billing plan" : "Bill this job in parts", [S.lab("Job price before tax", price), st.from ? soft(`From ${st.from}. Change it if it's wrong.`) : null, el("label", { className: "bp-tax" }, tax, "Charge sales tax"), soft("Approved change orders go on the next bill by themselves, so leave them out."), picks, list, el("div", { className: "row between wrap" }, S.btn("+ Add a part", "chip", () => { rows.push({ label: "", how: "pct", v: "", waits: "hand", billed: "" }); paint(); }), sum)].filter(Boolean), "Save the plan", async () => {
      await rpc("plan_save", { p: { job, price: String(P(price.value)), taxable: tax.checked, parts: rows.map((r) => ({ id: r.id, label: r.label, pct: r.how === "pct" ? String(P(r.v)) : null, amount: r.how === "amt" ? String(P(r.v)) : null, waits: r.waits, on: r.on || null, billed: r.billed || null })) } }); await again(); return "Saved"; });
    if (st.quote?.length && !rows.length) set(st.quote)(); else paint();
  }

  // ---------- Accounting home: what can be billed today ----------
  async function ready(box) {
    const [L, T] = await Promise.all([rpc("plans_ready").catch(() => []), rpc("to_bill").catch(() => ({ rows: [] }))]), R = T.rows ?? [], S = L.length || R.length ? await sales() : null; if (!S) return fill(box);
    const done = (r) => !r.parts ? "" : r.done >= r.parts ? "All of it shipped" : r.done ? `${r.done} of ${r.parts} work orders shipped` : "";
    const day = (d) => new Date(d + "T12:00").toLocaleDateString([], { month: "short", day: "numeric" });
    const row = (r) => { const spot = el("div", {}), more = el("div", {});
      const skip = () => { const t = el("input", { type: "text", placeholder: "Why? Like: billed on 16061.1", ariaLabel: "Why there's nothing to bill" }), ok = el("button", { type: "button", className: "btn", textContent: "Take it off" }); ok.onclick = async () => { ok.disabled = true; try { await rpc("to_bill_skip", { p_job: r.id, p_note: t.value }); await ready(box); } catch (e) { ok.disabled = false; toast(e.message); } }; fill(more, el("div", { className: "row" }, t, ok)); t.focus(); };
      fill(spot, el("div", { className: "in-item" }, el("div", { className: "mt-m" }, Object.assign(S.btn(`${r.no} ${r.name}`, "link", () => openJob(r.id)), { style: "text-align:left;padding-left:0" }), el("div", { className: "small", textContent: r.why }),
        el("div", { className: "soft small", textContent: [done(r), r.shipped && `last ${day(r.shipped)}`, r.total > r.billed && `job total ${money2(r.total)}`, r.billed > 0 && `billed ${money2(r.billed)}`, r.kind === "none" && r.maybe && `could be invoice ${r.maybe}`].filter(Boolean).join(" · ") }), more),
        el("b", { textContent: money2(r.amt) }), S.btn("Make the invoice", "btn", async () => { const s = await rpc("job_bill_start", { p_job: r.id }); await openEntry("invoice", null, s); }), S.btn("Nothing to bill", "link small", skip))); return spot; };
    const n = L.length + R.length, sum = L.reduce((a, p) => a + Number(p.amount), 0) + R.reduce((a, r) => a + Number(r.amt), 0);
    fill(box, el("div", { className: "card" }, el("h3", { textContent: `Ready to bill (${n}) · ${money2(sum)}` }), ...L.map((p) => el("div", { className: "in-item" }, el("div", { className: "mt-m" }, el("b", { textContent: p.label }), el("div", {}, S.btn(`${p.job} ${p.job_name}`, "link small", () => openJob(p.job_id)))), el("b", { textContent: money2(p.amount) }), S.btn("Bill it", "btn", () => start(p)))), ...R.slice(0, 6).map(row), R.length > 6 ? el("details", {}, el("summary", { className: "small", textContent: `${R.length - 6} smaller ones` }), ...R.slice(6).map(row)) : null,
      (T.off ?? []).length ? el("details", {}, el("summary", { className: "soft small", textContent: `Taken off (${T.off.length})` }), ...T.off.map((o) => el("div", { className: "small", textContent: `${o.no} ${o.name}, ${money2(o.amt)}: ${o.note} (${o.who ?? ""}) ` }, S.btn("Put it back", "link small", async () => { await rpc("to_bill_skip", { p_job: o.id, p_note: null }); await ready(box); })))) : null));
  }
  return { draw, next, ready };
};
