// Old email: search every message kept from the company mailboxes. Each person sees only their own mailbox; owners see all. Read only. 12/31/2026
export default ({ $, el, fill, rpc, toast }) => {
  let d = null, rows = [], took = 0, q = "", box = "", from = "", to = "", run = 0, wait, busy = false; const spot = el("div", { className: "om-list" }), note = el("p", { className: "soft small" });
  const day = (t) => new Date(t).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
  async function open(r, b, out) {
    if (out.childElementCount) { fill(out); b.setAttribute("aria-expanded", "false"); return; } b.setAttribute("aria-expanded", "true"); fill(out, el("p", { className: "soft small", textContent: "Opening…" }));
    try { const m = await rpc("mail_old_open", { p_id: r.id }); fill(out, el("p", { className: "soft small", textContent: `From ${m.from_name || ""} <${m.from_addr}>\nTo ${Array.isArray(m.to_addrs) ? m.to_addrs.join(", ") : m.to_addrs || ""}\nIn ${m.mailbox}, ${new Date(m.received_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}${m.has_attachments ? "\nHas attachments. Open it in Outlook to see them." : ""}`, style: "white-space:pre-line" }), el("div", { className: "om-body", textContent: m.body_text || "No words in this one." })); } catch (e) { fill(out); toast(e.message); }
  }
  const row = (r) => { const out = el("div", {}), b = el("button", { type: "button", className: "om-row", ariaExpanded: "false" }, el("span", { className: "om-top" }, el("b", { textContent: r.from_name || r.from_addr || "Unknown" }), el("span", { className: "soft small", textContent: day(r.at) })), el("span", { className: "om-sub", textContent: `${r.has_attachments ? "📎 " : ""}${r.subject || "No subject"}` }), el("span", { className: "soft small om-peek", textContent: r.also?.length ? `Also in ${r.also.map((x) => x.split("@")[0]).join(", ")} · ${r.peek || ""}` : r.peek || "" })); b.onclick = () => open(r, b, out); return el("div", { className: "card om-one" }, b, out); };
  async function look(more) {
    const me = ++run; if (!q.trim()) { rows = []; fill(spot); note.textContent = intro(); return; } if (!more) note.textContent = "Looking…";
    try { const got = await rpc("mail_old_search", { p_q: q, p_box: box || null, p_from: from || null, p_to: to || null, p_skip: more ? took : 0 }); if (me !== run) return; if (!more) { rows = []; took = 0; } took += got.length;
      for (const g of got) { const k = `${g.from_addr}|${g.subject}|${g.at.slice(0, 15)}`, same = rows.find((x) => x.k === k); if (!same) rows.push({ ...g, k, also: [] }); else if (g.mailbox !== same.mailbox && !same.also.includes(g.mailbox)) same.also.push(g.mailbox); } // one email that went to five people shows once
      note.textContent = rows.length ? `${rows.length}${got.length === 50 ? "+" : ""} found, newest first` : "Nothing found. Try fewer words, or just a name."; const b = el("button", { type: "button", className: "chip", textContent: "Show more", onclick: () => { b.disabled = true; look(true); } }); fill(spot, ...rows.map(row), ...(got.length === 50 ? [b] : []));
    } catch (e) { if (me === run) { note.textContent = ""; toast(/timeout/i.test(e.message) ? "That search was too wide. Add a word or a date." : e.message); } }
  }
  const intro = () => `${Number(d.n).toLocaleString()} emails to search${d.busy ? ` so far. Still copying older ones (${Number(d.total).toLocaleString()} in all).` : "."} ${d.own ? "Owners can search every mailbox." : "You only see your own mailbox."}`;
  function draw() {
    const go = () => { clearTimeout(wait); wait = setTimeout(() => look(), 350); }, f = el("input", { type: "search", value: q, placeholder: "A name, company, job or words", ariaLabel: "Search old email", oninput: (e) => { q = e.target.value; go(); } }), dt = (v, l, set) => el("label", { className: "small" }, l, el("input", { type: "date", value: v, onchange: (e) => { set(e.target.value); look(); } }));
    const s = el("select", { ariaLabel: "Mailbox", onchange: (e) => { box = e.target.value; look(); } }, el("option", { value: "", textContent: d.boxes.length > 1 ? "All mailboxes" : "My mailbox" }), ...(d.boxes.length > 1 ? d.boxes.map((b) => el("option", { value: b.b, textContent: b.b })) : [])); s.value = box;
    fill($("oldmail"), el("h2", { textContent: "Old email" }), f, el("div", { className: "row om-by" }, s, dt(from, "From", (v) => (from = v)), dt(to, "To", (v) => (to = v))), note, spot); note.textContent = intro(); if (q) look(); else setTimeout(() => f.focus(), 30);
  }
  async function load() { if (busy) return; busy = true; try { d = await rpc("mail_old_home"); if (!d.can) return fill($("oldmail"), el("h2", { textContent: "Old email" }), el("p", { className: "soft", textContent: "There's no old email for you yet." })); draw(); } finally { busy = false; } }
  // On a job: a button that looks through the old mailboxes for this job. It only looks when somebody asks.
  function job(at, id) {
    const out = el("div", {}), b = el("button", { type: "button", className: "chip", textContent: "Look in old email" });
    b.onclick = async () => { b.disabled = true; b.textContent = "Looking…"; try { const got = (await rpc("mail_old_job", { p_job: id })).rows ?? [], seen = new Map(); for (const g of got) { if (/teams\.mail\.microsoft|noreply.*teams/i.test(g.from_addr ?? "") || /^(You have \d+ message|.{2,40} (sent a message|mentioned you))/i.test(g.subject ?? "")) continue;  const k = `${g.from_addr}|${g.subject}|${g.at.slice(0, 15)}`; if (!seen.has(k)) seen.set(k, { ...g, also: [] }); }
      const L = [...seen.values()]; fill(out, el("p", { className: "soft small", textContent: L.length ? `${L.length}${got.length === 50 ? "+" : ""} from the old mailboxes, newest first. A few may be about something else.` : "Nothing in the old mailboxes you can see." }), ...L.slice(0, 15).map(row), L.length > 15 ? el("details", {}, el("summary", { className: "small", textContent: `${L.length - 15} more` }), ...L.slice(15).map(row)) : null); b.remove(); } catch (e) { b.disabled = false; b.textContent = "Look in old email"; toast(e.message); } };
    fill(at, b, out);
  }
  return { load, job };
};
