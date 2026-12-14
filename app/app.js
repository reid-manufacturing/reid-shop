// Reid portal: tasks, clocking onto tasks, blockers, lead board (Tyler 12/14/2026).
// The publishable key is meant to be public; every call runs as the signed-in person and the database's
// rules (row-level security + permission checks in each function) decide what they can see and do.

const SB_URL = "https://xqwqdhlbdzmsuhrhnuml.supabase.co";
const SB_KEY = "sb_publishable_CoGJIaDSV7QQzuokGwvN5A_2JNGETj1";
export const sb = window.__sb ?? (await import("https://esm.sh/@supabase/supabase-js@2")).createClient(SB_URL, SB_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const show = (id, on = true) => { $(id).hidden = !on; };
const toast = (t) => { const n = $("toast"); n.textContent = t; n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (n.hidden = true), 4000); };
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; };
const fmtDate = (d) => d ? new Date(d + (d.length === 10 ? "T12:00" : "")).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
const STATUS = { suggested: "waiting for a lead", open: "to do", in_progress: "being worked on", blocked: "waiting", done: "done", cancelled: "cancelled" };
const since = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

let state = { me: null, tasks: [], clock: null, kinds: [], people: [] };

// ---------- Sign-in (Microsoft account; Windows Hello on the PC) ----------
$("msSignIn").onclick = async () => {
  const { error } = await sb.auth.signInWithOAuth({ provider: "azure", options: { scopes: "email openid profile", redirectTo: location.origin + location.pathname } });
  if (error) $("signinMsg").textContent = `Couldn't start sign-in: ${error.message}`;
};
$("signOut").onclick = async () => { await sb.auth.signOut(); location.reload(); };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show("signin"); return; }
  try { state.me = await rpc("portal_link_me"); } catch (e) { state.me = null; }
  if (!state.me) { show("signin"); $("signinMsg").textContent = "You're signed in, but your account isn't set up in Reid's system yet. Ask Tyler."; show("signOut"); return; }
  $("whoName").textContent = state.me.name; show("signOut"); show("tabs");
  show("leadTab", !!state.me.lead);
  state.people = await rpc("people_list");
  fillPeople($("whyWho"), true); fillPeople($("nWho")); fillPeople($("tWho")); fillPeople($("hWho"), true);
  show("nWhoWrap", !!state.me.can_assign);
  tab("mine");
}

function fillPeople(sel, keepFirst = false) {
  const first = keepFirst ? sel.options[0] : null;
  sel.replaceChildren(...(first ? [first] : []), ...state.people.map((p) => el("option", { value: p.id, textContent: p.name })));
}

document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
function tab(t) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  show("mine", t === "mine"); show("lead", t === "lead");
  (t === "mine" ? loadMine : loadLead)().catch((e) => toast(e.message));
}

// ---------- My tasks ----------
async function loadMine() {
  const d = await rpc("tasks_mine");
  Object.assign(state, { tasks: d.tasks ?? [], clock: d.clock, kinds: d.kinds ?? [] });
  const c = state.clock;
  $("clockBar").replaceChildren(
    el("div", {}, c ? el("div", { className: "now", textContent: `On: ${c.title}` }) : el("div", { className: "now", textContent: "Not clocked in" }),
      c ? el("div", { className: "soft", textContent: `since ${new Date(c.started_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (${since(c.started_at)})` }) : null),
    el("div", { className: "row" },
      el("select", { id: "switchTo", style: "width:auto", onchange: (e) => { const v = e.target.value; e.target.value = ""; if (v) clockTo(v === "none" ? null : v); } },
        el("option", { value: "", textContent: c ? "⇄ Switch to…" : "▶ Clock in on…" }),
        ...state.tasks.filter((t) => t.id !== c?.task_id).map((t) => el("option", { value: t.id, textContent: t.title.slice(0, 60) })),
        c?.task_id || !c ? el("option", { value: "none", textContent: "Something not on my list" }) : null),
      c ? el("button", { className: "btn ghost", textContent: "Clock out", onclick: () => clockTo(null, "end_of_day") }) : null));
  $("myList").replaceChildren(...state.tasks.map(taskCard));
  show("mineEmpty", !state.tasks.length);
}

function taskCard(t) {
  const on = state.clock?.task_id === t.id;
  const meta = [t.kind !== "general" ? t.kind_name : null, t.job_number ? `${t.job_number} ${t.job_name ?? ""}` : null, t.wo_number, t.due_on ? `due ${fmtDate(t.due_on)}` : null].filter(Boolean).join(" · ");
  const waiting = (t.waiting_on ?? []).map((w) => `${w.title} (${w.who ?? "not picked up yet"})`).join("; ");
  return el("div", { className: `card task${on ? " on" : ""}` },
    el("div", { className: "body", onclick: () => openTask(t.id) },
      el("div", { className: "title" },
        t.priority && t.priority !== "normal" ? el("span", { className: `pill ${t.priority}`, textContent: t.priority }) : null,
        t.status === "blocked" ? el("span", { className: "pill blocked", textContent: "waiting" }) : null, t.title),
      meta ? el("div", { className: "meta", textContent: meta }) : null,
      t.unblocks_title ? el("div", { className: "meta", textContent: `Unblocks: ${t.unblocks_title}` }) : null,
      waiting ? el("div", { className: "meta warn", textContent: `Waiting on: ${waiting}` }) : null),
    el("div", { className: "acts" },
      on ? el("span", { className: "pill claude", textContent: "⏱ on it" }) : el("button", { className: "btn", textContent: t.status === "blocked" ? "Work on it anyway" : "Switch to this", onclick: () => clockTo(t.id) }),
      el("button", { className: "btn ok", textContent: "Done", onclick: () => done(t.id) })),
    el("div", { className: "tools" },
      t.has_email ? el("button", { className: "chip", textContent: "📧 Read email", onclick: () => readEmail(t.id) }) : null,
      el("button", { className: "chip", textContent: t.has_email ? "✉️ Reply" : "✉️ Write email", onclick: () => openWrite(t) }),
      el("button", { className: "chip", textContent: "👉 Hand off", onclick: () => openHand(t) })));
}

// ---------- Read the email a task came from ----------
async function readEmail(id) {
  try {
    const m = await rpc("task_email", { p_task: id });
    if (!m) return toast("No email on this one.");
    $("eSubj").textContent = m.subject ?? "(no subject)";
    $("eMeta").textContent = `${m.from ?? ""} <${m.from_addr ?? ""}> · to ${m.mailbox} · ${new Date(m.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
    $("eBody").textContent = m.body || m.summary || "(Claude is still reading this one.)";
    $("eFiles").textContent = (m.attachments ?? []).length ? "Attached: " + m.attachments.map((a) => a.name ?? a).join(", ") : "";
    $("eReply").onclick = () => { $("emailDlg").close(); openWrite(state.tasks.find((t) => t.id === id) ?? { id, has_email: true }); };
    $("emailDlg").showModal();
  } catch (e) { toast(e.message); }
}

// ---------- Hand off ----------
let handTask = null;
function openHand(t) {
  handTask = t; $("hTask").textContent = t.title; $("hWho").value = ""; $("hNote").value = ""; $("hMsg").textContent = "";
  $("handDlg").showModal();
}
$("hGo").onclick = async () => {
  if (!$("hWho").value) { $("hMsg").textContent = "Pick who gets it."; return; }
  try { await rpc("task_assign", { p_task: handTask.id, p_person: $("hWho").value, p_note: $("hNote").value }); $("handDlg").close(); toast("Handed off."); tab(document.querySelector("#tabs .on")?.dataset.tab ?? "mine"); }
  catch (e) { $("hMsg").textContent = e.message; }
};

// ---------- Write an email with Claude (talk or type, or let Claude answer) ----------
let writeTask = null, reply = null, words = null;
async function openWrite(t) {
  writeTask = t; reply = null;
  $("wTask").textContent = t.title ?? ""; $("wSaid").value = ""; $("wMsg").textContent = "";
  show("wStep1"); show("wStep2", false); stopMic();
  $("wNoEmail").hidden = !!t.has_email;
  $("wAuto").textContent = t.has_email ? "✨ Claude, answer it for me" : "✨ Claude, write it for me";
  if (!words) { try { words = await rpc("comms_words"); } catch { words = {}; } }
  $("wPhrases").replaceChildren(...(words.phrases ?? []).map((p) => el("button", { type: "button", className: "chip", textContent: p,
    onclick: () => { const a = $("wSaid"); a.value = (a.value.trim() ? a.value.trim() + " " : "") + p + " "; a.focus(); } })));
  $("writeDlg").showModal();
}
async function draft(useSaid) {
  stopMic();
  const said = useSaid ? $("wSaid").value.trim() : "";
  if (useSaid && !said) { $("wMsg").textContent = "Tap 🎤 and say what you want, or type it. Or let Claude answer it."; return; }
  $("wMsg").textContent = "Claude is writing…"; $("wFromSaid").disabled = $("wAuto").disabled = true;
  try {
    const { data, error } = await sb.functions.invoke("task-write", { body: { task: writeTask.id, said, tone: $("wTone").value } });
    if (error || data?.error) throw new Error(data?.error ?? error.message);
    reply = data;
    $("wTo").value = data.to ?? ""; $("wSubj").value = data.subject ?? ""; $("wBody").value = data.body ?? "";
    $("wHeard").textContent = said && data.heard && data.heard !== said ? `Heard: "${data.heard}"` : "";
    show("wStep1", false); show("wStep2"); $("wMsg").textContent = "";
  } catch (e) { $("wMsg").textContent = e.message; }
  finally { $("wFromSaid").disabled = $("wAuto").disabled = false; }
}
$("wFromSaid").onclick = () => draft(true);
$("wAuto").onclick = () => draft(false);
$("wBack").onclick = () => { show("wStep1"); show("wStep2", false); };
$("wCopy").onclick = async () => { await navigator.clipboard.writeText($("wBody").value); toast("Copied."); };
$("wOpen").onclick = async () => {
  // Opens a new email in the person's own Outlook with this filled in; they look it over and press Send there.
  const body = $("wBody").value;
  try { await navigator.clipboard.writeText(body); } catch {}
  const u = `https://outlook.office.com/mail/deeplink/compose?to=${encodeURIComponent($("wTo").value)}&subject=${encodeURIComponent($("wSubj").value)}&body=${encodeURIComponent(body)}`;
  window.open(u, "_blank");
  if (reply?.reply_id) rpc("task_reply_opened", { p_reply: reply.reply_id, p_body: body }).catch(() => {});
  $("writeDlg").close(); toast("Opened in Outlook. Look it over and press Send.");
};

// Voice: the browser's own speech-to-text (Chrome / Edge). Claude fixes mis-heard words afterward.
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let mic = null;
function stopMic() { if (mic) { mic.onend = null; mic.stop(); mic = null; } $("wMic").classList.remove("live"); $("wMic").textContent = "🎤 Talk"; }
$("wMic").onclick = () => {
  if (!SR) { $("wMsg").textContent = "Voice needs Chrome or Edge. You can type it instead."; return; }
  if (mic) return stopMic();
  const box = $("wSaid"), start = box.value.trim() ? box.value.trim() + " " : "";
  mic = new SR(); mic.lang = "en-US"; mic.continuous = true; mic.interimResults = true;
  mic.onresult = (e) => { let txt = ""; for (const r of e.results) txt += r[0].transcript; box.value = start + txt; };
  mic.onerror = (e) => { $("wMsg").textContent = e.error === "not-allowed" ? "Allow the microphone for this site, then try again." : ""; stopMic(); };
  mic.onend = () => stopMic();
  mic.start(); $("wMic").classList.add("live"); $("wMic").textContent = "⏹ Stop"; $("wMsg").textContent = "Listening… say what you want to tell them.";
};

// Clock onto a task (or nothing). If I'm leaving an unfinished task, ask why first.
async function clockTo(taskId, why = null, detail = null, who = null) {
  try {
    const r = await rpc("task_clock", { p_task: taskId, p_why: why, p_detail: detail, p_who: who });
    if (r?.why_needed) return askWhy(r.task, taskId);
    if (r?.blocker) toast("Sent. Your task will come back to you when that's handled.");
    await loadMine();
  } catch (e) { toast(e.message); }
}

let whyCtx = null;
function askWhy(title, next) {
  whyCtx = { next, why: null };
  $("whyTask").textContent = title; $("whyDetail").value = ""; $("whyWho").value = ""; $("whyMsg").textContent = "";
  document.querySelectorAll("#whyBtns button").forEach((b) => b.classList.remove("on"));
  show("whyMore", false); $("whyGo").disabled = true;
  $("whyDlg").showModal();
}
document.querySelectorAll("#whyBtns button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("#whyBtns button").forEach((x) => x.classList.toggle("on", x === b));
  whyCtx.why = b.dataset.why;
  const blocker = whyCtx.why !== "switched";
  show("whyMore", blocker); $("whyGo").disabled = false;
  if (blocker) $("whyDetail").focus();
}));
$("whyGo").onclick = async () => {
  const blocker = whyCtx.why !== "switched";
  const detail = $("whyDetail").value.trim();
  if (blocker && !detail) { $("whyMsg").textContent = "Say what's needed, so the right person can act on it."; return; }
  $("whyDlg").close();
  await clockTo(whyCtx.next, whyCtx.why, detail || null, $("whyWho").value || null);
};

async function done(id) {
  try {
    const r = await rpc("task_done", { p_task: id, p_note: null });
    toast(r?.freed ? "Done. The task this was blocking is back on its owner's list." : "Done.");
    await loadMine();
  } catch (e) { toast(e.message); }
}

// ---------- New task ----------
$("newTask").onclick = () => {
  ["nTitle", "nDetails", "nJob", "nDue"].forEach((i) => ($(i).value = ""));
  $("nPri").value = "normal"; $("nWho").value = state.me.id; $("newMsg").textContent = "";
  $("newDlg").showModal(); $("nTitle").focus();
};
$("newGo").onclick = async () => {
  if (!$("nTitle").value.trim()) { $("newMsg").textContent = "Say what needs to be done."; return; }
  try {
    await rpc("task_create", { p: { title: $("nTitle").value, details: $("nDetails").value, job_number: $("nJob").value, due_on: $("nDue").value,
      priority: $("nPri").value, assignee_id: state.me.can_assign ? $("nWho").value : "" } });
    $("newDlg").close(); toast("Added."); tab(document.querySelector("#tabs .on")?.dataset.tab ?? "mine");
  } catch (e) { $("newMsg").textContent = e.message; }
};

// ---------- One task ----------
let openId = null;
async function openTask(id) {
  openId = id;
  const d = await rpc("task_get", { p_task: id });
  const t = d.task;
  $("tTitle").textContent = t.title;
  $("tMeta").textContent = [t.assignee ? `${t.assignee}` : "Nobody yet", STATUS[t.status] ?? t.status, t.job_number ? `${t.job_number} ${t.job_name ?? ""}` : null,
    t.po_number, t.due_on ? `due ${fmtDate(t.due_on)}` : null, t.suggested && !t.assignee ? `Claude suggests ${t.suggested}: ${t.suggested_why ?? ""}` : null].filter(Boolean).join(" · ");
  $("tDetails").textContent = t.details ?? "";
  show("tAssign", !!state.me.can_assign || t.assignee_id === state.me.id); $("tWho").value = t.assignee_id ?? t.suggested_assignee_id ?? "";
  $("tEvents").replaceChildren(...d.events.map((e) => el("li", { textContent: `${new Date(e.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} · ${e.who ?? ""} · ${e.kind.replace(/_/g, " ")}${e.text ? `: ${e.text}` : ""}` })));
  $("tNote").value = "";
  if (!$("taskDlg").open) $("taskDlg").showModal();
}
$("tNoteGo").onclick = async () => { try { await rpc("task_comment", { p_task: openId, p_text: $("tNote").value }); await openTask(openId); } catch (e) { toast(e.message); } };
$("tWhoGo").onclick = async () => { try { await rpc("task_assign", { p_task: openId, p_person: $("tWho").value }); toast("Assigned."); $("taskDlg").close(); tab(document.querySelector("#tabs .on").dataset.tab); } catch (e) { toast(e.message); } };

// ---------- Lead ----------
async function loadLead() {
  const d = await rpc("tasks_board");
  const tasks = d.tasks ?? [];
  const line = (t, extra) => el("div", { className: "card task" },
    el("div", { className: "body", onclick: () => openTask(t.id) },
      el("div", { className: "title" }, t.priority && t.priority !== "normal" ? el("span", { className: `pill ${t.priority}`, textContent: t.priority }) : null,
        t.claude ? el("span", { className: "pill claude", textContent: "Claude" }) : null, t.title),
      el("div", { className: "meta", textContent: [t.assignee ?? (t.suggested ? `suggested: ${t.suggested}` : "nobody"), STATUS[t.status] ?? t.status, t.job_number, t.due_on ? `due ${fmtDate(t.due_on)}` : null, extra].filter(Boolean).join(" · ") })),
    t.status === "suggested" && t.suggested_id ? el("div", { className: "acts" },
      el("button", { className: "btn ok", textContent: `Give to ${t.suggested.split(" ")[0]}`, onclick: async () => { try { await rpc("task_assign", { p_task: t.id, p_person: t.suggested_id }); loadLead(); } catch (e) { toast(e.message); } } }),
      el("button", { className: "btn ghost", textContent: "Someone else", onclick: () => openTask(t.id) })) : null);
  $("slipList").replaceChildren(...((d.slipping ?? []).length ? d.slipping.map((s) => line({ ...s, assignee: s.who }, s.why)) : [el("p", { className: "soft", textContent: "Nothing slipping." })]));
  const sug = tasks.filter((t) => t.status === "suggested");
  $("suggestList").replaceChildren(...(sug.length ? sug.map((t) => line(t, t.suggested_why)) : [el("p", { className: "soft", textContent: "None waiting." })]));
  $("peopleList").replaceChildren(...(d.people ?? []).map((p) => el("div", { className: "card" },
    el("div", { className: "title", textContent: `${p.name} · ${p.open} open` }),
    el("div", { className: "meta", textContent: p.on ? `On: ${p.on}` : "Not clocked in" }),
    el("div", { className: "meta", textContent: (p.skills ?? []).join(", ") || "Skills not listed yet" }))));
  $("allList").replaceChildren(...tasks.filter((t) => t.status !== "suggested").map((t) => line(t)));
  $("kindList").replaceChildren(...state.kinds.map((k) => el("label", { className: "card kind" }, el("span", { textContent: k.name }),
    el("input", { type: "checkbox", checked: k.mode === "assign", style: "width:auto", onchange: async (e) => {
      try { await rpc("task_kind_mode", { p_kind: k.key, p_mode: e.target.checked ? "assign" : "suggest" }); k.mode = e.target.checked ? "assign" : "suggest"; toast("Saved."); }
      catch (er) { toast(er.message); e.target.checked = !e.target.checked; } } }))));
}

sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && !state.me) start(); });
start();
