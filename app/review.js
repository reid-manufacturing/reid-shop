// Job review (12/29/2026): every open job on one page for the Monday meeting. No dollar amounts, ever.
export default ({ $, el, fill, rpc, toast, day, openJob, sales }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t }), n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`, plain = (s) => (s ?? "No step").replace(/^[\d.]+\s*-?\s*/, ""), plus = (d, n) => { const x = new Date(`${d}T12:00`); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
  let D = null, run = 0, who = "";
  const drafts = {};
  // What to talk about on a job, worst first.
  function points(j) { const out = [], t = D.today, wk = plus(t, 7), open = j.wos.filter((w) => w.lane !== "gone"), gone = j.wos.filter((w) => w.lane === "gone");
    if (j.hold) out.push(["", "On hold"]);
    for (const w of open.filter((w) => w.late)) out.push(["bad", `${w.no} ${w.name && w.name !== j.name ? `${w.name} ` : ""}is ${n_(w.late, "day")} late (${plain(w.step)}, was due ${day(w.due)})`]);
    for (const w of open.filter((w) => !w.late && w.due && w.due <= wk)) out.push(["", `${w.no} ${w.name && w.name !== j.name ? `${w.name} ` : ""}is due ${day(w.due)} (${plain(w.step)})`]);
    for (const w of open.filter((w) => !w.late && !(w.due && w.due <= wk))) out.push(["", `${w.no} ${w.name && w.name !== j.name ? `${w.name} ` : ""}${plain(w.step)}${w.due ? `, due ${day(w.due)}` : ", no due date"}`]);
    for (const p of j.pos) out.push([p.due && p.due < t ? "bad" : "", `Waiting on ${p.vendor} (${p.no})${p.some ? ", part of it came" : ""}${p.due ? p.due < t ? `, was due ${day(p.due)}` : `, due ${day(p.due)}` : ", no date from them"}`]);
    for (const i of j.installs) out.push([i.late ? "bad" : "", `Install ${i.start ? `${i.late ? "should have started" : i.status === "going" ? "started" : "starts"} ${day(i.start)}` : "has no date"}${i.crew ? `, ${i.crew}` : ", no installer yet"}`]);
    if (j.fix) out.push(["", `${n_(j.fix, "thing")} to fix`]); if (gone.length) out.push(["", `${n_(gone.length, "work order")} finished but still open`]); return out; }
  const bad = (j) => points(j).filter(([k]) => k === "bad").length;
  async function load() {
    const me = ++run, root = $("review"); if (!D) fill(root, el("h2", { textContent: "Job review" }), soft("Getting the jobs…"));
    const S = await sales(), d = await rpc("review_home"); if (me !== run) return; D = d; draw(S);
  }
  function groups() { const by = {}; for (const j of D.jobs) if (j.wos.length || j.pos.length || j.installs.length || j.fix || j.note) (by[j.pm ?? "No project manager"] ??= []).push(j); return Object.entries(by).filter(([k]) => !who || k === who).sort(([a], [b]) => (a[0] === "N" && a.startsWith("No ")) - (b.startsWith("No ")) || a.localeCompare(b)).map(([k, L]) => [k, L.sort((a, b) => bad(b) - bad(a) || (a.wos[0]?.due ?? "9").localeCompare(b.wos[0]?.due ?? "9"))]); }
  function draw(S) {
    const all = D.jobs, busy = all.filter((j) => j.wos.length || j.pos.length || j.installs.length || j.fix || j.note), quiet = all.filter((j) => !busy.includes(j)), pms = [...new Set(busy.map((j) => j.pm ?? "No project manager"))].sort(), lateN = busy.filter(bad).length;
    fill($("review"), el("div", { className: "row between wrap" }, el("h2", { textContent: "Job review" }), S.btn("Print it", "btn", () => S.printPage(paper(), `Reid Job Review ${D.today}`))), soft(`Week of ${day(D.week)}. ${n_(busy.length, "job")} moving, ${lateN} with something late. ${D.shipped.length ? `${n_(D.shipped.length, "work order")} shipped since last Monday.` : ""}`),
      pms.length > 1 ? el("div", { className: "chips" }, ...["", ...pms].map((p) => el("button", { type: "button", className: `chip${who === p ? " on" : ""}`, textContent: p || "Everyone", onclick: () => { who = p; draw(S); } }))) : null,
      ...groups().map(([pm, L]) => el("section", { className: "sl-sec" }, el("h3", { textContent: `${pm} (${L.length})` }), ...L.map(card))),
      D.shipped.length ? el("details", { className: "card" }, el("summary", { textContent: `Shipped since last Monday (${D.shipped.length})` }), ...D.shipped.map((s) => soft(`${day(s.on)} · ${s.wo} · ${s.job_name}`))) : null,
      quiet.length ? el("details", { className: "card" }, el("summary", { textContent: `Open jobs with nothing going on (${quiet.length})` }), ...quiet.map((j) => el("button", { type: "button", className: "owe-row tap", onclick: () => openJob(j.id) }, el("div", { className: "body" }, el("b", { textContent: `${j.no} ${j.name}` }), soft([j.customer, j.pm].filter(Boolean).join(" · ")))))) : null);
  }
  const lines = (j) => el("ul", { className: "rv-pts" }, ...points(j).map(([k, t]) => el("li", { className: k === "bad" ? "neg" : "", textContent: t })));
  function card(j) { const t = el("textarea", { rows: 2, maxLength: 1000, value: drafts[j.id] ?? j.note ?? "", placeholder: "What we decided this week", ariaLabel: `Note for ${j.no}` }), st = soft("");
    t.oninput = () => { drafts[j.id] = t.value; st.textContent = "Not saved yet"; }; t.onchange = async () => { const v = t.value; st.textContent = "Saving…"; try { await rpc("review_note", { p: { job: j.id, body: v } }); j.note = v.trim() || null; if (drafts[j.id] === v) delete drafts[j.id]; st.textContent = "Saved"; } catch (e) { st.textContent = e.message; } };
    return el("div", { className: "card rv-job" }, el("button", { type: "button", className: "link", textContent: `${j.no} ${j.name}`, onclick: () => openJob(j.id) }), j.customer && j.customer !== j.name ? soft(j.customer) : null, lines(j), j.before ? soft(`Last time (${day(j.before.week)}): ${j.before.body}`) : null, D.can ? t : j.note ? el("p", { textContent: j.note }) : null, D.can ? st : null); }
  const paper = () => el("div", { className: "rv-paper" }, el("div", { className: "rv-top" }, el("img", { src: "icon-512.png", alt: "" }), el("div", {}, el("h1", { textContent: "Job review" }), el("div", { textContent: `Week of ${day(D.week)}` }))), ...groups().map(([pm, L]) => el("section", {}, el("h2", { textContent: pm }), ...L.map((j) => el("div", { className: "rv-pj" }, el("b", { textContent: `${j.no} ${j.name}` }), lines(j), j.before ? el("div", { textContent: `Last time: ${j.before.body}` }) : null, el("div", { className: "rv-note", textContent: j.note ? `This week: ${j.note}` : "This week:" }))))));
  return { load };
};
