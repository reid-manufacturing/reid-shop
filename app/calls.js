// Calls and texts from the office phones (Office@Hand). Read only: it can't call, text or change anything. 12/31/2026
export default ({ $, el, fill, rpc, toast, sb, openJob }) => {
  const BUCKET = "phone-recordings", SHOW = [["all", "All"], ["calls", "Calls"], ["texts", "Texts"], ["missed", "Missed"], ["rec", "Recorded"]], MISSED = ["Missed", "Rejected", "Voicemail", "No Answer"];
  let q = "", show = "all", who = null, rows = [], d = null, run = 0, wait, playing = null;
  const nice = (n) => { const x = (n ?? "").replace(/\D/g, ""), t = x.length === 11 && x[0] === "1" ? x.slice(1) : x; return t.length === 10 ? `(${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}` : n || "No number"; };
  const long = (s) => s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round(s % 3600 / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} sec` : `${s} sec`;
  const dayOf = (t) => new Date(t).toDateString(), dayName = (t) => { const a = dayOf(t), y = new Date(); if (a === y.toDateString()) return "Today"; y.setDate(y.getDate() - 1); return a === y.toDateString() ? "Yesterday" : new Date(t).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" }); };
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }), name = (r) => r.nm || r.cid || nice(r.num);
  const link = async (path) => { const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600); if (error || !data?.signedUrl) throw new Error("That didn't open. Try again."); return data.signedUrl; };
  const what = (r) => r.k === "text" ? (r.in ? "Text from them" : /fail/i.test(r.res ?? "") ? "Text didn't send" : "Text we sent") : r.res === "Voicemail" ? "Left a voicemail" : r.in ? (MISSED.includes(r.res) ? "Missed call" : "They called") : r.res === "Call connected" || r.res === "Accepted" ? "We called" : `We called: ${({ "Hang Up": "hung up", "No Answer": "no answer", "Wrong Number": "wrong number", Busy: "busy" })[r.res] ?? "didn't connect"}`;
  function play(r, spot, b) {
    b.disabled = true; b.textContent = "Opening…";
    link(r.rec).then((src) => { playing?.pause(); const a = el("audio", { src, controls: true, className: "cl-audio", onplay: () => { if (playing !== a) playing?.pause(); playing = a; } }); a.setAttribute("aria-label", `Recording, ${name(r)}, ${time(r.at)}`); fill(spot, a); a.play().catch(() => {}); })
      .catch((e) => { b.disabled = false; b.textContent = "▶ Listen"; toast(e.message); });
  }
  function words(r, spot, b) {
    if (spot.dataset.open) { delete spot.dataset.open; fill(spot); b.textContent = "Read the call"; b.setAttribute("aria-expanded", "false"); return; }
    b.disabled = true;
    rpc("call_words", { p_id: r.id }).then((t) => { spot.dataset.open = "1"; b.textContent = "Hide the words"; b.setAttribute("aria-expanded", "true"); fill(spot, el("div", { className: "cl-words" }, ...String(t ?? "Nothing written yet.").split("\n").map((x) => { const i = x.indexOf(": "); return i > 0 && i < 40 ? el("p", {}, el("b", { textContent: `${x.slice(0, i)}: ` }), x.slice(i + 2)) : el("p", { textContent: x }); })), el("div", { className: "soft small", textContent: "Written by computer, so some words will be wrong. Listen if it matters." })); })
      .catch((e) => toast(e.message)).finally(() => { b.disabled = false; });
  }
  function pic(p) {
    const box = el("div", { className: "cl-pic" }, el("span", { className: "soft small", textContent: "Picture…" }));
    link(p.path).then((src) => fill(box, el("a", { href: src, target: "_blank", rel: "noopener noreferrer" }, /^image\//.test(p.type ?? "") ? el("img", { src, alt: "Picture in this text", loading: "lazy" }) : el("span", { textContent: "Open the attachment" })))).catch(() => fill(box, el("span", { className: "soft small", textContent: "The picture didn't open." })));
    return box;
  }
  const readIt = (r) => { if (!r.words) return []; const box = el("div"), b = el("button", { type: "button", className: "link small", textContent: "Read the call", onclick: () => words(r, box, b) }); b.setAttribute("aria-expanded", "false"); return [b, box]; };
  // Which job it's about. Claude files it; a person can fix it.
  async function onJob(r, id, yes, box) { try { r.jobs = await rpc("talk_answer", { p_kind: r.k, p_id: r.id, p_job: id, p_yes: yes }); jobsOf(r, box); toast(yes ? "It's on that job now." : "Taken off that job."); } catch (e) { toast(e.message); } }
  function jobsOf(r, box = el("div", { className: "cl-jobs" })) {
    fill(box, ...(r.jobs ?? []).map((j) => el("span", { className: "cl-job" }, el("button", { type: "button", className: "link small", textContent: `${j.no} ${j.name ?? ""}${j.maybe ? " ?" : ""}`, onclick: () => openJob(j.id) }), j.maybe ? el("button", { type: "button", className: "link small", textContent: "Yes", ariaLabel: `Yes, it's about ${j.name}`, onclick: () => onJob(r, j.id, true, box) }) : null, el("button", { type: "button", className: "link small", textContent: "Not this job", onclick: () => onJob(r, j.id, false, box) }))),
      el("button", { type: "button", className: "link small", textContent: r.jobs?.length ? "+ Another job" : "+ Put on a job", onclick: (e) => {
        const hits = el("div"), f = el("input", { type: "search", placeholder: "Job name or number", ariaLabel: "Which job", oninput: () => { clearTimeout(f.t); f.t = setTimeout(async () => { try { const g = f.value.trim().length < 2 ? [] : (await rpc("find_all", { p_q: f.value })).find((x) => x.k === "job")?.rows ?? []; fill(hits, ...g.map((j) => el("button", { type: "button", className: "chip", textContent: j.t, onclick: () => onJob(r, j.id, true, box) }))); } catch (x) { toast(x.message); } }, 300); } });
        e.target.replaceWith(f, hits); f.focus(); } }));
    return box;
  }
  function line(r) {
    const miss = r.k === "call" && r.in && MISSED.includes(r.res), spot = el("div", { className: "cl-play" });
    if (r.rec) { const b = el("button", { type: "button", className: "btn ghost", textContent: "▶ Listen", ariaLabel: `Listen to the call with ${name(r)}`, onclick: () => play(r, spot, b) }); spot.append(b); } else if (r.soon) spot.append(el("span", { className: "soft small", textContent: "Recording is still copying" }));
    return el("div", { className: `cl-row${miss ? " cl-miss" : ""}` }, el("span", { className: "cl-ic", ariaHidden: "true", textContent: r.k === "text" ? "💬" : miss ? "✕" : r.in ? "↙" : "↗" }),
      el("div", { className: "cl-m" },
        el("div", { className: "cl-top" }, who ? el("b", { textContent: name(r) }) : el("button", { type: "button", className: "link cl-nm", textContent: name(r), title: "See everything with this number", onclick: () => { if (!r.num) return; who = { num: r.num, name: name(r) }; load(); scrollTo(0, 0); } }), el("span", { className: "soft small", textContent: time(r.at) })),
        el("div", { className: "soft small", textContent: [what(r), r.k === "call" && r.sec && !miss ? long(r.sec) : null, r.who, r.nm || r.cid ? nice(r.num) : null].filter(Boolean).join(" · ") }),
        r.body ? el("p", { className: `cl-body${r.in ? "" : " cl-us"}`, textContent: r.body }) : null, r.sum ? el("p", { className: "cl-sum", textContent: r.sum }) : null, ...(r.pics ?? []).map(pic), spot.childElementCount ? spot : null, ...readIt(r), jobsOf(r)));
  }
  function draw() {
    const chips = $("clChips"), out = $("clOut"); if (!chips || !d) return;
    fill(chips, ...SHOW.map(([k, t]) => el("button", { type: "button", className: `chip${show === k ? " on" : ""}`, ariaPressed: String(show === k), textContent: `${t} (${d.n?.[k] ?? 0})`, onclick: () => { show = k; load(); } })));
    fill($("clWho"), who ? el("div", { className: "row between wrap card" }, el("div", {}, el("b", { textContent: who.name }), el("div", { className: "soft small", textContent: `Everything with ${nice(who.num)}` })), el("button", { type: "button", className: "btn ghost", textContent: "Back to everyone", onclick: () => { who = null; load(); } })) : null);
    $("clNote").textContent = `${d.everyone ? "Everyone's office calls and texts." : "Your own office calls and texts."} ${d.broken ? "The phone company isn't answering right now, so new ones may be late." : d.synced ? `Last checked ${dayOf(d.synced) === new Date().toDateString() ? "" : `${dayName(d.synced)} `}${time(d.synced)}.` : ""}`;
    const days = new Map(); for (const r of rows) days.set(dayOf(r.at), [...(days.get(dayOf(r.at)) ?? []), r]);
    fill(out, ...[...days.values()].map((R) => el("section", {}, el("h3", { textContent: dayName(R[0].at) }), el("div", { className: "card cl-list" }, ...R.map(line)))),
      rows.length ? null : el("p", { className: "soft", textContent: q ? "Nothing matches that. Try a name, a number or a word from a text." : "Nothing here yet." }),
      d.more ? el("button", { type: "button", className: "btn ghost", textContent: "Show older ones", onclick: (e) => { e.target.disabled = true; load(true).catch((x) => { toast(x.message); e.target.disabled = false; }); } }) : null);
  }
  async function load(older) {
    const me = ++run; if (!$("clOut")) { const f = el("input", { type: "search", placeholder: "Find a name, number or word", ariaLabel: "Find calls and texts", oninput: () => { q = f.value; clearTimeout(wait); wait = setTimeout(() => load().catch((e) => toast(e.message)), 350); } });
      fill($("calls"), el("h2", { textContent: "Calls and texts" }), el("p", { id: "clNote", className: "soft small" }), f, el("div", { id: "clChips", className: "chips" }), el("div", { id: "clWho" }), el("div", { id: "clOut" }, el("p", { className: "soft", textContent: "Loading…" }))); }
    const r = await rpc("calls_home", { p_q: q || null, p_show: show, p_num: who?.num ?? null, p_before: older === true ? rows.at(-1)?.at ?? null : null }); if (me !== run) return;
    d = r; rows = older === true ? [...rows, ...(r.rows ?? [])] : r.rows ?? []; if (older !== true) { playing?.pause(); playing = null; } draw();
  }
  return { load };
};
