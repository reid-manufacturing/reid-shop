// Reid portal: tasks, clocking onto tasks, blockers, lead board (Tyler 12/14/2026).
// The publishable key is meant to be public; every call runs as the signed-in person and the database's
// rules (row-level security + permission checks in each function) decide what they can see and do.

// Page and code must be the same build. After an update a browser can still hold the old page: load it fresh, once a minute at most.
// Change this together with the "build" tag and both ?v= in index.html on every push.
const BUILD = "20261230zzzq";
if (document.querySelector('meta[name="build"]')?.content !== BUILD && !document.title.startsWith("mock")) {
  if (Date.now() - Number(sessionStorage.getItem("reidFresh") ?? 0) > 60000) { sessionStorage.setItem("reidFresh", Date.now()); await fetch(location.pathname, { cache: "reload" }).catch(() => {}); location.reload(); await new Promise(() => {}); }
}

const { default: makeGroups, AREAS } = await import(`./groups.js?v=${BUILD}`);
// How many requests are on their way, so an update never cuts off a save or an upload.
let onWay = 0; { const f = window.fetch.bind(window); window.fetch = (...a) => { onWay++; return f(...a).finally(() => onWay--); }; }
const SB_URL = "https://xqwqdhlbdzmsuhrhnuml.supabase.co";
const SB_KEY = "sb_publishable_CoGJIaDSV7QQzuokGwvN5A_2JNGETj1";
export const sb = window.__sb ?? (await import("https://esm.sh/@supabase/supabase-js@2")).createClient(SB_URL, SB_KEY, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "pkce" } });

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const fill = (node, ...k) => node.replaceChildren(...k.filter((x) => x != null && x !== false));
const show = (id, on = true) => { $(id).hidden = !on; };
const toast = (t, act = null) => { const n = $("toast"); n.replaceChildren(document.createTextNode(t));
  if (act) { const b = document.createElement("button"); b.className = "link toast-act"; b.textContent = act.label; b.onclick = () => { n.hidden = true; act.run(); }; n.append(" ", b); }
  n.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (n.hidden = true), act ? 8000 : 4000); };
// The database's own words (codes and column names) never reach a person. Our own messages (P0001) pass through as they are.
const plainErr = (e) => { const c = String(e.code || ""), m = String(e.message || "");
  if (c === "57014" || /statement timeout|upstream|gateway/i.test(m)) return "That took too long. Wait a few seconds and try again.";
  if (c === "55P03" || c === "40P01" || c === "40001") return "Somebody else is saving that right now. Try again.";
  if (/failed to fetch|networkerror|load failed/i.test(m)) return "No connection. Check the internet and try again.";
  if (c === "23505") return "That's already saved.";
  if (/^2[23]/.test(c)) return "Something isn't filled in right. Check the dates and numbers, then try again.";
  if (/^(42|PGRST)/.test(c) && c !== "42501") return "That didn't work. Tap Claude and say what you were doing."; return ""; };
const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) console.warn(fn, error.code, error.message); if (error) throw new Error(plainErr(error) || (/^You aren't set up/.test(error.message) ? error.message.replace("Ask Tyler.", "You can ask for it on the Permissions page.") : error.message)); return data; };
const fmtDate = (d) => d ? new Date(d + (d.length === 10 ? "T12:00" : "")).toLocaleDateString([], { month: "short", day: "numeric" }) : "";
const STATUS = { suggested: "waiting for a lead", open: "to do", in_progress: "being worked on", blocked: "waiting", waiting: "waiting on earlier steps", done: "done", cancelled: "cancelled", skipped: "not needed" };
const LEVELS = { everyone: "Everyone", office: "Office", accounting: "Accounting", owners: "Owners" };
const COLOR_WORD = { red: "late", orange: "due soon / blocked", yellow: "waiting", green: "on track", blue: "later", gray: "done" };
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const hm = (m) => m >= 60 ? `${Math.floor(m / 60)} h ${Math.round(m % 60)} min` : `${Math.round(m)} min`;
const when = (t) => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const since = (t) => { const m = Math.round((Date.now() - Date.parse(t)) / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };

let state = { me: null, tasks: [], clock: null, kinds: [], people: [] };

// ---------- Sign-in (Microsoft account; Windows Hello on the PC) ----------
$("msSignIn").onclick = async () => {
  if (location.hash.length > 1 && !/access_token|error/.test(location.hash)) sessionStorage.setItem("reidGo", location.hash); // a scanned label opens after sign-in
  const { error } = await sb.auth.signInWithOAuth({ provider: "azure", options: { scopes: "email openid profile", redirectTo: location.origin + location.pathname } });
  if (error) $("signinMsg").textContent = `Couldn't start sign-in: ${error.message}`;
};
$("signOut").onclick = async () => { localStorage.removeItem("reidTeams"); await sb.auth.signOut({ scope: "local" }); location.reload(); };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show("signin"); if (new URLSearchParams(location.search).has("error")) $("signinMsg").textContent = "Microsoft sign-in didn't go through. Try again, and tell Tyler if it keeps happening."; return; }
  let trouble = null; for (let i = 0; i < 4; i++) { try { state.me = await rpc("portal_link_me"); trouble = null; break; } catch (e) { trouble = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); } }
  if (trouble) { show("signin"); $("signinMsg").textContent = "The app can't reach the database right now. Your sign-in is fine. Wait a minute, then refresh the page."; show("signOut"); return; }
  if (!state.me) { show("signin"); $("signinMsg").textContent = "You're signed in, but your account isn't set up in Reid's system yet. Ask Tyler."; show("signOut"); return; }
  meBig(state.me); $("whoName").textContent = state.me.name; show("signOut"); show("tabs"); show("menuBtn"); document.body.classList.add("has-side"); sideStart(); import(`./es.js?v=${BUILD}`).then((m) => m.start()).catch(() => {});
  show("leadTab", !!state.me.lead);
  myTabs();
  state.people = await rpc("people_list");
  fillPeople($("whyWho"), true); fillPeople($("nWho")); fillPeople($("hWho"), true);
  fillPeople($("pPersonWho")); fillPeople($("pAsk")); fillPeople($("pStepWho")); fillPeople($("calWho"), true, 2); $("calWho").value = "";
  show("nWhoWrap", !!state.me.can_assign);
  live();
  tab("mine");
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.open) { const u = new URL(e.data.open, location.href); location.hash = u.hash; } });
  if (localStorage.getItem("reidBig") === "1") document.body.classList.add("big-ui");
  const go = sessionStorage.getItem("reidGo"); sessionStorage.removeItem("reidGo"); if (go && location.hash.length < 2) history.replaceState(null, "", location.pathname + go);
  const linked = location.hash.length > 1; openFromLink(); show("scanBtn"); show("findBtn");
  if (!document.title.startsWith("mock") || window.__freshMs) import(`./fresh.js?v=${BUILD}`).then((F) => {
    const b = F.back(); if (b) { toast("The app just updated itself."); if (!linked || b.hash) goBack(b, linked); }
    F.default({ build: BUILD, toast, busy: () => onWay > 0 || !!desk?.busy?.(), place: () => ({ tab: curTab, cat: curCat, hash: $("taskDlg").open && openId ? `#task=${openId}` : $("jobDlg").open && openJobId ? `#job=${openJobId}` : "" }) });
  }).catch(() => {});
  show("cbOpen", !desk);
}

// After an update: the same page at the same spot. A person who starts doing something is left alone.
async function goBack(b, linked) {
  if (b.cat && b.tab === "cat") openCat(b.cat); else if (b.tab !== curTab) tab(b.tab); if (linked || !(b.y > 0)) return;
  let stop = false; const off = () => (stop = true); for (const k of ["pointerdown", "wheel", "keydown", "touchmove"]) addEventListener(k, off, { once: true, passive: true });
  for (let i = 0; i < 40 && !stop; i++) { await new Promise((r) => setTimeout(r, 200)); if (document.documentElement.scrollHeight - innerHeight >= b.y) { if (!stop) scrollTo(0, b.y); return; } }
}

// The menu shows only what this person can use. It runs again on the Permissions page, so something just allowed shows up right away.
let acctLinks = [], acctMe = null;
const dueN = (n) => { $("dueN").textContent = n; show("dueN", n > 0); };
const acctTabs = () => (rpc("mail_old_home").then((x) => show("oldmailTab", !!x?.can)).catch(() => {}), rpc("calls_can").then((x) => show("callsTab", x === true)).catch(() => {}), rpc("acct_home")).then((r) => { acctMe = r; document.body.classList.toggle("own", !!r?.owner); deskStart(); for (const t of ["money", "owed", "bills", "pay"]) show(`${t}Tab`, !!r?.money); for (const t of ["bank", "profit", "worth", "ledger", "dcheck"]) show(`${t}Tab`, !!r?.books); show("cashTab", !!(r?.money && r?.books)); show("dueTab", !!r?.money); if (r?.money) rpc("due_count").then(dueN).catch(() => {}); show("commTab", !!r?.owner); show("profitmTab", !!r?.owner); show("crewTab", !!r?.owner); show("healthTab", !!r?.owner); show("weborderTab", !!r?.owner); for (const t of ["books", "reports"]) show(`${t}Tab`, !!(r?.money || r?.books));
  acctLinks = r?.links ?? []; if (r?.comm) { $("commTab").querySelector(".lbl").textContent = r.comm; $("commTab").title = r.comm; } const n = $("dcheckTab").querySelector(".count"); n.textContent = r?.flags ?? 0; n.hidden = !r?.flags; if (curTab === "cat") drawCat(); if (["books", "reports"].includes(curTab)) refresh(); }).catch(() => {});
// The big name on top, so nobody works under somebody else's sign-in by mistake (Tyler 12/31/2026). Each person keeps their own color.
const meBig = (me) => {
  const w = String(me.name ?? "").trim().split(/\s+/), last = w.length > 1 ? w.at(-1) : ""; let h = 0; for (const c of String(me.id ?? me.name)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  document.documentElement.style.setProperty("--me", `hsl(${[8, 185, 95, 265, 35, 215, 335, 150][h % 8]} 65% 36%)`);
  fill($("meBig"), el("span", { className: "me-dot", ariaHidden: "true", textContent: (w[0]?.[0] ?? "") + (last[0] ?? "") }), el("span", { className: "me-nm" }, w[0] ?? "", last ? el("span", { className: "me-ln", textContent: ` ${w.slice(1).join(" ")}` }) : null, last ? el("span", { className: "me-li", textContent: ` ${last[0]}.` }) : null));
  $("meBig").title = `Signed in as ${me.name}`; $("meBig").hidden = false; document.body.classList.add("has-me");
};
// Something the app depends on stopped: why, and what to do. Clears itself when it's fixed. 12/31/2026
const alertBar = async () => {
  const A = await rpc("alerts_mine").catch(() => null); if (!Array.isArray(A)) return; let hid = {}; try { hid = JSON.parse(localStorage.getItem("reidAlertsHid") ?? "{}"); } catch { /* start over */ }
  const L = A.filter((a) => hid[a.key] !== `${a.title}|${ymd(new Date())}`);
  fill($("alertBar"), ...L.map((a) => el("div", { className: "al-one" }, el("div", { className: "al-t" }, el("b", { textContent: `⚠ ${a.title}` }), el("span", { className: "soft small", textContent: `Since ${when(a.since)}` })),
    el("p", {}, el("b", { textContent: "Why: " }), a.why), el("p", {}, el("b", { textContent: "What to do: " }), a.todo),
    el("div", { className: "row wrap" }, /^https:/.test(a.link ?? "") ? el("a", { className: "btn", href: a.link, target: "_blank", rel: "noopener noreferrer", textContent: a.link_name || "Open" }) : null,
      el("button", { type: "button", className: "btn ghost", textContent: "Hide until tomorrow", onclick: () => { hid[a.key] = `${a.title}|${ymd(new Date())}`; localStorage.setItem("reidAlertsHid", JSON.stringify(hid)); alertBar(); } })))));
  $("alertBar").hidden = !L.length;
};
setInterval(() => { if (state.me && !document.hidden) alertBar(); }, 300000);
function myTabs() {
  alertBar();
  acctTabs();
  rpc("reid_buy_me").then((b) => show("buyingTab", !!b?.can_buy)).catch(() => {});
  rpc("receiving_list").then((r) => show("receivingTab", !!r?.can_see)).catch(() => {});
  rpc("inventory_list").then((r) => show("inventoryTab", !!r?.can_see)).catch(() => {});
  rpc("kanban_list").then((r) => { if (r?.can_see) kb = r; show("kanbanTab", !!r?.can_see); }).catch(() => {});
  rpc("pull_list").then((r) => show("pullsTab", !!r?.can_see)).catch(() => {});
  leadsCan(); rpc("shipping_list").then((r) => show("shippingTab", !!r?.can_see)).catch(() => {});
}

function leadsCan() { rpc("leads_can").then((r) => { show("salesTab", !!r?.can); $("salesN").textContent = r?.due || ""; $("salesN").hidden = !r?.due; }).catch(() => {}); }

function fillPeople(sel, keepFirst = false, keepN = 1) {
  const first = keepFirst ? [...sel.options].slice(0, keepN) : [];
  sel.replaceChildren(...first, ...state.people.map((p) => el("option", { value: p.id, textContent: p.name })));
}
const levelOptions = (sel) => sel.replaceChildren(...(state.me.levels ?? ["everyone"]).map((l) => el("option", { value: l, textContent: LEVELS[l] })));

let curTab = "mine";
// ---------- Side menu ----------
const sideNarrow = () => matchMedia("(max-width:900px)").matches;
function sideOpen(on) { document.body.classList.toggle("side-open", on); show("sideShade", on); $("menuBtn").setAttribute("aria-expanded", String(on)); }
function sideGroups() { document.querySelectorAll("#tabs .grp").forEach((g) => { const on = !!$(`gb-${g.dataset.grp}`).querySelector("button:not([hidden])"); if (g.hidden === on) g.hidden = !on; }); if (curTab === "cat") drawCat(); } // only when it changes: this runs from an observer
// Tap a heading to fold it away or open it. Each device remembers how it was left.
const sideFolds = () => { try { return JSON.parse(localStorage.getItem("reidSideFold") || "[]"); } catch (_) { return []; } };
function foldGroup(key, shut) { document.querySelector(`#tabs .grp[data-grp="${key}"] .gfold`).setAttribute("aria-expanded", String(!shut)); $(`gb-${key}`).classList.toggle("shut", shut); }
document.querySelectorAll("#tabs .grp").forEach((g) => { const k = g.dataset.grp, f = g.querySelector(".gfold");
  g.querySelector(".gname").onclick = () => openCat(k);
  f.onclick = () => { const shut = f.getAttribute("aria-expanded") === "true"; foldGroup(k, shut); try { localStorage.setItem("reidSideFold", JSON.stringify([...sideFolds().filter((x) => x !== k), ...(shut ? [k] : [])])); } catch (_) {} };
  if (sideFolds().includes(k)) foldGroup(k, true); });
// Tap a category's name: a page with an icon for everything in it. It is built from the menu, so a new section shows up by itself.
let curCat = null;
const ABOUT = { journal: "What was done, who did it and when", mv: "Every work order in Microvellum: products, parts, cut layouts", calls: "Office calls, recordings and texts", weborder: "Pretend to order from the website and see what each step gets", photos: "Every photo on every job", health: "Email, bank, QuickBooks, backup and more", day: "What to do today, in order", flow: "Every job, where it is and if it will make it", list_all: "Every part, with photo, price and where to buy it", list_hardware: "Hinges, slides, pulls, screws and more", list_sheet: "Panels, laminate and veneer", list_edge: "Every edge banding we use", list_supplies: "Finish, packing, tools and office", list_products: "The cabinets we build", mine: "Your list, and the clock", needs: "Things waiting on you", msgs: "Talk to people here", cal: "Your days and due dates", sales: "Who wants work, and what we quoted", jobs: "Every job and where it stands", chart: "All jobs on one time line", board: "Where every work order is, and what's late", stations: "Pick your station, clock in on a job, send it on", all: "Who is working on what", shipping: "What's ready to go, and the driver's paper", installs: "Who installs what, and when", clock: "Clock in on a job, and everyone's hours",
  buying: "Orders and shopping lists", receiving: "Count deliveries in", inventory: "What we have and where it is", kanban: "Reorder cards, find and print", cabinet: "Put papers in, find them, check them off", pulls: "Hardware to pull for jobs", hardware: "Supplier numbers, photos and prices",
  money: "What each job costs and makes", owed: "Invoices customers haven't paid", bills: "What we owe and when it's due", bank: "Balances, charges and deposits", profit: "Is the company making money", profitm: "What to do to make more money", crew: "Give Claude several jobs at once", oldmail: "Search years of company email", worth: "What we own, what we owe, and what's left, over the years", pay: "Pick what to pay this week", checks: "Checks from the approved list", cash: "Watch money come in and bills come due", ledger: "Every account and every entry", dcheck: "Mistakes and odd things, found for you", comm: "What was earned and what we owe", books: "Everything in accounting, on one page", reports: "Profit and loss, balance sheet, who owes who", lead: "Workflows, rules and settings", perms: "See what you can use, or ask" };
const catName = (k) => document.querySelector(`#tabs .grp[data-grp="${k}"] .gname span`).textContent;
const openCat = (k) => { if (k === "accounting" && !$("booksTab").hidden) { tab("books"); return scrollTo(0, 0); } curCat = k; tab("cat"); scrollTo(0, 0); }; // Accounting has its own home page
function drawCat() {
  const all = [...$(`gb-${curCat}`).querySelectorAll("button:not([hidden])")]; $("catName").textContent = catName(curCat); $("catApps").dataset.cat = curCat;
  fill($("catApps"), ...all.map((b) => { const n = b.querySelector(".count:not([hidden])"); return el("button", { className: "app", onclick: () => b.click() }, el("span", { className: "ico" }, b.querySelector("svg").cloneNode(true)), el("b", { textContent: b.querySelector(".lbl").textContent }), el("span", { className: "soft small", textContent: ABOUT[b.dataset.list ? `list_${b.dataset.list}` : b.dataset.tab ?? "chart"] ?? "" }), n ? el("span", { className: "count", textContent: n.textContent }) : null); }));
  const L = curCat === "accounting" ? acctLinks : []; $("catLinks").hidden = !L.length; fill($("catLinks"), L.length ? el("h3", { textContent: "More things we use" }) : null, el("div", { className: "chips" }, ...L.map((x) => el("a", { className: "chip", href: x.u, target: "_blank", rel: "noopener", textContent: x.n, title: x.w ?? "" }))));
  if (!all.length) $("catApps").textContent = "Nothing here is turned on for you yet.";
}
// The Lists menu opens one screen at the list that was tapped.
let mlMod = null; const ml = () => (mlMod ??= import(`./lists.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, fmtDate, openPart: (id) => invFor(id), openCard: (c) => kbCard(c) })).catch((e) => { mlMod = null; toast("That page didn't load. Refresh and try again."); throw e; }));
const openList = async (k) => { try { const s = await ml(); if (curTab !== "lists") { tab("lists"); } await s.go(k); scrollTo(0, 0); } catch (e) { toast(e.message); } if (sideNarrow()) sideOpen(false); };
$("catAsk").onclick = () => tab("perms");
$("crumbHow").onclick = () => howM().then((h) => h.forTab(curTab)).catch((e) => toast(e.message));
$("crumb").onclick = () => openCat($("crumb").dataset.cat);
function sideStart() {
  const min = localStorage.getItem("reidSideMin") === "1";
  document.body.classList.toggle("side-min", min);
  $("menuBtn").setAttribute("aria-expanded", String(sideNarrow() ? false : !min));
  new MutationObserver(sideGroups).observe($("tabs"), { subtree: true, attributes: true, attributeFilter: ["hidden"] }); sideGroups(); whoSpot();
}
// On a phone the top bar has no room, so notifications, big buttons and sign out live at the bottom of the menu.
const tiny = matchMedia("(max-width:700px)");
function whoSpot() { const w = document.querySelector(".who"); if (tiny.matches) $("tabs").append(w); else document.querySelector(".bar").append(w); }
tiny.addEventListener("change", () => { if (state.me) whoSpot(); });
$("menuBtn").onclick = () => {
  if (sideNarrow()) return sideOpen(!document.body.classList.contains("side-open"));
  const min = document.body.classList.toggle("side-min"); localStorage.setItem("reidSideMin", min ? "1" : "0"); $("menuBtn").setAttribute("aria-expanded", String(!min));
};
$("sideShade").onclick = () => sideOpen(false);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("side-open")) { sideOpen(false); $("menuBtn").focus(); } });
matchMedia("(max-width:900px)").addEventListener("change", () => sideOpen(false));
document.querySelectorAll("#tabs .gbox button").forEach((b) => (b.onclick = () => b.id === "chartTab" ? (sideOpen(false), openChart()) : b.dataset.list ? openList(b.dataset.list) : tab(b.dataset.tab)));
function tab(t) {
  if (t === "checks") t = "pay"; // one screen now
  curTab = t;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === t));
  document.querySelectorAll("#tabs .grp").forEach((g) => { g.classList.toggle("has", !!$(`gb-${g.dataset.grp}`).querySelector(".on")); g.classList.toggle("on", t === "cat" && g.dataset.grp === curCat); });
  const home = document.querySelector("#tabs .gbox button.on")?.closest(".gbox").id.slice(3); show("crumb", !["cat", "mine", "books"].includes(t) && !!home); if (home) { $("crumb").dataset.cat = home; $("crumb").textContent = `← ${catName(home)}`; } show("crumbHow", !$("crumb").hidden && !["howto", "journal", "msgs", "cal", "all", "lead", "comm", "profit", "profitm", "crew", "worth", "entry"].includes(t));
  ["journal", "day", "flow", "photos", "health", "calls", "mine", "needs", "msgs", "all", "jobs", "cal", "buying", "receiving", "inventory", "kanban", "pulls", "mv", "hardware", "money", "lead", "perms", "cat", "owed", "bills", "bank", "profit", "worth", "pay", "checks", "cash", "ledger", "dcheck", "comm", "cabinet", "books", "reports", "entry", "shipping", "installs", "clock", "stations", "board", "sales", "profitm", "crew", "oldmail", "weborder", "due", "review", "supply", "howto", "lists"].forEach((x) => show(x, x === t));
  document.body.classList.toggle("wide", ["day", "flow", "photos", "inventory", "kanban", "pulls", "mv", "cash", "worth", "cabinet", "hardware", "lists", "books", "reports", "entry", "pay", "shipping", "installs", "clock", "stations", "board", "sales", "comm"].includes(t)); document.body.classList.toggle("wider", ["day", "flow", "pay", "board", "stations", "sales", "installs"].includes(t)); kbView();
  if (sideNarrow()) sideOpen(false);
  desk?.tips();
  if (t === "lead") loadMailAccess();
  return refresh();
}
const refresh = () => ({ journal: () => jnM().then((s) => s.load()), oldmail: () => omM().then((s) => s.load()), profitm: () => pmM().then((s) => s.load()), crew: () => crM().then((s) => s.load(crewId)).finally(() => { crewId = null; }), mv: () => mvM().then((s) => s.load()), calls: () => clM().then((s) => s.load()), weborder: () => webM().then((s) => s.load()), photos: () => phM().then((s) => s.load()), health: () => hlM().then((s) => s.load()), day: () => dayM().then((s) => s.load()), flow: () => flowM().then((s) => s.load()), lists: () => ml().then((s) => s.load()), supply: () => supM().then((s) => s.load()), howto: () => howM().then((s) => s.load()), due: () => dueM().then((s) => s.load()), review: () => reviewM().then((s) => s.load()), clock: () => ckl().then((s) => s.load()), stations: () => stns().then((s) => s.load()), installs: () => installs().then((s) => s.load()), sales: () => sales().then((s) => s.load()), board: () => board().then((b) => b.load()), mine: loadMine, needs: loadNeeds, msgs: () => loadMsgs(false), all: loadAll, jobs: loadJobs, cal: loadCal, buying: loadBuying, receiving: loadReceiving, inventory: loadInventory, kanban: loadKanban, pulls: loadPulls, money: loadMoney, lead: loadLead, perms: loadPerms, cat: async () => drawCat(), owed: () => loadOwing("owed"), bills: () => loadOwing("bills"), bank: loadBank, profit: loadProfit, worth: () => worthM().then((s) => s.load()), pay: () => acct().then((a) => a.loadPay()), checks: () => acct().then((a) => a.loadChecks()), cash: () => acct().then((a) => a.loadCash()), ledger: () => acct().then((a) => a.loadLedger()), dcheck: () => acct().then((a) => a.loadDcheck()), comm: () => commM().then((s) => s.load()), books: () => bks().then((b) => b.loadHome()), reports: () => bks().then((b) => b.loadReports()), entry: () => bks().then((b) => b.loadEntry()), cabinet: () => cab().then((c) => c.load()), shipping: () => ship().then((s) => s.load()), hardware: () => hw().then((h) => h.load()) })[curTab]().catch((e) => toast(e.message));

// Live: anything said or changed on a task shows up without reloading.
function live() {
  let tm = null;
  const kick = () => { clearTimeout(tm); tm = setTimeout(() => { refresh(); if ($("taskDlg").open) openTask(openId, true); }, 400); };
  try { sb.channel("tasks").on("postgres_changes", { event: "*", schema: "public", table: "task_events" }, kick)
          .on("postgres_changes", { event: "*", schema: "public", table: "tasks" }, kick).subscribe(); } catch {}
}
// ---------- My tasks ----------
for (const x of ["pArea", "nArea", "allArea"]) $(x).append(...AREAS.map((a) => el("option", { value: a[0], textContent: `${a[1]} ${a[2]}` })));
async function loadMine() {
  const d = await rpc("tasks_mine");
  Object.assign(state, { tasks: d.tasks ?? [], clock: d.clock, kinds: d.kinds ?? [] });
  state.me = { ...state.me, ...(d.me ?? {}) };
  setNeeds(d.needs);
  const c = state.clock;
  $("clockBar").classList.toggle("on", !!c);
  $("clockBar").replaceChildren(
    el("div", {}, c ? el("div", { className: "now", textContent: `On: ${c.title}` }) : el("div", { className: "now", textContent: "Not clocked in" }),
      c ? el("div", { className: "soft", textContent: `since ${new Date(c.started_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} (${since(c.started_at)})` }) : null),
    el("div", { className: "row" },
      el("select", { id: "switchTo", style: "width:auto", onchange: (e) => { const v = e.target.value; e.target.value = ""; if (v) clockTo(v === "none" ? null : v); } },
        el("option", { value: "", textContent: c ? "⇄ Switch to…" : "▶ Clock in on…" }),
        ...state.tasks.filter((t) => t.id !== c?.task_id).map((t) => el("option", { value: t.id, textContent: t.title.slice(0, 60) })),
        c?.task_id || !c ? el("option", { value: "none", textContent: "Something not on my list" }) : null),
      c ? el("button", { className: "btn ghost", textContent: "Clock out", onclick: () => clockTo(null, "end_of_day") }) : null));
  $("quickBox").open = !state.tasks.length; grp().draw(d); show("mineEmpty", !state.tasks.length && !Object.keys(d.done_today ?? {}).length);
  loadQuick(); loadComing(); loadBrief();
}

let grpMod = null; const grp = () => (grpMod ??= makeGroups({ $, el, fill, rpc, toast, taskCard, openTask, dragSort, refresh: () => refresh(), state }));

// Drag to reorder a list of cards.
function dragSort(list, save) {
  let drag = null;
  list.querySelectorAll(".task[draggable=true]").forEach((c) => {
    c.ondragstart = (e) => { drag = c; c.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; };
    c.ondragend = () => { c.classList.remove("dragging"); drag = null; save([...list.querySelectorAll(".task[draggable=true]")].map((x) => x.dataset.id)); };
    c.ondragover = (e) => { e.preventDefault(); if (!drag || drag === c) return; const r = c.getBoundingClientRect(); list.insertBefore(drag, e.clientY < r.top + r.height / 2 ? c : c.nextSibling); };
  });
}

// A task as a box: color stripe for urgency, green bar for how far to done.
function taskCard(t, o = {}) {
  const on = state.clock?.task_id === t.id;
  const mine = t.assignee_id === state.me.id;
  const pg = t.progress ?? { pct: 0, steps: 0, done: 0 };
  const meta = [o.showWho ? (t.assignee ?? (t.suggested ? `suggested: ${t.suggested}` : "nobody yet")) : null,
    t.kind !== "general" ? t.kind_name : null, t.parent_title ? `step of: ${t.parent_title}` : null,
    t.job_number ? `${t.job_number} ${t.job_name ?? ""}` : null, t.wo_number,
    t.starts_on ? `work on ${fmtDate(t.starts_on)}` : null, t.due_on ? `due ${fmtDate(t.due_on)}` : null,
    t.visibility && t.visibility !== "everyone" ? `🔒 ${LEVELS[t.visibility]}` : null].filter(Boolean).join(" · ");
  const waiting = (t.waiting_on ?? []).map((w) => `${w.title} (${w.who ?? "not picked up yet"})`).join("; ");
  const card = el("div", { className: `card task c-${t.color ?? "green"}${on ? " on" : ""}`, title: COLOR_WORD[t.color] ?? "" },
    el("div", { className: "body", onclick: (e) => { navFrom(e.currentTarget); openTask(t.id); } },
      el("div", { className: "title" },
        o.next ? el("span", { className: "pill next", textContent: "Next up" }) : null,
        t.new ? el("span", { className: "pill new", textContent: "new" }) : null,
        t.priority && t.priority !== "normal" ? el("span", { className: `pill ${t.priority}`, textContent: t.priority }) : null,
        t.status === "blocked" ? el("span", { className: "pill blocked", textContent: "waiting" }) : null,
        t.claude ? el("span", { className: "pill claude", textContent: "Claude" }) : null,
        t.to_accept ? el("span", { className: "pill new", textContent: t.given_by ? `from ${t.given_by.split(" ")[0]}` : "for you" }) : null, t.title,
        t.unread ? el("span", { className: "pill unread", textContent: `💬 ${t.unread}` }) : null),
      meta ? el("div", { className: "meta", textContent: meta }) : null,
      t.unblocks_title ? el("div", { className: "meta", textContent: `Unblocks: ${t.unblocks_title}` }) : null,
      waiting ? el("div", { className: "meta warn", textContent: `Waiting on: ${waiting}` }) : null),
    el("div", { className: "acts" },
      mine && t.to_accept ? el("button", { className: "btn ok", textContent: "✓ Accept", onclick: (e) => { e.stopPropagation(); accept(t.id); } }) : null,
      mine && t.to_accept ? el("button", { className: "btn ghost", textContent: "Can't take it", onclick: (e) => { e.stopPropagation(); openDecline(t); } }) : null,
      mine && !t.to_accept ? clockSwitch(t) : null,
      !mine && !t.assignee_id && !["done", "skipped", "cancelled", "waiting"].includes(t.status) ? el("button", { className: "btn ghost", textContent: "🙋 I'll take it", onclick: (e) => { e.stopPropagation(); volunteer(t); } }) : null,
      mine && !t.to_accept ? el("button", { className: "btn ok", textContent: "Done", onclick: () => done(t.id) }) : null,
      !mine && t.status === "suggested" && t.suggested_id && state.me.lead ? el("button", { className: "btn ok", textContent: `Give to ${t.suggested.split(" ")[0]}`,
        onclick: async () => { try { await rpc("task_assign", { p_task: t.id, p_person: t.suggested_id }); refresh(); } catch (e) { toast(e.message); } } }) : null),
    el("div", { className: "tools" },
      !["done", "skipped", "cancelled"].includes(t.status) ? el("button", { className: "chip do-it", textContent: "✦ Have Claude do it", onclick: () => claudeDo(t) }) : null,
      t.has_email ? el("button", { className: "chip", textContent: "📧 Read email", onclick: () => readEmail(t.id) }) : null,
      el("button", { className: "chip", textContent: t.has_email ? "✉️ Reply" : "✉️ Write email", onclick: () => openWrite(t) }),
      mine || state.me.can_assign ? el("button", { className: "chip", textContent: "👉 Hand off", onclick: () => openHand(t) }) : null,
      el("button", { className: "chip", textContent: `💬 Thread${t.messages ? ` (${t.messages})` : ""}`, onclick: () => openTask(t.id) })),
    el("div", { className: "prog" }, el("div", { style: `width:${pg.pct}%` })),
    pg.steps ? el("div", { className: "barlabel", textContent: `${pg.done} of ${pg.steps} steps` }) : null);
  card.dataset.id = t.id; if (o.drag) card.draggable = true;
  return card;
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
  try { await rpc("task_assign", { p_task: handTask.id, p_person: $("hWho").value, p_note: $("hNote").value }); $("handDlg").close(); toast("Handed off."); refresh(); if ($("taskDlg").open) openTask(handTask.id, true); }
  catch (e) { $("hMsg").textContent = e.message; }
};

// ---------- Write an email with Claude (talk or type, or let Claude answer) ----------
let writeTask = null, reply = null, words = null;
// t is a task, or {job}, or {mail}, or nothing for a brand new email. ready = Claude already wrote it (from the side panel).
let sending = false;
const writeOn = () => ({ task: writeTask?.id ?? null, job: writeTask?.job ?? null, ...(writeTask?.mail ? { mail: writeTask.mail } : {}), ...(writeTask?.about ? { about: writeTask.about } : {}) });
async function openWrite(t, ready = null) {
  writeTask = t ?? {}; reply = null; t = writeTask;
  $("wTask").textContent = t.title ?? ""; $("wSaid").value = ""; $("wMsg").textContent = "";
  show("wStep1"); show("wStep2", false); stopMic();
  $("wNoEmail").hidden = !!t.has_email;
  $("wAuto").textContent = t.has_email ? "✨ Claude, answer it for me" : "✨ Claude, write it for me";
  if (!words) { try { words = await rpc("comms_words"); } catch { words = {}; } }
  $("wPhrases").replaceChildren(...(words.phrases ?? []).map((p) => el("button", { type: "button", className: "chip", textContent: p,
    onclick: () => { const a = $("wSaid"); a.value = (a.value.trim() ? a.value.trim() + " " : "") + p + " "; a.focus(); } })));
  $("wCc").value = "";
  if (ready) { $("wTo").value = ready.to ?? ""; $("wSubj").value = ready.subject ?? ""; $("wBody").value = ready.body ?? ""; $("wHeard").textContent = ""; show("wStep1", false); show("wStep2"); }
  if (!$("writeDlg").open) $("writeDlg").showModal();
}
async function draft(useSaid) {
  stopMic();
  const said = useSaid ? $("wSaid").value.trim() : "";
  if (useSaid && !said) { $("wMsg").textContent = "Tap 🎤 and say what you want, or type it. Or let Claude answer it."; return; }
  $("wMsg").textContent = "Claude is writing…"; $("wFromSaid").disabled = $("wAuto").disabled = true;
  try {
    const { data, error } = await sb.functions.invoke("task-write", { body: { ...writeOn(), said, tone: $("wTone").value } });
    if (error || data?.error) throw new Error(data?.error ?? error.message);
    reply = data;
    $("wTo").value = data.to || writeTask?.to || ""; $("wSubj").value = data.subject ?? ""; $("wBody").value = data.body ?? "";
    $("wHeard").textContent = said && data.heard && data.heard !== said ? `Heard: "${data.heard}"` : "";
    show("wStep1", false); show("wStep2"); $("wMsg").textContent = "";
  } catch (e) { $("wMsg").textContent = e.message; }
  finally { $("wFromSaid").disabled = $("wAuto").disabled = false; }
}
$("wFromSaid").onclick = () => draft(true);
$("wAuto").onclick = () => draft(false);
$("wBack").onclick = () => { show("wStep1"); show("wStep2", false); };
$("wSend").onclick = async () => { // the one tap that sends. It goes from the person's own address and lands in their Sent folder.
  if (sending) return; sending = true; const b = $("wSend"); b.disabled = true; b.textContent = "Sending…"; $("wMsg").textContent = "";
  try {
    const { data, error } = await sb.functions.invoke("task-write", { body: { op: "send", ...writeOn(), reply_id: reply?.reply_id ?? null, to: $("wTo").value, cc: $("wCc").value, subject: $("wSubj").value, body: $("wBody").value } });
    let d = data; if (error) { try { d = await error.context.json(); } catch { throw new Error("I can't tell if that went out. Check your Sent folder before you send it again."); } }
    if (!d?.sent) { if (d?.reply_id) reply = { ...(reply ?? {}), reply_id: d.reply_id }; throw new Error(d?.error ?? "It wasn't sent."); }
    $("writeDlg").close(); toast(`Sent to ${d.to.join(", ")}.`); writeTask?.sent?.(); if (writeTask?.id && $("taskDlg").open && openId === writeTask.id) openTask(openId, true);
  } catch (e) { $("wMsg").textContent = e.message; } finally { sending = false; b.disabled = false; b.textContent = "Send it"; }
};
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
  if (mic) { stopMic(); return $("wSaid").value.trim() ? draft(true) : undefined; }
  const box = $("wSaid"), start = box.value.trim() ? box.value.trim() + " " : "";
  mic = new SR(); mic.lang = "en-US"; mic.continuous = true; mic.interimResults = true;
  mic.onresult = (e) => { let txt = ""; for (const r of e.results) txt += r[0].transcript; box.value = start + txt; };
  mic.onerror = (e) => { $("wMsg").textContent = e.error === "not-allowed" ? "Allow the microphone for this site, then try again." : ""; stopMic(); };
  mic.onend = () => stopMic();
  mic.start(); $("wMic").classList.add("live"); $("wMic").textContent = "⏹ Done, write it"; $("wMsg").textContent = "Listening… say what you want to tell them.";
};

// Clock onto a task (or nothing). If I'm leaving an unfinished task, ask why first.
async function clockTo(taskId, why = null, detail = null, who = null) {
  try {
    const r = await rpc("task_clock", { p_task: taskId, p_why: why, p_detail: detail, p_who: who });
    if (r?.why_needed) return askWhy(r.task, taskId);
    if (r?.blocker) toast("Sent. Your task will come back to you when that's handled.");
    await refresh();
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
    toast(r?.freed ? "Done. The task this was blocking is back on its owner's list." : r?.skipped ? `Done. ${r.skipped} step(s) left open were marked not needed.` : "Done.");
    await refresh(); if ($("taskDlg").open) openTask(id, true);
  } catch (e) { toast(e.message); }
}

// ---------- New task ----------
$("newTask").onclick = () => {
  ["nTitle", "nDetails", "nJob", "nDue"].forEach((i) => ($(i).value = ""));
  $("nPri").value = "normal"; $("nArea").value = ""; $("nWho").value = state.me.id; $("newMsg").textContent = ""; $("nStart").value = ""; levelOptions($("nVis"));
  $("newDlg").showModal(); $("nTitle").focus();
};
$("newGo").onclick = async () => {
  if (!$("nTitle").value.trim()) { $("newMsg").textContent = "Say what needs to be done."; return; }
  try {
    await rpc("task_create", { p: { title: $("nTitle").value, details: $("nDetails").value, job_number: $("nJob").value, due_on: $("nDue").value,
      priority: $("nPri").value, assignee_id: state.me.can_assign ? $("nWho").value : "", starts_on: $("nStart").value, visibility: $("nVis").value, area: $("nArea").value } });
    $("newDlg").close(); toast("Added."); refresh();
  } catch (e) { $("newMsg").textContent = e.message; }
};

// ---------- One task: its whole dashboard ----------
let openId = null, page = null;
async function openTask(id, quiet = false) {
  openId = id;
  const emP = rpc("task_emails", { p_task: id }).catch(() => []);
  let d; try { d = await rpc("task_page", { p_task: id }); } catch (e) { if (!quiet) toast(e.message); return; }
  const mails = await emP;
  page = d; navShow(id); const t = d.task, pg = t.progress ?? { pct: 0, steps: 0, done: 0 }, mine = t.assignee_id === state.me.id;
  $("pStripe").className = `stripe c-${t.color}`;
  fill($("pParent"), t.parent_id ? el("a", { href: "#", textContent: `↑ Step of: ${t.parent_title}`, onclick: (e) => { e.preventDefault(); openTask(t.parent_id); } }) : "");
  $("pTitle").textContent = t.title;
  if (t.job_id) $("pParent").append(el("a", { href: "#", style: "margin-left:10px", textContent: `📁 ${t.job_number} ${t.job_name ?? ""}`, onclick: (e) => { e.preventDefault(); openJob(t.job_id); } }));
  $("pMeta").textContent = [t.assignee ? `Owner: ${t.assignee}` : (t.suggested ? `Claude suggests ${t.suggested}` : "Nobody has it yet"), STATUS[t.status] ?? t.status,
    COLOR_WORD[t.color], t.job_number ? `${t.job_number} ${t.job_name ?? ""}` : null, t.wo_number, t.po_number,
    t.created_by ? `made by ${t.created_by}` : (t.claude ? "made by Claude" : null)].filter(Boolean).join(" · ");
  $("pBar").style.width = `${pg.pct}%`;
  $("pBarText").textContent = pg.steps ? `${pg.pct}% · ${pg.done} of ${pg.steps} steps done` : (t.status === "done" ? "Done" : "No steps yet. Add steps to see how far along it is.");
  const on = state.clock?.task_id === t.id;
  fill($("pActs"), 
    mine && t.to_accept ? el("button", { className: "btn ok", textContent: "✓ Accept", onclick: () => accept(t.id) }) : null,
    mine && t.to_accept ? el("button", { className: "btn ghost", textContent: "Can't take it", onclick: () => openDecline(t) }) : null,
    mine && !t.to_accept && !["done", "skipped", "waiting"].includes(t.status) ? clockSwitch(t, true) : null,
    !mine && !["done", "skipped", "cancelled"].includes(t.status) ? el("button", { className: "chip", textContent: t.assignee_id ? "🙋 Offer to help" : "🙋 I'll take it", onclick: () => volunteer(t) }) : null,
    el("button", { className: "chip", textContent: "▦ QR", onclick: () => showQr(t.title, [{ label: t.title, url: `${APP_URL}#task=${t.id}` }]) }),
    t.workflow_id && !t.parent_id ? el("button", { className: "chip", textContent: "🗺 Timeline / map", onclick: () => openFlow(t.id, t.title) }) : null,
    d.can_work && t.status !== "done" ? el("button", { className: "btn ok", textContent: pg.steps && pg.done < pg.steps ? "Done (whole task)" : "Done", onclick: () => done(t.id) }) : null,
    !["done", "skipped", "cancelled"].includes(t.status) ? el("button", { className: "chip do-it", textContent: "✦ Have Claude do it", onclick: () => claudeDo(t) }) : null,
    acctMe?.owner && !["done", "skipped", "cancelled"].includes(t.status) ? el("button", { className: "chip", textContent: "Give it to the crew", onclick: async (e) => { e.target.disabled = true; try { await rpc("crew_add", { p: { jobs: [{ title: t.title, what: `Do this task for me: ${t.title}`, task_id: t.id }] } }); e.target.textContent = "The crew has it ✓"; desk?.count(); } catch (er) { toast(er.message); e.target.disabled = false; } } }) : null,
    t.has_email ? el("button", { className: "chip", textContent: "📧 Read email", onclick: () => readEmail(t.id) }) : null,
    el("button", { className: "chip", textContent: t.has_email ? "✉️ Reply" : "✉️ Write email", onclick: () => openWrite(t) }),
    el("span", { id: "pDraft" }),
    mine || state.me.can_assign ? el("button", { className: "chip", textContent: "👉 Hand off", onclick: () => openHand(t) }) : null,
    d.members.some((m) => m.id === state.me.id) || mine ? null : el("button", { className: "chip", textContent: "🔔 Follow", onclick: () => member(state.me.id, "follower") }));
  rpc("task_draft", { p_task: t.id }).then((w) => { if (w && $("pDraft")) fill($("pDraft"), el("button", { className: "btn", textContent: "✉️ Look over the email Claude wrote", onclick: () => openWrite(t, w) })); }).catch(() => {});
  const myAsks = d.open_asks.filter((a) => a.to_id === state.me.id);
  $("pAskBox").replaceChildren(...(myAsks.length ? [el("div", { className: "card askme" }, el("b", { textContent: "Waiting on your answer: " }), myAsks.map((a) => a.question).join(" / "),
    el("div", { className: "soft small", textContent: "Reply below and it counts as answered." }))] : []));
  $("pDecisions").replaceChildren(...d.thread.filter((e) => e.decision).map((e) => el("div", { className: "decision", textContent: `📌 ${e.text}`, title: `${e.who}, ${when(e.at)}` })));
  $("pThread").replaceChildren(...[...d.thread, ...mails.map((m) => ({ at: m.at, mail: m }))].sort((a, b) => String(a.at).localeCompare(String(b.at))).map((e) => {
    if (e.mail) return mailNode(e.mail);
    if (!(e.kind === "message" || e.kind === "comment")) return el("div", { className: "ev", textContent: `${when(e.at)} · ${e.who ?? ""} · ${e.kind.replace(/_/g, " ")}${e.text ? `: ${e.text}` : ""}` });
    return el("div", { className: `msg${e.person_id === state.me.id ? " me" : ""}${e.decision ? " dec" : ""}` },
      el("div", { className: "who", textContent: `${e.who ?? ""} · ${when(e.at)}` }), el("div", { className: "pre", textContent: e.text }),
      (e.asks ?? []).length ? el("div", { className: "soft small", textContent: "Asked: " + e.asks.map((a) => `${a.to} ${a.answered ? "✓" : "…"}`).join(", ") }) : null,
      d.can_work ? el("button", { className: "link small", textContent: e.decision ? "Unpin decision" : "📌 Mark as decision", onclick: async () => { try { await rpc("task_decision", { p_event: e.id, p_on: !e.decision }); openTask(id, true); } catch (er) { toast(er.message); } } }) : null);
  }));
  const th = $("pThread"); if (!quiet) setTimeout(() => (th.scrollTop = th.scrollHeight), 0);
  $("pThreadN").textContent = `${d.thread.filter((e) => e.kind === "message" || e.kind === "comment").length} messages · ${mails.length} emails`;
  $("pDecision").parentElement.hidden = !d.can_work;
  $("pSteps").replaceChildren(...(d.steps.length ? d.steps.map((st) => el("div", { className: `step c-${st.color}` },
    el("input", { type: "checkbox", checked: ["done", "skipped"].includes(st.status), disabled: !d.can_work || st.status === "skipped",
      onchange: async (e) => { try { await rpc("task_step_check", { p_task: st.id, p_done: e.target.checked }); openTask(id, true); refresh(); } catch (er) { toast(er.message); e.target.checked = !e.target.checked; } } }),
    el("a", { href: "#", className: st.status === "skipped" ? "skipped" : st.status === "done" ? "struck" : "", textContent: st.title, onclick: (e) => { e.preventDefault(); openTask(st.id); } }),
    el("span", { className: "soft small", textContent: [st.assignee, st.status === "skipped" ? "not needed" : null, st.due_on ? `due ${fmtDate(st.due_on)}` : null].filter(Boolean).join(" · ") })))
    : [el("p", { className: "soft small", textContent: "No steps. Break it into steps so each can go to the right person." })]));
  show("pStepAdd", d.can_work && t.status !== "done"); $("pStepWho").value = t.assignee_id ?? state.me.id;
  const sop = d.sop;
  $("pSop").replaceChildren(sop ? el("details", { className: "sop", open: mine && pg.done === 0 },
      el("summary", { textContent: `📘 ${sop.title} (v${sop.version}${sop.by ? `, ${sop.by}` : ""})` }),
      sop.video_url ? el("p", {}, el("a", { href: sop.video_url, target: "_blank", rel: "noopener", textContent: "▶ Watch the video" })) : null,
      el("div", { className: "pre", textContent: sop.body || "(empty)" }),
      el("button", { className: "link small", textContent: "✏️ Improve this how-to", onclick: () => openSop(sop) }))
    : el("div", {}, el("p", { className: "soft small", textContent: "No how-to yet. If you know how it's done, write it down for the next person." }),
      d.can_work ? el("button", { className: "chip", textContent: "📘 Add a how-to", onclick: () => openSop(null) }) : null));
  fill($("pPeople"), el("div", { className: "person" }, el("b", { textContent: t.assignee ?? "No owner yet" }), " · owner"),
    ...d.members.map((m) => el("div", { className: "person" }, m.name, ` · ${m.role} `,
      d.can_work || m.id === state.me.id ? el("button", { className: "link small", textContent: "remove", onclick: () => member(m.id, null) }) : null)));
  show("pAddPerson", d.can_work);
  $("pStart").value = t.starts_on ?? ""; $("pDue").value = t.due_on ?? ""; $("pPri").value = t.priority ?? "normal"; $("pArea").value = t.area ?? "other"; $("pAreaWrap").hidden = !!t.parent_id;
  levelOptions($("pVis")); if (![...$("pVis").options].some((o) => o.value === t.visibility)) $("pVis").append(el("option", { value: t.visibility, textContent: LEVELS[t.visibility] }));
  $("pVis").value = t.visibility;
  ["pStart", "pDue", "pPri", "pVis", "pArea"].forEach((x) => ($(x).disabled = !d.can_work));
  $("pTime").textContent = d.time.minutes ? `Time on it: ${hm(d.time.minutes)} (${d.time.by_person.map((b) => `${b.name} ${hm(b.minutes)}`).join(", ")})` : "No time clocked yet.";
  rpc("task_time_log", { p_task: id }).then((lg) => { if (!lg || !lg.by_person.length) return;
    $("pTime").replaceChildren(
      ...lg.by_person.map((b) => el("div", { className: "row between small" }, el("span", {}, b.on_now ? "🟢 " : "", b.name),
        el("b", { textContent: b.on_now ? `${hm(b.minutes)} · on it now` : hm(b.minutes) }))),
      el("div", { className: "row between small" }, el("span", { textContent: "Total" }), el("b", { textContent: hm(lg.by_person.reduce((a, b) => a + Number(b.minutes), 0)) })),
      el("details", { className: "small" }, el("summary", { textContent: `Every clock-in (${lg.entries.length})` }),
        ...lg.entries.map((x) => el("div", { className: "soft", textContent: `${x.name} · ${when(x.started_at)} → ${x.ended_at ? new Date(x.ended_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "now"} · ${hm(x.minutes)}${x.step && x.step !== page?.task?.title ? ` · ${x.step}` : ""}${x.end_reason && !["switched", "end_of_day"].includes(x.end_reason) ? ` · left: ${x.end_reason}` : ""}${x.note ? ` (${x.note})` : ""}` }))));
  }).catch(() => {}).then(() => rpc("task_cost", { p_task: id })).then((c) => { if (c?.money_ok && (c.total || c.minutes)) $("pTime").append(el("div", { className: "small", textContent:
    `Cost so far: ${money(c.total)} = labor ${money(c.labor)}${c.overhead != null ? ` + overhead ${money(c.overhead)}` : ""}${c.parts ? ` + parts ${money(c.parts)}` : ""}${c.minutes_no_rate ? ` (${hm(c.minutes_no_rate)} has no pay rate yet)` : ""}` })); }).catch(() => {});
  $("pPos").textContent = d.pos.length ? "Parts: " + d.pos.map((p) => `${p.po_number} ${p.vendor ?? ""} (${p.status})`).join(", ") : "";
  $("pDetails").textContent = t.details ?? "";
  if (!$("taskDlg").open) $("taskDlg").showModal();
}
$("pClose").onclick = () => { $("taskDlg").close(); refresh(); };
$("pSend").onclick = async () => {
  const text = $("pMsg").value.trim(); if (!text) return;
  const ask = [...$("pAsk").selectedOptions].map((o) => o.value);
  try { await rpc("task_post", { p_task: openId, p_text: text, p_ask: ask, p_decision: $("pDecision").checked });
    $("pMsg").value = ""; $("pDecision").checked = false; [...$("pAsk").options].forEach((o) => (o.selected = false));
    if (ask.length) toast(`Asked ${ask.length === 1 ? "them" : ask.length + " people"}. It stays on their Needs you list until they answer.`);
    openTask(openId, true); } catch (e) { toast(e.message); }
};
$("pMsg").onkeydown = (e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) $("pSend").click(); };
$("pStepGo").onclick = async () => {
  const title = $("pStepTitle").value.trim(); if (!title) return;
  try { await rpc("task_step_add", { p_parent: openId, p_title: title, p_assignee: $("pStepWho").value || null, p_due: null }); $("pStepTitle").value = ""; openTask(openId, true); } catch (e) { toast(e.message); }
};
$("pStepTitle").onkeydown = (e) => { if (e.key === "Enter") $("pStepGo").click(); };
async function member(person, role) { try { await rpc("task_member", { p_task: openId, p_person: person, p_role: role }); openTask(openId, true); } catch (e) { toast(e.message); } }
$("pPersonGo").onclick = () => member($("pPersonWho").value, $("pPersonRole").value);
const setField = (k, v) => rpc("task_set", { p_task: openId, p: { [k]: v } }).then(() => { openTask(openId, true); refresh(); }, (e) => toast(e.message));
$("pStart").onchange = (e) => setField("starts_on", e.target.value);
$("pDue").onchange = (e) => setField("due_on", e.target.value);
$("pPri").onchange = (e) => setField("priority", e.target.value);
$("pArea").onchange = (e) => setField("area", e.target.value);
$("pVis").onchange = (e) => setField("visibility", e.target.value);

// How-to editor
let sopEdit = null;
function openSop(sop) {
  sopEdit = sop; $("sTitle").value = sop?.title ?? page.task.title; $("sBody").value = sop?.body ?? ""; $("sVideo").value = sop?.video_url ?? ""; $("sNote").value = ""; $("sMsg").textContent = "";
  $("sopDlg").showModal();
}
$("sGo").onclick = async () => {
  try { await rpc("sop_save", { p: { id: sopEdit?.id ?? "", title: $("sTitle").value, body: $("sBody").value, video_url: $("sVideo").value, note: $("sNote").value, task_id: openId } });
    $("sopDlg").close(); toast("How-to saved. The next person will have it."); openTask(openId, true); } catch (e) { $("sMsg").textContent = e.message; }
};

// ---------- Needs you ----------
function setNeeds(n) {
  if (!n) return;
  const c = n.n ?? (n.asks?.length ?? 0) + (n.new?.length ?? 0) + (n.approve_n ?? 0) + (n.perms?.length ?? 0);
  for (const x of ["needsN", "grpNeeds"]) { $(x).textContent = c; show(x, c > 0); }
}
let needFind = "", needRun = 0, needArea = null; const NEED = 10; // ten at a time: 500 at once is too many to look at
async function loadNeeds() {
  const me = ++needRun, n = await rpc("needs_you", { p_find: needFind, p_area: needArea, p_limit: NEED }); if (me !== needRun) return; setNeeds(n);
  $("needAsks").replaceChildren(...(n.asks.length ? n.asks.map((a) => el("div", { className: "card ask", onclick: () => openTask(a.task_id) },
    el("div", { className: "title", textContent: `${a.from ?? "Someone"} asks: ${a.question}` }),
    el("div", { className: "meta", textContent: `on "${a.task}" · ${when(a.at)}` }))) : [el("p", { className: "soft", textContent: "No questions waiting on you." })]));
  $("needNew").replaceChildren(...(n.new.length ? n.new.map((t) => taskCard(t)) : [el("p", { className: "soft", textContent: "Nothing new." })]));
  show("needPermsWrap", !!n.perms?.length); fill($("needPerms"), ...(n.perms ?? []).map((a) => pmAsk(a, loadNeeds)));
  show("needApproveWrap", !!state.me.lead);
  const all = n.found ?? n.approve_n, box = $("needApprove"), more = el("button", { className: "chip", type: "button" }), left = () => { const k = all - box.childElementCount + (more.isConnected ? 1 : 0); more.textContent = `Show ${Math.min(NEED, k)} more of ${k}`; k > 0 ? box.append(more) : more.remove(); };
  $("needHowMany").textContent = n.approve_n ? needFind.trim() ? `${n.found} found` : `${n.found ?? n.approve_n} waiting, the most pressing first` : "";
  const ar = n.areas ?? {}, ac = (k, t, c) => el("button", { type: "button", className: `chip${needArea === k ? " on" : ""}`, ariaPressed: String(needArea === k), textContent: `${t} (${c})`, onclick: () => { needArea = k; loadNeeds().catch((x) => toast(x.message)); } });
  $("needAreas").replaceChildren(...(n.approve_n > 10 ? [ac(null, "All", Object.values(ar).reduce((a, b) => a + b, 0)), ...AREAS.filter((a) => ar[a[0]] || needArea === a[0]).map((a) => ac(a[0], `${a[1]} ${a[2]}`, ar[a[0]] ?? 0))] : [])); show("needFind", n.approve_n > 10);
  box.replaceChildren(...(n.approve.length ? n.approve.map((t) => taskCard(t, { showWho: true })) : [el("p", { className: "soft", textContent: needFind.trim() ? "Nothing by that." : "None waiting." })])); if (n.approve.length) left();
  more.onclick = async () => { more.disabled = true; try { const x = await rpc("needs_you", { p_find: needFind, p_area: needArea, p_limit: NEED, p_skip: box.childElementCount - 1 }); if (me === needRun) { more.remove(); box.append(...x.approve.map((t) => taskCard(t, { showWho: true }))); x.approve.length ? left() : null; } } catch (e) { toast(e.message); } more.disabled = false; };
}

// ---------- What Claude cleared off the list, with why, and one tap to put it back ----------
const CLEARED = { handled: "Already handled", repeat: "Same as another", notice: "Just a notice" };
async function loadCleared(skip = 0) {
  const box = $("needCleared"), d = await rpc("tasks_cleared", { p_skip: skip });
  $("needClearedSum").textContent = `Cleared by Claude (${d.n})`;
  const rows = d.rows.map((t) => { const c = el("div", { className: "card" }, el("div", { className: "row between" }, el("b", { textContent: t.title }), el("button", { className: "chip", textContent: "Put it back", onclick: async (e) => { e.target.disabled = true; try { await rpc("task_put_back", { p_task: t.id }); c.remove(); toast("Back on the list."); loadNeeds(); } catch (x) { e.target.disabled = false; toast(x.message); } } })),
    el("div", { className: "soft small", textContent: `${CLEARED[t.kind] ?? "Cleared"} · ${t.why}${t.same_as ? ` · kept: ${t.same_as}` : ""} · ${when(t.at)}` })); return c; });
  if (!skip) box.replaceChildren(...(rows.length ? rows : [el("p", { className: "soft", textContent: "Nothing cleared yet." })])); else box.append(...rows);
  const n = skip + d.rows.length; if (n < d.n) { const m = el("button", { className: "chip", textContent: `Show more (${d.n - n})`, onclick: () => { m.remove(); loadCleared(n).catch((x) => toast(x.message)); } }); box.append(m); }
}
$("needClearedBox").ontoggle = (e) => { if (e.target.open) loadCleared().catch((x) => toast(x.message)); };
let needWait = null; $("needFind").oninput = (e) => { needFind = e.target.value; clearTimeout(needWait); needWait = setTimeout(() => loadNeeds().catch((x) => toast(x.message)), 300); };

// ---------- Permissions (Tyler 12/27): what I can use, what's blocked, ask for it; owners allow it or say no. ----------
let pm = null, pmView = "", pmWho = null, pmItem = null, pmAsking = null, pmBusy = false;
const orList = (a) => a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} or ${a.at(-1)}`;
async function loadPerms() {
  pm = await rpc("perms_page"); if (!pm.admin) myTabs();
  if (pm.admin && !pmView) pmView = pm.waiting.length ? "ask" : "who"; drawPerms();
}
async function pmDo(run, said) { if (pmBusy) return; pmBusy = true; try { const r = await run(); if (said) toast(typeof said === "function" ? said(r) : said); } catch (e) { toast(e.message); } finally { pmBusy = false; } await loadPerms().catch((e) => toast(e.message)); }
function pmSwitch(on, label, go) { return el("button", { className: `psw${on ? " on" : ""}`, role: "switch", ariaChecked: String(!!on), ariaLabel: label, onclick: () => go(!on) }, el("i"), el("span", { textContent: on ? "Allowed" : "Blocked" })); }
// One request, for an owner. Also shown under Needs you.
function pmAsk(a, after) {
  const no = el("div", { hidden: true }, el("label", { textContent: "Why not? They'll see this. (optional) " }, el("input", { maxLength: 500, autocomplete: "off" })), el("div", { className: "row end" }, el("button", { className: "btn", textContent: "Send no", onclick: (e) => go(e, false) })));
  const go = async (e, ok) => { card.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try { const r = await rpc("perm_decide", { p_id: a.id, p_ok: ok, p_note: no.querySelector("input").value }); toast(r.already ? `${r.by ?? "Someone"} already said ${r.ok ? "yes" : "no"}.` : ok ? `${a.name} can use ${a.item_name} now.` : `Told ${a.name} no.`); } catch (er) { toast(er.message); } after().catch((er) => toast(er.message)); };
  const card = el("div", { className: "card ask" }, el("div", { className: "title", textContent: `${a.name} asks for ${a.item_name}` }), el("div", { className: "small", textContent: a.why ? `"${a.why}"` : "No reason given." }), el("div", { className: "soft small", textContent: `${a.what} · asked ${when(a.at)}` }),
    el("div", { className: "row" }, el("button", { className: "btn ok", textContent: "Allow", onclick: (e) => go(e, true) }), el("button", { className: "btn ghost", textContent: "No", onclick: () => { no.hidden = !no.hidden; if (!no.hidden) no.querySelector("input").focus(); } })), no);
  return card;
}
// The two lists everyone sees: what you can use, and what's blocked.
function pmLists(have, right) {
  const row = (i) => el("div", { className: `card pm${have[i.key] === "off" ? " off" : ""}` }, el("div", { className: "pm-i", textContent: have[i.key] === "off" ? "🔒" : "✓" }), el("div", { className: "body" }, el("b", { textContent: i.name }), el("div", { className: "soft small", textContent: i.what })), right(i));
  const on = pm.items.filter((i) => have[i.key] !== "off"), off = pm.items.filter((i) => have[i.key] === "off");
  return [el("h3", { textContent: `Can use (${on.length})` }), ...on.map(row), el("h3", { textContent: `Blocked (${off.length})` }), ...(off.length ? off.map(row) : [el("p", { className: "soft", textContent: "Nothing is blocked." })])];
}
function pmMine(i) {
  const s = pm.mine[i.key], a = pm.asks[i.key]; if (s === "on") return null;
  if (i.who === "owners") return el("span", { className: "soft small", textContent: "Owners only" });
  if (a && !a.done) return el("div", { className: "pm-r" }, el("span", { className: "pill", textContent: "Asked" }), el("button", { className: "link small", textContent: "Take it back", onclick: () => pmDo(() => rpc("perm_take_back", { p_id: a.id }), "Taken back.") }));
  if (pmAsking?.key === i.key) return el("div", { className: "pm-form" }, el("label", { textContent: "What do you need it for? (optional) " }, el("input", { id: "pmWhy", maxLength: 500, autocomplete: "off" })), el("div", { className: "row end" }, el("button", { className: "btn ghost", textContent: "Cancel", onclick: () => { pmAsking = null; drawPerms(); } }),
    el("button", { className: "btn ok", textContent: "Send", onclick: () => { const why = $("pmWhy").value, id = pmAsking.id; pmDo(async () => { await rpc("perm_ask", { p_id: id, p_item: i.key, p_why: why }); pmAsking = null; }, `Sent to ${orList(pm.owners)}.`); } })));
  return el("div", { className: "pm-r" }, s === "look" ? el("span", { className: "pill", textContent: "Look only" }) : null, a?.done && a.ok === false ? el("span", { className: "soft small", textContent: `${a.by ?? "They"} said no ${fmtDate(ymd(new Date(a.done)))}${a.note ? `: ${a.note}` : ""}` }) : null,
    el("button", { className: "btn", textContent: a?.done && a.ok === false ? "Ask again" : "Ask for it", onclick: () => { pmAsking = { key: i.key, id: crypto.randomUUID() }; drawPerms(); $("pmWhy").focus(); } }));
}
function drawPerms() {
  const box = $("pmBody"); show("pmViews", pm.admin); show("pmFind", pm.admin && pmView !== "ask");
  $("pmSay").textContent = pm.admin ? "Tap a switch to allow or block. It works right away, and every change is logged." : `Need something that's blocked? Tap Ask for it. ${orList(pm.owners)} will say yes or no.`;
  if (!pm.admin) return fill(box, ...pmLists(pm.mine, pmMine));
  fill($("pmViews"), ...[["ask", `Asking (${pm.waiting.length})`], ["who", "By person"], ["what", "By section"]].map(([k, t]) => el("button", { className: `chip${pmView === k ? " on" : ""}`, textContent: t, onclick: () => { pmView = k; pmWho = pmItem = null; $("pmFind").value = ""; drawPerms(); } })));
  const q = $("pmFind").value.trim().toLowerCase(), folks = pm.people.filter((p) => !p.owner), dupe = (p) => pm.people.filter((x) => x.name === p.name).length > 1, nm = (p) => dupe(p) ? `${p.name} (${p.email})` : p.name;
  if (pmView === "ask") return fill(box, ...(pm.waiting.length ? pm.waiting.map((a) => pmAsk(a, loadPerms)) : [el("p", { className: "soft", textContent: "Nobody is waiting on you." })]));
  const ask = pm.items.filter((i) => i.who === "ask");
  if (pmView === "who") {
    const p = pmWho && pm.people.find((x) => x.id === pmWho); show("pmFind", !p);
    if (p) return fill(box, el("button", { className: "link", textContent: "← Everyone", onclick: () => { pmWho = null; drawPerms(); } }), el("h2", { textContent: nm(p) }), el("p", { className: "soft small", textContent: p.owner ? "Owners always have everything." : p.signed_in ? `${p.role}. This is what they see on their own page.` : `${p.role}. Hasn't signed in to the app yet.` }),
      ...pmLists(p.have, (i) => p.owner || i.who === "all" ? null : i.who === "owners" ? el("span", { className: "soft small", textContent: "Owners only" }) : pmSwitch(p.have[i.key] === "on", `${i.name} for ${p.name}`, (on) => pmDo(() => rpc("perm_set", { p_person: p.id, p_item: i.key, p_on: on }), `${i.name} is ${on ? "on" : "off"} for ${p.name}.`))));
    const list = pm.people.filter((x) => !q || `${x.name} ${x.email}`.toLowerCase().includes(q));
    return fill(box, ...(list.length ? list.map((x) => el("button", { className: "card inv", onclick: () => { pmWho = x.id; drawPerms(); scrollTo(0, 0); } }, el("div", { className: "body" }, el("b", { textContent: nm(x) }), el("div", { className: "soft small", textContent: x.owner ? "Owner. Has everything." : ask.filter((i) => x.have[i.key] !== "off").map((i) => i.name).join(", ") || "Just the basics" })), x.signed_in ? null : el("span", { className: "pill", textContent: "not signed in yet" }))) : [el("p", { className: "soft", textContent: "Nobody by that name." })]));
  }
  const it = pmItem && ask.find((i) => i.key === pmItem);
  if (!it) { show("pmFind", false); return fill(box, ...ask.map((i) => { const n = folks.filter((p) => p.have[i.key] === "on").length; return el("button", { className: "card inv", onclick: () => { pmItem = i.key; drawPerms(); scrollTo(0, 0); } }, el("div", { className: "body" }, el("b", { textContent: i.name }), el("div", { className: "soft small", textContent: i.what })), el("span", { className: "pill", textContent: n === folks.length ? "everyone" : n ? `${n} ${n === 1 ? "person" : "people"}` : "owners only" })); })); }
  const all = pm.everyone[it.key], canAll = !["money", "accounting", "office", "lead", "buying_ok"].includes(it.key);
  fill(box, el("button", { className: "link", textContent: "← All sections", onclick: () => { pmItem = null; drawPerms(); } }), el("h2", { textContent: it.name }), el("p", { className: "soft small", textContent: `${it.what} Owners always have it.` }),
    canAll ? el("div", { className: "card pm all" }, el("div", { className: "body" }, el("b", { textContent: "Everyone on staff" }), el("div", { className: "soft small", textContent: "New people get it too." })), pmSwitch(all, `${it.name} for everyone`, (on) => { if (confirm(on ? `Turn on ${it.name} for everyone on staff? That includes anyone you blocked one by one.` : `Turn off ${it.name} for everyone on staff? Anyone you allowed by name keeps it.`)) pmDo(() => rpc("perm_everyone", { p_item: it.key, p_on: on }), `${it.name} is ${on ? "on" : "off"} for everyone.`); })) : null,
    ...folks.filter((p) => !q || `${p.name} ${p.email}`.toLowerCase().includes(q)).map((p) => el("div", { className: "card pm" }, el("div", { className: "body" }, el("b", { textContent: nm(p) }), p.have[it.key] === "look" ? el("div", { className: "soft small", textContent: "Can look, can't change" }) : null), pmSwitch(p.have[it.key] === "on", `${it.name} for ${p.name}`, (on) => pmDo(() => rpc("perm_set", { p_person: p.id, p_item: it.key, p_on: on }), `${it.name} is ${on ? "on" : "off"} for ${p.name}.`)))));
}
$("pmFind").oninput = drawPerms;

// ---------- Everyone (the master list) ----------
let allWho = "";
async function loadAll() {
  const d = await rpc("tasks_all", { p_from: null, p_to: null });
  $("peopleChips").replaceChildren(el("button", { className: `chip${allWho === "" ? " on" : ""}`, textContent: `Everyone (${d.tasks.filter((t) => !t.parent_id).length})`, onclick: () => { allWho = ""; loadAll(); } }),
    ...d.people.filter((p) => p.open || p.on).map((p) => el("button", { className: `chip${allWho === p.id ? " on" : ""}`,
      textContent: `${p.name} · ${p.open}${p.late ? ` · ${p.late} late` : ""}${p.on ? " · ⏱" : ""}`, title: p.on ? `On: ${p.on}` : "Not clocked in",
      onclick: () => { allWho = p.id; loadAll(); } })));
  const f = $("allColor").value;
  let list = allWho ? d.tasks.filter((t) => t.assignee_id === allWho).sort((a, b) => (a.sort_order ?? 1e9) - (b.sort_order ?? 1e9)) : d.tasks.filter((t) => !t.parent_id);
  if (f === "none") list = list.filter((t) => !t.assignee_id); else if (f) list = list.filter((t) => t.color === f);
  if ($("allArea").value) list = list.filter((t) => t.area === $("allArea").value);
  const lead = !!(state.me.lead && allWho);
  $("allList").replaceChildren(...(list.length ? list.map((t, n) => taskCard(t, { showWho: !allWho, drag: lead, next: !!allWho && n === 0 })) : [el("p", { className: "soft", textContent: "Nothing here." })]));
  if (lead) dragSort($("allList"), async (ids) => { try { await rpc("task_reorder", { p_person: allWho, p_ids: ids }); } catch (e) { toast(e.message); } });
}
$("allColor").onchange = $("allArea").onchange = () => loadAll();


// ---------- Jobs: every job is a box with its own dashboard ----------
const money = (n) => n == null ? "–" : `$${Number(n).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
let jobsCache = null, jobsAll = false;
async function loadJobs() {
  if (!jobsCache) asksM().then((a) => a.list()).catch(() => {});
  jobEd().then((b) => b.show()).catch(() => {});
  const all = $("jobShow").value === "all";
  if (!jobsCache || jobsAll !== all) { jobsCache = await rpc("jobs_list", { p_all: all }); jobsAll = all; }
  const q = $("jobFind").value.trim().toLowerCase(), f = $("jobShow").value;
  let list = jobsCache.filter((j) => !q || [j.job_number, j.name, j.customer, j.pm].join(" ").toLowerCase().includes(q));
  if (f === "red" || f === "orange") list = list.filter((j) => j.color === f);
  const held = await nxt().then((n) => n.holds()).catch(() => ({}));
  $("jobList").replaceChildren(...(list.length ? list.slice(0, 200).map((j) => jobCard(j, held[j.id])) : [el("p", { className: "soft", textContent: "No jobs match." })]));
}
function jobCard(j, held) {
  const m = j.money;
  const card = el("div", { className: `card task c-${j.color}`, title: COLOR_WORD[j.color] ?? "" },
    el("div", { className: "body", onclick: () => openJob(j.id) },
      el("div", { className: "title" }, el("span", { className: "pill", textContent: j.job_number }), ` ${j.name ?? ""}`,
        j.tasks_late ? el("span", { className: "pill urgent", textContent: `${j.tasks_late} late` }) : null),
      el("div", { className: "meta", textContent: [j.customer, j.pm ? `PM ${j.pm}` : null, j.step, j.next_end ? `next out ${fmtDate(j.next_end)}` : null,
        `${j.wos_open}/${j.wos} work orders open`, j.tasks_open ? `${j.tasks_open} tasks` : null].filter(Boolean).join(" · ") }),
      held ? el("div", { className: "hold-line", textContent: `✋ HOLD: ${held.why}` }) : null,
      m && m.contract ? el("div", { className: "meta", textContent: `Contract ${money(m.contract)} · billed ${money(m.billed)} · cost so far ${money(m.actual_cost)}` }) : null),
    el("div", { className: "prog" }, el("div", { style: `width:${j.progress?.pct ?? 0}%` })),
    el("div", { className: "barlabel", textContent: `${j.progress?.pct ?? 0}%` }));
  return card;
}
$("jobFind").oninput = () => loadJobs();
$("jobShow").onchange = () => loadJobs();

let openJobId = null;
async function openJob(id, quiet = false) {
  openJobId = id;
  let d; try { d = await rpc("job_page", { p_job: id }); } catch (e) { if (!quiet) toast(e.message); return; }
  const j = d.job;
  $("jStripe").className = `stripe c-${j.color}`;
  $("jTitle").textContent = `${j.job_number} ${j.name ?? ""}`;
  $("jMeta").textContent = [j.customer, j.pm ? `PM ${j.pm}` : null, j.address, COLOR_WORD[j.color], j.innergy_status].filter(Boolean).join(" · ");
  $("jBar").style.width = `${j.progress?.pct ?? 0}%`;
  $("jBarText").textContent = `${j.progress?.pct ?? 0}% through the work orders · ${j.wos_open} of ${j.wos} still open${j.next_end ? ` · next one due out ${fmtDate(j.next_end)}` : ""}`;
  // Money (owners / accounting only)
  const m = d.money;
  jobMod().then((b) => b.draw(j.id, d.money_ok ? m : null)).catch(() => $("jMoney").replaceChildren(...(d.money_ok && m ? [moneyPanel(m)] : [])));
  $("jTasks").replaceChildren(...(d.tasks.length ? d.tasks.map((t) => taskCard(t, { showWho: true })) : [el("p", { className: "soft small", textContent: "No tasks on this job yet." })]));
  $("jWos").replaceChildren(...(d.work_orders.length ? d.work_orders.map((w) => el("div", { className: `step c-${w.color}`, title: COLOR_WORD[w.color], },
    el("div", { style: "flex:1" }, el("b", { textContent: `${w.wo_number} ` }), w.name ?? "",
      el("div", { className: "soft small", textContent: [w.step, w.material_needed ? `material by ${fmtDate(w.material_needed)}` : null, w.planned_end ? `out ${fmtDate(w.planned_end)}` : null, w.tasks ? `${w.tasks} tasks` : null].filter(Boolean).join(" · ") }),
      el("div", { className: "prog thin" }, el("div", { style: `width:${w.pct}%` }))))) : [el("p", { className: "soft small", textContent: "No work orders." })]));
  d.work_orders.forEach((w, i) => { $("jWos").children[i].dataset.wo = w.wo_number; });
  jobEd().then((b) => b.draw(j.id)).catch(() => {}); extra().then((x) => x.catchup(j.id)).catch(() => {});
  $("jActivity").replaceChildren(...(d.activity.length ? d.activity.map((a) => el("div", { className: "ev", style: "text-align:left;cursor:pointer", onclick: () => openTask(a.task_id),
    textContent: `${when(a.at)} · ${a.who ?? ""} · ${a.task}: ${a.kind === "message" ? a.text : a.kind.replace(/_/g, " ") + (a.text ? ` ${a.text}` : "")}` })) : [el("p", { className: "soft small", textContent: "Nothing yet." })]));
  $("jPos").replaceChildren(...(d.pos.length ? d.pos.map((p) => el("div", { className: "person" }, el("b", { textContent: p.po_number }),
    ` ${p.vendor} · ${p.status}${p.for_job != null ? ` · ${money(p.for_job)} for this job` : p.total != null ? ` · ${money(p.total)}` : ""}${p.expected_at ? ` · expected ${fmtDate(p.expected_at)}` : ""}`)) : [el("p", { className: "soft small", textContent: "No purchases yet." })]));
  $("jTime").textContent = d.minutes ? `${hm(d.minutes)} total: ` + d.time.map((t) => `${t.name} ${hm(t.minutes)}`).join(", ") : "No time clocked on this job yet.";
  $("jEmails").replaceChildren(...(d.emails.length ? d.emails.map((e) => el("div", { className: "person" }, el("div", { className: "soft small", textContent: `${when(e.at)} · ${e.from_name ?? ""}` }),
    el("b", { textContent: e.subject ?? "" }), el("div", { className: "small", textContent: e.summary ?? "" }))) : [el("p", { className: "soft small", textContent: "No emails about this job yet." })]));
  jobFlows(j, d.tasks);
  jobNotes(id);
  nxt().then((n) => n.draw(j.id)).catch(() => {}); asksM().then((a) => Promise.all([a.draw(j.id), a.terms(j.id)])).catch(() => {}); omM().then((o) => o.job($("jOldMail"), j.id)).catch(() => {});
  mvM().then((m) => m.job($("jMv"), j.id)).catch(() => {});
  pcM().then((m) => m.job($("jPieces"), j.id)).catch(() => {});
  $("jSale").hidden = true; rpc("job_sale", { p_job: j.id }).then((x) => { if (x && openJobId === j.id) { $("jSale").hidden = false; $("jSale").onclick = () => sales().then((s) => s.open(x.id, "story")).catch((e) => toast(e.message)); } }).catch(() => {});
  story().then((c) => c.draw(j.id)).catch((e) => fill($("jStory"), el("p", { className: "soft small", textContent: `The story didn't load: ${e.message}` })));
  jobFi().then((f) => f.draw(j.id)).catch(() => {}); payapps().then((c) => c.draw(j.id)).catch(() => {}); changes().then((c) => c.draw(j.id)).catch(() => {}); installs().then((c) => c.draw(j.id)).catch(() => {}); ckl().then((c) => c.drawJob(j.id)).catch(() => {}); mats().then((c) => c.draw(j.id)).catch(() => {}); plans().then((c) => c.draw(j.id)).catch(() => {});
  $("jFlow").append(el("button", { className: "chip", textContent: "▦ QR for this job", onclick: () => showQr(`${j.job_number} ${j.name ?? ""}`, [{ label: `${j.job_number} ${j.name ?? ""}`, url: `${APP_URL}#job=${j.id}` }]) }));
  if (d.work_orders.length) $("jFlow").append(el("button", { className: "chip", textContent: "▦ QR for its work orders", onclick: () => showQr(`Work orders for ${j.job_number}`, d.work_orders.map((w) => ({ label: w.wo_number, sub: w.name ?? "", url: `${APP_URL}#wo=${encodeURIComponent(w.wo_number)}` }))) }));
  rpc("job_forecast", { p_job: id }).then((f) => $("jForecast").replaceChildren(...(f ? [forecastLine(f)] : []))).catch(() => $("jForecast").replaceChildren());
  $("jNewTask").onclick = () => { $("newTask").onclick(); $("nJob").value = j.job_number; };
  if (!$("jobDlg").open) $("jobDlg").showModal();
}
$("jClose").onclick = () => $("jobDlg").close();


// ---------- Job chart (Tyler 12/27): every job is a river through time, drawn like the Adams Synchronological Chart, and led like a symphony:
// work orders branch off, get cut into named blocks, and every date that has to be hit is a note. Solid = really happened, pale = planned, ? = we don't know. ----------
const DAY = 864e5, dn = (s) => Math.round(Date.parse(`${s}T00:00Z`) / DAY), dd = (n) => new Date(n * DAY + DAY / 2), dFmt = (n, o = { month: "short", day: "numeric" }) => dd(n).toLocaleDateString([], { ...o, timeZone: "UTC" });
const ST = { design: ["Drawings", "#8fb3bf"], eng: ["Engineering", "#e2c55f"], shop: ["In the shop", "#8aa85c"], stage: ["Staged to ship", "#dd9f8f"], sched: ["Waiting to install", "#c9b8d8"], install: ["Installing", "#cf7f45"], work: ["Engineering and build ?", "#cdbf78"], idle: ["Between work orders", "#e9dcbd"] };
const STEP_COLORS = ["#8fb3bf", "#e2c55f", "#8aa85c", "#dd9f8f", "#c9b8d8", "#cf7f45"];
let ch = null, chJob = null, chPpd = null, chPicks = false, chDone = false, chAt = null, chInfoOn = null;
const woKind = (w) => /\dd$/.test(w.no) ? "d" : /\di$/.test(w.no) ? "i" : "p";
const woStage = (k, n) => k === "d" ? "design" : k === "i" ? (n >= 24 ? "done" : n >= 23 ? "install" : "sched") : n >= 20 ? "done" : n >= 19 ? "stage" : n >= 18 ? "shop" : "eng";
const woShort = (w) => (w.name ?? w.no).replace(/^\d{6}[ .-]*/, "").replace(/^(PWO|DWO|IWO)[ .-]*/i, (m) => ({ p: "Work order ", d: "Drawings ", i: "Install " })[m[0].toLowerCase()]).replace(/^(?=\d)/, "Work order ") || w.no;
// One work order: what it was doing when. Uses real step moves first, then start and ship dates, then the plan.
function woRiver(w, today, pace) {
  const k = woKind(w), cur = woStage(k, w.n ?? 0), done = w.closed || cur === "done", hist = (w.hist ?? []).map(([n, step, at]) => [dn(at), woStage(k, n ?? 0), step]);
  const endPlan = w.end ? dn(w.end) : null, fin = done ? dn((k === "p" ? w.ship ?? w.fin : k === "i" ? w.fin : null) ?? w.at ?? w.end ?? w.made) : null;
  let start = w.made ? dn(w.made) : Math.min(hist[0]?.[0] ?? today, (endPlan ?? today) - 14); if (hist.length && hist[0][0] < start) start = hist[0][0];
  const real = Math.max(start + 1, done ? fin : today + 1), order = k === "p" ? ["eng", "shop", "stage"] : k === "i" ? ["sched", "install"] : ["design"];
  let pts = [[start, order[0], false]];
  const work = k === "p" ? "shop" : "install"; if (w.began && k !== "d" && !hist.some((h) => h[1] === work) && dn(w.began) > start && dn(w.began) < real) pts.push([dn(w.began), work, false]);
  for (const h of hist) if (h[1] !== "done" && h[0] < real) pts.push([h[0], h[1], true, h[2]]);
  if (!done && !hist.some((h) => h[1] === cur) && w.at && dn(w.at) < real && dn(w.at) > start) pts.push([dn(w.at), cur, true, w.step]);
  pts.sort((a, b) => a[0] - b[0]);
  const segs = []; pts.forEach((p, i) => { const to = pts[i + 1]?.[0] ?? real; if (to <= p[0]) return; const last = segs.at(-1); if (last && last.st === p[1]) last.b = to; else segs.push({ a: p[0], b: to, st: p[1], step: p[3] }); });
  if (k === "p" && done && !segs.some((s) => ["shop", "stage"].includes(s.st)) && segs.length && real - start > 1) segs[0].st = "work"; // nobody marked when the build started
  const shopBy = k === "p" && endPlan != null ? Math.max(start, endPlan - (pace?.shop ?? 7)) : null;
  if (!segs.length) segs.push({ a: start, b: real, st: done ? order.at(-1) : cur });
  if (!done && endPlan != null && endPlan > real) { // what's left, spread up to the day it's due
    const left = order.slice(Math.max(0, order.indexOf(segs.at(-1).st))); let a = real;
    for (const st of left) { const b = st === left.at(-1) ? endPlan : st === "eng" ? shopBy : st === "shop" ? endPlan - 1 : w.plan && dn(w.plan) < endPlan ? dn(w.plan) : endPlan - 5; if (b > a) { segs.push({ a, b, st, plan: true }); a = b; } }
  }
  const notes = [], add = (what, day, hit) => day != null && notes.push({ what, day, hit, w, state: hit != null ? (hit <= day ? "hit" : "late") : day < today ? "missed" : "next" });
  const inShop = segs.find((s) => !s.plan && ["shop", "stage"].includes(s.st))?.a ?? (done ? fin : null);
  if (k === "p" && !done && (w.n ?? 0) < 16 && endPlan != null) add("Start engineering", Math.max(start, endPlan - (pace?.whole ?? 14)));
  if (k === "p" && w.mat && !inShop) add("Material in", dn(w.mat));
  if (k === "p" && !done && !inShop && shopBy != null) add("Start building", shopBy);
  if (k === "i" && !done && w.plan && endPlan != null && dn(w.plan) < endPlan && (w.n ?? 0) < 23) add("Start install", dn(w.plan));
  add(k === "p" ? "Out the door" : k === "i" ? "Install finished" : "Drawings finished", endPlan, fin);
  return { w, k, done, segs, start, end: segs.at(-1).b, real, late: !done && endPlan != null && endPlan < today, endPlan, shopBy: inShop || done ? null : shopBy, notes, h: 15 + Math.min(17, 4 * Math.log2(1 + (w.qty ?? 0) / 4)) };
}
// A whole job as one river: as wide as the number of work orders running that day, colored by what most of them are doing.
function jobRiver(rs, j, today) {
  if (!rs.length) { const a = j.first_po ? dn(j.first_po) : dn(j.seen); return { segs: [{ a: Math.min(a, today), b: today + 1, st: "idle", h: 11, q: !j.first_po }], start: Math.min(a, today), end: today + 1, h: 11, q: !j.first_po }; }
  const all = rs.flatMap((r) => r.segs), cuts = [...new Set(all.flatMap((s) => [s.a, s.b]).concat(j.open ? [today + 1] : []))].sort((a, b) => a - b), segs = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const on = all.filter((s) => s.a <= cuts[i] && s.b > cuts[i]); const c = {}; on.forEach((s) => (c[s.st] = (c[s.st] ?? 0) + 1));
    const st = Object.entries(c).sort((x, y) => y[1] - x[1])[0]?.[0] ?? "idle", h = on.length ? 9 + 7 * Math.sqrt(on.length) : 7, plan = on.length > 0 && on.every((s) => s.plan), l = segs.at(-1);
    if (l && l.st === st && l.h === h && !!l.plan === plan) l.b = cuts[i + 1]; else segs.push({ a: cuts[i], b: cuts[i + 1], st, h, plan, n: on.length });
  }
  return { segs, start: segs[0].a, end: segs.at(-1).b, h: Math.max(...segs.map((s) => s.h)) };
}
// Sections that don't line up: something finishes after the next section needs it.
function clashes(x, pos, today) {
  const out = [], open = x.rs.filter((r) => !r.done && r.endPlan != null), d = open.filter((r) => r.k === "d"), p = open.filter((r) => r.k === "p"), ins = open.filter((r) => r.k === "i");
  const add = (day, text, r) => out.push({ day, text, r, j: x.j });
  for (const r of p) if (r.w.mat && r.shopBy != null && dn(r.w.mat) > r.shopBy && r.endPlan >= today) add(r.shopBy, `${woShort(r.w)}: material is due ${dFmt(dn(r.w.mat))}, but building needs to start ${dFmt(r.shopBy)}`, r);
  for (const i of ins) { const s = i.w.plan && dn(i.w.plan) <= i.endPlan ? dn(i.w.plan) : null; if (s != null && s >= today) for (const r of p) if (r.endPlan > s) add(s, `${woShort(i.w)} starts ${dFmt(s)}, but ${woShort(r.w)} isn't out until ${dFmt(r.endPlan)}`, i); }
  for (const r of d) for (const q of p) if (q.shopBy != null && q.endPlan >= today && r.endPlan > q.shopBy) add(q.shopBy, `${woShort(r.w)} isn't done until ${dFmt(r.endPlan)}, but ${woShort(q.w)} needs to start building ${dFmt(q.shopBy)}`, r);
  for (const o of pos ?? []) if (o.expected_at && !["received", "void", "cancelled", "draft"].includes(o.status)) { const e = dn(o.expected_at.slice(0, 10)), q = p.filter((r) => r.shopBy != null && r.endPlan >= today && r.shopBy < e).sort((a, b) => a.shopBy - b.shopBy)[0]; if (q) add(q.shopBy, `${o.po_number} from ${o.vendor} lands ${dFmt(e)}, but ${woShort(q.w)} needs to start building ${dFmt(q.shopBy)}`, q); }
  return out;
}
// What one section has on its plate from today on, across every job.
function sectionRiver(xs, st, today) {
  const all = xs.flatMap((x) => x.rs.filter((r) => !r.done).flatMap((r) => r.segs.filter((s) => s.st === st && s.b > today).map((s) => ({ a: Math.max(s.a, today), b: s.b })))), cuts = [...new Set(all.flatMap((s) => [s.a, s.b]))].sort((a, b) => a - b), segs = [];
  for (let i = 0; i < cuts.length - 1; i++) { const n = all.filter((s) => s.a <= cuts[i] && s.b > cuts[i]).length, l = segs.at(-1); if (l && l.n === n) l.b = cuts[i + 1]; else segs.push({ a: cuts[i], b: cuts[i + 1], n, st, h: n ? 9 + 7 * Math.sqrt(n) : 4, label: n ? String(n) : "", tip: `${ST[st][0]}: ${n} at once` }); }
  return segs;
}
const NS = "http://www.w3.org/2000/svg";
function sv(tag, at = {}, ...kids) { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(at)) { if (v == null) continue; if (k === "onclick") { n.addEventListener("click", v); n.style.cursor = "pointer"; } else if (k === "text") n.textContent = v; else n.setAttribute(k, v); } n.append(...kids.filter(Boolean)); return n; }
// The river itself: a ribbon that swells and narrows, filled with colored blocks and outlined in ink.
function ribbon(segs, y, X, o = {}) {
  const g = sv("g"), id = `rv${ribbon.n = (ribbon.n ?? 0) + 1}`, H = (s) => (s.h ?? o.h) / 2, x0 = X(segs[0].a), x1 = X(segs.at(-1).b), tip = Math.min(12, (x1 - x0) / 3);
  let top = `M${x0},${y} C${x0 + tip * .5},${y} ${x0 + tip * .5},${y - H(segs[0])} ${x0 + tip},${y - H(segs[0])}`, bot = "";
  segs.forEach((s, i) => { const n = segs[i + 1]; if (!n) return; const x = X(s.b), k = Math.max(1, Math.min(14, (X(s.b) - X(s.a)) / 2 - (i ? 0 : tip / 2), (X(n.b) - X(n.a)) / 2));
    top += ` L${x - k},${y - H(s)} C${x},${y - H(s)} ${x},${y - H(n)} ${x + k},${y - H(n)}`; bot = ` L${x + k},${y + H(n)} C${x},${y + H(n)} ${x},${y + H(s)} ${x - k},${y + H(s)}${bot}`; });
  const e = segs.at(-1), d = `${top} L${x1},${y - H(e)} L${x1},${y + H(e)}${bot} L${x0 + tip},${y + H(segs[0])} C${x0 + tip * .5},${y + H(segs[0])} ${x0 + tip * .5},${y} ${x0},${y} Z`;
  g.append(sv("clipPath", { id }, sv("path", { d })));
  const inn = sv("g", { "clip-path": `url(#${id})` });
  for (const s of segs) { const x = X(s.a), w = X(s.b) - x, hh = H(s) * 2 + 2, [nm, col] = s.color ? [s.name, s.color] : ST[s.st], t = s.label ?? nm;
    inn.append(sv("rect", { x, y: y - 40, width: w + .5, height: 80, fill: col, opacity: s.plan ? .38 : 1 }, sv("title", { text: `${s.tip ?? t}: ${dFmt(s.a)} to ${dFmt(s.b)}${s.plan ? " (planned)" : ""}` })));
    if (s.a !== segs[0].a) inn.append(sv("line", { x1: x, x2: x, y1: y - 40, y2: y + 40, stroke: "#2b2118", "stroke-width": .7, "stroke-dasharray": s.plan ? "2 2" : null }));
    if (t && hh > 13 && w > t.length * 5.5 + 10) inn.append(sv("text", { x: x + w / 2, y: y + 3.500, class: "ct", "text-anchor": "middle", text: t })); }
  g.append(inn, sv("path", { d, fill: "none", stroke: o.late ? "#a3161f" : "#2b2118", "stroke-width": o.late ? 2 : 1 }));
  if (o.done) g.append(sv("rect", { x: x1 - 2, y: y - H(e) - 3, width: 4, height: H(e) * 2 + 6, fill: "#2b2118" }));
  return g;
}
const NOTE = { hit: ["#2b2118", "#2b2118", "hit on time"], late: ["#2b2118", "#a3161f", "hit late"], missed: ["#a3161f", "#a3161f", "missed"], next: ["#fbf3dd", "#2b2118", "coming up"] };
function noteMark(n, x, y, on) { const [f, s, w] = NOTE[n.state]; return sv("g", { class: "note", onclick: on }, sv("rect", { x: x - 8, y: y - 22, width: 20, height: 28, fill: "transparent" }), sv("line", { x1: x + 4, x2: x + 4, y1: y - 1, y2: y - 18, stroke: s, "stroke-width": 1.4 }), sv("path", { d: `M${x + 4},${y - 18} q6,3 4,9`, fill: "none", stroke: s, "stroke-width": 1.4 }), sv("ellipse", { cx: x, cy: y, rx: 4.6, ry: 3.4, transform: `rotate(-20 ${x} ${y})`, fill: f, stroke: s, "stroke-width": 1.4 }), sv("title", { text: `${n.what} by ${dFmt(n.day)}: ${w}` })); }
const jobTitle = (j) => `${j.no.replace(/^P-/, "")} ${(j.name ?? "").trim()}`.trim();
const isRehau = (j) => /^rehau/i.test(j.customer ?? "") && /^Rehau-PO/i.test(j.name ?? "");

async function openChart(id = null, keep = false) {
  let d, page = null; try { [d, page] = await Promise.all([rpc("job_chart", { p_job: id, p_done: !id && chDone }), id ? rpc("job_page", { p_job: id }) : null]); } catch (e) { return toast(e.message); }
  if (!d.jobs.length) return toast("No jobs to show.");
  chJob = id; ch = { d, page, today: dn(d.today), flows: [] };
  if (page) { const run = page.tasks.filter((t) => t.workflow_id && !t.parent_id); ch.flows = await Promise.all(run.map((t) => rpc("workflow_run", { p_parent: t.id }).then((r) => ({ t, steps: r?.steps ?? [] })).catch(() => ({ t, steps: [] })))); if (chJob !== id) return; }
  if (!keep) { chPpd = null; chAt = null; $("chScroll").scrollTop = 0; }
  if (!$("chartDlg").open) $("chartDlg").showModal();
  drawChart();
}
function drawChart() {
  const { d, page, today } = ch, box = $("chScroll"), one = !!chJob, W = box.clientWidth || 900; hideInfo();
  const jobs = d.jobs.map((j) => { const rs = j.wos.map((w) => woRiver(w, today, d.pace?.[isRehau(j) ? "rehau" : "custom"])); return { j, rs, river: jobRiver(rs, j, today) }; });
  const J = one ? jobs[0] : null;
  $("chTitle").textContent = one ? jobTitle(J.j) : "Every job, through time"; show("chBack", one); show("chOpen", one); show("chDoneL", !one);
  $("chSub").textContent = one ? [J.j.customer?.split(" - ")[0], J.j.pm ? `PM ${J.j.pm}` : null, `${J.rs.filter((r) => !r.done).length} of ${J.rs.length} work orders still going`].filter(Boolean).join(" · ") : "Each river is a job. It gets wider when more work orders are running. Tap one to open it.";
  // Tasks as scrolls above the line (only the ones with a date; the rest are listed below)
  const tasks = one ? page.tasks.filter((t) => !t.workflow_id) : [], picks = tasks.filter((t) => t.status === "suggested"), shown = tasks.filter((t) => t.status !== "suggested" || chPicks);
  show("chPicksL", one && picks.length > 0); $("chPicksN").textContent = `Claude's picks (${picks.length})`;
  const scrolls = one ? [...shown.filter((t) => t.due_on).map((t) => ({ day: dn(t.due_on), text: t.title, col: ["done", "skipped"].includes(t.status) ? "#d9ceb0" : dn(t.due_on) < today ? "#d9534a" : "#f1d873", go: () => openTask(t.id), t })),
    ...page.pos.filter((p) => !["void", "cancelled", "draft"].includes(p.status)).map((p) => ({ day: dn((p.expected_at ?? p.created_at ?? d.today).slice(0, 10)), text: `${p.po_number} ${p.vendor}`, col: p.status === "received" ? "#d9ceb0" : p.expected_at && dn(p.expected_at.slice(0, 10)) < today ? "#d9534a" : "#a9c5a0",
      go: () => info(`${p.po_number} from ${p.vendor}`, `${p.status}${p.expected_at ? `, expected ${fmtDate(p.expected_at)}` : p.created_at ? `, made ${fmtDate(p.created_at.slice(0, 10))}` : ""}`) }))] : [];
  const flowSteps = ch.flows.flatMap((f) => f.steps.filter((s) => s.due_on));
  // How much time to show
  const ends = jobs.flatMap((x) => [x.river.end, ...x.rs.map((r) => r.endPlan ?? 0)]).concat(scrolls.map((s) => s.day), flowSteps.map((s) => dn(s.due_on)));
  const lo = Math.max(today - 400, Math.min(...jobs.map((x) => x.river.start), ...scrolls.map((s) => s.day), ...flowSteps.map((s) => dn(s.starts_on ?? s.due_on)))) - 5, hi = Math.min(today + (one ? 260 : 130), Math.max(today + 14, ...ends)) + 8;
  if (!chPpd) chPpd = one ? Math.max(W < 700 ? 6 : 5, Math.min(16, (W - 20) / (hi - lo))) : 7;
  const ppd = chPpd, X = (n) => 10 + (Math.max(lo, Math.min(hi, n)) - lo) * ppd, width = Math.max(W, X(hi) + 10);
  ribbon.n = 0;
  // Pack the scrolls into rows just above the line of time
  const rows = []; scrolls.sort((a, b) => a.day - b.day).forEach((s) => { s.short = s.text.length > 34 ? `${s.text.slice(0, 33)}…` : s.text; s.w = s.short.length * 5.7 + 22; s.x = Math.min(X(s.day), width - s.w - 12); let r = rows.findIndex((e) => e < s.x - 6); if (r < 0) { r = rows.length; rows.push(0); } rows[r] = s.x + s.w; s.r = r; });
  const upH = rows.length ? rows.length * 24 + 16 : 0, up = sv("svg", { width, height: upH, class: "ch-up" });
  for (const s of scrolls) { const y = upH - 16 - s.r * 24; up.append(sv("line", { x1: X(s.day), x2: X(s.day), y1: y, y2: upH, stroke: "#7b6a4c", "stroke-width": .7 }), sv("g", { onclick: s.go }, sv("rect", { x: s.x, y: y - 17, width: s.w, height: 18, rx: 3, fill: s.col, stroke: "#2b2118", "stroke-width": .8, "stroke-dasharray": s.t?.status === "suggested" ? "3 2" : null }), sv("circle", { cx: s.x + 1, cy: y - 8, r: 5, fill: s.col, stroke: "#2b2118", "stroke-width": .8 }), sv("text", { x: s.x + 11, y: y - 4, class: "ct l", text: s.short }), sv("title", { text: `${s.text}\n${dFmt(s.day)}` }))); }
  // The black line of time: a pillar for each month, ticks for weeks (days when zoomed in)
  const tl = sv("svg", { width, height: 46, class: "ch-time" }); tl.append(sv("rect", { x: 0, y: 34, width, height: 5, fill: "#1d1610" }));
  const grid = sv("g"), dayMode = ppd >= 14;
  for (let n = Math.ceil(lo); n <= hi; n++) { const D = dd(n), x = X(n), mon = D.getUTCDay() === 1;
    if (D.getUTCDate() === 1) { tl.append(sv("path", { d: `M${x - 5},34 L${x - 1.500},8 L${x + 1.500},8 L${x + 5},34 Z`, fill: "#1d1610" }), sv("text", { x: x + 7, y: 17, class: "cm", text: D.toLocaleDateString([], { month: "short", timeZone: "UTC" }).toUpperCase() + (D.getUTCMonth() === 0 || n < lo + 40 ? ` ${D.getUTCFullYear()}` : "") })); grid.append(sv("line", { x1: x, x2: x, y1: 0, y2: "100%", stroke: "#1d1610", "stroke-width": 1, opacity: .55 })); }
    else if (mon || dayMode) { grid.append(sv("line", { x1: x, x2: x, y1: 0, y2: "100%", stroke: "#b5463c", "stroke-width": .6, opacity: mon ? .45 : .18 })); }
    if ((mon && ppd >= 4) || dayMode) tl.append(sv("text", { x, y: 31, class: "cd", "text-anchor": "middle", text: D.getUTCDate() })); }
  const tx = X(today) + ppd / 2; tl.append(sv("rect", { x: tx - 24, y: 0, width: 48, height: 15, rx: 3, fill: "#a3161f" }), sv("text", { x: tx, y: 11, class: "cn", "text-anchor": "middle", text: "TODAY" }), sv("line", { x1: tx, x2: tx, y1: 15, y2: 46, stroke: "#a3161f", "stroke-width": 2 }));
  // Rivers
  const main = sv("g"), pipes = sv("g"), names = []; let y = 14;
  const name = (t, x0, x1, yy, on, cls = "") => { const n = sv("text", { x: x0, y: yy, class: `cr ${cls}`, text: t, onclick: on }); n.dataset.a = x0; n.dataset.b = Math.max(x0, x1 - t.length * 7.6); names.push(n); return n; };
  const drawNotes = (r, yy) => r.notes.filter((n) => n.day >= lo && n.day <= hi ).map((n) => noteMark(n, X(n.day), yy, (e) => { e.stopPropagation(); noteInfo(n); }));
  const allNotes = jobs.filter((x) => x.j.open).flatMap((x) => x.rs.filter((r) => !r.done).flatMap((r) => r.notes.map((n) => ({ ...n, j: x.j, go: () => one ? noteInfo(n) : openChart(x.j.id) }))));
  if (!one) {
    const secs = [["design", "DRAWINGS"], ["eng", "ENGINEERING"], ["shop", "THE SHOP"], ["install", "INSTALL"]].map(([st, t]) => [t, sectionRiver(jobs, st, today)]).filter(([, s]) => s.length);
    if (secs.length) { for (const [t, segs] of secs) { const h = Math.max(...segs.map((s) => s.h)), n = sv("text", { x: X(today) - 8, y: y + h / 2 + 4, class: "cr", "text-anchor": "end", text: t }); main.append(n, ribbon(segs, y + h / 2, X)); y += h + 6; } y += 14; }
    const big = jobs.filter((x) => !isRehau(x.j)).sort((a, b) => a.river.start - b.river.start), reh = jobs.filter((x) => isRehau(x.j)).sort((a, b) => a.river.start - b.river.start);
    for (const x of big) { const h = x.river.h, go = () => openChart(x.j.id); y += 15; main.append(name(jobTitle(x.j) + (x.river.q ? " ?" : ""), X(x.river.start) + 4, X(x.river.end), y - 3, go)); y += h / 2 + 2;
      const g = ribbon(x.river.segs, y, X, { late: x.rs.some((r) => r.late), done: !x.j.open }); g.addEventListener("click", go); g.style.cursor = "pointer"; main.append(g);
      for (const r of x.rs) if (!r.done) main.append(...drawNotes(r, y)); y += h / 2 + 7; }
    if (reh.length) { y += 24; main.append(name("REHAU ORDERS", X(Math.min(...reh.map((x) => x.river.start))), width, y - 6, null, "big")); const lanes = []; // one order after another, like rulers of the same land
      for (const x of reh) { let l = lanes.findIndex((e) => e <= x.river.start); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = x.river.end + Math.ceil(3 / ppd); const yy = y + 12 + l * 27, r = x.rs[0];
        const segs = (r?.segs ?? x.river.segs).map((s) => ({ ...s, h: 18 })); const longest = segs.reduce((a, b) => b.b - b.a > a.b - a.a ? b : a); longest.label = x.j.name.trim().replace(/^Rehau-PO\s*/i, "");
        const g = ribbon(segs, yy, X, { late: x.rs.some((q) => q.late), done: x.rs.every((q) => q.done) }); g.addEventListener("click", () => openChart(x.j.id)); g.style.cursor = "pointer"; main.append(g); if (r && !r.done) main.append(...drawNotes(r, yy)); }
      y += lanes.length * 27 + 8; }
  } else {
    const h = J.river.h; y += 18; main.append(name("THE WHOLE JOB", X(J.river.start) + 4, X(J.river.end), y - 3, null, "big")); y += h / 2 + 3; const ty = y; main.append(ribbon(J.river.segs, y, X, { late: J.rs.some((r) => r.late), done: !J.j.open })); y += h / 2 + 18;
    const list = [...J.rs].sort((a, b) => "dpi".indexOf(a.k) - "dpi".indexOf(b.k) || a.start - b.start), inst = []; const at = new Map();
    for (const r of list) { y += 14; r.y = y + r.h / 2 + 2; at.set(r, r.y); y += r.h + 8; if (r.k === "i") inst.push(r); }
    for (const r of list) { const x = X(r.start) + 1, col = ST[r.segs[0].st][1]; // branches off the job...
      for (const [c, w] of [["#2b2118", 7], [col, 5]]) pipes.append(sv("path", { d: `M${x - 9},${ty} L${x - 9},${r.y - 8} Q${x - 9},${r.y} ${x},${r.y}`, fill: "none", stroke: c, "stroke-width": w }));
      if (r.k === "p" && inst.length) { const i = inst.find((q) => q.end > r.end) ?? inst.at(-1), e = X(r.end) - 1, j = Math.max(e, X(i.start) + 8); // ...and flows into the install
        if (r.end <= i.end) for (const [c, w] of [["#2b2118", 5], [ST.stage[1], 3]]) pipes.append(sv("path", { d: `M${e},${r.y} L${j + 1},${r.y} Q${j + 6},${r.y} ${j + 6},${r.y + 6} L${j + 6},${i.y}`, fill: "none", stroke: c, "stroke-width": w, "stroke-dasharray": r.done ? null : "5 3" })); } }
    for (const r of list) { const go = () => woInfo(r), g = ribbon(r.segs, r.y, X, { h: r.h, late: r.late, done: r.done }); g.addEventListener("click", go); g.style.cursor = "pointer"; main.append(g, name(woShort(r.w), X(r.start) + 6, X(r.end), r.y - r.h / 2 - 4, go), ...drawNotes(r, r.y)); }
    if (!list.length) { main.append(sv("text", { x: X(J.river.start), y: y + 14, class: "ct l", text: "No work orders in Innergy yet, so there's nothing to branch off." })); y += 30; }
    for (const f of ch.flows) { y += 26; main.append(name(`THE STEPS: ${f.t.title}`, X(lo) + 4, width, y - 6, () => openFlow(f.t.id, f.t.title), "big")); const lanes = [], phases = [...new Set(f.steps.map((s) => s.phase))];
      for (const s of f.steps.filter((q) => q.due_on)) { const a = dn(s.starts_on ?? s.due_on), b = dn(s.due_on) + 1; let l = lanes.findIndex((e) => e <= a); if (l < 0) { l = lanes.length; lanes.push(0); } lanes[l] = b; const dn2 = ["done", "skipped"].includes(s.status);
        const g = ribbon([{ a, b, name: s.title, color: STEP_COLORS[phases.indexOf(s.phase) % 6], plan: !dn2 && s.status === "waiting", h: 20 }], y + 14 + l * 27, X, { late: !dn2 && b <= today, done: dn2 }); g.addEventListener("click", () => openTask(s.id)); g.style.cursor = "pointer"; main.append(g); }
      y += lanes.length * 27 + 10; }
  }
  const H = Math.max(y + 16, 160), body = sv("svg", { width, height: H, class: "ch-body" }, grid, pipes, main, sv("line", { x1: tx, x2: tx, y1: 0, y2: H, stroke: "#a3161f", "stroke-width": 2, "pointer-events": "none" }));
  fill(box, el("div", { className: "ch-sheet", style: `width:${width}px` }, ...(upH ? [up] : []), tl, body));
  box.scrollLeft = chAt != null ? X(chAt) - W / 2 : tx - W * (one ? .6 : .55);
  const slide = () => { const l = box.scrollLeft + 8; for (const n of names) n.setAttribute("x", Math.max(+n.dataset.a, Math.min(+n.dataset.b, l))); }; box.onscroll = slide; slide();
  ch.mid = () => lo + (box.scrollLeft + W / 2 - 10) / ppd;
  // The baton: what was missed, what's next
  const line = (n) => el("button", { className: `nrow ${n.state}`, onclick: n.go }, el("b", { textContent: dFmt(n.day) }), el("span", { textContent: `${n.what}: ${one ? woShort(n.w) : jobTitle(n.j)}` }), el("span", { className: "soft small", textContent: n.state === "missed" ? `${today - n.day} ${today - n.day === 1 ? "day" : "days"} late` : n.day === today ? "today" : `in ${n.day - today} ${n.day - today === 1 ? "day" : "days"}` }));
  const taskN = shown.filter((t) => t.due_on && !["done", "skipped"].includes(t.status)).map((t) => ({ what: "Task", day: dn(t.due_on), w: { name: t.title, no: "" }, state: dn(t.due_on) < today ? "missed" : "next", go: () => openTask(t.id) }));
  const passed = (n) => !["Out the door", "Install finished", "Drawings finished"].includes(n.what) && n.w.end && dn(n.w.end) < today; // if the whole order is late, one note says it
  const open = [...allNotes.filter((n) => n.state !== "hit" && n.state !== "late" && !passed(n)), ...taskN].sort((a, b) => a.day - b.day), miss = open.filter((n) => n.state === "missed").reverse(), next = open.filter((n) => n.state === "next");
  const col = (t, list, none) => el("div", {}, el("h3", { textContent: list.length ? `${t} (${list.length})` : t }), ...(list.length ? list.slice(0, 8).map(line) : [el("p", { className: "soft small", textContent: none })]), list.length > 8 ? el("button", { className: "link small", textContent: `Show ${list.length - 8} more`, onclick: (e) => e.target.replaceWith(...list.slice(8).map(line)) }) : null);
  const loose = shown.filter((t) => !t.due_on && !["done", "skipped"].includes(t.status));
  const bad = jobs.filter((x) => x.j.open).flatMap((x) => clashes(x, one ? page.pos : null, today)).sort((a, b) => a.day - b.day);
  const bads = el("div", {}, el("h3", { textContent: bad.length ? `Doesn't line up (${bad.length})` : "Doesn't line up" }), ...(bad.length ? bad.slice(0, 12).map((b) => el("button", { className: "nrow missed", onclick: () => one ? woInfo(b.r) : openChart(b.j.id) }, el("b", { textContent: dFmt(b.day) }), el("span", { textContent: one ? b.text : `${jobTitle(b.j)}: ${b.text}` }), el("span"))) : [el("p", { className: "soft small", textContent: miss.length ? "Nothing coming up clashes, but some dates were already missed." : "Every section lines up with the next one." })]));
  const P = d.pace, say = (p, n) => p?.whole ? `${n}: ${p.whole} days start to finish, ${p.shop} in the shop${p.shop_real ? "" : " as planned"}` : null;
  $("chPace").textContent = P ? `Start-by dates count back from the day it's due, using how long our work really takes. ${[say(P.rehau, "Rehau orders"), say(P.custom, "Everything else")].filter(Boolean).join(". ")}.` : "";
  fill($("chNotes"), bads, col("Next notes to hit", next, "Nothing with a date is coming up."), col("Missed, still open", miss, "None. Right on time."),
    one ? el("div", {}, el("h3", { textContent: `Tasks with no date yet (${loose.length})` }), ...(loose.length ? loose.slice(0, 8).map((t) => el("button", { className: "nrow", onclick: () => openTask(t.id) }, el("span", { textContent: t.title }), el("span", { className: "soft small", textContent: t.assignee ?? t.suggested ?? "nobody yet" }))) : [el("p", { className: "soft small", textContent: picks.length && !chPicks ? `Claude found ${picks.length} in emails and chats that nobody has approved yet. Turn on Claude's picks to see them.` : "None." })]), loose.length > 8 ? el("p", { className: "soft small", textContent: `And ${loose.length - 8} more on the job page.` }) : null,
      !ch.flows.length ? el("p", { className: "soft small", textContent: "No step-by-step workflow is running on this job. Start one from the job page and its steps show up as a river here." }) : null) : null);
}
const hideInfo = () => show("chInfo", false);
function info(title, text, btn) { fill($("chInfo"), el("div", { style: "flex:1" }, el("b", { textContent: title }), el("div", { className: "small", textContent: text })), btn, el("button", { className: "link", textContent: "✕", ariaLabel: "Close", onclick: hideInfo })); show("chInfo"); }
const noteInfo = (n) => info(`${n.what}: ${woShort(n.w)}`, `Due ${dFmt(n.day)}. ${n.state === "missed" ? `Missed: ${ch.today - n.day} days late and still open (${n.w.step}).` : n.state === "next" ? `Coming up in ${n.day - ch.today} days. ${n.w.step ? `Now at ${n.w.step}.` : ""}` : n.state === "hit" ? `Hit on time, ${dFmt(n.hit)}.` : `Hit ${n.hit - n.day} days late, ${dFmt(n.hit)}.`}`);
const woInfo = (r) => info(`${r.w.no} ${r.w.name ?? ""}`, [r.w.step, r.w.made ? `made ${fmtDate(r.w.made)}` : null, r.w.mat ? `material by ${fmtDate(r.w.mat)}` : null, r.w.end ? `due out ${fmtDate(r.w.end)}` : null, r.done ? `finished ${dFmt(r.end)}` : r.late ? `${ch.today - r.endPlan} days late` : null].filter(Boolean).join(" · "));
const chZoom = (f) => { chAt = ch.mid(); chPpd = Math.max(2, Math.min(40, chPpd * f)); drawChart(); };
$("chIn").onclick = () => chZoom(1.5); $("chOut").onclick = () => chZoom(1 / 1.5); $("chToday").onclick = () => { chAt = null; drawChart(); };
$("chBack").onclick = () => openChart(); $("chOpen").onclick = () => { const id = chJob; $("chartDlg").close(); openJob(id); }; $("chClose").onclick = () => $("chartDlg").close();
$("chPicks").onchange = (e) => { chPicks = e.target.checked; chAt = ch.mid(); drawChart(); }; $("chDone").onchange = (e) => { chDone = e.target.checked; openChart(null, true); };
$("jobsChart").onclick = () => openChart(); $("jChart").onclick = () => { $("jobDlg").close(); openChart(openJobId); };
$("taskDlg").addEventListener("close", () => { if ($("chartDlg").open && chJob) { chAt = ch.mid(); openChart(chJob, true); } });
{ let drag = null; const b = $("chScroll"); // drag it with the mouse like a paper scroll
  b.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0) drag = { x: e.clientX, y: e.clientY, l: b.scrollLeft, t: b.scrollTop, on: false }; });
  addEventListener("pointermove", (e) => { if (!drag) return; if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 5) drag.on = true; if (drag.on) { b.scrollLeft = drag.l - e.clientX + drag.x; b.scrollTop = drag.t - e.clientY + drag.y; } });
  addEventListener("pointerup", () => { if (drag?.on) addEventListener("click", (e) => { if (b.contains(e.target)) { e.stopPropagation(); e.preventDefault(); } }, { capture: true, once: true }); setTimeout(() => (drag = null)); });
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if ($("chartDlg").open) { chAt = ch.mid(); drawChart(); } }, 200); }); }

// ---------- Clock switch on every task: clocking into one clocks you out of the other ----------
function clockSwitch(t, big = false) {
  const on = state.clock?.task_id === t.id;
  return el("button", { className: `clock-sw${on ? " on" : ""}${big ? " big-sw" : ""}`, title: on ? "Tap to clock out" : "Tap to clock in (clocks you out of anything else)",
    onclick: (e) => { e.stopPropagation(); on ? clockTo(null, "end_of_day") : clockIn(t); } },
    el("span", { className: "knob" }),
    on ? (() => { const n = el("span", { className: "tick", textContent: "⏱ 0:00" }); n.dataset.since = t.my_since ?? state.clock?.started_at ?? new Date().toISOString(); return n; })() : el("span", { textContent: "Clock in" }),
    t.minutes_total ? el("span", { className: "soft small", textContent: `· ${hm(t.minutes_total)} total` }) : null);
}
// Live counters on clock buttons and the clock bar.
const dur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}` : `${m}:${String(x).padStart(2, "0")}`; };
setInterval(() => document.querySelectorAll(".tick[data-since]").forEach((n) => (n.textContent = `⏱ ${dur(Date.now() - new Date(n.dataset.since).getTime())}`)), 1000);
async function clockIn(t) {
  const was = state.clock?.task_id && state.clock.task_id !== t.id ? { id: state.clock.task_id, title: state.clock.title } : null;
  try {
    await rpc("task_clock", { p_task: t.id, p_why: "switched", p_detail: null, p_who: null });
    await refresh();
    toast(was ? `Clocked in: ${t.title}. Clocked out of ${was.title}.` : `Clocked in: ${t.title}.`,
      was ? { label: `Stuck on ${was.title.slice(0, 30)}?`, run: () => openTask(was.id) } : null);
  } catch (e) { toast(e.message); }
}

// ---------- Coming up: my workflow steps waiting on earlier steps ----------
async function loadComing() {
  let c = []; try { c = await rpc("tasks_coming"); } catch (_) {}
  show("comingH", c.length > 0);
  $("comingList").replaceChildren(...c.map((t) => el("div", { className: `card task c-${t.color}`, onclick: () => openTask(t.id) },
    el("div", { className: "body" }, el("div", { className: "title", textContent: t.title }),
      el("div", { className: "meta", textContent: [t.job_number, t.starts_on ? `starts about ${fmtDate(t.starts_on)}` : null, t.waiting_for ? `after: ${t.waiting_for}` : null].filter(Boolean).join(" · ") })))));
}

// ---------- Workflows (Lead tab) ----------
let wfs = [], wfEdit = null;
async function loadWorkflows() {
  try { wfs = await rpc("workflows_list"); } catch (e) { $("wfList").textContent = e.message; return; }
  $("wfList").replaceChildren(...(wfs.length ? wfs.map((w) => el("div", { className: "card task" },
    el("div", { className: "body", onclick: () => openWf(w) },
      el("div", { className: "title" }, el("span", { className: `pill ${w.status === "approved" ? "ok" : "claude"}`, textContent: w.status === "approved" ? (w.auto_start ? "approved · starts itself" : "approved") : "draft" }),
        w.claude ? el("span", { className: "pill claude", textContent: "Claude" }) : null, ` ${w.name}`),
      el("div", { className: "meta", textContent: `${w.steps.length} steps · ${w.steps.reduce((a, s) => a + s.days, 0)} work days if done one after another · used on ${w.used} job(s)` }),
      el("div", { className: "meta", textContent: w.steps.map((s) => s.title).join(" → ").slice(0, 220) })))) : [el("p", { className: "soft", textContent: "No workflows yet." })]));
}
const WHO = [["pm", "Job's PM"], ["buyer", "Buyer"], ["lead", "A lead"], ["office", "Office"], ["accounting", "Accounting"], ["floor", "Shop floor"], ["operations", "Operations"]];
function wfRow(s = {}) {
  const who = el("select", { className: "w-who" }, ...WHO.map(([v, n]) => el("option", { value: v, textContent: n })));
  if (s.who && !WHO.some(([v]) => v === s.who)) who.append(el("option", { value: s.who, textContent: s.who }));
  who.value = s.who ?? "lead";
  const row = el("div", { className: "wf-row", draggable: true },
    el("span", { className: "grip", textContent: "⋮⋮" }),
    el("input", { className: "w-title", value: s.title ?? "", placeholder: "What to do" }),
    who,
    el("input", { className: "w-days", type: "number", min: 0, value: s.days ?? 1, title: "Usual working days" }),
    el("input", { className: "w-after", value: (s.depends_on ?? []).join(", "), placeholder: "after (keys)", title: "Keys of steps that must be done first" }),
    el("input", { className: "w-ig", value: s.innergy_step_no ?? "", placeholder: "Innergy #", title: "Innergy step that means it's done" }),
    el("input", { className: "w-key", value: s.key ?? "", placeholder: "key", title: "Short id other steps use to wait on this one" }),
    el("span", { className: "soft small", textContent: s.learned_days != null ? `really ${s.learned_days}d` : "" }),
    el("button", { className: "link", textContent: "✕", onclick: () => row.remove() }));
  row.dataset.details = s.details ?? ""; row.dataset.phase = s.phase ?? ""; row.dataset.sop = s.sop_id ?? "";
  return row;
}
function openWf(w = null) {
  wfEdit = w;
  $("wfTitle").textContent = w ? w.name : "New workflow";
  $("wfName").value = w?.name ?? ""; $("wfDesc").value = w?.description ?? ""; $("wfApplies").value = w?.applies_to ?? "job";
  $("wfType").value = w?.match?.wo_type ?? ""; $("wfCust").value = w?.match?.customer_like ?? "";
  $("wfSteps").replaceChildren(...(w?.steps ?? []).map(wfRow));
  $("wfAuto").checked = !!w?.auto_start; $("wfAuto").disabled = w?.status !== "approved";
  $("wfApprove").hidden = !w || w.status === "approved";
  $("wfSaid").value = ""; $("wfMsg").textContent = w ? (w.approved_by ? `Approved by ${w.approved_by}.` : "Draft: review it, then approve.") : "Type the steps, or tell Claude what kind of work it is.";
  wfDragSort();
  if (!$("wfDlg").open) $("wfDlg").showModal();
}
function wfDragSort() {
  let drag = null; const list = $("wfSteps");
  list.querySelectorAll(".wf-row").forEach((r) => {
    r.ondragstart = () => { drag = r; }; r.ondragend = () => { drag = null; };
    r.ondragover = (e) => { e.preventDefault(); if (drag && drag !== r) { const b = r.getBoundingClientRect(); list.insertBefore(drag, e.clientY < b.top + b.height / 2 ? r : r.nextSibling); } };
  });
}
function wfCollect() {
  const steps = [...$("wfSteps").querySelectorAll(".wf-row")].map((r, i) => {
    const q = (c) => r.querySelector(c).value.trim();
    const title = q(".w-title"); if (!title) return null;
    return { key: q(".w-key") || title.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 24) || `s${i + 1}`, title, who: q(".w-who"), days: Number(q(".w-days") || 1),
      depends_on: q(".w-after").split(/[,\s]+/).filter(Boolean), innergy_step_no: q(".w-ig") || null, details: r.dataset.details, phase: r.dataset.phase, sop_id: r.dataset.sop || null };
  }).filter(Boolean);
  const match = {}; if ($("wfType").value.trim()) match.wo_type = $("wfType").value.trim(); if ($("wfCust").value.trim()) match.customer_like = $("wfCust").value.trim();
  return { id: wfEdit?.id ?? null, name: $("wfName").value.trim(), description: $("wfDesc").value.trim(), applies_to: $("wfApplies").value, match, steps };
}
async function wfReload(id) { await loadWorkflows(); const w = wfs.find((x) => x.id === id); if (w) openWf(w); }
$("wfNew").onclick = () => openWf(null);
$("wfAdd").onclick = () => { $("wfSteps").append(wfRow()); wfDragSort(); };
$("wfClose").onclick = () => $("wfDlg").close();
$("wfSave").onclick = async () => {
  try { const id = await rpc("workflow_save", { p: wfCollect() }); toast("Saved."); await wfReload(id); } catch (e) { $("wfMsg").textContent = e.message; }
};
$("wfApprove").onclick = async () => {
  try { const id = await rpc("workflow_save", { p: wfCollect() }); await rpc("workflow_status", { p_workflow: id, p_status: "approved", p_auto: null }); toast("Approved. Leads can now start it on jobs."); await wfReload(id); }
  catch (e) { $("wfMsg").textContent = e.message; }
};
$("wfAuto").onchange = async (e) => {
  try { await rpc("workflow_status", { p_workflow: wfEdit.id, p_status: null, p_auto: e.target.checked });
    toast(e.target.checked ? "On: new Innergy work orders that match will start this workflow by themselves." : "Off: leads start it by hand."); await loadWorkflows(); }
  catch (er) { toast(er.message); e.target.checked = !e.target.checked; }
};
$("wfRetire").onclick = async () => {
  if (!wfEdit) return $("wfDlg").close();
  try { await rpc("workflow_status", { p_workflow: wfEdit.id, p_status: "retired", p_auto: false }); $("wfDlg").close(); toast("Retired. Jobs already using it keep their tasks."); loadWorkflows(); } catch (e) { toast(e.message); }
};
$("wfClaude").onclick = async () => {
  const said = $("wfSaid").value.trim();
  if (!said) { $("wfMsg").textContent = wfEdit ? "Say what to change." : "Say what kind of work this is, start to finish."; return; }
  $("wfClaude").disabled = true; $("wfMsg").textContent = "Claude is writing the steps…";
  try {
    const { data, error } = await sb.functions.invoke("workflow-draft", { body: { said, workflow_id: wfEdit?.id ?? null } });
    if (error || data?.error) throw new Error(data?.error ?? error.message);
    await wfReload(data.workflow_id); $("wfMsg").textContent = `Claude: ${data.notes} Review it, then approve.`;
  } catch (e) { $("wfMsg").textContent = e.message; }
  $("wfClaude").disabled = false;
};
// Voice for the workflow box.
let wfMicOn = null;
$("wfMic").onclick = () => {
  if (!SR) { $("wfMsg").textContent = "Voice needs Chrome or Edge."; return; }
  if (wfMicOn) { wfMicOn.stop(); return; }
  const box = $("wfSaid"), start = box.value.trim() ? box.value.trim() + " " : "";
  wfMicOn = new SR(); wfMicOn.lang = "en-US"; wfMicOn.continuous = true; wfMicOn.interimResults = true;
  wfMicOn.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; box.value = start + t; };
  wfMicOn.onend = () => { wfMicOn = null; $("wfMic").classList.remove("live"); $("wfMic").textContent = "🎤 Talk"; };
  wfMicOn.start(); $("wfMic").classList.add("live"); $("wfMic").textContent = "⏹ Stop";
};

// ---------- Start a workflow on a job; timeline and map ----------
async function jobFlows(j, tasks) {
  const running = tasks.filter((t) => t.workflow_id && !t.parent_id);
  if (!wfs.length) { try { wfs = await rpc("workflows_list"); } catch (_) {} }
  const ok = wfs.filter((w) => w.status === "approved" || state.me.can_assign);
  const pick = el("select", { style: "width:auto" }, el("option", { value: "", textContent: "Start a workflow…" }),
    ...ok.map((w) => el("option", { value: w.id, textContent: `${w.name}${w.status !== "approved" ? " (draft)" : ""}` })));
  const fin = el("input", { type: "date", style: "width:auto", value: j.next_end ?? "", title: "Finish by (blank = as soon as it can)" });
  $("jFlow").replaceChildren(...running.map((t) => el("div", { className: "row" },
      el("button", { className: "chip", textContent: `🗺 ${t.title.replace(`${j.job_number} `, "")} · ${t.progress?.pct ?? 0}%`, onclick: () => openFlow(t.id, t.title) }))),
    state.me.can_assign && ok.length ? el("div", { className: "row" }, pick, el("span", { className: "soft small", textContent: "finish by" }), fin,
      el("button", { className: "btn ghost", textContent: "Start", onclick: async () => {
        if (!pick.value) return toast("Pick a workflow.");
        try { const p = await rpc("workflow_start", { p_workflow: pick.value, p_job: j.id, p_finish: fin.value || null, p_wo: null });
          toast("Started. Each step is on its owner's list; later steps wake up as earlier ones finish."); await openJob(j.id, true); refresh(); openFlow(p, ""); }
        catch (e) { toast(e.message); } } })) : null);
}
let flowCtx = null;
async function openFlow(parent, title) {
  let d; try { d = await rpc("workflow_run", { p_parent: parent }); } catch (e) { return toast(e.message); }
  flowCtx = { parent, steps: d?.steps ?? [] };
  $("flowTitle").textContent = title || "Workflow";
  drawFlow();
  if (!$("flowDlg").open) $("flowDlg").showModal();
}
function drawFlow() {
  const steps = flowCtx.steps, view = $("flowView").value;
  if (!steps.length) return $("flowBody").replaceChildren(el("p", { className: "soft", textContent: "No steps." }));
  const byId = Object.fromEntries(steps.map((s) => [s.id, s]));
  const after = (s) => (s.depends_on ?? []).map((id) => byId[id]?.title).filter(Boolean).join(", ");
  if (view === "map") {
    const phases = [...new Set(steps.map((s) => s.phase || "Other"))];
    return $("flowBody").replaceChildren(el("div", { className: "flowmap" }, ...phases.map((ph) => el("div", { className: "phase" },
      el("div", { className: "phase-h", textContent: ph }),
      ...steps.filter((s) => (s.phase || "Other") === ph).map((s) => el("div", { className: `node c-${s.color}`, onclick: () => openTask(s.id) },
        el("b", { textContent: s.title }), el("div", { className: "soft small", textContent: [s.assignee, STATUS[s.status] ?? s.status, s.due_on ? `by ${fmtDate(s.due_on)}` : null].filter(Boolean).join(" · ") }),
        after(s) ? el("div", { className: "small after", textContent: `⬑ after ${after(s)}` }) : null))))));
  }
  const ds = steps.flatMap((s) => [s.starts_on, s.due_on]).filter(Boolean).map((x) => new Date(x + "T12:00").getTime());
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const lo = Math.min(...ds, today.getTime()), hi = Math.max(...ds, today.getTime()) + 864e5, span = hi - lo;
  const pct = (d) => ((new Date(d + "T12:00").getTime() - lo) / span) * 100;
  $("flowBody").replaceChildren(el("div", { className: "gantt" },
    el("div", { className: "g-today", style: `left:calc(220px + (100% - 220px) * ${((today.getTime() - lo) / span).toFixed(4)})`, title: "Today" }),
    ...steps.map((s) => el("div", { className: "g-row", onclick: () => openTask(s.id) },
      el("div", { className: "g-name", title: after(s) ? `after ${after(s)}` : "" }, el("span", { className: ["done", "skipped"].includes(s.status) ? "struck" : "", textContent: s.title }),
        el("div", { className: "soft small", textContent: [s.assignee, STATUS[s.status] ?? s.status].filter(Boolean).join(" · ") })),
      el("div", { className: "g-track" }, s.starts_on || s.due_on ? el("div", { className: `g-bar c-${s.color}`,
        style: `left:${pct(s.starts_on ?? s.due_on)}%;width:max(6px, ${pct(s.due_on ?? s.starts_on) - pct(s.starts_on ?? s.due_on) + (864e5 / span) * 100}%)`,
        title: `${fmtDate(s.starts_on)} → ${fmtDate(s.due_on)}` }) : null)))));
}
$("flowView").onchange = drawFlow;
$("flowClose").onclick = () => $("flowDlg").close();

// ---------- Quick task: make my own and clock in, one tap ----------
async function loadQuick() {
  let q; try { q = await rpc("tasks_quick"); } catch (_) { return; }
  const paper = (t) => !/\.(pdf|jpe?g|png)$/i.test(t); q.mine = (q.mine ?? []).filter(paper); q.all = (q.all ?? []).filter(paper); // scanned papers are not work you clock in on
  const all = [...new Set([...q.mine, ...q.all])];
  $("quickOpts").replaceChildren(...all.map((t) => el("option", { value: t })));
  $("quickChips").replaceChildren(...[...new Set([...(q.mine ?? []).slice(0, 3), ...(q.all ?? [])])].slice(0, 8).map((t) =>
    el("button", { className: `chip${state.clock?.title === t ? " clk-on" : ""}`, textContent: state.clock?.title === t ? `✓ ${t}` : t, title: state.clock?.title === t ? "You're clocked in on this" : "", onclick: () => state.clock?.title === t ? toast(`You're already clocked in on ${t}.`) : quickGo(t) })));
  const on = !!state.clock; $("quickGo").classList.toggle("clk-on", on && !$("quickTitle").value.trim()); $("quickGo").textContent = on && !$("quickTitle").value.trim() ? "✓ Clocked in" : "▶ Clock in";
}
async function quickGo(title) {
  title = (title ?? $("quickTitle").value).trim();
  if (!title) { $("quickTitle").focus(); return toast("Type or pick what you're working on."); }
  const was = state.clock?.title;
  try { await rpc("task_quick_start", { p_title: title, p_job_number: $("quickJob").value.trim() || null });
    $("quickTitle").value = ""; $("quickJob").value = ""; await refresh();
    toast(was && was !== title ? `Clocked in: ${title}. Clocked out of ${was}.` : `Clocked in: ${title}.`); }
  catch (e) { toast(e.message); }
}
$("quickGo").onclick = () => quickGo();
$("quickTitle").addEventListener("input", () => { const on = !!state.clock && !$("quickTitle").value.trim(); $("quickGo").classList.toggle("clk-on", on); $("quickGo").textContent = on ? "✓ Clocked in" : "▶ Clock in"; });
$("quickTitle").onkeydown = (e) => { if (e.key === "Enter") quickGo(); };

// ---------- Scroll task to task ----------
let navIds = [];
function navFrom(node) { const list = node.closest("#myList, #allList, #jTasks, #needs, #comingList, #slipList, #suggestList, section, dialog"); navIds = list ? [...list.querySelectorAll(".task[data-id]")].map((x) => x.dataset.id) : []; }
function navShow(id) {
  const i = navIds.indexOf(id);
  $("pPrev").disabled = i <= 0; $("pNext").disabled = i < 0 || i >= navIds.length - 1;
  $("pNavPos").textContent = i >= 0 ? `${i + 1} of ${navIds.length}` : "";
}
function navGo(step) { const i = navIds.indexOf(openId); if (i >= 0 && navIds[i + step]) openTask(navIds[i + step]); }
$("pPrev").onclick = () => navGo(-1); $("pNext").onclick = () => navGo(1);
document.addEventListener("keydown", (e) => {
  if (!$("taskDlg").open || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  if (e.key === "ArrowLeft") navGo(-1); if (e.key === "ArrowRight") navGo(1);
});
function mailNode(m) {
  const out = m.dir === "out";
  return el("div", { className: `msg mail${out ? " me" : ""}` },
    el("div", { className: "who", textContent: `${out ? "✉️ Sent" : "📧 Email"} · ${m.who ?? m.from_addr ?? ""} · ${when(m.at)}${m.to ? ` · to ${String(m.to).slice(0, 80)}` : ""}` }),
    el("b", { textContent: m.subject ?? "" }),
    m.summary ? el("div", { className: "soft small", textContent: m.summary }) : null,
    el("details", {}, el("summary", { className: "small", textContent: "Show the whole email" }), el("div", { className: "pre small", textContent: m.body ?? "" }),
      m.attachments ? el("div", { className: "soft small", textContent: `📎 ${m.attachments}` }) : null));
}


// ---------- Money (owners / accounting) ----------
const pctTxt = (n) => n == null ? "–" : `${Number(n).toFixed(0)}%`;
function moneyPanel(m) {
  const row = (k, v, cls = "", tip = "") => el("div", { className: `mrow ${cls}`, title: tip }, el("span", { textContent: k }), el("b", { textContent: v }));
  const mat = Math.max(m.innergy_actual_cost ?? 0, m.reid_buy ?? 0);
  return el("div", { className: "card money" },
    el("div", { className: "mgrid" },
      row("Contract", money(m.contract)), row("Billed", money(m.billed)), row("Paid", money(m.paid)),
      row("Still owed", money(m.owed), m.overdue > 0 ? "neg" : "", m.overdue > 0 ? `${money(m.overdue)} past due` : ""),
      row("Left to bill", money(m.left_to_bill)),
      row("Materials & other", money(mat), "", m.innergy_actual_cost >= (m.reid_buy ?? 0) ? "Innergy actual cost" : "Reid Buy purchases (Innergy has none yet)"),
      row("Labor", money(m.labor), "", "Clocked time × each person's pay rate"),
      row("Overhead", m.overhead_rate == null ? "rate not set" : money(m.overhead), "", m.overhead_rate != null ? `$${m.overhead_rate}/shop hour` : ""),
      row("Cost so far", money(m.cost_so_far)), row("Projected cost", money(m.projected_cost)),
      row("Projected profit", m.profit == null ? "no contract" : `${money(m.profit)} · ${pctTxt(m.margin_pct)}`, m.profit < 0 ? "neg" : m.profit != null ? "pos" : "")),
    (m.qb_invoices ?? []).length ? el("details", {}, el("summary", { className: "small", textContent: `${m.qb_invoices.length} QuickBooks invoice(s)` }),
      ...m.qb_invoices.map((i) => el("div", { className: "small", textContent: `${i.number} · ${fmtDate(i.date)} · ${money(i.total)}${i.open > 0 ? ` · ${money(i.open)} open, due ${fmtDate(i.due)}` : " · paid"}` }))) : null,
    el("div", { className: "soft small", textContent: [
      m.minutes_no_rate ? `${hm(m.minutes_no_rate)} clocked by people with no pay rate yet, so labor is low.` : null,
      m.overhead_rate == null ? "Overhead isn't counted until the rate is set on the Money tab." : null,
      m.qb_as_of ? `QuickBooks balances as of ${when(m.qb_as_of)}.` : null,
      m.synced_at ? `Innergy as of ${when(m.synced_at)}.` : null].filter(Boolean).join(" ") }));
}
let moneyData = null, moneySort = "margin";
async function loadMoney() {
  try { moneyData = await rpc("money_board", { p_all: false }); } catch (e) { $("moneyJobs").textContent = e.message; return; }
  const t = moneyData.totals ?? {}, oh = moneyData.overhead ?? {};
  const tile = (k, v, cls = "") => el("div", { className: `card tile ${cls}` }, el("div", { className: "soft small", textContent: k }), el("div", { className: "big-n", textContent: v }));
  $("moneyTiles").replaceChildren(tile("Contracts (open jobs)", money(t.contract)), tile("Billed", money(t.billed)), tile("Still owed", money(t.owed), t.overdue > 0 ? "warn" : ""),
    tile("Left to bill", money(t.left_to_bill)), tile("Projected profit", money(t.profit), t.profit < 0 ? "neg" : "pos"), tile("Jobs losing money", String(t.losing ?? 0), t.losing ? "neg" : ""));
  $("moneyWarn").replaceChildren(...[
    moneyData.rates_set < moneyData.people ? el("div", { className: "card askme", textContent: `Pay rates are set for ${moneyData.rates_set} of ${moneyData.people} people. Labor is only counted for people with a rate. Set them below.` }) : null,
    oh.per_shop_hour == null ? el("div", { className: "card askme", textContent: "Overhead per shop hour isn't set, so profit leaves out rent, power, machines and office. Set it below." }) : null,
    el("div", { className: "soft small", textContent: "Profit is still high until pay rates, overhead and clocked time are in. Materials come from Innergy's actual cost (or Reid Buy purchases when Innergy has none)." })].filter(Boolean));
  drawMoneyJobs();
  // Overhead
  $("ohMonthly").value = oh.monthly ?? ""; $("ohHours").value = oh.hours ?? ""; $("ohRate").value = oh.per_shop_hour ?? "";
  $("ohNote").textContent = oh.set_by ? `Set by ${oh.set_by} ${when(oh.set_at)}.` : "Not set yet.";
  // Rates
  let rates = []; try { rates = await rpc("money_rates"); } catch (_) {}
  $("rateList").replaceChildren(...rates.map((p) => el("div", { className: "rate-row" }, el("span", { textContent: p.name }), el("span", { className: "soft small", textContent: `${p.role ?? ""} · ${p.hours_30d} h last 30 days` }),
    el("input", { type: "number", min: 0, step: "0.01", value: p.hourly ?? "", placeholder: "$/hr", onchange: async (e) => {
      try { await rpc("person_rate_set", { p_person: p.id, p_hourly: e.target.value === "" ? null : Number(e.target.value) }); toast(`Saved ${p.name}.`); } catch (er) { toast(er.message); } } }))));
}
function drawMoneyJobs() {
  const q = $("moneyFind").value.trim().toLowerCase();
  let jobs = (moneyData?.jobs ?? []).filter((j) => !q || [j.job_number, j.name, j.customer, j.pm].join(" ").toLowerCase().includes(q));
  const key = { margin: (j) => j.money.margin_pct ?? 999, owed: (j) => -(j.money.owed ?? 0), contract: (j) => -(j.money.contract ?? 0), unbilled: (j) => -(j.money.left_to_bill ?? 0) }[moneySort];
  jobs = [...jobs].sort((a, b) => key(a) - key(b));
  const th = (k, label) => el("th", { className: moneySort === k ? "on" : "", textContent: label, onclick: k ? () => { moneySort = k; drawMoneyJobs(); } : null });
  $("moneyJobs").replaceChildren(el("table", { className: "mtable" },
    el("thead", {}, el("tr", {}, th(null, "Job"), th("contract", "Contract"), th(null, "Billed"), th("owed", "Owed"), th("unbilled", "Left to bill"), th(null, "Cost so far"), th(null, "Projected cost"), th("margin", "Profit"))),
    el("tbody", {}, ...jobs.map((j) => { const m = j.money; return el("tr", { onclick: () => openJob(j.id) },
      el("td", {}, el("b", { textContent: j.job_number }), ` ${j.name ?? ""}`, el("div", { className: "soft small", textContent: [j.customer, j.pm].filter(Boolean).join(" · ") })),
      el("td", { textContent: money(m.contract) }), el("td", { textContent: money(m.billed) }),
      el("td", { className: m.overdue > 0 ? "neg" : "", textContent: m.owed ? money(m.owed) : "–", title: m.overdue > 0 ? `${money(m.overdue)} past due` : "" }),
      el("td", { textContent: money(m.left_to_bill) }), el("td", { textContent: money(m.cost_so_far) }), el("td", { textContent: money(m.projected_cost) }),
      el("td", { className: m.profit < 0 ? "neg" : "pos", textContent: m.profit == null ? "–" : `${money(m.profit)} · ${pctTxt(m.margin_pct)}` })); }))));
}
$("moneyFind").oninput = drawMoneyJobs;
$("ohMonthly").oninput = $("ohHours").oninput = () => { const m = Number($("ohMonthly").value), h = Number($("ohHours").value); if (m && h) $("ohRate").value = (m / h).toFixed(2); };
$("ohSave").onclick = async () => {
  try { const v = await rpc("overhead_set", { p_per_hour: $("ohRate").value === "" ? null : Number($("ohRate").value),
      p_monthly: $("ohMonthly").value === "" ? null : Number($("ohMonthly").value), p_hours: $("ohHours").value === "" ? null : Number($("ohHours").value) });
    toast(`Overhead set to $${v}/shop hour.`); loadMoney(); } catch (e) { toast(e.message); }
};


// ---------- Buying: Reid Buy's orders and shopping lists (Tyler 12/27). Read only; the database only gives these to buyers. ----------
let buyPOs = [], buyShow = "open";
const BUY_STATUS = { draft: "not ordered yet", approved: "not ordered yet", ordered: "on order", partially_received: "part here", received: "received", cancelled: "cancelled" };
const buyOpenPO = (p) => !["received", "cancelled"].includes(p.status);
const buyLate = (p) => ["ordered", "partially_received"].includes(p.status) && p.expected_at && p.expected_at.slice(0, 10) < ymd(new Date());
const buyWho = (p) => state.people.find((x) => x.id === p.buyer_id)?.name ?? "";
const money2 = (n) => n == null ? "–" : `$${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const sumTotal = (a) => a.reduce((s, p) => s + Number(p.total ?? 0), 0);
async function loadBuying() {
  const { data, error } = await sb.from("reid_buy_recent").select("*").order("issued_at", { ascending: false }).limit(500);
  if (error) throw new Error(error.message);
  buyPOs = data ?? [];
  const open = buyPOs.filter(buyOpenPO), late = open.filter(buyLate), month = Date.now() - 30 * 864e5;
  const spent = buyPOs.filter((p) => p.ordered_at && p.status !== "cancelled" && Date.parse(p.ordered_at) > month);
  const tile = (k, v, cls = "") => el("div", { className: `card tile ${cls}` }, el("div", { className: "soft small", textContent: k }), el("div", { className: "big-n", textContent: v }));
  $("buyTiles").replaceChildren(tile("Not here yet", String(open.length)), tile("Worth", money(sumTotal(open))),
    tile("Past the expected date", String(late.length), late.length ? "warn" : ""), tile("Ordered, last 30 days", money(sumTotal(spent))));
  drawBuying(); loadBuyLists(); mats().then((m) => { m.buying().catch(() => {}); extra().then((x) => { x.onAsk(() => m.buying()); return x.buying(); }).catch(() => {}); }).catch(() => {});
}
const cell = (k, v, cls = "") => { const c = el("td", { className: cls, textContent: v }); c.dataset.k = k; return c; };
function drawBuying() {
  const q = $("buyFind").value.trim().toLowerCase();
  const sets = { open: ["Not here yet", buyOpenPO], late: ["Late", buyLate], received: ["Received", (p) => p.status === "received"], all: ["All", () => true] };
  $("buyFilter").replaceChildren(...Object.entries(sets).map(([k, [label, f]]) => el("button", { className: "chip", textContent: `${label} (${buyPOs.filter(f).length})`,
    style: buyShow === k ? "border-color:var(--blue);font-weight:600" : "", onclick: () => { buyShow = k; drawBuying(); } })));
  const rows = buyPOs.filter(sets[buyShow][1]).filter((p) => !q || [p.po_number, p.vendor, p.job_number, p.purpose, p.vendor_order_number, buyWho(p)].join(" ").toLowerCase().includes(q));
  if (!rows.length) { $("buyRows").replaceChildren(el("p", { className: "soft", textContent: "No orders here." })); return; }
  $("buyRows").replaceChildren(el("table", { className: "mtable stack" },
    el("thead", {}, el("tr", {}, ...["Order", "Job", "Total", "Ordered", "Expected", "Status"].map((t) => el("th", { textContent: t })))),
    el("tbody", {}, ...rows.map((p) => el("tr", { onclick: () => openPO(p) },
      el("td", {}, el("b", { textContent: p.po_number }), ` ${p.vendor ?? ""}`, el("div", { className: "soft small", textContent: [buyWho(p), `${p.line_count} item${p.line_count === 1 ? "" : "s"}`].filter(Boolean).join(" · ") })),
      cell("Job", p.job_number ?? "–"), cell("Total", money2(p.total)), cell("Ordered", fmtDate(p.ordered_at) || "–"),
      cell("Expected", fmtDate(p.expected_at) || "–", buyLate(p) ? "neg" : ""),
      cell("Status", buyLate(p) ? `${BUY_STATUS[p.status]}, late` : BUY_STATUS[p.status] ?? p.status))))));
}
async function openPO(p) {
  $("poTitle").textContent = `${p.po_number} · ${p.vendor ?? ""}`;
  $("poBody").replaceChildren(el("p", { className: "soft", textContent: "Loading…" }));
  $("poDlg").dataset.po = p.po_number ?? "";
  if (!$("poDlg").open) $("poDlg").showModal();
  try {
    const [l, r] = await Promise.all([
      sb.from("po_lines").select("id,line_no,description,vendor_part_number,qty,unit,line_total,product_url").eq("purchase_order_id", p.id).eq("cancelled", false).order("line_no"),
      sb.from("po_line_status").select("po_line_id,qty_received").eq("purchase_order_id", p.id)]);
    if (l.error) throw new Error(l.error.message);
    const got = Object.fromEntries((r.data ?? []).map((x) => [x.po_line_id, Number(x.qty_received ?? 0)]));
    const facts = [["Status", buyLate(p) ? `${BUY_STATUS[p.status]}, late` : BUY_STATUS[p.status] ?? p.status], ["Job", p.job_number], ["Bought by", buyWho(p)], ["Ordered", fmtDate(p.ordered_at)],
      ["Expected", fmtDate(p.expected_at)], ["Vendor's order #", p.vendor_order_number], ["Tax", money2(p.tax)], ["Shipping", money2(p.shipping)], ["Total", money2(p.total)]].filter(([, v]) => v);
    fill($("poBody"), el("p", {}, ...facts.flatMap(([k, v]) => [el("span", { className: "soft", textContent: `${k}: ` }), el("b", { textContent: v }), el("br")])),
      p.notes ? el("p", { className: "soft small pre", textContent: p.notes }) : null,
      ...(l.data ?? []).map((x) => el("div", { className: "card" },
        /^https:\/\//i.test(x.product_url ?? "") ? el("a", { href: x.product_url, target: "_blank", rel: "noopener noreferrer", textContent: x.description }) : el("b", { textContent: x.description }),
        el("div", { className: "soft small", textContent: [`${Number(x.qty)} ${x.unit ?? ""}`.trim(), x.vendor_part_number, money2(x.line_total), got[x.id] ? `${got[x.id]} received` : null].filter(Boolean).join(" · ") }))),
      l.data?.length ? null : el("p", { className: "soft", textContent: "No items listed on this one yet." }));
  } catch (e) { $("poBody").replaceChildren(el("p", { textContent: e.message })); }
}
async function loadBuyLists() {
  const { data, error } = await sb.functions.invoke("reid-buy", { body: { action: "list_all" } });
  const lists = error ? [] : data?.lists ?? [];
  fill($("buyLists"), lists.length ? el("h3", { textContent: "Job shopping lists" }) : null, ...lists.map((x) => { const s = x.summary ?? {};
    return el("div", { className: "card" }, el("b", { textContent: x.name || x.title || "Shopping list" }),
      el("div", { className: "soft small", textContent: `${s.want ?? 0} items · ${s.bought ?? 0} bought · ${s.cart ?? 0} in carts (${money2(s.cart_total ?? 0)}) · ${s.todo ?? 0} to do` })); }));
}
// Chrome only opens the side panel from a person's click, and the add-on puts its own open button on the page when it's closed: use that one.
$("buyOpen").onclick = async () => {
  const help = (t) => { $("buyHelp").textContent = t; show("buyHelp", true); };
  show("buyHelp", false);
  if (!document.documentElement.dataset.reidBuyRelay) return help("Reid Buy runs inside Chrome on a computer, and it isn't on this one. You can still see every order here. To buy from this computer, ask Tyler to add Reid Buy to its Chrome.");
  const reply = new Promise((res) => { const f = (e) => { if (e.source === window && e.data?.id === "portal-open" && e.data.reidBuyReply) { removeEventListener("message", f); res(true); } }; addEventListener("message", f); setTimeout(() => res(false), 3000); });
  window.postMessage({ reidBuy: { op: "look" }, id: "portal-open" }, location.origin);
  await reply;
  const b = document.getElementById("reid-buy-open");
  if (b) b.click(); else help("Reid Buy should be open on the right side of Chrome. If you don't see it, click the Reid Buy button in Chrome's toolbar.");
};
$("buyFind").oninput = drawBuying;
$("poClose").onclick = () => $("poDlg").close();

// ---------- Receiving: count deliveries in (Tyler 12/27). No prices here, so shop people can use it. ----------
let rcv = { open: [], recent: [] }, rcvPO = null, rcvId = null, rcvFile = null, rcvSlipId = null, rcvSaving = false;
const qtyTxt = (n, u) => `${Number(n)} ${u ?? ""}`.trim();
let rcvWhere = () => null; let slipMod = null, rcvSync = null; const slips = () => (slipMod ??= import(`./slip.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, sb, openReceive, list: () => rcv, when, reload: loadReceiving })).catch((e) => { slipMod = null; throw e; }));
async function loadReceiving() { rcv = await rpc("receiving_list"); Promise.all([rpc("order_watch"), extra()]).then(([w, x]) => { rcvWhere = (po) => x.whereIs(w[po]); drawReceiving(); }).catch(() => {}); rcv.open ??= []; rcv.recent ??= []; show("rcvTell", !!rcv.can_enter); drawReceiving(); if (rcv.can_enter || rcv.slips?.length) slips().then((s) => s.draw()).catch(() => {});
  if (rcv.can_enter && !rcvSync) { rcvSync = true; acct().then((a) => fill($("rcvSync"), a.checkNew(() => loadReceiving()))).catch(() => { rcvSync = null; }); } }
function drawReceiving() {
  const q = $("rcvFind").value.trim().toLowerCase(), today = ymd(new Date());
  const hit = (p) => !q || [p.po_number, p.vendor, p.job, p.job_name, p.buyer, p.vendor_order_number, ...p.lines.flatMap((l) => [l.description, l.part])].join(" ").toLowerCase().includes(q);
  const open = rcv.open.filter(hit);
  $("rcvOpenH").textContent = `Waiting to come in (${open.length})`;
  fill($("rcvOpen"), open.length ? null : el("p", { className: "soft", textContent: q ? "No open order matches that." : "Nothing is waiting." }),
    ...open.map((p) => { const late = p.expected_at && p.expected_at < today, left = p.lines.filter((l) => l.left > 0);
      return el("button", { className: "card rcv-po", onclick: () => openReceive(p) },
        el("div", {}, el("b", { textContent: p.po_number }), ` ${p.vendor}`, p.status === "partially_received" ? el("span", { className: "pill high", textContent: "part here", style: "margin-left:6px" }) : ""),
        el("div", { className: "soft small", textContent: [p.job && `Job ${p.job}`, p.buyer && `for ${p.buyer}`, p.expected_at ? `${late ? "was expected" : "expected"} ${fmtDate(p.expected_at)}` : "no date given"].filter(Boolean).join(" · ") }),
        el("div", { className: "small", textContent: left.slice(0, 3).map((l) => `${Number(l.left)} × ${l.description.slice(0, 60)}`).join(", ") + (left.length > 3 ? `, +${left.length - 3} more` : "") }), rcvWhere(p.po_number)); }));
  const rec = rcv.recent.filter((r) => !q || [r.po_number, r.vendor, r.by, ...(r.lines ?? []).map((l) => l.description)].join(" ").toLowerCase().includes(q));
  fill($("rcvRecent"), rec.length ? null : el("p", { className: "soft", textContent: "Nothing in the last 3 weeks." }),
    ...rec.map((r) => el("div", { className: "card" }, el("b", { textContent: r.po_number }), ` ${r.vendor}`,
      el("div", { className: "soft small", textContent: [r.in_app ? when(r.at) : fmtDate(r.at.slice(0, 10)), r.by ?? (r.auto ? "by itself, from the slip" : "in Innergy"), r.slip && `slip ${r.slip}`].filter(Boolean).join(" · ") }),
      el("div", { className: "small", textContent: (r.lines ?? []).map((l) => `${Number(l.qty)} × ${l.description.slice(0, 60)}${l.damaged > 0 ? ` (${Number(l.damaged)} damaged)` : ""}`).join(", ") }),
      r.innergy ? el("div", { className: "soft small", textContent: r.innergy === "in" ? "In Innergy too" : r.innergy === "going" ? "Going into Innergy…" : `Not in Innergy yet. ${r.innergy_why ?? ""}` }) : null,
      r.boxes > 0 ? el("button", { className: "link small", textContent: `Print ${r.boxes === 1 ? "its label" : `${r.boxes} labels`}`, onclick: () => rpc("box_labels", { p_receipt: r.id, p_bin: null }).then((b) => b.length ? boxPrint(b) : toast("No boxes left on that one.")).catch((e) => toast(e.message)) }) : null,
      r.file ? el("button", { className: "link small", textContent: "See the slip", onclick: async () => { const w = window.open("", "_blank"); try { const { data, error } = await sb.functions.invoke("cabinet", { body: { action: "url", id: r.file } }); if (error || data?.error) throw new Error(data?.error ?? "Couldn't open it."); w ? (w.location = data.url) : (location.href = data.url); } catch (e) { w?.close(); toast(e.message); } } }) : null,
      (r.auto ? rcv.can_enter && Date.now() - Date.parse(r.at) < 4.9 * 864e5 : r.in_app && r.by === state.me.name && Date.now() - Date.parse(r.at) < 864e5) ? el("button", { className: "link small", textContent: "Undo", onclick: async (e) => {
        if (!confirm(`Undo receiving ${r.po_number}? The counts go back to zero.`)) return; e.target.disabled = true;
        try { const u = await rpc("receiving_undo", { p_receipt: r.id }); if (u?.innergy) alert("Undone here. Innergy already has it, so take it back there too: Kiosk, find the PO, Unreceive. If you don't, it comes back here within the hour."); else toast("Undone."); } catch (er) { toast(er.message); } loadReceiving(); } }) : null)));
}
function openReceive(p, filled) {
  rcvPO = p; rcvId = crypto.randomUUID(); rcvFile = filled?.file ?? null; rcvSlipId = filled?.slip_id ?? null;
  $("rcvTitle").textContent = `${p.po_number} · ${p.vendor}`;
  $("rcvInfo").textContent = [p.job && `Job ${p.job}${p.job_name ? ` ${p.job_name}` : ""}`, p.buyer && `Bought by ${p.buyer}`, p.vendor_order_number && `Vendor's order # ${p.vendor_order_number}`].filter(Boolean).join(" · ");
  $("rcvSlip").value = $("rcvNotes").value = $("rcvMsg").textContent = "";
  const can = rcv.can_enter && p.lines.length > 0;
  $("rcvLines").replaceChildren(...p.lines.map((l) => el("div", { className: "card rcv-line" },
    /^https:\/\//i.test(l.image_url ?? "") ? el("img", { src: l.image_url, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror: (e) => e.target.remove() }) : "",
    el("div", { className: "body" }, el("b", { textContent: l.description }),
      el("div", { className: "soft small", textContent: [l.part, `ordered ${qtyTxt(l.qty, l.unit)}`, l.got > 0 ? `${Number(l.got)} already here` : null].filter(Boolean).join(" · ") })),
    l.left > 0 && can ? el("div", { className: "row rcv-n" },
      el("label", { textContent: `Came in (of ${Number(l.left)})` }, el("input", { type: "number", min: 0, step: "any", inputMode: "decimal", className: "rq" })),
      el("label", { textContent: "Damaged" }, el("input", { type: "number", min: 0, step: "any", inputMode: "decimal", className: "rd" })),
      el("label", { textContent: "In how many boxes" }, el("input", { type: "number", min: 1, max: 40, step: 1, inputMode: "numeric", value: 1, className: "rb" }))) : el("span", { className: "pill", textContent: l.left > 0 ? `${Number(l.left)} still coming` : "all here" }))));
  let i = 0; const need = p.lines.filter((l) => l.left > 0);
  $("rcvLines").querySelectorAll(".rcv-n").forEach((n) => { n.dataset.line = need[i].id; n.dataset.left = need[i].left; i++; });
  if (!p.lines.length) $("rcvMsg").textContent = "No items are listed on this order yet, so there's nothing to count. Tell the buyer.";
  else if (!rcv.can_enter) $("rcvMsg").textContent = "You can look, but you aren't set up to receive. Ask Tyler.";
  show("rcvAll", can); show("rcvSave", can); show("rcvLabelsL", can); $("rcvLabels").value = "each"; $("rcvLines").classList.remove("no-boxes");
  if (filled && can) {
    for (const n of $("rcvLines").querySelectorAll(".rcv-n")) { const f = filled.items.find((i) => i.line === n.dataset.line); if (f) { n.querySelector(".rq").value = f.qty; if (f.damaged) n.querySelector(".rd").value = f.damaged; } }
    $("rcvSlip").value = filled.slip || ""; $("rcvNotes").value = filled.note || ""; if (filled.msg) $("rcvMsg").textContent = filled.msg;
  }
  $("rcvDlg").showModal();
}
$("rcvAll").onclick = () => { $("rcvMsg").textContent = ""; $("rcvLines").querySelectorAll(".rcv-n").forEach((n) => { n.querySelector(".rq").value = Number(n.dataset.left); }); };
$("rcvSave").onclick = async () => {
  if (rcvSaving) return;
  const rows = [...$("rcvLines").querySelectorAll(".rcv-n")].map((n) => ({ line: n.dataset.line, left: Number(n.dataset.left), qty: Number(n.querySelector(".rq").value || 0), damaged: Number(n.querySelector(".rd").value || 0), boxes: Number(n.querySelector(".rb").value || 1) })).filter((r) => r.qty || r.damaged);
  if (!rows.length) { $("rcvMsg").textContent = "Type how many came in, or tap Everything came in."; return; }
  if (rows.some((r) => r.damaged > r.qty)) { $("rcvMsg").textContent = "Count damaged ones in \"Came in\" too. Damaged can't be more than what came in."; return; }
  const over = rows.some((r) => r.qty > r.left);
  if (over && !confirm("That's more than we ordered. Save it anyway?")) return;
  rcvSaving = true; $("rcvSave").disabled = true; $("rcvMsg").textContent = "";
  try {
    const r = await rpc("receiving_save", { p: { id: rcvId, po: rcvPO.id, labels: $("rcvLabels").value, lines: rows.map(({ line, qty, damaged, boxes }) => ({ line, qty, damaged, boxes })), slip: $("rcvSlip").value, notes: $("rcvNotes").value, over, file: rcvFile, slip_id: rcvSlipId } });
    $("rcvDlg").close(); $("rcvFind").value = "";
    toast(r.status === "received" ? `${rcvPO.po_number} is all here.` : `Saved. ${rcvPO.po_number} still has items coming.`);
    loadReceiving().catch((e) => toast(e.message)); if (r.boxes?.length) boxPrint(r.boxes, true).catch((e) => toast(e.message));
  } catch (e) { $("rcvMsg").textContent = e.message; } finally { rcvSaving = false; $("rcvSave").disabled = false; }
};
$("rcvFind").oninput = drawReceiving;
$("rcvLabels").onchange = () => $("rcvLines").classList.toggle("no-boxes", $("rcvLabels").value !== "each");
// Box labels: 4 x 2 in, one per page: the roll in the shipping desk Zebra (ZD220), same as Innergy's labels. The box sits on the receiving shelf until someone scans it and then its shelf.
async function boxPrint(boxes, now) {
  QR = QR ?? (await import("https://esm.sh/qrcode@1.5.4")).default; boxes = boxes.filter((b) => b.lines?.length);
  $("lblTitle").textContent = `${boxes.length} box label${boxes.length === 1 ? "" : "s"}`;
  fill($("lblBody"), ...(await Promise.all(boxes.map(async (b) => el("div", { className: "blbl" }, el("img", { src: await QR.toDataURL(`${APP_URL}#bin=${b.id}`, { width: 420, margin: 1 }), alt: "" }),
    el("div", { className: "blbl-t" }, el("div", { className: "blbl-no", textContent: binNo(b) }), el("div", { className: "blbl-po", textContent: `${b.po} · in ${fmtDate(ymd(new Date(b.came)))}` }), el("div", { className: "blbl-v", textContent: [b.vendor, b.job && `Job ${b.job}`].filter(Boolean).join(" · ") }),
      el("div", { className: `blbl-w n${Math.min(b.lines.length, 4)}` }, ...b.lines.slice(0, b.lines.length > 4 ? 3 : 4).map((l) => el("div", {}, el("b", { textContent: qtyTxt(l.qty, l.unit) }), ` ${l.description}`)), b.lines.length > 4 ? el("div", { textContent: `and ${b.lines.length - 3} more` }) : null)))))));
  $("lblDlg").showModal(); if (now && !matchMedia("(pointer: coarse)").matches) { await Promise.all([...$("lblBody").querySelectorAll("img")].map((i) => i.decode().catch(() => {}))); $("lblPrint").click(); }
}
$("lblPrint").onclick = () => { document.body.classList.add("printing-lbl"); window.print(); setTimeout(() => document.body.classList.remove("printing-lbl"), 500); };
$("lblClose").onclick = () => $("lblDlg").close();
$("rcvClose").onclick = () => $("rcvDlg").close();

// ---------- Inventory (Tyler 12/27). Counts follow Innergy until someone changes a part here. No prices. ----------
let inv = { items: [], locations: [] }, invMode = "stock", invCat = "", invMax = 60, invIt = null, invOp = null, invId = null, invBusy = false;
const INV_OPS = { used: ["Used some", "How many were used?"], count: ["Count it", "How many are in this bin right now?"], move: ["Move it", "How many moved?"], returned: ["Put back", "How many went back on the shelf?"], scrapped: ["Scrapped", "How many were thrown out?"] };
const INV_DID = { received: "Received", used: "Used", count_adjust: "Counted", moved: "Moved", returned: "Put back", scrapped: "Scrapped", starting_count: "Starting count" };
const invN = (n) => Number(n).toLocaleString([], { maximumFractionDigits: 2 });
const invUnit = (i, n) => { const one = Number(n) === 1, u = (i.unit ?? "each").toLowerCase();
  if (/^\d+'x\d+'/.test(i.size ?? "")) return `sheet${one ? "" : "s"} ${i.size}`;
  return u === "linear foot" ? "ft" : u === "square foot" ? "sq ft" : u === "each" ? "" : one ? u : `${u}s`; };
const invQty = (i, n) => `${invN(n)} ${invUnit(i, n)}`.trim();
const binNo = (b) => b?.no ? `B-${String(b.no).padStart(4, "0")}` : b?.name ?? "";
const atText = (a) => a === "RECEIVING" ? "on the receiving shelf" : `at ${atShort(a)}`;
const atShort = (a) => a === "RECEIVING" ? "Receiving shelf" : String(a ?? "").replace(/^BLD\d+-[A-Z]+-[A-Z]+-/, "");
const invBinName = (b) => b?.at ? `${binNo(b)} ${atText(b.at)}` : b?.name ? (b.area && b.area !== b.name ? `${b.name} (${b.area})` : b.name) : "No bin";
async function loadInventory() { const d = await rpc("inventory_list"); d.items ??= []; d.locations ??= []; inv = d; drawInventory(); if ($("invDlg").open && invIt) { invIt = inv.items.find((i) => i.id === invIt.id) ?? invIt; invHave(); } }
function drawInventory() {
  const words = $("invFind").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const MODES = { stock: ["In stock", (i) => i.on_hand > 0], coming: ["On order", (i) => i.on_order > 0], out: ["Out", (i) => i.on_hand <= 0], diff: ["Differs from Innergy", (i) => i.innergy != null] };
  const inCat = (i) => !invCat || (i.category ?? "Other") === invCat;
  const hit = (i) => { const t = [i.name, i.part, i.maker, i.vendor, i.size, i.category, ...(i.bins ?? []).map((b) => `${b.name} ${b.area} ${binNo(b)} ${b.at ?? ""}`)].join(" ").toLowerCase(); return words.every((w) => t.includes(w)); };
  const pool = inv.items.filter((i) => inCat(i) && hit(i));
  if (invMode === "diff" && !inv.items.some(MODES.diff[1])) invMode = "stock";
  fill($("invShow"), ...Object.entries(MODES).map(([k, [label, f]]) => { const n = pool.filter(f).length; if (k === "diff" && !inv.items.some(f)) return null;
    return el("button", { className: `chip${invMode === k ? " on" : ""}`, textContent: `${label} (${n})`, onclick: () => { invMode = k; invMax = 60; drawInventory(); } }); }));
  const cats = [...new Set(inv.items.map((i) => i.category ?? "Other"))].sort();
  fill($("invCats"), ...["", ...cats].map((c) => el("button", { className: `chip${invCat === c ? " on" : ""}`, textContent: c ? c[0].toUpperCase() + c.slice(1) : "All kinds", onclick: () => { invCat = c; invMax = 60; drawInventory(); } })));
  $("invAsOf").textContent = inv.innergy_at ? `Innergy's counts last came over ${when(inv.innergy_at)}. Tap a part to use, count or move it.` : "Tap a part to use, count or move it.";
  const rows = pool.filter(MODES[invMode][1]);
  $("invCount").textContent = `${rows.length} part${rows.length === 1 ? "" : "s"}${rows.length > invMax ? `, showing ${invMax}` : ""}`;
  fill($("invList"), rows.length ? null : el("p", { className: "soft", textContent: "No parts match that." }), ...rows.slice(0, invMax).map((i) => el("button", { className: "card inv", onclick: () => openInv(i) },
    i.pic ? matPic(i.pic) : /^https:\/\//i.test(i.photo ?? "") ? el("img", { src: i.photo, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror: (e) => e.target.remove() }) : null,
    el("div", { className: "body" }, el("b", { textContent: i.name }), el("div", { className: "soft small", textContent: [i.part, (i.bins ?? []).map((b) => b.at ? invBinName(b) : b.name ?? "no bin").join(", ")].filter(Boolean).join(" · ") })),
    el("div", { className: "q" }, el("b", { textContent: invN(i.on_hand) }), ` ${invUnit(i, i.on_hand)}`,
      i.on_order > 0 ? el("div", { className: "soft small", textContent: `${invN(i.on_order)} on order` }) : null,
      i.innergy != null ? el("div", { className: "small neg", textContent: `Innergy says ${invN(i.innergy)}` }) : null))));
  show("invMore", rows.length > invMax); matPics($("invList"));
}
// Small photos from the master materials list. One picture per part, used everywhere.
const matThumb = new Map(), matPic = (f) => { const n = el("img", { alt: "", src: matThumb.get(f) ?? "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" }); if (!matThumb.has(f)) n.dataset.f = f; return n; };
async function matPics(box) {
  const want = [...new Set([...box.querySelectorAll("img[data-f]")].map((n) => n.dataset.f))];
  for (let k = 0; k < want.length; k += 60) { try { for (const [f, s] of Object.entries(await rpc("mat_thumbs", { p_files: want.slice(k, k + 60) }))) matThumb.set(f, s); } catch { return; } }
  box.querySelectorAll("img[data-f]").forEach((n) => { const s = matThumb.get(n.dataset.f); if (s) { n.src = s; delete n.dataset.f; } });
}
const openMat = (id) => ml().then((s) => s.open(id)).catch((e) => toast(e.message));
function invHave() {
  const i = invIt, bins = i.bins ?? [];
  fill($("invHave"), el("p", {}, el("b", { style: "font-size:22px", textContent: invQty(i, i.on_hand) }), " on hand"),
    ...bins.map((b) => el("div", { className: "inv-bin" }, el("span", { textContent: invBinName(b) }), el("b", { textContent: invQty(i, b.qty) }))),
    i.innergy != null ? el("p", { className: "small" }, el("span", { className: "neg", textContent: `Innergy says ${invQty(i, i.innergy)}. ` }),
      inv.can_enter ? el("button", { className: "link", textContent: "Use Innergy's number", onclick: () => invSend({ op: "innergy" }) }) : null) : null);
}
async function invDetail() {
  const i = invIt, d = await rpc("inventory_item", { p_item: i.id }); if (invIt?.id !== i.id) return;
  fill($("invOrders"), ...(d.orders.length ? [el("h3", { textContent: "On the way" }), ...d.orders.map((o) => el("div", { className: "inv-bin" }, el("span", { textContent: `${o.po_number} ${o.vendor ?? ""}` }),
    el("span", { textContent: `${invN(o.qty)}${o.expected_at ? `, expected ${fmtDate(o.expected_at)}` : ", no date given"}` })))] : []));
  fill($("invMoves"), ...(d.moves.length ? d.moves.map((m) => el("div", { className: "inv-bin small" }, el("span", {}, `${INV_DID[m.reason] ?? m.reason} · ${m.bin ?? "no bin"}`,
    el("div", { className: "soft", textContent: [when(m.at), m.who, m.job, m.reason === "starting_count" ? null : m.notes].filter(Boolean).join(" · ") })), el("b", { textContent: `${m.qty > 0 ? "+" : ""}${invN(m.qty)}` }))) : [el("p", { className: "soft small", textContent: "Nothing yet." })]));
}
function openInv(i) {
  invIt = i; invOp = null; $("invMsg").textContent = ""; show("invForm", false);
  $("invTitle").textContent = i.name; $("invInfo").textContent = [i.part, i.maker && `maker # ${i.maker}`, i.category, i.vendor && `from ${i.vendor}`].filter(Boolean).join(" · ");
  $("invInfo").append(" ", el("button", { className: "link", textContent: "Photo, prices and where to buy", onclick: () => { $("invDlg").close(); openMat(i.id); } }));
  invHave(); $("invLabel").onclick = () => showQr(i.name, [{ label: i.name, url: `${APP_URL}#part=${i.id}` }]).catch((e) => toast(e.message)); $("invOrders").replaceChildren(); $("invMoves").replaceChildren(el("p", { className: "soft small", textContent: "Loading…" }));
  invActs(); invCard(); if (!$("invDlg").open) $("invDlg").showModal();
  invDetail().catch((e) => { $("invMsg").textContent = e.message; });
}
function invActs() {
  const some = invIt.on_hand > 0;
  fill($("invActs"), inv.can_enter && some ? el("button", { className: "chip strong", textContent: "Check out to a work order", onclick: () => openOut(invIt) }) : null, ...(inv.can_enter ? Object.entries(INV_OPS).filter(([k]) => some || k === "count" || k === "returned").map(([k, [label]]) => el("button", { className: `chip${invOp === k ? " on" : ""}`, textContent: label, onclick: () => invPick(k) })) : []));
}
function invPick(op) {
  invOp = op; invId = crypto.randomUUID(); invActs(); show("invForm"); $("invMsg").textContent = "";
  const have = invIt.bins ?? [], opt = (l, extra = "") => el("option", { value: l.id ?? "", textContent: invBinName(l) + extra });
  const others = inv.locations.filter((l) => !have.some((b) => b.id === l.id));
  $("invWhat").textContent = { used: "Takes them out of stock.", count: "Sets this bin to what you counted.", move: "Same total, different bin.", returned: "Adds them back to stock.", scrapped: "Takes them out of stock as waste." }[op];
  $("invQtyL").firstElementChild.textContent = INV_OPS[op][1]; $("invQty").value = $("invJob").value = $("invNote").value = "";
  fill($("invBin"), ...have.map((b) => opt(b, ` · ${invQty(invIt, b.qty)}`)), ...(["count", "returned"].includes(op) ? [have.length ? null : el("option", { value: "", textContent: "Pick a bin" }), ...others.map((l) => opt(l))] : []));
  fill($("invTo"), el("option", { value: "", textContent: "Pick a bin" }), ...inv.locations.map((l) => opt(l)));
  show("invToL", op === "move"); show("invJobL", ["used", "returned", "scrapped"].includes(op)); $("invQty").focus();
}
async function invSend(p) {
  if (invBusy) return; invBusy = true; $("invSave").disabled = true; $("invMsg").textContent = "";
  try {
    const r = await rpc("inventory_save", { p: { id: p.op === "innergy" ? crypto.randomUUID() : invId, item: invIt.id, ...p } });
    toast(r.same ? "Count matches. Nothing to change." : r.on_hand != null ? `Saved. ${invQty(invIt, r.on_hand)} on hand.` : "Saved.");
    invOp = null; show("invForm", false); await loadInventory(); invActs(); await invDetail();
  } catch (e) { $("invMsg").textContent = e.message; } finally { invBusy = false; $("invSave").disabled = false; }
}
$("invSave").onclick = () => {
  const v = $("invQty").value;
  if (v === "" || Number(v) < 0 || (Number(v) === 0 && invOp !== "count")) { $("invMsg").textContent = "Type how many."; return; }
  if (!$("invBin").value && !(invIt.bins ?? []).some((b) => !b.id)) { $("invMsg").textContent = "Pick a bin."; return; }
  if (invOp === "move" && !$("invTo").value) { $("invMsg").textContent = "Pick the bin it moved to."; return; }
  invSend({ op: invOp, qty: Number(v), bin: $("invBin").value || null, to: invOp === "move" ? $("invTo").value : null, job: $("invJobL").hidden ? null : $("invJob").value, note: $("invNote").value });
};
$("invFind").oninput = () => { invMax = 60; drawInventory(); };
$("invMore").onclick = () => { invMax += 120; drawInventory(); };
$("invClose").onclick = () => $("invDlg").close();

// ---------- Kanban (Tyler 12/27). Cards live in the kanban app; this shows them with stock and orders. No prices. ----------
const KB_APP = "https://reidshop.com/kanban", KB_API = "https://xqwqdhlbdzmsuhrhnuml.supabase.co/functions/v1/kanban", kbPick = new Set();
let kb = null, kbMode = "current", kbCat = "", kbMax = 60, kbIt = null, kbBusy = false, kbAsked = 0;
const kbPhoto = (c) => c.photo ? `${KB_API}/photos/${c.card}.jpg` : null;
const kbImg = (src, cls = "") => el("img", { className: cls, src, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror: (e) => e.target.remove() });
const kbUrl = (list) => `${KB_APP}/#/print/${list.join(",")}`, kbOpenUrl = (u) => window.open(u, "_blank", "noopener");
async function kbDo(body) {
  const { data, error } = await sb.functions.invoke("kanban-sync", { body });
  if (error) { let m = null; try { m = (await error.context.json()).error; } catch {} throw new Error(m ?? "Couldn't reach the kanban app. Try again."); }
  if (data?.error) throw new Error(data.error); return data;
}
async function kbLoad() { kb = await rpc("kanban_list"); kb.cards ??= []; if (curTab === "kanban" && kbPage === "stock") drawKanban(); if ($("kbDlg").open && kbIt) { kbIt = kb.cards.find((c) => c.card === kbIt.card) ?? kbIt; kbDraw(); } }
// The Kanban page is Tyler's own kanban app, shown here as it is (12/27). The frame's name tells it who is signed in.
// "Stock counts" is the list with what we have on hand, which his app doesn't know.
let kbPage = "app", kbFrame = null, kbNames = null, kbAt = "/";
async function kbWho() { // the name his app already knows this person by, so the history and stars line up
  const full = (state.me?.name ?? "").trim(), first = full.split(" ")[0];
  try { kbNames ??= (await (await fetch(`${KB_API}/api/config`, { signal: AbortSignal.timeout(4000) })).json()).names; } catch {}
  return (kbNames ?? []).find((n) => [full, first].some((x) => x.toLowerCase() === n.toLowerCase())) ?? (kbNames ? full : first);
}
async function kbGo(path) { // open his app, at a page of it when one is given
  if (path) kbAt = path;
  if (!kbFrame) {
    kbFrame = el("iframe", { title: "Kanban app", allow: "clipboard-write; camera; fullscreen" }); // no await between the check and this line
    kbFrame.name = `reid-who:${await kbWho()}`; kbFrame.src = `${KB_APP}/#${kbAt}`; $("kbHost").replaceChildren(kbFrame);
  } else if (path && kbFrame.isConnected) kbFrame.src = `${KB_APP}/#${path}`;
}
function kbView() {
  const app = kbPage === "app"; document.body.classList.toggle("kbapp", curTab === "kanban" && app);
  show("kbHost", app); show("kbOwn", app); show("kbStockBox", !app); $("kbApp").classList.toggle("on", app); $("kbStock").classList.toggle("on", !app);
}
$("kbApp").onclick = () => { kbPage = "app"; kbView(); kbGo(); };
$("kbStock").onclick = () => { kbPage = "stock"; kbView(); kbAsked = 0; loadKanban(true).catch((e) => toast(e.message)); };
$("kbOwn").onclick = () => kbOpenUrl(`${KB_APP}/`);
const kbCard = (no) => { kbPage = "app"; tab("kanban"); return kbGo(`/card/${no}`); }; // a scanned card opens his card page
async function loadKanban(now) {
  if (kbPage === "app") return kbGo();
  await kbLoad();
  if (Date.now() - new Date(kb.as_of ?? 0) > (now ? 6e4 : 6e5) && Date.now() - kbAsked > 6e5) { kbAsked = Date.now(); kbDo({ op: "refresh" }).then(kbLoad).catch(() => {}); } // older than 10 minutes: get the newest quietly
}
const KB_MODES = { current: ["Cards", (c) => !c.old], needed: ["Needs ordering", (c) => c.ask === "needed"], ordered: ["Marked ordered", (c) => !c.old && c.ask === "ordered"], out: ["Out of stock", (c) => !c.old && c.on_hand != null && c.on_hand <= 0], old: ["Retired", (c) => c.old] };
function drawKanban() {
  const words = $("kbFind").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (c) => { const t = [c.card, c.name, c.about, c.category, c.supplier, c.part, c.bin].join(" ").toLowerCase(); return (!kbCat || c.category === kbCat) && words.every((w) => t.includes(w)); };
  const pool = kb.cards.filter(hit);
  fill($("kbShow"), ...Object.entries(KB_MODES).map(([k, [label, f]]) => k === "out" && !kb.stock ? null : el("button", { className: `chip${kbMode === k ? " on" : ""}`, textContent: `${label} (${pool.filter(f).length})`, onclick: () => { kbMode = k; kbMax = 60; drawKanban(); } })));
  const cats = [...new Set(kb.cards.filter((c) => !c.old).map((c) => c.category).filter(Boolean))].sort();
  fill($("kbCat"), ...["", ...cats].map((c) => el("option", { value: c, textContent: c || "All kinds" }))); $("kbCat").value = kbCat;
  $("kbAsOf").textContent = `Same cards as the kanban app${kb.as_of ? `, last checked ${when(kb.as_of)}` : ""}. Tap a card to open it. Check the boxes to print several.`;
  const rows = pool.filter(KB_MODES[kbMode][1]);
  $("kbCount").textContent = `${rows.length} card${rows.length === 1 ? "" : "s"}${rows.length > kbMax ? `, showing ${kbMax}` : ""}`;
  fill($("kbList"), rows.length ? null : el("p", { className: "soft", textContent: kbMode === "needed" ? "Nothing is waiting to be ordered." : "No cards match that." }), ...rows.slice(0, kbMax).map((c) => el("div", { className: "card kb" },
    c.old || !c.photo ? null : el("input", { type: "checkbox", className: "kb-pick", checked: kbPick.has(c.card), ariaLabel: `Print ${c.name}`, onchange: (e) => { e.target.checked ? kbPick.add(c.card) : kbPick.delete(c.card); kbBar(); } }),
    el("button", { className: "kb-open", onclick: () => openKb(c) }, el("div", { className: "kb-pic" }, c.photo ? kbImg(kbPhoto(c)) : el("span", { className: "soft small", textContent: "No photo" })),
      el("b", { textContent: c.name }), el("div", { className: "soft small", textContent: [c.card, c.supplier].filter(Boolean).join(" · ") }),
      c.on_hand != null ? el("div", { className: `small${c.on_hand <= 0 ? " neg" : ""}`, textContent: c.on_hand > 0 ? `${invN(c.on_hand)} in stock` : "None in stock" }) : null,
      c.ask && !c.old ? el("div", { className: "small", textContent: kbAsk(c) }) : null))));
  show("kbMore", rows.length > kbMax); kbBar();
}
const kbAsk = (c) => c.ask === "needed" ? `Needs ordering${c.ask_at ? ` since ${fmtDate(c.ask_at.slice(0, 10))}` : ""}` : `Marked ordered${c.ask_at ? ` ${fmtDate(c.ask_at.slice(0, 10))}` : ""}`;
function kbBar() { show("kbBar", kbPick.size > 0); $("kbPicked").textContent = `${kbPick.size} card${kbPick.size === 1 ? "" : "s"} picked`; }
const kbSendUrl = (list) => `${KB_APP}/#/queue-print/${list.join(",")}?by=${encodeURIComponent(state.me.name.split(" ")[0])}`;
$("kbPrint").onclick = () => kbOpenUrl(kbUrl([...kbPick]));
$("kbSend").onclick = () => kbOpenUrl(kbSendUrl([...kbPick]));
$("kbClear").onclick = () => { kbPick.clear(); drawKanban(); };
$("kbFind").oninput = () => { kbMax = 60; drawKanban(); };
$("kbCat").onchange = () => { kbCat = $("kbCat").value; kbMax = 60; drawKanban(); };
$("kbMore").onclick = () => { kbMax += 120; drawKanban(); };
$("kbClose").onclick = () => $("kbDlg").close();
function openKb(c) { kbIt = c; $("kbMsg").textContent = ""; kbDraw(); if (!$("kbDlg").open) $("kbDlg").showModal(); }
function kbDraw() {
  const c = kbIt, line = (k, v) => v ? el("div", { className: "inv-bin" }, el("span", { className: "soft", textContent: k }), el("span", { textContent: v })) : null, orders = el("div");
  $("kbTitle").textContent = c.name;
  fill($("kbBody"), el("div", { className: "kb-two" }, c.photo ? kbImg(kbPhoto(c), "kb-big") : null, el("div", { style: "flex:1;min-width:240px" },
      c.about ? el("p", { textContent: c.about }) : null, line("Card", c.card + (c.old ? " (retired)" : "")), line("Supplier", c.supplier), line("Part number", c.part), line("Comes as", c.pack), line("Kind", c.category), line("Bin", c.bin), line("Reorder at", c.reorder), line("Keep", c.target),
      c.on_hand != null ? line("In stock", `${invN(c.on_hand)} ${(c.unit ?? "").toLowerCase()}`) : null,
      c.ask && !c.old ? line("Order", [kbAsk(c), c.ask_qty && `${c.ask_qty} ordered`, c.ask_by && `by ${c.ask_by}`, c.expected && `expected ${fmtDate(c.expected)}`].filter(Boolean).join(", ")) : null)),
    el("div", { className: "row" }, c.old ? null : c.photo ? el("button", { className: "btn ok", textContent: "Print card", onclick: () => kbOpenUrl(kbUrl([c.card])) }) : el("span", { className: "soft small", textContent: "It needs a photo before it can print." }),
      c.old || !c.photo ? null : el("button", { className: "btn ghost", textContent: "Send to production printer", onclick: () => kbOpenUrl(kbSendUrl([c.card])) }),
      c.old ? null : c.ask === "needed" ? el("button", { className: "btn ghost", textContent: "Take off the needs-ordering list", onclick: () => kbLow("not_low") }) : el("button", { className: "btn", textContent: "We're low, order more", onclick: () => kbLow("low") })),
    c.item && kb.stock && !c.old ? el("div", { className: "chips" }, ...[["used", "Used some"], ["count", "Count it"], ["move", "Move it"]].map(([op, t]) => el("button", { className: "chip", textContent: t, onclick: () => invFor(c.item, op).catch((e) => toast(e.message)) }))) : null,
    el("div", { className: "row small" }, el("button", { className: "link", textContent: "Open or change it in the kanban app", onclick: () => { $("kbDlg").close(); kbCard(c.card); } }),
      c.item && kb.stock ? el("button", { className: "link", textContent: "See this part in Inventory", onclick: async () => { try { if (!inv) await loadInventory(); const i = inv.items.find((x) => x.id === c.item); if (i) { $("kbDlg").close(); openInv(i); } } catch (e) { toast(e.message); } } }) : null,
      c.item ? el("button", { className: "link", textContent: "Prices and where to buy", onclick: () => { $("kbDlg").close(); openMat(c.item); } }) : null,
      /^https:\/\//i.test(c.page ?? "") ? el("button", { className: "link", textContent: "Supplier's page", onclick: () => kbOpenUrl(c.page) }) : null), orders);
  rpc("kanban_card", { p_card: c.card }).then((d) => { if (kbIt?.card !== c.card || !d.orders.length) return;
    fill(orders, el("h3", { textContent: "Bought on" }), ...d.orders.map((o) => el("div", { className: "inv-bin" }, el("span", { textContent: `${o.po_number} ${o.vendor ?? ""}` }), el("span", { textContent: `${invN(o.qty)} · ${fmtDate(String(o.at).slice(0, 10))} · ${String(o.status).replace(/_/g, " ")}` })))); }).catch(() => {});
}
async function kbLow(op) {
  const c = kbIt; if (kbBusy) return;
  if (op === "low" && c.ask === "ordered" && !confirm(`${kbAsk(c)}. Do we still need more?`)) return;
  kbBusy = true; $("kbMsg").textContent = "";
  try { await kbDo({ op, card: c.card }); toast(op === "low" ? "On the needs-ordering list. Nothing is bought until a buyer orders it." : "Taken off the list."); await kbLoad(); } catch (e) { $("kbMsg").textContent = e.message; } finally { kbBusy = false; }
}
async function invCard() {
  const i = invIt; $("invCard").replaceChildren(); try { if (!kb) await kbLoad(); } catch { return; } if (invIt?.id !== i.id) return;
  const c = kb.cards.find((x) => x.item === i.id && !x.old);
  if (c) return fill($("invCard"), el("button", { className: "card inv", onclick: () => { $("invDlg").close(); kbCard(c.card); } }, c.photo ? kbImg(kbPhoto(c)) : null, el("div", { className: "body" }, el("b", { textContent: "Kanban card" }), el("div", { className: "soft small", textContent: `${c.card} · ${c.name}` }))));
  if (!kb.can_make) return;
  const url = el("input", { placeholder: "Link to a picture of the part (https://…)", autocomplete: "off" }), has = /^https:\/\//i.test(i.photo ?? "");
  const go = el("button", { className: "btn ghost", textContent: "Make a kanban card", onclick: async () => {
    go.disabled = true; $("invMsg").textContent = "";
    try { const r = await kbDo({ op: "make", item: i.id, photo: has ? null : url.value.trim() }); await kbLoad(); toast(r.note || `Made card ${r.card}.`); if (invIt?.id === i.id) invCard(); } catch (e) { $("invMsg").textContent = e.message; go.disabled = false; } } });
  fill($("invCard"), el("div", { className: "row" }, has ? null : url, go));
}

// ---------- Hardware pulls (Tyler 12/27). Lists come from Microvellum work orders; checking parts off takes them out of stock. ----------
let pu = null, puMode = "todo", puMax = 40, puIt = null, puD = null, puId = null, puBusy = false, puIt0 = null; const puQty = new Map();
const PU_SMALL = /^(screw|do df bumper|bumper|shelf clip)/i;
async function loadPulls() { pu = await rpc("pull_list"); pu.orders ??= []; drawPulls(); }
function drawPulls() {
  const words = $("puFind").value.trim().toLowerCase().split(/\s+/).filter(Boolean), done = (o) => o.done >= o.parts;
  const MODES = { todo: ["To pull", (o) => o.job && !done(o)], done: ["Pulled", done], other: ["No job number", (o) => !o.job && !done(o)] };
  const pool = pu.orders.filter((o) => { const t = `${o.name} ${o.job ?? ""} ${o.job_name ?? ""}`.toLowerCase(); return words.every((w) => t.includes(w)); });
  fill($("puShow"), ...Object.entries(MODES).map(([k, [label, f]]) => el("button", { className: `chip${puMode === k ? " on" : ""}`, textContent: `${label} (${pool.filter(f).length})`, onclick: () => { puMode = k; puMax = 40; drawPulls(); } })));
  $("puAsOf").textContent = `Straight from Microvellum's work orders, last 120 days${pu.as_of ? `, last checked ${when(pu.as_of)}` : ""}. Newest first.`;
  const rows = pool.filter(MODES[puMode][1]);
  fill($("puList"), rows.length ? null : el("p", { className: "soft", textContent: "Nothing here." }), ...rows.slice(0, puMax).map((o) => el("button", { className: "card inv", onclick: () => openPull(o).catch((e) => toast(e.message)) },
    el("div", { className: "body" }, el("b", { textContent: o.name }), el("div", { className: "soft small", textContent: [o.job && `${o.job} ${o.job_name ?? ""}`, o.made_at && `made ${fmtDate(ymd(new Date(o.made_at)))}`].filter(Boolean).join(" · ") })),
    el("div", { className: "q small", textContent: o.done ? `${o.done} of ${o.parts} parts pulled` : `${o.parts} part${o.parts === 1 ? "" : "s"}` }))));
  show("puMore", rows.length > puMax);
}
$("puFind").oninput = () => { puMax = 40; drawPulls(); };
$("puMore").onclick = () => { puMax += 60; drawPulls(); };
$("puClose").onclick = () => $("puDlg").close();
$("puPrint").onclick = async () => {
  const b = $("puPrint"); b.disabled = true; b.textContent = "Getting photos…";
  try { await puPixP; const imgs = [...$("puLines").querySelectorAll("img")]; imgs.forEach((i) => (i.loading = "eager")); await Promise.race([Promise.all(imgs.map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 9000))]); } finally { b.disabled = false; b.textContent = "Print this list"; }
  document.body.classList.add("printing-pu"); addEventListener("afterprint", () => document.body.classList.remove("printing-pu"), { once: true }); print();
};
// The big photos come after the list, so the list opens fast (Tyler 12/30: at least twice the size, large on paper, one for every part).
let puPix = new Map(), puPixP = Promise.resolve();
function loadPuPix(o) {
  return (puPixP = rpc("pull_photos", { p_order: o.id }).then((r) => { if (puIt !== o) return; puPix = new Map((r.parts ?? []).map((p) => [p.key, { ...p, src: r.files[p.file] }])); drawPull(); }).catch(() => {}));
}
const puSrc = (l) => puPix.get(l.key)?.src ?? (l.card_photo ? `${KB_API}/photos/${l.card}.jpg` : /^https:\/\//i.test(l.photo ?? "") ? l.photo : null);
function puBig(l) {
  const p = puPix.get(l.key), src = puSrc(l), msg = el("p", { className: "warn", role: "alert" });
  const pick = el("input", { type: "file", accept: "image/*", style: "display:none", onchange: async () => { const f = pick.files[0]; if (!f) return; go.disabled = true; go.textContent = "Saving…"; msg.textContent = "";
    try {
      const b = await createImageBitmap(f).catch(() => { throw new Error("That picture didn't open. Try a JPG or take a new one."); }), k = Math.min(1, 1000 / Math.max(b.width, b.height)), c = el("canvas", { width: Math.max(1, Math.round(b.width * k)), height: Math.max(1, Math.round(b.height * k)) }), x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height); const o = puIt;
      await rpc("pull_photo_add", { p_order: o.id, p_key: l.key, p_data: c.toDataURL("image/jpeg", .82) }); $("puBig").close(); toast("Photo saved. It shows on every list with this part."); await loadPuPix(o);
    } catch (e) { msg.textContent = e.message; go.disabled = false; go.textContent = "Try again"; } } });
  const go = el("button", { className: "btn ghost", textContent: src ? "Use a different photo" : "Add a photo", onclick: () => pick.click() });
  fill($("puBig"), el("div", { className: "row between" }, el("h2", { textContent: l.name, style: "margin:0" }), el("button", { className: "link", textContent: "Close", onclick: () => $("puBig").close() })),
    src ? el("img", { src, alt: l.name, referrerPolicy: "no-referrer" }) : el("p", { textContent: "There's no photo of this part yet." }), p?.what ? el("p", { textContent: p.what }) : null, p?.note ? el("p", { className: "warn", textContent: p.note }) : null, el("p", { className: "soft small", textContent: l.part ?? "" }), pu.can_enter ? go : null, pick, msg);
  if (!$("puBig").open) $("puBig").showModal();
}
async function openPull(o) {
  const d = await rpc("pull_order", { p_order: o.id }); puIt = o; puD = d; puId = crypto.randomUUID(); if (puIt0 !== o.id) puPix = new Map(); puIt0 = o.id; puQty.clear(); puHit = null; $("puMsg").textContent = "";
  $("puTitle").textContent = o.name; $("puInfo").textContent = [o.job && `${o.job} ${o.job_name ?? ""}`, o.made_at && `made ${fmtDate(ymd(new Date(o.made_at)))}`].filter(Boolean).join(" · ");
  drawPull(); loadPuPix(o); if (!$("puDlg").open) $("puDlg").showModal();
  // The printed list carries its own code, so parts can be checked out to it by scanning.
  show("puQr", false); (async () => { QR = QR ?? (await import("https://esm.sh/qrcode@1.5.4")).default; const u = await QR.toDataURL(`${APP_URL}#wo=mv:${o.id}`, { width: 300, margin: 1 }); if (puIt === o) { $("puQr").src = u; show("puQr", true); } })().catch(() => {});
}
const puLeft = (l) => Math.max(0, Number(l.qty) - Number(l.pulled));
function drawPull() {
  const can = pu.can_enter, open = puD.lines.filter((l) => puLeft(l) > 0), groups = [["", puD.lines.filter((l) => !PU_SMALL.test(l.name))], ["Screws and small stuff", puD.lines.filter((l) => PU_SMALL.test(l.name))]];
  const row = (l) => { const left = puLeft(l), src = puSrc(l), pic = puPix.get(l.key), short = l.on_hand != null && left > 0 && l.on_hand < left;
    const n = el("input", { type: "number", min: "0", step: "any", inputMode: "decimal", className: "noprint", ariaLabel: `How many ${l.name}`, value: puQty.has(l.key) ? puQty.get(l.key) : left, disabled: !puQty.has(l.key), oninput: () => { puQty.set(l.key, n.value); puBtn(); } });
    return el("div", { className: `pu${left <= 0 ? " done" : ""}${l.key === puHit ? " hit" : ""}` },
      can && left > 0 ? el("input", { type: "checkbox", className: "noprint", ariaLabel: `Pulled ${l.name}`, checked: puQty.has(l.key), onchange: (e) => { if (e.target.checked) puQty.set(l.key, left); else puQty.delete(l.key); n.disabled = !e.target.checked; n.value = left; puBtn(); } }) : null,
      el("span", { className: "pu-box" }), el("button", { className: `pu-pic${src ? "" : " none"}`, type: "button", ariaLabel: `${src ? "See" : "Add"} a photo of ${l.name}`, onclick: () => puBig(l) }, src ? el("img", { src, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror: (e) => { e.target.parentNode.classList.add("none"); e.target.replaceWith("No photo. Ask the office."); } }) : pu.can_enter ? el("span", {}, el("span", { textContent: "No photo. Ask the office." }), el("span", { className: "noprint pu-add", textContent: "Add one" })) : "No photo. Ask the office."),
      el("div", { className: "body" }, el("b", { textContent: l.name }), el("div", { className: "soft small pu-part", textContent: [l.part, l.note, l.card].filter(Boolean).join(" · ") }), pic?.what ? el("div", { className: "small pu-what", textContent: pic.what }) : null, pic?.note ? el("div", { className: "small warn pu-note", textContent: pic.note }) : null,
        el("div", { className: `small${short ? " neg" : ""}`, textContent: l.item == null ? "Not in our parts list" : [l.on_hand > 0 ? `${invN(l.on_hand)} in stock` : "None counted in stock", l.bins].filter(Boolean).join(" · ") })),
      el("div", { className: "q" }, el("b", { textContent: invN(l.qty) }), ` ${l.unit || "ea"}`, l.pulled > 0 ? el("div", { className: "soft small", textContent: `${invN(l.pulled)} pulled` }) : null), can && left > 0 ? n : null); };
  fill($("puLines"), ...puD.others.map((x) => el("p", { className: "warn small", textContent: `Hardware was already pulled for this job on "${x.name}" (${when(x.at)}). Make sure this isn't the same parts.` })),
    ...groups.flatMap(([t, ls]) => ls.length ? [t ? el("h3", { textContent: t }) : null, ...ls.map(row)] : []));
  fill($("puSaves"), ...(puD.saves.length ? [el("h3", { textContent: "Who pulled" }), ...puD.saves.map((s) => el("div", { className: "inv-bin small" }, el("span", { textContent: `${s.who} · ${when(s.at)} · ${s.parts} part${s.parts === 1 ? "" : "s"}${s.undone ? " · undone" : ""}` }),
    can && !s.undone ? el("button", { className: "link", textContent: "Undo", onclick: async (e) => { if (!confirm("Undo this pull and put the parts back in stock?")) return; e.target.disabled = true; try { await rpc("pull_undo", { p_save: s.id }); toast("Undone. The parts are back in stock."); await openPull(puIt); loadPulls(); } catch (x) { $("puMsg").textContent = x.message; } } }) : null))] : []));
  show("puAll", can && open.length > 1); show("puScan", can && open.length > 0); puBtn();
}
function puBtn() { show("puSave", pu.can_enter && puD.lines.some((l) => puLeft(l) > 0)); $("puSave").disabled = puBusy || !puQty.size; $("puSave").textContent = puQty.size ? `Mark ${puQty.size} part${puQty.size === 1 ? "" : "s"} pulled` : "Mark pulled"; }
$("puAll").onclick = () => { puD.lines.forEach((l) => { if (puLeft(l) > 0 && !puQty.has(l.key)) puQty.set(l.key, puLeft(l)); }); drawPull(); };
$("puSave").onclick = async () => {
  if (puBusy) return; const lines = [...puQty].map(([key, qty]) => ({ key, qty: Number(qty) }));
  if (lines.some((l) => !(l.qty > 0))) { $("puMsg").textContent = "Type how many you pulled, or uncheck it."; return; }
  puBusy = true; puBtn(); $("puMsg").textContent = "";
  try { const r = await rpc("pull_save", { p: { id: puId, order: puIt.id, lines } }); const miss = r.not_counted ?? [];
    toast(miss.length ? `Marked pulled. Our count was short on ${miss.length} of them, so count those bins when you can.` : "Marked pulled and taken out of stock."); await openPull(puIt); await loadPulls();
  } catch (e) { $("puMsg").textContent = e.message; } finally { puBusy = false; puBtn(); }
};

// ---------- Scanning (Tyler 12/27). Kanban cards already on the shelves, bin and part labels, POs, part numbers on boxes. ----------
let scanDet = null, scanStream = null, scanMode = "go", scanLast = "", scanAt = 0, scanRun = 0, puHit = null, binIt = null;
const skey = (t) => String(t ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
async function invFor(id, op) {
  await loadInventory(); if (!inv.can_see) throw new Error("You aren't set up to see inventory. Ask Tyler.");
  const i = inv.items.find((x) => x.id === id); if (!i) throw new Error("That part isn't in inventory anymore.");
  for (const d of ["kbDlg", "binDlg"]) if ($(d).open) $(d).close();
  openInv(i); if (op && inv.can_enter && (op === "count" || i.on_hand > 0)) invPick(op); else if (op && op !== "count" && inv.can_enter) $("invMsg").textContent = "Our count says there are none. Count it first.";
}
async function scanReader() {
  if (scanDet) return scanDet;
  const want = ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a", "upc_e", "data_matrix", "itf"];
  let D = window.BarcodeDetector; const have = D ? await D.getSupportedFormats().catch(() => []) : [];
  if (!have.includes("qr_code")) D = (await import("https://esm.sh/barcode-detector@3.0.8/ponyfill")).BarcodeDetector; // iPhones and Windows
  return (scanDet = new D({ formats: have.includes("qr_code") ? want.filter((f) => have.includes(f)) : want }));
}
function scanStop() { scanRun++; scanStream?.getTracks().forEach((t) => t.stop()); scanStream = null; $("scanVid").srcObject = null; }
async function openScan(mode = "go") {
  scanMode = mode; scanLast = ""; $("scanMsg").textContent = ""; $("scanFound").replaceChildren(); $("scanText").value = "";
  $("scanTitle").textContent = mode === "pull" ? "Scan the parts you're pulling" : mode === "place" ? `Scan where ${binNo(binIt)} goes` : mode === "wo" || mode === "clock" ? "Scan the work order" : "Scan"; if (mode === "station") stns().then((b) => { $("scanTitle").textContent = b.scanTitle(); }); if (mode === "step") board().then((b) => { $("scanTitle").textContent = b.scanTitle(); }); scanQuick = false; $("scanHint").textContent = "Starting the camera…"; show("scanCam", true);
  if (!$("scanDlg").open) $("scanDlg").showModal();
  const run = ++scanRun; if (mode === "go") Promise.all([kb ? null : kbLoad(), $("inventoryTab").hidden ? null : loadInventory()]).catch(() => {});
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("none");
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false });
    if (run !== scanRun) return s.getTracks().forEach((t) => t.stop());
    scanStream = s; $("scanVid").srcObject = s; await $("scanVid").play(); const det = await scanReader();
    if (run !== scanRun) return; $("scanHint").textContent = "Point it at the code on a card, bin label or box.";
    while (run === scanRun) {
      try { const seen = await det.detect($("scanVid")), hit = seen.find((x) => x.rawValue?.startsWith(APP_URL)) ?? seen[0]; /* our own code wins when a label has several */ if (run !== scanRun) return;
        if (hit?.rawValue && !(hit.rawValue === scanLast && Date.now() - scanAt < 3000)) { scanLast = hit.rawValue; scanAt = Date.now(); navigator.vibrate?.(60); await scanGot(hit.rawValue); } } catch {}
      await new Promise((r) => setTimeout(r, 180));
    }
  } catch (e) { if (run !== scanRun) return; scanStop();
    show("scanCam", false); $("scanMsg").textContent = e.name === "NotAllowedError" ? "The camera is blocked. Allow it for reidshop.com in your browser settings, or type the code." : e.name === "NotFoundError" || e.message === "none" ? "No camera here. Type the code or use a hand scanner." : "The camera didn't start. Type the code instead."; $("scanText").focus(); }
}
function scanFindPart(code) {
  const k = skey(code); if (k.length < 4) return [];
  const same = inv.items.filter((i) => skey(i.part) === k || skey(i.maker) === k); if (same.length) return same;
  return k.length >= 6 ? inv.items.filter((i) => skey(i.name).includes(k)) : [];
}
// Box off the receiving shelf: scan the box, then the shelf, and it's ready for the next box.
let scanQuick = false, scanBox = null;
function scanPlace(box) { binIt = scanBox = box; scanMode = "place"; scanQuick = true; $("scanTitle").textContent = `Scan where ${binNo(box)} goes`; $("scanMsg").textContent = ""; scanHolding(); }
function scanHolding() { if (!scanQuick) return; const b = scanBox; fill($("scanFound"), el("div", { className: "card scan-ok" }, el("b", { textContent: `Got ${binNo(b)}. ${b.at && b.at !== "RECEIVING" ? `It's ${atText(b.at)}. To move it, scan the new shelf.` : "Now scan the shelf."}` }), ...b.lines.slice(0, 3).map((l) => el("div", { className: "small", textContent: `${qtyTxt(l.qty, l.unit)} ${l.description}` })),
  $("inventoryTab").hidden ? null : el("button", { className: "link small", textContent: "Open this box instead", onclick: () => { scanStop(); $("scanDlg").close(); openBin(b.id).catch((e) => toast(e.message)); } }))); }
async function scanGot(raw) {
  const t = String(raw).trim(), up = t.toUpperCase(); if (!t) return; $("scanMsg").textContent = ""; $("scanFound").replaceChildren();
  const done = () => { scanStop(); $("scanDlg").close(); }, card = up.match(/(?:^|\/|=)(KB\d{5})(?:$|[?#&/])/)?.[1], ours = t.startsWith(APP_URL) ? t.slice(APP_URL.length) : null, link = new URLSearchParams((ours ?? "").replace(/^\??#/, ""));
  if (!kb) await kbLoad().catch(() => {}); if (!inv.items.length && !$("inventoryTab").hidden) await loadInventory().catch(() => {});
  if (rcv.can_see === undefined && !$("receivingTab").hidden) await loadReceiving().catch(() => {});
  const noInv = $("inventoryTab").hidden; // most people can receive and put boxes away, but don't have Inventory
  const c = card ? kb?.cards.find((x) => x.card === card) : null;
  const spot = (link.get("loc") ?? up).toUpperCase(), isSpot = /^BLD\d+-/.test(spot) || spot === "RECEIVING";
  const bn = Number(up.match(/^(?:BIN\s+)?B-?0*(\d{1,5})$/)?.[1]), binId = link.get("bin") ?? (bn ? inv.locations.find((l) => l.no === bn)?.id ?? await rpc("box_by_no", { p_no: bn }).catch(() => null) : null);
  if (scanMode === "clock") return (await ckl()).scanned(t, done);
  if (scanMode === "wo") return outFound(link.get("wo") ?? link.get("job") ?? t);
  if (scanMode === "station") return (await stns()).scanned(link.get("wo") ?? link.get("job") ?? t, $("scanFound"), $("scanMsg"));
  if (scanMode === "step") return (await board()).scanned(link.get("wo") ?? link.get("job") ?? t, $("scanFound"), $("scanMsg"));
  if (link.get("piece") && scanMode === "go") { if (await (await rmM()).exact(link.get("piece"))) return done(); $("scanMsg").textContent = "That part isn't in Microvellum anymore."; return; }
  if (scanMode === "place" && !(binId && binId === binIt.id)) {
    const at = isSpot ? spot : inv.locations.find((l) => l.id === binId && !l.box)?.at; // a shelf label, or a bin that lives on that shelf
    if (binId && !at) { const other = (await rpc("box_labels", { p_receipt: null, p_bin: binId }))[0]; if (other?.full) return scanPlace(other); }
    if (!at) { $("scanMsg").textContent = "That isn't a shelf label. Scan the one on the shelf."; scanHolding(); return; }
    try { await rpc("bin_place", { p_bin: binIt.id, p_address: at }); } catch (e) { $("scanMsg").textContent = e.message; scanHolding(); return; }
    const was = binIt; if (!scanQuick) { done(); await openBin(was.id); toast(`${binNo(was)} is ${atText(at)}.`); return; }
    scanMode = "go"; $("scanTitle").textContent = "Scan"; fill($("scanFound"), el("div", { className: "card scan-ok" }, el("b", { textContent: `✓ ${binNo(was)} is ${atText(at)}` }), el("div", { textContent: "Scan the next box, or close if you're done." }))); if (!noInv) loadInventory().catch(() => {}); return;
  } else if (scanMode === "place") { scanHolding(); return; }
  if (scanMode === "pull") {
    const ids = link.get("part") ? [link.get("part")] : binId ? inv.items.filter((i) => (i.bins ?? []).some((b) => b.id === binId)).map((i) => i.id) : c?.item ? [c.item] : scanFindPart(t).map((i) => i.id), k = skey(c?.part ?? t);
    const l = puD.lines.find((x) => (card && x.card === card) || (x.item && ids.includes(x.item)) || (k.length >= 4 && skey(x.part) === k));
    if (!l) { $("scanMsg").textContent = `${c?.name ?? (link.get("part") ? "That part" : t)} isn't on this pull list.`; return; }
    if (puLeft(l) <= 0) { $("scanMsg").textContent = `${l.name} is already pulled.`; return; }
    if (!puQty.has(l.key)) puQty.set(l.key, puLeft(l)); puHit = l.key; drawPull();
    $("puLines").querySelector(".hit")?.scrollIntoView({ block: "center" });
    fill($("scanFound"), el("div", { className: "card scan-ok" }, el("b", { textContent: `✓ ${l.name}` }), el("div", { textContent: `Take ${invN(puQty.get(l.key))}${l.bins ? ` from ${l.bins}` : ""}. ${puQty.size} checked. Scan the next one, or close to finish.` }))); return;
  }
  if (card) { if (!c) { $("scanMsg").textContent = `Card ${card} isn't in the list.`; return; } done(); return kbCard(c.card); }
  if (binId) {
    const box = (await rpc("box_labels", { p_receipt: null, p_bin: binId }).catch(() => []))[0];
    if (box && (!box.full || !box.active)) { $("scanMsg").textContent = `${binNo(box)} is empty. Peel the label off.`; return; }
    if (box && (box.at === "RECEIVING" || noInv) && (inv.can_enter || rcv.can_enter)) return scanPlace(box);
    if (noInv) { $("scanMsg").textContent = "That bin isn't a delivery box. You need Inventory to open it. Ask Tyler."; return; }
    done(); return openBin(binId).catch((e) => toast(e.message));
  }
  if (isSpot && noInv) { $("scanMsg").textContent = "That's a shelf. Scan the box first, then the shelf."; return; }
  if (isSpot) { done(); return openLoc(spot).catch((e) => toast(e.message)); }
  { const wo = link.get("wo") && !link.get("wo").startsWith("mv:") ? link.get("wo") : /^(?:P-)?\d\d-\d{3,4}-\d{1,3}[A-Z]?$/.test(up) ? up : null;
  if (wo) { const b = await board(); try { await b.open(wo); scanStop(); $("scanDlg").close(); } catch (e) { $("scanMsg").textContent = e.message; } return; } }
  if (ours != null && ours.includes("#")) { done(); location.hash = ours.slice(ours.indexOf("#")); return; }
  const po = up.match(/^(?:PO[- ]?)?(\d{6})$/)?.[1];
  if (po) { await loadReceiving().catch(() => {}); const p = rcv.open?.find((x) => x.po_number === `PO-${po}`); if (p) { done(); return openReceive(p); } if (/^PO/.test(up)) { $("scanMsg").textContent = `PO-${po} isn't waiting to be received.`; return; } }
  const bins = inv.locations.filter((l) => l.area && l.name.toUpperCase() === up.replace(/^BIN\s+/, "")); if (bins.length) { done(); return openBin(bins[0].id); }
  const parts = scanFindPart(t), k = skey(t), cards = (kb?.cards ?? []).filter((x) => !x.old && k.length >= 4 && skey(x.part) === k);
  if (parts.length === 1) { done(); return openInv(parts[0]); }
  if (!parts.length && cards.length === 1) { done(); return kbCard(cards[0].card); }
  if (parts.length + cards.length > 1) return fill($("scanFound"), el("h3", { textContent: "Which one?" }), ...parts.slice(0, 8).map((i) => el("button", { className: "card inv", onclick: () => { done(); openInv(i); } }, el("div", { className: "body" }, el("b", { textContent: i.name }), el("div", { className: "soft small", textContent: `${invQty(i, i.on_hand)} in stock` })))),
    ...cards.slice(0, 8).map((x) => el("button", { className: "card inv", onclick: () => { done(); kbCard(x.card); } }, el("div", { className: "body" }, el("b", { textContent: x.name }), el("div", { className: "soft small", textContent: `Kanban card ${x.card}` })))));
  if (/^\*?[0-9A-Z]{8}\*?$/.test(up) && await (await rmM()).scanned(up)) return done(); // the label on a part
  $("scanMsg").textContent = `I don't know "${t.slice(0, 60)}". Try the kanban card, the bin label or the label on a part${/^https?:/i.test(t) ? "" : ", or search for it in Inventory"}.`;
}
$("scanBtn").onclick = () => openScan();
// ---------- Find anything ----------
let fdMod = null; const fd = () => (fdMod ??= import(`./find.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc,
  screens: () => [...document.querySelectorAll("#tabs .gbox button:not([hidden])")].map((b) => ({ name: b.querySelector(".lbl").textContent, about: ABOUT[b.dataset.list ? `list_${b.dataset.list}` : b.dataset.tab ?? "chart"] ?? "", open: () => b.click() })),
  go: (k, r) => Promise.resolve(({ job: () => { tab("jobs"); return openJob(r.id); }, wo: () => board().then((b) => b.open(r.id)), task: () => openTask(r.id), mat: () => { tab("lists"); return ml().then((s) => s.open(r.id)); }, kanban: () => kbCard(r.id), po: () => tab("buying"),
    lead: async () => { tab("sales"); return (await sales()).open(r.id); }, txn: () => openTxn(r.id), vendor: () => $("billsTab").hidden ? null : tab("bills"), file: () => tab("cabinet").then(() => cab()).then((c) => c.openFile(r.id)), howto: async () => { await tab("howto"); (await howM()).show(r.t); } })[k]?.()).catch((e) => toast(e.message)) })).catch((e) => { fdMod = null; toast("Search didn't load. Refresh and try again."); throw e; }));
$("findBtn").onclick = () => fd().then((f) => f.open()).catch(() => {});
document.addEventListener("keydown", (e) => { if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || !state.me || document.querySelector("dialog[open]") || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return; e.preventDefault(); $("findBtn").click(); });
$("puScan").onclick = () => openScan("pull");
$("scanClose").onclick = () => $("scanDlg").close();
$("scanDlg").addEventListener("close", scanStop);
document.addEventListener("visibilitychange", () => { if (document.hidden && $("scanDlg").open) $("scanDlg").close(); });
$("scanText").onkeydown = (e) => { if (e.key !== "Enter") return; e.preventDefault(); const v = $("scanText").value; $("scanText").value = ""; scanGot(v).catch((x) => { $("scanMsg").textContent = x.message; }); };

// ---------- Check out to a work order: scan the box or part, type how many, scan the work order. ----------
let outIt = null, outTo = null, outId = null, outBusy = false, outSeq = 0;
function openOut(i, bin) {
  outIt = i; outTo = null; outId = crypto.randomUUID(); const bins = (i.bins ?? []).filter((b) => b.qty > 0).sort((a, b) => b.qty - a.qty);
  $("outWhat").textContent = i.name; fill($("outBin"), ...bins.map((b) => el("option", { value: b.id ?? "", textContent: `${invBinName(b)}: ${invQty(i, b.qty)}` }))); if (bin) $("outBin").value = bin; show("outBinL", bins.length > 1);
  $("outQty").value = $("outFind").value = $("outMsg").textContent = ""; $("outHits").replaceChildren(); outUpd(); $("outDlg").showModal(); $("outQty").focus();
}
const outUpd = () => { $("outSave").disabled = outBusy || !outTo || !(Number($("outQty").value) > 0); };
const outWords = (w) => [w.kind === "pull" ? "Hardware list" : w.kind === "wo" ? "Work order" : "Whole job", w.kind !== "job" && w.job, w.job_name].filter(Boolean).join(" · ");
function outPick(w) { outTo = w; fill($("outHits"), el("div", { className: "card scan-ok" }, el("b", { textContent: `✓ ${w.name}` }), el("div", { className: "soft small", textContent: outWords(w) }))); $("outMsg").textContent = ""; outUpd(); }
async function outLook(t) {
  const s = ++outSeq; outTo = null; outUpd(); const r = await rpc("wo_find", { p_text: t }); if (s !== outSeq) return; $("outMsg").textContent = "";
  if (r.length === 1) return outPick(r[0]);
  fill($("outHits"), r.length ? el("p", { className: "small", textContent: "Which one?" }) : null, ...r.map((w) => el("button", { className: "card inv", onclick: () => outPick(w) }, el("div", { className: "body" }, el("b", { textContent: w.name }), el("div", { className: "soft small", textContent: outWords(w) })))));
  if (!r.length) $("outMsg").textContent = `No work order matches "${t.slice(0, 40)}".`;
}
async function outFound(t) { scanStop(); $("scanDlg").close(); await outLook(t).catch((e) => { $("outMsg").textContent = e.message; }); }
$("outScan").onclick = () => openScan("wo");
$("outFind").oninput = () => { clearTimeout(outLook.t); const v = $("outFind").value.trim(); if (v.length < 4) { outSeq++; outTo = null; $("outHits").replaceChildren(); outUpd(); return; } outLook.t = setTimeout(() => outLook(v).catch((e) => { $("outMsg").textContent = e.message; }), 350); };
$("outQty").oninput = outUpd; $("outClose").onclick = () => $("outDlg").close();
$("outSave").onclick = async () => {
  if (outBusy) return; outBusy = true; outUpd(); $("outMsg").textContent = ""; const n = Number($("outQty").value);
  try { const r = await rpc("check_out", { p: { id: outId, item: outIt.id, bin: $("outBin").value || null, qty: n, kind: outTo.kind, to: outTo.id } });
    $("outDlg").close(); toast(r.again ? "Already saved." : `${invQty(outIt, n)} checked out to ${r.to}.${r.on_list ? r.list_left > 0 ? ` That list needs ${invN(r.list_left)} more.` : " That's all it needs." : ""}`);
    await loadInventory(); if ($("binDlg").open && binIt) { if (inv.locations.some((l) => l.id === binIt.id)) await openBin(binIt.id); else $("binDlg").close(); }
  } catch (e) { $("outMsg").textContent = e.message; } finally { outBusy = false; outUpd(); }
};

// ---------- Bins: what's in one, count it all, make new ones, print labels ----------
const binLabel = (l) => ({ label: binNo(l), sub: l.name !== binNo(l) ? `was ${l.name}` : "", url: `${APP_URL}#bin=${l.id}` });
const locWords = (a) => { if (a === "RECEIVING") return "Receiving shelf"; const m = String(a).match(/ROW(\d+)-BAY(\d+)(?:-SF(\d+)-BIN(\d+))?/); return m ? `Row ${m[1]}, bay ${m[2]}${m[3] ? `, shelf ${m[3]}, bin spot ${m[4]}` : ""}` : a; };
const locLabel = (a) => ({ label: atShort(a).replaceAll("-", " "), sub: a, url: `${APP_URL}#loc=${a}` });
const locAll = (r, bay, sf) => { const out = [], n = (k) => Array.from({ length: k }, (_, i) => i + 1), base = `BLD${r.building}-${r.owner}-${r.kind}-ROW${r.row_no}-BAY`;
  for (const b of bay ? [bay] : n(r.bays)) if (!r.shelves) out.push(base + b); else for (const s of sf ? [sf] : n(r.shelves)) for (const k of n(r.bins)) out.push(`${base}${b}-SF${s}-BIN${k}`); return out; };
// Row, bay, shelf (and spot) pickers built from Tyler's rack layout
function locPick(one, onchange) {
  const rows = inv.rows ?? [], sel = (l) => el("select", { ariaLabel: l }), row = sel("Row"), bay = sel("Bay"), sf = sel("Shelf"), sp = sel("Bin spot"), cur = () => rows[Number(row.value)];
  const opts = (s, n, w) => fill(s, one ? null : el("option", { value: "", textContent: `Every ${w}` }), ...Array.from({ length: n }, (_, i) => el("option", { value: i + 1, textContent: `${w[0].toUpperCase()}${w.slice(1)} ${i + 1}${w === "shelf" && i === 0 ? " (bottom)" : ""}` })));
  const re = () => { const r = cur(); if (!r) return; opts(bay, r.bays, "bay"); opts(sf, r.shelves, "shelf"); opts(sp, r.bins, "bin spot"); sf.hidden = !r.shelves; sp.hidden = !one || !r.shelves || r.bins < 2; onchange?.(); };
  fill(row, ...rows.map((r, i) => el("option", { value: i, textContent: `Row ${r.row_no}: ${r.place}` }))); row.onchange = re; bay.onchange = sf.onchange = sp.onchange = () => onchange?.();
  return { ui: el("div", { className: "row loc-pick" }, row, bay, sf, sp), start: re, get: () => { const r = cur(); if (!r) return []; const l = locAll(r, Number(bay.value), Number(sf.value)); return one && r.shelves ? [l[Number(sp.value) - 1]] : l; } };
}
async function openLoc(a) {
  a = a.toUpperCase(); await loadInventory(); if (!inv.can_see) throw new Error("You aren't set up to see inventory. Ask Tyler.");
  const here = inv.locations.filter((l) => l.at === a); if (here.length === 1) return openBin(here[0].id);
  binIt = null; binRows.clear(); $("binMsg").textContent = ""; $("binTitle").textContent = locWords(a);
  fill($("binBody"), el("p", { className: "soft small", textContent: a }), here.length ? el("h3", { textContent: "Bins here" }) : el("p", { textContent: "No bin is here yet. Scan a bin, tap Change location, then scan this spot." }),
    ...here.map((l) => el("button", { className: "card inv", onclick: () => openBin(l.id).catch((e) => toast(e.message)) }, el("div", { className: "body" }, el("b", { textContent: binNo(l) }), el("div", { className: "soft small", textContent: inv.items.filter((i) => (i.bins ?? []).some((b) => b.id === l.id)).map((i) => i.name).slice(0, 4).join(", ") || (l.box ? "Things we don't count. Tap to see." : "Empty") })))));
  if (!$("binDlg").open) $("binDlg").showModal();
}
const binRows = new Map(); // part id -> { v, id }: typed counts not saved yet
async function openBin(id) {
  await loadInventory(); if (!inv.can_see) throw new Error("You aren't set up to see inventory. Ask Tyler.");
  const l = inv.locations.find((x) => x.id === id); if (!l) throw new Error("That bin wasn't found.");
  const box = l.box ? (await rpc("box_labels", { p_receipt: null, p_bin: id }).catch(() => []))[0] : null;
  if (binIt?.id !== id) binRows.clear(); binIt = { ...l, info: box }; $("binMsg").textContent = ""; $("binTitle").textContent = `${l.box ? "Box" : "Bin"} ${binNo(l)}`; binDraw(); if (!$("binDlg").open) $("binDlg").showModal();
}
function binDraw() {
  const l = binIt, can = inv.can_enter, inBin = (i) => (i.bins ?? []).find((b) => b.id === l.id), here = inv.items.filter((i) => inBin(i)), added = [...binRows.keys()].map((k) => inv.items.find((i) => i.id === k)).filter((i) => i && !inBin(i));
  const save = el("button", { className: "btn ok", textContent: "Save counts", onclick: () => binSave(save) }), upd = () => { save.disabled = ![...binRows.values()].some((r) => r.v !== ""); };
  const row = (i) => { const have = Number(inBin(i)?.qty ?? 0), inp = el("input", { type: "number", min: "0", step: "any", inputMode: "decimal", placeholder: "Count", ariaLabel: `Count of ${i.name}`, value: binRows.get(i.id)?.v ?? "", oninput: () => { const r = binRows.get(i.id) ?? { id: crypto.randomUUID() }; r.v = inp.value; binRows.set(i.id, r); upd(); } });
    return el("div", { className: "pu" }, el("button", { className: "body bin-name", onclick: () => invFor(i.id).catch((e) => toast(e.message)) }, el("b", { textContent: i.name }), el("div", { className: "soft small", textContent: [i.part, `we have ${invQty(i, have)}`].filter(Boolean).join(" · ") })), can && have > 0 ? el("button", { className: "chip", textContent: "Check out", onclick: () => openOut(i, l.id) }) : null, can ? inp : el("b", { textContent: invN(have) })); };
  const find = el("input", { placeholder: "Something else in this bin? Type its name or part number", autocomplete: "off" }), hits = el("div");
  find.oninput = () => { const w = find.value.toLowerCase().split(/\s+/).filter(Boolean); fill(hits, ...(find.value.trim().length < 2 ? [] : inv.items.filter((i) => !inBin(i) && !binRows.has(i.id) && w.every((x) => `${i.name} ${i.part ?? ""} ${i.maker ?? ""}`.toLowerCase().includes(x))).slice(0, 8).map((i) => el("button", { className: "chip", textContent: i.name.slice(0, 70), onclick: () => { binRows.set(i.id, { v: "", id: crypto.randomUUID() }); binDraw(); [...$("binBody").querySelectorAll("input[type=number]")].at(-1)?.focus(); } })))); };
  const spotUi = el("div", { hidden: true }), where = el("div", { className: "card" }, el("div", { className: "row between" }, el("div", {}, el("b", { textContent: l.at ? locWords(l.at) : "No location yet" }), el("div", { className: "soft small", textContent: [l.at, l.name !== binNo(l) && `Innergy calls it ${l.name}`].filter(Boolean).join(" · ") })),
    can ? el("button", { className: "chip", textContent: l.at ? "Change location" : "Set location", onclick: () => { spotUi.hidden = !spotUi.hidden; } }) : null), spotUi);
  const lp = locPick(true), put = (a) => rpc("bin_place", { p_bin: l.id, p_address: a }).then(() => openBin(l.id), (e) => { $("binMsg").textContent = e.message; });
  fill(spotUi, el("div", { className: "row" }, el("button", { className: "btn", textContent: "Scan the shelf label", onclick: () => openScan("place") })), lp.ui, el("div", { className: "row" }, el("button", { className: "btn ok", textContent: "Put it here", onclick: () => put(lp.get()[0]) }), l.at ? el("button", { className: "link", textContent: "Take its location off", onclick: () => put(null) }) : null)); lp.start();
  const bx = l.info, loose = bx?.lines.filter((x) => !x.counted) ?? [];
  const came = bx ? el("div", { className: "card" }, el("b", { textContent: `${bx.po} · ${bx.vendor ?? ""}` }), el("div", { className: "soft small", textContent: [bx.job && `Job ${bx.job}${bx.job_name ? ` ${bx.job_name}` : ""}`, `came in ${when(bx.came)}`, bx.by].filter(Boolean).join(" · ") }), ...bx.lines.map((x) => el("div", { className: "small", textContent: `${qtyTxt(x.qty, x.unit)} ${x.description}` })),
    el("div", { className: "row small" }, el("button", { className: "link", textContent: "Print its label", onclick: () => boxPrint([bx]).catch((e) => toast(e.message)) }), loose.length && can && !here.length ? el("button", { className: "link", textContent: "This box is empty", onclick: () => rpc("box_empty", { p_bin: l.id }).then(() => { $("binDlg").close(); toast(`${binNo(l)} is done.`); loadInventory().catch(() => {}); }, (e) => { $("binMsg").textContent = e.message; }) }) : null)) : null;
  fill($("binBody"), where, came, el("p", { className: "soft small", textContent: `${can ? "Type what you count. Leave the rest blank and they won't change." : "Tap a part to open it."}` }),
    ...(here.length + added.length ? [...here, ...added].map(row) : [el("p", { textContent: loose.length ? "We don't keep a count of what's in this box." : "Nothing is counted in this bin yet." })]), can ? find : null, can ? hits : null,
    el("div", { className: "row between", style: "margin-top:14px" }, bx ? el("span") : el("button", { className: "btn ghost", textContent: "Print this bin's label", onclick: () => showQr(`Bin ${binNo(l)}`, [binLabel(l)]).catch((e) => toast(e.message)) }), can ? save : null)); upd();
}
async function binSave(btn) {
  const todo = [...binRows].filter(([, r]) => r.v !== ""); if (todo.some(([, r]) => !(Number(r.v) >= 0))) { $("binMsg").textContent = "Check the counts."; return; }
  btn.disabled = true; $("binMsg").textContent = ""; let n = 0, same = 0, bad = null;
  for (const [item, r] of todo) { try { const x = await rpc("inventory_save", { p: { id: r.id, item, op: "count", qty: Number(r.v), bin: binIt.id, note: `Counted bin ${binNo(binIt)}` } }); x.same ? same++ : n++; binRows.delete(item); } catch (e) { bad = e.message; break; } }
  await loadInventory(); binDraw(); if (bad) $("binMsg").textContent = `${n + same} saved, then it stopped: ${bad}`; else toast(`${n} count${n === 1 ? "" : "s"} changed${same ? `, ${same} already right` : ""}.`);
}
$("binClose").onclick = () => $("binDlg").close();
$("binsBtn").onclick = async () => {
  if (!inv.locations.length) await loadInventory(); binIt = null; binRows.clear(); $("binMsg").textContent = ""; $("binTitle").textContent = "Bins and labels";
  const bins = inv.locations.filter((l) => l.area && !l.box), pick = new Set(), list = el("div", { className: "bin-pick" });
  const print = el("button", { className: "btn ok", textContent: "Print labels", disabled: true, onclick: () => showQr("Bin labels", bins.filter((b) => pick.has(b.id)).map(binLabel)).catch((e) => toast(e.message)) });
  const upd = () => { print.disabled = !pick.size; print.textContent = pick.size ? `Print ${pick.size} bin label${pick.size === 1 ? "" : "s"}` : "Print bin labels"; };
  const draw = () => { fill(list, ...bins.slice().sort((a, b) => a.no - b.no).map((b) => el("div", {}, el("input", { type: "checkbox", ariaLabel: `Label for ${binNo(b)}`, checked: pick.has(b.id), onchange: (e) => { e.target.checked ? pick.add(b.id) : pick.delete(b.id); upd(); } }), el("button", { className: "link", onclick: () => openBin(b.id).catch((e) => toast(e.message)) }, binNo(b), el("div", { className: "soft small", textContent: b.at ? atShort(b.at) : b.name !== binNo(b) ? b.name : "no location" }))))); upd(); };
  const count = el("input", { type: "number", min: 1, max: 60, value: 10, inputMode: "numeric", ariaLabel: "How many new bins", style: "width:90px" });
  const add = el("button", { className: "btn", textContent: "Make new bins", onclick: async () => { add.disabled = true; $("binMsg").textContent = ""; try { const r = await rpc("bins_new", { p_count: Number(count.value) }); await loadInventory(); bins.splice(0, bins.length, ...inv.locations.filter((l) => l.area && !l.box)); pick.clear(); r.ids.forEach((i) => pick.add(i)); draw(); toast(`Made ${r.ids.length}. They're checked to print.`); } catch (e) { $("binMsg").textContent = e.message; } add.disabled = false; } });
  const locBtn = el("button", { className: "btn ok", onclick: () => showQr("Location labels", lp.get().map(locLabel)).catch((e) => toast(e.message)) }), lp = locPick(false, () => { const n = lp.get().length; locBtn.textContent = `Print ${n} location label${n === 1 ? "" : "s"}`; });
  lp.start();
  fill($("binBody"), el("h3", { textContent: "Location labels, for the shelves" }), el("p", { className: "soft small", textContent: "The spot itself. These stay on the rack." }), lp.ui, el("div", { className: "row" }, locBtn, el("button", { className: "btn ghost", textContent: "Receiving shelf label", onclick: () => showQr("Receiving shelf", [{ label: "RECEIVING SHELF", sub: "New boxes wait here", url: `${APP_URL}#loc=RECEIVING` }]).catch((e) => toast(e.message)) })),
    el("h3", { textContent: "Bin labels, for the bins" }), el("p", { className: "soft small", textContent: "The bin's own number. It stays with the bin wherever you put it." }), inv.can_enter ? el("div", { className: "row" }, count, add) : null,
    el("div", { className: "row" }, el("button", { className: "link", textContent: "Check all", onclick: () => { bins.forEach((b) => pick.add(b.id)); draw(); } }), el("button", { className: "link", textContent: "Clear", onclick: () => { pick.clear(); draw(); } }), print), list);
  draw(); $("binDlg").showModal();
};

// ---------- How long will it take? ----------
const wk = (days) => days == null ? "–" : days < 9 ? `${Math.round(days)} work days` : `${(days / 6).toFixed(1)} weeks`;
function estText(e) {
  const parts = [];
  if (e.before_shop_days) parts.push(`${wk(e.before_shop_days)} before the shop (drawings, approval, material)`);
  if (e.queue_weeks != null) parts.push(`${e.queue_weeks} weeks of shop work already ahead of it (${e.queue_hours} h)`);
  if (e.own_weeks != null) parts.push(`about ${e.shop_hours} shop hours for this work (${e.own_weeks} weeks)`);
  else if (e.shop_hours != null) parts.push(`about ${e.shop_hours} shop hours for this work`);
  return parts;
}
function forecastLine(f) {
  const late = f.late_by_days;
  return el("div", { className: `card forecast ${late > 3 ? "warn" : ""}` },
    el("b", { textContent: `History says it ships about ${fmtDate(f.ship_by)} (${wk(f.total_days)} from today)` }),
    f.planned_end ? el("span", { className: "soft", textContent: ` · Innergy plan ${fmtDate(f.planned_end)}${late > 3 ? ` · about ${late} days later than planned` : late < -3 ? " · ahead of plan" : " · on plan"}` }) : null,
    el("div", { className: "soft small", textContent: [...estText(f), ...(f.notes ?? [])].join(" · ") }));
}
$("estGo").onclick = async () => {
  try {
    const e = await rpc("shop_estimate", { p_price: Number($("estPrice").value || 0), p_kind: $("estKind").value, p_design: $("estDesign").checked, p_exclude_job: null });
    const h = e.history;
    $("estOut").replaceChildren(el("div", { className: "card forecast" },
      el("div", { className: "big-n", textContent: `About ${wk(e.total_days)} · ships around ${fmtDate(e.ship_by)}` }),
      ...estText(e).map((t) => el("div", { textContent: `• ${t}` })),
      h ? el("div", { className: "soft small", textContent: `Our last 12 months of ${$("estKind").selectedOptions[0].textContent.toLowerCase()} work: usually ${wk(h.median)} from work order to shipped (fast ${wk(h.fast)}, slow ${wk(h.slow)}; ${h.n} work orders).` }) : null,
      e.rate_source ? el("div", { className: "soft small", textContent: `$${e.sales_per_hour} of work per shop hour, ${e.rate_source}.` }) : null,
      ...(e.notes ?? []).map((n) => el("div", { className: "warn small", textContent: n }))));
  } catch (er) { toast(er.message); }
};
async function loadLearned() {
  let l; try { l = await rpc("learned_times"); } catch (_) { return; }
  const names = { custom: "Custom jobs", rehau: "Rehau orders", install: "Installs", drafting: "Drafting" };
  $("capHours").value = l.settings?.hours_per_week ?? ""; $("capRate").value = l.settings?.sales_per_shop_hour ?? "";
  $("learnOut").replaceChildren(
    el("div", { textContent: "Work order to shipped, last 12 months:" }),
    ...Object.entries(l.lead_times ?? {}).map(([k, v]) => el("div", { className: "soft", textContent: `• ${names[k] ?? k}: usually ${wk(v.median)} (fast ${wk(v.fast)}, slow ${wk(v.slow)}), ${v.n} work orders` })),
    el("div", { textContent: `Days in each Innergy step (learning since ${fmtDate(String(l.history_from ?? "").slice(0, 10))}):` }),
    ...((l.steps ?? []).filter((s) => s.n >= 1).length ? l.steps.filter((s) => s.n >= 1).map((s) => el("div", { className: "soft", textContent: `• ${s.step}: ${s.median_days} days (${s.n} moves)` }))
      : [el("div", { className: "soft", textContent: "• Not enough step moves yet. This fills in as work orders move through Innergy." })]),
    el("div", { className: "soft", textContent: l.rate?.per_hour ? `Learned: $${l.rate.per_hour} of work per clocked shop hour (${l.rate.jobs} jobs, ${l.rate.hours} h).`
      : `Clocked shop hours on shipped jobs: ${l.rate?.hours ?? 0} h on ${l.rate?.jobs ?? 0} jobs. Needs 3 jobs with real hours to learn $ per hour.` }));
}
$("estBox").ontoggle = () => { if ($("estBox").open) loadLearned(); };
$("capSave").onclick = async () => {
  try { await rpc("shop_capacity_set", { p_hours_per_week: $("capHours").value === "" ? null : Number($("capHours").value), p_sales_per_hour: $("capRate").value === "" ? null : Number($("capRate").value) });
    toast("Saved."); loadLearned(); } catch (e) { toast(e.message); }
};


// ---------- Accept / can't take it / volunteer ----------
async function accept(id) { try { await rpc("task_accept", { p_task: id }); toast("Accepted. It's on your list."); await refresh(); if ($("taskDlg").open) openTask(id, true); } catch (e) { toast(e.message); } }
let decCtx = null;
function openDecline(t) {
  decCtx = { id: t.id, why: null };
  $("decTask").textContent = t.title; $("decTo").textContent = t.given_by ?? "whoever gave it (or a lead)";
  $("decNote").value = ""; $("decMsg").textContent = ""; $("decGo").disabled = true;
  fillPeople($("decWho"), true); $("decWho").value = "";
  document.querySelectorAll("#decWhy button").forEach((b) => b.classList.remove("on"));
  $("decDlg").showModal();
}
document.querySelectorAll("#decWhy button").forEach((b) => (b.onclick = () => {
  document.querySelectorAll("#decWhy button").forEach((x) => x.classList.toggle("on", x === b)); decCtx.why = b.dataset.why; $("decGo").disabled = false; }));
$("decGo").onclick = async () => {
  try { await rpc("task_decline", { p_task: decCtx.id, p_reason: decCtx.why, p_note: $("decNote").value.trim() || null, p_suggest: $("decWho").value || null });
    $("decDlg").close(); if ($("taskDlg").open) $("taskDlg").close(); toast("Sent back with your reason."); refresh(); }
  catch (e) { $("decMsg").textContent = e.message; }
};
async function volunteer(t) {
  try { const r = await rpc("task_volunteer", { p_task: t.id, p_note: null });
    toast({ taken: "It's yours.", offered: "Offered. A lead will OK it.", asked: `Asked ${t.assignee ?? "them"} if they want your help.`, mine: "It's already yours." }[r] ?? "Done.");
    refresh(); if ($("taskDlg").open) openTask(t.id, true); } catch (e) { toast(e.message); }
}

// ---------- Morning brief on My tasks ----------
async function loadBrief() {
  let b; try { b = await rpc("my_brief"); } catch (_) { return; }
  if (!b) return;
  { const on = new Set(state.tasks.map((t) => t.id)), n = new Date(), day = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`, whole = state.tasks.filter((t) => !on.has(t.parent_id)); // steps aren't counted beside their task
    b.late = whole.filter((t) => t.due_on && t.due_on < day).length; b.due_today = whole.filter((t) => t.due_on === day).length; }
  const bits = [b.to_accept ? `${b.to_accept} to accept` : null, b.asks ? `${b.asks} question${b.asks > 1 ? "s" : ""} for you` : null,
    b.late ? `${b.late} late` : null, b.due_today ? `${b.due_today} due today` : null, b.ready ? `${b.ready} ready to start` : null].filter(Boolean);
  const hr = new Date().getHours();
  fill($("brief"), el("b", { textContent: `${hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Evening"}, ${state.me.name.split(" ")[0]}. ` }),
    bits.length ? bits.join(" · ") : "Nothing waiting on you.",
    b.to_accept || b.asks ? el("button", { className: "link small", textContent: "See what needs you →", onclick: () => tab("needs") }) : null);
  show("brief", true);
}

// ---------- Links (#task=, #job=, #quick=, #needs) and QR codes ----------
// ---------- Accounting: read only, copied from QuickBooks and the bank ----------
const aDay = (s) => s ? new Date(`${s}T12:00`).toLocaleDateString([], { month: "short", day: "numeric", ...(s.slice(0, 4) === String(new Date().getFullYear()) ? {} : { year: "numeric" }) }) : "";
const aTile = (k, v, cls = "") => el("div", { className: `card tile ${cls}` }, el("div", { className: "soft small", textContent: k }), el("div", { className: "big-n", textContent: v }));
const aFresh = (at) => el("p", { className: "soft small", textContent: `Copied from QuickBooks ${when(at)}. It copies again every workday at 5:30 PM.` });
const aSection = (id, title, ...kids) => fill($(id), el("h2", { textContent: title }), ...kids);
let acctMod = null; // the bigger accounting pages load the first time one is opened
let hwMod = null; const hw = () => (hwMod ??= import(`./hw.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, fmtDate, openPart: (id) => invFor(id).catch((e) => toast(e.message)), canPart: () => !$("inventoryTab").hidden })).catch((e) => { hwMod = null; toast("That page didn't load. Try again."); throw e; }));
let cabMod = null; const cab = () => (cabMod ??= import(`./cab.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, sb, toast, money2, when, fmtDate, openTask, LEVELS })).catch((e) => { cabMod = null; toast("That page didn't load. Try again."); throw e; }));
const acct = () => (acctMod ??= import(`./acct.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, sb, toast, money, money2, when, aDay, aTile, aFresh, aSection, openJob, invoice, goTab: tab, openEntry: (k, id, start) => bks().then((b) => b.openEntry(k, id, start)) })).then((a) => { txnOpen = a.txnKey; return a; }).catch((e) => { acctMod = null; toast("That page didn't load. Try again."); throw e; }));
let bksMod = null; const bks = () => (bksMod ??= import(`./books.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, aFresh, aSection, goTab: (t) => { scrollTo(0, 0); return tab(t); }, invoice, acct, billReady: (box) => plans().then((p) => p.ready(box)), links: () => acctLinks, me: () => acctMe })).catch((e) => { bksMod = null; toast("That page didn't load. Try again."); throw e; }));
const openTxn = (k) => acct().then((a) => a.openTxn(k));
let lbMod = null; const partLabels = (wo, part) => (lbMod ??= import(`./labels.js?v=${BUILD}`).then((m) => m.default({ el, fill, rpc, toast, url: APP_URL })).catch((e) => { lbMod = null; throw e; })).then((m) => m.open(wo, part)).catch((e) => toast(e.message));
let rmMod = null; const rmM = () => (rmMod ??= import(`./remake.js?v=${BUILD}`).then((m) => m.default({ el, fill, rpc, toast, openTask, openJob: (id) => { tab("jobs"); return openJob(id); }, drawPart: (at, l) => mvM().then((x) => x.part(at, l)), labels: partLabels })).catch((e) => { rmMod = null; toast(e.message); throw e; }));
let pcMod = null; const pcM = () => (pcMod ??= import(`./pieces.js?v=${BUILD}`).then((m) => m.default({ el, fill, rpc, toast, openTask, remake: (w, p) => rmM().then((r) => r.open(w, p)) })).catch((e) => { pcMod = null; toast(e.message); throw e; }));
let omMod = null; const omM = () => (omMod ??= import(`./oldmail.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast })).catch((e) => { omMod = null; toast(e.message); throw e; }));
let crMod = null, crewId = null; const crM = () => (crMod ??= import(`./crew.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, openTask, desk: () => desk })).catch((e) => { crMod = null; toast(e.message); throw e; }));
let pmMod = null; const pmM = () => (pmMod ??= import(`./profitm.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, goTab: (t) => { if (!document.querySelector(`#tabs [data-tab="${t}"]`)) return toast("That page isn't on your menu."); scrollTo(0, 0); return tab(t); } })).catch((e) => { pmMod = null; toast(e.message); throw e; }));
let worthMod = null; const worthM = () => (worthMod ??= import(`./worth.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, openTxn, goTab: (t) => { scrollTo(0, 0); return tab(t); } })).catch((e) => { worthMod = null; toast(e.message); throw e; }));
let jobM = null; const jobMod = () => (jobM ??= import(`./jobbooks.js?v=${BUILD}`).then((m) => m.default({ planNext: (id) => plans().then((p) => p.next(id)), $, el, fill, rpc, toast, money, money2, day: aDay, openTxn, panel: moneyPanel, goTab: tab, openEntry: (k, id, start) => bks().then((b) => b.openEntry(k, id, start)), canBuy: () => !$("buyingTab").hidden })).catch((e) => { jobM = null; throw e; }));
let jobE = null; const jobEd = () => (jobE ??= import(`./jobedit.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, reload: () => { jobsCache = null; loadJobs().catch(() => {}); } })).catch((e) => { jobE = null; throw e; }));
let jobF = null; const jobFi = () => (jobF ??= import(`./jobfiles.js?v=${BUILD}`).then((m) => m.default({ talkOn, $, el, fill, rpc, sb, toast, when, LEVELS, openPaper: (id) => tab("cabinet").then(() => cab()).then((c) => c.openFile(id)) })).catch((e) => { jobF = null; throw e; }));
let boardMod = null; const board = () => (boardMod ??= import(`./board.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, openScan, goTab: tab, brief: (j, w) => jobFi().then((f) => f.brief(j, w)), stations: (wo) => stns().then((s) => s.open(wo)) })).catch((e) => { boardMod = null; toast("That page didn't load. Try again."); throw e; }));
let quickMod = null; const quickM = () => (quickMod ??= import(`./quickquote.js?v=${BUILD}`).then((m) => m.default({ el, fill, rpc, toast, money2, sales: () => sales() })).catch((e) => { quickMod = null; toast("That page didn't load. Try again."); throw e; }));
let mvMod = null; const mvM = () => (mvMod ??= import(`./mv.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, openJob: (id) => { tab("jobs"); return openJob(id); }, openTab: () => tab("mv"), build: BUILD, sb, scan: () => openScan(), labels: partLabels })).catch((e) => { mvMod = null; toast("That page didn't load. Try again."); throw e; }));
let webMod = null; const webM = () => (webMod ??= import(`./weborder.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, quick: quickM, sales: () => sales() })).catch((e) => { webMod = null; toast("That page didn't load. Try again."); throw e; }));
let salesMod = null; const sales = () => (salesMod ??= import(`./sales.js?v=${BUILD}`).then((m) => m.default({ BUILD, sb, openWrite, talkOn, story: (o) => import(`./story.js?v=${BUILD}`).then((x) => x.default({ $, el, fill, rpc, toast, sb, openTxn, openPaper: (id) => jobFi().then((f) => f.openFile(id)), ...o })), $, el, fill, rpc, toast, money, money2, when, day: aDay, openJob, files: jobFi, quick: quickM, follow: (box, id, again) => extra().then((x) => x.lead(box, id, again)).catch(() => {}) })).catch((e) => { salesMod = null; toast("That page didn't load. Try again."); throw e; }));
let coMod = null; const changes = () => (coMod ??= import(`./changes.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, when, day: aDay, openJob, sales, files: jobFi })).catch((e) => { coMod = null; throw e; }));
let supMod = null; const supM = () => (supMod ??= import(`./supply.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, sales, parts: () => rpc("inventory_list").then((r) => r?.items ?? []) })).catch((e) => { supMod = null; toast("That page didn't load. Try again."); throw e; }));
let howMod = null; const howM = () => (howMod ??= import(`./howto.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, sales, goTab: tab, guides: (S, T) => import(`./guides.js?v=${BUILD}`).then((g) => g.default({ el, S, T })), tabs: () => Object.fromEntries([...document.querySelectorAll("#tabs .gbox button[data-tab]")].filter((b) => !b.hidden).map((b) => [b.dataset.tab, { group: catName(b.closest(".gbox").id.slice(3)) }])) })).catch((e) => { howMod = null; toast("That page didn't load. Try again."); throw e; }));
let commMod = null; const commM = () => (commMod ??= import(`./comm.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2 })).catch((e) => { commMod = null; toast("That page didn't load. Try again."); throw e; }));
let dueMod = null; const dueM = () => (dueMod ??= import(`./due.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, day: aDay, sales, goTab: tab, count: dueN })).catch((e) => { dueMod = null; toast("That page didn't load. Try again."); throw e; }));
let rvMod = null; const reviewM = () => (rvMod ??= import(`./review.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, sales })).catch((e) => { rvMod = null; toast("That page didn't load. Try again."); throw e; }));
let inMod = null; const installs = () => (inMod ??= import(`./installs.js?v=${BUILD}`).then((m) => m.default({ BUILD, sb, openWrite, talkOn, changes, $, el, fill, rpc, toast, money2, when, day: aDay, openJob, sales, files: jobFi })).catch((e) => { inMod = null; throw e; }));
let sayM = null; const sayMod = () => (sayM ??= import(`./say.js?v=${BUILD}`).then((m) => m.default({ el, sb, toast, SR })).catch((e) => { sayM = null; throw e; }));
const talkOn = (ta, what, o) => { const spot = el("div"); sayMod().then((s) => spot.replaceWith(s.talk(ta, what, o))).catch(() => {}); return spot; };
for (const [id, what] of [["pMsg", () => `a message to coworkers on the task "${$("pTitle").textContent}"`], ["hNote", "a short note to a coworker who is getting this task"], ["nDetails", () => `the details of a new task called "${$("nTitle")?.value ?? ""}"`]]) if ($(id)) $(id).after(talkOn($(id), what));
$("msgNew").onclick = () => openWrite({}); $("jMail").onclick = () => openWrite({ job: openJobId, title: $("jTitle").textContent });
document.addEventListener("close", () => sayM?.then((s) => s.quiet()), true);
let askM = null; const asksM = () => (askM ??= import(`./asks.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, day: aDay, sb, openJob })).catch((e) => { askM = null; throw e; }));
let nextM = null; const nxt = () => (nextM ??= import(`./next.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openTask, changed: () => { if (!$("board").hidden) board().then((b) => b.load()).catch(() => {}); if (!$("jobs")?.hidden) loadJobs().catch(() => {}); } })).catch((e) => { nextM = null; throw e; }));
let storyMod = null; const story = () => (storyMod ??= import(`./story.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, sb, openTxn, openPaper: (id) => jobFi().then((f) => f.openFile(id)) })).catch((e) => { storyMod = null; throw e; }));
let jnMod = null; const jnM = () => (jnMod ??= import(`./journal.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, when })).catch((e) => { jnMod = null; toast("That page didn't load. Try again."); throw e; }));
let phMod = null; const phM = () => (phMod ??= import(`./photos.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, when, openJob, files: jobFi })).catch((e) => { phMod = null; toast("That page didn't load. Try again."); throw e; }));
let clMod = null; const clM = () => (clMod ??= import(`./calls.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, sb, openJob })).catch((e) => { clMod = null; toast("That page didn't load. Try again."); throw e; }));
let hlMod = null; const hlM = () => (hlMod ??= import(`./health.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, when })).catch((e) => { hlMod = null; toast("That page didn't load. Try again."); throw e; }));
let dayMod = null; const dayM = () => (dayMod ??= import(`./day.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, openTask, goTab: tab, stations: (wo) => stns().then((s) => s.open(wo)).catch((e) => toast(e.message)), flow: () => tab("flow") })).catch((e) => { dayMod = null; toast("That page didn't load. Try again."); throw e; }));
let flowMod = null; const flowM = () => (flowMod ??= import(`./flow.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, goTab: tab })).catch((e) => { flowMod = null; toast("That page didn't load. Try again."); throw e; }));
let stMod = null; const stns = () => (stMod ??= import(`./stations.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, openScan, goTab: tab })).catch((e) => { stMod = null; toast("That page didn't load. Try again."); throw e; }));
let ckMod = null; const ckl = () => (ckMod ??= import(`./clock.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, openJob, openScan, sales, mine: () => { if (curTab === "mine") loadMine().catch(() => {}); } })).catch((e) => { ckMod = null; toast("That page didn't load. Try again."); throw e; }));
let invMod = null; const invoice = (key) => (invMod ??= import(`./invoice.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, sb, rpc, toast, money2, day: aDay, when, sales })).catch((e) => { invMod = null; toast("That didn't load. Try again."); throw e; })).then((m) => m.open(key));
let payMod = null; const payapps = () => (payMod ??= import(`./payapp.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, money2, sales, openEntry: (k, id, start) => bks().then((b) => b.openEntry(k, id, start)) })).catch((e) => { payMod = null; throw e; }));
let planMod = null; const plans = () => (planMod ??= import(`./plan.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, money2, openJob, sales, openEntry: (k, id, start) => bks().then((b) => b.openEntry(k, id, start)) })).catch((e) => { planMod = null; throw e; }));
let exMod = null; const extra = () => (exMod ??= import(`./extra.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, money2, day: aDay, goTab: tab, sales, item: (id) => ml().then((x) => x.open(id)) })).catch((e) => { exMod = null; throw e; }));
let mtMod = null; const mats = () => (mtMod ??= import(`./materials.js?v=${BUILD}`).then((m) => m.default({ $, el, fill, rpc, toast, day: aDay, when, openJob, sales })).catch((e) => { mtMod = null; throw e; }));
let shipMod = null; const ship = () => (shipMod ??= import(`./shipping.js?v=${BUILD}`).then((m) => m.default({ held: () => nxt().then((n) => n.holds()), $, el, fill, rpc, sb, toast, money2, day: aDay, openJob, openFile: (id) => tab("cabinet").then(() => cab()).then((c) => c.openFile(id)), bill: (id) => jobMod().then((b) => b.bill(id)) })).catch((e) => { shipMod = null; toast("That page didn't load. Try again."); throw e; }));
async function loadOwing(id) {
  const us = id === "owed", title = us ? "Owed to us" : "Bills to pay"; let d; try { d = await rpc(us ? "acct_owed" : "acct_bills"); } catch (e) { return aSection(id, title, el("p", { className: "soft", textContent: e.message })); }
  const box = el("div"), q = el("input", { placeholder: us ? "Find a customer or invoice" : "Find a vendor or bill", ariaLabel: "Find", oninput: () => draw() });
  const draw = () => { const f = q.value.trim().toLowerCase(), gs = d.groups.filter((g) => !f || `${g.who} ${g.docs.map((x) => `${x.no} ${x.job ?? ""}`).join(" ")}`.toLowerCase().includes(f));
    fill(box, ...(gs.length ? gs.map((g) => el("details", { className: "card owe", open: !!f && gs.length < 4 }, el("summary", {}, el("span", { className: "body" }, el("b", { textContent: g.who }), el("span", { className: "soft small", textContent: ` ${g.docs.length} ${us ? "invoice" : "bill"}${g.docs.length > 1 ? "s" : ""}${notes[g.who] ? ` · ${WH[notes[g.who].what]}` : ""}` })), el("span", { className: "amt" }, el("b", { textContent: money2(g.bal) }), g.late > 0 ? el("span", { className: "neg small", textContent: g.late === g.bal ? "past due" : `${money2(g.late)} past due` }) : null)),
      noteBox(g), ...g.docs.map((x) => el("div", { className: "owe-row" }, el("span", { className: "body" }, x.k ? el("button", { className: "link", textContent: `${us ? "Invoice" : "Bill"} ${x.no ?? "(no number)"}`, onclick: () => openTxn(x.k) }) : `${us ? "Invoice" : "Bill"} ${x.no ?? "(no number)"}`, el("span", { className: "soft small", textContent: [x.job, `${aDay(x.dt)}`, x.days > 0 ? `${x.days} day${x.days > 1 ? "s" : ""} past due` : `due ${aDay(x.due)}`, x.bal < x.total ? `of ${money2(x.total)}` : null, x.wait ? "waiting to go into QuickBooks" : null].filter(Boolean).join(" · ") })), x.job_id ? el("button", { className: "link", textContent: "Open job", onclick: () => openJob(x.job_id) }) : null, el("b", { textContent: money2(x.bal) }))))) : [el("p", { className: "soft", textContent: f ? "Nothing matches." : "Nothing open." })])); };
  const notes = us ? await rpc("owe_notes").catch(() => ({})) : {}, WH = { remind: "Ask now", call: "Call them", fix: "Check first", wait: "Not yet", old: "Keep or write off?" };
  const noteBox = (g) => { const n = notes[g.who]; if (!n) return null; return el("div", { className: "owe-note" }, el("p", { className: "small" }, el("b", { textContent: `${WH[n.what]}: ` }), n.say), n.body ? el("button", { type: "button", className: "btn", textContent: n.what === "remind" ? "Look over the reminder" : "Look over a draft", onclick: () => openWrite({ title: n.subject }, { to: n.to ?? "", subject: n.subject, body: n.body }) }) : null, el("span", { className: "soft small", textContent: ` Claude read their emails and payments ${aDay(n.at.slice(0, 10))}` })); };
  const held = us ? await rpc("acct_held").catch(() => []) : [], heldBox = held.length ? el("details", { className: "card ak want" }, el("summary", {}, el("b", { textContent: `${money2(held.reduce((t, x) => t + x.amt, 0))} they paid that isn't on an invoice` })), el("p", { className: "soft small", textContent: "It sits in \"Deposits with no Invoice\" or as a credit in QuickBooks. Make the invoice, then match the payment to it." }),
    ...held.map((x) => el("div", { className: "ak-row" }, el("div", { className: "ak-b" }, el("b", { textContent: x.who }), x.since ? el("div", { className: "soft small", textContent: `last paid ${aDay(x.since)}` }) : null), el("div", { className: "ak-r" }, el("b", { textContent: money2(x.amt) }), x.job ? el("button", { className: "link small", textContent: "Open job", onclick: () => openJob(x.job.id) }) : null)))) : null;
  aSection(id, title, us ? null : (await acct()).billTabs("bills"), el("div", { className: "tiles" }, aTile(us ? "Open invoices" : "Open bills", money(d.total)), aTile("Past due", money(d.late), d.late > 0 ? "warn" : ""), us ? aTile("Over 90 days late", money(d.old), d.old > 0 ? "neg" : "") : aTile("Due in the next 7 days", money(d.week)), d.loose > 0 ? aTile(us ? "After payments not matched yet" : "After vendor credits", money(d.total - d.loose)) : null),
    heldBox, d.loose > 0 ? el("p", { className: "small", textContent: us ? `${money2(d.loose)} came in from customers but isn't matched to an invoice in QuickBooks yet.` : `Vendors owe us ${money2(d.loose)} in credits.` }) : null, aFresh(d.as_of), el("div", { className: "row" }, q), box); draw();
}
let bkAcct = null, bkRun = 0, bkMiss = false;
let bkSync = null, bkGo = null;
async function loadBank() {
  const books = el("div"), box = el("div"), cards = el("div", { className: "tiles" }), q = el("input", { placeholder: "Find a store, check number or amount", ariaLabel: "Find", oninput: () => { clearTimeout(q.t); q.t = setTimeout(go, 300); } });
  const tog = el("button", { className: "chip", hidden: true, onclick: () => { bkMiss = !bkMiss; go(); } });
  const go = async () => { const n = ++bkRun; let d; try { d = await rpc("acct_bank", { p_account: bkAcct, p_find: q.value }); } catch (e) { return fill(box, el("p", { className: "soft", textContent: e.message })); } if (n !== bkRun) return;
    const one = d.refresh && bkSync; fill(cards, ...d.accounts.map((a) => el("div", { className: "bk-acct" }, el("button", { className: `card tile pick${bkAcct === a.id ? " on" : ""}`, ariaPressed: String(bkAcct === a.id), onclick: () => { bkAcct = bkAcct === a.id ? null : a.id; go(); } }, el("div", { className: "soft small", textContent: `${a.bank} ${a.card ? "card" : "checking"} ${a.mask}` }), el("div", { className: "big-n", textContent: money2(a.bal) }), el("div", { className: "soft small", textContent: a.card ? `owed · ${money(a.avail)} left to spend` : "in the bank" }), el("div", { className: `small ${a.ok ? "soft" : "neg"}`, textContent: a.ok ? `bank's numbers from ${when(a.bank_at ?? a.at)}` : a.login ? `needs to be signed in to again · from ${when(a.bank_at ?? a.at)}` : `last check didn't work · from ${when(a.bank_at ?? a.at)}` }), a.checked ? el("div", { className: "soft small", textContent: `checked ${when(a.checked)}` }) : null), one ? el("button", { className: "link small bk-one", textContent: "Refresh this one", ariaLabel: `Refresh ${a.bank} ${a.mask}`, disabled: bkSync.busy, onclick: () => bkSync.run(a.id) }) : null)), ...(bkAcct ? [] : ["Citi card", "Mabrey"].map((n) => el("div", { className: "card tile bk-none" }, el("div", { className: "soft small", textContent: n }), el("div", { className: "soft", textContent: "not connected" }))))); if (bkSync) bkSync.hidden = !d.refresh;
    const miss = d.rows.filter((r) => r.in === "no").length; tog.hidden = !miss && !bkMiss; tog.textContent = bkMiss ? "Show everything" : `Not in the books yet (${miss})`; tog.classList.toggle("on", bkMiss); if (bkMiss) d.rows = d.rows.filter((r) => r.in === "no");
    let last = null; fill(box, ...(d.rows.length ? d.rows.flatMap((r) => { const head = r.dt !== last ? el("div", { className: "soft small bk-day", textContent: aDay(last = r.dt) }) : null;
      return [head, el("div", { className: "bk-line" }, el("button", { className: "owe-row tap", onclick: () => openTxn(r.k) }, el("span", { className: "body" }, r.who, r.flag ? el("span", { className: `fl ${r.flag}`, title: "Worth a look", textContent: r.flag === "bad" ? "!" : "?" }) : null, el("span", { className: "soft small", textContent: [r.chk ? `check ${r.chk}` : null, `${r.card ? "card" : "checking"} ${r.mask}`, r.pending ? "still pending" : null, r.full_name !== r.who ? r.full_name : null].filter(Boolean).join(" · ") })), el("b", { className: r.amt < 0 ? "pos" : "", textContent: `${r.amt < 0 ? "+" : "-"}${money2(Math.abs(r.amt))}` })), r.in === "no" && d.enter ? el("button", { className: "chip", textContent: "Enter it", onclick: (e) => { e.target.disabled = true; acct().then((a) => a.enterLine(r.k, go)).catch((x) => toast(x.message)).finally(() => (e.target.disabled = false)); } }) : r.in === "wait" ? el("span", { className: "soft small", textContent: "Going into QuickBooks" }) : null)].filter(Boolean); }) : [el("p", { className: "soft", textContent: "Nothing matches." })]), d.rows.length === 200 ? el("p", { className: "soft small", textContent: "Showing the newest 200. Use the search box to find older ones." }) : null); };
  bkGo = go;
  aSection("bank", "Bank and cards", (bkSync ??= await acct().then((a) => { const b = a.bankBar(() => bkGo?.()); b.addEventListener("busy", () => document.querySelectorAll("#bank .bk-one").forEach((x) => (x.disabled = b.busy))); return b; }).catch(() => null)), cards, el("p", { className: "soft small", textContent: "Tap an account to see just that one. This only reads the bank. It can't move money. The bank sends new numbers a few times a day; Refresh picks up the newest ones it has sent." }), books, el("h3", { textContent: "Charges and deposits" }), el("div", { className: "row wrap" }, q, tog), box); acct().then((a) => a.bookTiles()).then((n) => n && fill(books, n)).catch(() => {}); await go();
}
let plPick = "year";
async function loadProfit() {
  const y = new Date().getFullYear(), m = new Date().getMonth(), iso = (a, b, c) => { const x = new Date(a, b, c, 12); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const R = { month: ["This month", iso(y, m, 1), iso(y, m + 1, 0)], last: ["Last month", iso(y, m - 1, 1), iso(y, m, 0)], year: ["This year", iso(y, 0, 1), iso(y, 11, 31)], prior: ["Last year", iso(y - 1, 0, 1), iso(y - 1, 11, 31)] }, body = el("div");
  const chBox = el("div"); aSection("profit", "Profit and loss", chBox, el("div", { className: "chips" }, ...Object.entries(R).map(([k, v]) => el("button", { className: `chip${plPick === k ? " on" : ""}`, textContent: v[0], onclick: () => { plPick = k; loadProfit(); } }))), body);
  acct().then((a) => a.loadCharts(chBox)).catch(() => {}); const pick = plPick; let d; try { d = await rpc("acct_profit", { p_from: R[pick][1], p_to: R[pick][2] }); } catch (e) { return fill(body, el("p", { className: "soft", textContent: e.message })); } if (pick !== plPick) return;
  const N = { Income: "Sales", CostOfGoodsSold: "Materials, labor and other job costs", Expense: "Running the company", OtherIncome: "Other money in", OtherExpense: "Other costs" }, P = d.parts, neg = (n) => n < 0 ? `-${money2(-n)}` : money2(n), neg0 = (n) => n < 0 ? `-${money(-n)}` : money(n);
  fill(body, el("div", { className: "tiles" }, aTile("Sales", neg0(P.Income?.total ?? 0)), aTile("Left after job costs", neg0(d.gross), d.gross < 0 ? "neg" : ""), aTile("Running the company", neg0(P.Expense?.total ?? 0)), aTile(d.net < 0 ? "Loss" : "Profit", neg0(d.net), d.net < 0 ? "neg" : "pos")),
    P.OtherIncome && Math.abs(P.OtherIncome.total) > Math.abs(P.Income?.total ?? 0) * .1 ? el("p", { className: "small", textContent: `The bottom line includes ${neg0(P.OtherIncome.total)} of other money in that isn't from sales. Without it and other costs, it would be ${neg0(d.gross - (P.Expense?.total ?? 0))}.` }) : null,
    aFresh(d.as_of), ...Object.keys(N).filter((k) => P[k]).map((k) => el("details", { className: "card owe" }, el("summary", {}, el("b", { className: "body", textContent: N[k] }), el("b", { textContent: neg(P[k].total) })), ...P[k].rows.map((r) => el("div", { className: "owe-row" }, el("span", { className: "body", textContent: r.name }), el("b", { textContent: neg(r.amt) }))))));
}
const APP_URL = "https://reidshop.com/app/";
function openFromLink() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get("task")) openTask(p.get("task"));
  else if (p.get("job")) { tab("jobs"); openJob(p.get("job")); }
  else if (p.get("quick")) { const q = p.get("quick"); toast(`Clock in on "${q}"?`, { label: "Yes, clock in", run: () => quickGo(q) }); }
  else if (location.hash === "#needs") tab("needs");
  else if (location.hash === "#perms") tab("perms");
  else if (location.hash === "#chart") openChart(); else if (p.get("chart")) openChart(p.get("chart"));
  else if (location.hash === "#teams") { localStorage.setItem("reidMsgs", "teams"); tab("msgs"); }
  else if (location.hash === "#buying") tab("buying");
  else if (location.hash === "#receiving") tab("receiving");
  else if (location.hash === "#shipping") tab("shipping");
  else if (location.hash === "#leads") tab("sales");
  else if (location.hash === "#profit") tab("profitm");
  else if (location.hash === "#crew") tab("crew");
  else if (location.hash === "#installs") tab("installs");
  else if (location.hash === "#clock") tab("clock");
  else if (location.hash === "#board") tab("board");
  else if (location.hash === "#stations") tab("stations");
  else if (location.hash === "#today") tab("day");
  else if (location.hash === "#photos") tab("photos");
  else if (location.hash === "#journal") tab("journal");
  else if (location.hash === "#health") tab("health");
  else if (location.hash === "#calls") tab("calls");
  else if (location.hash === "#flow") tab("flow");
  else if (location.hash === "#flowtv") { tab("flow"); flowM().then((s) => s.wall()); }
  else if (location.hash === "#review") tab("review");
  else if (location.hash === "#due") tab("due");
  else if (location.hash === "#wall") { tab("board"); board().then((b) => b.wall()); }
  else if (p.get("wo") && !p.get("wo").startsWith("mv:")) board().then((b) => b.open(p.get("wo"))).catch((e) => toast(e.message));
  else if (location.hash === "#inventory") tab("inventory");
  else if (location.hash === "#pulls") tab("pulls");
  else if (p.get("list")) openList(p.get("list"));
  else if (p.get("mat")) { tab("lists"); ml().then((s) => s.open(p.get("mat"))).catch((e) => toast(e.message)); }
  else if (p.get("wo")) rpc("pull_list").then((r) => { const o = r?.orders?.find((x) => `mv:${x.id}` === p.get("wo")); if (!o) return toast("To use a work order code, scan the part first and tap Check out."); return tab("pulls").then(() => openPull(o)); }).catch((e) => toast(e.message));
  else if (p.get("piece")) rmM().then((m) => m.exact(p.get("piece"))).then((ok) => { if (!ok) toast("That part isn't in Microvellum anymore."); }).catch((e) => toast(e.message));
  else if (p.get("loc")) openLoc(p.get("loc")).catch((e) => toast(e.message));
  else if (p.get("bin")) openBin(p.get("bin")).catch((e) => toast(e.message));
  else if (p.get("part")) invFor(p.get("part")).catch((e) => toast(e.message));
  else if (p.get("kanban")) { const c = p.get("kanban").toUpperCase(); if (/^[A-Z]{2}\d{3,}$/.test(c)) kbCard(c); else tab("kanban"); }
  else if (location.hash === "#kanban") tab("kanban");
  else if (location.hash === "#mv") tab("mv");
  else if (location.hash === "#hardware") tab("hardware");
  else if (location.hash === "#cabinet") tab("cabinet");
  else if (p.get("file")) tab("cabinet").then(() => cab()).then((c) => c.openFile(p.get("file")));
  else if (["#money", "#owed", "#bills", "#bank", "#profit", "#worth", "#pay", "#checks", "#cash", "#ledger", "#dcheck", "#comm", "#books", "#reports"].includes(location.hash)) tab(location.hash.slice(1));
  else if (p.get("txn")) openTxn(p.get("txn"));
  else if (p.get("cat") && $(`gb-${p.get("cat")}`)) openCat(p.get("cat"));
  if (location.hash) history.replaceState(null, "", location.pathname);
}
window.addEventListener("hashchange", () => { if (state.me) openFromLink(); });
let QR = null;
async function showQr(title, items) {
  QR = QR ?? (await import("https://esm.sh/qrcode@1.5.4")).default;
  $("qrTitle").textContent = title;
  $("qrBody").replaceChildren(...(await Promise.all(items.map(async (i) => el("div", { className: "qr" },
    el("img", { src: await QR.toDataURL(i.url, { width: 260, margin: 1 }), alt: i.label }), el("div", { className: "qrlabel", textContent: i.label }), i.sub ? el("div", { className: "qrsub", textContent: i.sub }) : null)))));
  $("qrDlg").showModal();
}
$("qrPrint").onclick = () => { document.body.classList.add("printing-qr"); window.print(); setTimeout(() => document.body.classList.remove("printing-qr"), 500); };
$("qrStations").onclick = async () => {
  const q = await rpc("tasks_quick");
  showQr("Station QR codes", (q.all ?? []).slice(0, 24).map((t) => ({ label: t, url: `${APP_URL}#quick=${encodeURIComponent(t)}` })));
};

// ---------- Big buttons (shop floor / phone) ----------
$("bigBtn").onclick = () => { const on = document.body.classList.toggle("big-ui"); localStorage.setItem("reidBig", on ? "1" : "0"); toast(on ? "Big buttons on." : "Big buttons off."); };

// ---------- Notifications ----------
const VAPID_PUBLIC = "BNNCNhd7L--18YwfqYrfICpi4XzZyfdoRqC1Bly8x6a1s9VBuPfNHl2quMZePoGpRbZZk7toQzxWQHpkqnSDNoQ";
const b64u = (s) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function bellRefresh() {
  let st; try { st = await rpc("notify_prefs", { p: null }); } catch (e) { $("bellState").textContent = e.message; return; }
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager?.getSubscription();
  const can = "PushManager" in window && "Notification" in window;
  $("bellState").textContent = !can ? "This browser can't get notifications. On iPhone, add Reid to the home screen first."
    : sub ? `On for this device. (${st.devices} device${st.devices === 1 ? "" : "s"} in all.)` : Notification.permission === "denied" ? "Blocked in this browser's settings for reidshop.com." : `Off for this device. (${st.devices} other device${st.devices === 1 ? "" : "s"}.)`;
  show("bellOn", can && !sub); show("bellOff", !!sub); show("bellTest", st.devices > 0);
  document.querySelectorAll("#bellDlg [data-pref]").forEach((c) => (c.checked = st.prefs?.[c.dataset.pref] !== false));
}
$("bellBtn").onclick = async () => { $("bellDlg").showModal(); bellRefresh(); };
$("bellOn").onclick = async () => {
  try {
    if ((await Notification.requestPermission()) !== "granted") return toast("Notifications weren't allowed.");
    const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(VAPID_PUBLIC) });
    await rpc("push_subscribe", { p: { ...sub.toJSON(), device: navigator.userAgent } }); toast("Notifications on."); bellRefresh();
  } catch (e) { toast(e.message); }
};
$("bellOff").onclick = async () => {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) { await rpc("push_unsubscribe", { p_endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  toast("Off for this device."); bellRefresh();
};
$("bellTest").onclick = async () => { try { await rpc("push_test"); toast("Test sent. It should pop up in a few seconds."); } catch (e) { toast(e.message); } };
document.querySelectorAll("#bellDlg [data-pref]").forEach((c) => (c.onchange = async () => { try { await rpc("notify_prefs", { p: { [c.dataset.pref]: c.checked } }); } catch (e) { toast(e.message); } }));


// ---------- Ask or tell Claude ----------
const cbHist = [];
let fixMod = null; const appfix = () => (fixMod ??= import(`./appfix.js?v=${BUILD}`).then((m) => m.default({ el, fill, rpc, toast, when, build: BUILD })).catch((e) => { fixMod = null; toast("That didn't load. Try again."); throw e; }));
$("cbApp").onclick = () => appfix().then((a) => a.list()).catch((e) => toast(e.message));
function cbWhere() { const t = $("taskDlg").open ? openId : null, j = $("jobDlg").open ? openJobId : null; return { task_id: t, job_id: j, po_number: $("rcvDlg").open ? rcvPO?.po_number : $("poDlg").open ? $("poDlg").dataset.po : null, tab: curTab }; }
// An open window (dialog) blocks everything behind it, so Claude moves into whichever window is on top.
const cbStack = [];
// Owners get the full Claude panel beside the screen. If it can't load, the small box stays.
let desk = null, deskGo = false;
const deskLabel = (w) => w.txn ? "this transaction" : w.task_id ? "this task" : w.job_id ? "this job" : w.po_number ? w.po_number : w.tab === "entry" ? $("entry").querySelector("h2")?.textContent ?? "an entry" : w.tab === "cat" ? catName(curCat) : document.querySelector(`#tabs [data-tab="${w.tab}"]`)?.title ?? "";
function deskStart() { if (deskGo || !acctMe?.owner) return; deskGo = true;
  import(`./desk.js?v=${BUILD}`).then((m) => { desk = m.default({ openMv: (f, b) => mvM().then((m) => m.openFile(f, b)), $, el, rpc, sb, url: SB_URL, toast, money2, where: () => ({ ...cbWhere(), txn: txnOpen?.() ?? null }), label: deskLabel, tab: (t, id) => { if (t === "crew") crewId = id ?? null; return tab(t); }, openTxn, openJob, openTask, openFile: (id) => tab("cabinet").then(() => cab()).then((c) => c.openFile(id)), openEntry: (k, id) => bks().then((b) => b.openEntry(k, id)), openReport: (k, o) => bks().then((b) => b.openReport(k, o)), billJob: (id) => jobMod().then((m) => m.bill(id)), receive: cbReceive, refresh, SR, appfix, writeMail: (c) => openWrite(c.task_id ? { id: c.task_id, title: c.subject, has_email: true } : { title: c.subject }, c), finishTask: (id, note) => rpc("task_done", { p_task: id, p_note: note || null }) });
    show("cbOpen", false); show("cbPanel", false); const home = cbStack.at(-1); if (home) home.append(...desk.nodes); }).catch(() => { deskGo = false; }); }
let txnOpen = null;
function claudeDo(t) { if (desk) return desk.doTask(t); cbStart(`Do this task for me: ${t.title}`); }
new MutationObserver((ms) => {
  for (const { target: d } of ms) { if (d.tagName !== "DIALOG") continue; const i = cbStack.indexOf(d); if (i >= 0) cbStack.splice(i, 1); if (d.open) cbStack.push(d); }
  const home = cbStack.at(-1) ?? document.body;
  if (desk) { if (desk.nodes[0].parentNode !== home) home.append(...desk.nodes); desk.moved(); } else if ($("cbOpen").parentNode !== home) home.append($("cbOpen"), $("cbPanel"));
}).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
function cbStart(text) { if (desk) return desk.start(text); if ($("cbPanel").hidden) $("cbOpen").click(); $("cbSaid").value = text; $("cbSaid").focus(); }
$("cbOpen").onclick = () => { if (desk) return desk.open(); show("cbPanel", true); show("cbOpen", false); const w = cbWhere();
  $("cbWhere").textContent = w.task_id ? "· about this task" : w.job_id ? "· about this job" : w.po_number ? `· about ${w.po_number}` : ""; $("cbSaid").focus(); };
$("cbClose").onclick = () => { show("cbPanel", false); show("cbOpen", true); };
function cbAdd(who, node) { const b = el("div", { className: `cb-msg ${who}` }, node); $("cbLog").append(b); $("cbLog").scrollTop = $("cbLog").scrollHeight; return b; }
async function cbSend() {
  const said = $("cbSaid").value.trim(); if (!said) return;
  if (cbMicOn) cbMicOn.stop();
  $("cbSaid").value = ""; cbAdd("me", said);
  const wait = cbAdd("claude", el("span", { className: "soft", textContent: "Looking…" }));
  $("cbGo").disabled = true;
  try {
    const { data, error } = await sb.functions.invoke("claude-box", { body: { said, history: cbHist.slice(-8), page: cbWhere() } });
    if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch (_) {} throw new Error(m); }
    if (data?.error) throw new Error(data.error);
    const fixes = (data.changes ?? []).length ? await appfix().catch(() => null) : null;
    cbHist.push({ role: "me", text: said }, { role: "claude", text: data.answer });
    wait.replaceChildren(el("div", { className: "cb-text", textContent: data.answer }),
      ...(data.saved ?? []).map((s) => el("div", { className: "pill ok small", textContent: `📌 Saved${s.job ? ` to ${s.job.split(" ")[0]}` : ""}${s.visibility !== "everyone" ? ` (${LEVELS[s.visibility] ?? s.visibility} only)` : ""}` })),
      el("div", { className: "row wrap" }, ...(data.looked ?? []).map((l) => el("button", { className: "chip", textContent: (l.kind === "job" ? "📁 " : "☑ ") + l.label,
        onclick: () => l.kind === "job" ? (tab("jobs"), openJob(l.id)) : openTask(l.id) }))),
      ...(data.proposals ?? []).map((p) => el("div", { className: "card small" }, el("b", { textContent: "Make this a task? " }), p.title, p.job_number ? ` (${p.job_number})` : "",
        el("button", { className: "btn ok", textContent: "Make task", onclick: async (e) => {
          try { await rpc("task_create", { p: { title: p.title, details: p.details ?? "", job_number: p.job_number ?? "", due_on: p.due_on ?? "", priority: "normal", assignee_id: "", starts_on: "", visibility: "everyone" } });
            e.target.disabled = true; e.target.textContent = "Made ✓"; refresh(); } catch (er) { toast(er.message); } } }))),
      ...(data.receive ?? []).map((r) => el("div", { className: "card small" }, el("b", { textContent: `${r.po_number} ${r.vendor}` }),
        el("div", { textContent: r.items.length ? `${r.items.length} item${r.items.length > 1 ? "s" : ""} counted. Not saved yet.` : "Count what came in." }),
        el("button", { className: "btn ok", textContent: "Check and save", onclick: () => cbReceive(r) }))),
      ...(fixes ? data.changes.map((c) => fixes.card(c, deskLabel(cbWhere()))) : []));
    if ((data.saved ?? []).length && $("jobDlg").open) jobNotes(openJobId);
  } catch (e) { wait.replaceChildren(el("span", { className: "warn", textContent: e.message })); }
  finally { $("cbGo").disabled = false; }
}
async function cbReceive(r) {
  try {
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    if (!desk) { show("cbPanel", false); show("cbOpen", true); }
    await tab("receiving");
    const p = rcv.open.find((x) => x.id === r.po); if (!p) { toast(`${r.po_number} is already received.`); return; }
    openReceive(p, r);
  } catch (e) { toast(e.message); }
}
$("rcvTell").onclick = () => cbStart("This came in: ");
$("cbGo").onclick = cbSend;
$("cbSaid").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); cbSend(); } };
let cbMicOn = null;
$("cbMic").onclick = () => {
  if (!SR) return toast("This browser can't take voice. Try Chrome or Edge.");
  if (cbMicOn) { cbMicOn.stop(); return; }
  const box = $("cbSaid"), start = box.value ? box.value + " " : "";
  cbMicOn = new SR(); cbMicOn.lang = "en-US"; cbMicOn.continuous = true; cbMicOn.interimResults = true;
  cbMicOn.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; box.value = start + t; };
  cbMicOn.onend = () => { cbMicOn = null; $("cbMic").classList.remove("live"); $("cbMic").textContent = "🎤"; };
  cbMicOn.start(); $("cbMic").classList.add("live"); $("cbMic").textContent = "⏹";
};

// Notes people told Claude, on the job page.
async function jobNotes(id) {
  let n = []; try { n = await rpc("brain_notes_list", { p_job: id, p_limit: 30 }); } catch (_) {}
  $("jNotes").replaceChildren(...(n.length ? [el("h3", { textContent: `📌 What people told Claude (${n.length})` }),
    ...n.map((x) => el("div", { className: "note-line" }, el("span", { className: "soft small", textContent: `${fmtDate(x.at.slice(0, 10))} · ${x.who}${x.visibility !== "everyone" ? ` · ${LEVELS[x.visibility] ?? x.visibility} only` : ""}: ` }), x.said))] : []));
}


// ---------- My messages (email now; calls and texts later) ----------
const msgS = { box: null, q: "", next: null, loaded: false, open: null };
async function msgCall(body) {
  const { data, error } = await sb.functions.invoke("my-messages", { body });
  if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch (_) {} throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  return data;
}
// Email or Teams: the page remembers which one you used last.
let tmMod = null; const teams = () => (tmMod ??= import(`./teams.js?v=${BUILD}`).then((m) => m.default({ talkOn, $, el, fill, toast, myEmail: async () => (await sb.auth.getSession()).data.session?.user?.email ?? "" })).catch((e) => { tmMod = null; toast("That page didn't load. Try again."); throw e; }));
function msgKind(k) { localStorage.setItem("reidMsgs", k); for (const x of ["mail", "teams"]) { $(`msgT_${x}`).classList.toggle("on", x === k); $(`msgT_${x}`).ariaPressed = x === k; } show("msgMail", k === "mail"); show("msgTeams", k === "teams"); return k === "teams" ? teams().then((t) => t.load()) : loadMail(); }
$("msgT_mail").onclick = () => msgKind("mail"); $("msgT_teams").onclick = () => msgKind("teams");
const loadMsgs = (force) => force ? loadMail(true) : msgKind(localStorage.getItem("reidMsgs") === "teams" ? "teams" : "mail");
async function loadMail(force, more = false) {
  if (msgS.loaded && !force && !more) return;
  if (!more) $("msgList").replaceChildren(el("p", { className: "soft", textContent: "Getting your email…" }));
  try {
    const d = await msgCall({ op: "list", mailbox: msgS.box, q: msgS.q || null, next: more ? msgS.next : null });
    msgS.loaded = true; msgS.box = d.mailbox; msgS.next = d.next;
    const sel = $("msgBox");
    if ((d.mailboxes ?? []).length > 1 && !sel.options.length) {
      sel.replaceChildren(...d.mailboxes.map((b) => el("option", { value: b.mailbox, textContent: b.mine ? `My email (${b.mailbox})` : b.mailbox })));
      show("msgBox", true);
    }
    sel.value = d.mailbox;
    const rows = d.messages.map(msgRow);
    if (more) $("msgList").append(...rows); else $("msgList").replaceChildren(...(rows.length ? rows : [el("p", { className: "soft", textContent: msgS.q ? "Nothing found." : "No email yet." })]));
    show("msgMore", !!d.next);
  } catch (e) { $("msgList").replaceChildren(el("p", { className: "warn", textContent: e.message })); }
}
function msgRow(m) {
  const day = new Date(m.at), today = new Date().toDateString() === day.toDateString();
  const when = today ? day.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : day.toLocaleDateString([], { month: "short", day: "numeric" });
  const name = m.sent ? `To ${(m.to[0]?.name || m.to[0]?.addr || "")}${m.to.length > 1 ? ` +${m.to.length - 1}` : ""}` : (m.from.name || m.from.addr);
  const body = el("div", { className: "msg-body", hidden: true });
  const card = el("div", { className: `card msg${m.unread ? " unread" : ""}${m.urgent ? " urgent" : ""}` },
    el("div", { className: "msg-top", onclick: () => msgOpen(m, body) },
      el("span", { className: "msg-dir", title: m.sent ? "You sent" : "Received", textContent: m.sent ? "↗" : "↙" }),
      el("b", { className: "msg-who", textContent: name }), el("span", { className: "msg-when soft small", textContent: when })),
    el("div", { className: "msg-subj", onclick: () => msgOpen(m, body) }, m.attach ? "📎 " : "", m.subject),
    el("div", { className: "soft small", textContent: m.summary ? `✦ ${m.summary}` : m.preview }),
    m.needs_reply || m.jobs.length || m.tasks.length ? el("div", { className: "row wrap" },
      m.needs_reply ? el("span", { className: "pill warn small", textContent: "needs a reply" }) : null,
      ...m.jobs.map((j) => el("span", { className: "pill small", textContent: j })),
      ...m.tasks.map((t) => el("button", { className: "chip", textContent: `☑ ${t.title}`, onclick: () => openTask(t.id) }))) : null,
    body);
  return card;
}
async function msgOpen(m, body) {
  if (!body.hidden) { body.hidden = true; return; }
  body.hidden = false; body.replaceChildren(el("p", { className: "soft", textContent: "Opening…" }));
  try {
    const x = await msgCall({ op: "open", mailbox: msgS.box, id: m.id });
    body.replaceChildren(
      el("div", { className: "soft small", textContent: `From ${x.from.name} <${x.from.addr}> · To ${x.to.map((t) => t.name || t.addr).join(", ")}${x.cc.length ? ` · Cc ${x.cc.map((t) => t.name || t.addr).join(", ")}` : ""} · ${new Date(x.at).toLocaleString()}` }),
      x.attachments.length ? el("div", { className: "soft small", textContent: `📎 ${x.attachments.join(", ")}` }) : null,
      el("pre", { className: "msg-text", textContent: x.body }),
      el("div", { className: "row wrap" },
        el("button", { className: "btn", textContent: "✉️ Reply", onclick: () => openWrite({ title: x.subject, has_email: true, mail: { from: x.from.name || x.from.addr, from_addr: x.from.addr, subject: x.subject, at: x.at, body: x.body.slice(0, 8000) } }) }),
        el("a", { className: "btn ghost", href: x.web, target: "_blank", rel: "noopener", textContent: "Open in Outlook" }),
        el("button", { className: "btn ghost", textContent: "☑ Make it a task", onclick: async (e) => {
          e.target.disabled = true;
          try { const r = await msgCall({ op: "task", mailbox: msgS.box, id: m.id }); toast("Task made. It's on your list.", { label: "Open", run: () => openTask(r.task_id) }); e.target.textContent = "Task made ✓"; }
          catch (er) { toast(er.message); e.target.disabled = false; } } }),
        el("button", { className: "btn ghost", textContent: "✦ Ask Claude", onclick: () => { $("cbOpen").click();
          $("cbSaid").value = `About the email from ${x.from.name || x.from.addr} "${x.subject}" (${new Date(x.at).toLocaleDateString()}): ${x.body.slice(0, 1500)}\n\nMy question: `; $("cbSaid").focus(); } })));
  } catch (e) { body.replaceChildren(el("p", { className: "warn", textContent: e.message })); }
}
$("msgGo").onclick = () => { msgS.q = $("msgQ").value.trim(); loadMsgs(true); };
$("msgQ").onkeydown = (e) => { if (e.key === "Enter") $("msgGo").click(); };
$("msgReload").onclick = () => { $("msgQ").value = ""; msgS.q = ""; loadMsgs(true); };
$("msgMore").onclick = () => loadMail(false, true);
$("msgBox").onchange = () => { msgS.box = $("msgBox").value; msgS.q = ""; $("msgQ").value = ""; loadMsgs(true); };

// Admin: who can read which mailbox.
async function loadMailAccess() {
  let list; try { list = await rpc("mailbox_access_list"); } catch (_) { show("mbAdmin", false); return; }
  show("mbAdmin", true);
  $("mbList").replaceChildren(...list.map((b) => {
    const add = el("select", { className: "small", onchange: async (e) => { if (!e.target.value) return;
        try { await rpc("mailbox_access_set", { p_mailbox: b.mailbox, p_person: e.target.value, p_on: true }); toast("Shared."); loadMailAccess(); } catch (er) { toast(er.message); } } },
      el("option", { value: "", textContent: "+ share with…" }), ...state.people.filter((p) => !b.shared_with.some((s) => s.id === p.id)).map((p) => el("option", { value: p.id, textContent: p.name })));
    return el("div", { className: "mb-row" }, el("b", { textContent: b.mailbox }), b.owner ? el("span", { className: "soft small", textContent: ` (${b.owner})` }) : null,
      ...b.shared_with.map((s) => el("span", { className: "pill small" }, s.name, el("button", { className: "link", textContent: " ✕", title: "Stop sharing",
        onclick: async () => { try { await rpc("mailbox_access_set", { p_mailbox: b.mailbox, p_person: s.id, p_on: false }); loadMailAccess(); } catch (er) { toast(er.message); } } }))),
      add);
  }));
}

// ---------- Calendar ----------
let calDay = new Date(); calDay.setHours(12, 0, 0, 0);
function calRange() {
  const v = $("calView").value, d = new Date(calDay);
  if (v === "day") return [d, 1];
  if (v === "month") { const f = new Date(d.getFullYear(), d.getMonth(), 1, 12); f.setDate(f.getDate() - f.getDay()); return [f, 42]; }
  const f = new Date(d); f.setDate(d.getDate() - d.getDay() + (v === "work" ? 1 : 0)); return [f, v === "work" ? 6 : 7];
}
async function loadCal() {
  const [from, n] = calRange(); const to = new Date(from); to.setDate(from.getDate() + n - 1);
  const [d, jd, ins] = await Promise.all([rpc("tasks_all", { p_from: ymd(from), p_to: ymd(to) }), rpc("job_dates", { p_from: ymd(from), p_to: ymd(to) }).catch(() => []), rpc("installs_home").catch(() => null)]);
  const who = $("calWho").value === "me" ? state.me.id : $("calWho").value;
  const tasks = d.tasks.filter((t) => !who || t.assignee_id === who);
  const v = $("calView").value;
  $("calTitle").textContent = v === "month" ? calDay.toLocaleDateString([], { month: "long", year: "numeric" })
    : v === "day" ? calDay.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })
    : `${from.toLocaleDateString([], { month: "short", day: "numeric" })} – ${to.toLocaleDateString([], { month: "short", day: "numeric" })}`;
  const today = ymd(new Date());
  const grid = $("calGrid"); grid.className = `cal v-${v}`;
  const days = [...Array(n)].map((_, i) => { const x = new Date(from); x.setDate(from.getDate() + i); return x; });
  grid.replaceChildren(...days.map((day) => {
    const key = ymd(day);
    const cell = el("div", { className: `day${key === today ? " today" : ""}${v === "month" && day.getMonth() !== calDay.getMonth() ? " other" : ""}` },
      el("div", { className: "dhead", textContent: day.toLocaleDateString([], v === "month" ? { day: "numeric" } : { weekday: "short", month: "numeric", day: "numeric" }) }),
      ...tasks.filter((t) => t.starts_on === key).map((t) => calItem(t, false)),
      ...tasks.filter((t) => t.due_on === key).map((t) => calItem(t, true)),
      ...(who ? [] : jd.filter((x) => x.date === key).map((x) => el("div", { className: `ci job c-${x.color}`, title: `${x.job_number} ${x.name} · ${x.wo_number} ${x.wo_name ?? ""} · ${x.step ?? ""}`,
        textContent: `🚚 ${x.job_number} ${x.wo_name ?? x.name ?? ""}`, onclick: () => openJob(x.job_id) }))),
      ...(who ? [] : (ins?.rows ?? []).filter((x) => x.start && x.start <= key && (x.end ?? x.start) >= key).map((x) => el("div", { className: `ci job c-${x.status === "done" ? "gray" : x.late ? "red" : "green"}`, title: `Install: ${x.job} ${x.job_name}${x.crew ? ` · ${x.crew}` : ""}`, textContent: `🔨 ${x.job_name}${x.crew ? ` · ${x.crew}` : ""}`, onclick: () => installs().then((m) => m.open(x.id, x.job_id)).catch((e) => toast(e.message)) }))));
    cell.ondragover = (e) => { e.preventDefault(); cell.classList.add("drop"); };
    cell.ondragleave = () => cell.classList.remove("drop");
    cell.ondrop = async (e) => { e.preventDefault(); cell.classList.remove("drop"); const id = e.dataTransfer.getData("text/plain");
      try { await rpc("task_set", { p_task: id, p: { starts_on: key } }); loadCal(); } catch (er) { toast(er.message); } };
    return cell;
  }));
  const none = tasks.filter((t) => !t.starts_on && !t.due_on && !["done", "skipped", "cancelled"].includes(t.status));
  grid.append(el("div", { className: "unsched" }, el("div", { className: "dhead", textContent: `No date yet (${none.length}): drag onto a day` }), ...none.slice(0, 40).map((t) => calItem(t, false))));
}
function calItem(t, due) {
  const n = el("div", { className: `ci c-${t.color}${due ? " due" : ""}`, draggable: !due, title: `${t.title}${t.assignee ? ` · ${t.assignee}` : ""}`,
    textContent: `${due ? "⚑ " : ""}${t.title}${t.assignee && $("calWho").value !== "me" ? ` · ${t.assignee.split(" ")[0]}` : ""}`, onclick: () => openTask(t.id) });
  n.ondragstart = (e) => e.dataTransfer.setData("text/plain", t.id);
  n.append(el("div", { className: "prog thin" }, el("div", { style: `width:${t.progress?.pct ?? 0}%` })));
  return n;
}
const calMove = (dir) => { const v = $("calView").value; if (v === "month") calDay.setMonth(calDay.getMonth() + dir); else calDay.setDate(calDay.getDate() + dir * (v === "day" ? 1 : 7)); loadCal(); };
$("calPrev").onclick = () => calMove(-1); $("calNext").onclick = () => calMove(1);
$("calToday").onclick = () => { calDay = new Date(); calDay.setHours(12, 0, 0, 0); loadCal(); };
$("calView").onchange = () => loadCal(); $("calWho").onchange = () => loadCal();

// ---------- Lead ----------
async function loadLead() {
  loadWorkflows();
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
  const rest = (n, shown, say) => n > shown ? [el("button", { className: "chip", type: "button", textContent: `${say} (${n})`, onclick: () => tab("needs") })] : [];
  $("slipList").replaceChildren(...((d.slipping ?? []).length ? d.slipping.map((s) => line({ ...s, assignee: s.who }, s.why)).concat(d.slipping_n > d.slipping.length ? [el("p", { className: "soft", textContent: `And ${d.slipping_n - d.slipping.length} more.` })] : []) : [el("p", { className: "soft", textContent: "Nothing slipping." })]));
  const sug = tasks.filter((t) => t.status === "suggested");
  $("suggestList").replaceChildren(...(sug.length ? sug.map((t) => line(t, t.suggested_why)).concat(rest(d.suggested_n, sug.length, "See them all")) : [el("p", { className: "soft", textContent: "None waiting." })]));
  $("peopleList").replaceChildren(...(d.people ?? []).map((p) => el("div", { className: "card" },
    el("div", { className: "title", textContent: `${p.name} · ${p.open} open` }),
    el("div", { className: "meta", textContent: p.on ? `On: ${p.on}` : "Not clocked in" }),
    el("div", { className: "meta", textContent: (p.skills ?? []).join(", ") || "Skills not listed yet" }),
    (() => { const me = state.people.find((x) => x.id === p.id); const s = el("select", { className: "small", onchange: async (e) => {
        try { await rpc("person_reports_to", { p_person: p.id, p_lead: e.target.value || null }); if (me) me.reports_to = e.target.value || null; toast("Saved."); } catch (er) { toast(er.message); } } },
        el("option", { value: "", textContent: "Reports to: nobody set" }), ...state.people.filter((x) => x.id !== p.id).map((x) => el("option", { value: x.id, textContent: `Reports to ${x.name}` })));
      s.value = me?.reports_to ?? ""; return s; })())));
  $("kindList").replaceChildren(...state.kinds.map((k) => el("label", { className: "card kind" }, el("span", { textContent: k.name }),
    el("input", { type: "checkbox", checked: k.mode === "assign", style: "width:auto", onchange: async (e) => {
      try { await rpc("task_kind_mode", { p_kind: k.key, p_mode: e.target.checked ? "assign" : "suggest" }); k.mode = e.target.checked ? "assign" : "suggest"; toast("Saved."); }
      catch (er) { toast(er.message); e.target.checked = !e.target.checked; } } }))));
}

let starting = null; // sign-in can call this twice at once; a second start would throw away the label or link that was opened
const begin = () => (starting ??= start().finally(() => (starting = null)));
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" && !state.me) begin(); });
begin();
