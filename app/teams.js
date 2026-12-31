// Teams inside Messages (Tyler 12/30/2026: see the thread, get messages, send as yourself).
// Each person connects their own Microsoft account. This page talks straight to Microsoft Graph with that person's own permission (Chat.ReadWrite):
// everyone sees only their own chats, messages go out under their own name, and nothing is copied to Reid's database.
// A message goes out only when the person presses Send. If a send fails it is never sent again by itself.
const TENANT = "28208366-302b-4990-917b-89c1a9319bc9", CLIENT = "8731d9cb-b6d1-493e-94f6-3397ddf2e64a", G = "https://graph.microsoft.com/v1.0";
const LOGIN = `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0`, SCOPE = "openid profile offline_access User.Read Chat.ReadWrite", KEY = "reidTeams", ASK = "reidTeamsAsk", ANS = "reidTeamsAnswer";
const OURS = /@(reidmfgllc|reidhs|inspiredclosetsokc)\.com$/i;
export const forget = () => { try { [KEY, ASK, ANS].forEach((k) => localStorage.removeItem(k)); } catch (_) { /* nothing saved */ } };

export default function ({ talkOn, $, el, fill, toast, myEmail }) {
  const box = $("msgTeams"), S = { me: null, chats: [], cur: null, older: null, seen: "", timer: null, q: "", drafts: {}, msgs: new Map(), pics: new Map() };
  const back = () => new URL("teams-in.html", location.href.split("#")[0].split("?")[0]).href;
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), rand = () => b64(crypto.getRandomValues(new Uint8Array(32)));
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch (_) { return null; } }, keep = (t) => localStorage.setItem(KEY, JSON.stringify(t));
  const NEED = "connect"; class Need extends Error { constructor(m) { super(m ?? "Connect Teams again."); this.need = NEED; } }

  // ---------- connecting (Microsoft sign-in with PKCE; no secret in the page) ----------
  async function token(body) {
    const r = await fetch(`${LOGIN}/token`, { method: "POST", body: new URLSearchParams({ client_id: CLIENT, scope: SCOPE, ...body }) }), j = await r.json().catch(() => ({}));
    if (!j.access_token) throw new Need(why(j.error, j.error_description)); return { who: (await myEmail()).toLowerCase(), access: j.access_token, refresh: j.refresh_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  }
  const why = (e, d = "") => /AADSTS(65001|90094|90095|900941)|consent/i.test(`${e} ${d}`) ? "Teams isn't approved for the Reid app yet. Tyler has to approve it once in Microsoft." : /AADSTS(9002326|50011|900971)/.test(d) ? "The Microsoft setup for Teams isn't finished yet. Tyler has one step left." : e === "access_denied" ? "Teams wasn't connected." : "Teams needs you to connect again.";
  async function ask(quiet) {
    const v = rand(), state = rand(), hint = await myEmail(), ch = b64(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v)));
    const url = `${LOGIN}/authorize?${new URLSearchParams({ client_id: CLIENT, response_type: "code", redirect_uri: back(), response_mode: "fragment", scope: SCOPE, state, code_challenge: ch, code_challenge_method: "S256", login_hint: hint, ...(quiet ? { prompt: "none" } : {}) })}`;
    // A phone can put this page to sleep or reload it while Microsoft is on the screen, so what's needed to finish is kept here for a few minutes. teams-in.html brings the answer back.
    if (!quiet) localStorage.setItem(ASK, JSON.stringify({ state, v, who: hint.toLowerCase(), at: Date.now() }));
    const bc = new BroadcastChannel("reid-teams"); let frame = null, win = ask.win ?? null; ask.win = null;
    try {
      const a = await new Promise((ok, no) => {
        bc.onmessage = (e) => { if (e.data?.state === state && !e.data.got) { bc.postMessage({ got: state }); ok(e.data); } };
        if (quiet) { frame = el("iframe", { src: url, hidden: true }); document.body.append(frame); setTimeout(() => no(new Need()), 8000); }
        else { if (win) win.location.href = url; else no(new Error("Your browser blocked the Microsoft window. Allow pop-ups for reidshop.com and try again.")); setTimeout(() => no(new Need("That took too long. Try again.")), 300000); }
      });
      await finish(a, v, hint);
    } finally { bc.close(); frame?.remove(); if (!quiet) localStorage.removeItem(ASK); }
  }
  async function finish(a, v, hint) {
      if (!a.code) throw new Need(why(a.error, a.detail));
      const t = await token({ grant_type: "authorization_code", code: a.code, redirect_uri: back(), code_verifier: v });
      const me = await (await fetch(`${G}/me?$select=id,displayName,mail,userPrincipalName`, { headers: { Authorization: `Bearer ${t.access}` } })).json();
      if (![me.mail, me.userPrincipalName].some((x) => String(x ?? "").toLowerCase() === t.who)) throw new Need(`That was ${me.mail ?? "a different account"}. Connect with ${hint}, the one you use in the Reid app.`);
      keep({ ...t, id: me.id, name: me.displayName });
  }
  // The answer came back in a fresh page: finish connecting from what was kept. Only for the same person, the same request, and only once.
  async function pickUp() {
    let a, k; try { a = JSON.parse(localStorage.getItem(ANS)); k = JSON.parse(localStorage.getItem(ASK)); } catch (_) { /* nothing waiting */ } if (!a) return;
    localStorage.removeItem(ANS); localStorage.removeItem(ASK); const hint = await myEmail();
    if (!k || !a.state || a.state !== k.state || k.who !== hint.toLowerCase() || Date.now() - k.at > 600000) throw new Need("That sign-in took too long. Tap Connect Teams once more.");
    await finish(a, k.v, hint);
  }
  let renewing = null;
  async function access() {
    const t = load(); if (!t) throw new Need(); if (t.who !== (await myEmail()).toLowerCase()) { forget(); throw new Need(); }
    if (t.until > Date.now()) return t;
    renewing ??= (async () => { try { keep({ ...t, ...(await token({ grant_type: "refresh_token", refresh_token: t.refresh })) }); } catch (e) { if (!e.need) throw e; await ask(true); } })().finally(() => { renewing = null; });
    await renewing; return load();
  }
  async function graph(path, o = {}) {
    const t = await access(), r = await fetch(path.startsWith("http") ? path : G + path, { method: o.body ? "POST" : "GET", headers: { Authorization: `Bearer ${t.access}`, ...(o.body ? { "Content-Type": "application/json" } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
    if (o.blob && r.ok) return r.blob(); const j = r.status === 204 ? {} : await r.json().catch(() => ({})); if (r.ok) return j;
    if (r.status === 401) { forget(); throw new Need(); }
    const e = new Error(r.status === 429 ? "Teams is busy. It will catch up in a moment." : r.status === 403 ? "Teams won't allow that in this chat." : `Teams said: ${j.error?.message ?? r.status}`); e.status = r.status; throw e;
  }

  // ---------- words and names ----------
  const others = (c) => (c.members ?? []).filter((m) => m.userId !== S.me), first = (n) => String(n ?? "").split(" ")[0];
  const title = (c) => c.topic?.trim() || others(c).map((m) => c.chatType === "oneOnOne" ? m.displayName : first(m.displayName)).filter(Boolean).slice(0, 5).join(", ") || c.lastMessagePreview?.from?.application?.displayName || "Chat";
  const outside = (c) => others(c).some((m) => m.email && !OURS.test(m.email));
  const when = (t) => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric", ...(d.getFullYear() === n.getFullYear() ? {} : { year: "numeric" }) }); };
  const plain = (h) => (new DOMParser().parseFromString(String(h ?? ""), "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();
  const last = (c) => c.lastMessagePreview?.createdDateTime ?? c.lastUpdatedDateTime ?? "", unread = (c) => { const p = c.lastMessagePreview; return !!p && p.from?.user?.id !== S.me && !!p.from && last(c) > (c.viewpoint?.lastMessageReadDateTime ?? ""); };
  const EMO = { like: "👍", heart: "❤️", laugh: "😆", surprised: "😮", sad: "😢", angry: "😠" };
  // A Teams message is HTML from someone else: only plain formatting is rebuilt, piece by piece. Nothing from it runs.
  function body(m) {
    if (m.body?.contentType !== "html") return el("div", { className: "tm-text", textContent: m.body?.content ?? "" });
    const walk = (n) => { if (n.nodeType === 3) return document.createTextNode(n.textContent); if (n.nodeType !== 1) return null; const t = n.tagName.toLowerCase(), kids = () => [...n.childNodes].map(walk).filter(Boolean);
      if (["script", "style", "attachment", "object", "iframe", "svg"].includes(t)) return null; if (t === "br") return el("br"); if (t === "emoji") return document.createTextNode(n.getAttribute("alt") ?? ""); if (t === "at") return el("b", {}, "@", ...kids());
      if (t === "a") { const h = n.getAttribute("href") ?? ""; return /^(https?:|mailto:)/i.test(h) ? el("a", { href: h, target: "_blank", rel: "noopener noreferrer" }, ...kids()) : el("span", {}, ...kids()); }
      if (t === "img") { const s = n.getAttribute("src") ?? ""; if (!s.startsWith("https://graph.microsoft.com/")) return document.createTextNode(n.getAttribute("alt") || "[picture]"); const i = el("img", { className: "tm-pic", alt: "Picture" }); if (!S.pics.has(s)) S.pics.set(s, graph(s, { blob: true }).then((b) => URL.createObjectURL(b))); S.pics.get(s).then((u) => { i.src = u; }).catch(() => i.replaceWith("[picture]")); return i; }
      if (t === "td" || t === "th") return el("span", {}, ...kids(), "  "); return el({ p: "p", div: "div", b: "b", strong: "b", i: "i", em: "i", ul: "ul", ol: "ol", li: "li", blockquote: "blockquote", pre: "pre", code: "code", tr: "div" }[t] ?? "span", {}, ...kids()); };
    return el("div", { className: "tm-text" }, ...[...new DOMParser().parseFromString(m.body.content ?? "", "text/html").body.childNodes].map(walk).filter(Boolean));
  }
  const bits = (m) => (m.attachments ?? []).map((a) => { if (a.contentType === "messageReference") { let q = {}; try { q = JSON.parse(a.content); } catch (_) { /* no quote */ } return el("blockquote", { className: "soft small", textContent: `${q.messageSender?.user?.displayName ?? ""}: ${plain(q.messagePreview)}` }); }
    return /^https:/i.test(a.contentUrl ?? "") ? el("div", {}, "📎 ", el("a", { href: a.contentUrl, target: "_blank", rel: "noopener noreferrer", textContent: a.name || "File" })) : a.name ? el("div", { className: "soft small", textContent: `📎 ${a.name}` }) : null; }).filter(Boolean);

  // ---------- the page ----------
  function welcome(msg) {
    stop(); S.cur = null; const b = el("button", { className: "btn", textContent: "Connect Teams" }), note = el("p", { className: msg ? "warn small" : "soft small", textContent: msg ?? "" });
    b.onclick = async () => { ask.win = window.open("about:blank", "reidTeams", "width=520,height=680"); b.disabled = true; note.className = "soft small"; note.textContent = "Finish in the Microsoft window…"; try { await ask(false); await api.load(); } catch (e) { if (load()) return api.load(); note.className = "warn small"; note.textContent = e.message; b.disabled = false; } };
    fill(box, el("div", { className: "card tm-hello" }, el("h3", { textContent: "Your Teams chats, right here" }), el("p", { textContent: "Connect once with your Reid Microsoft account. You'll see your own chats, and what you send goes out under your name." }), el("p", { className: "soft small", textContent: "Only you see your chats here. They stay in Teams and aren't copied into the Reid app." }), b, note));
  }
  const trouble = (e) => { if (e.need) welcome(e.message); else toast(e.message); };
  let listBox, threadBox, find;
  function frame() {
    find = el("input", { placeholder: "Find a chat", ariaLabel: "Find a chat", oninput: () => { S.q = find.value.trim().toLowerCase(); list(); } }); listBox = el("div", { className: "tm-list" }); threadBox = el("div", { className: "tm-thread" }, el("p", { className: "soft tm-pick", textContent: "Pick a chat." }));
    fill(box, el("div", { className: "tm" }, el("div", { className: "tm-side" }, find, listBox, el("button", { className: "link small", textContent: "Disconnect Teams", onclick: () => { forget(); welcome("Teams is disconnected on this device."); } })), threadBox));
  }
  function list() {
    const L = S.chats.filter((c) => !S.q || `${title(c)} ${others(c).map((m) => m.displayName).join(" ")}`.toLowerCase().includes(S.q));
    fill(listBox, ...(L.length ? L.map((c) => { const p = c.lastMessagePreview, by = p?.from?.user?.id === S.me ? "You" : first(p?.from?.user?.displayName ?? p?.from?.application?.displayName);
      return el("button", { className: `tm-chat${c.id === S.cur?.id ? " on" : ""}${unread(c) ? " new" : ""}`, onclick: () => pick(c) }, el("span", { className: "tm-top" }, el("b", { textContent: `${c.chatType === "meeting" ? "📅 " : ""}${title(c)}` }), el("span", { className: "soft small", textContent: last(c) ? when(last(c)) : "" })), el("span", { className: "tm-prev small", textContent: p ? p.isDeleted ? "Message deleted" : `${by ? `${by}: ` : ""}${plain(p.body?.content) || "(picture or file)"}` : "" })); }) : [el("p", { className: "soft", textContent: S.q ? "No chat by that name." : "No chats yet." })]));
  }
  async function chats() {
    const q = (x) => `/me/chats?$expand=${x}&$orderby=lastMessagePreview/createdDateTime desc&$top=40`; let d; try { d = await graph(q("members,lastMessagePreview")); } catch (e) { if (e.status !== 400) throw e; d = await graph(q("lastMessagePreview")); const names = await graph("/me/chats?$expand=members&$top=25"); d.value.forEach((c) => { c.members = names.value.find((n) => n.id === c.id)?.members ?? []; }); }
    S.chats = d.value.sort((a, b) => last(b).localeCompare(last(a))); if (S.cur) S.cur = S.chats.find((c) => c.id === S.cur.id) ?? S.cur; list();
  }
  let log, said, sendB;
  async function pick(c) {
    if (S.cur && said) S.drafts[S.cur.id] = said.value; S.cur = c; S.seen = ""; S.older = null; list(); box.firstChild.classList.add("open");
    log = el("div", { className: "tm-log" }, el("p", { className: "soft", textContent: "Getting messages…" }));
    said = el("textarea", { rows: 2, placeholder: `Message ${title(c)}`, ariaLabel: "Your message", value: S.drafts[c.id] ?? "", onkeydown: (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(pointer:fine)").matches) { e.preventDefault(); send(); } } });
    sendB = el("button", { className: "btn", textContent: "Send", onclick: send });
    fill(threadBox, el("div", { className: "tm-head" }, el("button", { className: "link tm-back", textContent: "← Chats", onclick: () => { S.drafts[c.id] = said.value; S.cur = null; box.firstChild.classList.remove("open"); list(); } }), el("div", {}, el("b", { textContent: title(c) }), outside(c) ? el("span", { className: "pill warn small", textContent: "people outside Reid" }) : null, el("div", { className: "soft small", textContent: others(c).map((m) => m.displayName).filter(Boolean).join(", ") })), /^https:/.test(c.webUrl ?? "") ? el("a", { className: "small", href: c.webUrl, target: "_blank", rel: "noopener noreferrer", textContent: "Open in Teams" }) : null), log, el("div", { className: "tm-say" }, said, sendB), talkOn(said, "a Teams chat message to a coworker or contact"));
    try { await thread(c, true); } catch (e) { if (S.cur?.id === c.id) fill(log, el("p", { className: "warn", textContent: e.message })); if (e.need) trouble(e); }
  }
  const line = (m) => { const mine = m.from?.user?.id === S.me, r = {}; (m.reactions ?? []).forEach((x) => { const k = EMO[x.reactionType] ?? (/^[a-z]+$/i.test(x.reactionType) ? "🙂" : x.reactionType); r[k] = (r[k] ?? 0) + 1; });
    return el("div", { className: `tm-msg${mine ? " mine" : ""}` }, el("div", { className: "soft small", textContent: `${mine ? "You" : m.from?.user?.displayName ?? m.from?.application?.displayName ?? "Someone"} · ${new Date(m.createdDateTime).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${m.lastEditedDateTime ? " · edited" : ""}` }), m.deletedDateTime ? el("i", { className: "soft", textContent: "Message deleted" }) : el("div", { className: "tm-bub" }, body(m), ...bits(m)), Object.keys(r).length ? el("div", { className: "small", textContent: Object.entries(r).map(([k, n]) => `${k}${n > 1 ? ` ${n}` : ""}`).join("  ") }) : null); };
  // Every message seen in this chat is kept while it's open, so nothing drops out of the middle when new ones come in.
  function draw(c) { const M = [...S.msgs.values()].sort((x, y) => x.createdDateTime.localeCompare(y.createdDateTime) || x.id.localeCompare(y.id)); fill(log, oldB(c), ...(M.length ? M.map(line) : [el("p", { className: "soft", textContent: "No messages yet." })])); }
  const add = (list) => list.filter((m) => m.messageType === "message").forEach((m) => S.msgs.set(m.id, m));
  async function thread(c, fresh) {
    const d = await graph(`/chats/${encodeURIComponent(c.id)}/messages?$top=40`); if (S.cur?.id !== c.id) return; const sig = d.value.map((m) => `${m.id}${m.lastModifiedDateTime ?? ""}${m.reactions?.length ?? 0}`).join();
    if (fresh) { S.msgs = new Map(); S.older = d["@odata.nextLink"] ?? null; }
    if (fresh || sig !== S.seen) { const end = fresh || log.scrollHeight - log.scrollTop - log.clientHeight < 120, at = log.scrollTop; add(d.value); draw(c); S.seen = sig; log.scrollTop = end ? log.scrollHeight : at; }
    if (unread(c) && !document.hidden) graph(`/chats/${encodeURIComponent(c.id)}/markChatReadForUser`, { body: { user: { id: S.me, tenantId: TENANT } } }).then(() => { c.viewpoint = { ...c.viewpoint, lastMessageReadDateTime: new Date().toISOString() }; list(); }).catch(() => {});
  }
  const oldB = (c) => { if (!S.older) return null; const b = el("button", { className: "link small", textContent: "Older messages" }); b.onclick = async () => { b.disabled = true; try { const d = await graph(S.older); if (S.cur?.id !== c.id) return; const h = log.scrollHeight; S.older = d["@odata.nextLink"] ?? null; add(d.value); draw(c); log.scrollTop += log.scrollHeight - h; } catch (e) { b.disabled = false; trouble(e); } }; return b; };
  async function send() {
    const c = S.cur, box_ = said, b = sendB, t = said.value.trim(); if (!t || b.disabled) return; b.disabled = true; box_.readOnly = true; b.textContent = "Sending…";
    const safe = t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
    try { await graph(`/chats/${encodeURIComponent(c.id)}/messages`, { body: { body: { contentType: "html", content: safe } } }); box_.value = ""; S.drafts[c.id] = ""; }
    catch (e) { if (e.need) { S.drafts[c.id] = box_.value; trouble(e); } else toast(e.status && e.status < 500 ? `Not sent. ${e.message}` : "I can't tell if that went out. Check the chat before you send it again."); return; }
    finally { b.disabled = false; box_.readOnly = false; b.textContent = "Send"; }
    if (S.cur?.id === c.id) { S.seen = ""; await thread(c, false).catch(() => {}); log.scrollTop = log.scrollHeight; if (matchMedia("(pointer:fine)").matches) box_.focus(); } chats().catch(() => {});
  }
  // New messages show up by themselves while the page is open and in front.
  let n = 0; const stop = () => { clearInterval(S.timer); S.timer = null; };
  function watch() { stop(); n = 0; S.timer = setInterval(async () => { if (document.hidden || !box.offsetParent || S.busy) return; S.busy = true; try { if (S.cur) await thread(S.cur, false); if (++n % 4 === 0) await chats(); } catch (e) { if (e.need) trouble(e); } finally { S.busy = false; } }, 7000); }
  const api = { load: async () => { try { await pickUp(); } catch (e) { if (!load()) return welcome(e.message); } if (!load()) return welcome(); try { S.me = (await access()).id; if (!box.querySelector(".tm")) { frame(); fill(listBox, el("p", { className: "soft", textContent: "Getting your chats…" })); } await chats(); watch(); } catch (e) { if (e.need) welcome(e.message); else fill(listBox ?? box, el("p", { className: "warn", textContent: e.message })); } } };
  return api;
}
