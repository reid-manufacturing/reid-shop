// Who's waiting on an answer from us, on one job and across every job, and what the contract says about money. (Tyler 12/31/2026)
// An ask comes from an email or call Claude already read. It goes away by itself when one of us writes back, or when somebody taps Answered.
export default ({ $, el, fill, rpc, toast, money2, day, sb, openJob }) => {
  const soft = (t, more = "") => el("div", { className: `soft small ${more}`, textContent: t }), KIND = { mail: "email", call: "call", text: "text", voicemail: "voicemail" };
  const btn = (t, cls, fn) => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await fn(b); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const mark = async (a, done, again) => { await rpc("job_ask_done", { p_kind: a.kind, p_ref: a.ref, p_done: done }); if (done) toast("Marked answered.", { label: "Undo", run: () => mark(a, false, again).catch((e) => toast(e.message)) }); await again(); };
  const row = (a, again, withJob) => el("div", { className: "ak-row" }, el("div", { className: "ak-b" }, el("b", { textContent: a.who }), el("div", { textContent: a.what }), soft(`${day(a.at.slice(0, 10))} · ${KIND[a.kind] ?? a.kind}`)),
    el("div", { className: "ak-r" }, btn("Answered", "chip", () => mark(a, true, again)), withJob && a.job_id ? btn(a.job.split(" ")[0], "link small", () => openJob(a.job_id)) : null));
  const more = (rows, n) => rows.length <= n ? rows : [...rows.slice(0, n), el("details", {}, el("summary", { className: "small", textContent: `${rows.length - n} more` }), ...rows.slice(n))];
  let run = 0, lrun = 0;

  async function draw(id) {
    const at = $("jAsks"), me = ++run; if (at.dataset.job !== id) { fill(at); at.dataset.job = id; }
    const d = await rpc("job_asks", { p_job: id }); if (me !== run) return; const again = () => draw(id);
    if (!d.open.length && !d.done.length) return fill(at);
    const was = d.done.map((a) => el("div", { className: "ak-row" }, el("div", { className: "ak-b" }, el("div", { textContent: `${a.who}: ${a.what}` }), soft(a.answered ? `One of us wrote back ${day(a.answered.slice(0, 10))}` : `${a.off_by ?? "Someone"} marked it answered ${day(a.off_at.slice(0, 10))}`)), a.answered ? null : el("div", { className: "ak-r" }, btn("Not yet", "link small", () => mark(a, false, again)))));
    fill(at, el("div", { className: `card ak${d.open.length ? " want" : ""}` }, el("h3", { textContent: d.open.length ? `Waiting on us for an answer (${d.open.length})` : "Nobody is waiting on us for an answer" }), ...more(d.open.map((a) => row(a, again)), 3),
      was.length ? el("details", {}, el("summary", { className: "small", textContent: `Answered (${was.length})` }), ...was.slice(0, 25)) : null));
  }

  // Every job at once, at the top of Jobs. Closed until somebody opens it.
  async function list() {
    const at = $("jobAsks"), me = ++lrun, d = await rpc("job_asks"); if (me !== lrun) return; if (!d.open.length) return fill(at);
    const open = at.querySelector("details")?.open ?? false;
    fill(at, el("details", { className: "card ak want", open }, el("summary", {}, el("b", { textContent: `${d.open.length} waiting on us for an answer` })), soft("From the last 45 days of email and calls. One goes away when somebody writes back, or when you tap Answered."), ...more(d.open.map((a) => row(a, list, true)), 12)));
  }

  // What the contract says about money, next to what we've billed and what they've paid.
  let trun = 0;
  const amt = (t, total) => { const m = /\$\s*([\d,]+(?:\.\d+)?)/.exec(t); if (m) return Number(m[1].replace(/,/g, "")); const p = /(\d+(?:\.\d+)?)\s*%/.exec(t); return p && total ? total * p[1] / 100 : null; };
  async function terms(id) {
    const at = $("jTerms"), me = ++trun; if (at.dataset.job !== id) { fill(at); at.dataset.job = id; }
    const t = await rpc("job_terms_money", { p_job: id }); if (me !== trun) return; if (!t || (!t.papers && !t.terms)) return fill(at);
    const read = btn(t.terms ? "Read it again" : "Have Claude read the agreement", t.terms ? "link small" : "btn ghost", async (b) => { const w = b.textContent; b.textContent = "Claude is reading it. About a minute…"; try { const r = await sb.functions.invoke("cabinet", { body: { action: "terms", job: id } }); if (r.error) throw new Error((await r.error.context?.json?.().catch(() => null))?.error ?? "Claude couldn't read it. Try again."); await terms(id); } finally { b.textContent = w; } });
    if (!t.terms) return fill(at, el("div", { className: "card" }, el("h3", { textContent: "What the contract says" }), read));
    const M = t.terms.money ?? {}, b = await rpc("job_books", { p_job: id }).catch(() => ({})); if (me !== trun) return;
    const held = Number(t.held ?? 0), got = (b.paid ?? 0) + held, total = amt(String(M.total ?? "")) || null; let sum = 0, known = true;
    const steps = (M.steps ?? []).map((s) => { const a = amt(s, total); if (a == null) known = false; else sum += a; const st = !known ? "" : b.paid >= sum - 1 ? "Paid" : got >= sum - 1 ? "Paid, but no invoice yet" : b.billed >= sum - 1 ? "Billed, not paid" : b.billed > sum - a + 1 ? "Partly billed" : "Not billed yet";
      return el("li", { className: "ak-step" }, el("span", { textContent: s }), st ? el("b", { className: st.startsWith("Paid") ? "pos" : st === "Billed, not paid" ? "neg" : "soft", textContent: st }) : null); });
    const off = total && b.total && Math.abs(total - b.total) > 1 ? el("div", { className: "ak-off", textContent: `The paper says ${money2(total)}. The order here says ${money2(b.total)}. It could be a change order or sales tax. Check before the last bill.` }) : null;
    const notSigned = /^not signed/i.test(t.terms.signed ?? "") ? el("div", { className: "ak-off", textContent: "No signature shows on this paper." }) : null;
    fill(at, el("details", { className: "card ak-terms", open: true }, el("summary", {}, el("b", { textContent: `What the contract says${total ? `: ${money2(total)}` : ""}` })), held > 1 ? el("div", { className: "ak-off", textContent: `They have paid ${money2(held)} that isn't on an invoice yet.` }) : null, notSigned, off, steps.length ? el("ol", {}, ...steps) : soft("No payment steps on the paper."),
      M.hold ? el("div", {}, el("b", { textContent: "What they can hold back" }), el("div", { textContent: M.hold })) : null, M.extras?.length ? el("details", {}, el("summary", { className: "small", textContent: "Extras and their prices" }), el("ul", {}, ...M.extras.map((x) => el("li", { textContent: x })))) : null,
      t.terms.unsure ? el("details", {}, el("summary", { className: "small", textContent: "What Claude wasn't sure about" }), el("div", { textContent: t.terms.unsure })) : null, soft(`Read by Claude from ${(t.terms.files ?? []).map((f) => f.name).join(", ") || "the paper"}. The paper wins.`), read));
  }
  return { draw, list, terms };
};
