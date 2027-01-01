import { getSession, sendSignInLink, signOut, rpc, select, service, poFill, store, domainOf, readPageInTab, fillPoFieldInTab, findCartLinkInTab, checkoutSnapshotInTab, checkoutActInTab, confirmTextInTab, reloadAddon, markFinalButtonInTab, cardLast4InTab, robotShownInTab, coding, looksLikeConfirmation, chrome, placeOrder, cancelPlace, openMic, openBoard, WEB_VERSION, SHELL } from "./lib.js";

const $ = (id) => document.getElementById(id);
let taskOutNode = $("taskOut"); // Tyler/Claude 12/18: remembers the Claude log box so it can never be lost
const money = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Tyler/Claude 12/21: a late callback can fire after its card was replaced; skip quietly instead of throwing (fix-it #44)
const show = (id, on = true) => { const e = $(id); if (e) e.hidden = !on; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k != null)); return e; };

let me = null;          // who's signed in
// ?view=board: the job buy list full page in its own tab (Tyler 12/18)
const BOARD = new URLSearchParams(location.search).get("view") === "board";
let site = null;        // {domain, vendor_id, vendor, po_field_max, checkout_notes, cart_url}
let mode = "cart";      // "cart" | "quick"
let lines = [];         // cart lines [{description, vendor_part_number, qty, unit_cost, unit, kanban}]
let sayLines = [];      // lines from "tell it what you ordered"
let lastCart = null;    // what Claude read off the cart
let current = null;     // the PO on screen

// (The add-on frame tells the background the panel is open: see shell.js in reid-buy.)

// ---------------- messages ----------------
let msgTimer = null;
function say(text, kind = "ok") {
  clearTimeout(msgTimer);
  $("msgText").textContent = text; $("msg").className = `msg ${kind}`; show("msg", !!text);
  if (text && kind === "ok") msgTimer = setTimeout(() => show("msg", false), 6000);
}
$("msgX").onclick = () => show("msg", false);
const purpose = () => document.querySelector("input[name=purpose]:checked")?.value || "";
const stockish = () => purpose() === "stock" || purpose() === "office";
let pick = { job: null, wo: null, later: false };   // the job / work order the buyer tapped
let jobsCache = [];

// ---------------- screens ----------------
let screenNow = "home";
function screen(name) {
  screenNow = name;
  // A "Ready to purchase?" question left over from an order that's done (or cleared) goes away, not left hanging.
  if (name === "home" && wz && WZ_ORDER[wz.i] === "buy") { chatLive()?.remove(); closeWiz(); wz = null; }
  // Leaving a phone order: half-answered questions go away, and the vendor goes back to the website in front.
  if (name === "home" && wz?.quick) { chatLive()?.remove(); closeWiz(); wz = null; }
  if (name === "home" && site?.quick) { site = null; setTimeout(() => refreshSite(), 0); }
  show("home", name === "home"); show("build", name === "build"); show("issued", name === "issued"); show("jobScreen", name === "job");
  show("vendorBox", name !== "issued" && name !== "job");
  show("startOver", name !== "home");
  window.scrollTo(0, 0);
  dock(true);   // Tyler 12/7: one flow. The chat stays at the bottom on every screen, the PO screen too.
  if (name === "home") loadRecent();
}
// The Claude chat sits at the bottom on home and the cart screen (Tyler 12/7). Before Read cart it answers questions;
// after Read cart it asks the questions, one bubble at a time.
function dock(on) {
  show("wiz", on); document.body.classList.toggle("chatting", on);
  // Tyler 12/17: the start screen carries no leftover instructions or old chat: back home with no order open = empty chat.
  if (on && !chatLive() && !current && screenNow === "home") [...$("chatLog").children].forEach((b) => { if (!b.querySelector(".done-line")) b.remove(); });
  if (on && !chatLive()) { $("wizStep").textContent = "Ask me anything"; show("wizBack", false); }
}
// Chat boxes start one line tall and grow as you type (up to a few lines), like Claude's.
function grow(t) { t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight + 2, 140) + "px"; }
for (const id of ["chatText", "coSay"]) $(id).addEventListener("input", () => grow($(id)));
$("chatText").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("chatForm").requestSubmit(); } });
// The page leaves room for the chat at the bottom, however tall it is right now.
new ResizeObserver(() => requestAnimationFrame(() => document.body.style.setProperty("--dockh", `${$("wiz").offsetHeight}px`))).observe($("wiz"));   // Tyler/Claude 12/17: next frame, avoids the harmless ResizeObserver loop error
function chatHello() {}   // Tyler 12/17: no how-to text on the start screen; the buttons say it

// ---------------- sign in ----------------
async function init() {
  say("");
  ["signin", "notsetup", "main", "who", "wiz"].forEach((s) => show(s, false)); document.body.classList.remove("chatting");
  if (!SHELL.id) { say("Open Reid Buy from its button in Chrome's toolbar. (This page only works inside the Reid Buy add-on.)", "warn"); return; }
  const s = await getSession();
  if (!s) { show("signin"); return; }
  try {
    me = await rpc("reid_buy_me");
    if (!me?.person_id) me = await rpc("link_my_account");
  } catch (e) {
    if (String(e.message).includes("SIGNED_OUT")) { show("signin"); return; }
    say(e.message, "bad"); return;
  }
  const name = me?.name || s.email || "";
  $("who").textContent = name.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
  $("whoName").textContent = name;
  show("taxExempt", !!me?.can_approve);
  show("companyPhone", !!me?.can_approve);
  show("who");
  if (!me?.person_id || !me.can_buy) { show("notsetup"); return; }
  show("main");
  if (BOARD) { boardStart(); return; }
  show("fixBtn"); fixCheckDone();
  current = (await store.get("currentPO")) || null;
  if (current) {
    mode = current.mode;
    if (current.gatherKey) { gatherKey = current.gatherKey; const g = ((await store.get("gathers")) || {})[gatherKey]; if (g) gathered = g.items || {}; }
    await settleCurrent();   // the saved copy can be old: bought, voided or fixed since. Done ones clear right away.
    if (current) renderIssued();
  } else screen("home");
  addonNote();
  resumeIfSaved().catch(() => {});
  loadJobs();
  loadRequesters();
  loadTaxOn();
  loadPayment().then(() => { if (screenNow === "issued") renderIssued(); });
  refreshSite();
}
$("sendLink").onclick = async () => {
  const email = $("email").value.trim();
  if (!/@/.test(email)) { say("Enter your email.", "warn"); return; }
  $("sendLink").disabled = true;
  try { await sendSignInLink(email); show("linkSent"); say(""); }
  catch (e) { say(e.message, "bad"); }
  finally { $("sendLink").disabled = false; }
};
$("email").onkeydown = (e) => { if (e.key === "Enter") $("sendLink").click(); };
$("who").onclick = (e) => { e.stopPropagation(); show("menu", $("menu").hidden); };
document.addEventListener("click", () => show("menu", false));
// Owners: Reid's sales-tax exemption number, filled in at checkout (Tyler 12/5). Typed here once; shown back only as the last 4.
$("taxExempt").onclick = async (e) => {
  e.stopPropagation(); show("menu", false);
  const rows = await select("app_settings?key=eq.purchasing.tax_exempt&select=value").catch(() => []);
  const cur = String(rows?.[0]?.value?.number || "");
  const v = prompt(`Reid's sales-tax exemption number (${rows?.[0]?.value?.label || "Oklahoma sales tax permit"}).
` +
    `Claude fills it in at checkout on every purchase.${cur ? `
Now set (ends in ${cur.slice(-4)}). Leave blank and OK to turn it off.` : ""}`, "");
  if (v === null) return;
  if (!v.trim() && cur && !confirm("Turn off the tax-exempt number at checkout?")) return;
  try { const r = await rpc("reid_buy_set_tax_exempt", { p_number: v }); say(r.set ? `Tax-exempt number saved (ends in ${r.ends_in}). Checkout fills it in from now on.` : "Tax-exempt number turned off."); }
  catch (err) { say(err.message, "bad"); }
};
// Owners: the phone number Claude puts in vendor phone boxes.
$("companyPhone").onclick = async (e) => {
  e.stopPropagation(); show("menu", false);
  const rows = await select("app_settings?key=eq.purchasing.profile&select=value").catch(() => []);
  const v = prompt("Reid's phone number for vendor forms:", String(rows?.[0]?.value?.phone || ""));
  if (v === null) return;
  try { const r = await rpc("reid_buy_set_profile", { p: { phone: v } }); say(r.phone ? `Phone saved: ${r.phone}` : "Phone cleared."); }
  catch (err) { say(err.message, "bad"); }
};
$("signout").onclick = async () => { await signOut(); me = null; show("menu", false); init(); };

// ---------------- home: pick how you're ordering ----------------
function setMode(m) {
  mode = m;
  $("buildTitle").textContent = m === "quick" ? "Phone or in-store order" : "Order from this cart";
  show("cartBox", m === "cart");
  // Tyler 12/14: phone orders answer the same question cards as cart orders, so the old form stays hidden.
  show("forCard", false); show("quickHint", false); show("askWrap", false); show("getPoBar", false);
  document.body.classList.toggle("simple-cart", m === "cart");
  updateGetPo();
  showVendor();
  renderFor();
}
$("goCart").onclick = async () => {
  if (site?.quick) { site = null; await refreshSite(); }   // a phone order's hand-picked vendor doesn't carry over
  setMode("cart"); screen("build");
  if (site?.domain) $("readCart").click();   // one button: it reads the cart right away
};
$("taskToggle").onclick = () => { show("taskBox", $("taskBox").hidden); if (!$("taskBox").hidden) $("taskText").focus(); };
$("goQuick").onclick = () => {
  // The website in front has nothing to do with a phone order: the vendor is asked as the first question.
  site = { domain: "", manual: true, quick: true };
  lines = []; renderLines();
  setMode("quick"); screen("build");
  openQuickWiz();
};

// ---------------- Buy for a job (Tyler 12/17, Chris's idea) ----------------
// Type -> matching jobs pop up -> tap one -> the office server finds its MASTER TAKEOFF PDFs on the M drive and the
// buy list builds by itself from the real ones (test/backup copies left out). Takeoffs show as chips: tap to leave one
// out or put it back. Hardware is added up, rounded to whole boxes, split by vendor, with anything already on a PO
// for the job unticked. "Fill cart" has Claude add the parts to that vendor's cart by part number.
let jobBuy = null, jobAll = null, jobBSeq = 0;
const jobMoney = (n) => n == null ? "" : money(n);
$("goJob").onclick = () => {
  screen("job");
  if (!jobBuy?.vendors) { showLists(); return; }
  listPickerOff(false); renderJobList();
};
$("jobBack").onclick = () => {
  if (document.body.classList.contains("board") && !BOARD) { document.body.classList.remove("board"); renderJobList(); return; }
  if (!$("jobList").querySelector(".list-hub")) { showLists(); return; }   // from a list (or making one) back to all lists
  screen("home");
};
$("jobFull").onclick = () => openFullPage();
// Tyler 12/17: while it works, it must be plain that it is working: a big spinning circle in a highlighted box.
const jobSay = (text, spin = false) => { show("jobStatus", !!text); $("jobStatus").classList.toggle("busy", !!spin); $("jobStatus").replaceChildren(...(spin ? [el("span", { className: "job-spin" })] : []), el("span", { textContent: text || "" })); };
// Tyler 12/17: "something I can scroll through to see which jobs are available ... as well as just typing it in."
async function loadJobList() {
  if (!jobAll) {
    $("jobSugg").replaceChildren(el("li", { className: "job-status busy" }, el("span", { className: "job-spin" }), "Loading jobs…"));
    try { jobAll = (await service({ action: "job_list" })).jobs || []; } catch (e) { jobAll = null; $("jobSugg").replaceChildren(el("li", { className: "sub", textContent: e.message })); return; }
  }
  renderJobSugg();
}
function renderJobSugg() {
  const q = $("jobNum").value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const list = (jobAll || []).filter((j) => { const hay = `${j.job_number} ${j.name || ""} ${j.customer_name || ""}`.toLowerCase(); return words.every((w) => hay.includes(w)); });
  const items = list.slice(0, 200).map((j) => {
    const li = el("li", { className: j.takeoffs ? "has" : "" },
      j.takeoffs ? el("span", { className: "tk", textContent: `${j.takeoffs} takeoff${j.takeoffs === 1 ? "" : "s"}` }) : null,
      el("b", { textContent: `${j.job_number} ${j.name || ""}`.trim() }),
      el("small", { textContent: j.customer_name || (j.folder_only ? "Microvellum folder" : "") }));
    li.onclick = () => jobPick(j);
    return li;
  });
  if (!items.length && /\d{2}-?\d{4}/.test(q)) {
    const li = el("li", {}, el("b", { textContent: `Look for ${q} on the M drive` }), el("small", { textContent: "Not in the list" }));
    li.onclick = () => jobPick({ job_number: q, name: "" });
    items.push(li);
  }
  if (!items.length) items.push(el("li", { className: "sub", textContent: "No job matches that." }));
  $("jobSugg").replaceChildren(...items);
}
$("jobNum").oninput = () => { show("jobSugg"); if (jobAll) renderJobSugg(); else loadJobList(); };
$("jobNum").onfocus = () => { show("jobSugg"); if (jobAll) renderJobSugg(); else loadJobList(); };
$("jobNum").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); $("jobSugg").querySelector("li[class], li")?.click(); } };
const tkName = (tk) => tk.file.replace(/\.pdf$/i, "").replace(/^MASTER TAKEOFF( ESTIMATING)?\s*-?\s*/i, "").trim() || tk.file;
async function jobPick(j) {
  show("jobSugg", false);
  $("jobNum").value = "";
  jobBuy = { job: j.job_number, jobName: j.name || "", title: `${j.job_number} ${j.name || ""}`.trim(), takeoffs: [] };
  $("jobPicked").textContent = jobBuy.title; show("jobPicked");
  show("jobChips", false); $("jobList").replaceChildren();
  jobSay("Finding the master takeoffs on the server…", true);
  let r;
  try { r = await service({ action: "job_takeoffs", job: j.job_number }); } catch (e) { jobSay(e.message); return; }
  if (!r.takeoffs?.length) { jobSay("No master takeoff in this job's Microvellum folder yet. Pick another job above."); show("jobSugg"); return; }
  jobBuy.job = r.job; jobBuy.takeoffs = r.takeoffs;
  jobSay("");
  // Nothing is pre-ticked (Tyler 12/17): the buyer ticks the takeoffs they want.
  $("jobTkList").replaceChildren(...r.takeoffs.map((tk) => {
    const cb = el("input", { type: "checkbox" });
    cb.dataset.path = tk.path;
    cb.onchange = () => { const n = $("jobTkList").querySelectorAll("input:checked").length; $("jobMake").disabled = !n; $("jobMake").textContent = n ? `✦ Make the shopping list (${n})` : "✦ Make the shopping list"; };
    return el("li", {}, el("label", {}, cb, el("span", {}, el("b", { textContent: tkName(tk) }),
      el("small", { textContent: `${tk.folder}${tk.side_copy ? " · test/backup copy" : ""} · ${String(tk.modified).slice(0, 10)}` }))));
  }));
  $("jobMake").disabled = true; $("jobMake").textContent = "✦ Make the shopping list";
  show("jobChips");
  // Tyler 12/18: this job's shopping lists (this PC or another) can be opened instead of making a new one.
  let lists = []; try { lists = (await service({ action: "list_all", job: r.job || j.job_number })).lists || []; } catch (_) {}
  if (lists.length && jobBuy && !jobBuy.vendors) {
    $("jobTkList").before(el("div", { className: "job-resume" }, el("div", { className: "sub", textContent: `This job already has ${lists.length === 1 ? "a shopping list" : `${lists.length} shopping lists`}:` }),
      ...lists.map((x) => { const b = el("button", { className: "ghost wide", textContent: `↺ ${x.name} · ${listProgress(x.summary)}` }); b.onclick = () => openList(x.id); return b; }),
      el("small", { className: "sub", textContent: "Or tick takeoffs below for a new list." })));
  }
}
$("jobPicked").onclick = () => { show("jobSugg"); loadJobList(); };
$("jobMake").onclick = () => jobBuild();
async function jobBuild() {
  const paths = [...$("jobTkList").querySelectorAll("input:checked")].map((c) => c.dataset.path);
  const tkPicked = (jobBuy.takeoffs || []).filter((tk) => paths.includes(tk.path)).map(tkName);
  if (!paths.length) { jobSay("Tick at least one takeoff."); return; }
  const seq = ++jobBSeq;
  $("jobMake").disabled = true; $("jobList").replaceChildren();
  jobSay(`Reading ${paths.length} takeoff${paths.length === 1 ? "" : "s"}…`, true);
  let r;
  try { r = await service({ action: "job_buy_list", job: jobBuy.job, paths }); } catch (e) { if (seq === jobBSeq) { jobSay(e.message); $("jobMake").disabled = false; } return; }
  if (seq !== jobBSeq) return;
  $("jobMake").disabled = false;
  // Tyler 12/18: named like "Markle 26-1101 Subs shopping list" (job name, job #, the takeoffs it came from); Rename changes it.
  Object.assign(jobBuy, { id: newListId(), name: [jobBuy.jobName, jobBuy.job, tkPicked.join(", "), "shopping list"].filter(Boolean).join(" "),
    vendors: r.vendors, sheets: r.sheets, edgebanding: r.edgebanding, sites_all: r.sites_all || [], report: null, rev: 0 });
  jobLastJson = "";
  const n = r.vendors.reduce((s, v) => s + v.lines.length, 0);
  jobSay(n ? `${n} hardware items. Untick anything you don't want, then fill each vendor's cart.${r.failed?.length ? ` (${r.failed.length} takeoff couldn't be read.)` : ""}` : "No hardware on these takeoffs.");
  renderJobList();
  $("jobList").scrollIntoView({ behavior: "smooth", block: "start" });
  if (n) runListFit();   // Tyler 12/18: check what goes together right away, in the background
}
// After a PO for one of the job's stores is ordered: mark that store bought and offer the next store.
function jobAfterPo(ordered) {
  $("jobNext")?.remove();
  if (!jobBuy?.vendors || !current) return;
  const dom = jDom(current.domain || current.site_domain || "");
  const v = jobBuy.vendors.find((x) => (dom && jDom(x.site?.domain) === dom) || (x.vendor_name && x.vendor_name === current.vendor));
  if (!v || !v.lines.some((l) => l.got)) return;
  if (ordered && !v.po) { v.po = current.po_number; jobBuy.buying = null; jobSave(); }
  if (!ordered) return;
  const nxt = toBuy();
  const box = el("div", { id: "jobNext", className: "card job-next" },
    el("div", { className: "lbl", textContent: `Job ${jobBuy.title}` }),
    el("div", { textContent: nxt.length ? `${vName(v)} is bought ✓. ${nxt.length} more store${nxt.length === 1 ? "" : "s"} to check out.` : `${vName(v)} is bought ✓.` }));
  if (nxt.length) { const b = el("button", { className: "primary big", textContent: `Next store: ${vName(nxt[0])} →` }); b.onclick = () => goCheckout(nxt[0]); box.append(b); }
  const back = el("button", { className: "ghost wide", textContent: "See the job's list" }); back.onclick = () => { screen("job"); renderJobList(); }; box.append(back);
  document.querySelector(".po-card").after(box);
}
// ---- Filling carts from the buy list (Tyler 12/18) ----
// One screen, like a checklist. Every item says where it usually comes from and how many we have on the shelf.
// Stores are "stops": the store you're on is on top with Fill this cart; every other store has its own
// "Go to <store> & fill" button that opens its site in this tab and fills it (sign in if it asks, then Keep going).
// After a fill, the cart is read back so each item shows ✓ in the cart or ✗ not found, and the store gets a
// "Check out" button that goes into the normal Read cart -> PO flow. Come back here for the next store.
const jNorm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const jDom = (d) => d ? domainOf(`https://${d}`) : "";
const vName = (v) => v.vendor_name || v.vendor;
const siteName = () => site?.vendor || site?.domain || "";
const jobHere = () => { const d = jDom(site?.domain); return d ? (jobBuy?.vendors?.findIndex((v) => jDom(v.site?.domain) === d) ?? -1) : -1; };
const lineLeft = (l) => !l.skip && !l.got;
// Still to try at store v: not already found missing on v's own site (pressing Fill again won't help those).
const lineTry = (l, v) => lineLeft(l) && !(l.miss_dom && l.miss_dom === jDom(v.site?.domain));
// Tyler 12/18: a store can always be tried again (most often the buyer wasn't signed in the first time).
// Try again clears that store's "not found here" marks and fills it again.
const missedAt = (v) => v.lines.filter((l) => lineLeft(l) && l.miss_dom && l.miss_dom === jDom(v.site?.domain));
async function retryStore(v) {
  for (const l of missedAt(v)) { l.miss = null; l.miss_dom = null; }
  v.result = null; jobSave();
  const hi = jobHere();
  if (hi >= 0 && jobBuy.vendors[hi] === v) await fillStore(v, "part"); else await goFill(v);
}
function jobSave() {
  // Every real change gets a new rev and is saved to Supabase too (renders call this; unchanged lists aren't re-saved).
  if (jobBuy?.vendors) {
    if (!jobBuy.id) jobBuy.id = newListId();
    if (!jobBuy.name) jobBuy.name = `${jobBuy.title} shopping list`;
    const { rev, saved_by, ...rest } = jobBuy; const js = JSON.stringify(rest);
    if ((jobLastJson && js !== jobLastJson) || !jobBuy.rev) { jobBuy.rev = Date.now(); jobCloudSave(); }
    jobLastJson = js;
  }
  try { localStorage.setItem("reidbuy.job", JSON.stringify({ at: Date.now(), job: jobBuy })); } catch (_) {}
  const left = jobBuy?.vendors ? jobBuy.vendors.reduce((s, v) => s + v.lines.filter(lineLeft).length, 0) : 0;
  const sub = $("goJob").querySelector("small");
  if (sub) sub.textContent = jobBuy?.vendors ? (left ? `${jobBuy.name || jobBuy.title} · ${left} item${left === 1 ? "" : "s"} still to get` : `${jobBuy.name || jobBuy.title} · all in carts ✓`) : "Make one from a job's takeoffs, fill the carts";
}
(() => { try { const s = JSON.parse(localStorage.getItem("reidbuy.job") || "null"); if (s?.job?.vendors && s.job.id && Date.now() - s.at < 3 * 86400000) { jobBuy = s.job; setTimeout(jobSave, 0); } } catch (_) {} })();
function stockTag(l) {
  const s = l.in_stock; if (!s) return null;
  const need = l.qty || l.buy_qty || 0;
  const txt = s.qty > 0 ? `${s.qty} on the shelf${s.where?.length ? ` (${s.where.join(", ")})` : ""}` : "none on the shelf";
  return el("span", { className: `stk ${s.qty >= need && s.qty > 0 ? "ok" : s.qty > 0 ? "some" : "none"}`, textContent: txt });
}
function jobLineRow(l, v, showWhere) {
  const cb = el("input", { type: "checkbox", checked: !l.skip });
  cb.disabled = !!l.got;
  cb.onchange = () => { l.skip = !cb.checked; jobSave(); renderJobList(); };
  const pr = l.got && l.prices?.[l.got_dom]?.price;
  const stat = l.got ? el("div", { className: "st ok", textContent: `✓ In your ${l.got} cart${pr ? ` · ${money(pr)}` : ""}${l.got_qty && l.got_qty < l.buy_qty ? ` (only ${l.got_qty}: fix the qty)` : ""}` })
    : l.miss ? el("div", { className: "st no", textContent: `✗ Didn't go in at ${l.miss}` }) : null;
  const where = showWhere && v ? el("div", { className: "where", textContent: `Usually from ${vName(v)}` }) : null;
  return el("label", { className: `job-line${l.got ? " got" : ""}${l.skip ? " off" : ""}` }, cb,
    el("div", {}, el("div", { textContent: l.description }),
      el("div", { className: "pn" }, [l.part ? `${l.part}${v && partFor(l, v) !== l.part ? ` (this store: ${partFor(l, v)})` : ""}` : "no part #", l.pack, l.store_guess ? "store not on the takeoff" : null].filter(Boolean).join(" · "), " ", stockTag(l)),
      l.already_on_po ? el("div", { className: "had", textContent: `Already on ${l.already_on_po.pos.join(", ")} (${l.already_on_po.qty})` }) : null,
      l.history ? el("div", { className: "pn", textContent: `Usually ${l.history.usual || l.history.last?.vendor}${l.history.last?.unit_cost ? ` · ${money(l.history.last.unit_cost)}` : ""}${l.history.last?.at ? ` on ${dShort(l.history.last.at)}` : ""}${l.moved_from ? ` (takeoff says ${l.moved_from})` : ""}` }) : null,
      where, stat, cheaperHint(l) ? el("div", { className: "cheap", textContent: cheaperHint(l) }) : null, listFitTag(l)),
    el("div", { className: "q" }, el("b", { textContent: l.pack_size > 1 ? `${l.boxes} box${l.boxes === 1 ? "" : "es"}` : `${l.buy_qty}` }),
      el("div", { className: "pn", textContent: l.pack_size > 1 ? `need ${l.qty}` : "" }), el("div", { className: "pn", textContent: jobMoney(l.est_cost) })));
}
function storeCard(v, here) {
  const left = v.lines.filter(lineLeft), got = v.lines.filter((l) => l.got), name = vName(v);
  const tryN = v.lines.filter((l) => lineTry(l, v)).length;
  const head = el("div", { className: "job-vhead" }, el("span", {}, here ? `You're on ${name}` : name, " ",
    el("small", { textContent: `${v.lines.length} item${v.lines.length === 1 ? "" : "s"}${got.length ? ` · ${got.length} in cart` : ""}${left.length && got.length ? ` · ${left.length} left` : ""}` })));
  const kids = [head];
  if (v.result) kids.push(el("div", { className: `job-result ${v.result.miss ? "warn" : "ok"}`, textContent: v.result.text }));
  kids.push(...v.lines.map((l) => jobLineRow(l, v, false)));
  const btns = el("div", { className: "job-foot" });
  const missed = missedAt(v);
  if (missed.length && v.site?.domain && !jobBusy) {
    btns.append(el("div", { className: "sub", textContent: `${missed.length === 1 ? "1 item wasn't" : `${missed.length} items weren't`} added on ${name}. Not signed in? Sign in, then try again. Or add ${missed.length === 1 ? "it" : "them"} by hand, or untick.` }));
    const b = el("button", { className: "ghost wide", textContent: `↻ Try ${name} again (${missed.length})` });
    b.onclick = () => retryStore(v);
    btns.append(b);
  }
  if (tryN) {
    if (here) {
      // the big Next step button at the top fills this store
    } else if (v.site?.domain) {
      const b = el("button", { className: "ghost wide", textContent: `Go to ${name} & fill (${tryN}) →` });
      b.onclick = () => goFill(v);
      btns.append(b);
      if (site?.domain) { const t = el("button", { className: "link", textContent: `or look for these on ${siteName()} instead` }); t.onclick = () => fillStore(v, "search"); btns.append(t); }
    } else {
      btns.append(el("div", { className: "sub", textContent: "No website saved for this store: order by phone or in store (📞 on the first screen)." }));
      if (site?.domain) { const t = el("button", { className: "link", textContent: `Look for these on ${siteName()}` }); t.onclick = () => fillStore(v, "search"); btns.append(t); }
    }
  }
  if (v.po) kids.splice(1, 0, el("div", { className: "job-result ok", textContent: `✓ Bought on ${v.po}` }));
  else if (got.length && (here || v.site?.domain)) {
    const c = el("button", { className: "ghost wide", textContent: here ? `Check out on ${name} →` : `Go check out on ${name} →` });
    c.onclick = () => goCheckout(v);
    btns.append(c);
  }
  if (btns.childNodes.length) kids.push(btns);
  const card = el("div", { className: `job-vendor${here ? " here" : ""}` }, ...kids);
  card.dataset.v = v.vendor;
  return card;
}
function renderJobList() {
  if (!switching && jobBuy?.vendors) undoSwitch();
  const r = jobBuy; if (!r?.vendors) return;
  show("jobFull", !BOARD);
  listPickerOff(false);   // a list is open: the job picker steps aside (Back -> all lists -> + New)
  if (document.body.classList.contains("board")) { renderBoard(); jobSave(); return; }
  const hi = jobHere(); const out = [];
  const all = r.vendors.flatMap((v) => v.lines), want = all.filter((l) => !l.skip), got = want.filter((l) => l.got);
  const bar = el("div", { className: "job-progress" }, el("div", { style: `width:${want.length ? Math.round(100 * got.length / want.length) : 0}%` }));
  out.push(el("div", { className: "job-sum" },
    el("b", { textContent: r.vendors.every((v) => v.po || !v.lines.some((l) => !l.skip)) ? "This job is all bought ✓" : got.length === want.length && want.length ? "Everything is in a cart ✓" : `${got.length} of ${want.length} items in carts` }), bar,
    el("small", { textContent: got.length === want.length && want.length ? "Now check out each store; after each PO it takes you to the next one." : "Fill all the carts first, or do one store at a time: fill, check out, next." }),
    el("button", { className: "link", textContent: "⤢ See everything full page (prices, shelf, what's where)", onclick: openFullPage })));
  out.unshift(listHead());
  if (r.report) out.push(reportBox());
  const tot = totalsCard(); if (tot) out.push(tot);
  const fc = listFitCard(); if (fc) out.push(fc);
  else if (want.length) { const b = el("button", { className: "link fit-go", textContent: "🔍 Check which items go together (and what's missing)" }); b.onclick = runListFit; out.push(b); }
  const fillable = r.vendors.filter((v) => v.site?.domain && v.lines.some((l) => lineTry(l, v) && l.part));
  const buyNext = toBuy();
  // One big "next step" button (Tyler 12/18: simple enough for a 10-year-old). Other choices are small.
  const acts = el("div", { className: "job-foot job-nextstep" });
  const hv = hi >= 0 ? r.vendors[hi] : null, hTry = hv ? hv.lines.filter((l) => lineTry(l, hv) && l.part).length : 0;
  const big = (t, fn, sub) => { const b = el("button", { className: "primary big", textContent: t }); b.onclick = fn; acts.append(el("div", { className: "lbl", textContent: "Next step" }), b); if (sub) acts.append(el("small", { className: "sub", textContent: sub })); };
  const small = (t, fn) => { const b = el("button", { className: "link", textContent: t }); b.onclick = fn; acts.append(b); };
  const leftAll = want.filter((l) => !l.got).length, anyGot = got.length > 0;
  const autoOk = leftAll && (fillable.length || all.some((l) => lineLeft(l) && l.history?.usual_id));
  if (!jobBusy && !autoRun && autoOk && !anyGot) {
    big(`✦ Do it all for me (${leftAll} items)`, doItAll, "Claude puts each item in the cart of the store we usually buy it from (or the takeoff's store), tries the other store if it's not there, then shows a report. Sign in if a store asks, then tap Keep going. Nothing is bought.");
  } else if (!jobBusy && !autoRun) {
    if (hTry) {
      big(`✦ Fill this ${vName(hv)} cart (${hTry})`, () => fillStore(hv, "part"), "Claude adds them to the cart. Nothing is bought.");
      if (fillable.length > 1) small(`or fill all ${fillable.length} stores' carts`, fillAll);
    } else if (fillable.length > 1) {
      big(`✦ Fill all the carts (${fillable.length} stores)`, fillAll, `${fillable.map(vName).join(" → ")}. Sign in if a store asks, then tap Keep going. Nothing is bought.`);
      if (buyNext.length) small(`or check out ${vName(buyNext[0])} now`, () => goCheckout(buyNext[0]));
    } else if (fillable.length === 1) {
      big(`Go to ${vName(fillable[0])} & fill (${fillable[0].lines.filter((l) => lineTry(l, fillable[0])).length}) →`, () => goFill(fillable[0]), "Opens their website and fills the cart. Nothing is bought.");
      if (buyNext.length) small(`or check out ${vName(buyNext[0])} now`, () => goCheckout(buyNext[0]));
    } else if (leftAll) {
      big(`🔎 Find the other ${leftAll} at other stores`, finderOpen, "Claude looks for each one at the stores you pick and shows the prices side by side. Nothing is bought.");
      if (buyNext.length) small(`or check out ${vName(buyNext[0])} now`, () => goCheckout(buyNext[0]));
    } else if (buyNext.length) {
      big(`Check out ${vName(buyNext[0])} →`, () => goCheckout(buyNext[0]), buyNext.length > 1 ? `Then ${buyNext.slice(1).map(vName).join(", ")}. After each PO it takes you to the next store.` : "Read the cart, get the PO, check out.");
    }
  }
  if (!jobBusy && !autoRun && !finder.open && (fillable.length || !leftAll) && want.some((l) => !l.got || Object.keys(l.looks || {}).length || anyGot)) { const b = el("button", { className: "ghost wide", textContent: leftAll ? `🔎 Find missing items and compare prices (${leftAll})` : "🔎 Compare prices at other stores" }); b.onclick = finderOpen; acts.append(b); }
  if (!jobBusy && !autoRun && autoOk && anyGot) small(`✦ or do it all for the ${leftAll} still to get`, doItAll);
  if (finder.open) out.push(finderCard()); else if (acts.childNodes.length) out.push(acts);
  out.push(el("div", { className: "job-foot" }, startOverBtn()));   // Tyler/Claude 12/21: same Clear as the full page (fix-it #46)
  if (hi < 0 && !acts.childNodes.length) out.push(el("div", { className: "sub job-hint", textContent: site?.domain ? `${siteName()} isn't where we usually buy these. Use a store's Go button below.` : "Tap a store's Go button below to open its website and fill the cart." }));
  // order: the store you're on, then stores with the most still to get, done stores last
  const order = r.vendors.map((v, i) => ({ v, i, left: v.lines.filter(lineLeft).length })).filter((o) => o.v.lines.length).sort((a, b) => (a.i === hi ? -1 : b.i === hi ? 1 : 0) || (b.left > 0) - (a.left > 0) || (b.v.site ? 1 : 0) - (a.v.site ? 1 : 0) || b.left - a.left);
  const done = [];
  for (const o of order) {
    if (!o.left && o.i !== hi && (o.v.po || !o.v.lines.some((l) => l.got))) done.push(o.v); else out.push(storeCard(o.v, o.i === hi));
  }
  if (done.length) out.push(el("details", { className: "job-other" }, el("summary", { textContent: `Done ✓ (${done.map(vName).join(", ")})` }), ...done.map((v) => storeCard(v, false))));
  const other = (title, items, line) => items?.length ? el("details", { className: "job-other" }, el("summary", { textContent: `${title} (${items.length}) · not filled by this` }),
    ...items.map((x) => el("div", { className: "job-line" }, el("span"), el("div", { textContent: line(x) }), el("div", { className: "q", textContent: jobMoney(x.ext) })))) : null;
  out.push(other("Sheet goods", r.sheets, (s) => `${s.qty} × ${s.description}${s.width ? ` ${s.width}×${s.length}` : ""}${s.vendor ? ` · ${s.vendor}` : ""}${s.part ? ` · #${s.part}` : ""}  (${s.from})`));
  out.push(other("Edgebanding", r.edgebanding, (e) => `${e.rolls ?? "?"} roll(s) ${e.description}${e.vendor ? ` · ${e.vendor}` : ""}${e.part ? ` · #${e.part}` : ""}  (${e.from})`));
  out.push(el("div", { id: "jobTaskSlot" }));
  // Tyler/Claude 12/18: if taskOut was dropped from the page by an earlier rebuild, getElementById gave null and this threw. Park it safely in taskBox before the list is rebuilt.
  const to = $("taskOut") || taskOutNode;
  const keep = to && to.parentElement?.id === "jobTaskSlot" && !to.hidden ? to : null;
  if (to && !keep) $("taskBox").append(to);
  $("jobList").replaceChildren(...out.filter(Boolean));
  if (signGateEl) $("jobList").prepend(signGateEl);
  if (keep) placeTaskOut(hi >= 0 ? r.vendors[hi].vendor : null);
  jobSave();
}
// Claude's live log sits right under the store card it's working on.
function placeTaskOut(vendorKey) {
  const card = finder.running ? $("jobList").querySelector(".finder") : vendorKey ? [...$("jobList").querySelectorAll(".job-vendor")].find((c) => c.dataset.v === vendorKey) : null;
  const slot = el("div", { id: "jobTaskSlot" }); $("jobTaskSlot")?.remove();
  (card || $("jobList")).append(slot); slot.append($("taskOut") || taskOutNode);   // the old slot may have just been removed with the box inside it
}
// Re-sort when the buyer switches to another store's tab.
let jobLastSite = "", jobBusy = false;
setInterval(() => { if (!jobBusy && jobBuy?.vendors && !$("jobScreen").hidden && (site?.domain || "") !== jobLastSite) { jobLastSite = site?.domain || ""; renderJobList(); } }, 1500);
// "Go to Häfele & fill": open the store in this tab, then fill. If it wants a sign-in, Claude hands back and the
// buyer signs in and taps Keep going; the fill carries on from there.
async function goFill(v) {
  jobSay(`Opening ${vName(v)}…`, true);
  await openStore(v, false);
  jobSay("");
  renderJobList();
  if (jobHere() < 0) { jobSay(`That didn't open ${vName(v)}. Open its website yourself, then tap Fill this cart.`); return false; }
  await fillStore(v, "part");
  return true;
}
async function openStore(v, cart) {
  // Tyler/fixer 12/18 (fix-it #38): Hafele's home page is a worldwide page that makes the buyer hunt for the US sign-in; open the US store.
  const START = { "hafele.com": "https://www.hafele.com/us/en/" };
  const dom = v.site.domain.replace(/^www\./, "");
  const url = (cart && v.site.cart_url) || START[dom] || `https://www.${dom}/`;
  const t = await activeTab();
  if (t?.id && /^https?:/.test(t.url || "")) await chrome.tabs.update(t.id, { url }); else await chrome.tabs.create({ url, active: true });
  const t2 = await activeTab(); if (t2?.id) await waitForTab(t2.id, 15000);
  site = null; await refreshSite(); jobLastSite = site?.domain || "";
}
// Tyler 12/18: fill every store's cart in one go, so everything is ready before buying anything.
let jobAllRun = false;
async function fillAll() {
  jobAllRun = true;
  for (const v of jobBuy.vendors) {
    if (!jobAllRun) break;
    if (!v.site?.domain || !v.lines.some((l) => lineTry(l, v) && l.part)) continue;
    const ok = await goFill(v);
    if (!ok) break;
  }
  jobAllRun = false;
  renderJobList();
  $("jobList").scrollIntoView({ behavior: "smooth", block: "start" });
}
// Stores whose cart is filled but not bought yet, in order.
const toBuy = () => (jobBuy?.vendors || []).filter((v) => v.site?.domain && !v.po && v.lines.some((l) => l.got));
// Tyler 12/18: check out one store, issue its PO, then on to the next store until the job is fully bought.
async function goCheckout(v) {
  screen("job"); jobSay(`Opening your ${vName(v)} cart…`, true);
  await openStore(v, true);
  jobSay("");
  jobBuy.buying = v.vendor; jobSave();
  $("goCart").onclick();
}
async function readCartLines() {
  const t = await activeTab();
  let url = site?.cart_url;
  if (!url && t?.id) { try { [{ result: url }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: findCartLinkInTab }); } catch (_) {} }
  const page = url ? await readInBackground(url) : await readTab(t.id);
  const r = await readCartService(page);
  return r.cart?.is_cart ? r.cart.lines || [] : null;
}
// ---- Sign in first (Tyler 12/18): "something that recognizes if you haven't signed into a website yet, tells you you
// need to sign in before it can continue, and a button to continue after you've signed in."
// Before filling a store, the add-on reads the page: "Sign out" / "Hi Tyler" = signed in; only "Sign in" / "Log in" =
// signed out. Signed out: a big 🔒 card, the fill waits; "I'm signed in, keep going" carries on. Once the buyer says
// they're signed in to a store, it doesn't ask again for 10 hours.
const SIGNED_OK = "reidbuy.signedok";
let signGateEl = null;
function signOkRecent(dom) { try { const m = JSON.parse(localStorage.getItem(SIGNED_OK) || "{}"); return !!m[dom] && Date.now() - m[dom] < 10 * 3600e3; } catch (_) { return false; } }
function signOkMark(dom) { try { const m = JSON.parse(localStorage.getItem(SIGNED_OK) || "{}"); m[dom] = Date.now(); localStorage.setItem(SIGNED_OK, JSON.stringify(m)); } catch (_) {} }
async function signedInState() {
  const t = await activeTab().catch(() => null); if (!t?.id || !/^https?:/.test(t.url || "")) return "unknown";
  let page = null; try { [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: readPageInTab }); } catch (_) { return "unknown"; }
  const txt = `${page?.title || ""}\n${page?.text || ""}`.slice(0, 80000);
  const outWord = /\b(sign|log)\s?-?in\b|\blogin\b|\bcreate (an )?account\b|\bregister\b/i.test(txt);
  if (/\b(sign|log)\s?-?(out|off)\b/i.test(txt) || /\b(hi|hello|welcome)(,\s*|\s+)(?!to\b|back\b|guest\b)[A-Z][a-z]+/.test(txt)) return "in";
  if (/\b(my orders|order history|my lists|quick ?order)\b/i.test(txt) && !outWord) return "in";
  return outWord ? "out" : "unknown";
}
function signGate(v) {
  return new Promise((res) => {
    const name = vName(v), dom = jDom(site?.domain || v.site?.domain);
    const go = el("button", { className: "primary big", textContent: "✓ I'm signed in, keep going" });
    const skip = el("button", { className: "link", textContent: `Skip ${name} for now` });
    const done = (ok) => { signGateEl?.remove(); signGateEl = null; jobBusy = false; res(ok); };
    signGateEl = el("div", { className: "sign-gate" },
      el("div", { className: "sg-top" }, el("span", { className: "sg-lock", textContent: "🔒" }), el("b", { textContent: `Sign in to ${name} first` })),
      el("div", { textContent: `Claude can't add to your cart until you're signed in. Click Sign in (or Log in) at the top of the ${name} page; 1Password can fill it. Then come back here and tap:` }),
      go, skip);
    jobBusy = true; jobSay("");
    renderJobList();   // hides the other buttons while it waits; the card stays on top
    if (!signGateEl.isConnected) $("jobList").prepend(signGateEl); signGateEl.scrollIntoView({ behavior: "smooth", block: "start" });
    go.onclick = async () => {
      go.disabled = true; go.textContent = "Checking…";
      const s = await signedInState();
      if (s === "out" && !go.dataset.warned) { go.dataset.warned = "1"; go.disabled = false; go.textContent = "Still looks signed out. Tap again to keep going anyway"; return; }
      signOkMark(dom); done(true);
    };
    skip.onclick = () => done(false);
  });
}
async function ensureSignedIn(v) {
  const dom = jDom(site?.domain); if (!dom || signOkRecent(dom)) return true;
  jobSay(`Checking you're signed in to ${vName(v)}…`, true);
  const s = await signedInState(); jobSay("");
  if (s === "in") { signOkMark(dom); return true; }
  if (s === "unknown") return true;   // can't tell: go ahead (Claude still stops for a sign-in page)
  return signGate(v);
}
// The cart line for this item, if it's there.
const inCart = (l, v, cart) => { const ps = [...new Set([jNorm(partFor(l, v)), jNorm(l.part)])].filter(Boolean); return cart.find((c) => ps.some((p) => jNorm(c.vendor_part_number).includes(p) || jNorm(c.description).includes(p))) || null; };
// Read the cart in the tab the buyer is looking at (some stores only draw the whole cart when it's on screen).
async function cartOnScreen(v) { await openStore(v, true); await sleep(2500); const t = await activeTab(); if (!t?.id) return null; if (!v.site?.cart_url) { try { const [{ result: url }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: findCartLinkInTab }); if (url) { await chrome.tabs.update(t.id, { url }); await waitForTab(t.id, 15000); await sleep(2500); } } catch (_) {} } const c = await readCartService(await readTab(t.id)); return c.cart?.is_cart ? c.cart.lines || [] : null; }
// mode "part": this store's own part numbers (Quick Order). mode "search": another store's items, exact matches only.
function fillStore(v, mode, o) { return new Promise((res) => fillStore0(v, mode, res, o)); }
// Fast fill (12/30, tried on the real site with a real job list): Richelieu's Quick order page takes the whole list at once.
// It remembers the form between visits and ADDS to it, so this only goes ahead when the form is empty and reads zero.
// One bad part number blocks the whole add, so bad rows are blanked first. Anything unexpected -> nothing is added and the slower way runs.
const QUICK = { "richelieu.com": "https://www.richelieu.com/us/en/produit/modeRapide/index.php" };
async function quickFill(v, lines, dom) {
  const url = QUICK[dom], t = await activeTab(); if (!url || !t?.id || lines.length < 2) return null;
  const run = ++tkRun, off = () => run !== tkRun, code = (l) => partFor(l, v).trim();
  if (lines.some((l) => !/^[\w.\/-]{3,30}$/.test(code(l)) || !(l.buy_qty > 0))) return null;
  const look = async () => { try { const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutSnapshotInTab }); return result; } catch (_) { return null; } };
  const act = async (a) => { try { const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutActInTab, args: [a] }); return !!result?.length && result.every((x) => x.ok); } catch (_) { return false; } };
  const btn = (p, re) => p.items.find((i) => i.kind === "button" && re.test(i.label.trim()));
  const total = (p) => { const m = p?.text.match(/Merchandise total \(([\d,]+) items?\)/i); return m ? Number(m[1].replace(/,/g, "")) : null; };
  tkTab = t.id; show("taskStop"); tkLog(`Putting ${lines.length} items on ${siteName()}'s Quick order page…`, true);
  await chrome.tabs.update(t.id, { url }); await waitForTab(t.id, 12000); if (off()) return "stop";
  let p = await look(); const paste = p?.items.find((i) => i.kind === "text" && /copyPaste|copy-paste/i.test(i.label));
  const used = p?.items.some((i) => i.kind === "text" && /^(product #|qte_)/i.test(i.label) && i.value) || /does not exist|enter a quantity|must be a multiple/i.test(p?.text || "");
  if (!paste || total(p) !== 0 || used) { if (used || total(p)) tkLog("Someone left items on the Quick order page, so I'll add these one at a time instead."); return null; }
  if (!(await act([{ n: paste.n, do: "fill", value: lines.map((l) => `${code(l)};${Math.round(l.buy_qty)}`).join(";") }]))) return null;
  const imp = btn(p, /^import$/i); if (!imp || !(await act([{ n: imp.n, do: "click" }]))) return null;
  await waitForTab(t.id, 15000); if (off()) return "stop";
  p = await look(); if (!p || total(p) === null) return null;
  // Rows it couldn't use: a part number it doesn't know (still typed in its box), or an amount it won't take.
  const boxes = p.items.filter((i) => i.kind === "text" && /^(product #|qte_)/i.test(i.label)), bad = [], wipe = [];
  boxes.forEach((b, i) => { if (/^product #/i.test(b.label) && b.value) { bad.push(b.value); wipe.push({ n: b.n, do: "fill", value: "" }); if (/^qte_/i.test(boxes[i + 1]?.label || "")) wipe.push({ n: boxes[i + 1].n, do: "fill", value: "" }); } });
  if (/must be a multiple|enter a quantity/i.test(p.text)) { tkLog("Richelieu wants a different amount for one of these. Look at the red words on the page.", true); return "look"; }
  for (let i = 0; i < wipe.length; i += 12) if (!(await act(wipe.slice(i, i + 12)))) return "look";
  const mark = () => { for (const l of lines) if (bad.some((b) => jNorm(b) === jNorm(code(l)))) l.quick_no = dom; else delete l.quick_no; if (bad.length) tkLog(`${siteName()} doesn't know ${bad.join(", ")}.`); };
  if (!total(p)) { const c = btn(p, /^calculate price$/i); if (!bad.length || !c) return "look"; await act([{ n: c.n, do: "click" }]); await waitForTab(t.id, 12000); mark(); return "done"; }   // nothing usable: leave the form clean
  const add = btn(p, /^add to cart$/i); if (off()) return "stop"; if (!add || !(await act([{ n: add.n, do: "click" }]))) return "look";
  await waitForTab(t.id, 15000); p = await look();
  if (!/\/cart\b/i.test(p?.url || "")) return "look";
  mark(); return "done";
}
async function fillStore0(v, mode, res, o = {}) {
  const lines = o.only ? o.only.filter((l) => lineLeft(l) && partFor(l, v)) : v.lines.filter((l) => (mode === "search" ? lineLeft(l) && l.miss_dom !== jDom(site?.domain) : lineTry(l, v) && partFor(l, v)));
  const noPart = mode === "part" ? v.lines.filter((l) => lineLeft(l) && !l.part) : [];
  if (!lines.length) { jobSay(noPart.length ? `${noPart.length} item${noPart.length === 1 ? " has" : "s have"} no part number: add by hand.` : "Nothing ticked to add."); res(); return; }
  const t = await activeTab();
  if (!t?.id || !/^https?:/.test(t.url || "")) { jobSay("Open the store's website first."); res(); return; }
  const here = siteName(), hereDom = jDom(site?.domain);
  if (!(await ensureSignedIn(v))) { jobSay(`Skipped ${here}. Sign in and tap its Fill button when you're ready.`); renderJobList(); res(); return; }
  jobBusy = true; v.result = null;
  $("taskLog").replaceChildren(); placeTaskOut(v.vendor); show("taskOut");
  $("taskOut").scrollIntoView({ behavior: "smooth", block: "nearest" });
  const per = mode === "part" && !o.single ? 8 : 1;
  const chunks = []; for (let i = 0; i < lines.length; i += per) chunks.push(lines.slice(i, i + per));
  const found = new Map();
  const finish = async () => {
    jobSay(`Checking your ${here} cart…`, true);
    let cart = null; try { cart = await readCartLines(); } catch (_) {}
    // Claude 1/1/2027 (Tyler: "the shopping list has a few missing because they couldn't find them"): a whole group of 8 had not gone in
    // at Häfele after a sign-in, and was called "not found". Anything missing is checked again in the cart on screen before it's called missing.
    if (mode === "part" && (!cart || lines.some((l) => !inCart(l, v, cart)))) { jobSay(`Looking at your ${here} cart again to be sure…`, true); const c2 = await cartOnScreen(v).catch(() => null); if (c2 && c2.length > (cart?.length || 0)) cart = c2; }
    jobSay("");
    for (const l of lines) {
      let hit = null;
      if (cart) {
        hit = inCart(l, v, cart);
        if (!hit && mode === "search" && found.get(l)) hit = { qty: null };
        // Some stores swap in their own number for the same part (174H7100E becomes 174H710180). If just one cart line starts the same way
        // and has our exact amount, that's it. Otherwise it would say "not found" and get bought twice.
        if (!hit && mode === "part" && l.quick_no !== hereDom) { const k = jNorm(partFor(l, v)).slice(0, 6), same = cart.filter((c) => k.length === 6 && jNorm(c.vendor_part_number).startsWith(k) && Number(c.qty) === Number(l.buy_qty) && !lines.some((o) => o !== l && jNorm(partFor(o, v)) === jNorm(c.vendor_part_number)));
          if (same.length === 1) { hit = same[0]; l.part_at = { ...(l.part_at || {}), [hereDom]: hit.vendor_part_number }; } }
      } else if (found.get(l)) hit = { qty: null };
      l.tries = [...(l.tries || []), { store: here, dom: hereDom, ok: !!hit, at: Date.now() }].slice(-6);
      if (hit && Number(hit.unit_cost) > 0) { l.prices = l.prices || {}; l.prices[hereDom] = { store: here, price: Number(hit.unit_cost), at: Date.now() }; }
      if (hit) { l.got = here; l.got_dom = hereDom; l.got_qty = Number(hit.qty) || null; l.miss = null; l.miss_dom = null; }
      else { l.miss = here; l.miss_dom = hereDom; }
    }
    // Some didn't go in, and we could see the cart, so it can't double up: try those one at a time, once.
    const odd = (cart || []).filter((c) => !allLines().some(({ l: x }) => inCart(x, v, [c])));   // cart lines we can't match: one could be this item under the store's own number
    const again = mode === "part" && !o.single && cart ? lines.filter((l) => l.miss_dom === hereDom && l.quick_no !== hereDom && !odd.some((c) => Number(c.qty) === Number(l.buy_qty))) : [];
    if (again.length) {
      for (const l of again) { l.miss = null; l.miss_dom = null; }
      jobBusy = false; jobSave(); tkLog(`${again.length} didn't go in with the group. Trying ${again.length === 1 ? "it" : "them one at a time"}…`, true);
      await openStore(v, false); await fillStore(v, "part", { only: again, single: true });
    }
    const ok = lines.filter((l) => l.got_dom === hereDom).length, miss = lines.length - ok;
    v.result = { miss, text: `${ok ? `✓ ${ok} added to your ${here} cart.` : `Nothing went into your ${here} cart.${mode === "part" ? ` If you weren't signed in, sign in and tap Try ${here} again.` : ""}`}${miss ? ` ✗ ${miss} didn't go in here. Use 🔎 Find the rest to look at other stores.` : ""}${noPart.length ? ` ${noPart.length} with no part # to add by hand.` : ""}${cart ? "" : " (Couldn't read the cart back to double-check.)"}` };
    jobBusy = false; show("taskOut", false);
    renderJobList();
    $("jobList").querySelector(`.job-vendor.here, .job-vendor[data-v="${CSS.escape(v.vendor)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    res();
  };
  const next = (k) => {
    if (k >= chunks.length) { finish(); return; }
    const items = chunks[k].map((l) => mode === "part"
      ? `${partFor(l, v)} = ${l.pack_size > 1 ? `${l.buy_qty} pieces in all (${l.boxes} boxes of ${l.pack_size})` : `${l.buy_qty} pcs`}`
      : `"${l.description}"${l.part ? ` (maker # ${l.part})` : ""} = ${l.buy_qty} pcs`).join("; ");
    const task = mode === "part"
      ? `Add to the cart by part number (Quick Order / order by item number if the site has it). Keep what's already in the cart. Quantities are PIECES: if the site counts single pieces (most do, even when it says "multiples of 10"), type the number of pieces; type the number of boxes only when the price shown is clearly for a whole box. If a quick order form already has items on it, leave that form alone and add these another way. If the site makes you sign in before you can add to the cart or use Quick Order, don't skip anything: hand back and ask the buyer to sign in. If a part number isn't found, skip it and keep going; finish with done and list what you added and what wasn't found. Items: ${items}`
      : `Find this item on this site and add it to the cart ONLY if it is clearly the same product (same maker part number, or exact same item). Try the maker # in the site search, then the name. If it's not here after that, don't keep looking: finish with done and say "not found here". Keep what's already in the cart. Item: ${items}`;
    $("taskText").value = task;
    tkLog(mode === "search" ? `Item ${k + 1} of ${chunks.length}: ${chunks[k][0].description}` : `Adding ${chunks.length > 1 ? `group ${k + 1} of ${chunks.length}` : `${lines.length} item${lines.length === 1 ? "" : "s"}`} to the cart…`, true);
    runTask(true, task.slice(0, 2000), (r) => {
      if (mode === "search") found.set(chunks[k][0], !r?.stuck && !/not found|doesn.t have|couldn.t find|no match/i.test(r?.answer || ""));
      next(k + 1);
    }, true);
  };
  // The fast way first. Parts it already said no to go straight to the slower way, one search at a time.
  const q = mode === "part" && !lines.some((l) => l.quick_no === hereDom) ? await quickFill(v, lines, hereDom) : null;
  if (q === "stop") { res(); return; }
  if (q === "look") { jobBusy = false; jobSay(`Look at the ${here} page: something there needs a person. Nothing was ordered.`); renderJobList(); res(); return; }
  if (q === "done") finish(); else next(0);
}
// ---- Big picture: full page board, Do it all, prices, saved progress (Tyler 12/18) ----
// "The guy that's doing this is gonna need to be able to see the big picture": one table with every item, where it
// usually comes from and what we paid, how many are on the shelf, which cart it's in now (and at what price), where
// it wasn't found, prices seen at each store with the cheapest marked, and what's bought. Opens full page in its own tab
// (⤢ Full page). Progress saves per job in Supabase, so it survives a restart, another PC or another buyer.
let boardFilter = "all", boardQ = "", boardGroup = true;
const partFor = (l, v) => (l.part_at && l.part_at[jDom(v?.site?.domain)]) || l.part;
const dShort = (s) => { const d = String(s || "").slice(0, 10).split("-"); return d.length === 3 ? `${+d[1]}/${+d[2]}/${d[0].slice(2)}` : ""; };
// Every price we've seen for the item: cart read-backs this job, plus what we paid on past POs.
function linePrices(l) {
  const seen = Object.values(l.prices || {}).filter((p) => p.price > 0).map((p) => ({ store: p.store, price: p.price, when: p.seen ? "seen" : "in cart" }));
  return seen.sort((a, b) => a.price - b.price);
}
function cheaperHint(l) {
  const ps = linePrices(l); if (ps.length < 2) return null;
  const best = ps[0], mine = l.got ? ps.find((p) => p.store === l.got) : null;
  if (mine && mine.store !== best.store && best.price < mine.price - 0.005) return `★ Cheaper at ${best.store}: ${money(best.price)} vs ${money(mine.price)}`;
  return null;
}
function lineState(l, v) {
  if (l.skip) return { k: "off", t: "Unticked" };
  if (v.po && l.got) return { k: "bought", t: `Bought · ${v.po}` };
  if (l.got) return { k: "cart", t: `In ${l.got} cart${l.got_qty ? ` ×${l.got_qty}` : ""}${l.prices?.[l.got_dom]?.price ? ` · ${money(l.prices[l.got_dom].price)}` : ""}` };
  if (l.miss) return { k: "miss", t: `Didn't go in at ${l.miss}` };
  return { k: "todo", t: `To get${v.site?.domain ? ` at ${vName(v)}` : " (no website)"}` };
}
const allLines = () => (jobBuy?.vendors || []).flatMap((v) => v.lines.map((l) => ({ l, v })));
function boardCounts() {
  const a = allLines(), want = a.filter(({ l }) => !l.skip);
  const st = (k) => want.filter(({ l, v }) => lineState(l, v).k === k).length;
  const est = want.reduce((s, { l }) => s + (l.est_cost || 0), 0);
  const cart = want.filter(({ l }) => l.got).reduce((s, { l }) => s + ((l.prices?.[l.got_dom]?.price || 0) * (l.got_qty || l.buy_qty || 0)), 0);
  const shelf = want.filter(({ l }) => l.in_stock?.qty >= (l.qty || 1) && l.in_stock.qty > 0).length;
  return { all: a.length, want: want.length, cart: st("cart"), bought: st("bought"), miss: st("miss"), todo: st("todo"), off: a.length - want.length, est, cartTotal: cart, shelf };
}
function renderBoard() {
  const r = jobBuy; if (!r?.vendors) return;
  const c = boardCounts();
  const tile = (n, label, cls, f) => { const b = el("button", { className: `bt ${cls || ""}${boardFilter === f ? " on" : ""}` }, el("b", { textContent: n }), el("span", { textContent: label })); b.onclick = () => { boardFilter = boardFilter === f ? "all" : f; renderJobList(); }; return b; };
  const tiles = el("div", { className: "board-tiles" },
    tile(c.want, "items", "", "all"), tile(c.todo, "still to get", "todo", "todo"), tile(c.cart, "in carts", "cart", "cart"),
    tile(c.miss, "not found", "miss", "miss"), tile(c.bought, "bought", "bought", "bought"), tile(c.off, "unticked", "off", "off"),
    el("div", { className: "bt money" }, el("b", { textContent: money(c.cartTotal) }), el("span", { textContent: `in carts · takeoff est. ${money(c.est)}` })));
  const q = el("input", { placeholder: "Search items, part #, store…", value: boardQ });
  q.oninput = () => { boardQ = q.value; renderBoardRows(); };
  const grp = el("label", { className: "board-chk" }, el("input", { type: "checkbox", checked: boardGroup }), " Group by store");
  grp.querySelector("input").onchange = (e) => { boardGroup = e.target.checked; renderBoardRows(); };
  const tools = el("div", { className: "board-tools" }, q, grp, startOverBtn(), deleteListBtn());
  const rows = el("div", { id: "boardRows" });
  // Tyler/Claude 12/21: an obvious way out of the full page, back to the side panel (fix-it #46)
  const closeBtn = BOARD ? el("button", { className: "primary", textContent: "✕ Close full page (back to side panel)", onclick: closeBoardTab }) : null;
  const head = el("div", { className: "board-head" }, ...(closeBtn ? [closeBtn] : []), el("h2", { textContent: r.name || r.title }),
    el("small", { textContent: `${r.saved_by ? `Saved by ${r.saved_by} · ` : ""}${r.rev ? `updated ${new Date(r.rev).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}${BOARD ? " · fill carts and check out from the Reid Buy side panel; this page keeps up by itself" : ""}` }));
  const fc = listFitCard();
  const kids = [head, tiles, ...(fc ? [fc] : [el("button", { className: "link fit-go", textContent: "🔍 Check which items go together (and what's missing)", onclick: runListFit })]), tools, rows];
  if (r.report) kids.splice(1, 0, reportBox());
  const tot = totalsCard(); if (tot) kids.splice(2, 0, tot);
  $("jobList").replaceChildren(...kids);
  renderBoardRows();
}
function renderBoardRows() {
  const box = $("boardRows"); if (!box) return;
  const words = boardQ.toLowerCase().split(/\s+/).filter(Boolean);
  const pass = ({ l, v }) => {
    const s = lineState(l, v).k;
    if (boardFilter !== "all" && s !== boardFilter) return false;
    if (boardFilter === "all" && s === "off" && words.length === 0) { /* unticked still listed, greyed */ }
    const hay = `${l.description} ${l.part} ${vName(v)} ${l.got || ""} ${l.history?.usual || ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  };
  const th = el("div", { className: "brow bhead" }, ...["", "Item", "Need", "Shelf", "Usually buy", "Where it is now", "Prices seen", "Est."].map((t) => el("div", { textContent: t })));
  const row = ({ l, v }) => {
    const cb = el("input", { type: "checkbox", checked: !l.skip }); cb.disabled = !!(l.got && v.po);
    cb.onchange = () => { l.skip = !cb.checked; jobSave(); renderJobList(); };
    const s = lineState(l, v), h = l.history;
    const prices = linePrices(l);
    const tried = (l.tries || []).filter((t) => !t.ok).map((t) => t.store);
    return el("div", { className: `brow ${s.k}` },
      el("div", {}, cb),
      el("div", {}, el("div", { className: "bdesc", textContent: l.description }),
        el("div", { className: "pn", textContent: [l.part ? `#${l.part}` : "no part #", l.pack, l.moved_from ? `takeoff says ${l.moved_from}` : ""].filter(Boolean).join(" · ") }),
        l.already_on_po ? el("div", { className: "had", textContent: `Already on ${l.already_on_po.pos.join(", ")} (${l.already_on_po.qty})` }) : null, listFitTag(l)),
      el("div", { className: "num" }, el("b", { textContent: l.pack_size > 1 ? `${l.boxes} bx` : `${l.buy_qty}` }), l.pack_size > 1 ? el("div", { className: "pn", textContent: `${l.qty} pcs` }) : null),
      el("div", {}, stockTag(l) || el("span", { className: "pn", textContent: "—" })),
      el("div", {}, h ? el("div", {}, el("div", { textContent: h.usual || h.last?.vendor || "" }),
        el("div", { className: "pn", textContent: `${h.last?.unit_cost ? `${money(h.last.unit_cost)} ` : ""}${h.last?.at ? `on ${dShort(h.last.at)}` : ""}${h.times > 1 ? ` · ${h.times}×` : ""}` }))
        : el("span", { className: "pn", textContent: "never bought" })),
      el("div", {}, el("span", { className: `bst ${s.k}`, textContent: s.t }),
        tried.length && s.k !== "miss" ? el("div", { className: "pn", textContent: `Not found: ${[...new Set(tried)].join(", ")}` }) : null,
        cheaperHint(l) ? el("div", { className: "cheap", textContent: cheaperHint(l) }) : null),
      el("div", {}, prices.length ? el("div", {}, ...prices.map((p, i) => el("div", { className: i === 0 && prices.length > 1 ? "best" : "", textContent: `${p.store} ${money(p.price)}` }))) : el("span", { className: "pn", textContent: "—" })),
      el("div", { className: "num", textContent: jobMoney(l.est_cost) }));
  };
  const items = allLines().filter(pass);
  const out = [th];
  if (boardGroup) {
    for (const v of jobBuy.vendors) {
      const mine = items.filter((x) => x.v === v); if (!mine.length) continue;
      const got = v.lines.filter((l) => l.got).length;
      out.push(el("div", { className: "bgroup" }, el("b", { textContent: vName(v) }),
        el("small", { textContent: ` ${v.lines.length} item${v.lines.length === 1 ? "" : "s"}${got ? ` · ${got} in cart` : ""}${v.po ? ` · bought on ${v.po}` : ""}${v.site?.domain ? "" : " · no website"}` })));
      out.push(...mine.map(row));
    }
  } else out.push(...items.map(row));
  if (out.length === 1) out.push(el("div", { className: "sub", textContent: "Nothing matches." }));
  box.replaceChildren(...out);
}
// Start over (Tyler 12/18): clears every cart mark, not-found mark, price and PO mark on this job's list.
// The stores' own carts are not emptied: that's said on the button.
function startOverBtn() {
  const b = el("button", { className: "ghost danger", textContent: "Clear (start over)" });
  let armed = false;
  b.onclick = () => {
    if (!armed) { armed = true; b.textContent = "Tap again: clears what's marked in carts / not found (store carts stay as they are)"; setTimeout(() => { armed = false; b.textContent = "Clear (start over)"; }, 6000); return; }
    for (const v of jobBuy.vendors) {
      v.po = null; v.result = null;
      for (const l of v.lines) { l.got = l.got_dom = l.got_qty = l.miss = l.miss_dom = null; l.tries = []; l.prices = {}; l.looks = {}; l.pick = null; l.take_out = null; l.skip = false; if (l.need0) { Object.assign(l, l.need0); delete l.need0; } }
    }
    // items moved to their usual store go back to the store the takeoff names
    for (const v of [...jobBuy.vendors]) for (const l of [...v.lines]) if (l.home && l.home !== v.vendor) { const h = jobBuy.vendors.find((x) => x.vendor === l.home); if (h) { v.lines.splice(v.lines.indexOf(l), 1); h.lines.push(l); l.moved_from = null; } }
    jobBuy.vendors = jobBuy.vendors.filter((v) => v.lines.length);
    jobBuy.buying = null; jobBuy.report = null;
    jobSave(); renderJobList(); jobSay("Started over. Everything is back to 'still to get'.");
  };
  return b;
}
// ---- ✦ Do it all (Tyler 12/18): "it just automatically finds where that item is based on our purchase history ...
// builds the list itself ... when it's done, it has a report ... then you can tell it to check out."
// 1) every item goes to the store we usually buy it from (past POs), with the part # we used there;
// 2) each store's cart is filled (sign in if a store asks, then Keep going);
// 3) anything not found there is tried at the store the takeoff names;
// 4) a report shows where everything is; then Check out goes store by store with the usual questions.
function storeGroup(vendorId) {
  let g = jobBuy.vendors.find((v) => v.vendor_id === vendorId);
  if (g) { if (!g.site) { const s = (jobBuy.sites_all || []).find((x) => x.vendor_id === vendorId); if (s) g.site = { domain: s.domain, vendor_id: s.vendor_id, cart_url: s.cart_url }; } return g; }
  const s = (jobBuy.sites_all || []).find((x) => x.vendor_id === vendorId); if (!s) return null;
  g = { vendor: s.vendor_name, vendor_id: s.vendor_id, vendor_name: s.vendor_name, site: { domain: s.domain, vendor_id: s.vendor_id, cart_url: s.cart_url }, lines: [] };
  jobBuy.vendors.push(g); return g;
}
function moveLine(l, from, to, part) {
  if (from === to) return;
  from.lines.splice(from.lines.indexOf(l), 1); to.lines.push(l);
  if (!l.home) l.home = from.vendor;
  l.moved_from = l.home === to.vendor ? null : (jobBuy.vendors.find((v) => v.vendor === l.home) ? vName(jobBuy.vendors.find((v) => v.vendor === l.home)) : l.home);
  if (part && to.site?.domain) { l.part_at = l.part_at || {}; l.part_at[jDom(to.site.domain)] = part; }
}
function planUsualStores() {
  let moved = 0;
  for (const v of [...jobBuy.vendors]) for (const l of [...v.lines]) {
    if (!lineLeft(l) || !l.history?.usual_id || l.history.usual_id === v.vendor_id) continue;
    const to = storeGroup(l.history.usual_id); if (!to?.site?.domain) continue;
    moveLine(l, v, to, l.history.usual_part); moved++;
  }
  return moved;   // emptied stores stay (hidden) so a not-found item can go back to the takeoff's store
}
let autoRun = false;
async function doItAll() {
  if (jobBusy || autoRun) return;
  autoRun = true; jobBuy.report = null;
  const moved = planUsualStores(); jobSave(); renderJobList();
  if (moved) jobSay(`${moved} item${moved === 1 ? "" : "s"} moved to where we usually buy ${moved === 1 ? "it" : "them"}. Filling carts…`, true);
  await fillAll();
  // second try: anything not found goes back to the store the takeoff names
  let back = 0;
  for (const v of [...jobBuy.vendors]) for (const l of [...v.lines]) {
    if (!lineLeft(l) || !l.miss || !l.home || l.home === v.vendor) continue;
    const h = jobBuy.vendors.find((x) => x.vendor === l.home); if (!h?.site?.domain) continue;
    moveLine(l, v, h); l.miss = null; l.miss_dom = null; back++;
  }
  if (back) { jobSave(); renderJobList(); await fillAll(); }
  autoRun = false;
  makeReport(); jobSave(); renderJobList();
  $("jobList").scrollIntoView({ behavior: "smooth", block: "start" });
}
function makeReport() {
  const c = boardCounts();
  const byStore = jobBuy.vendors.map((v) => ({ store: vName(v), n: v.lines.filter((l) => l.got && !l.skip).length })).filter((x) => x.n);
  const missing = allLines().filter(({ l, v }) => ["miss", "todo"].includes(lineState(l, v).k)).map(({ l }) => l.description);
  const cheaper = allLines().filter(({ l }) => cheaperHint(l)).length;
  jobBuy.report = { at: Date.now(), cart: c.cart, want: c.want, byStore, missing, cheaper };
}
function reportBox() {
  const p = jobBuy.report;
  return el("div", { className: `job-report ${p.missing.length ? "warn" : "ok"}` },
    el("b", { textContent: `Report: ${p.cart} of ${p.want} items are in carts` }),
    p.byStore.length ? el("div", { textContent: p.byStore.map((x) => `${x.store} ${x.n}`).join(" · ") }) : null,
    p.missing.length ? el("div", { textContent: `Still to get (${p.missing.length}): ${p.missing.slice(0, 8).join("; ")}${p.missing.length > 8 ? "…" : ""}` }) : el("div", { textContent: "Everything is in a cart ✓" }),
    p.cheaper ? el("div", { textContent: `★ ${p.cheaper} item${p.cheaper === 1 ? " is" : "s are"} cheaper at another store (see Prices seen).` }) : null,
    el("small", { textContent: "Next: check out each store (it asks the usual questions), or fix anything missing first." }));
}
// ---- 🔎 Find the rest + compare prices (Tyler 1/1/2027) ----
// "I need a button that helps me fill the rest of those while I'm in the middle of it. Before I do any checking out, I want to do all my
// shopping in all the different stores so I can get the best price, make sure everything's there, have the totals."
// 1) pick stores; 2) Claude looks each item up there, signed in as the buyer, and only reads (it can't add to a cart while looking);
// 3) every price side by side, cheapest picked; 4) one tap puts the picks in those carts. Nothing is ever taken out of a cart: that's said.
const finder = { open: false, running: false, all: false, stores: null };
const SHOPS = ["richelieu.com", "hafele.com", "hdlusa.com", "wurthlac.com", "mockett.com", "amazon.com", "mcmaster.com", "grainger.com", "uline.com", "zoro.com", "homedepot.com", "lowes.com", "fastcap.com", "kscdirect.com"], SHOPS_FIRST = SHOPS.slice(0, 4);
const shopList = () => SHOPS.map((d) => (jobBuy.sites_all || []).find((x) => jDom(x.domain) === d)).filter(Boolean);
const finderLines = () => allLines().filter(({ l, v }) => !l.skip && !v.po && (finder.all || !l.got));
function finderOpen() { finder.open = true; finder.stores ??= new Set(shopList().map((x) => jDom(x.domain)).filter((d) => SHOPS_FIRST.includes(d))); renderJobList(); $("jobList").querySelector(".finder")?.scrollIntoView({ behavior: "smooth", block: "start" }); }
// How many pieces this store makes you buy, and what that comes to.
const lookQty = (l, k) => k.pack > 1 ? Math.ceil((l.need0?.qty || l.qty || l.buy_qty || 1) / k.pack) * k.pack : k.home ? (l.need0?.buy_qty || l.buy_qty || l.qty || 1) : (l.need0?.qty || l.qty || l.buy_qty || 1);   // another store that sells singles: just what we need, not the takeoff store's full box
const lookCost = (l, k) => k.price > 0 ? Math.round(k.price * lookQty(l, k) * 100) / 100 : null;
const lookOrder = (l) => Object.entries(l.looks || {}).filter(([, k]) => k.kind !== "none").sort(([, a], [, b]) => (a.kind === "close") - (b.kind === "close") || (a.stock === "no") - (b.stock === "no") || (lookCost(l, a) ?? 1e9) - (lookCost(l, b) ?? 1e9));
const bestLook = (l) => { const [d, k] = lookOrder(l)[0] || []; return k && k.kind === "same" && k.price > 0 && k.stock !== "no" ? d : null; };
function readLook(a) {
  const line = String(a || "").split("\n").map((x) => x.replace(/^[\s*`>-]+|[`*]+$/g, "")).find((x) => /^(FOUND|CLOSE|NOT FOUND)\b/i.test(x)); if (!line) return null;
  if (/^NOT FOUND/i.test(line)) return { kind: "none" };
  const [k, part, price, pack, stock, ...name] = line.split("|").map((x) => x.trim()), pr = Number((price || "").replace(/[^\d.]/g, "")), pk = Math.round(Number((pack || "").replace(/[^\d.]/g, "")));
  if (!part || /^(unknown|none|n\/?a|-)$/i.test(part)) return { kind: "none" };
  return { kind: /^CLOSE/i.test(k) ? "close" : "same", part: part.slice(0, 60), price: pr > 0 ? pr : null, pack: pk > 1 ? pk : 1, stock: /^y/i.test(stock || "") ? "yes" : /^n/i.test(stock || "") ? "no" : "", name: name.join(" ").slice(0, 120) };
}
// The store's own search address, learned from the first search that worked, so the next items open straight to the results.
const SEARCH_AT = "reidbuy.searchat";
const searchAt = () => { try { return JSON.parse(localStorage.getItem(SEARCH_AT) || "{}"); } catch (_) { return {}; } };
function learnSearch(dom, words, urls) {
  if (searchAt()[dom]) return;
  for (const u of urls) { try { const x = new URL(u); if (domainOf(u) !== dom || NEVER_FETCH.test(x.pathname + x.search)) continue; const hit = [...x.searchParams].find(([, val]) => words.some((w) => w.length >= 4 && val.trim().toLowerCase() === w.toLowerCase())); if (!hit) continue; x.searchParams.set(hit[0], "REIDWORDS"); localStorage.setItem(SEARCH_AT, JSON.stringify({ ...searchAt(), [dom]: x.href })); return; } catch (_) {} }
}
let LOOK_MAX = 120;
async function lookUp(l, dom) {
  const words = l.part || l.description, tpl = searchAt()[dom];
  if (tpl) { const t = await activeTab(); if (t?.id) { await chrome.tabs.update(t.id, { url: tpl.replace("REIDWORDS", encodeURIComponent(words)) }).catch(() => {}); await waitForTab(t.id, 12000); } }
  const task = `LOOK UP ONLY: find this item and our price on this site. Do NOT add anything to the cart or change anything. Item: "${String(l.description).replace(/"/g, "'")}"${l.part ? ` (maker or takeoff # ${l.part})` : ""}, we need ${l.qty || l.buy_qty}. ${tpl ? "The search results for it should be on the page now. " : ""}Search by the number first, then once by the name. If you need to, open the product's page to see the price. At most two searches. If it makes you sign in to see prices, hand back to the buyer. When you know, finish with done and put EXACTLY one line in answer: "FOUND | this store's item number | our price for ONE piece (number only; if the price is for a box or per 100, divide it) | pieces you must buy at a time (1 if sold singly) | in stock yes, no or unknown | product name". Use FOUND only for the same product (same maker number, or clearly identical). Use CLOSE instead of FOUND for a different product that would do the same job. If there's neither, the answer is "NOT FOUND". Leave the price blank if it isn't shown; never guess.`;
  const r = await new Promise((res) => {
    let left = LOOK_MAX; const tick = setInterval(() => { if (signGateEl || --left > 0) return; done({ stuck: true }); tkStop("Too slow, going on…", false); tkOnDone = null; }, 1000), done = (x) => { clearInterval(tick); res(x); };
    const stop = finder.running, watch = setInterval(() => { if (finder.running !== stop) { clearInterval(watch); done({ stuck: true }); } }, 1000), end = (x) => { clearInterval(watch); done(x); };
    runTask(true, task.slice(0, 2000), end, true, true).catch(() => end({ stuck: true }));
  });
  const t = await activeTab().catch(() => null); learnSearch(dom, [words, l.part, l.description].filter(Boolean), [...tkHistory.map((h) => h.url), t?.url].filter(Boolean));
  return r?.skip ? "skip" : r?.stuck ? null : readLook(r?.answer);
}
async function finderGo() {
  if (jobBusy || autoRun || finder.running) return;
  const shops = shopList().filter((x) => finder.stores.has(jDom(x.domain))), items = finderLines(); if (!shops.length || !items.length) return;
  const run = (finder.running = {}), skipped = []; $("taskLog").replaceChildren(); renderJobList(); show("taskOut"); placeTaskOut(null);
  for (const [si, shop] of shops.entries()) {
    const dom = jDom(shop.domain), todo = items.filter(({ l }) => !(l.looks?.[dom]?.at > Date.now() - 12 * 3600e3) && l.got_dom !== dom); if (!todo.length) continue;
    const v = { vendor: shop.vendor_name, vendor_name: shop.vendor_name, site: { domain: shop.domain, cart_url: shop.cart_url } };
    jobSay(`Opening ${shop.vendor_name} (store ${si + 1} of ${shops.length})…`, true); await openStore(v, false); if (finder.running !== run) return;
    if (jDom(site?.domain) !== dom || !(await ensureSignedIn(v))) { skipped.push(shop.vendor_name); continue; }
    let flops = 0;
    for (const [i, { l, v: v0 }] of todo.entries()) {
      if (finder.running !== run) return;
      jobBusy = true; show("taskOut"); jobSay(`${shop.vendor_name}: item ${i + 1} of ${todo.length}, ${l.description}`, true);
      finder.now = shop.vendor_name; const k = await lookUp(l, dom); if (finder.running !== run) return;
      if (k === "skip") { skipped.push(shop.vendor_name); break; }
      if (!k) { tkLog(`${l.description}: couldn't tell.`); if (++flops >= 3) { skipped.push(`the rest of ${shop.vendor_name}`); break; } continue; }
      flops = 0; l.looks = { ...(l.looks || {}), [dom]: { ...k, store: shop.vendor_name, vendor_id: shop.vendor_id, home: (jobBuy.vendors.find((x) => x.vendor === (l.home || v0.vendor)) || v0).vendor_id === shop.vendor_id, at: Date.now() } };
      if (k.kind === "same" && k.price) l.prices = { ...(l.prices || {}), [dom]: { store: shop.vendor_name, price: k.price, at: Date.now(), seen: true } };
      tkLog(k.kind === "none" ? `${l.description}: not here.` : `${l.description}: ${k.price ? `${money(k.price)} each` : "no price shown"}${k.pack > 1 ? `, sold by ${k.pack}` : ""}${k.stock === "no" ? ", out of stock" : ""}${k.kind === "close" ? " (close match)" : ""}.`);
      if (!l.got) l.pick = bestLook(l); renderJobList();
    }
  }
  finder.running = false; jobBusy = false; show("taskOut", false); jobSay(skipped.length ? `Couldn't check ${[...new Set(skipped)].join(", ")}. Tap Look again to retry.` : "");
  renderJobList(); $("jobList").querySelector(".finder")?.scrollIntoView({ behavior: "smooth", block: "start" });
}
// Put the picked ones in their carts.
async function finderFill() {
  if (jobBusy || autoRun || finder.running) return; const use = [];
  for (const { l, v } of finderLines().filter(({ l }) => l.pick && !l.got)) {
    const k = l.looks?.[l.pick], to = k && storeGroup(k.vendor_id); if (!to?.site?.domain) continue;
    if (to !== v) moveLine(l, v, to);
    l.part_at = { ...(l.part_at || {}), [jDom(to.site.domain)]: k.part }; l.miss = null; l.miss_dom = null; if (l.quick_no === l.pick) delete l.quick_no;
    if (k.pack > 1 || lookQty(l, k) !== l.buy_qty) { l.need0 ??= { qty: l.qty, buy_qty: l.buy_qty, boxes: l.boxes, pack_size: l.pack_size }; l.buy_qty = lookQty(l, k); l.pack_size = k.pack; l.boxes = l.buy_qty / k.pack; }
    l.pick = null; if (!use.includes(to)) use.push(to);
  }
  if (!use.length) return; finder.open = false; jobSave(); jobAllRun = true;
  for (const v of use) { if (!jobAllRun) break; if (!(await goFill(v))) break; }
  jobAllRun = false; makeReport(); jobSave(); renderJobList(); $("jobList").scrollIntoView({ behavior: "smooth", block: "start" });
}
// Something already in a cart is cheaper elsewhere: get it there, and remind the buyer to take the first one out (Claude never does).
// If the new store doesn't take it (or the buyer stops), it goes back to how it was, so it's never bought twice.
let switching = false;
function undoSwitch() { for (const { l, v } of allLines()) if (l.was) { const w = l.was; delete l.was; if (l.got) continue; const home = jobBuy.vendors.find((x) => x.vendor === w.vendor); Object.assign(l, w.line); l.take_out = null; if (home && home !== v) { v.lines = v.lines.filter((x) => x !== l); home.lines.push(l); } } }
async function switchStore(l, v, dom) {
  if (jobBusy || autoRun || finder.running) return; const { got, got_dom, got_qty, qty, buy_qty, boxes, pack_size, need0, moved_from } = l;
  switching = true; l.was = { vendor: v.vendor, line: { got, got_dom, got_qty, qty, buy_qty, boxes, pack_size, need0, moved_from } }; l.take_out = { store: got, dom: got_dom }; l.got = l.got_dom = l.got_qty = null;
  const keep = finderLines().filter((x) => x.l !== l && x.l.pick).map((x) => [x.l, x.l.pick]); for (const [x] of keep) x.pick = null; l.pick = dom;
  await finderFill(); switching = false; undoSwitch(); for (const [x, d] of keep) if (!x.got) x.pick = d; jobSave(); renderJobList();
}
function finderCard() {
  const items = finderLines(), stores = finder.stores, box = el("div", { className: "job-foot job-nextstep finder" }), looked = items.filter(({ l }) => Object.keys(l.looks || {}).length);
  box.append(el("b", { textContent: "🔎 Find items and compare prices" }));
  if (finder.running) { box.append(el("small", { className: "sub", textContent: "Claude is looking. It only reads prices. Sign in if a store asks, then tap Keep going." }), ...looked.map(({ l }) => el("div", { className: "fd-item" }, el("b", { textContent: l.description }), el("small", { textContent: lookOrder(l).map(([, k]) => `${k.store} ${k.price ? money(k.price) : "no price"}`).join(" · ") || "not found yet" })))); return box; }
  const det = el("details", { open: !looked.length }, el("summary", { textContent: looked.length ? "Look at more stores" : "Which stores?" }));
  det.append(el("div", { className: "fd-shops" }, ...shopList().map((x) => { const d = jDom(x.domain), cb = el("input", { type: "checkbox", checked: stores.has(d) }); cb.onchange = () => { cb.checked ? stores.add(d) : stores.delete(d); renderJobList(); }; return el("label", {}, cb, ` ${x.vendor_name}`); })));
  const nGot = allLines().filter(({ l, v }) => !l.skip && !v.po && l.got).length;
  if (nGot) { const cb = el("input", { type: "checkbox", checked: finder.all }); cb.onchange = () => { finder.all = cb.checked; renderJobList(); }; det.append(el("label", { className: "fd-all" }, cb, ` Also check prices on the ${nGot} already in carts`)); }
  const go = el("button", { className: looked.length ? "ghost wide" : "primary big", disabled: !stores.size || !items.length, textContent: looked.length ? "Look again" : `Look for ${items.length} item${items.length === 1 ? "" : "s"} at ${stores.size} store${stores.size === 1 ? "" : "s"}` }); go.onclick = finderGo; det.append(go); box.append(det);
  for (const { l, v } of looked) {
    const opts = lookOrder(l), none = Object.values(l.looks).filter((k) => k.kind === "none").map((k) => k.store), row = el("div", { className: "fd-item" }, el("b", { textContent: l.description }), el("small", { textContent: `Need ${l.need0?.qty || l.qty || l.buy_qty}${l.part ? ` · #${l.part}` : ""}${l.got ? ` · in your ${l.got} cart${l.prices?.[l.got_dom]?.price ? ` at ${money(l.prices[l.got_dom].price)}` : ""}` : ""}` }));
    for (const [d, k] of opts) {
      const words = el("span", {}, el("b", { textContent: `${k.store} · ${k.price ? `${money(k.price)} each` : "no price shown"}` }), el("small", { textContent: [`#${k.part}`, k.price ? `${lookQty(l, k)} pcs = ${money(lookCost(l, k))}` : null, k.pack > 1 ? `sold by ${k.pack}` : null, k.stock === "yes" ? "in stock" : k.stock === "no" ? "out of stock" : null].filter(Boolean).join(" · ") }), k.kind === "close" ? el("small", { className: "fd-close", textContent: `Not the same item: ${k.name || "see their site"}. Check it will work.` }) : null);
      if (l.got) { const mine = l.prices?.[l.got_dom]?.price; if (mine && k.kind === "same" && k.price < mine - .005) { const b = el("button", { className: "ghost", textContent: `Switch to ${k.store}` }); b.onclick = () => switchStore(l, v, d); row.append(el("div", { className: "fd-opt" }, words, b)); } else row.append(el("div", { className: "fd-opt" }, words)); continue; }
      const rb = el("input", { type: "checkbox", checked: l.pick === d }); rb.onchange = () => { l.pick = rb.checked ? d : null; jobSave(); renderJobList(); }; row.append(el("label", { className: `fd-opt${l.pick === d ? " on" : ""}` }, rb, words));
    }
    if (none.length) row.append(el("small", { className: "pn", textContent: `Not at ${none.join(", ")}.${opts.length ? "" : " Try another store, or order it by phone."}` })); box.append(row);
  }
  const picks = items.filter(({ l }) => l.pick && !l.got && l.looks?.[l.pick]); if (picks.length) { const sum = picks.reduce((t, { l }) => t + (lookCost(l, l.looks[l.pick]) || 0), 0), b = el("button", { className: "primary big", textContent: `✦ Put ${picks.length} in carts · about ${money(sum)}` }); b.onclick = finderFill; box.append(b, el("small", { className: "sub", textContent: "Goes in the carts of the stores you picked. Nothing is bought." })); }
  const x = el("button", { className: "link", textContent: "Close" }); x.onclick = () => { finder.open = false; renderJobList(); }; box.append(x); return box;
}
// Every cart on one card, before any checking out.
function totalsCard() {
  const rows = new Map(); let left = 0, blind = 0; const outs = [];
  for (const { l, v } of allLines()) { if (l.skip || v.po) continue; if (l.take_out) outs.push(l); if (!l.got) { left++; continue; } const g = rows.get(l.got) || { n: 0, sum: 0 }, pr = l.prices?.[l.got_dom]?.price; g.n++; if (pr) g.sum += pr * (l.got_qty || l.buy_qty || 0); else { g.blind = true; blind++; } rows.set(l.got, g); }
  if (!rows.size) return null; const all = [...rows.values()].reduce((t, g) => t + g.sum, 0), line = (a, b, c = "") => el("div", { className: `tot-row ${c}` }, el("span", { textContent: a }), el("b", { textContent: b }));
  return el("div", { className: "job-sum cart-sums" }, el("b", { textContent: "Your carts so far" }), ...[...rows].map(([name, g]) => line(`${name} · ${g.n} item${g.n === 1 ? "" : "s"}`, `${money(g.sum)}${g.blind ? " +" : ""}`)), line(rows.size > 1 ? `All ${rows.size} carts` : "Total", `${money(all)}${blind ? " +" : ""}`, "all"),
    el("small", { textContent: `${left ? `${left} item${left === 1 ? " isn't" : "s aren't"} in a cart yet. ` : "Everything is in a cart. "}${blind ? `${blind} price${blind === 1 ? "" : "s"} not known. ` : ""}Before shipping and tax.` }),
    ...outs.map((l) => { const b = el("button", { className: "link", textContent: "I took it out" }); b.onclick = () => { l.take_out = null; jobSave(); renderJobList(); }; return el("div", { className: "tot-out" }, el("span", { textContent: `Take ${l.description} out of your ${l.take_out.store} cart, so it isn't bought twice.` }), b); }));
}
// ---- Goes together? (Tyler 12/18) ----
// "These two things don't go together" + "suggested items that go with it". Once we bought cabinet feet that looked
// right but fit a different toe-kick clip system. Claude looks the items up (maker spec sheets), checks that things
// meant to work together are the same system, and suggests companion parts that aren't on the list, using what we've
// bought together before. Runs by itself when a shopping list is made and after Read cart; "Check again" re-runs it.
// A warning can be saved as a shop rule ("Remember this"), so Claude knows it next time.
const fitOpen = {};
function fitView(r, names, o = {}) {
  let box = el("div", { className: `fit-card ${r.problems?.some((p) => p.level === "stop") ? "stop" : r.problems?.length ? "check" : "ok"}` });
  const nm = (ns) => (ns || []).map((n) => names[n - 1]).filter(Boolean).map((d) => `“${String(d).slice(0, 60)}”`).join(" + ");
  // Tyler/Claude 12/18 (fix-it #41): one headline line you can tap open, not a long yellow list on top.
  const np = r.problems?.length || 0, ns = r.suggestions?.length || 0;
  const det = el("details", { className: "fit-det" });
  det.open = !!fitOpen[o.key || "list"]; det.ontoggle = () => { fitOpen[o.key || "list"] = det.open; };
  const counts = [np ? `${np} warning${np === 1 ? "" : "s"}` : "", ns ? `${ns} suggestion${ns === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
  det.append(el("summary", { className: "fit-head" }, el("b", { textContent: np ? "⚠ Goes together?" : "✓ Goes together" }),
    el("span", { textContent: counts || (r.summary || "Nothing found that doesn't go together.") }), el("span", { className: "fit-more fit-tog" })));   // Tyler/Claude 12/18 (fix-it #43): Show/Hide button, see css
  const box0 = box; box = el("div", { className: "fit-body" }); det.append(box); box0.append(det);
  if (r.summary && counts) box.append(el("div", { textContent: r.summary }));
  for (const p of r.problems || []) {
    const rem = el("button", { className: "link", textContent: "Remember this" });
    rem.onclick = async () => { rem.disabled = true; try { await rpc("reid_buy_add_knowledge", { p_kind: "rule", p_text: `${p.what} ${p.fix}`.slice(0, 400) }); rem.textContent = "✓ Saved as a shop rule"; } catch (e) { rem.disabled = false; rem.textContent = e.message; } };
    box.append(el("div", { className: `fit-prob ${p.level}` }, el("div", { className: "fit-items", textContent: nm(p.items) }),
      el("div", { textContent: p.what }), p.fix ? el("div", { className: "fit-fix", textContent: `→ ${p.fix}` }) : null, rem));
  }
  if (r.suggestions?.length) {
    box.append(el("div", { className: "fit-sub", textContent: "Suggested items that go with these" }));
    for (const s of r.suggestions) {
      const b = o.onAdd ? el("button", { className: "ghost", textContent: s.added ? "✓ Added" : o.addLabel || "+ Add" }) : null;
      if (b) { b.disabled = !!s.added; b.onclick = () => o.onAdd(s, b); }
      box.append(el("div", { className: "fit-sugg" }, el("div", {}, el("b", { textContent: s.item }), s.part ? el("span", { className: "pn", textContent: ` #${s.part}` }) : null,
        el("div", { className: "pn", textContent: `${s.qty ? `${s.qty} · ` : ""}for ${nm(s.for_items) || "these"} · ${s.why}` })), b));
    }
  }
  if (r.sources?.length) box.append(el("div", { className: "fit-src" }, "Looked at: ", ...r.sources.slice(0, 3).flatMap((x, i) => [i ? ", " : "", el("a", { href: x.url, target: "_blank", rel: "noopener", textContent: x.title || x.url })])));
  if (o.onRerun) { const a = el("button", { className: "link", textContent: "Check again" }); a.onclick = o.onRerun; box.append(a); }
  return box0;
}
const fitBusyBox = (t) => el("div", { className: "fit-card busy" }, el("span", { className: "job-spin" }), el("span", { textContent: t }));
// Tyler/Claude 12/18 (fix-it #42): the same warnings/suggestions, but shown small, right under the item they are about,
// so you can see which item has the problem. Red = warning (stop), amber = check it, blue = suggestion. One headline line;
// tap it to open the details. Items with nothing to flag get nothing.
function fitTags(r, n, names, o = {}) {
  if (!r || !n) return null;
  // Tyler/Claude 12/18 (fix-it #43): only real warnings (level "stop") get a tag under the item; "check it" notes and suggestions
  // stay in the one collapsed "Goes together?" line, so a tag on an item means something. Otherwise nobody reads them.
  const ps = (r.problems || []).filter((p) => p.level === "stop" && (p.items || []).includes(n));
  const ss = [];
  if (!ps.length && !ss.length) return null;
  const nm = (ns) => (ns || []).map((i) => names[i - 1]).filter(Boolean).map((d) => `“${String(d).slice(0, 40)}”`).join(" + ");
  const cut = (t, m = 70) => { t = String(t || ""); return t.length > m ? t.slice(0, m - 1) + "…" : t; };
  const out = [];
  const stop = (e) => e.stopPropagation();
  for (const p of ps) {
    const det = el("details", { className: `fit-tag ${p.level === "stop" ? "stop" : "check"}` });
    det.onclick = stop;
    det.append(el("summary", {}, el("b", { textContent: p.level === "stop" ? "⚠ Warning: " : "⚠ Check: " }), el("span", { textContent: cut(p.what) }), el("i", { className: "fit-tog" })));   // Tyler/Claude 12/18 (fix-it #43): clear Show/Hide button
    det.append(el("div", { className: "fit-tag-body" }, el("div", { textContent: p.what }),
      (p.items || []).length > 1 ? el("div", { className: "pn", textContent: `Goes with ${nm((p.items || []).filter((i) => i !== n))}` }) : null,
      p.fix ? el("div", { className: "fit-fix", textContent: `→ ${p.fix}` }) : null));
    out.push(det);
  }
  for (const sg of ss) {
    const det = el("details", { className: "fit-tag sugg" });
    det.onclick = stop;
    det.append(el("summary", {}, el("b", { textContent: "💡 Suggested: " }), el("span", { textContent: cut(sg.item) }), el("i", { textContent: " ▾" })));
    const b = o.onAdd ? el("button", { className: "ghost", textContent: sg.added ? "✓ Added" : o.addLabel || "+ Add" }) : null;
    if (b) { b.disabled = !!sg.added; b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); o.onAdd(sg, b); }; }
    det.append(el("div", { className: "fit-tag-body" }, el("div", {}, el("b", { textContent: sg.item }), sg.part ? el("span", { className: "pn", textContent: ` #${sg.part}` }) : null),
      el("div", { className: "pn", textContent: `${sg.qty ? `${sg.qty} · ` : ""}${sg.why || ""}` }), b));
    out.push(det);
  }
  return el("div", { className: "fit-tags" }, ...out);
}
// shopping list
let listFitBusy = false;
// which number the fit check gave this line (the check is run on the ticked items, in order)
const listFitTag = (l) => {
  const f = jobBuy?.fit; if (!f || listFitBusy) return null;
  const i = listFitLines().findIndex((x) => x.l === l);
  return i < 0 ? null : fitTags(f, i + 1, f.names || [], listFitOpts());
};
const listFitLines = () => allLines().filter(({ l }) => !l.skip);
async function runListFit() {
  if (!jobBuy?.vendors || listFitBusy) return;
  const items = listFitLines(); if (!items.length) return;
  const id = jobBuy.id; listFitBusy = true; renderJobList();
  let r = null;
  try { r = await service({ action: "fit_check", lines: items.map(({ l, v }) => ({ description: l.description, part: l.part, qty: l.buy_qty || l.qty, vendor: vName(v) })) }); } catch (e) { r = { problems: [], suggestions: [], summary: `Couldn't check: ${e.message}` }; }
  listFitBusy = false;
  if (jobBuy?.id !== id) return;
  if (!r.warning) jobBuy.fit = { at: Date.now(), names: items.map(({ l }) => l.description), ...r };
  jobSave(); renderJobList();
}
function listFitCard() {
  if (listFitBusy) return fitBusyBox("Claude is checking which items go together (looking up the makers' specs)…");
  const f = jobBuy?.fit; if (!f) return null;
  return fitView(f, f.names || [], { onRerun: runListFit, ...listFitOpts() });
}
function listFitOpts() {
  return { addLabel: "+ Add to list", onAdd: (s, b) => {
    const firstLine = listFitLines()[(s.for_items?.[0] || 1) - 1];
    const v = firstLine?.v || jobBuy.vendors.find((x) => x.site?.domain) || jobBuy.vendors[0];
    const q = Math.max(1, Math.round(s.qty || 1));
    v.lines.push({ description: s.item, part: s.part || "", pack: "", pack_size: 1, boxes: q, buy_qty: q, qty: q, est_cost: null, added: "suggested" });
    s.added = true; b.textContent = "✓ Added"; b.disabled = true; jobSave(); renderJobList();
  } };
}
// cart
let cartFitSeq = 0;
async function cartFit() {
  const seq = ++cartFitSeq, cl = clean(lines);
  if (!cl.length || mode !== "cart") { show("fitCart", false); return; }
  $("fitCart").replaceChildren(fitBusyBox("Checking these items go together…")); show("fitCart");
  let r; try { r = await service({ action: "fit_check", vendor: site?.vendor || "", lines: cl.map((l) => ({ description: l.description, vendor_part_number: l.vendor_part_number || "", qty: l.qty, product_url: l.product_url || "" })) }); } catch (_) { r = null; }
  if (seq !== cartFitSeq) return;
  if (!r || r.warning) { show("fitCart", false); return; }
  cartFitRes = { r, names: cl.map((l) => l.description) }; renderLines();   // Tyler/Claude 12/18 (fix-it #42): tags under each item
  $("fitCart").replaceChildren(fitView(r, cl.map((l) => l.description), { key: "cart", onRerun: cartFit, ...cartFitOpts() }));
}
let cartFitRes = null;
function cartFitOpts() {
  return { addLabel: "Find it here", onAdd: (s, b) => {
    b.disabled = true; b.textContent = "Looking…";
    const task = `Find "${s.item}"${s.part ? ` (maker # ${s.part})` : ""} on this site and add ${Math.max(1, Math.round(s.qty || 1))} to the cart ONLY if it's clearly that product. Keep what's already in the cart. If it's not here, finish with done and say "not found here".`;
    runTask(true, task, (res) => { const miss = /not found|couldn.t find|doesn.t have/i.test(res?.answer || ""); b.textContent = miss ? "Not found here" : "✓ Added: tap ↻ Read cart"; }, true);
  } };
}
const cartFitTag = (l) => {
  if (!cartFitRes) return null;
  const i = lines.filter((x) => String(x.description).trim() && Number(x.qty) > 0).indexOf(l);
  return i < 0 ? null : fitTags(cartFitRes.r, i + 1, cartFitRes.names, cartFitOpts());
};

// ---- Shopping lists (Tyler 12/18) ----
// "A thing called shopping list": made from a job's takeoffs, it's what Claude fills the carts with. It holds on to
// everything (which cart each item went in, where it wasn't found, prices seen, what's bought) until you clear or delete
// it. You can have many lists, even several for one job. Store carts are shared: two lists filled at the same store
// go in the same cart there.
const newListId = () => (crypto.randomUUID ? crypto.randomUUID() : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const listProgress = (m) => m ? `${m.cart + m.bought} of ${m.want} in carts${m.bought ? ` · ${m.bought} bought` : ""}${m.miss ? ` · ${m.miss} not found` : ""}` : "";
const when = (t) => t ? new Date(t).toLocaleString("en-US", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
function listHead() {
  const name = el("b", { className: "list-name", textContent: `🛒 ${jobBuy.name || jobBuy.title}` });
  const ren = el("button", { className: "link", textContent: "Rename" });
  ren.onclick = () => {
    const inp = el("input", { value: jobBuy.name || jobBuy.title });
    const ok = () => { const v = inp.value.trim(); if (v) { jobBuy.name = v; jobSave(); } renderJobList(); };
    inp.onkeydown = (e) => { if (e.key === "Enter") ok(); if (e.key === "Escape") renderJobList(); };
    inp.onblur = ok; name.replaceWith(inp); ren.remove(); inp.focus(); inp.select();
  };
  const all = el("button", { className: "link", textContent: "All shopping lists" }); all.onclick = () => showLists();
  return el("div", { className: "list-head" }, name, el("div", { className: "list-acts" }, ren, all, deleteListBtn()));
}
async function openList(id) {
  jobSay("Opening the shopping list…", true);
  const r = await jobCloudLoad(id); jobSay("");
  if (!r) { jobSay("Couldn't open that list. It may have been deleted."); showLists(); return; }
  jobBuy = { ...r.state, id: r.id, name: r.name, saved_by: r.by }; jobLastJson = "";
  ["jobSugg", "jobChips", "jobPicked"].forEach((x) => show(x, false));
  jobSave(); renderJobList();
}
function listPickerOff(on) { show("jobPickCard", on); if (!on) { show("jobSugg", false); show("jobChips", false); show("jobPicked", false); } }
async function showLists(pre) {
  screen("job"); listPickerOff(false); jobSay(""); show("jobFull", false);
  $("jobList").replaceChildren(el("div", { className: "job-status busy" }, el("span", { className: "job-spin" }), "Loading shopping lists…"));
  let lists = pre || []; if (!pre) try { lists = (await service({ action: "list_all" })).lists || []; } catch (e) { jobSay(e.message); }
  const nu = el("button", { className: "primary big", textContent: "+ New shopping list from a job's takeoffs" });
  nu.onclick = () => { jobBuy = null; try { localStorage.removeItem("reidbuy.job"); } catch (_) {} $("jobList").replaceChildren(); listPickerOff(true); show("jobSugg"); loadJobList(); $("jobNum").focus(); };
  const rows = lists.map((x) => {
    const m = x.summary || {}, pct = m.want ? Math.round(100 * ((m.cart || 0) + (m.bought || 0)) / m.want) : 0;
    const open = el("button", { className: "ghost", textContent: jobBuy?.id === x.id ? "Open (current)" : "Open" }); open.onclick = () => openList(x.id);
    return el("div", { className: `list-row${jobBuy?.id === x.id ? " cur" : ""}` },
      el("div", { className: "lr-main" }, el("b", { textContent: x.name }),
        el("small", { textContent: [listProgress(m), m.stores?.length ? m.stores.join(", ") : "", `updated ${when(x.updated_at)}${x.by ? ` by ${x.by}` : ""}`].filter(Boolean).join(" · ") }),
        el("div", { className: "job-progress" }, el("div", { style: `width:${pct}%` }))),
      el("div", { className: "lr-acts" }, open, deleteListBtn(x.id, x.name)));
  });
  $("jobList").replaceChildren(el("div", { className: "list-hub" }, el("h2", { textContent: "🛒 Shopping lists" }), nu,
    ...(rows.length ? rows : [el("div", { className: "sub", textContent: "No shopping lists yet. Make one from a job's takeoffs." })]),
    rows.length > 1 ? el("small", { className: "sub", textContent: "Store carts are shared: two lists filled at the same store go in the same cart there." }) : null));
}
// Delete a shopping list (Tyler 12/18: it has to be on the list itself, and it has to stick). Asks Yes / Cancel, no
// timer. Nothing on the store sites changes; carts stay as they are. A deleted list is never saved again (server too).
const listDeleted = new Set();
function listDrop(id) {
  listDeleted.add(id);
  if (jobBuy?.id !== id) return;
  clearTimeout(jobCloudT); jobBuy = null; jobLastJson = "";
  try { localStorage.removeItem("reidbuy.job"); } catch (_) {}
  const sub = $("goJob").querySelector("small"); if (sub) sub.textContent = "Make one from a job's takeoffs, fill the carts";
}
function deleteListBtn(id, name) {
  const wrap = el("span", { className: "del-wrap" });
  const b = el("button", { className: "ghost danger", textContent: "🗑 Delete list" });
  b.onclick = () => {
    const lid = id || jobBuy?.id, nm = name || jobBuy?.name || "this list"; if (!lid) return;
    const yes = el("button", { className: "danger-solid", textContent: "Yes, delete it" }), no = el("button", { className: "ghost", textContent: "Cancel" });
    const ask = el("div", { className: "del-ask" }, el("div", { textContent: `Delete “${nm}”? The store carts stay as they are.` }), el("div", { className: "del-btns" }, yes, no));
    no.onclick = () => ask.replaceWith(b);
    yes.onclick = async () => {
      yes.disabled = no.disabled = true; yes.textContent = "Deleting…";
      try { await service({ action: "list_delete", id: lid }); }
      catch (e) { if (!/wasn.t found/i.test(e.message)) { yes.disabled = no.disabled = false; yes.textContent = "Yes, delete it"; ask.firstChild.textContent = `Couldn't delete: ${e.message}`; return; } }
      listDrop(lid);
      if (BOARD) { $("jobList").replaceChildren(); jobSay("Shopping list deleted. You can close this tab."); return; }
      await showLists(); jobSay(`Deleted “${nm}”.`);
    };
    b.replaceWith(ask);
  };
  wrap.append(b); return wrap;
}
// ---- saving: this PC (localStorage) + Supabase for the job, so the full page and other PCs see the same thing ----
let jobCloudT = null, jobLastJson = "";
function jobCloudSave() {
  clearTimeout(jobCloudT);
  jobCloudT = setTimeout(listSaveNow, 1500);
}
async function listSaveNow() {
  clearTimeout(jobCloudT); if (!jobBuy?.vendors || !jobBuy.id || listDeleted.has(jobBuy.id)) return;
  const id = jobBuy.id;
  const c = boardCounts();
  try { const r = await service({ action: "list_save", id: jobBuy.id, job: jobBuy.job, title: jobBuy.title, name: jobBuy.name, state: jobBuy,
    summary: { want: c.want, cart: c.cart, bought: c.bought, miss: c.miss, todo: c.todo, cart_total: Math.round(c.cartTotal * 100) / 100, stores: jobBuy.vendors.filter((v) => v.lines.length).map(vName) } });
    if (r?.deleted) { listDrop(id); if (!$("jobScreen").hidden && !jobBusy) showLists(); }
  } catch (_) {}
}
async function jobCloudLoad(id) { try { const r = await service({ action: "list_load", id }); return r?.found && r.state?.vendors ? r : null; } catch (_) { return null; } }
// the other view (side panel <-> full page) changed it: take theirs unless we're in the middle of a fill
window.addEventListener("storage", (e) => {
  if (e.key !== "reidbuy.job" || jobBusy || autoRun) return;
  if (!e.newValue && jobBuy?.id) { try { const old = JSON.parse(e.oldValue || "null"); if (old?.job?.id === jobBuy.id) { listDrop(jobBuy.id); if (!$("jobScreen").hidden) showLists(); } } catch (_) {} return; }
  try { const s = JSON.parse(e.newValue || "null"); if (s?.job?.id && listDeleted.has(s.job.id)) return; if (s?.job?.vendors && (s.job.rev || 0) > (jobBuy?.rev || 0)) { jobBuy = s.job; jobLastJson = ""; if (!$("jobScreen").hidden) renderJobList(); } } catch (_) {}
});
async function jobSyncFromCloud() {
  if (!jobBuy?.id || jobBusy || autoRun) return;
  const id = jobBuy.id, r = await jobCloudLoad(id);
  if (!r) { let gone = false; try { gone = !(await service({ action: "list_all" })).lists?.some((x) => x.id === id); } catch (_) {}
    if (gone) { listDrop(id); if (BOARD) { $("jobList").replaceChildren(); jobSay("This shopping list was deleted."); } else if (!$("jobScreen").hidden) showLists(); }
    return; }
  if (r && (r.state.rev || 0) > (jobBuy.rev || 0)) { jobBuy = { ...r.state, saved_by: r.by }; jobLastJson = ""; if (!$("jobScreen").hidden) renderJobList(); }
}
window.addEventListener("focus", jobSyncFromCloud);
if (BOARD) setInterval(() => { if (document.visibilityState === "visible") jobSyncFromCloud(); }, 8000);
async function openFullPage() {
  if (!jobBuy?.vendors) return;
  try { localStorage.setItem("reidbuy.job", JSON.stringify({ at: Date.now(), job: jobBuy })); } catch (_) {}
  jobSave(); await store.set("boardJob", jobBuy.id).catch(() => {});
  await listSaveNow();
  const sv = String(SHELL.shell || "0.0.0").split(".").map((x) => Number(x) || 0);
  if (sv[0] > 1 || (sv[0] === 1 && (sv[1] > 0 || (sv[2] || 0) >= 2))) { await openBoard(); return; }
  document.body.classList.toggle("board", !document.body.classList.contains("board")); renderJobList();
  jobSay("Your Reid Buy add-on is older, so this shows the big list here. Drag the side panel wider to see more. (Update the add-on for a full page.)");
}
// Tyler/Claude 12/21: closes this full-page tab so the buyer is back at the side panel (fix-it #46)
async function closeBoardTab() {
  try { window.close(); } catch (_) {}
  await sleep(300);
  try {
    const t = (await chrome.tabs.query({ active: true, currentWindow: true }))?.[0];
    if (t && (!t.url || t.url.includes("view=board"))) { await chrome.tabs.remove(t.id); return; }
  } catch (_) {}
  jobSay("Close this tab (the X on the tab at the top) to get back to the side panel.");
}
async function boardStart() {
  document.body.classList.add("board");
  screen("job");
  show("jobBack", false);
  let saved = null; try { saved = JSON.parse(localStorage.getItem("reidbuy.job") || "null")?.job; } catch (_) {}
  const want = await store.get("boardJob").catch(() => null);
  if (want) { const r = await jobCloudLoad(want); if (r && (!saved || saved.id !== want || (r.state.rev || 0) >= (saved.rev || 0))) saved = { ...r.state, saved_by: r.by }; }
  if (!saved?.vendors) { jobSay("No shopping list open. Open one in the Reid Buy side panel (🛒 Shopping lists), then tap ⤢ Full page."); return; }
  jobBuy = saved; jobLastJson = "";
  document.title = `Reid Buy · ${jobBuy.name || jobBuy.title}`;
  renderJobList();
}

$("back").onclick = () => screen("home");
$("refreshRecent").onclick = () => loadRecent();

// ---------------- vendor ----------------
// While Claude drives (Tyler 12/11), the panel works on the tab Claude is in, not whatever tab is in front:
// it checked out in Claude's tab while the panel kept re-reading the buyer's old cart tab.
let driveTab = null;
async function activeTab() {
  if (driveTab && (await driveUntil()) > Date.now()) {
    const t = await chrome.tabs.get(driveTab).catch(() => null);
    if (t) return t;
    driveTab = null;
  }
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t;
}
function showVendor() {
  const known = !!site?.vendor;
  $("vendorName").textContent = known ? site.vendor : site?.quick ? "Phone or in-store order" : (site?.domain ? "Not a saved vendor" : "No vendor site open");
  $("vendorName").classList.toggle("unknown", !known);
  $("domain").textContent = site?.quick ? (known ? "phone / in-store" : "Pick the vendor below") : site?.manual ? "picked by hand" : (site?.domain || (mode === "quick" ? "Pick the vendor you called" : "Open the vendor's website"));
  $("changeVendor").textContent = known ? "Change" : "Pick";
  $("checkoutNotes").textContent = site?.checkout_notes || "";
  show("checkoutNotes", !!site?.checkout_notes && mode === "cart" && screenNow !== "home");
}
async function refreshSite() {
  if (site?.manual) return; // buyer picked a vendor by hand
  const t = await activeTab();
  const domain = t?.url && /^https?:/.test(t.url) ? domainOf(t.url) : "";
  if (site && site.domain === domain) return;
  site = { domain };
  if (domain) {
    try {
      const rows = await select(`vendor_sites?domain=eq.${encodeURIComponent(domain)}&select=domain,vendor_id,po_field_max,checkout_notes,cart_url,tax_status,vendors(name)`);
      if (rows?.length && rows[0].vendor_id) site = { ...rows[0], vendor: rows[0].vendors?.name };
      else await matchVendor(domain, t.title || "");
    } catch (_) {}
  }
  showVendor();
}
// Step 1 result (Tyler 12/5): everything Claude found after Read cart, and what's still missing.
let cartStock = null;   // reid_buy_stock_check result for the current cart (null = still checking)
// Tyler 12/5: has Reid bought this before? New items say so (never blocks); bought-before items compare price,
// brand, vendor and who bought it, so a new buyer picks something different on purpose, not by accident.
let cartHist;           // reid_buy_item_history result (null = still checking, undefined = not asked)
// History lines are numbered like clean(lines): items with a description and qty > 0, in cart order.
const histFor = (l) => { if (!cartHist || !l) return null; const k = lines.filter((x) => String(x.description).trim() && Number(x.qty) > 0).indexOf(l); return k < 0 ? null : cartHist.find((h) => h.line === k + 1) || null; };
const shortDate = (d) => d ? new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "numeric", day: "numeric", year: "2-digit" }) : "";
function histBadge(l) {
  const h = histFor(l);
  if (!h) return null;
  const last = h.rows?.[0];
  let txt, cls;
  if (h.status === "new") { txt = "🆕 New to Reid: never bought before"; cls = "new"; }
  else if (h.status === "same" && !last) { txt = "✓ Bought before"; cls = "ok"; }
  else if (h.status === "same") {
    const d = last && Number(last.unit_cost) ? (Number(l.unit_cost) - Number(last.unit_cost)) / Number(last.unit_cost) : 0;
    txt = `✓ Bought ${h.times}× before · last ${money(last?.unit_cost)} at ${last?.vendor || "?"} ${shortDate(last?.date)}` + (Math.abs(d) >= 0.05 ? ` (${d > 0 ? "now " + Math.round(d * 100) + "% more" : Math.round(-d * 100) + "% less now"})` : "");
    cls = d >= 0.1 ? "warn" : "ok";
  } else { txt = `≈ Not this exact item before. Reid bought similar: tap to compare`; cls = "diff"; }
  const box = el("div", { className: "hist " + cls });
  const head = el("button", { type: "button", className: "hist-head", textContent: txt });
  const table = el("div", { className: "hist-rows", hidden: true },
    el("div", { className: "hist-row now" }, el("b", { textContent: "This cart" }), el("span", { textContent: `${money(l.unit_cost)} · ${site?.vendor || site?.domain || ""}${gathered[l.product_url]?.brand ? " · " + gathered[l.product_url].brand : ""}${l.vendor_part_number ? " · #" + l.vendor_part_number : ""}` })),
    ...(h.rows || []).map((r) => el("div", { className: "hist-row" },
      el("b", { textContent: `${shortDate(r.date)}${r.by ? " · " + r.by : ""}` }),
      el("span", { textContent: [money(r.unit_cost), r.vendor, r.brand, r.part ? "#" + r.part : "", r.po || (r.from === "bill" ? "QB bill" : "")].filter(Boolean).join(" · ") }),
      el("small", { textContent: r.description || "" }))));
  head.onclick = (e) => { e.stopPropagation(); table.hidden = !table.hidden; };
  box.append(head, table);
  return box;
}
function renderFound() {
  const good = clean(lines);
  if (!good.length || mode !== "cart") { show("foundBox", false); return; }
  const rows = [];
  const add = (ico, text, kind = "") => rows.push(el("div", { className: "f-row " + kind }, el("span", { className: "f-ico", textContent: ico }), el("span", { textContent: text })));
  if (addingVendor) add("⏳", "Looking up this store…");
  else if (site?.vendor_id) add("✓", `Vendor: ${site.vendor}`, "ok");
  else add("!", "Vendor: not found. Pick it at the top (once per website).", "warn");
  const tot = good.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  add("✓", `${good.length} item${good.length === 1 ? "" : "s"} · ${money(tot)}`, "ok");
  const noPrice = good.filter((l) => !(Number(l.unit_cost) > 0)).length;
  if (noPrice) add("!", `${noPrice} item${noPrice === 1 ? " has" : "s have"} no price. Fix it in the list above.`, "warn");
  const noPhoto = good.filter((l) => !l.image_url).length;
  add(noPhoto ? "•" : "✓", noPhoto ? `Photos: ${good.length - noPhoto} of ${good.length} (details are being saved in the background)` : "Photos for every item", noPhoto ? "" : "ok");
  if (cartStock === null) add("⏳", "Checking the shelf…");
  else if (cartStock.length) cartStock.forEach((h) => add("📦", `Already on the shelf: ${Number(h.on_hand).toLocaleString()} of "${h.item}" in ${h.bins.map((b) => b.bin).join(", ")}`, "warn"));
  else add("✓", "None of these are on the shelf", "ok");
  if (cartHist === null) add("⏳", "Checking what Reid bought before…");
  else if (Array.isArray(cartHist)) {
    const c = (s) => cartHist.filter((h) => h.status === s).length;
    if (c("new")) add("🆕", `${c("new")} new to Reid (never bought before). Make sure it's the right thing.`);
    if (c("similar")) add("≈", `${c("similar")} not bought before, but Reid bought something similar. Tap the item to compare.`);
    if (c("same")) add("✓", `${c("same")} bought before. Price compared on each item.`, "ok");
  }
  if (taxOn && site?.vendor_id) {
    const ts = site.tax_status;
    add(ts === "exempt" ? "✓" : "•", ts === "exempt" ? "Tax-exempt on this site" : ts === "pending" ? "Tax-exempt: sent, waiting on the vendor" : ts === "no_option" ? "Tax-exempt: they don't do it online" : "Tax-exempt on this site: not checked yet (next step asks)", ts === "exempt" ? "ok" : "");
  }
  add("→", "Next: a few questions, then Ready to purchase.");
  $("foundRows").replaceChildren(...rows);
  show("foundBox");
}
// A store Reid has no vendor for (Tyler 12/5): read its home and contact pages, have Claude pull out the name,
// phone, email and address, add it as a new vendor and link the website. The back office adds it to Innergy / QB.
async function pageText(url) {
  try {
    const res = await fetch(url, { credentials: "include", redirect: "follow" });
    if (!res.ok || !/html/i.test(res.headers.get("content-type") || "")) return null;
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    doc.querySelectorAll("script,style,noscript,svg,template").forEach((e) => e.remove());
    const links = [...doc.querySelectorAll("a[href]")].map((a) => ({ text: (a.textContent || "").trim(), href: a.getAttribute("href") }));
    const foot = [...doc.querySelectorAll("footer,[class*=footer],[id*=footer]")].map((e) => e.textContent).join(" ");
    const text = `${(doc.body?.textContent || "").replace(/\s+/g, " ").slice(0, 6000)} ... FOOTER: ${foot.replace(/\s+/g, " ").slice(0, 3000)}`;
    return { url: res.url || url, title: doc.title || "", text, links };
  } catch { return null; }
}
let addingVendor = "";
async function addVendorFromSite(domain, cartUrl, hint) {
  if (!domain || addingVendor === domain) return;
  addingVendor = domain; renderFound();
  const origin = (() => { try { return new URL(cartUrl).origin; } catch { return `https://www.${domain}`; } })();
  $("vendorName").textContent = "✦ Looking up this store…";
  try {
    const home = await pageText(origin + "/") || await pageText(`https://${domain}/`);
    const pages = home ? [home] : [];
    const cands = (home?.links || []).filter((l) => /contact|about|customer.?(service|care)|help/i.test(`${l.text} ${l.href}`))
      .map((l) => { try { return new URL(l.href, home.url).href; } catch { return null; } })
      .filter((u) => u && new URL(u).hostname.endsWith(domain));
    for (const u of [...new Set([...cands, origin + "/contact", origin + "/contact-us", origin + "/pages/contact"])].slice(0, 4)) {
      if (pages.length >= 3) break;
      const pg = await pageText(u);
      if (pg && /phone|call|email|address|contact/i.test(pg.text)) pages.push(pg);
    }
    const info = await service({ action: "vendor_info", domain, hint, pages: pages.map(({ links, ...p }) => p) });
    if (!info?.is_store || !info.name) throw new Error("not a store");
    const r = await rpc("reid_buy_add_vendor", { p_domain: domain, p: info });
    if (site?.domain === domain && !site.vendor_id) { site = { ...site, vendor_id: r.vendor_id, vendor: r.vendor }; showVendor(); }
    say(r.created ? `Added ${r.vendor} as a new vendor${info.phone ? ` (${info.phone})` : ""}. The back office adds it to Innergy and QuickBooks.` : `Matched this site to ${r.vendor}.`);
  } catch (e) {
    showVendor();
    say("Couldn't read who this store is. Pick or type the vendor once; it's remembered for this site.", "warn");
  } finally { addingVendor = ""; renderFound(); }
}
// A website Reid hasn't bought from through the add-on yet: match it to a Reid vendor by name and remember it.
async function matchVendor(domain, name) {
  if (!domain || site?.vendor_id || site?.manual) return null;
  const m = await rpc("reid_buy_match_vendor", { p_domain: domain, p_name: name || "" }).catch(() => null);
  if (m?.vendor_id && site?.domain === domain && !site.manual) { site = { ...site, vendor_id: m.vendor_id, vendor: m.vendor }; showVendor(); }
  return m;
}
$("changeVendor").onclick = () => { show("vendorPick", $("vendorPick").hidden); if (!$("vendorPick").hidden) $("vendorSearch").focus(); };
let vendorMatches = [];
$("vendorSearch").oninput = async (e) => {
  const q = e.target.value.trim();
  const hit = vendorMatches.find((v) => v.name === q);
  if (hit) {
    site = { ...(site || {}), vendor_id: hit.id, vendor: hit.name, manual: true };
    // Remember it for this website so nobody has to pick again.
    if (site.domain) rpc("reid_buy_link_site", { p_domain: site.domain, p_vendor: hit.id }).then(() => { site.manual = false; showVendor(); }).catch(() => {});
    $("vendorSearch").value = ""; show("vendorPick", false); showVendor(); return;
  }
  if (q.length < 2) return;
  vendorMatches = await select(`vendors?select=id,name&active=eq.true&name=ilike.*${encodeURIComponent(q)}*&order=name&limit=20`).catch(() => []);
  $("vendorList").replaceChildren(...vendorMatches.map((v) => el("option", { value: v.name })));
};
chrome.tabs.onActivated.addListener(() => me && refreshSite());
chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (me && tab.active && (info.url || info.status === "complete")) refreshSite(); });

// ---------------- what it's for (required) + job picker ----------------
async function loadJobs() {
  jobsCache = await select("job_picker?select=*&order=job_number.desc").catch(() => []);
  if (!$("sheet").hidden) renderSheet();
}
document.querySelectorAll("input[name=purpose]").forEach((r) => r.onchange = () => {
  const stock = stockish();
  lines.forEach((l) => { l.kanban = stock; }); renderLines();
  renderFor();
  if (purpose() === "job" && !pick.job && !pick.later) openPicker();
});
const shortWo = (n) => (n || "").replace(/^P-\d+-\d+/, "") || n || "";
const forAnswered = () => !!purpose() && (stockish() || purpose() === "tech" || purpose() === "tools" || (purpose() === "repair" && (!!$("repairFor").value.trim() || mode === "quick")) || !!pick.job || pick.later);   // Tyler 12/17: a job that can't be found never blocks

// Who asked for this? (reid-purchase rule: always find out; they get a confirmation email once it's ordered)
let requesters = [];            // [{name, email}] from app_settings purchasing.requesters
let requester = null;           // {name, email} | {name:"", mine:true}
async function loadRequesters() {
  const rows = await select("app_settings?key=eq.purchasing.requesters&select=value").catch(() => []);
  requesters = Array.isArray(rows?.[0]?.value) ? rows[0].value : [];
  renderReq();
  const m = await select("purchase_orders?repair_for=not.is.null&select=repair_for&order=issued_at.desc&limit=50").catch(() => []);
  $("machineList").replaceChildren(...[...new Set(m.map((r) => r.repair_for))].map((v) => el("option", { value: v })));
}
// Paid with (Tyler 12/5): which card (last 4) or account actually paid. Claude reads it off the checkout / confirmation
// page; the buyer confirms or fixes it with one tap. Goes on the PO record and the QuickBooks coding.
let payInfo = {};               // app_settings purchasing.payment: {cards: {"1234": "<account name>", ...}}
let paidOtherOpen = false, paidFor = null;
async function loadPayment() {
  const rows = await select("app_settings?key=eq.purchasing.payment&select=value").catch(() => []);
  payInfo = rows?.[0]?.value || {};
}
// Tyler 12/7: the card shown on the review page is confirmed by the buyer's Place order tap. Only when it's still
// unknown after ordering does Claude ask, as a question in the chat.
const PAID_BOX = document.getElementById("paidBox");
function renderPaid() {
  const on = !!current && current.status === "ordered" && !cardSettled(current);
  show("paidBox", on);
  if (!on) {   // answered (or not needed): the question bubble goes, and a finished order clears itself
    const qb = PAID_BOX.closest(".bub");
    if (qb) { document.querySelector(".po-card").after(PAID_BOX); qb.remove(); }
    if (screenNow === "issued") autoClear();
    return;
  }
  let bub = document.getElementById("paidBub");
  if (!bub || !bub.isConnected) { bub = chatBubble("claude", el("div", { className: "wiz-q", textContent: `Ordered ✓. Which card paid for ${current.po_number}?` })); bub.id = "paidBub"; }
  bub.append(PAID_BOX); chatKeepLiveLast();
  if (paidFor !== current.po_id) { paidFor = current.po_id; paidOtherOpen = false; $("paidOther").value = ""; }
  const cards = Object.entries(payInfo.cards || {}).map(([l4, qb]) => ({ v: l4, name: `${String(qb).replace(/^\d+\s+/, "")} ··${l4}` }));
  const chips = [...cards, { v: "account", name: "On account / they bill us" }, { v: "other", name: "Another card" }];
  const cur = current.paid_with || "";
  const known = chips.some((c) => c.v === cur);
  $("paidChips").replaceChildren(...chips.map((c) => el("button", {
    type: "button", textContent: c.name,
    className: (c.v === cur || (c.v === "other" && (paidOtherOpen || (cur && !known)))) ? "on" : "",
    onclick: () => { if (c.v === "other") { paidOtherOpen = true; renderPaid(); $("paidOther").focus(); } else { paidOtherOpen = false; setPaid(c.v); } },
  })));
  show("paidOther", paidOtherOpen || (!!cur && !known));
  if (cur && !known && document.activeElement !== $("paidOther")) $("paidOther").value = cur;
  const ok = current.paid_with_source === "buyer";
  $("paidReq").textContent = ok ? "✓ answered" : cur ? "Claude read this from the page. Tap to confirm" : "pick one";
  $("paidReq").classList.toggle("done", ok);
  if (screenNow === "issued") autoClear();
}
async function setPaid(v) {
  try {
    const r = await rpc("reid_buy_set_payment", { p_po: current.po_id, p_paid: v, p_source: "buyer" });
    current = { ...current, paid_with: r?.paid_with || v, paid_with_source: "buyer" };
    await store.set("currentPO", current);
    renderPaid();
  } catch (e) { say(e.message, "bad"); }
}
async function refreshPaid() {
  if (!current?.po_id || current.paid_with_source === "buyer") return;
  const rows = await select(`purchase_orders?id=eq.${current.po_id}&select=paid_with,paid_with_source`).catch(() => []);
  if (rows?.[0] && current) { current = { ...current, paid_with: rows[0].paid_with, paid_with_source: rows[0].paid_with_source }; renderPaid(); }
}
$("paidOther").oninput = () => { const v = $("paidOther").value.replace(/\D/g, ""); $("paidOther").value = v; if (v.length === 4) setPaid(v); };

function renderReq() {
  const mine = me?.name || "";
  const chips = [{ name: "Nobody, it's mine", mine: true }, ...requesters.filter((r) => r.name !== mine), { name: "Someone else", other: true }];
  $("reqChips").replaceChildren(...chips.map((c) => el("button", {
    type: "button", textContent: c.name,
    className: requester && ((c.mine && requester.mine) || (c.other && requester.other) || (!c.mine && !c.other && requester.name === c.name)) ? "on" : "",
    onclick: () => { requester = c.other ? { name: $("reqOther").value.trim(), other: true } : c; renderReq(); if (c.other) $("reqOther").focus(); },
  })));
  show("reqOther", !!requester?.other);
  const done = reqAnswered();
  $("reqReq").textContent = done ? "✓ answered" : "pick one";
  $("reqReq").classList.toggle("done", done);
}
const reqAnswered = () => !!requester && (!requester.other || !!$("reqOther").value.trim());
$("reqOther").oninput = () => { if (requester?.other) requester.name = $("reqOther").value.trim(); renderReq(); };
$("repairFor").oninput = () => renderFor();
function renderFor() {
  if (purpose()) $("forCard").classList.remove("next");
  const p = purpose();
  show("repairFor", p === "repair");
  const done = forAnswered();
  $("forCard").classList.toggle("ask", false);
  if (done && /^Pick (what|the job)/.test($("msgText").textContent)) show("msg", false);
  $("forReq").textContent = done ? "✓ answered" : "pick one";
  $("forReq").classList.toggle("done", done);
  show("jobPickBtn", p === "job");
  show("overheadNote", !!p && p !== "job");
  show("laterBtn", p === "job" && mode === "quick" && !pick.job && !pick.later);
  fillPickBtn($("jobPickBtn"), pick);
}
// The button that shows the chosen job (or asks for one).
function fillPickBtn(btn, pk) {
  btn.replaceChildren();
  if (pk.job) {
    btn.className = "pickbtn set";
    btn.append(el("div", { className: "pb-txt" },
      el("div", { className: "pb-name", textContent: pk.job.name || pk.job.job_number }),
      el("div", { className: "pb-sub", textContent: [pk.job.job_number, pk.wo ? `WO ${shortWo(pk.wo.wo_number)}${pk.wo.name ? " " + pk.wo.name : ""}` : "Whole job", pk.job.customer_name].filter(Boolean).join(" · ") })),
      el("span", { className: "pb-chg", textContent: "Change" }));
  } else if (pk.later) {
    btn.className = "pickbtn set";
    btn.append(el("div", { className: "pb-txt" }, el("div", { className: "pb-name", textContent: "Job: pick it later" }),
      el("div", { className: "pb-sub", textContent: "Stays in My POs until you pick it" })), el("span", { className: "pb-chg", textContent: "Pick now" }));
  } else {
    btn.className = "pickbtn";
    btn.append(el("span", { textContent: "🔍" }), el("span", { className: "pb-txt", textContent: "Tap to pick the job" }));
  }
}
function askFor(msg) {
  say(msg, "warn");
  show("forCard");
  $("forCard").classList.add("ask");
  $("forCard").scrollIntoView({ block: "center", behavior: "smooth" });
}

let pickerDone = null, pickerJob = null, showRehau = false;
function openPicker(onDone) {
  pickerDone = onDone || ((j, w) => { pick = { job: j, wo: w, later: false }; renderFor(); });
  pickerJob = null; sheetPick = null;
  $("jobSearch").value = "";
  show("sheet");
  renderSheet();
  if (!jobsCache.length) loadJobs();
}
const isRehau = (j) => /^rehau/i.test(j.name || "") || /^rehau/i.test(j.customer_name || "");
function jobRow(j) {
  const b = el("button", { className: "jrow" },
    el("div", { className: "j-txt" },
      el("div", { className: "j-name", textContent: j.name || j.job_number }),
      el("div", { className: "j-sub", textContent: [j.job_number, j.customer_name, j.address].filter(Boolean).join(" · ") })),
    j.in_shop ? el("span", { className: "tag-shop", textContent: "In shop" }) : null,
    el("span", { className: "j-go", textContent: "›" }));
  b.onclick = () => chooseJob(j);
  return b;
}
// Tyler 12/14: jobs and work orders scroll like the vendor list: tabs (recent / job # / A-Z / Rehau), letter
// headers, a search box with a mic. Search covers job #, name, customer, address, PM and work orders.
const jobHay = (j) => [j.job_number, j.name, j.customer_name, j.address, j.project_manager, ...(j.work_orders || []).map((w) => `${w.wo_number} ${w.name || ""}`)].join(" ");
const jobNumDesc = (a, b) => String(b.job_number || "").localeCompare(String(a.job_number || ""), undefined, { numeric: true });
let sheetPick = null;
function renderSheet() {
  const list = $("sheetList");
  show("searchWrap", false);
  if (pickerJob) {   // step 2: which work order
    $("sheetTitle").textContent = "Which work order?";
    show("sheetBack");
    const wos = pickerJob.work_orders || [];
    const whole = el("button", { className: "big-opt" }, el("span", { className: "ico", textContent: "📁" }),
      el("span", {}, el("b", { textContent: "Whole job / not sure" }), el("small", { textContent: `${pickerJob.job_number} · ${pickerJob.name || ""}` })));
    whole.onclick = () => finishPick(pickerJob, null);
    const sp = scrollPick({ items: wos, placeholder: "Type or say the WO # or name",
      nameOf: (w) => `${shortWo(w.wo_number)}  ${w.name || ""}`.trim(), subOf: (w) => w.step || "", icoOf: () => "🔧",
      hayOf: (w) => `${w.wo_number} ${w.name || ""} ${w.step || ""}`,
      tabs: [{ k: "num", label: "WO #", list: (a) => [...a].sort((x, y) => String(x.wo_number).localeCompare(String(y.wo_number), undefined, { numeric: true })) },
             { k: "az", label: "A–Z", letters: true, list: (a) => [...a].sort((x, y) => String(x.name || "").localeCompare(String(y.name || ""))) }],
      onPick: (w) => finishPick(pickerJob, w) });
    list.replaceChildren(el("div", { className: "grp", textContent: `${pickerJob.name || pickerJob.job_number}: open work orders` }), whole, el("div", { style: "height:8px" }), sp.node);
    list.scrollTop = 0;
    return;
  }
  $("sheetTitle").textContent = "Which job?";
  show("sheetBack", false);
  if (sheetPick && list.contains(sheetPick.node)) { sheetPick.draw(); return; }   // jobs just loaded: redraw, keep what was typed
  const open = () => jobsCache.length ? jobsCache.filter((j) => !j.overhead) : null;
  sheetPick = scrollPick({ items: open, placeholder: "Type or say job #, name, customer, address",
    nameOf: (j) => j.name || j.job_number, hayOf: jobHay, icoOf: (j) => j.in_shop ? "🏭" : isRehau(j) ? "📦" : "📁",
    subOf: (j) => [j.job_number, j.closed ? "CLOSED" : "", j.customer_name, j.address, j.in_shop ? "In shop" : ""].filter(Boolean).join(" · "),
    tabs: [
      { k: "recent", label: "⭐ Recent", list: (a) => { const mine = a.filter((j) => j.my_last_po).sort((x, y) => y.my_last_po.localeCompare(x.my_last_po));
          return [...mine, ...a.filter((j) => !j.my_last_po && j.in_shop && !isRehau(j)).sort(jobNumDesc), ...a.filter((j) => !j.my_last_po && !j.in_shop && !isRehau(j)).sort(jobNumDesc)]; } },
      { k: "num", label: "Job #", list: (a) => a.filter((j) => !isRehau(j)).sort(jobNumDesc) },
      { k: "az", label: "A–Z", letters: true, list: (a) => a.filter((j) => !isRehau(j)).sort((x, y) => String(x.name || x.job_number).localeCompare(String(y.name || y.job_number))) },
      { k: "rehau", label: "Rehau", list: (a) => a.filter(isRehau).sort(jobNumDesc) },
    ],
    onPick: (j) => chooseJob(j), onDraw: jobFindFoot, empty: "Not in the open jobs list. Looking further…" });
  list.replaceChildren(sheetPick.node, jobFoot);
  list.scrollTop = 0;
  setTimeout(() => sheetPick?.inp?.focus(), 50);
}
// Tyler 12/17: "we couldn't find a job and were stuck." Typing a job that isn't in the open list looks it up everywhere
// (closed jobs too, then Innergy itself, right now). If it still isn't found, "Pick the job later" lets the order go on.
const jobFoot = el("div", { className: "job-foot" });
let jobFindQ = "", jobFindTm = null;
function jobFindFoot(q) {
  clearTimeout(jobFindTm);
  const text = (q || "").trim();
  const later = el("button", { type: "button", className: "ghost", textContent: "Can't find it? Pick the job later",
    onclick: () => { const typed = sheetPick?.inp?.value.trim(); if (typed && !$("notes").value.includes(typed)) $("notes").value = `Job: ${typed}${$("notes").value ? " · " + $("notes").value : ""}`;
      show("sheet", false); pickerJob = null; const cb = pickerDone; pickerDone = null; pick = { job: null, wo: null, later: true }; renderFor(); if (cb && wz) wzNext(); } });
  if (!text || text.length < 2) { jobFoot.replaceChildren(later); return; }
  const look = el("button", { type: "button", className: "primary", textContent: `🔎 Look everywhere for "${text}"`, onclick: () => jobFind(text) });
  jobFoot.replaceChildren(look, later);
  // nothing in the open list: look everywhere by itself after a short pause
  const all = jobsCache.filter((j) => !j.overhead);
  const words = text.toLowerCase().split(/\s+/);
  const local = all.filter((j) => { const h = jobHay(j).toLowerCase(); return words.every((w) => h.includes(w)); });
  if (!local.length && text !== jobFindQ) jobFindTm = setTimeout(() => jobFind(text), 700);
}
async function jobFind(text) {
  jobFindQ = text;
  jobFoot.replaceChildren(el("div", { className: "job-finding" }, el("span", { className: "spin" }), ` Looking for "${text}" in all jobs and Innergy…`));
  let r = null;
  try { r = await service({ action: "find_job", q: text }); } catch (e) { r = { jobs: [], error: e.message }; }
  if ((sheetPick?.inp?.value || "").trim() !== text) return;   // they kept typing
  const found = r?.jobs || [];
  for (const j of found) { const i = jobsCache.findIndex((x) => x.job_number === j.job_number); if (i >= 0) jobsCache[i] = { ...jobsCache[i], ...j, closed: j.closed }; else jobsCache.push(j); }
  sheetPick?.draw();
  const later = jobFoot.querySelector("button.ghost");
  if (found.length) jobFoot.prepend(el("p", { className: "sub", textContent: `Found ${found.length}${r.from_innergy ? " (just pulled from Innergy)" : ""}. Tap it above.${found.some((j) => j.closed) ? " Closed jobs are marked." : ""}` }));
  else jobFoot.prepend(el("p", { className: "sub warn-txt", textContent: r?.error ? `Couldn't look it up (${r.error}).` : `No job matches "${text}", even in Innergy. Check the spelling, or pick the job later and keep going.` }));
  if (!later) jobFindFoot(text);
}
function chooseJob(j) {
  if (!(j.work_orders || []).length) { finishPick(j, null); return; }
  pickerJob = j; renderSheet();
}
function finishPick(j, w) {
  show("sheet", false);
  const cb = pickerDone; pickerJob = null; pickerDone = null;
  cb?.(j, w);
}
$("jobSearch").oninput = () => renderSheet();
$("sheetBack").onclick = () => { pickerJob = null; sheetPick = null; renderSheet(); };
$("sheetClose").onclick = () => { show("sheet", false); pickerJob = null; };
$("jobPickBtn").onclick = () => openPicker();
$("laterBtn").onclick = () => { pick = { job: null, wo: null, later: true }; renderFor(); };
$("noteToggle").onclick = () => { show("notes"); show("noteToggle", false); $("notes").focus(); };

// ---------------- item lists (cart + "tell it") ----------------
// Each item reads like a receipt line; tap it to change it.
function lineList(box, arr, onChange) {
  box.replaceChildren(...arr.map((l, i) => {
    const wrap = el("div", { className: "line" });
    const kb = null;   // Tyler 12/7: no card choice here. Every item bought goes on the master buy list; cards print from there.
    if (!l._edit) {
      const view = el("div", { className: "line-view", title: "Tap to change" },
        l.image_url ? el("img", { className: "line-img", src: l.image_url, alt: "", referrerPolicy: "no-referrer", onerror() { this.remove(); } }) : null,
        el("span", { className: "line-qty", textContent: `${+l.qty || 0}×` }),
        el("div", { className: "line-txt" },
          el("div", { className: "line-desc", textContent: l.description || "(no description)" }),
          detailLine(l.product_url),
          box.id === "lines" ? histBadge(l) : null,
          box.id === "lines" ? cartFitTag(l) : null,
          l.vendor_part_number ? el("div", { className: "line-part", textContent: `#${l.vendor_part_number} · ${money(l.unit_cost)} ${l.unit && l.unit !== "each" ? "/" + l.unit : "each"}` }) : el("div", { className: "line-part", textContent: `${money(l.unit_cost)} each` })),
        el("div", { className: "line-right" }, el("span", { className: "line-amt", textContent: money((+l.qty || 0) * (+l.unit_cost || 0)) }), kb),
        el("button", { type: "button", className: "line-exp", title: "Open: change the quantity, remove it, or see its details", "aria-label": "Open item", textContent: "⌄" }));
      view.onclick = () => { l._edit = true; lineList(box, arr, onChange); };
      wrap.append(view);
      return wrap;
    }
    const inp = (key, type, ph) => {
      const x = el("input", { type, placeholder: ph, value: l[key] ?? "" });
      if (type === "number") { x.step = "any"; x.min = "0"; x.inputMode = "decimal"; }
      x.oninput = () => { l[key] = type === "number" ? Number(x.value) : x.value; onChange(); };
      return x;
    };
    const desc = inp("description", "text", "What is it?");
    // Tyler 12/7: a quick − / + on the quantity, right in the open item.
    const qtyBox = inp("qty", "number", "Qty");
    const bump = (d) => { l.qty = Math.max(1, (Number(l.qty) || 0) + d); qtyBox.value = l.qty; onChange(); };
    const qtyRow = el("div", { className: "qty-step" },
      el("button", { type: "button", className: "chip", textContent: "−", title: "One less", onclick: () => bump(-1) }), qtyBox,
      el("button", { type: "button", className: "chip", textContent: "+", title: "One more", onclick: () => bump(1) }));
    const g = l.product_url && gathered[l.product_url];
    const facts = g && !g.error ? [g.brand && `Brand ${g.brand}`, g.mpn && `Maker # ${g.mpn}`, l.vendor_part_number && `Vendor # ${l.vendor_part_number}`, g.pack && `Pack ${g.pack}`,
      g.specs ? `${g.specs} specs saved` : "", g.docs ? `${g.docs} PDF${g.docs === 1 ? "" : "s"} saved` : ""].filter(Boolean) : [];
    const done = el("button", { className: "chip strong", textContent: "Close ⌃" });
    done.onclick = () => { l._edit = false; lineList(box, arr, onChange); };
    const rm = el("button", { className: "link danger", textContent: "Remove" });
    rm.onclick = () => { arr.splice(i, 1); lineList(box, arr, onChange); onChange(); };
    const info = (l.image_url || l.product_url || (box.id === "lines" && histFor(l))) ? el("div", { className: "line-info" },
      l.image_url ? el("img", { src: l.image_url, alt: "", referrerPolicy: "no-referrer", onerror() { this.remove(); } }) : null,
      el("div", {}, detailLine(l.product_url), box.id === "lines" ? histBadge(l) : null,
        l.product_url ? el("a", { href: l.product_url, target: "_blank", rel: "noopener", textContent: "Open the product page ↗" }) : null)) : null;
    wrap.append(el("div", { className: "line-edit" }, info, desc,
      el("div", { className: "heads" }, el("span", { textContent: "Part #" }), el("span", { textContent: "Qty" }), el("span", { textContent: "Each $" })),
      el("div", { className: "grid" }, inp("vendor_part_number", "text", "Part #"), qtyRow, inp("unit_cost", "number", "0.00")),
      facts.length ? el("div", { className: "line-facts", textContent: facts.join(" · ") }) : null,
      el("div", { className: "row" }, kb, el("span", {}, rm, " ", done))));
    if (!l.description) setTimeout(() => desc.focus(), 0);
    return wrap;
  }));
}
const newLine = () => ({ description: "", vendor_part_number: "", qty: 1, unit_cost: 0, unit: "each", kanban: stockish(), _edit: true });
function renderLines() { lineList($("lines"), lines, totals); show("linesEmpty", !lines.length); totals(); }
function renderSayLines() { lineList($("sayLines"), sayLines, () => {}); show("sayAddLine", sayLines.length > 0); }
function totals() {
  const sub = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  const tot = sub + Number($("tax").value || 0) + Number($("shipping").value || 0);
  $("total").textContent = money(tot);
  updateGetPo(tot);
  try { if (!$("foundBox").hidden) renderFound(); } catch (_) { /* not set up yet at start */ }
}
function updateGetPo(tot) {
  if (tot === undefined) tot = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0) + Number($("tax").value || 0) + Number($("shipping").value || 0);
  $("getPo").textContent = mode === "quick" ? "Get PO number now" : (lines.length ? `Next: a few questions · ${money(tot)}` : "Step 1: Read cart");
}
$("tax").oninput = totals; $("shipping").oninput = totals;
$("addLine").onclick = () => { lines.forEach((l) => l._edit = false); lines.push(newLine()); renderLines(); };
$("sayAddLine").onclick = () => { sayLines.forEach((l) => l._edit = false); sayLines.push(newLine()); renderSayLines(); };
const toLine = (l, stock) => ({ description: l.description, vendor_part_number: l.vendor_part_number, qty: l.qty, unit_cost: l.unit_cost, unit: l.unit || "each", kanban: stock,
  product_url: l.product_url || "", image_url: l.image_url || "" });
const clean = (arr) => arr.filter((l) => String(l.description).trim() && Number(l.qty) > 0)
  .map(({ _edit, ...l }) => l);

// ---------------- Read cart (finds the cart by itself) ----------------
// Tyler 12/7: every checked item, all at once. If Claude returns fewer lines than the page has checked items, it reads again.
async function readCartService(pageRead) {
  let r = await service({ action: "read_cart", ...pageRead });
  const want = pageRead.checked_items?.length || 0;
  const got = r.cart?.lines?.length || 0;
  if (r.cart?.is_cart && want > got) {
    const again = await service({ action: "read_cart", ...pageRead,
      text: `=== CHECK AGAIN: a first read found only ${got} line${got === 1 ? "" : "s"}, but ${want} items are checked. Return all ${want}. ===\n${pageRead.text}` }).catch(() => null);
    if ((again?.cart?.lines?.length || 0) > got) r = again;
  }
  return r;
}
async function readTab(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: readPageInTab });
  return result;
}
async function readInBackground(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await new Promise((resolve) => {
      const done = (id, info) => { if (id === tab.id && info.status === "complete") { chrome.tabs.onUpdated.removeListener(done); resolve(); } };
      chrome.tabs.onUpdated.addListener(done);
      setTimeout(() => { chrome.tabs.onUpdated.removeListener(done); resolve(); }, 20000);
    });
    await sleep(1500); // let the cart finish drawing
    return await readTab(tab.id);
  } finally { chrome.tabs.remove(tab.id).catch(() => {}); }
}
let readTimer = null, readStart = 0;
const reading = (t) => {
  clearInterval(readTimer);
  show("reading", !!t);
  if (!t) return;
  show("linesEmpty", false);
  const draw = () => { const s = Math.round((Date.now() - readStart) / 1000); $("readingText").textContent = s >= 2 ? `${t} ${s}s` : t; };
  draw(); readTimer = setInterval(draw, 500);
};
$("readCart").onclick = async () => {
  const t = await activeTab();
  if (!t?.url || !/^https?:/.test(t.url)) { say("Open the vendor's website first.", "warn"); return; }
  $("readCart").disabled = true;
  readStart = Date.now();
  show("cartDone", false); show("cartNotes", false); show("claudeTips", false);
  try {
    let onCart = /(cart|basket|checkout|\/order\/?$)/i.test(new URL(t.url).pathname);
    let here = null;
    if (!onCart) { try { here = await readTab(t.id); if (here?.cart_panel) onCart = true; } catch (_) {} } // a cart drawer is open on this page
    let cartUrl = null;
    if (!onCart) {
      cartUrl = site?.cart_url;
      if (!cartUrl) { try { [{ result: cartUrl }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: findCartLinkInTab }); } catch (_) {} }
    }
    reading(cartUrl ? "Opening your cart in the background…" : "Reading the cart…");
    let pageRead = cartUrl ? await readInBackground(cartUrl) : (here?.cart_panel ? here : await readTab(t.id));
    reading("✦ Claude is reading your cart…");
    let r = await readCartService(pageRead);
    if (!cartUrl && r.cart && !r.cart.is_cart) {
      // Not the cart after all: look for the cart link and try once more.
      let link = site?.cart_url;
      if (!link) { try { [{ result: link }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: findCartLinkInTab }); } catch (_) {} }
      if (link) { reading("Opening your cart in the background…"); pageRead = await readInBackground(link); reading("✦ Claude is reading your cart…"); r = await readCartService(pageRead); }
    }
    lastCart = { url: pageRead.url, title: pageRead.title, read: r.cart };
    if (!site?.vendor_id && r.cart?.is_cart && r.cart.lines?.length) {
      const dom = site?.domain || r.domain;
      const m = await matchVendor(dom, r.cart.vendor_name || "");
      if (!m?.vendor_id) addVendorFromSite(dom, pageRead.url, r.cart.vendor_name || "");   // background: never holds up the cart
    }
    if (r.warning) { say(r.warning, "warn"); if (!lines.length) $("addLine").click(); return; }
    if (!r.cart?.is_cart || !r.cart.lines.length) { say("Couldn't find items in the cart. Open the cart page and try again, or add items by hand.", "warn"); return; }
    const stock = stockish();
    lines = r.cart.lines.map((l) => toLine(l, stock));
    $("tax").value = r.cart.tax ?? 0; $("shipping").value = r.cart.shipping ?? 0;
    $("readCart").textContent = "Read again";
    renderLines();
    const notes = [r.cart.notes, ...r.cart.lines.filter((l) => /back|delay|ship/i.test(l.availability)).map((l) => `${l.description}: ${l.availability}`)].filter(Boolean);
    $("cartNotesText").textContent = notes.join(" · "); show("cartNotes", notes.length > 0);
    const secs = Math.max(1, Math.round((Date.now() - readStart) / 1000));
    $("cartDone").textContent = `✓ Loaded · ${lines.length} item${lines.length === 1 ? "" : "s"} · ${secs}s`; show("cartDone");
    say("");
    // Cart is in: move the buyer on to the next question.
    if (!purpose()) { const f = $("forCard"); f.classList.add("next"); f.scrollIntoView({ behavior: "smooth", block: "center" }); }
    startGather();
    cartCheck();
    cartFit();
    if (mode === "cart" && clean(lines).length) setTimeout(() => openWiz(), 300);
    cartStock = null; cartHist = null; renderFound();
    rpc("reid_buy_item_history", { p_lines: clean(lines).map((l) => ({ description: l.description, vendor_part_number: l.vendor_part_number || "", product_url: l.product_url || "" })) })
      .then((h) => { cartHist = h || []; renderLines(); }).catch(() => { cartHist = []; renderFound(); });
    rpc("reid_buy_stock_check", { p_lines: clean(lines).map((l) => ({ description: l.description, vendor_part_number: l.vendor_part_number || "" })) })
      .then((st) => { cartStock = st || []; renderFound(); }).catch(() => { cartStock = []; renderFound(); });
  } catch (e) { say(e.message, "bad"); }
  finally { $("readCart").disabled = false; reading(""); show("linesEmpty", !lines.length); }
};

// ---------------- Claude's buying helper ----------------
// Runs in the background after Read cart; never holds up Get PO. Checks each item against Reid's own
// history (last price, already on a PO, on the shelf) and the "How Reid buys" rules.
let checkSeq = 0;
const cartLinesForClaude = () => lines.filter((l) => (l.description || "").trim()).map((l) => ({
  description: l.description, vendor_part_number: l.vendor_part_number || "", product_url: l.product_url || "",
  unit_cost: Number(l.unit_cost) || 0, qty: Number(l.qty) || 0,
}));
async function cartCheck() {
  const seq = ++checkSeq;
  const cl = cartLinesForClaude();
  if (!cl.length) { show("claudeTips", false); return; }
  const status = $("tipsStatus");
  const spin = document.createElement("span"); spin.className = "spin";
  status.replaceChildren(spin, "Checking prices, past orders and stock…");
  $("tipsList").replaceChildren();
  show("claudeTips");
  try {
    const r = await service({ action: "cart_check", vendor_id: site?.vendor_id || null, vendor_name: site?.vendor || "", url: lastCart?.url || "", lines: cl });
    if (seq !== checkSeq) return;
    if (r.warning) { show("claudeTips", false); return; }
    const tips = r.tips || [];
    chatTips(tips);
    status.textContent = tips.length ? "" : "Checked: nothing unusual in this cart.";
    $("tipsList").replaceChildren(...tips.map((t) => {
      const li = document.createElement("li");
      if (t.level === "warn") li.className = "warn";
      if (t.line) { const n = document.createElement("span"); n.className = "ln"; n.textContent = `#${t.line}`; li.append(n); }
      li.append(t.text);
      return li;
    }));
  } catch (_) {
    if (seq === checkSeq) status.textContent = "Couldn't check this cart right now.";
  }
}
// Ask = Reid's records, the saved product pages, equipment list and know-how. 🔎 Research = same, plus Claude
// searches the web (only when the buyer taps it). "Save to Reid's notes" keeps a new fact for next time.
let askPrev = [], askRemember = null;
const RESEARCH_WORDS = /\b(look (it |that )?up|research|search|google|online|on the web)\b/i;
async function askClaude(research = false) {
  let q = $("askClaude").value.trim();
  if (!q && research && askPrev.length) q = askPrev[askPrev.length - 1].q;
  if (!q) { $("askClaude").focus(); return; }
  research = research || RESEARCH_WORDS.test(q);
  $("askClaudeBtn").disabled = $("askResearchBtn").disabled = true;
  $("askAnswerText").textContent = research ? "Looking it up online… (up to a minute)" : "Thinking…";
  show("askAnswer"); show("askSources", false); show("askRemember", false);
  try {
    const r = await service({ action: "ask", question: q, research, prev: askPrev, vendor_id: site?.vendor_id || null, vendor_name: site?.vendor || "", lines: cartLinesForClaude() });
    $("askAnswerText").textContent = r.answer || "No answer.";
    askPrev = [...askPrev, { q, a: r.answer || "" }].slice(-2);
    $("askClaude").value = "";
    $("askClaude").placeholder = "Ask a follow-up…";
    const src = r.sources || [];
    $("askSources").replaceChildren(...src.map((s) => el("li", {}, el("a", { href: s.url, target: "_blank", rel: "noopener", textContent: s.title || s.url }))));
    show("askSources", src.length > 0);
    askRemember = r.remember?.text ? r.remember : null;
    if (askRemember) {
      $("askRememberText").textContent = `${askRemember.kind === "equipment" ? "Equipment" : "Know-how"}: ${askRemember.text}`;
      $("askRememberBtn").disabled = false; $("askRememberBtn").textContent = "Save to Reid's notes";
      show("askRemember");
    }
  } catch (e) { $("askAnswerText").textContent = `Couldn't ask Claude: ${e.message}`; }
  finally { $("askClaudeBtn").disabled = $("askResearchBtn").disabled = false; }
}
$("askClaudeBtn").onclick = () => askClaude(false);
$("askResearchBtn").onclick = () => askClaude(true);
$("askClaude").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); askClaude(false); } });
$("askRememberBtn").onclick = async () => {
  if (!askRemember) return;
  $("askRememberBtn").disabled = true;
  try { await rpc("reid_buy_add_knowledge", { p_kind: askRemember.kind, p_text: askRemember.text }); $("askRememberBtn").textContent = "✓ Saved"; }
  catch (e) { $("askRememberBtn").disabled = false; say(e.message, "bad"); }
};

// ---------------- Equipment & know-how (menu) ----------------
// Everyone can read and add a line; owners can rewrite the lists.
let knowCanEdit = false;
async function openKnow() {
  show("know");
  $("knowEquip").value = $("knowRules").value = "Loading…";
  try {
    const k = await rpc("reid_buy_knowledge", {});
    knowCanEdit = !!k.can_edit;
    $("knowEquip").value = k.equipment || ""; $("knowRules").value = k.rules || "";
  } catch (e) { $("knowEquip").value = $("knowRules").value = ""; say(e.message, "bad"); }
  $("knowEquip").readOnly = $("knowRules").readOnly = !knowCanEdit;
  show("knowSave", knowCanEdit);
}
$("knowEdit").onclick = (e) => { e.stopPropagation(); show("menu", false); openKnow(); };
$("knowClose").onclick = $("knowCancel").onclick = () => show("know", false);
$("knowSave").onclick = async () => {
  $("knowSave").disabled = true;
  try {
    await rpc("reid_buy_set_knowledge", { p_kind: "equipment", p_text: $("knowEquip").value.trim() });
    await rpc("reid_buy_set_knowledge", { p_kind: "rule", p_text: $("knowRules").value.trim() });
    say("Saved. Claude uses it on the next cart."); show("know", false);
  } catch (e) { say(e.message, "bad"); }
  finally { $("knowSave").disabled = false; }
};
async function knowAddLine(kind) {
  const t = $("knowAdd").value.trim();
  if (t.length < 4) { $("knowAdd").focus(); return; }
  try { await rpc("reid_buy_add_knowledge", { p_kind: kind, p_text: t }); $("knowAdd").value = ""; await openKnow(); }
  catch (e) { say(e.message, "bad"); }
}
$("knowAddEquip").onclick = () => knowAddLine("equipment");
$("knowAddRule").onclick = () => knowAddLine("rule");

// ---------------- Gather each item's details while the buyer is signed in ----------------
// Starts right after Read cart and runs while they pick the job and check out. A hidden page in the
// add-on opens each product page with their sign-in (account prices), copies every photo and spec sheet,
// and saves it all. It keeps going if the panel is closed.
let gatherKey = null;
let gathered = {};          // product link -> what was found {name, brand, mpn, pack, price, photo, specs, docs, missing}
const answered = new Set(); // product links the buyer answered or skipped
function startGather() {
  const items = [...new Map(lines.filter((l) => l.product_url).map((l) => [l.product_url, { url: l.product_url, img: l.image_url || "", name: l.description || "" }])).values()];
  gathered = {};
  if (!items.length) { gatherKey = null; show("gathering", false); return; }
  gatherKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  showGather({ done: 0, total: items.length });
  chrome.runtime.sendMessage({ type: "gather", job: { key: gatherKey, domain: site?.domain || domainOf(items[0].url), vendor_id: site?.vendor_id || null, items } })
    .then((r) => { if (r?.error) showGather({ error: r.error }); })
    .catch((e) => showGather({ error: String(e.message || e) }));
}
function showGather(g) {
  const box = $("gathering");
  box.classList.toggle("done", !!g.finished);
  show("gathering");
  if (g.error) { $("gatherText").textContent = "Couldn't gather item details this time."; box.classList.add("done"); return; }
  if (!g.finished) { $("gatherText").textContent = `Getting photos & part #s on their own ${g.done}/${g.total}…`; return; }
  const all = Object.values(gathered);
  const photos = all.filter((x) => x.photo && !x.error).length;
  const mpns = all.filter((x) => x.mpn && !x.error).length;
  $("gatherText").textContent = `✓ Photos & part #s saved: ${photos} of ${all.length} photo${all.length === 1 ? "" : "s"}, ${mpns} of ${all.length} maker part #s`;
}
function detailLine(url) {
  const d = url && gathered[url];
  if (!d || d.error) return null;
  const bits = [d.brand && el("b", { textContent: d.brand }), d.mpn && `mfr # ${d.mpn}`, /^\s*1\s*(each|ea|count|ct|pack|piece|unit)?\s*$/i.test(d.pack || "") ? "" : d.pack, d.specs ? `${d.specs} specs` : "", d.docs ? `${d.docs} PDF${d.docs === 1 ? "" : "s"}` : ""].filter(Boolean);
  if (!bits.length) return null;
  const row = el("div", { className: "line-more" });
  bits.forEach((b, i) => { if (i) row.append(" · "); row.append(b); });
  return row;
}
// One quick question per item, only for what we couldn't find: the manufacturer part #.
function renderAsk() {
  show("askBox", false); return;   // Tyler 12/7: "it should not have to ask you": details are gathered on their own, no questions.
  const ask = Object.values(gathered).filter((d) => !d.error && d.missing?.includes("mpn") && !answered.has(d.url)).slice(0, 5);
  show("askBox", ask.length > 0 && current?.mode === "cart");
  $("askList").replaceChildren(...ask.map((d) => {
    const line = lines.find((l) => l.product_url === d.url);
    const inp = el("input", { placeholder: "Manufacturer part #", autocomplete: "off" });
    const save = async (v) => {
      answered.add(d.url);
      renderAsk();
      if (v) rpc("reid_buy_answer_item", { p_url: d.url, p_field: "mpn", p_value: v }).then(() => { gathered[d.url] = { ...d, mpn: v, missing: d.missing.filter((x) => x !== "mpn") }; })
        .catch((e) => say(`Couldn't save the part #: ${e.message}`, "warn"));
    };
    const ok = el("button", { className: "chip strong", textContent: "Save", onclick: () => save(inp.value.trim()) });
    inp.onkeydown = (e) => { if (e.key === "Enter") save(inp.value.trim()); };
    const vp = /^B0[A-Z0-9]{8}$/i.test(line?.vendor_part_number || "") ? "" : line?.vendor_part_number;   // an Amazon ASIN is never the maker's part #
    return el("div", { className: "ask-row" },
      d.photo ? el("img", { className: "line-img", src: d.photo, alt: "", referrerPolicy: "no-referrer", onerror() { this.remove(); } }) : el("span"),
      el("div", { className: "q", textContent: "Manufacturer part # for this?" }, el("small", { textContent: (d.name || line?.description || "").slice(0, 90) })),
      el("div", { className: "a" }, inp, ok,
        vp ? el("button", { className: "chip", textContent: `Same as ${vp}`, title: "The vendor's part # is the manufacturer's", onclick: () => save(vp) }) : null,
        el("button", { className: "link", textContent: "Don't know", onclick: () => save("") })));
  }));
}

// ---------------- Get PO (instant: straight to the database) ----------------
$("getPo").onclick = () => {
  if (mode === "cart") { if (!clean(lines).length) { $("readCart").click(); return; } openWiz(); return; }
  issuePo();
};
async function issuePo() {
  if (!site?.vendor_id) { say("Pick the vendor first.", "warn"); show("vendorPick"); $("vendorSearch").focus(); return; }
  const good = clean(lines);
  if (mode === "cart" && !good.length) { say("Read the cart first (or add an item by hand).", "warn"); return; }
  if (!purpose()) { askFor("Pick what it's for: a job, shop supplies, computers & tech, tools, a machine, or office."); return; }
  if (purpose() === "repair" && !forAnswered()) { askFor("Which machine is it for?"); show("repairFor"); $("repairFor").focus(); return; }
  if (!forAnswered()) { askFor("Pick the job this is for."); openPicker(); return; }
  if (!reqAnswered()) { askFor("Who asked for this? Pick a name, or \"Nobody, it's mine\"."); $("reqChips").scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  const reqName = requester.mine ? "" : requester.name;
  const reqEmail = requester.mine ? "" : (requester.email || "");
  $("getPo").disabled = true;
  const spare = await store.get("sparePO");   // an unused PO number from a Start over gets used first
  try {
    const r = await rpc("reid_buy_issue_po", { p: {
      reuse_po_id: spare?.po_id || null,
      quick: mode === "quick",
      vendor_id: site.vendor_id, site_domain: site.domain || "", cart_url: mode === "cart" ? lastCart?.url : null,
      purpose: purpose(), job_later: !pick.job && !!pick.later, job_number: pick.job?.job_number || "", work_order: pick.wo?.wo_number || "", work_order_id: pick.wo?.id || null, notes: $("notes").value.trim(),
      requester_name: reqName, requester_email: reqEmail, repair_for: purpose() === "repair" ? $("repairFor").value.trim() : "",
      tax: Number($("tax").value || 0), shipping: Number($("shipping").value || 0),
      lines: mode === "cart" ? good : [], cart_capture: mode === "cart" ? lastCart : null,
    } });
    current = { po_id: r.po_id, po_number: r.po_number, status: r.status, total: r.total, mode,
      domain: site.domain, vendor: site.vendor, job: pick.job?.job_number || "", job_name: pick.job?.name || "", customer: pick.job?.customer_name || "", wo: pick.wo?.wo_number || "", wo_name: pick.wo?.name || "", purpose: purpose(), issued_at: new Date().toISOString(), gatherKey: mode === "cart" ? gatherKey : null,
      requester: reqName, requester_email: reqEmail, repair_for: purpose() === "repair" ? $("repairFor").value.trim() : "" };
    await store.set("currentPO", current);
    if (spare) await store.del("sparePO");
    if (r.reused) {   // the number came from an unused PO (Start over, or the same cart again): drop the old entry
      const open = (await store.get("openPOs")) || {};
      for (const [id, o] of Object.entries(open)) if (id !== r.po_id && o?.po_number === r.po_number) delete open[id];
      await store.set("openPOs", open);
    }
    if (mode === "cart") {
      const open = (await store.get("openPOs")) || {};
      open[current.po_id] = current; await store.set("openPOs", open);
    }
    service({ action: "innergy_check" }).catch(() => {}); // background, never blocks the buyer
    say(r.reused ? `${r.po_number} again: it was never used, so this order keeps that number.` : "");
    renderIssued();
    return true;
  } catch (e) { say(e.message, "bad"); return false; }
  finally { $("getPo").disabled = false; }
}

let tellOpen = false;
// Done = ordered, the items are in, and we know what paid: the buyer tapped it, or the page showed one of Reid's cards.
const knownCard = (v) => !!v && Object.prototype.hasOwnProperty.call(payInfo?.cards || {}, v);
const cardSettled = (c) => !!c?.paid_with && (c.paid_with_source === "buyer" || c.paid_with_source === "planned" || knownCard(c.paid_with));
const poDone = (c) => !!c && c.status === "ordered" && !c.finishing && cardSettled(c);
// A finished PO clears itself after a few seconds so the next order starts clean. "Keep it open" stops that.
let clearTimer = null, clearFor = null, keepOpen = null;
function autoClear() {
  if (!poDone(current) || keepOpen === current.po_id) { clearTimeout(clearTimer); clearTimer = null; clearFor = null; return; }
  if (clearFor === current.po_id) return;
  clearFor = current.po_id;
  const n = current.po_number, id = current.po_id;
  const keep = el("button", { className: "link", textContent: "Keep it open" });
  keep.onclick = () => { keepOpen = id; clearTimeout(clearTimer); clearTimer = null; clearFor = null; say(`${n} stays open. Tap “Done, start another” when you're finished.`); };
  say(`✓ ${n} is done. Clearing it for the next order… `, "ok"); clearTimeout(msgTimer);
  $("msgText").append(keep);
  clearTimer = setTimeout(async () => {
    clearTimer = null; clearFor = null;
    if (current?.po_id !== id || keepOpen === id) return;
    await clearForNew(boughtNote(current), "bought");
  }, 6000);
}
// The items on the PO, listed under Read cart (Tyler 12/7: "it didn't list the items").
function renderPoLines(list) {
  const good = (list || []).filter((l) => String(l.description || "").trim());
  show("poLines", good.length > 0);
  if (!good.length) return;
  lineList($("poLines"), list, poLinesChanged);
}
async function loadPoLines() {
  if (!current?.po_id) return;
  if (!clean(lines).length) {
    const id = current.po_id;
    const rows = await select(`po_lines?purchase_order_id=eq.${id}&cancelled=eq.false&select=description,vendor_part_number,qty,unit,unit_cost,product_url,image_url&order=line_no`).catch(() => []);
    if (current?.po_id !== id || !rows?.length) return;
    lines = rows.map((r) => ({ ...r, qty: Number(r.qty), unit_cost: Number(r.unit_cost), kanban: false }));
  }
  renderPoLines(lines);
}
// Changes made on the PO screen (qty, price, part #, remove) save to the PO a moment after you stop typing.
let poSaveTimer = null;
function poLinesChanged() {
  clearTimeout(poSaveTimer);
  poSaveTimer = setTimeout(async () => {
    const good = clean(lines);
    if (!current?.po_id || current.status === "ordered" || !good.length) return;
    try {
      const r = await rpc("reid_buy_set_lines", { p_po: current.po_id, p: { lines: good, job_number: current.job || "", work_order: current.wo || "", ordered: false, reason: "Changed by buyer on the PO screen" } });
      current = { ...current, total: Number(r.subtotal || 0) };
      await store.set("currentPO", current);
      $("poStatus").textContent = `${current.vendor || ""} · ${money(current.total)} · saved`;
    } catch (e) { say(e.message, "bad"); }
  }, 1200);
}
// Tyler 12/7: "one workflow, clicking and answering the questions as you go." On the PO screen the next question is
// "check out?", asked in the chat; checkout then runs inside the chat too. Nothing to find elsewhere on the screen.
let buyChosen = null;
function askBuy() {
  if (!current || current.mode !== "cart" || current.status === "ordered" || screenNow !== "issued") return;
  if (chatLive() || coWorking() || buyChosen === current.po_id || tellOpen) return;
  if (!wz) wz = { i: -1, trail: [], ship: current.ship_speed || "standard", ask: {}, stockUse: "", machineKind: "repair", cat: "", leftCart: false, cartTab: null, codeAnswers: [] };
  wz.poNumber = current.po_number; wz.trail = []; wz.i = WZ_ORDER.indexOf("buy");
  activeTab().then((t) => { if (wz && !wz.cartTab) wz.cartTab = t?.id; });
  wzRender();
}
// Checkout's running notes, Pause / Keep going and ✦ Place order show as a Claude message in the chat.
const CO_BOX = document.getElementById("coBox");
function coInChat() {
  let b = document.getElementById("coBub");
  if (!b || !b.isConnected) { b = chatBubble("claude"); b.id = "coBub"; }
  b.append(CO_BOX); show("coBox"); chatKeepLiveLast();
}
function coHome() {
  document.getElementById("coBub")?.removeAttribute("id"); $("cartSteps").append(CO_BOX);
  document.getElementById("paidBub")?.removeAttribute("id"); document.querySelector(".po-card").after(PAID_BOX);
}
function renderIssued() {
  if (!current) { screen(screenNow === "issued" ? "home" : screenNow); return; }
  screen("issued");
  // Back on this PO, so it's in use again: it's no longer the spare number for the next order.
  const onPo = current.po_id;
  store.get("sparePO").then((sp) => { if (sp?.po_id === onPo) store.del("sparePO"); });
  const ordered = current.status === "ordered";
  $("poNum").textContent = current.po_number;
  document.querySelector(".po-card").classList.toggle("done", ordered);
  const st = $("poStatus");
  st.className = "po-status";
  if (current.status === "waiting_approval") { st.textContent = "Waiting for approval. Don't order yet."; st.classList.add("warn"); }
  else if (ordered) st.textContent = `✓ Ordered${current.vendor_order_number ? ` · vendor order ${current.vendor_order_number}` : ""}.${poDone(current) ? " You're done." : ""}`;
  else st.textContent = `${current.vendor || ""}${current.mode === "cart" ? ` · ${money(current.total)}` : " · give this number to the vendor"}`;

  show("cartSteps", current.mode === "cart" && !ordered && !current.finishing);
  show("boughtIt", current.status === "approved" && current.mode === "cart");
  if (current.mode === "cart" && !ordered) loadPoLines(); else show("poLines", false);
  const flow = current.mode === "cart" && !ordered;
  if (ordered && wz && WZ_ORDER[wz.i] === "buy" && chatLive()) {
    chatLive().remove(); closeWiz(); wz = null;
    if (Date.now() - boughtAt > 15000)   // markOrdered already put up the green "Purchased" box: don't say it twice
      chatBubble("claude", el("div", { textContent: `✓ ${current.po_number} is ordered${current.vendor_order_number ? ` (vendor order ${current.vendor_order_number})` : ""}.` }));
  }
  $("issued").classList.toggle("flow", flow);
  jobAfterPo(ordered);
  if (flow) setTimeout(askBuy, 0);
  const needsLines = current.mode === "quick" || current.finishing;
  show("tellBox", !ordered || needsLines);
  show("tellToggle", !needsLines);
  $("tellBox").classList.toggle("open", needsLines || tellOpen);
  show("tellBody", needsLines || tellOpen);
  $("tellTitle").textContent = needsLines ? "What did you order?" : "Tell it what you ordered";
  const jobBtn = $("issuedJobBtn");
  show("issuedJobBtn", current.purpose === "job" && !ordered && (needsLines || tellOpen));
  fillPickBtn(jobBtn, { job: current.job ? { job_number: current.job, name: current.job_name || current.job, customer_name: current.customer || "" } : null,
    wo: current.wo ? { wo_number: current.wo, name: current.wo_name || "" } : null, later: false });
  show("voidPo", !ordered);
  renderPaid();
  if (ordered) refreshPaid();
  renderAsk();
  $("newPo").textContent = ordered ? "← Done, start another" : "← Start another";
  autoClear();
  if (needsLines && !ordered) setTimeout(() => $("mic").focus(), 50);
}
$("issuedJobBtn").onclick = () => openPicker(async (j, w) => {
  current = { ...current, job: j.job_number, job_name: j.name || "", customer: j.customer_name || "", wo: w?.wo_number || "", wo_name: w?.name || "", wo_id: w?.id || null };
  await store.set("currentPO", current); renderIssued();
});
$("tellToggle").onclick = () => { tellOpen = !tellOpen; renderIssued(); };

async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch { const t = el("textarea", { value: text }); document.body.append(t); t.select(); document.execCommand("copy"); t.remove(); }
  say(`Copied ${text}`);
}
$("copyPo").onclick = () => copy(current.po_number);
$("poNum").onclick = () => copy(current.po_number);
$("copyNote").onclick = () => copy([current.po_number,
  jobNote(current), `Attn ${me.name}`].join(" | "));
const jobNote = (c) => c.purpose === "job" ? `Job ${c.job}${c.wo ? " WO " + c.wo : ""}` : c.purpose === "stock" ? "Shop supplies"
  : c.purpose === "repair" ? `Machine repair${c.repair_for ? ": " + c.repair_for : ""}` : c.purpose === "tech" ? "Computers & tech" : c.purpose === "tools" ? "Tools" : "Office";
$("fillPo").onclick = async () => {
  const t = await activeTab();
  try {
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: fillPoFieldInTab, args: [current.po_number] });
    if (result.filled) say(`Filled "${result.label}" with ${current.po_number}${result.cut ? " (cut to fit)" : ""}.`);
    else say("No PO box on this page yet. It's usually on the checkout or payment step. Or use Copy.", "warn");
  } catch (e) { say("Can't fill boxes on this page. Use Copy.", "warn"); }
};
// ---------------- Claude fills in the checkout (the buyer clicks Place order) ----------------
// Claude reads each checkout page and says what to fill or click: ship-to, delivery, PO box, notes,
// order email = purchasing@. The page code refuses the final buy button and card/password boxes.
// Captchas, sign-ins and codes go back to the buyer ("your turn"), then they press Keep going.
let coRun = 0;
// What the buyer does when Claude hands back. Card numbers and passwords come from 1Password, never from Reid Buy.
const NEED_SAY = {
  card: "Fill the card with 1Password (click the card box, pick the Reid card), then press Keep going.",
  sign_in: "Sign in (1Password can fill it), then press Keep going. Claude clicks Sign in if it's filled.",
  code: "Type the code they sent you, then press Keep going.",
  robot: "Do the “not a robot” check, then press Keep going.",
  file: "Pick the file on the page, then press Keep going.",
  cart: "Change the cart yourself if you want, then tap ↻ Read cart. Or press Keep going to check out as is.",
};
// Tyler 12/7: never strand the buyer. Pausing loses nothing; messages typed while Claude works go into its next step.
let coLive = 0, coSaid = [], coAuto = 0;   // coAuto: cart re-reads Claude did on its own since the buyer's last tap
// After handing back (card, sign-in, code), watch the page: once the buyer has done it (page moved on, or
// 1Password filled a locked box), carry on by itself. No Keep going tap needed (Tyler 12/7).
async function coWatch(tabId) {
  const myRun = coRun;
  const sig = async () => {
    try { const [{ result: s }] = await chrome.scripting.executeScript({ target: { tabId }, func: checkoutSnapshotInTab });
      return `${s.url.split("#")[0]}|${s.items.filter((i) => i.locked && i.filled).length}`; } catch { return null; }
  };
  const first = await sig();
  const t0 = Date.now();
  while (Date.now() - t0 < 15 * 60000) {
    await sleep(2500);
    if (coRun !== myRun) return;
    const now = await sig();
    if (first && now && now !== first) {
      await sleep(1500);
      if (coRun !== myRun) return;
      coLog("Got it. Carrying on…");
      runCheckout(true);
      return;
    }
  }
}
const coWorking = () => coLive > 0 && coLive === coRun;
// Tyler 12/17: self-healing. When checkout stops on its own (Claude stuck, out of steps, service down), send it to
// Fix it with what happened, no ask. Once per stop reason per PO.
const coHealed = new Set();
function coHeal(why, history = []) {
  const key = `${current?.po_id}|${why}`;
  if (coHealed.has(key) || !me?.person_id) return;
  coHealed.add(key);
  const last = history.slice(-6).map((h) => h.note || h.buyer_says || (h.did ? `${h.url || ""} did ${h.did.length} actions${h.did.some((d) => d.ok === false) ? " (some refused: " + h.did.filter((d) => d.ok === false).map((d) => d.why).join(", ") + ")" : ""}` : "")).filter(Boolean).join(" / ");
  fixSend("auto", `Checkout stopped on ${current?.po_number || "a PO"}: ${why}. Last steps: ${last}`.slice(0, 900)).catch(() => {});
  coLog("🔧 Sent to Fix it.");
}
function coLog(text, you = false) { const li = el("li", { textContent: text }); if (you) li.className = "you"; $("coLog").append(li); li.scrollIntoView({ block: "nearest" }); }
function coStop(msg) {
  coRun++;
  coPlaceFor = null; cancelPlace().catch(() => {});
  if (msg === "") { show("coBox", false); $("coLog").replaceChildren(); show("coReady", false); $("coStart").disabled = false; return; }
  if (msg) $("coStatus").textContent = msg;
  $("coStart").disabled = false; show("coAgain", false); show("coDone", false); show("coStop", false); show("coBought", false);   // Tyler/Claude 12/17: no Keep going button; typing to Claude carries on
  $("coStop").textContent = "Pause";
}
// Tyler/fixer 12/17 (fix-it #32): when checkout stops and hands back, show real buttons so the buyer never has to know what to type:
// Keep going (try the step again), I did it myself - continue (look at the page as it is now), Stop. Typing stays optional.
function coHandBack(msg) {
  coStop(msg);
  show("coAgain"); show("coDone"); show("coStop"); show("coBought");
  $("coStop").textContent = "Stop";
}
async function waitForTab(tabId, ms = 8000) {
  const t0 = Date.now();
  await sleep(700);
  while (Date.now() - t0 < ms) {
    const t = await chrome.tabs.get(tabId).catch(() => null);
    if (!t || t.status === "complete") break;
    await sleep(300);
  }
  await sleep(500);
}
// Tyler/Claude 12/17 (fix-it #25, #26, #27, PO-100098): Richelieu's cart "Proceed to checkout" looked like a failed click on a slow load, then
// Reid Buy opened a guessed /us/en/checkout (page-not-found). Rules: never open a guessed /checkout address when the page's own proceed
// button was just clicked (or for Richelieu); wait for the button's own navigation; if a page says "not found", go back to the last good page.
// Tyler/Claude 12/30: the add-on itself (the frame) has a newer version. From 1.0.3 on it can update itself with one tap;
// before that it takes the reload arrow once.
const ADDON_LATEST = "1.0.3";
const verNum = (v) => String(v || "0").split(".").reduce((n, x) => n * 1000 + (Number(x) || 0), 0);
function addonNote() {
  if (!SHELL.shell || verNum(SHELL.shell) >= verNum(ADDON_LATEST) || document.getElementById("addonNote")) return;
  const can = verNum(SHELL.shell) >= verNum("1.0.3");
  const box = el("div", { id: "addonNote", className: "addon-note" },
    el("b", { textContent: "A better Reid Buy add-on is ready" }),
    el("div", { textContent: can ? "It reads carts and checkouts better. It takes one tap." : "It reads only what's checked in the cart and gets through checkout better. In your browser's address bar go to chrome://extensions (Edge: edge://extensions), find Reid Buy, and click its round reload arrow." }));
  if (can) box.append(el("button", { className: "chip strong", textContent: "Update now", onclick: () => reloadAddon() }));
  box.append(el("button", { className: "chip", textContent: "Later", onclick: () => box.remove() }));
  $("main").prepend(box);
}
// Tyler/Claude 12/30 (#75): the page's own words say the order went through (add-on 1.0.3+; older add-ons answer no).
async function saysConfirmed(tabId) {
  try { return !!(await chrome.scripting.executeScript({ target: { tabId }, func: confirmTextInTab }))?.[0]?.result; } catch { return false; }
}
const samePage = (a, b) => !!a && !!b && a.url === b.url && (a.text || "") === (b.text || "");
const GUESSED_CHECKOUT = /\/checkout\/?(\?.*)?$/i;
const looksNotFound = (title, url) => /page not found|404|not found|can.?t be found|doesn.?t exist/i.test(title || "") || /\/(404|not-?found)\b/i.test(url || "");
async function runCheckout(auto = false) {
  if (auto !== true) coAuto = 0;   // a tap from the buyer starts the count over
  const run = ++coRun;
  const t = await activeTab();
  if (!t?.id || !/^https?:/.test(t.url || "")) { say("Open the vendor's cart or checkout page first.", "warn"); coInChat(); coLog("Claude: I can't see the vendor's page. Click the vendor's cart or checkout tab, then send your reply again.", true); coHandBack("I can't see the store page. Open it, then tap Keep going."); return; }   // Tyler/Claude 12/17 (fix-it #33): was a silent stop
  coInChat();
  $("coStart").disabled = true; show("coAgain", false); show("coDone", false); show("coReady", false); show("coBox"); show("coStop"); $("coStop").textContent = "Pause";
  const spin = el("span", { className: "spin" });
  $("coStatus").replaceChildren(spin, "Working through checkout…");
  coLive = run;
  const history = [];
  // Tyler/fixer 12/17 (fix-it #31, PO-100097): picking a person (Chris Mathis, no Hafele address) turned checkout red and stuck.
  // The person is only who asked for it / who gets alerted. Ship-to is always Reid's address unless the buyer says otherwise.
  history.push({ step: 0, note: "RULES: The person chosen on the PO (" + (current?.requester || "nobody") + ") is only who asked for the order and who gets the confirmation email. NEVER use them to pick or change the ship-to address, and NEVER stop or fail because they have no saved address at this vendor. Ship to the Reid company address (212 N Ann Arbor Ave, Oklahoma City, OK) unless the buyer picked a different address. If an address form is required, type the Reid address in." });
  let stuckOnce = false, slowWaits = 0, robotChecked = false;
  let lastGood = null, backTries = 0, clickedLast = false;   // fix-it #25-27: last working page, and whether the last step clicked a button
  for (let step = 1; step <= 60; step++) {   // Tyler/Claude 12/17: 60 steps (was 30) so it keeps going without asking
    if (run !== coRun) return;
    while (coSaid.length) history.push({ buyer_says: coSaid.shift() });
    let snap;
    try { [{ result: snap }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutSnapshotInTab }); }
    catch { coHandBack("Can't read this page. Open the store's cart or checkout tab, then tap Keep going."); return; }
    // Tyler/Claude 12/29 (fix-it #64): Amazon's address picker says "Loading your address information..." for a few seconds.
    // Wait (up to ~10s) for the list to finish and re-read, so a step isn't spent on a half-loaded page.
    // Tyler/Claude 12/30 (#35 #37 #47): the same for any section that still says "Loading…" or is marked busy.
    const half = (x) => x?.busy === true || /\bloading\b[^.\n]{0,60}(\.{3}|…)/i.test(x?.text || "") || /loading your address information/i.test(x?.text || "");
    for (let w = 0; w < 10 && half(snap); w++) {
      await sleep(1000);
      if (run !== coRun) return;
      try { [{ result: snap }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutSnapshotInTab }); } catch { break; }
    }
    // Tyler/Claude 12/17 (fix-it #26/#27): a "not found" page: go back to the last working page on its own (max 2 times), never a dead end.
    if (looksNotFound(snap.title, snap.url)) {
      if (lastGood && lastGood !== snap.url && backTries < 2) {
        backTries++; coLog("That page wasn't found. Going back to the last page that worked.");
        history.push({ step, url: snap.url, note: "That page was NOT FOUND (404). The add-on went back to " + lastGood + ". Do not open that address again; use the page's own buttons." });
        try { await chrome.tabs.update(t.id, { url: lastGood }); } catch {}
        await waitForTab(t.id, 9000); clickedLast = false; continue;
      }
    } else if (snap.url) lastGood = snap.url;
    // Already on the order confirmation (the order went through, maybe on another site than the PO's): catch it.
    if ((looksLikeConfirmation(snap.url || t.url || "", snap.title || "") || await saysConfirmed(t.id)) && await captureOrder(t.id, { fromCheckout: true })) return;
    let r;
    // Tyler/Claude 12/17 (fix-it #22, PO-100096): "Why did Claude stop? I did not get to check out." A hiccup in Claude's service
    // ended checkout on the first try. Try the step up to 3 times before stopping, and say what to do when it does.
    let svcErr = null;
    for (let tryN = 0; tryN < 3; tryN++) {
      try { r = await service({ action: "checkout_step", po_id: current.po_id, page: snap, history }); svcErr = null; break; }
      catch (e) { svcErr = e; if (run !== coRun) return; await sleep(2500); if (run !== coRun) return; }
    }
    // Tyler/Claude 12/17 (fix-it #23, PO-100096): after the 3 tries the buyer tapped again and had "no way to continue". Put a visible
    // Keep going button up (not just "type to Claude") and say plainly they can also finish by hand on the page.
    if (svcErr) { coHeal("Claude's service didn't answer: " + svcErr.message, history); coHandBack(`Claude couldn't answer (${svcErr.message}). Tap Keep going to try again, or finish checkout by hand on the page.`); return; }
    if (run !== coRun) return;
    // Tyler 12/17: "know what I'm trying to do, help me do it, fix it." Claude fixes the PO itself, looks at other
    // pages of the site, and asks only real decisions (tap answers).
    if (r.po_fixed) {
      if (r.po_fixed.error) { coLog("Couldn't update the PO: " + r.po_fixed.error, true); history.push({ step, note: "PO update failed: " + r.po_fixed.error }); }
      else {
        const fresh = r.po_fixed.lines.map((l) => ({ ...l, unit: l.unit || "each" }));
        lines = fresh; renderPoLines(fresh);
        current = { ...current, total: Number(r.po_fixed.subtotal || 0) + Number(r.po_fixed.tax || 0) + Number(r.po_fixed.shipping || 0) };
        await store.set("currentPO", current);
        const open = (await store.get("openPOs")) || {}; if (open[current.po_id]) { open[current.po_id] = current; await store.set("openPOs", open); }
        renderIssued();
        coLog(`✓ PO updated: ${r.po_fixed.why || "now matches the order"} (${money(r.po_fixed.subtotal)})`);
        history.push({ step, note: `You updated the PO: ${r.po_fixed.why}. It now has ${fresh.length} lines, items ${r.po_fixed.subtotal}.` });
      }
    }
    if (r.state === "ask") {
      if (r.actions?.length) { try { await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutActInTab, args: [r.actions] }); } catch {} }
      coRun++;
      coLog(r.say || "Your call:", true);
      const box = el("li", { className: "you" });
      for (const c of (r.choices?.length ? r.choices : ["Keep going"])) {
        const b = el("button", { textContent: c, className: "chip" });
        b.onclick = () => { box.querySelectorAll("button").forEach((x) => (x.disabled = true)); coLog(c, true); coSaid.push(c); runCheckout(true); };
        box.append(b, " ");
      }
      $("coLog").append(box); box.scrollIntoView({ block: "nearest" });
      $("coStatus").textContent = "Your call: tap an answer, or type to Claude.";
      $("coStart").disabled = false; show("coStop", false);
      return;
    }
    // fix-it #26/#27: ignore a guessed /checkout address after the proceed button was clicked (or on Richelieu); wait for its own navigation.
    if (r.go_url && GUESSED_CHECKOUT.test(r.go_url) && (clickedLast || /richelieu\./i.test(r.go_url) || /richelieu\./i.test(snap.url || ""))) {
      history.push({ step, url: snap.url, note: "The add-on did NOT open " + r.go_url + " (a guessed checkout address). Use the page's own Proceed to checkout button and wait for it." });
      r = { ...r, go_url: null };
      if (!r.actions?.length) { clickedLast = false; await waitForTab(t.id, 4000); continue; }
    }
    if (r.go_url && r.state === "working" && !r.actions?.length) {
      if (r.say) coLog(r.say);
      history.push({ step, url: snap.url, note: "Opened " + r.go_url });
      try { await chrome.tabs.update(t.id, { url: r.go_url }); } catch {}
      await waitForTab(t.id, 9000);
      continue;
    }
    // Older answer shape: the cart and PO differ. Read the cart into the PO and keep going.
    if (r.state === "your_turn" && r.need === "cart") {
      coLog((r.say || "The cart doesn't match the PO.").replace(/\s*Fix the cart.*$/i, ""));
      if (coAuto >= 2) { coHandBack("The cart and PO still don't match after two reads. Check the cart, then tap Keep going."); return; }
      coAuto++;
      coLog("Reading the whole cart into the PO…");
      await rereadCart();
      return;
    }
    if (r.say && !(r.need === "robot" && !robotChecked)) coLog(r.say, r.state === "your_turn");   // a robot ask is shown only once checked
    if (r.state === "ready") { coReady(r, t.id); return; }
    if (r.state === "your_turn" && r.need === "robot" && !robotChecked) {
      robotChecked = true;
      let shown = true;
      try { [{ result: shown }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: robotShownInTab }); } catch { shown = true; }
      if (!shown) {   // nothing on the page: tell Claude and keep going (once), instead of stopping the buyer
        coLog("No robot check on this page after all. Carrying on.");
        history.push({ step, url: snap.url, note: "The add-on checked: NO robot check / captcha is visible on this page. Do not ask for one; carry on with the checkout." });
        await waitForTab(t.id, 1500);
        continue;
      }
      if (r.say) coLog(r.say, true);
    }
    if (r.state === "your_turn") {
      coStop((NEED_SAY[r.need] || "Your turn: do that on the page.").replace(/,? then press Keep going\.?/i, ".") + " Claude carries on by itself when you're done.");
      show("coDone"); $("coDone").textContent = "Done - keep going";   // Tyler 12/17: a button to unstick it, never type to go on
      coWatch(t.id);
      return;
    }
    if (r.state === "stuck" && /confirmation|order (was |has been )?placed|thank you for your order/i.test(r.say || "") && await captureOrder(t.id, { fromCheckout: true })) return;
    if (r.state === "working" && !r.actions?.length && r.po_fixed && !r.po_fixed.error) { await waitForTab(t.id, 800); continue; }   // PO fixed this step: look again
    if ((r.state === "stuck" || !r.actions?.length) && !stuckOnce) { stuckOnce = true; await waitForTab(t.id, 3000); continue; }   // one more look before giving up
    // Tyler/fixer 12/17: "waiting for the page to finish loading" is not a dead end. Give a slow page up to 4 more looks (8s each) before stopping.
    if ((r.state === "stuck" || !r.actions?.length) && /\b(wait|waiting|loading|spinner)\b/i.test(r.say || "") && ++slowWaits <= 4) {
      history.push({ step, url: snap.url, note: "Page still loading. The add-on waited 8 seconds. Look again." });
      await waitForTab(t.id, 8000); continue;
    }
    if (r.state === "stuck" || !r.actions?.length) { coHeal("Claude got stuck: " + (r.say || "no next step"), history); coHandBack(r.say ? "Stopped. Tap Keep going to try again, or do it yourself on the page and tap “I did it myself”." : "Not sure what to do here. Tap Keep going to try again, or do it yourself on the page and tap “I did it myself”."); return; }
    stuckOnce = false;
    let done = [];
    try { [{ result: done }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutActInTab, args: [r.actions] }); }
    catch { done = []; }
    history.push({ step, url: snap.url, did: r.actions.map((a, i) => ({ ...a, ok: done?.[i]?.ok, why: done?.[i]?.why, ...(done?.[i]?.picked ? { picked: done[i].picked, shows: done[i].shows } : {}) })) });
    if (r.go_url) { await waitForTab(t.id, 1500); try { await chrome.tabs.update(t.id, { url: r.go_url }); } catch {} history.push({ step, note: "Opened " + r.go_url }); await waitForTab(t.id, 9000); continue; }
    if (done?.some((d) => d.why?.startsWith("final"))) { coReady(r, t.id); return; }
    const clicked = r.actions.some((a) => a.do === "click");
    await waitForTab(t.id, clicked ? 9000 : 1500);
    clickedLast = clicked;
    // fix-it #25: a click that returns the SAME page may just be a slow load. Wait and look again once before Claude sees it.
    if (clicked) { let u2 = ""; try { u2 = (await chrome.tabs.get(t.id)).url || ""; } catch {} if (u2 && u2 === snap.url) { await sleep(3000);
      // Tyler/Claude 12/30 (#28 #80 #81 #82 #90 #91): Richelieu's "Proceed to checkout" said OK but nothing moved. If the page is exactly
      // the same, click it once more the way a real mouse does (add-on 1.0.3+). The add-on still refuses the final buy button.
      const last = r.actions.filter((a) => a.do === "click").pop(), it = (snap.items || []).find((x) => x.n === last?.n);
      if (run === coRun && it && snap.can?.includes("hard") && /check ?out|proceed|continue|next/i.test(it.label || "")) {
        let s2 = null; try { [{ result: s2 }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutSnapshotInTab }); } catch {}
        const again = samePage(snap, s2) ? (s2.items || []).find((x) => x.label === it.label && x.kind === it.kind) : null;
        if (again && run === coRun) {
          let d2 = []; try { [{ result: d2 }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: checkoutActInTab, args: [[{ n: again.n, do: "click", value: "", hard: true }]] }); } catch {}
          history.push({ step, url: snap.url, note: `The first click on "${it.label}" changed nothing, so the add-on clicked it again like a real mouse (${d2?.[0]?.ok ? "ok" : d2?.[0]?.why || "the page moved"}).` });
          await waitForTab(t.id, 9000);
        }
      } } }
  }
  coHeal("ran out of steps (60) without reaching the review page", history);
  coHandBack("That took a lot of steps. Tap Keep going to continue, or finish by hand on the page and tap “I did it myself”.");
}
async function coReady(r, tabId) {
  coRun++;
  show("coStop", false);   // nothing to pause on the review: the next tap is Place order
  $("coStart").disabled = false; show("coAgain", false);
  $("coStatus").textContent = "Ready for you.";
  const want = Number(current.total) || 0;
  const seen = Number(r.review?.total);
  // The PO is items only. Shipping and tax on the page are expected (Tyler 12/7: a shipping charge blocked Place order),
  // so compare the ITEMS: the page's items subtotal, or its total minus shipping and tax.
  // Red only when the items cost more than the PO. Cheaper (a coupon) is good news, not a problem (Tyler 12/7).
  const ship = Number(r.review?.shipping) || 0, taxSeen = Number(r.review?.tax) || 0;
  if (current && r.review) { current.seenShip = ship; current.seenTax = taxSeen; }   // saved with the order if the confirmation leaves them out
  const itemsSeen = Number(r.review?.items_subtotal) > 0 ? Number(r.review.items_subtotal) : seen > 0 ? seen - ship - taxSeen : 0;
  const off = want > 0 && itemsSeen > 0 && itemsSeen - want > Math.max(1, want * 0.02);
  // Tyler/Claude 12/17 (fix-it #16, PO-100094): an item added to the cart midway showed a red mismatch. The cart is the
  // buyer's, so read it into the PO on its own (max 2 tries per tap), then run checkout again, instead of a red dead end.
  if (off && coAuto < 2 && current?.status !== "ordered") {
    coAuto++;
    coLog("The page has more items than the PO. Reading the whole cart into the PO…");
    // Tyler/Claude 12/17 (fix-it #18): if the re-read fails (e.g. not on a cart page), don't return with nothing on screen:
    // fall through and show the summary so there is always a way to go on (tap ↻ Read cart, or Place order after a look).
    if (await rereadCart()) { if (current?.status !== "ordered" && !coWorking()) runCheckout(true); return; }
  }
  // Things Claude lists that are fine: a coupon / discount that lowers the price, or an optional box the page doesn't have.
  const isFine = (t) => (/coupon|discount|promo|saving|you save|lower(s|ed)? (the|it|price)/i.test(t) && !/higher|more than|extra charge|added fee/i.test(t))
    || (/shipping|delivery (fee|charge)|freight|sales tax|\btax\b/i.test(t) && !/item|quantit|qty|backorder|address|wrong|missing|exempt/i.test(t))
    || (/(order )?(notes?|comments?|instructions?) (box|field)/i.test(t) && /\bnot\b|n't|\bno\b|missing|unavailable/i.test(t))
    // Tyler 12/14 (PO-100082): "Items (9) while the PO has 9 units, which matches" showed in red.
    || (/\bmatch(es|ed|ing)?\b|same as the po|as expected/i.test(t) && !/n't match|not match|mismatch|doesn|differ|wrong|missing|instead/i.test(t));
  const allProbs = r.review?.problems || [];
  const probs = allProbs.filter((t) => !isFine(t)), fyi = allProbs.filter(isFine);
  const row = (k, v, bad) => el("div", { className: "row" + (bad ? " bad" : "") }, el("span", { textContent: k }), el("b", { textContent: v || "?" }));
  const saved = want > 0 && itemsSeen > 0 && want - itemsSeen >= 0.5 && fyi.some((t) => /coupon|discount|promo|saving|you save/i.test(t)) ? Math.round((want - itemsSeen) * 100) / 100 : 0;
  $("coSummary").replaceChildren(
    row("Total on page", seen > 0 ? money(seen) : "", off),
    ...(ship > 0 ? [row("Shipping", money(ship))] : []),
    ...(off ? [row("Items on page", money(itemsSeen), true), row("PO items were", money(want), true)] : []),
    ...(saved ? [row("Saved", `${money(saved)} with a coupon. The PO is lowered to match.`)] : []),
    row("Ship to", r.review?.ship_to),
    ...(r.tax_exempt_expected || Number(r.review?.tax) > 0 ? [row("Sales tax",
      r.review?.tax == null ? "" : Number(r.review.tax) > 0 ? `${money(Number(r.review.tax))}${r.tax_exempt_expected ? " charged: should be exempt" : ""}` : "Exempt ($0)",
      r.tax_exempt_expected && Number(r.review?.tax) > 0)] : []),
    row("Payment", (() => {   // the card they picked vs the card on the page: the page wins, no fuss
      const pg = (String(r.review?.payment || "").match(/(\d{4})\D*$/) || [])[1] || "";
      const planned = /^\d{4}$/.test(current.paid_with || "") ? current.paid_with : "";
      return (r.review?.payment || "") + (pg && planned && pg !== planned ? ` (you picked ··${planned}; I'll go with the card on the page)` : "");
    })()),
    row("Delivery", r.review?.delivery),
    row("PO box", r.review?.po_box, r.review?.po_box && !r.review.po_box.includes(current.po_number)),
    ...probs.map((p) => row("Check", p, true)),
    ...fyi.map((p) => row("Note", p)),
    ...(r.review?.terms?.length ? [row("Place order also ticks", r.review.terms.map((x) => x.label).join("; "))] : []));
  coPlaceFor = { tabId, terms: r.review?.terms || [], warn: off || !!probs.length || (r.tax_exempt_expected && Number(r.review?.tax) > 0) };
  if (saved) lowerPoBy(saved);
  // Tyler 12/8: the last step has to jump out. Big green button with the total on it, scrolled into view.
  // Tyler 12/15: the green button itself is drawn by the add-on, under these screens, so no web change can click
  // Place order. This line points at it (and brings it back if the buyer tapped Not yet).
  coPlaceFor.total = seen > 0 ? money(seen) : "";
  $("coPlace").disabled = false; $("coPlace").textContent = "✦ Tap the green Place order button below"; show("coPlace");
  setTimeout(() => $("coPlace").scrollIntoView({ behavior: "smooth", block: "center" }), 50);
  coArmPlace();
  show("coMailRow", !!current.requester);
  if (current.requester) $("coMailText").textContent = `Email ${current.requester} the confirmation after it's ordered`;
  show("coReady");
  if (r.paid_with && current.paid_with_source !== "buyer") current = { ...current, paid_with: r.paid_with, paid_with_source: "checkout" };
  renderPaid();
  chrome.scripting.executeScript({ target: { tabId }, func: markFinalButtonInTab }).catch(() => {});
  if (current.requester) rpc("reid_buy_notify_requester", { p_po: current.po_id, p_ok: $("coMail").checked }).catch(() => {});
}
$("coMail").onchange = () => rpc("reid_buy_notify_requester", { p_po: current.po_id, p_ok: $("coMail").checked }).catch(() => {});
// One tap places the order: the buyer has seen the review card. If something on it is red, it takes a second tap.
let coPlaceFor = null;
// A coupon on the checkout page lowers the PO to what's really paid: one "Discount" line (replaced if read again).
async function lowerPoBy(amount) {
  try {
    if (!lines.length) await loadPoLines();
    const base = clean(lines).filter((l) => !/^Discount:/i.test(l.description));
    const fresh = [...base, { description: "Discount: coupon on the checkout page", vendor_part_number: "", qty: 1, unit: "each", unit_cost: -amount }];
    const r = await rpc("reid_buy_set_lines", { p_po: current.po_id, p: { lines: fresh, job_number: current.job || "", work_order: current.wo || "", ordered: false, reason: `Coupon on the checkout page: -${money(amount)}` } });
    lines = fresh; renderPoLines(fresh);
    current = { ...current, total: Number(r.subtotal || 0) }; await store.set("currentPO", current);
    $("poStatus").textContent = `${current.vendor || ""} · ${money(current.total)} · saved`;
  } catch (e) { say(`Couldn't lower the PO for the coupon: ${e.message}`, "warn"); }
}
$("coPlace").onclick = () => coArmPlace();
async function coArmPlace() {
  const mine = coPlaceFor; if (!mine) return;
  $("coPlace").disabled = true;
  const res = await placeOrder({ tabId: mine.tabId, terms: mine.terms, warn: mine.warn, total: mine.total })
    .catch((e) => ({ clicked: false, why: e.message }));
  if (coPlaceFor !== mine) return;   // checkout moved on or stopped
  if (res?.cancelled) { $("coPlace").disabled = false; $("coPlace").textContent = "✦ Show the Place order button again"; return; }
  // Which card paid (last 4 only): the add-on read it from the page right before the click.
  // The review showed this card and the buyer tapped Place order: that's their confirmation, no extra question.
  const c = res?.card;
  const l4 = c?.last4 || (/^\d{4}$/.test(current.paid_with || "") || current.paid_with === "account" ? current.paid_with : "");
  if (res?.clicked && l4 && (l4 !== current.paid_with || current.paid_with_source !== "buyer")) {
    const was = current.paid_with;
    const r = await rpc("reid_buy_set_payment", { p_po: current.po_id, p_paid: l4, p_source: "buyer" }).catch(() => null);
    if (r?.paid_with) {
      current = { ...current, paid_with: r.paid_with, paid_with_source: "buyer" }; await store.set("currentPO", current); renderPaid();
      if (was && was !== r.paid_with) coLog(`The page is paying with ${cardName(r.paid_with)}, not ${cardName(was)}. The PO now says ${cardName(r.paid_with)}.`);
    }
  }
  if (!res?.clicked) { $("coPlace").disabled = false; $("coPlace").textContent = "✦ Show the Place order button again"; coLog(res?.why || "Didn't place it.", true); return; }
  const placedTab = mine.tabId;
  coPlaceFor = null; show("coPlace", false);
  coLog(`Clicked “${res.label}”${res.ticked?.length ? ` and ticked: ${res.ticked.join("; ")}` : ""}. Waiting for the confirmation page…`);
  $("coStatus").textContent = "Order placed. Catching the confirmation…";
  watchForConfirmation(placedTab);
}
// Tyler 12/7: after Place order the panel waits for the confirmation page itself (the background only knows the PO's
// own site), reads it, and says plainly that it's purchased.
async function watchForConfirmation(tabId) {
  const po = current?.po_id;
  for (let i = 0; i < 25; i++) {
    await waitForTab(tabId, 3000); await sleep(1200);
    if (!current || current.po_id !== po || current.status === "ordered") return;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    if ((looksLikeConfirmation(tab.url || "", tab.title || "") || await saysConfirmed(tabId)) && await captureOrder(tabId, { fromCheckout: true, quiet: true })) return;
  }
  if (current?.po_id === po && current.status !== "ordered")
    coLog("No confirmation page yet. When it shows up I'll catch it, or tap “Or read the page I'm on as the confirmation”.", true);
}
// Read the confirmation page into the PO. fromCheckout: Claude drove this checkout for this PO, so a different
// site than the PO's is fine (the vendor follows where it was really bought).
let capturing = false;
async function captureOrder(tabId, { fromCheckout = false, quiet = false } = {}) {
  if (capturing || !current?.po_id) return false;
  if (current.status === "ordered") return true;
  capturing = true;
  try {
    let p;
    try { p = await readTab(tabId); } catch (_) { const t = await chrome.tabs.get(tabId); p = { url: t.url, title: t.title, text: "" }; }
    if (!quiet) say("Claude is reading the confirmation page…");
    const r = await service({ action: "confirm", po_id: current.po_id, from_checkout: fromCheckout, seen_shipping: current.seenShip ?? null, seen_tax: current.seenTax ?? null, ...p });
    if (!r.ordered) {
      if (!quiet) say(r.why || "That page doesn't look like an order confirmation. Say or type what you ordered instead.", "warn");
      return false;
    }
    await markOrdered(r.found?.vendor_order_numbers?.join(" / ") || "", r);
    return true;
  } catch (e) { if (!quiet) say(e.message, "bad"); return false; }
  finally { capturing = false; }
}
$("coStart").onclick = runCheckout;

// ---------------- "I already checked out" (Tyler 12/31) ----------------
// The buyer finished on the store page themselves. One tap marks the PO ordered with the items it already has; nothing is
// typed again. If the thank-you page is still open it's read first. The order number, date, photos and part numbers are
// then looked up from the store's order list and the emails, after the panel has moved on.
const saysBought = (t) => {
  const s = t.trim().toLowerCase();
  if (s.length > 200 || /\?\s*$/.test(s) || /\b(not|never|haven't|havent|didn't|didnt|can't|cant|couldn't|couldnt|won't|wont|if|when|before|until|want|wanna|going to|gonna|let me|i'll|will|please|can you|could you)\b/.test(s)) return false;
  return /\b(already|just|went ahead and|finally)\s+(checked|ordered|bought|purchased|placed|paid)\b/.test(s)
    || /\b(i|we)('ve| have)?\s+(checked (it |this |that )?out|placed (it|the|my|this|that)\b|(ordered|bought|purchased|finished) (it|this|that|them)\b)/.test(s)
    || /\b(checked (it )?out|ordered|bought|purchased|did|finished) .{0,20}\b(myself|by hand)\b/.test(s)
    || /\b(it'?s|it is|it was|its been|it's been|order'?s|order is|order was|order has been|that'?s) (already )?(ordered|bought|purchased|placed)\b/.test(s);
};
let buying = false;
async function boughtIt() {
  if (buying || !current?.po_id || current.status === "ordered") return;
  buying = true;
  const id = current.po_id, po = { ...current }, btns = [$("boughtIt"), $("coBought")];
  btns.forEach((b) => { b.disabled = true; b.textContent = "Saving…"; });
  try {
    if (coWorking() || coPlaceFor) coStop("You checked out. Saving it…");
    if (po.status !== "approved" && po.status !== "cancelled") { say("This PO is still waiting for approval.", "warn"); return; }
    let done = false;
    const t = await activeTab().catch(() => null);
    if (t?.id && po.status === "approved" && (looksLikeConfirmation(t.url || "", t.title || "") || await saysConfirmed(t.id)))
      done = await Promise.race([captureOrder(t.id, { quiet: true }), sleep(25000).then(() => false)]);
    if (current?.po_id !== id) return;
    if (!done && current.status !== "ordered") {
      const r = await rpc("reid_buy_bought_it", { p_po: id });
      if (current?.po_id !== id) return;
      await markOrdered(r.vendor_order_number || "", { byHand: true });
    }
    fillAfterBought(po);
  } catch (e) { say(`Couldn't save it: ${e.message}. Tap “I already checked out” again.`, "bad"); if (current?.po_id === id) show("coBought"); }
  finally { buying = false; btns.forEach((b) => { b.disabled = false; b.textContent = "✓ I already checked out"; }); }
}
$("boughtIt").onclick = boughtIt;
$("coBought").onclick = boughtIt;
// Runs on its own: the panel may already be on the next purchase.
async function fillAfterBought(po) {
  let got = [];
  try {
    const have = await select(`purchase_orders?id=eq.${po.po_id}&select=vendor_order_number,vendor_id,site_domain`).catch(() => null);
    const row = have?.[0] || {};
    if (!row.vendor_order_number && (row.site_domain || po.domain)) {
      const s = await select(`vendor_sites?domain=eq.${encodeURIComponent(row.site_domain || po.domain)}&select=orders_url`).catch(() => null);
      if (/^https:\/\//.test(s?.[0]?.orders_url || "")) {
        const page = await readInBackground(s[0].orders_url).catch(() => null);
        if (page?.text) { const r = await service({ action: "find_order", po_id: po.po_id, ...page }).catch(() => null); got = r?.filled || []; }
      }
    }
    const r = await poFill({ action: "check", po: po.po_number }).catch(() => null);
    for (const x of r?.results || []) got.push(...(x.filled || []));
  } catch (_) {}
  if (got.length) say(`${po.po_number}: filled in ${[...new Set(got)].join(", ")}.`, "ok");
  loadRecent();
}

// ---------------- Ready to purchase: one question at a time ----------------
// 1 tax-exempt on this site  2 who's it for  3 what's it for (job + WO / shop supplies / machine / office)
// 4 used up or shelved (shop supplies)  5 which machine  6 kanban cards  7 how fast  8 review + Get PO
// 9 (Tyler 12/5) Ready to purchase is its own last question, after the PO number is handed out.
let taxOn = false, wz = null;
async function loadTaxOn() {
  const rows = await select("app_settings?key=eq.purchasing.tax_exempt&select=value").catch(() => []);
  taxOn = !!rows?.[0]?.value?.number;
}
const WZ = {
  // Phone / in-store orders only (Tyler 12/14): same cards, two questions first since there's no cart to read.
  qvendor: { q: () => "Who are you ordering from?", help: "The store or vendor you called or are standing in.", skip: () => !wz.quick },
  qwhat: { q: () => "What are you ordering?", help: "A few words is fine. You'll put in the exact items after you get the PO number.", skip: () => !wz.quick },
  stock: { q: () => "Reid already has some of these", help: "Order them anyway, or stop and take them out of the cart?", skip: () => !wz.stock?.length },
  tax: { q: () => `Is Reid set up as tax-exempt on ${site?.vendor || site?.domain || "this site"}?`,
         help: "Most sites need it on our account once. After that there's no sales tax.",
         skip: () => wz.quick || !taxOn || !site?.domain || site.tax_status === "exempt" || site.tax_status === "pending" || site.tax_status === "no_option" },
  // Tyler 12/7: what Claude can work out itself, it fills in; the buyer confirms it on the review (Change to fix).
  // Tyler 12/8: every question that matters is asked, one tap each, with Claude's pick marked Recommended.
  who: { q: () => "Who is this for?", help: "They get the confirmation email once it's ordered." },
  for: { q: () => wz.codeQ?.question || "What's it for?", help: "" },
  detail: { q: () => `${CATS[wz.cat]?.title || "This"}: what's it for?`, help: "A few words for the PO, so the books show what it was. Optional.",
            skip: () => wz.coded || !CATS[wz.cat]?.detail || !!wz.forNote },
  use: { q: () => "Used up, or kept on the shelf?", help: "Shop supplies only.", skip: () => purpose() !== "stock" || (!!wz.cat && wz.cat !== "supplies") },
  machine: { q: () => wz.machineKind === "install" ? "Which machine is being installed?" : "Which machine is it for?", help: "Goes to shop overhead (P-26-1507).", skip: () => purpose() !== "repair" },
  kanban: { q: () => "Make kanban cards so these get reordered?", help: "Tap the items we keep in stock. Skip if none.", skip: () => !clean(lines).length },
  ship: { q: () => wz?.quick ? "Picking it up, or are they delivering it?" : "How fast does it need to get here?",
    help: () => wz?.quick ? "Goes on the PO so receiving knows what to expect." : "Claude picks this at checkout." },
  card: { q: () => "Which card will you pay with?", help: "I check the card on the checkout page too. If you end up using a different one, I go with what the page shows." },
  review: { q: () => "Here's what I worked out. Look right?", help: "Tap Change on anything that's off." },
  buy: { q: () => `${wz.poNumber || "Your PO"} is ready. Ready to purchase?`, help: "Claude fills in checkout; you tap Place order at the end.", skip: () => !wz.poNumber || wz.quick },
};
// Tyler 12/7: Claude's "20 questions" for the books first, then the rest, straight through to Get PO.
const WZ_ORDER = ["qvendor", "qwhat", "for", "detail", "use", "machine", "stock", "tax", "who", "ship", "card", "review", "buy"];   // no kanban question (Tyler 12/7)
async function openWiz() {
  for (let i = 0; i < 40 && addingVendor && !site?.vendor_id; i++) await sleep(500);
  if (!site?.vendor_id) { say("Pick the vendor first.", "warn"); show("vendorPick"); $("vendorSearch").focus(); return; }
  if (!clean(lines).length) { say("Read the cart first (or add an item by hand).", "warn"); return; }
  if (!requester) { requester = { name: "Nobody, it's mine", mine: true }; renderReq(); }   // the buyer, unless the review says otherwise
  wz = { i: -1, trail: [], poNumber: "", ship: wz?.ship || "standard", ask: {}, stockUse: wz?.stockUse || "", machineKind: wz?.machineKind || "repair", cat: purpose() ? (wz?.cat || "") : "", leftCart: false, cartTab: null };
  activeTab().then((t) => { if (wz) wz.cartTab = t?.id; });
  const good = clean(lines);
  $("getPo").disabled = true;
  wz.stock = cartStock ?? await rpc("reid_buy_stock_check", { p_lines: good.map((l) => ({ description: l.description, vendor_part_number: l.vendor_part_number || "" })) }).catch(() => []);
  wz.stockLines = good;
  wz.codeAnswers = []; wz.codeQ = null; wz.coded = false; wz.manualFor = false;
  wz.codeFirst = codeAsk(good).catch(() => null);
  guessCard();
  if (!jobsCache.length) loadJobs();   // Claude's first question is ready by the time it's needed
  for (let i = 0; i < 12 && cartHist === null; i++) await sleep(500);
  $("getPo").disabled = false;
  coHome(); $("chatLog").replaceChildren();
  show("wiz"); document.body.classList.add("chatting");
  wzNext();
  chatIntro(good);   // under the question card's buttons
}
// Phone or in-store order (Tyler 12/14): the same question cards, starting with the vendor and what it is.
// Get PO hands out the number to give the vendor; the exact items get typed or said after.
async function openQuickWiz() {
  loadCatalog().catch(() => {});
  if (!requester) { requester = { name: "Nobody, it's mine", mine: true }; renderReq(); }
  wz = { i: -1, trail: [], poNumber: "", ship: "standard", ask: {}, stockUse: "", machineKind: "repair", cat: "", leftCart: false, cartTab: null,
    quick: true, what: "", stock: [], stockLines: [], codeAnswers: [], codeQ: null, coded: false, manualFor: true, codeFirst: null };
  ["job", "stock", "office", "repair", "tech", "tools"].forEach((v) => { const r = document.querySelector(`input[name=purpose][value=${v}]`); if (r) r.checked = false; });
  pick = { job: null, wo: null, later: false }; $("repairFor").value = ""; $("notes").value = ""; renderFor();
  if (!jobsCache.length) loadJobs();
  coHome(); $("chatLog").replaceChildren();
  show("wiz"); document.body.classList.add("chatting");
  wzNext();
  chatBubble("claude", el("div", { textContent: "Phone or in-store order. A few questions, then you get the PO number to give the vendor. Tap an answer or type." }));
}
// Which card to recommend (Tyler 12/8): a vendor that bills us (QuickBooks terms like Net 30) = on account.
// Having an account isn't enough: Mockett and the like make us pay up front, and they have no terms. Otherwise the
// card last used at this vendor, else the buyer's last card.
function guessCard() {
  if (!site?.vendor_id || !wz) return;
  wz.cardGuess = ""; wz.cardWhy = "";
  (async () => {
    const v = (await select(`vendors?id=eq.${site.vendor_id}&select=terms`).catch(() => []))?.[0];
    const terms = String(v?.terms || "");
    if (/\bnet\s*\d+|\d+%\s*\d+/i.test(terms) && !/pre ?pay|credit card|\bcod\b|due on receipt|deposit/i.test(terms)) {
      if (wz) { wz.cardGuess = "account"; wz.cardWhy = `${site.vendor || "This vendor"} bills us (${terms})`; }
      return;
    }
    const q = (f) => select(`purchase_orders?${f}&paid_with=not.is.null&status=in.(ordered,partially_received,received)&order=ordered_at.desc&limit=1&select=paid_with`).catch(() => []);
    const hit = (await q(`vendor_id=eq.${site.vendor_id}`))?.[0] || (await q(`buyer_id=eq.${me.person_id}`))?.[0];
    if (wz && hit?.paid_with) { wz.cardGuess = hit.paid_with; wz.cardWhy = (await q(`vendor_id=eq.${site.vendor_id}`))?.[0] ? "Used last time here" : "Your last card"; }
    if (wz && !wz.cardWhy) wz.cardWhy = terms ? `No charge account here (${terms})` : "";
  })();
}
// ---- chat helpers ----
function chatBubble(who, ...kids) {
  const b = el("div", { className: "bub " + who }, ...kids.filter(Boolean));
  // While the question card is up, side talk (notes, typed questions and Claude's answers) goes under its
  // buttons, so the buttons never move.
  const aside = chatLive()?.classList.contains("qmode") ? document.getElementById("wizAside") : null;
  if (aside) { aside.append(b); return b; }
  $("chatLog").append(b);
  chatKeepLiveLast();
  return b;
}
// The question card fills the chat area and sits at its top, so every question's buttons start in the same spot.
function wizFit() {
  const live = chatLive(); if (!live?.classList.contains("qmode")) return;
  live.style.minHeight = Math.max(260, $("chatLog").clientHeight - 16) + "px";
  chatStick = true; chatToBottom();
}
// Tyler/Claude 12/17: run on the next frame so the browser doesn't log "ResizeObserver loop completed with undelivered notifications".
const roLater = (fn) => { let q = 0; return () => { if (!q) q = requestAnimationFrame(() => { q = 0; fn(); }); }; };
new ResizeObserver(roLater(() => wizFit())).observe($("chatLog"));
// Leaving question mode: the side talk goes back into the chat as normal bubbles.
function wizUnpin(live) {
  if (!live?.classList.contains("qmode")) return;
  const aside = live.querySelector("#wizAside");
  if (aside) { live.after(...aside.children); aside.remove(); }
  live.querySelector("#wizHelp")?.remove();
  live.classList.remove("qmode"); live.style.minHeight = "";
}
// Stay pinned to the bottom (newest message right above the typing box) unless the buyer scrolled up to read.
// With the question card up, pin its top instead.
let chatStick = true;
const chatToBottom = () => {
  const log = $("chatLog"), live = chatLive();
  if (live?.classList.contains("qmode")) { log.scrollTop += live.getBoundingClientRect().top - log.getBoundingClientRect().top - 6; return; }
  log.scrollTop = log.scrollHeight;
};
$("chatLog").addEventListener("scroll", () => {
  const log = $("chatLog"), live = chatLive();
  chatStick = live?.classList.contains("qmode") ? Math.abs(live.getBoundingClientRect().top - log.getBoundingClientRect().top) < 60
    : log.scrollHeight - log.scrollTop - log.clientHeight < 60;
});
new MutationObserver(() => { if (chatStick) chatToBottom(); }).observe($("chatLog"), { childList: true, subtree: true, characterData: true });
new ResizeObserver(roLater(() => { if (chatStick) chatToBottom(); })).observe($("chatLog"));
const chatLive = () => document.getElementById("wizLive");
// Keep the open question at the bottom after Claude answers something else.
// The open question always sits last, right above the typing box, until it's answered.
function chatKeepLiveLast() {
  const live = chatLive(), log = $("chatLog");
  if (live && log.lastElementChild !== live) log.append(live);
  chatStick = true; chatToBottom();
}
function chatIntro(good) {
  const tot = good.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0);
  const notes = [];
  (cartHist || []).forEach((h) => {
    const l = good[h.line - 1]; if (!l) return;
    const name = String(l.description).slice(0, 60);
    if (h.status === "new") notes.push(`🆕 "${name}" is new to Reid. We've never bought it. Make sure it's the right thing.`);
    else if (h.status === "similar") { const r = h.rows?.[0]; notes.push(`≈ "${name}" hasn't been bought before. Closest thing Reid bought${r ? `: ${String(r.description).slice(0, 60)}, ${money(r.unit_cost)} at ${r.vendor || "?"}` : ""}. Make sure the difference is on purpose (tap the item above to compare).`); }
    else if (h.status === "same") { const r = h.rows?.[0]; const d = r && Number(r.unit_cost) ? (Number(l.unit_cost) - Number(r.unit_cost)) / Number(r.unit_cost) : 0; if (d >= 0.1) notes.push(`💲 "${name}" costs ${Math.round(d * 100)}% more than last time (${money(r.unit_cost)} at ${r.vendor || "?"}).`); }
  });
  (wz?.stock || cartStock || []).forEach((h) => notes.push(`📦 Already on the shelf: ${Number(h.on_hand).toLocaleString()} of "${h.item}" in ${h.bins.map((b) => b.bin).join(", ")}.`));
  chatBubble("claude",
    el("div", { textContent: `I read the cart: ${good.length} item${good.length === 1 ? "" : "s"}, ${money(tot)}${site?.vendor ? " from " + site.vendor : ""}.` }),
    notes.length ? el("ul", {}, ...notes.map((n) => el("li", { textContent: n }))) : null,
    el("div", { className: "sub", textContent: "A few questions, then Get PO, and you check out. Tap an answer or type. Ask me anything about this order too." }));
}
// Claude's background cart check (fit, price, rules) shows up in the chat when it's open.
function chatTips(tips) {
  if ($("wiz").hidden || !tips?.length) return;
  const warn = tips.filter((t) => t.level === "warn");
  const use = warn.length ? warn : tips.slice(0, 3);
  chatBubble("claude", el("b", { textContent: warn.length ? "Heads up:" : "FYI:" }), el("ul", {}, ...use.map((t) => el("li", { textContent: (t.line ? `#${t.line} ` : "") + t.text }))));
  chatKeepLiveLast();
}
// Typed in the chat: an answer to the open question if it matches one, otherwise a question for Claude.
$("chatForm").onsubmit = async (e) => {
  e.preventDefault();
  const text = $("chatText").value.trim();
  if (!text) return;
  $("chatText").value = ""; grow($("chatText"));
  const live = chatLive();
  // Tyler 12/17: "you type to Claude, hit Enter, it doesn't do anything." During checkout (the wizard's last step too)
  // the reply goes to the checkout helper, never to a question card that drops it.
  const inCheckout = current?.po_id && current.mode === "cart" && current.status !== "ordered" && (WZ_ORDER[wz?.i] === "buy" || (!live && screenNow === "issued"));
  if (inCheckout) { coInChat(); $("coSay").value = text; coSend(); return; }
  try { await chatReply(text, live); } catch (err) { chatBubble("you", el("span", { textContent: text })); chatBubble("claude", el("span", { textContent: `That didn't go through (${err.message}). Tap Send again.` })); }
};
async function chatReply(text, live) {
  if (live && wz) {
    const t = text.toLowerCase();
    const opts = [...live.querySelectorAll(".big-opt:not(:disabled)")];
    const hits = opts.filter((b) => { const name = (b.querySelector("b")?.textContent || "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim(); const tw = t.replace(/[^a-z0-9 ]/g, "").trim(); return name && tw && (tw === name || new RegExp(`(^| )${tw}( |$)`).test(name) || (tw.length >= 3 && tw.includes(name))); });
    if (hits.length === 1) { hits[0].click(); return; }
    // Said out loud and misheard (Tyler 12/14): a button whose name sounds like it, if one clearly does.
    if (!hits.length && !wz.onFree && text.split(/\s+/).length <= 4) {
      const w = sayWinner(sayRank(text, opts, (b) => b.querySelector("b")?.textContent || ""));
      if (w) { w.click(); return; }
    }
    const key = WZ_ORDER[wz.i];
    if (wz.onFree && !/\?\s*$/.test(text)) { wz.onFree(text); return; }
    if (key === "who" && text.split(/\s+/).length <= 3 && !/\?$/.test(text)) {
      wz.picked = text;
      requester = { name: text, other: true }; $("reqOther").value = text; renderReq(); wzNext(); return;
    }
    const inp = live.querySelector("input:not([hidden])");
    if (inp && !/\?$/.test(text)) { wz.picked = text; inp.value = text; inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); if (chatLive() === live && inp.isConnected) { inp.focus(); $("wizHelp").textContent = `Put "${text}" in the box. Tap ✓ or Next to go on.`; show("wizHelp"); } return; }
  }
  chatBubble("you", el("span", { textContent: text }));
  await chatAsk(text, live?.querySelector(".wiz-q")?.textContent || "");
}
// "When is it getting here?": Claude reads the vendors' order pages itself first (Tyler 12/7: don't send the buyer to look).
const DELIVERY_Q = /\b(when|where)\b.*\b(here|arriv\w*|deliver\w*|come|coming|ship\w*|show up)\b|\b(tracking|eta|shipped|delivered|status of)\b/i;
async function freshOrders(q, setText) {
  if (!DELIVERY_Q.test(q)) return "";
  setText("Checking the vendors' order pages…");
  const r = await Promise.race([chrome.runtime.sendMessage({ type: "check-orders" }).catch(() => null), sleep(40000).then(() => null)]);
  const c = r?.checked || [];
  return c.length ? `\n(Order pages just checked: ${c.map((x) => `${x.domain} ${x.ok ? "read" : "not read: " + x.why}`).join("; ")}.)` : "";
}
async function chatAsk(q, openQuestion) {
  const research = RESEARCH_WORDS.test(q);
  const b = chatBubble("claude", el("span", { textContent: research ? "Looking it up online… (up to a minute)" : "Thinking…" }));
  try {
    const seen = await freshOrders(q, (t) => b.replaceChildren(el("span", { textContent: t })));
    const r = await service({ action: "ask", question: (openQuestion ? `${q}\n(The buyer is in the middle of this checkout question: "${openQuestion}")` : q) + seen, research, prev: askPrev, vendor_id: site?.vendor_id || null, vendor_name: site?.vendor || "", lines: cartLinesForClaude() });
    askPrev = [...askPrev, { q, a: r.answer || "" }].slice(-2);
    // The chat may change the PO note (and only that), so the review card shows what the chat says (Tyler 12/11).
    if (r.po_note && wz && !wz.poNumber) { setForNote(r.po_note); if (WZ_ORDER[wz.i] === "review") wzRender(); }
    const src = r.sources || [];
    const kids = [el("div", { textContent: r.answer || "No answer." })];
    if (src.length) kids.push(el("ul", { className: "ask-sources" }, ...src.map((s) => el("li", {}, el("a", { href: s.url, target: "_blank", rel: "noopener", textContent: s.title || s.url })))));
    if (r.remember?.text) {
      const rem = r.remember;
      const btn = el("button", { type: "button", className: "chip", textContent: "Save to Reid's notes" });
      btn.onclick = async () => { btn.disabled = true; try { await rpc("reid_buy_add_knowledge", { p_kind: rem.kind, p_text: rem.text }); btn.textContent = "✓ Saved"; } catch (err) { btn.disabled = false; say(err.message, "bad"); } };
      kids.push(el("div", { className: "ask-remember" }, el("span", { textContent: `${rem.kind === "equipment" ? "Equipment" : "Know-how"}: ${rem.text}` }), btn));
    }
    if (!research && !src.length) {
      const more = el("button", { type: "button", className: "chip", textContent: "🔎 Research online" });
      more.onclick = () => { more.disabled = true; chatBubble("you", el("span", { textContent: "Look it up online" })); chatAsk(`Research online: ${q}`, openQuestion); };
      kids.push(el("div", { style: "margin-top:6px" }, more));
    }
    b.replaceChildren(...kids);
  } catch (err) { b.replaceChildren(el("span", { textContent: `Couldn't ask Claude: ${err.message}` })); }
  chatKeepLiveLast();
}
function wzVisible() { return WZ_ORDER.filter((k) => !WZ[k].skip?.()); }
function wzNext() { const order = WZ_ORDER; let i = wz.i; do { i++; } while (i < order.length && WZ[order[i]].skip?.()); if (wz.i >= 0) wz.trail.push(wz.i); wz.i = Math.min(i, order.length - 1); wzRender(); }
function wzBackStep() {
  if (wz.quick && !wz.trail.length && !wz.poNumber) { screen("home"); return; }   // back out of a phone order
  if (!wz.trail.length || wz.poNumber) { closeWiz(); return; } wz.i = wz.trail.pop(); wzRender(); }
// Remember what was tapped so the chat can show it as the buyer's answer.
$("chatLog").addEventListener("click", (e) => {
  const b = e.target.closest(".big-opt");
  if (!b || !b.closest("#wizLive") || !wz) return;
  const title = b.querySelector("b")?.textContent || "";
  wz.picked = /^(next|→)$/i.test(title) ? (b.querySelector("small")?.textContent || "") : title;
}, true);
function closeWiz() {
  $("taskBox").append($("taskOut")); show("taskOut", false); if (tkPending || tkOnDone) tkStop("Stopped.");
  const live = chatLive(); if (live) { wizUnpin(live); live.querySelector("#wizBody")?.remove(); live.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id")); live.removeAttribute("id"); }
  $("wizStep").textContent = "Ask me anything"; show("wizBack", false);
}
$("wizClose").onclick = closeWiz;
$("wizBack").onclick = () => wzBackStep();
const opt = (ico, title, sub, onclick, on = false) => el("button", { type: "button", className: "big-opt" + (on ? " on" : ""), onclick },
  el("span", { className: "ico", textContent: ico }), el("span", {}, el("b", { textContent: title }), sub ? el("small", { textContent: sub }) : null));
// Claude's pick: highlighted and labeled, so confirming it is one tap.
const recOpt = (b) => { b.classList.add("best"); b.append(el("span", { className: "rec", textContent: "Recommended" })); return b; };
// Tyler 12/14: "like you set up for vendors, on pretty much everything": one scroll list for picking anything
// (jobs, work orders, people, machines, parts). Tabs sort it, A-Z gets letter headers, and the search box
// (with its own 🎤) finds plain matches first, then names that sound like what was said.
//   items: array or () => array (null = still loading)   tabs: [{k, label, list(all) => sorted array, letters}]
//   query: () => text, when the search box lives elsewhere (search: false)   rank(q, all): custom search
function scrollPick({ items, nameOf, subOf = () => "", icoOf = () => "•", hayOf, tabs, onPick, isOn = () => false,
  placeholder = "Type or say it", search = true, query, rank, onDraw, max = 250, empty = "Nothing matches that. Check the spelling, or scroll the list." }) {
  let tab = tabs[0].k;
  const inp = search ? el("input", { type: "text", placeholder, autocomplete: "off" }) : null;
  const q = () => (query ? query() : inp?.value || "").trim();
  const tabBar = el("div", { className: "vlist-tabs" }, ...tabs.map((t) => el("button", { type: "button", className: "chip" + (t.k === tab ? " on" : ""), textContent: t.label,
    onclick: () => { tab = t.k; [...tabBar.children].forEach((c, i) => c.classList.toggle("on", tabs[i].k === tab)); if (inp) inp.value = ""; draw(); } })));
  const list = el("div", { className: "vlist" });
  const hay = hayOf || nameOf;
  function draw() {
    const all = typeof items === "function" ? items() : items;
    if (!all) { list.replaceChildren(el("p", { className: "sub", textContent: "Loading…" })); return; }
    onDraw?.(q());
    const t = tabs.find((x) => x.k === tab) || tabs[0];
    const text = q();
    let rows = null, letters = false;
    if (text && rank) { rows = rank(text, all); if (!rows.length) rows = null; }   // custom search found nothing: show the tab
    else if (text) {
      const words = text.toLowerCase().split(/\s+/).filter(Boolean);
      rows = all.filter((x) => { const h = String(hay(x) || "").toLowerCase(); return words.every((w) => h.includes(w)); });
      if (rows.length < 5) for (const r of sayRank(text, all, nameOf)) if (!rows.includes(r.item)) rows.push(r.item);
    }
    if (!rows) { rows = t.list ? t.list(all) : all; letters = !!t.letters; }
    const kids = [], heads = {};
    let L = "";
    rows.slice(0, max).forEach((x, i) => {
      if (letters) { const c = (String(nameOf(x)).trim()[0] || "#").toUpperCase(); const h = /[A-Z]/.test(c) ? c : "#"; if (h !== L) { L = h; kids.push(heads[h] = el("div", { className: "vlist-letter", textContent: h })); } }
      const b = opt(icoOf(x), nameOf(x), subOf(x), () => onPick(x));
      kids.push(isOn(x) || (text && i === 0) ? recOpt(b) : b);
    });
    if (rows.length > max) kids.push(el("p", { className: "sub", textContent: `Showing ${max} of ${rows.length}. Type or say part of it to narrow it down.` }));
    if (!rows.length) kids.push(el("p", { className: "sub", textContent: text && !rank ? empty : (t.empty || "Nothing here.") }));
    list.replaceChildren(...kids); list.scrollTop = 0;
    // Long A-Z lists: a strip of letters to jump with (tap M, go to M).
    const hk = Object.keys(heads);
    jump.replaceChildren(...(letters && rows.length > 40 && hk.length > 3 ? hk.map((h) => el("button", { type: "button", textContent: h, onclick: () => { list.scrollTop = heads[h].offsetTop; } })) : []));
    jump.hidden = !jump.children.length;
  }
  const jump = el("div", { className: "vlist-jump", hidden: true });
  if (inp) { let tm = null; inp.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 150); }); }
  const node = el("div", { className: "spick" }, ...(tabs.length > 1 ? [tabBar] : []), ...(inp ? [inp] : []), jump, list);
  draw();
  return { node, inp, draw, list };
}
const cardName = (v) => v === "account" ? "On account / they bill us"
  : payInfo?.cards?.[v] ? `${String(payInfo.cards[v]).replace(/^\d+\s+/, "")} ··${v}` : `Card ··${v}`;
function wzRender() {
  const key = WZ_ORDER[wz.i], st = WZ[key];
  const vis = wzVisible();
  // Chat: close out the last question (drop its buttons, show the answer), then ask the next one in a new bubble.
  $("taskBox").append($("taskOut")); show("taskOut", false);
  // Tyler 12/8: the questions are one card that stays put. Each answer swaps in the next question in the same
  // spot, so the buttons don't move while you tap through. The review at the end lists every answer to change.
  // The checkout step ("buy") goes back to a normal chat bubble.
  const qmode = key !== "buy";
  const old = chatLive();
  if (old && qmode && old.classList.contains("qmode")) {
    wz.picked = ""; wz.echoed = false; wz.onFree = null; wz.onVoice = null;
    old.querySelector("#wizTaskSlot")?.replaceChildren();
    $("wizBody")?.replaceChildren();
    wizFit();
  } else {
    if (old) {
      const typed = [...old.querySelectorAll("input")].map((x) => x.value.trim()).find(Boolean) || "";
      wizUnpin(old);
      old.querySelector("#wizBody")?.remove(); old.querySelector("#wizTaskSlot")?.remove();
      old.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
      old.removeAttribute("id");
      const said = wz.picked || typed;
      if (said && !wz.echoed) chatBubble("you", el("span", { textContent: said }));
    }
    wz.picked = ""; wz.echoed = false; wz.onFree = null; wz.onVoice = null;
    const card = chatBubble("claude", el("div", { id: "wizQ", className: "wiz-q" }), el("p", { id: "wizHelp", className: "sub" }), el("div", { id: "wizBody" }), el("div", { id: "wizTaskSlot" }), qmode ? el("div", { id: "wizAside", className: "wiz-aside" }) : null);
    card.id = "wizLive";
    if (qmode) { card.classList.add("qmode"); wizFit(); }
  }
  show("wizBack");
  const qs = vis.filter((k) => k !== "review" && k !== "buy");
  // Tyler 12/14 (PO-100082): "Question 1 of 4" but only 3 were asked, because answers skip later questions.
  // Number only the questions actually shown; no total, so it's never wrong.
  if (qs.includes(key)) { wz.shownQs ||= []; if (!wz.shownQs.includes(key)) wz.shownQs.push(key); }
  $("wizStep").textContent = key === "buy" ? "Last step" : key === "review" ? "Check it, then Get PO" : `Question ${(wz.shownQs || []).indexOf(key) + 1}`;
  $("wizQ").textContent = st.q(); const helpTxt = typeof st.help === "function" ? st.help() : st.help; $("wizHelp").textContent = helpTxt || ""; show("wizHelp", !!helpTxt || qmode);
  $("taskBox").append($("taskOut")); show("taskOut", false);
  const body = $("wizBody");
  if (key === "qvendor") {
    const choose = (v) => { site = { domain: "", manual: true, quick: true, vendor_id: v.id, vendor: v.name }; showVendor(); guessCard(); wz.picked = v.name; wzNext(); };
    // Tyler 12/14: scroll through Reid's vendors, most used first or A-Z; type or say a name to narrow it.
    const inp = el("input", { placeholder: "Type or say the vendor's name", autocomplete: "off" });
    const list = el("div", { className: "vlist" });
    const tab = (k, t) => el("button", { type: "button", className: "chip" + (wz.vSort === k ? " on" : ""), textContent: t, onclick: () => { wz.vSort = k; tabs.querySelectorAll(".chip").forEach((c, i) => c.classList.toggle("on", (i === 0) === (k === "used"))); draw(); } });
    wz.vSort ||= "used";
    const tabs = el("div", { className: "vlist-tabs" }, tab("used", "⭐ Most used"), tab("az", "A–Z"));
    let all = null;
    const shown = () => {
      const q = inp.value.trim().toLowerCase();
      // Typed or said: ranked by spelling and by sound, so "rich a loo" finds Richelieu. Busy vendors win ties.
      if (q) return sayRank(q, all, (v) => v.name, (v) => Math.min(v.uses || 0, 40) / 400).map((x) => x.item);
      if (wz.vSort === "az") return all;
      return all.filter((v) => v.supplier).sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name));
    };
    const draw = () => {
      if (!all) { list.replaceChildren(el("p", { className: "sub", textContent: "Loading vendors…" })); return; }
      const vs = shown();
      // Tyler 12/15: a vendor Reid has never used was a dead end. Now it can be used as typed: it goes on Reid's
      // list right away and Tyler gets asked to set it up in QuickBooks and Innergy. The order keeps going.
      const typed = inp.value.trim();
      const addNew = () => typed.length >= 2 ? opt("➕", `Use "${typed}". It's not on the list`, "New vendor: added now, Tyler sets it up in QuickBooks and Innergy", async () => {
        try { const r = await rpc("reid_buy_vendor_add", { p_name: typed }); choose({ id: r.id, name: r.name }); if (r.added) say(`Added ${r.name}. Tyler will set it up in QuickBooks and Innergy.`); }
        catch (e) { say(`Couldn't add it: ${e.message}`, "bad"); }
      }) : null;
      if (!vs.length) { list.replaceChildren(el("p", { className: "sub", textContent: typed.length >= 2 ? "No vendor by that name. Check the spelling, or use it as a new vendor:" : "No vendor by that name. Check the spelling." }), addNew()); return; }
      const kids = [];
      let letter = "";
      vs.forEach((v, i) => {
        if (wz.vSort === "az" && !inp.value.trim()) { const L = (v.name[0] || "#").toUpperCase(); if (L !== letter) { letter = L; kids.push(el("div", { className: "vlist-letter", textContent: L })); } }
        const b = opt("🏬", v.name, "", () => choose(v));
        kids.push(site?.vendor_id === v.id || (i === 0 && inp.value.trim()) ? recOpt(b) : b);
      });
      if (typed.length >= 2 && !vs.some((v) => v.name.toLowerCase() === typed.toLowerCase())) kids.push(addNew());
      list.replaceChildren(...kids); list.scrollTop = 0;
    };
    inp.oninput = draw;
    inp.onkeydown = (e) => { if (e.key === "Enter" && all) { const vs = shown(); if (vs.length) choose(vs[0]); } };
    // Said or typed (Tyler 12/14): the list narrows to the sound-alike matches, best one on top and marked.
    // Nothing is picked until the buyer taps it, so they can see it heard the right vendor.
    const heardIt = (t) => {
      inp.value = t; draw();
      const vs = all ? shown() : [];
      $("wizHelp").textContent = vs.length ? `I heard "${t}". Tap ${vs.length === 1 ? "it" : "the right one"} to go on.` : `I heard "${t}" and don't know that vendor. Try again or scroll the list.`;
      show("wizHelp");
    };
    wz.onFree = heardIt; wz.onVoice = heardIt;
    body.replaceChildren(cardMic(inp, heardIt, { fresh: true }), inp, tabs, list);
    draw();
    rpc("reid_buy_phone_vendors", {}).then((r) => { all = Array.isArray(r) ? r : []; if (chatLive()?.querySelector("#wizBody") === body) { draw(); wizFit(); } })
      .catch((e) => { all = []; list.replaceChildren(el("p", { className: "sub", textContent: `Couldn't load vendors: ${e.message}` })); });
  } else if (key === "qwhat") {
    const inp = el("textarea", { rows: 3, placeholder: "e.g. 2 boxes of Blum hinges, a router bit, glue", value: wz.what || wz.whatDraft || "" });
    // Tyler 12/14: what was said once vanished before Next. Keep a copy of every change, and Next uses it
    // if the box comes up empty. Only Skip saves nothing.
    const keep = () => { if (inp.value.trim()) wz.whatDraft = inp.value.trim(); };
    inp.addEventListener("input", keep);
    const save = (v) => {
      if (v === undefined) v = inp.value.trim() || wz.whatDraft || "";
      if (!v) wz.whatDraft = "";
      wz.what = v; wz.picked = v;
      wz.codeAnswers = []; wz.codeQ = null; wz.coded = false;
      // With a description, Claude books it the same way as a cart; without one, the list of choices.
      wz.manualFor = !v; wz.codeFirst = v ? codeAsk(null).catch(() => null) : null;
      if (v) setNoteLine("Ordered", v);
      wzNext();
    };
    inp.onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } };
    wz.onFree = (t) => save([inp.value.trim(), t].filter(Boolean).join("\n"));
    // Reid's items (kanban, Innergy, past POs): spelling fixed after talking, and items to tap.
    const vendorName = site?.vendor || "";
    const pickHead = el("div", { className: "sub", style: "margin:6px 0 2px" });
    // Tyler 12/14: parts scroll like the vendor list. What was just said finds the item; otherwise tabs:
    // what we've gotten from this vendor, the kanban cards A-Z, or everything A-Z.
    let fromSaid = false;
    const said = () => inp.value.split("\n").pop().trim();
    const sameV = vendorMatcher(vendorName);
    const azSort = (a) => [...a].sort((x, y) => x.n.localeCompare(y.n));
    const ip = scrollPick({ items: () => catalog, search: false, query: said, max: 800,
      nameOf: (it) => it.n, hayOf: (it) => `${it.n} ${it.p || ""} ${it.v || ""}`,
      icoOf: (it) => it.s === "kanban" ? "🏷️" : it.s === "po" ? "🧾" : "📦",
      subOf: (it) => [it.p, it.v && !sameV(it.v) ? it.v : "", it.s === "kanban" ? "kanban card" : it.s === "po" ? "bought before" : ""].filter(Boolean).join(" · "),
      rank: (t) => itemRank(t, vendorName),
      onDraw: (t) => { fromSaid = !!t && itemRank(t, vendorName).length > 0; pickHead.textContent = fromSaid ? "Is it one of these? Tap the exact item:" : "Or scroll and tap it:"; },
      tabs: [
        ...(vendorName ? [{ k: "v", label: `From ${vendorName.split(/\s+/)[0]}`, list: (a) => vendorItems(vendorName), empty: `Nothing from ${vendorName} on file yet. Try the other tabs.` }] : []),
        { k: "kb", label: "Kanban A–Z", letters: true, list: (a) => azSort(a.filter((it) => it.s === "kanban")) },
        { k: "all", label: "Everything A–Z", letters: true, list: (a) => azSort(a) },
      ],
      onPick: (it) => addItem(it) });
    const addItem = (it) => {
      const line = it.n + (it.p && !it.n.includes(it.p) ? ` [${it.p}]` : "");
      const lines = inp.value.trim() ? inp.value.trim().split("\n") : [];
      if (lines.some((x) => x.includes(it.n))) return;
      if (fromSaid && lines.length) {
        const qty = lines.pop().match(/^\s*(\d+(?:\.\d+)?)\s*(?!\s*(?:inch|in\b|mm|cm|ft\b|foot|feet|gal|["'\/-]))(?:x\b|×)?\s*(?=\D)/i);   // "18 inch" is a size, not a count
        lines.push((qty ? `${qty[1]} × ` : "") + line);
      } else lines.push(line);
      inp.value = lines.join("\n") + "\n"; keep();
      inp.focus();
      drawPicks();
    };
    const drawPicks = () => ip.draw();
    let tPick = null;
    inp.addEventListener("input", () => { clearTimeout(tPick); tPick = setTimeout(drawPicks, 250); });
    const heardItems = (t) => {
      // Line by line, so items already picked keep their own lines.
      const fixed = inp.value.split("\n").map((x) => spellFix(x));
      const f = { text: fixed.map((x) => x.text).join("\n"), fixes: fixed.flatMap((x) => x.fixes) };
      inp.value = f.text; keep();
      drawPicks();
      $("wizHelp").textContent = (f.fixes.length ? `Spelling fixed: ${f.fixes.join(", ")}. ` : "") + "Check it, tap an item below if it's there, then tap Next.";
      show("wizHelp");
    };
    // Spoken (card mic or chat mic): the words go in the box to check; Next moves on.
    wz.onVoice = (t) => { if (!inp.value.includes(t)) inp.value = [inp.value.trim(), t].filter(Boolean).join(" "); heardItems(t); };
    loadCatalog().then(() => { if (chatLive()?.querySelector("#wizBody") === body) { drawPicks(); wizFit(); } }).catch((e) => { pickHead.textContent = `Couldn't load the item list: ${e.message}`; });
    drawPicks();
    body.replaceChildren(cardMic(inp, heardItems, { quietMs: 3500, maxMs: 30000 }), inp, pickHead, ip.node, el("div", { style: "height:8px" }),
      opt("→", "Next", "", () => save()),
      opt("⏭️", "Skip", "I'll put the items in after", () => save("")));
    setTimeout(() => inp.focus(), 50);
  } else if (key === "stock") {
    const n = (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });
    body.replaceChildren(
      ...wz.stock.map((h) => {
        const l = wz.stockLines[h.line - 1] || {};
        return el("div", { className: "wiz-line" }, el("span", {},
          el("b", { textContent: `${l.qty ?? ""} × ${String(l.description || "").slice(0, 70)}` }),
          el("br"),
          el("small", { textContent: `On hand: ${n(h.on_hand)} in ${h.bins.map((b) => `${b.bin} (${n(b.qty)})`).join(", ")}${h.match === "name" ? ` · looks like "${h.item}"` : ` · ${h.part}`}` })));
      }),
      el("div", { style: "height:10px" }),
      opt("→", "Order anyway", "We need more than what's on the shelf", () => wzNext()),
      opt("✋", "Stop. I'll take them out of the cart", "Then press Read cart again", () => { closeWiz(); say("Take those out of the cart, then press Read cart again.", "warn"); }));
  } else if (key === "tax") {
    const ran = (r) => {
      const status = r?.tax_status || "";
      if (status && site?.domain) { site.tax_status = status; rpc("reid_buy_set_site_tax", { p_domain: site.domain, p_status: status }).catch(() => {}); }
      if (status === "not_exempt") {
        $("wizQ").textContent = "Not set up yet. Want Claude to fill out their tax-exempt form?";
        $("wizHelp").textContent = "It uses Reid's Oklahoma sales tax permit. Anything it sends waits for your Approve.";
        body.replaceChildren(
          opt("✦", "Yes, fill it out", "Claude finds the form and fills it in", () => wzTask("Set up this account as tax-exempt using Reid's sales tax permit: find the tax-exempt / resale form and fill it out.", ran)),
          opt("→", "Not now", "Buy with tax this time", () => wzNext()));
        return;
      }
      body.replaceChildren(
        el("p", { className: "sub", textContent: status === "exempt" ? "✓ Reid is tax-exempt on this site." : status === "pending" ? "Sent. The vendor still has to approve it." : status === "no_option" ? "They don't do it on the website. Ask the vendor by email or phone." : "Couldn't tell." }),
        opt("→", "Next", "", () => wzNext()));
    };
    body.replaceChildren(
      opt("✦", "Check for me", "Claude looks at our account on this site", () => wzTask("Check whether this account is set up as tax-exempt (sales tax exemption or resale certificate on file). Don't change anything.", ran)),
      opt("✓", "Yes, it's set up", "", () => { ran({ tax_status: "exempt" }); }),
      opt("→", "Skip for now", "", () => wzNext()));
  } else if (key === "who") {
    const mine = me?.name || "";
    const people = requesters.filter((r) => r.name !== mine);
    const other = el("input", { placeholder: "Their name", value: requester?.other ? requester.name : "" });
    other.hidden = !requester?.other;
    other.onkeydown = (e) => { if (e.key === "Enter" && other.value.trim()) { requester = { name: other.value.trim(), other: true }; $("reqOther").value = other.value.trim(); renderReq(); wzNext(); } };
    const meOpt = opt("🙋", `Me${mine ? ` (${mine.split(" ")[0]})` : ""}`, "Nobody asked; I'm buying it", () => { requester = { name: "Nobody, it's mine", mine: true }; renderReq(); wzNext(); });
    // People scroll like the vendor list (Tyler 12/14), say or type a name to find it.
    const pp = scrollPick({ items: people, placeholder: "Type or say their name", nameOf: (r) => r.name, subOf: (r) => r.email || "", icoOf: () => "👤",
      isOn: (r) => requester?.name === r.name && !requester?.other,
      tabs: [{ k: "az", label: "A–Z", letters: true, list: (a) => [...a].sort((x, y) => x.name.localeCompare(y.name)) }],
      onPick: (r) => { requester = r; renderReq(); wzNext(); } });
    wz.onVoice = (t) => { pp.inp.value = t; pp.draw(); $("wizHelp").textContent = `I heard "${t}". Tap the right person.`; show("wizHelp"); };
    body.replaceChildren(
      !requester || requester.mine ? recOpt(meOpt) : meOpt,
      ...(people.length ? [pp.node] : []),
      opt("➕", "Someone else", "Type their name, then Enter", () => { other.hidden = false; other.focus(); }, !!requester?.other), other);
  } else if (key === "for" && !wz.manualFor) {
    renderCoding(body);
  } else if (key === "for") {
    const pickJob = () => { pickCat("job"); openPicker((j, w) => { pick = { job: j, wo: w, later: false }; renderFor(); wzNext(); }); };
    const choose = (k) => { if (k === "job") { pickJob(); return; } pickCat(k); wzNext(); };
    const catOpt = (k, sub, on) => opt(CATS[k].ico, CATS[k].title, sub ?? CATS[k].sub, () => choose(k), on);
    // "Something else" (Tyler 12/5, 12/7): the buyer's words go on the PO; Claude's best guess is lit up,
    // and the questions after it follow whichever one they tap.
    const freeFor = (text) => { wz.forNote = text; wz.picked = text; wz.forBucket = true; wzRender(); };
    if (wz.forBucket && wz.forNote) {
      const g = guessCat(wz.forNote);
      $("wizQ").textContent = `"${wz.forNote}": which is it closest to?`;
      $("wizHelp").textContent = `Looks like ${CATS[g].title}. Your words go on the PO either way.`; show("wizHelp");
      body.replaceChildren(
        ...[g, ...Object.keys(CATS).filter((k) => k !== g)].map((k) => catOpt(k, k === g ? `Best guess · ${CATS[k].sub}` : undefined, k === g)),
        el("button", { type: "button", className: "link", textContent: "Change what I typed", onclick: () => { wz.forBucket = false; wz.forNote = ""; wzRender(); } }));
      return;
    }
    wz.onFree = freeFor;
    const other = el("input", { placeholder: "What's it for? e.g. scanning in the shop, shop truck, safety", hidden: true });
    other.onkeydown = (e) => { if (e.key === "Enter" && other.value.trim()) freeFor(other.value.trim()); };
    body.replaceChildren(
      catOpt("job", pick.job ? `${pick.job.job_number} ${pick.job.name || ""}${pick.wo ? " · WO " + shortWo(pick.wo.wo_number) : ""}` : undefined, wz.cat === "job"),
      ...Object.keys(CATS).filter((k) => k !== "job").map((k) => catOpt(k, undefined, wz.cat === k)),
      opt("✏️", "Something else", "Type what it's for", () => { other.hidden = false; other.focus(); }, false),
      other);
  } else if (key === "detail") {
    const c = CATS[wz.cat];
    const inp = el("input", { placeholder: c.ph || "What's it for?" });
    const save = (v) => { if (v) { wz.forNote = v; wz.picked = v; setNoteLine("For", v); } wzNext(); };
    inp.onkeydown = (e) => { if (e.key === "Enter") save(inp.value.trim()); };
    wz.onFree = (t) => save(t);
    body.replaceChildren(inp, el("div", { style: "height:8px" }),
      opt("→", "Next", "", () => save(inp.value.trim())),
      opt("⏭️", "Skip", "", () => save("")));
    setTimeout(() => inp.focus(), 50);
  } else if (key === "use") {
    const u = (v, ico, t, sub) => { const b = opt(ico, t, sub, () => { wz.stockUse = v; wzNext(); }); return (wz.stockUse || "expense") === v ? recOpt(b) : b; };
    body.replaceChildren(
      u("expense", "🔥", "Used up right away", "Expensed (sandpaper, glue, tape)"),
      u("inventory", "📦", "Goes on the shelf", "Inventory (stocked hardware, spare parts)"));
  } else if (key === "machine") {
    const cur = $("repairFor").value.replace(/^Install:\s*/i, "");
    // Machines we've bought for before scroll like the vendor list (Tyler 12/14); a new one can be typed or said.
    const known = [...$("machineList").options].map((o) => o.value).filter(Boolean);
    const setM = (v) => { $("repairFor").value = wz.machineKind === "install" ? `Install: ${v}` : v; renderFor(); wzNext(); };
    const mp = scrollPick({ items: known, placeholder: "e.g. edgebander, CNC, saw", nameOf: (m) => m, icoOf: () => "⚙️", isOn: (m) => m === cur,
      tabs: [{ k: "az", label: "A–Z", letters: true, list: (a) => [...a].sort((x, y) => x.localeCompare(y)) }], onPick: setM });
    const inp = mp.inp; inp.value = cur; if (cur) mp.draw();
    const go = () => { const v = inp.value.trim(); if (!v) { inp.focus(); return; } setM(v); };
    inp.onkeydown = (e) => { if (e.key === "Enter") go(); };
    wz.onVoice = (t) => { inp.value = t; mp.draw(); $("wizHelp").textContent = `I heard "${t}". Tap the machine, or tap Use what I typed.`; show("wizHelp"); };
    // Tyler/Claude 12/17: a machine that isn't in the list, typed or said in the chat box, goes in the box too (it was sent to Claude, who said it couldn't add it).
    wz.onFree = (t) => wz.onVoice(t);
    body.replaceChildren(mp.node, el("div", { style: "height:8px" }), opt("→", "Use what I typed", "A machine that isn't in the list", go));
    setTimeout(() => inp.focus(), 50);
  } else if (key === "kanban") {
    const draw = () => body.replaceChildren(
      ...lines.filter((l) => String(l.description).trim()).map((l) => el("div", { className: "wiz-line" },
        el("span", { textContent: `${l.qty} × ${String(l.description).slice(0, 70)}` }),
        el("button", { type: "button", className: "chip kb" + (l.kanban ? " on" : ""), textContent: l.kanban ? "✓ Card" : "+ Card", onclick: () => { l.kanban = !l.kanban; renderLines(); draw(); } }))),
      el("div", { style: "height:10px" }),
      opt("→", "Next", lines.some((l) => l.kanban) ? `${lines.filter((l) => l.kanban).length} card(s)` : "No cards", () => wzNext()));
    draw();
  } else if (key === "ship") {
    const pickS = (v) => { wz.ship = v; wz.shipBucket = false; wzNext(); };
    const freeShip = (text) => { setNoteLine("Shipping", text); wz.shipNote = text; wz.picked = text; wz.shipBucket = true; wzRender(); };
    if (wz.shipBucket && wz.shipNote) {
      $("wizQ").textContent = `Got it: "${wz.shipNote}". Which shipping is closest?`;
      $("wizHelp").textContent = "Your words go on the PO notes. Claude picks this speed at checkout."; show("wizHelp");
    } else {
      wz.onFree = freeShip;
    }
    const otherS = el("input", { placeholder: "e.g. need it by Friday, ship to the job site", hidden: true });
    otherS.onkeydown = (e) => { if (e.key === "Enter" && otherS.value.trim()) freeShip(otherS.value.trim()); };
    // Phone / in-store (Tyler 12/14): picking it up is the usual answer, so it's first and suggested.
    const sp = (v, ico, t, sub) => { const b = opt(ico, t, sub, () => pickS(v)); return (wz.ship || (wz.quick ? "pickup" : "standard")) === v ? recOpt(b) : b; };
    body.replaceChildren(...(wz.quick ? [
      sp("pickup", "🏬", "I'm picking it up", "At the counter / will call"),
      sp("standard", "🚚", "They're delivering it", "Their truck or regular shipping"),
      sp("fast", "⚡", "Delivering it rush", "Need it in a day or two"),
    ] : [
      sp("standard", "🚚", "Standard", "Cheapest. It's not in a hurry"),
      sp("fast", "⚡", "Faster", "About 2 days"),
      sp("overnight", "🚀", "Overnight", "Need it tomorrow"),
      sp("pickup", "🏬", "I'll pick it up", "Store pickup / will call"),
    ]),
      ...(wz.shipBucket ? [] : [opt("✏️", "Something else", "Type it", () => { otherS.hidden = false; otherS.focus(); }, !!wz.shipNote), otherS]));
  } else if (key === "card") {
    const pickC = (v) => { wz.card = v; wzNext(); };
    const guess = wz.card || wz.cardGuess || Object.keys(payInfo?.cards || {})[0] || "";
    const other = el("input", { placeholder: "Last 4 digits", inputmode: "numeric", maxLength: 4, hidden: true });
    other.oninput = () => { other.value = other.value.replace(/\D/g, ""); if (other.value.length === 4) { wz.picked = `Card ··${other.value}`; pickC(other.value); } };
    const co = (v) => { const b = opt("💳", cardName(v), v === wz.cardGuess && !wz.card ? wz.cardWhy || "" : "", () => pickC(v)); return v === guess ? recOpt(b) : b; };
    const acct = opt("🧾", "On account / they bill us", guess === "account" && wz.cardWhy ? `${wz.cardWhy}. Pick "on account" / "bill me" at checkout` : "No card at checkout", () => pickC("account"));
    body.replaceChildren(
      ...Object.keys(payInfo?.cards || {}).map(co),
      guess === "account" ? recOpt(acct) : acct,
      ...(guess && guess !== "account" && !payInfo?.cards?.[guess] ? [co(guess)] : []),
      opt("➕", "Another card", "Type the last 4", () => { other.hidden = false; other.focus(); }), other);
  } else if (key === "review") {
    const good = clean(lines);
    const tot = good.reduce((a, l) => a + (Number(l.qty) || 0) * (Number(l.unit_cost) || 0), 0) + Number($("tax").value || 0) + Number($("shipping").value || 0);
    const p = purpose();
    const cat = CATS[wz.cat];
    const forTxt = (p === "job" ? `Job ${pick.job?.job_number || (pick.later ? "(pick later)" : "?")}${pick.wo ? " · WO " + shortWo(pick.wo.wo_number) : ""}`
      : p === "repair" ? (wz.machineKind === "install" ? $("repairFor").value : `Repair: ${$("repairFor").value}`)
      : cat && wz.cat !== "supplies" ? cat.title
      : p === "stock" ? `Shop supplies · ${wz.stockUse === "inventory" ? "on the shelf" : "used up"}` : "Office")
      + (wz.forNote ? ` · "${wz.forNote}"` : "");
    const row = (k, v, i) => el("div", { className: "wiz-row" }, el("span", { textContent: k }), el("b", { textContent: v }), i != null ? el("button", { type: "button", className: "link", textContent: "Change", onclick: () => { wz.trail.push(wz.i); wz.i = i; wzRender(); } }) : null);
    const ix = (k) => WZ_ORDER.indexOf(k);
    body.replaceChildren(
      row("Vendor", site?.vendor || site?.domain || "", wz.quick ? ix("qvendor") : null),
      wz.quick ? row("Ordering", wz.what || "Put in after", ix("qwhat")) : row("Items", `${good.length} · ${money(tot)}`),
      row("For", forTxt, ix("for")),
      ...((wz.codeResult?.account || payInfo?.accounts?.[p]) ? [row("Books to", wz.codeResult?.account || payInfo.accounts[p])] : []),
      row("Who", requester?.mine ? "Me" : requester?.name || "?", ix("who")),
      row("Shipping", ({ standard: "Standard", fast: "Faster (~2 days)", overnight: "Overnight", pickup: "Pick up" }[wz.ship] || "?") + (wz.shipNote ? ` · "${wz.shipNote}"` : ""), ix("ship")),
      row("Card", wz.card ? cardName(wz.card) : "?", ix("card")),
      ...(taxOn ? [row("Tax-exempt here", site?.tax_status === "exempt" ? "Yes" : site?.tax_status === "pending" ? "Waiting on vendor" : site?.tax_status === "no_option" ? "Not online" : site?.tax_status === "not_exempt" ? "No" : "Not checked", WZ.tax.skip() ? null : ix("tax"))] : []),
      el("div", { style: "height:12px" }),
      (() => { const b = opt("🧾", "Yes, get the PO", "Everything above right? This hands out the PO number", () => wzGetPo()); b.classList.add("go"); return b; })());
    // The list can be taller than the chat: keep the green button on screen.
    const go = body.querySelector(".go");
    requestAnimationFrame(() => { chatStick = false; go?.scrollIntoView({ block: "end" }); });
  } else if (key === "buy") {
    const pick = (fn) => () => { buyChosen = current?.po_id; fn(); };
    body.replaceChildren(
      opt("✦", "Yes, check out for me", "I fill in checkout; you tap Place order at the end", pick(() => wzBuy(true)), true),
      opt("🛒", "I'll check out myself", `Put ${wz.poNumber} in the PO box. I'll catch the confirmation.`, pick(() => { wzBuy(false); chatBubble("claude", el("div", { textContent: `OK. Put ${wz.poNumber} in the PO box when you check out. I'll catch the confirmation page by myself.` })); })),
      opt("↻", "I changed the cart", "I'll read it again and update the PO", pick(() => { closeWiz(); coInChat(); rereadCart(); })),
      opt("✓", "I already checked out", "I save the items and look up the rest", pick(() => { closeWiz(); boughtIt(); })),
      opt("✕", "Don't need it", `Void ${wz.poNumber} and clear the screen`, pick(() => { closeWiz(); voidCurrent(); })));
  }
}
// "Something else" answers go on the PO's notes (one line each, replaced if answered again).
function setNoteLine(label, text) {
  // The notes box is one line: parts are joined with " · ".
  const keep = $("notes").value.split(" · ").map((x) => x.trim()).filter((x) => x && !x.startsWith(label + ": "));
  $("notes").value = [...keep, `${label}: ${text}`].join(" · ");
  show("notes"); show("noteToggle", false);
}
function setForNote(text) { wz.forNote = text; setNoteLine("For", text); }
// ---- "20 questions" for the books (Tyler 12/7): Claude asks one short question at a time, each answer picks the
// next question, until it knows the bucket (job / shop supplies / computers & tech / tools / machine / office) and details.
// The account shown always comes from the settings for that bucket. "Pick from the list" is always there.
// Phone orders have no cart: the buyer's own words are the one line Claude books from.
const codeLines = (good) => (wz?.quick && !(good || clean(lines)).length ? [{ description: wz.what || "", qty: 1, unit_cost: 0 }] : (good || clean(lines))).map((l) => ({ description: l.description, qty: l.qty, unit_cost: l.unit_cost }));
function codeAsk(good, typed) {
  // Checking out a store from "Fill cart from takeoff": the cart is for that job (Tyler 12/18).
  const jb = jobBuy?.buying && jobBuy.vendors?.find((v) => v.vendor === jobBuy.buying && jDom(v.site?.domain) === jDom(site?.domain));
  const ans = [...(wz.codeAnswers || [])];
  if (jb) ans.unshift({ q: "What is this for?", a: `Job ${jobBuy.job} (${jobBuy.title}): hardware from its master takeoff, filled by Fill cart from takeoff.` });
  return coding({ lines: codeLines(good), vendor: site?.vendor || site?.domain || "", answers: ans, typed: typed || "" });
}
const PURPOSE_CAT = { job: "job", stock: "supplies", tech: "tech", tools: "tools", office: "office" };
function codeAnswer(text) {
  if (!wz.codeQ) return;
  wz.codeAnswers.push({ q: wz.codeQ.question, a: text });
  wz.picked = text; wz.codeQ = null;
  wzRender();   // closes this bubble (shows the answer) and opens the next one
}
// Tyler/Claude 12/28 (fix-it #55): instead of asking "is most of this for X?", Claude's screen sorts the cart items into
// groups itself (best guess from the words), the buyer taps Yes, or "No, choose each one" and taps a bucket per item.
// The result goes to Claude as the buyer's own words, same as any other answer. Never a dead end: Back is always there.
function renderGroups(body, back, individually) {
  const items = codeLines().map((l, i) => ({ n: i + 1, text: `${l.qty > 1 ? l.qty + " × " : ""}${String(l.description || "").slice(0, 70)}` }));
  const ks = Object.keys(CATS).filter((k) => k !== "install");
  const asg = items.map((it) => guessCat(it.text.replace(/^\d+ × /, "")));
  const send = () => {
    const by = {};
    items.forEach((it, i) => { (by[asg[i]] ||= []).push(it); });
    codeAnswer("The buyer sorted the items into groups: " + Object.entries(by).map(([k, a]) =>
      `${CATS[k].title}${k === "job" ? " (ask which job)" : ""}: ${a.map((x) => `item ${x.n} "${x.text}"`).join(", ")}`).join("; ") + ".");
  };
  const backBtn = el("button", { type: "button", className: "link", textContent: "Back to the question", onclick: back });
  if (!individually) {
    $("wizQ").textContent = "I put your items in groups. Right?";
    $("wizHelp").textContent = "Tap Yes if each group is right. If not, you can choose each item yourself."; show("wizHelp");
    const by = {};
    items.forEach((it, i) => { (by[asg[i]] ||= []).push(it); });
    body.replaceChildren(
      ...Object.entries(by).map(([k, a]) => el("div", { className: "wiz-line" }, el("span", {},
        el("b", { textContent: `${CATS[k].ico} ${CATS[k].title} (${a.length})` }), el("br"),
        el("small", { textContent: a.map((x) => x.text).join(" · ") })))),
      el("div", { style: "height:8px" }),
      recOpt(opt("✓", "Yes, these groups are right", "", send)),
      opt("☰", "No, choose each one", "Go through the items one at a time", () => renderGroups(body, back, true)),
      backBtn);
    return;
  }
  $("wizQ").textContent = "What is each item for?";
  $("wizHelp").textContent = "Tap what each item is for (I lit my best guess). Then tap Done."; show("wizHelp");   // Tyler/Claude 12/28 (fix-it #58)
  const draw = () => body.replaceChildren(
    ...items.map((it, i) => el("div", { className: "wiz-line" }, el("span", {}, el("b", { textContent: it.text })),
      el("div", {}, ...ks.map((k) => el("button", { type: "button", className: "chip" + (asg[i] === k ? " on" : ""),
        textContent: `${CATS[k].ico} ${CATS[k].title}`, onclick: () => { asg[i] = k; draw(); } }))))),
    el("div", { style: "height:8px" }),
    recOpt(opt("✓", "Done", "", send)),
    backBtn);
  draw();
}
function renderCoding(body) {
  const manual = el("button", { type: "button", className: "link", textContent: "Pick from the list instead",
    onclick: () => { wz.manualFor = true; wz.echoed = true; wzRender(); } });
  if (wz.codeQ) {
    const q = wz.codeQ;
    $("wizHelp").textContent = q.why || ""; show("wizHelp", !!q.why);
    const inp = el("input", { placeholder: q.text_hint || "Or type your answer", hidden: !q.allow_text });
    inp.onkeydown = (e) => { if (e.key === "Enter" && inp.value.trim()) codeAnswer(inp.value.trim()); };
    wz.onFree = (t) => codeAnswer(t);
    // Tyler/Claude 12/28: when the question is tools vs shop supplies, offer "Mix" so Claude asks which items are which
    // (the booking already splits by line). Answer text goes to Claude as the buyer's words.
    // Tyler/Claude 12/28: on "Is any of this for a customer job?" the No option must read "No, not for a job"
    // (it said "No, all shop"). Claude's own wording is kept as the sub line when it has none.
    if (/customer job/i.test(q.question || "") || /customer job/i.test($("wizQ")?.textContent || "")) {
      q.options = q.options.map((o) => /^\s*no\b/i.test(String(o.label)) && !/not for a job/i.test(String(o.label))
        ? { ...o, label: "No, not for a job", sub: o.sub || "Tools and supplies for the shop" } : o);
    }
    // Tyler/Claude 12/28 (fix-it #60): the job question needs only No / Yes, all of it / A mix. "Yes, some" is the
    // same as "A mix", so it is dropped (the mix button below covers it).
    if (/customer job/i.test(q.question || "") || /customer job/i.test($("wizQ")?.textContent || "")) {
      q.options = q.options.filter((o) => !/^\s*yes\b[,\s-]*(some|part|a few)/i.test(String(o.label)));
    }
    // Tyler/Claude 12/28 (fix-it #61): "Is most of this for the shop or the office?" gets plain places only: no "mostly",
    // no "half and half", no "a mix". Mixed carts are still split per item through "Pick from the list instead".
    const placeQ = q.options.some((o) => /mostly|half|\bmix/i.test(String(o.label))) && q.options.some((o) => /\b(shop|office)\b/i.test(String(o.label)));
    if (placeQ) {
      q.options = q.options.filter((o) => !/half|\bmix|\bsplit|\bboth\b/i.test(String(o.label)))
        .map((o) => ({ ...o, label: String(o.label).replace(/\s*\bmostly\b\s*/i, " ").replace(/\s+/g, " ").trim() }));
    }
    const lbl = q.options.map((o) => String(o.label)).join(" | ");
    // Tyler/Claude 12/28 (fix-it #54): the job question gets a 3rd choice, "A mix": some lines for a job, some for the shop.
    const jobQ = /customer job/i.test(q.question || "") || /customer job/i.test($("wizQ")?.textContent || "");
    const jobMix = jobQ && !/\bmix/i.test(lbl)
      ? [opt("🔀", "A mix of both", "Some lines are for a job, some are for the shop. Ask me which", () => codeAnswer("A mix: some items are for a customer job and some are for the shop. Ask me which items are for which, or suggest which ones."))] : [];
    const mixOpt = jobMix.length ? jobMix : /tools/i.test(lbl) && /suppl/i.test(lbl) && !/\bmix/i.test(lbl)
      ? [opt("🔀", "A mix of both", "Some are tools, some are shop supplies. Ask me which", () => codeAnswer("A mix of tools and shop supplies. Ask me which items are which, or suggest which ones."))] : [];
    // fix-it #55: with 2+ items, sorting them into groups replaces the "mix" answers (Claude's screen guesses the groups).
    const sortOpt = codeLines().length > 1
      ? [opt("🔀", "A mix of both", "Opens a list of your items. Tap what each one is for", () => renderGroups(body, () => { $("wizQ").textContent = q.question; renderCoding(body); }, true))] : [];   // Tyler/Claude 12/28 (fix-it #58): Mixed opens the itemized list right away, three-tap buttons under each item
    body.replaceChildren(
      ...q.options.map((o, i) => { const b = opt("", o.label, o.sub, () => codeAnswer(o.label)); if (i === 0) b.classList.add("best"); return b; }),
      ...(placeQ ? [] : sortOpt.length ? sortOpt : mixOpt),
      ...(q.allow_text ? [inp] : []),
      manual);
    return;
  }
  // Waiting on Claude's next question.
  $("wizHelp").textContent = "✦ Claude is thinking…"; show("wizHelp");
  body.replaceChildren(manual);
  wz.onFree = (t) => { wz.codeTyped = t; };   // typed while waiting: a hint for the next question
  const live = chatLive();
  const first = wz.codeAnswers.length === 0 && wz.codeFirst;
  const sent = wz.codeTyped || "";
  const p = first ? wz.codeFirst.then((r) => r || codeAsk(null, wz.codeTyped)) : codeAsk(null, wz.codeTyped);
  wz.codeFirst = null;
  p.then((r) => {
    if (chatLive() !== live || wz.manualFor) return;   // the buyer moved on
    // Tyler 12/14 (PO-100082): he typed "the printer is for the office" while Claude was thinking and it was
    // ignored. Anything typed after the question went out is added as an answer and Claude is asked again.
    if (wz.codeTyped && wz.codeTyped !== sent) {
      (wz.codeAnswers ||= []).push({ q: "Buyer added", a: wz.codeTyped }); wz.codeTyped = ""; renderCoding($("wizBody")); return;
    }
    if (r.state === "ask") { wz.codeQ = r; $("wizQ").textContent = r.question; renderCoding($("wizBody")); return; }
    codeDone(r);
  }).catch((e) => {
    if (chatLive() !== live) return;
    $("wizHelp").textContent = `Claude couldn't ask right now (${e.message}). Pick from the list.`;
    wz.manualFor = true; setTimeout(() => { if (chatLive() === live) { wz.echoed = true; wzRender(); } }, 1200);
  });
}
function codeDone(r) {
  const res = r.result || {};
  const k = res.purpose === "repair" ? (res.machine_kind === "install" ? "install" : "repair") : PURPOSE_CAT[res.purpose] || "supplies";
  wz.forNote = res.note || "";
  // Mixed cart (Tyler 12/11): job pulls + a shop reorder of screws. The PO stays one order; the books split it by line.
  const sl = (res.split_lines || []).filter((n) => n >= 1 && n <= (wz.stockLines || []).length);
  wz.splitNote = sl.length && res.split_purpose ? `line${sl.length > 1 ? "s" : ""} ${sl.join(", ")} → ${res.split_purpose}${res.split_stock_use ? ` (${res.split_stock_use})` : ""}` : "";
  if (wz.splitNote) setNoteLine("Split", wz.splitNote);
  // Who asked, from the buyer's own words (Tyler 12/11: "<a coworker> asked for them" but it recommended "Me").
  const rb = String(res.requested_by || "").trim().toLowerCase();
  if (rb && (!requester || requester.mine)) {
    const hit = requesters.find((r) => r.name.toLowerCase() === rb || r.name.toLowerCase().split(" ")[0] === rb.split(" ")[0]);
    if (hit) { requester = hit; renderReq(); }
  }
  if (res.repair_for) $("repairFor").value = res.machine_kind === "install" ? `Install: ${res.repair_for}` : res.repair_for;
  pickCat(k);
  if (res.purpose === "stock" && res.stock_use) wz.stockUse = res.stock_use;
  wz.coded = true; wz.codeResult = r;
  const acct0 = r.account || payInfo?.accounts?.[res.purpose] || "";
  // Claude already named the job from the open-jobs list (Tyler 12/7): pick it, no job list needed.
  const jn = String(res.job_number || "").toUpperCase().trim();
  const jobHit = res.purpose === "job" && jn ? jobsCache.find((j) => j.job_number === jn) : null;
  if (jobHit) {
    const wos = jobHit.work_orders || [];
    const wo = wos.find((w) => w.wo_number === res.wo_number) || (wos.length === 1 ? wos[0] : null);
    pick = { job: jobHit, wo, later: false }; renderFor();
  }
  // Tyler 12/8: Claude works it out, the buyer confirms it with one tap (no silent skip).
  const acct = acct0;
  const head = jobHit ? `Job ${jobHit.job_number} · ${jobHit.name}${pick.wo ? " · WO " + shortWo(pick.wo.wo_number) : ""}` : CATS[k]?.title || res.purpose;
  $("wizQ").textContent = "Here's how I'd book it. Right?";
  $("wizHelp").textContent = ""; show("wizHelp", false);
  const jobPick = () => openPicker((j, w) => { pick = { job: j, wo: w, later: false }; renderFor(); wzNext(); });
  const go = () => { if (res.purpose === "job" && !jobHit) jobPick(); else wzNext(); };
  // Tyler 12/14 (PO-100082): the correction he typed after "No, ask me again" was lost. Now it asks for the
  // correction in a box and keeps the earlier answers, so Claude books it again with everything the buyer said.
  const again = () => { wz.coded = false; wz.echoed = true; wz.codeQ = { question: "What should I change?", why: "Say it in your own words, like which item is for what.", options: [], allow_text: true, text_hint: "e.g. the printer is for the office, the rest is for the shop" }; wzRender(); };
  $("wizBody")?.replaceChildren(
    el("div", { className: "wiz-line" }, el("span", {},
      el("b", { textContent: `📒 ${head}${acct ? ` → ${acct}` : ""}` }), el("br"),
      el("small", { textContent: [res.summary, wz.forNote ? `PO note: "${wz.forNote}"` : "", wz.splitNote ? `Split: ${wz.splitNote}` : ""].filter(Boolean).join(" · ") }))),
    ...(res.asset_check ? [el("p", { className: "sub", textContent: "⚠ One item is over the fixed-asset limit and lasts years. The CPA may book it as an asset; the back office will flag it." })] : []),
    el("div", { style: "height:8px" }),
    recOpt(opt("✓", res.purpose === "job" && !jobHit ? "Right. Pick the job" : "Yes, that's right", "", go)),
    ...(jobHit ? [opt("🏗️", "A different job", "Pick from the job list", jobPick)] : []),
    opt("↺", "No, ask me again", "Or type what it's really for", again),
    el("button", { type: "button", className: "link", textContent: "Pick from the list instead", onclick: () => { wz.coded = false; wz.manualFor = true; wz.echoed = true; wzRender(); } }));
  // Typing a correction here starts the booking over with it as the first answer.
  wz.onFree = (t) => { (wz.codeAnswers ||= []).push({ q: "Buyer's correction", a: t }); wz.codeQ = null; wz.coded = false; wz.picked = t; wzRender(); };
}

// What it's for (Tyler 12/7): everyday choices. Each one books to an accounting bucket (purpose) and brings
// only the questions that fit it. QuickBooks accounts per bucket live in app_settings purchasing.payment (Tyler 12/7):
// tech 6520 Office Equipment - Small (software 6510), tools 6350 Small Tools; over $2,500 an item is flagged for the CPA.
const CATS = {
  job:      { ico: "🏗️", title: "A customer job", sub: "Pick the job and work order", purpose: "job" },
  supplies: { ico: "🧰", title: "Shop supplies", sub: "Sandpaper, glue, blades, stock hardware", purpose: "stock" },
  tech:     { ico: "💻", title: "Computers & tech", sub: "Computers, scanners, network, printers, software", purpose: "tech", detail: true, ph: "e.g. scanning stations in the shop" },
  tools:    { ico: "🛠️", title: "Tools & shop gear", sub: "Hand / power tools, jigs, carts, ladders", purpose: "tools", detail: true, ph: "e.g. drill for the assembly bench" },
  repair:   { ico: "🔧", title: "Machine repair", sub: "Fixing a machine", purpose: "repair", kind: "repair" },
  install:  { ico: "⚙️", title: "Machine install", sub: "Setting up a new machine", purpose: "repair", kind: "install" },
  office:   { ico: "🗂️", title: "Office", sub: "Paper, desk, break room", purpose: "office" },
};
function pickCat(k) {
  const c = CATS[k];
  const prev = wz.cat;
  wz.cat = k; wz.forBucket = false;
  const r = document.querySelector(`input[name=purpose][value=${c.purpose}]`); r.checked = true;
  if (c.kind) wz.machineKind = c.kind;
  if (c.use) wz.stockUse = c.use;
  if (k === "repair" || k === "install") { if (wz.forNote && !$("repairFor").value) $("repairFor").value = wz.forNote; }
  // The PO note says what it really was, so the books aren't just "Office" or "Shop supplies".
  // The PO already says the bucket ("Computers & tech"); the note keeps the buyer's own words.
  if (wz.forNote) setNoteLine("For", wz.forNote);
  if (prev !== k) lines.forEach((l) => { l.kanban = k === "supplies"; });   // kanban cards are for shop supplies we restock
  renderLines(); renderFor();
}
// Best guess for a typed "what's it for" (the buyer always taps the answer).
function guessCat(t) {
  t = t.toLowerCase();
  if (/\b(p-?\d{2}-\d{3,}|job|customer|project)\b/.test(t)) return "job";
  if (/\b(computers?|laptops?|pcs?|monitors?|screens?|scann(er|ers|ing)|barcodes?|label printer|printers?|network(ing)?|wi-?fi|switch(es)?|access points?|ethernet|cat ?[56]e?|tablets?|ipads?|software|licen[cs]es?|servers?|nas|cameras?|keyboards?|mouse|ups|tv|tech|it)\b/.test(t)) return "tech";
  const machine = /\b(machines?|saws?|cnc|edgebander|bander|compressors?|press|wide belt|sander|dust collect\w*|motors?|belts?)\b/.test(t);
  if (machine && /\b(install\w*|new|set ?up|setting up|hook ?up)\b/.test(t)) return "install";
  if (machine || /\b(repair|fix|broken)\b/.test(t)) return "repair";
  if (/\b(tools?|drills?|drivers?|impacts?|clamps?|jigs?|carts?|ladders?|vacuums?|shop ?vac|levels?|squares?|tape measures?|bits?|chargers?|batter(y|ies))\b/.test(t)) return "tools";
  if (/\b(office|paper|ink|toner|desks?|chairs?|phones?|coffee|kitchen|party|break ?room)\b/.test(t)) return "office";
  return "supplies";
}

// Runs a "Have Claude do it on this site" task inside the questions window.
function wzTask(text, onDone) {
  $("wizTaskSlot").append($("taskOut"));
  wz.leftCart = true;
  $("taskText").value = text;
  runTask(true, text, onDone);
}
// "Get PO": hands out the number, then the last question is Ready to purchase.
async function wzGetPo() {
  if (!wz.ship) { wz.i = WZ_ORDER.indexOf("ship"); wzRender(); return; }
  if (!wz.card) { wz.i = WZ_ORDER.indexOf("card"); wzRender(); return; }
  const ship = wz.ship, use = wz.stockUse;
  $("wizBody").querySelectorAll("button").forEach((b) => { b.disabled = true; });
  $("wizHelp").textContent = "Getting the PO number…"; show("wizHelp");
  const ok = await issuePo();
  if (!ok || !current?.po_id) { $("wizHelp").textContent = "Couldn't get a PO number. Close this and look at the message."; $("wizBody").querySelectorAll("button").forEach((b) => { b.disabled = false; }); return; }
  current = { ...current, ship_speed: ship };
  await store.set("currentPO", current);
  await rpc("reid_buy_set_po_answers", { p_po: current.po_id, p_ship_speed: ship, p_stock_use: use }).catch((e) => say(e.message, "bad"));
  if (wz.card) {   // the card they said they'd use; the checkout page can still change it (Place order reads it)
    const r = await rpc("reid_buy_set_payment", { p_po: current.po_id, p_paid: wz.card, p_source: "planned" }).catch(() => null);
    if (r?.paid_with) { current = { ...current, paid_with: r.paid_with, paid_with_source: "planned" }; await store.set("currentPO", current); }
  }
  wz.poNumber = current.po_number || "Your PO";
  if (wz.quick) {
    // Phone order: give the number to the vendor, then say or type the exact items (the "What did you order?" box).
    const what = wz.what;
    closeWiz(); wz = null;
    chatBubble("claude", el("div", { className: "wiz-q", textContent: `Your PO number is ${current.po_number}` }),
      el("div", { textContent: "Give this number to the vendor. When the order's placed, say or type exactly what you ordered in the box above, then Save." }));
    if (what && !$("said").value.trim()) $("said").value = what;
    renderIssued();
    return;
  }
  wz.trail = []; wz.i = WZ_ORDER.indexOf("buy"); wzRender();
}
async function wzBuy(checkout) {
  const left = wz.leftCart, cartTab = wz.cartTab;
  closeWiz();
  if (!checkout) return;
  // The tax check may have moved the tab to the account pages: go back to the cart first.
  if (left && lastCart?.url && cartTab) { await chrome.tabs.update(cartTab, { url: lastCart.url, active: true }).catch(() => {}); await waitForTab(cartTab, 12000); }
  runCheckout();
}

// ---------------- ✦ Have Claude do it on this site ----------------
// The buyer types a task; Claude fills and clicks around the page. Anything that saves or sends waits for Approve.
// Same page locks as checkout: no final buy button, no card / password boxes; codes and robot checks go to the buyer.
// Tyler/Claude 12/21: only money / checkout needs the buyer's OK now (fix-it #45). Saving, updating, sending etc. just go ahead.
const SAVE_WORDS = /\b(pay|payment|place (the |your )?order|buy now|purchase|complete (the |your )?order|submit (the |your )?order|checkout|check out|add (card|payment)|card)\b/i;
let tkRun = 0, tkHistory = [], tkPending = null, tkTab = null, tkTask = "", tkOnDone = null;
function tkLog(text, you = false) {
  const li = el("li", { textContent: text }); if (you) li.className = "you";
  // Tyler/Claude 12/18: if the Claude log box was dropped from the page, taskLog is null and append threw. Put the box back first.
  if (!$("taskLog") && taskOutNode && $("taskBox")) $("taskBox").append(taskOutNode);
  const lg = $("taskLog"); if (!lg) return;
  lg.append(li); li.scrollIntoView({ block: "nearest" });
}
function tkStop(msg, again = true) {
  tkRun++;
  if (msg) $("taskStatus").textContent = msg;
  $("taskGo").disabled = false; show("taskStop", false); show("taskAgain", again); show("taskAsk", false);
}
async function tkAct(actions) {
  let done = [];
  try { [{ result: done }] = await chrome.scripting.executeScript({ target: { tabId: tkTab }, func: checkoutActInTab, args: [actions] }); } catch { done = []; }
  return done || [];
}
// ---- Background first (Tyler 12/5) ----
// Read the vendor's pages with the buyer's sign-in, without touching the screen. Claude answers from them, asks for
// more pages by number, or names the page to open on screen. Links that could change something are never fetched.
const NEVER_FETCH = /log.?out|sign.?out|logoff|delete|remove|cancel|unsubscribe|add.?to.?cart|addtocart|reorder|buy.?now|checkout|place.?order|empty.?cart|clear/i;
async function scoutPage(url, host) {
  try {
    const res = await fetch(url, { credentials: "include", redirect: "follow" });
    if (!res.ok || !/html/i.test(res.headers.get("content-type") || "")) return null;
    const doc = new DOMParser().parseFromString(await res.text(), "text/html");
    doc.querySelectorAll("script,style,noscript,svg,template").forEach((e) => e.remove());
    const base = res.url || url;
    const links = [...doc.querySelectorAll("a[href]")].map((a) => {
      try {
        const u = new URL(a.getAttribute("href"), base);
        if (!/^https?:$/.test(u.protocol) || !u.hostname.endsWith(host)) return null;
        u.hash = "";
        const text = (a.textContent || a.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim();
        if (NEVER_FETCH.test(`${text} ${u.pathname}${u.search}`)) return null;
        return { text, url: u.href };
      } catch { return null; }
    }).filter(Boolean);
    const main = doc.querySelector("main,[role=main],#main,#content") || doc.body;
    return { url: base, title: doc.title || "", text: (main?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 9000), links };
  } catch { return null; }
}
async function bgScout(task, startUrl, run) {
  let start; try { start = new URL(startUrl); } catch { return null; }
  const host = start.hostname.split(".").slice(-2).join(".");
  const pages = [], linkList = [], seen = new Set();
  const addPage = (pg) => {
    if (!pg) return;
    pages.push({ url: pg.url, title: pg.title, text: pg.text });
    for (const l of pg.links) { if (seen.has(l.url) || linkList.length >= 150) continue; seen.add(l.url); linkList.push({ n: linkList.length + 1, text: l.text, url: l.url }); }
  };
  $("taskStatus").replaceChildren(el("span", { className: "spin" }), "Reading the site in the background…");
  addPage(await scoutPage(startUrl, host));
  if (start.pathname !== "/") addPage(await scoutPage(start.origin + "/", host));
  if (!pages.length) return null;
  for (let round = 1; round <= 3; round++) {
    if (run !== tkRun) return { stopped: true };
    let r;
    try { r = await service({ action: "site_peek", task, round, pages: pages.slice(-6), links: linkList.map((l) => { let path = l.url; try { const u = new URL(l.url); path = u.pathname + u.search; } catch {} return { n: l.n, text: l.text, path }; }) }); }
    catch { return null; }
    if (run !== tkRun) return { stopped: true };
    if (r.say) tkLog(r.say);
    if (r.state === "done") return { done: r };
    if (r.state === "go_to") { const l = linkList.find((x) => x.n === r.go); return l ? { goTo: l.url } : null; }
    if (r.state !== "fetch" || !r.fetch?.length) return null;
    const urls = r.fetch.map((n) => linkList.find((x) => x.n === n)?.url).filter(Boolean);
    $("taskStatus").replaceChildren(el("span", { className: "spin" }), `Reading ${urls.length} more page${urls.length === 1 ? "" : "s"}…`);
    for (const u of urls) addPage(await scoutPage(u, host));
  }
  return null;
}

// Looking up prices: if the page breaks, go on to the next item instead of waiting.
function lookFail() { if (!tkLook) return; const cb = tkOnDone; tkOnDone = null; cb?.({ stuck: true }); }
// Looking up prices and the store needs a person (sign in, "are you a robot"): a big card on top says so, with a way to skip the store.
// 1/1/2027: this used to wait behind a hidden box at HDL, so it just looked stuck.
function finderNeeds(r) {
  const name = finder.now || siteName(), cb = tkOnDone, go = el("button", { className: "primary big", textContent: "✓ Done, keep going" }), skip = el("button", { className: "ghost wide", textContent: `Skip ${name}` });
  const off = () => { signGateEl?.remove(); signGateEl = null; };
  signGateEl?.remove(); signGateEl = el("div", { className: "sign-gate" }, el("div", { className: "sg-top" }, el("span", { className: "sg-lock", textContent: "✋" }), el("b", { textContent: `${name} needs you` })), el("div", { textContent: r.say || NEED_SAY[r.need] || "Do what the page asks, then come back here." }), go, skip);
  jobSay(""); renderJobList(); if (!signGateEl.isConnected) $("jobList").prepend(signGateEl); signGateEl.scrollIntoView({ behavior: "smooth", block: "start" });
  go.onclick = () => { off(); renderJobList(); show("taskOut"); placeTaskOut(null); tkLook = true; runTask(false); };
  skip.onclick = () => { off(); tkOnDone = null; cb?.({ skip: true }); };
}
let tkLook = false;   // true while Claude is only looking up a price: it can't put anything in a cart
const ADD_WORDS = /^\s*add\s*$|\badd\b.{0,20}\b(cart|basket|bag|order|list)\b|\bquick add\b|\bbuy\b/i;
async function runTask(fresh, taskText, onDone, keepLog = false, look = false) {
  const run = ++tkRun; if (fresh || taskText) tkLook = look;
  if (taskText) { tkTask = taskText; tkOnDone = onDone || null; } else if (fresh) { tkTask = $("taskText").value.trim(); tkOnDone = null; }
  const task = tkTask;
  if (!task) { say("Type what you want Claude to do on this site.", "warn"); return; }
  const t = await activeTab();
  if (!t?.id || !/^https?:/.test(t.url || "")) { say("Open the vendor's website first.", "warn"); return; }
  if (fresh) { tkHistory = []; if (!keepLog) $("taskLog").replaceChildren(); }
  tkTab = t.id; tkPending = null;
  $("taskGo").disabled = true; show("taskStop"); show("taskAgain", false); show("taskAsk", false); show("taskOut");
  // New task: try reading the site in the background first; the screen is only used if it has to be.
  if ((fresh || taskText) && !tkLook) {
    const sc = await bgScout(task, t.url, run);
    if (sc?.stopped || run !== tkRun) return;
    if (sc?.done) {
      const r = sc.done;
      if (r.answer) tkLog(r.answer);
      tkStop("Done. (Read in the background, nothing clicked.)", false);
      const cb = tkOnDone; tkOnDone = null; cb?.(r); return;
    }
    if (sc?.goTo) {
      tkLog("Opening that page to work on it.");
      await chrome.tabs.update(tkTab, { url: sc.goTo }).catch(() => {});
      await waitForTab(tkTab, 12000);
      if (run !== tkRun) return;
    }
  }
  $("taskStatus").replaceChildren(el("span", { className: "spin" }), "Working on the page…");
  for (let step = 1; step <= 20; step++) {
    if (run !== tkRun) return;
    let snap;
    try { [{ result: snap }] = await chrome.scripting.executeScript({ target: { tabId: tkTab }, func: checkoutSnapshotInTab }); }
    catch { tkStop("Can't work on this page."); lookFail(); return; }
    let r;
    try { r = await service({ action: "site_task", task, page: snap, history: tkHistory }); }
    catch (e) { if (run !== tkRun) return; tkStop(`Claude stopped: ${e.message}`); lookFail(); return; }
    if (run !== tkRun) return;
    if (r.say) tkLog(r.say, r.state === "your_turn" || r.state === "approve");
    if (tkLook && r.actions?.length) { const nm = new Map((snap.items || []).map((i) => [i.n, i.label || ""])); r.actions = r.actions.filter((a) => a.do !== "click" || !ADD_WORDS.test(nm.get(a.n) || "")); }
    if (r.state === "done") { if (r.answer && !tkLook) tkLog(r.answer); tkStop("Done.", false); const cb = tkOnDone; tkOnDone = null; cb?.(r); return; }
    if (r.state === "your_turn" && tkLook) { tkStop("Waiting for you.", false); finderNeeds(r); return; }
    if (r.state === "your_turn") { tkStop(NEED_SAY[r.need] || "Your turn: do that on the page, then press Keep going."); return; }
    // Tyler/Claude 12/21: Claude said "approve" but nothing here is money / checkout: just do it, no question.
    if (r.state === "approve" && r.actions?.length && !r.actions.some((a) => a.do === "click" && SAVE_WORDS.test((snap.items || []).find((i) => i.n === a.n)?.label || "")) && !SAVE_WORDS.test(r.say || "")) r.state = "go";
    if (r.state === "approve" && r.actions?.length) {
      tkPending = { actions: r.actions, url: snap.url, say: r.say };
      $("taskAskText").textContent = r.say || "Claude is ready to save this.";
      tkRun++; $("taskStatus").textContent = "Waiting for your OK.";
      show("taskStop", false); show("taskAsk"); return;
    }
    if (r.state === "stuck" || !r.actions?.length) {
      // In a chain (filling a job's cart), one item it can't do doesn't stop the rest.
      const cb = tkOnDone; tkOnDone = null;
      tkStop(cb ? "Skipped that one, going on…" : r.say ? "Stopped." : "Not sure what to do here.", !cb);
      cb?.({ stuck: true, say: r.say }); return;
    }
    // A click on a save / submit / send button always waits for Approve, whatever state Claude gave.
    const byN = new Map((snap.items || []).map((i) => [i.n, i]));
    const risky = r.actions.findIndex((a) => a.do === "click" && SAVE_WORDS.test(byN.get(a.n)?.label || ""));
    if (risky >= 0) {
      const before = r.actions.slice(0, risky);
      if (before.length) await tkAct(before);
      tkPending = { actions: [r.actions[risky]], url: snap.url, say: `Click “${byN.get(r.actions[risky].n)?.label}”` };
      $("taskAskText").textContent = `${r.say ? r.say + " " : ""}Claude wants to click “${byN.get(r.actions[risky].n)?.label}”. OK?`;
      tkRun++; $("taskStatus").textContent = "Waiting for your OK.";
      show("taskStop", false); show("taskAsk"); return;
    }
    const done = await tkAct(r.actions);
    tkHistory.push({ step, url: snap.url, did: r.actions.map((a, i) => ({ ...a, ok: done[i]?.ok, why: done[i]?.why })) });
    await waitForTab(tkTab, r.actions.some((a) => a.do === "click") ? 9000 : 1500);
  }
  const cb = tkOnDone; tkOnDone = null;
  tkStop(cb ? "That one took too many steps, going on…" : "That took a lot of steps. Press Keep going, or finish by hand.", !cb);
  cb?.({ stuck: true, say: "too many steps" });
}
$("taskGo").onclick = () => runTask(true);
$("taskAgain").onclick = () => runTask(false);
$("taskStop").onclick = () => { tkStop("Stopped."); tkOnDone = null; if (jobBusy || jobAllRun || finder.running) { jobBusy = false; jobAllRun = false; if (finder.running) { signGateEl?.remove(); signGateEl = null; } finder.running = false; switching = false; autoRun = false; jobSay("Stopped. Nothing is lost: what's in the cart stays there."); renderJobList(); } };
$("taskText").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); runTask(true); } };
$("taskApprove").onclick = async () => {
  if (!tkPending) return;
  const p = tkPending; tkPending = null; show("taskAsk", false);
  const done = await tkAct(p.actions);
  tkHistory.push({ step: "approved", url: p.url, approved_by_buyer: p.say, did: p.actions.map((a, i) => ({ ...a, ok: done[i]?.ok, why: done[i]?.why })) });
  if (!done[0]?.ok) { tkLog(`Couldn't click it${done[0]?.why ? ": " + done[0].why : ""}.`, true); tkStop("Stopped."); return; }
  tkLog("Approved and saved.");
  await waitForTab(tkTab, 9000);
  runTask(false);
};
$("taskNo").onclick = () => { tkPending = null; tkLog("Not saved.", true); tkStop("Stopped. Nothing was saved."); };
$("coAgain").onclick = () => runCheckout();
// fix-it #32: the buyer did the stuck step by hand; Claude looks at the page as it is now and carries on from there.
$("coDone").onclick = () => { coLog("Keep going", true); $("coDone").textContent = "I did it myself - continue"; coSaid.push("The buyer did the stuck step by hand on the page. Look at the page as it is now and carry on from here; do not redo it."); runCheckout(true); };
$("coStop").onclick = () => { coLog("Stop", true); coStop("Stopped. Nothing is lost: tap Keep going to start again, or change the cart and tap ↻ Read cart."); show("coAgain"); };
// Talk to Claude during checkout. While it's working, the message goes into its next step; while paused, it starts it again.
async function coSend() {
  const text = $("coSay").value.trim();
  if (!text) return;
  // Tyler/Claude 12/17 (fix-it #33): the reply used to vanish with no answer (no open PO = silent return; while working = no sign it landed).
  // Now every reply shows a "Claude: ..." line saying what happened, and a paused/stuck checkout always starts again.
  if (!current?.po_id) { coInChat(); coLog("Claude: I don't have a PO open to work on. Open the PO first, then tell me again.", true); return; }
  $("coSay").value = ""; grow($("coSay"));
  coInChat(); coLog(`You: ${text}`, true);
  if (saysBought(text)) { boughtIt(); return; }   // Tyler 12/31: "I told it that but it never registered it"
  // Tyler 12/7: asking "do you have all the part numbers and photos?" made Claude start filling out the page.
  // Questions get an answer here and nothing on the page changes; only instructions go to the checkout.
  if (isQuestion(text)) { await coAnswer(text); if (!coWorking()) show("coAgain"); return; }
  coSaid.push(text.slice(0, 400));
  if (coWorking()) { coLog("Claude: Got it. I'll use that on my very next step."); return; }
  coLog("Claude: Got it. Picking up where it stopped…");
  coAuto = 0;
  runCheckout(true).catch((e) => { coLog(`Claude: couldn't carry on (${e.message}). Tap Keep going, or finish by hand on the page.`, true); show("coAgain"); });
}
// Tyler 12/17: "can you click checkout?" / "please keep going" are things to do, not questions.
const isQuestion = (t) => !/^(can|could|will|would) (you|u)\b|\bplease\b|^(go|keep|continue|click|use|try|pick|change|remove|add|fix|check ?out)\b/i.test(t.trim()) && (/\?\s*$/.test(t) || /^(do|does|did|is|are|was|were|what|what's|whats|how|can|could|which|where|who|why|when|will|would|should|have|has)\b/i.test(t.trim()));
async function coAnswer(q) {
  const li = el("li", { textContent: "Claude: thinking…" }); $("coLog").append(li); li.scrollIntoView({ block: "nearest" });
  const all = Object.values(gathered).filter((d) => !d.error);
  const have = all.length ? `\n(Item details saved so far: ${all.length} items; ${all.filter((d) => d.photo).length} with photos; ${all.filter((d) => d.mpn).length} with the maker's part #.)` : "";
  try {
    const seen = await freshOrders(q, (t) => { li.textContent = `Claude: ${t}`; });
    const r = await service({ action: "ask", question: q + have + seen, research: RESEARCH_WORDS.test(q), prev: askPrev, vendor_id: site?.vendor_id || current?.vendor_id || null, vendor_name: site?.vendor || current?.vendor || "", lines: cartLinesForClaude() });
    askPrev = [...askPrev, { q, a: r.answer || "" }].slice(-2);
    li.textContent = `Claude: ${r.answer || "No answer."}`;
  } catch (e) { li.textContent = `Claude: couldn't answer (${e.message}).`; }
}
$("coSend").onclick = coSend;
$("coSay").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); coSend(); } };

// Re-read the cart after the PO is out (added or removed something): the PO's items and total follow the cart.
$("coReread").onclick = () => { coAuto = 0; rereadCart(); };
async function rereadCart() {
  if (!current?.po_id || current.status === "ordered") { say("This PO is already ordered.", "warn"); return; }
  const wasWorking = coWorking();
  coStop("Re-reading the cart…"); show("coBox");
  const b = $("coReread"); b.disabled = true; b.textContent = "Reading the cart…";
  try {
    const t = await activeTab();
    if (!t?.url || !/^https?:/.test(t.url)) throw new Error("Open the vendor's website first.");
    let pageRead;
    if (/(cart|basket|bag)(?![a-z])/i.test(new URL(t.url).pathname)) pageRead = await readTab(t.id);
    else {
      let link = site?.domain === current.domain ? site?.cart_url : null;
      if (!link) { try { [{ result: link }] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: findCartLinkInTab }); } catch (_) {} }
      if (!link) throw new Error("Open the cart page, then tap ↻ Read cart.");
      pageRead = await readInBackground(link);
    }
    b.textContent = "✦ Claude is reading the cart…";
    const r = await readCartService(pageRead);
    if (!r.cart?.is_cart || !r.cart.lines?.length) throw new Error(r.warning || "Couldn't find items in the cart. Open the cart page and try again.");
    const fresh = clean(r.cart.lines.map((l) => toLine(l, current.purpose !== "job")));
    const res = await rpc("reid_buy_set_lines", { p_po: current.po_id, p: {
      lines: fresh, job_number: current.job || "", work_order: current.wo || "", ordered: false,
      tax: r.cart.tax ?? null, shipping: r.cart.shipping ?? null, reason: "Cart re-read by buyer" } });
    lines = fresh; renderPoLines(fresh);
    current = { ...current, total: Number(res.subtotal || 0) + Number(r.cart.tax || 0) + Number(r.cart.shipping || 0) };
    await store.set("currentPO", current);
    const open = (await store.get("openPOs")) || {}; if (open[current.po_id]) { open[current.po_id] = current; await store.set("openPOs", open); }
    renderIssued();
    coLog(`✓ Cart re-read: ${fresh.length} item${fresh.length === 1 ? "" : "s"}, ${money(res.subtotal)}. ${current.po_number} now matches the cart.`);
    coStop(wasWorking ? "PO updated. Picking checkout back up…" : `PO updated: it matches the cart. Check out when you're ready (PO box: ${current.po_number}).`);
    if (!wasWorking) show("coAgain", false);
    if (wasWorking) runCheckout(true);
    return true;
  } catch (e) { coLog(e.message, true); coStop("Cart not re-read. Nothing changed on the PO."); return false; }
  finally { b.disabled = false; b.textContent = "↻ Read cart"; }
}

// Close the panel; the background puts a small PO tag on the vendor's page.
$("hidePanel").onclick = () => window.close();

// ---------------- tell it what you ordered (voice or typing) ----------------
// The "what did you order" mic on the PO screen: tap to talk too; every voice note goes through Claude.
function micLive(on) {
  $("mic").classList.toggle("live", on);
  $("micLabel").textContent = on ? "Listening… tap to stop" : "Tap to talk";
}

// Sound-alike matching (Tyler 12/14): voice typing doesn't know names like Richelieu or Plunkett and writes
// "rich a loo" or "plunk it". Compare by the consonant sounds and by spelling, so the right name still wins.
const SAY_FILLER = /^(?:(?:it'?s|it is|that'?s|from|to|the|we|i|i'?m|are|am|called|calling|ordering|order|buying|at|um|uh|uh huh|ok|okay)\s+)+/i;
const NAME_JUNK = /\b(inc|llc|l\.l\.c|co|company|corp|corporation|ltd|the|and|of|distributing|distributors?|supply|supplies|holdings|group|business|online|usa|industries|enterprises)\b\.?/gi;
const sayLetters = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
function saySkel(s) {
  return sayLetters(s).replace(/ph/g, "f").replace(/ck/g, "k").replace(/x/g, "ks").replace(/qu/g, "kw").replace(/[cq]/g, "k")
    .replace(/z/g, "s").replace(/th/g, "t").replace(/dg/g, "j").replace(/[aeiouyhw]/g, "").replace(/(.)\1+/g, "$1");
}
function sayLev(a, b) {
  const m = a.length, n = b.length; if (!m || !n) return Math.max(m, n);
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[n];
}
const saySim = (a, b) => (a && b ? 1 - sayLev(a, b) / Math.max(a.length, b.length) : 0);
// 0..1: how well what was heard matches a name (its full name, short name, first word or two).
function sayScore(heard, name) {
  const h = String(heard || "").replace(SAY_FILLER, "").trim();
  const hl = sayLetters(h), hs = saySkel(h);
  if (hl.length < 2) return 0;
  const words = String(name).replace(NAME_JUNK, " ").split(/\s+/).filter(Boolean);
  const cands = [...new Set([name, words.join(" "), words[0], words.slice(0, 2).join(" ")].filter(Boolean))];
  let best = 0;
  for (const c of cands) {
    const cl = sayLetters(c), cs = saySkel(c);
    if (!cl) continue;
    let s = (cs.length >= 2 && hs.length >= 2 ? 0.55 * saySim(hs, cs) : 0) + 0.45 * saySim(hl, cl);
    if (cl === hl) s = 1;
    else if (hl.length >= 3 && cl.startsWith(hl)) s = Math.max(s, 0.9);
    else if (hl.length >= 4 && cl.includes(hl)) s = Math.max(s, 0.8);
    best = Math.max(best, s);
  }
  return best;
}
// Names ranked by sound for what was heard: [{item, score}], best first. weight(item) nudges ties (0..0.1).
function sayRank(heard, items, nameOf, weight = () => 0) {
  return items.map((it) => ({ item: it, score: sayScore(heard, nameOf(it)) + weight(it) }))
    .filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score);
}
// One clear winner: good score and well ahead of the next.
const sayWinner = (ranked) => ranked[0] && ranked[0].score >= 0.78 && (!ranked[1] || ranked[0].score - ranked[1].score >= 0.08) ? ranked[0].item : null;

// ---- What Reid buys (Tyler 12/14): the kanban cards, Innergy's materials and past PO lines. Voice typing gets
// these names wrong ("to bloom hinges"); the catalog fixes the spelling and offers the items to tap. ----
let catalog = null, catalogLoading = null, vocab = null, vocabBySkel = null;
const SAY_STOP = new Set(("a an the and or of to too for in on at by with from this that these those it its is are was be "
  + "i me my we our you your he she they them some any all more most need needs want get got buy order ordered ordering "
  + "please also just like about each per one two three four five six seven eight nine ten dozen hundred thousand "
  + "half quarter inch inches foot feet ft yard yards pack packs box boxes case cases roll rolls pair pairs set sets "
  + "piece pieces sheet sheets bag bags can cans gallon gallons quart quarts big small large medium long short new old "
  + "white black clear gray grey brown silver gold red blue green yellow same other another few lot lots thing things "
  + "stuff shop office job uh um okay ok yes no not do does did have has had will would could should there here what "
  + "which when where who how then than so if but because up down out over under into onto off again way ready today tomorrow").split(/\s+/));
const RANK_KEEP = new Set("white black clear gray grey brown silver gold red blue green yellow long short".split(" "));
const tokLetters = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
function catTokens(name) {
  return String(name).split(/[\s,/()[\]"'*:;+&]+/).map((t) => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "")).filter((t) => /[a-z]/i.test(t) && t.length >= 2);
}
async function loadCatalog() {
  if (catalog) return catalog;
  if (catalogLoading) return catalogLoading;
  catalogLoading = (async () => {
    let rows;
    const cached = await store.get("buyCatalog").catch(() => null);
    if (cached?.rows && Date.now() - cached.at < 12 * 3600e3) rows = cached.rows;
    else { rows = await rpc("reid_buy_phone_items", {}); store.set("buyCatalog", { at: Date.now(), rows }).catch(() => {}); }
    // One entry per name; what Reid really buys (kanban, past POs) wins over the Innergy library.
    const rank = { kanban: 0, po: 1, innergy: 2 }, byName = new Map();
    for (const r of rows || []) {
      const k = String(r.n || "").toLowerCase().trim(); if (!k) continue;
      const had = byName.get(k);
      if (!had || rank[r.s] < rank[had.s] || (!had.v && r.v)) byName.set(k, { ...had, ...r, s: had && rank[had.s] < rank[r.s] ? had.s : r.s });
    }
    vocab = new Map(); vocabBySkel = new Map();
    catalog = [...byName.values()].map((r) => {
      const toks = catTokens(r.n);
      for (const t of toks) {
        const l = tokLetters(t); if (l.length < 2) continue;
        const v = vocab.get(l) || { w: t, n: 0, forms: {} };
        v.n++; v.forms[t] = (v.forms[t] || 0) + 1;
        if (v.forms[t] > (v.forms[v.w] || 0)) v.w = t;
        vocab.set(l, v);
      }
      return { ...r, t: toks.map((x) => ({ l: tokLetters(x), k: saySkel(x) })) };
    });
    for (const [l, v] of vocab) { const k = saySkel(l); if (k.length >= 2) { const a = vocabBySkel.get(k) || []; a.push(l); vocabBySkel.set(k, a); } }
    return catalog;
  })().catch((e) => { catalogLoading = null; throw e; });
  return catalogLoading;
}
// Fix the spelling of Reid's product names in what was heard: "to bloom hinges" -> "2 Blum hinges",
// "rev a shelf" -> "Rev-A-Shelf", "meta box" -> "Metabox". Only words Reid's catalog doesn't know get changed,
// and only to a catalog word that sounds the same.
function spellFix(text) {
  if (!vocab || !text) return { text, fixes: [] };
  const fixes = [];
  let words = String(text).split(/\s+/).filter(Boolean);
  // A spoken number at the start: "to"/"too" -> 2, "for" stays (too often a real word).
  if (words.length > 1 && /^(to|too)$/i.test(words[0])) { fixes.push(`${words[0]} → 2`); words[0] = "2"; }
  const out = [];
  for (let i = 0; i < words.length; i++) {
    // Two or three spoken words that are one name: "tip on" -> Tip-On.
    let joined = false;
    for (const n of [3, 2]) {
      if (i + n > words.length) continue;
      const parts = words.slice(i, i + n), l = parts.map(tokLetters).join("");
      if (parts.some((p) => /\d/.test(p))) continue;
      let v = l.length >= 5 && (vocab.get(l) || vocab.get(l.replace(/^you/, "u"))), fuzzy = false;   // "you line" = Uline
      // Said in pieces and a little off: "blue motion" = Blumotion, "move ento" = Movento, "rich a loo" = Richelieu.
      // Only for names Reid uses a lot, and only when they sound nearly the same; the usual spelling wins.
      if ((!v || v.n < 4) && l.length >= 6) {
        const near = (vocabBySkel.get(saySkel(l)) || []).map((c) => ({ c, v: vocab.get(c), s: saySim(l, c) }))
          .filter((x) => x.v.n >= 4 && x.c[0] === l[0] && (x.s >= 0.72 || (x.v.n >= 15 && x.s >= 0.5))).sort((a, b) => b.v.n - a.v.n || b.s - a.s)[0];
        if (near) { v = near.v; fuzzy = Math.max(near.s, 0.8); }
      }
      // "a pallet" is just "pallet": a join that only drops a little word is no join.
      if (v && parts.some((p) => tokLetters(p) === tokLetters(v.w))) v = null;
      const allWords = parts.every((p) => vocab.has(tokLetters(p)) && tokLetters(p).length >= 4);
      if (v && v.n >= 2 && (!allWords || (fuzzy && fuzzy >= 0.8))) {
        fixes.push(`${parts.join(" ")} → ${v.w}`); out.push(v.w + (parts[n - 1].match(/[.,;:!?]+$/)?.[0] || "")); i += n - 1; joined = true; break;
      }
    }
    if (joined) continue;
    const w = words[i], tail = w.match(/[.,;:!?]+$/)?.[0] || "", l = tokLetters(w);
    if (l.length < 3 || /\d/.test(l) || vocab.has(l) || SAY_STOP.has(l)) { out.push(w); continue; }
    const k = saySkel(l);
    const cands = (vocabBySkel.get(k) || []).map((c) => ({ c, v: vocab.get(c), s: saySim(l, c) }))
      // A plain word is only changed to a name Reid uses a lot, or to one that is nearly the same spelling;
      // never to a much shorter word ("picked" is not "PCD").
      .filter((x) => {
        const ratio = Math.min(l.length, x.c.length) / Math.max(l.length, x.c.length);
        return (x.v.n >= 2 && x.s >= 0.75 && ratio >= 0.6)
          || (x.v.n >= 10 && ratio >= 0.75 && x.c[0] === l[0] && x.s >= (k.length >= 3 ? 0.5 : 0.6));
      })
      .sort((a, b) => b.v.n - a.v.n || b.s - a.s);
    if (cands[0]) { fixes.push(`${w.replace(/[.,;:!?]+$/, "")} → ${cands[0].v.w}`); out.push(cands[0].v.w + tail); }
    else out.push(w);
  }
  return { text: out.join(" "), fixes };
}
// Catalog items that match what was said or typed, best first. vendor: the vendor picked, nudged up.
function itemRank(text, vendor) {
  if (!catalog) return [];
  const words = String(text).split(/\s+/).map(tokLetters);
  const sig = words.filter((l) => l.length >= 3 && !/^\d+$/.test(l) && (!SAY_STOP.has(l) || RANK_KEEP.has(l)));
  const nums = words.filter((l) => /^\d{3,}$/.test(l));   // model / part numbers: "9208", "110"
  if (!sig.length && !nums.length) return [];
  const sk = sig.map(saySkel);
  const vOk = vendorMatcher(vendor);
  const out = [];
  for (const it of catalog) {
    let sum = 0;
    for (let j = 0; j < sig.length; j++) {
      let best = 0;
      for (const t of it.t) {
        if (t.l === sig[j]) { best = 1; break; }
        if (sk[j].length >= 3 && t.k === sk[j]) best = Math.max(best, 0.85);
        else if (sig[j].length >= 4 && t.l.startsWith(sig[j])) best = Math.max(best, 0.8);
      }
      sum += best;
    }
    let s = sig.length ? sum / sig.length : 0;
    for (const d of nums) if (it.t.some((t) => t.l.includes(d)) || String(it.p || "").replace(/\W/g, "").includes(d)) s += sig.length ? 0.35 : 0.8;
    if (s < 0.5) continue;
    if (it.s !== "innergy") s += 0.15;
    if (vOk(it.v)) s += 0.5;   // the vendor picked: their items first (Tyler 12/14: Plunkett MDF came after Jutras)
    out.push({ it, s });
  }
  return out.sort((a, b) => b.s - a.s || a.it.n.length - b.it.n.length).slice(0, 12).map((x) => x.it);
}
// Does a catalog item's vendor text mean the picked vendor? ("Wurth Louis and Company" = "Wurth Louis And Company")
function vendorMatcher(vendor) {
  if (!vendor) return () => false;
  const memo = new Map();
  return (v) => { if (!v) return false; if (!memo.has(v)) memo.set(v, sayScore(v, vendor) >= 0.8 || sayScore(vendor, v) >= 0.8); return memo.get(v); };
}
// What Reid has gotten from this vendor before (kanban cards and past POs first), A-Z.
function vendorItems(vendor) {
  if (!catalog || !vendor) return [];
  const ok = vendorMatcher(vendor);
  return catalog.filter((it) => ok(it.v)).sort((a, b) => (a.s === "innergy") - (b.s === "innergy") || a.n.localeCompare(b.n));
}

// Tap to talk (Tyler 12/14: a push button, not hold): tap once and it listens; it stops by itself when you
// stop talking (quietMs) or after maxMs. Tap again to stop early. Words go into `field`; onDone(text) runs
// when it stops and heard something. fresh: each tap replaces what was said before.
function attachMic(btn, field, onDone, { fresh = false, quietMs = 3500, maxMs = 30000, onLive } = {}) {   // Tyler/Claude 12/28: waits longer (was 1.8s quiet / 8s max) so it doesn't cut off mid-sentence
  let r = null, on = false, tQuiet = null, tMax = null;
  const live = (v) => { on = v; btn.classList.toggle("live", v); onLive?.(v); };
  const stop = () => { clearTimeout(tQuiet); clearTimeout(tMax); if (!on) return; live(false); if (r) { try { r.stop(); } catch {} } };
  const start = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { say("Voice typing isn't available here. Press Windows + H instead.", "warn"); return; }
    if (r) { try { r.abort(); } catch {} }
    r = new SR(); r.lang = "en-US"; r.continuous = true; r.interimResults = true;
    const begin = fresh ? "" : field.value.trim();
    if (fresh) { field.value = ""; field.dispatchEvent(new Event("input")); }
    let heard = "";
    r.onresult = (e) => {
      let now = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) heard += e.results[i][0].transcript + " "; else now += e.results[i][0].transcript;
      }
      field.value = [begin, heard.trim(), now.trim()].filter(Boolean).join(" ");
      field.dispatchEvent(new Event("input"));
      clearTimeout(tQuiet); tQuiet = setTimeout(stop, quietMs);   // quiet for a moment after talking: done
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        openMic().catch(() => {});
        say("One time only: allow the microphone in the tab that just opened, then tap 🎤 again. (Or press Windows + H.)", "warn");
      } else if (e.error !== "no-speech" && e.error !== "aborted") say(`Microphone: ${e.error}. Try Windows + H.`, "warn");
    };
    r.onend = () => { r = null; clearTimeout(tQuiet); clearTimeout(tMax); if (on) live(false); if (heard.trim()) onDone?.(field.value.trim()); };
    r.start();
    live(true);
    tQuiet = setTimeout(stop, Math.max(quietMs, 5000));   // nothing said at all: give up after a few seconds
    tMax = setTimeout(stop, maxMs);
  };
  btn.addEventListener("click", (e) => { e.preventDefault(); on ? stop() : start(); });
  return btn;
}
// The big mic used inside a question card.
function cardMic(field, onDone, opts = {}) {
  field.dataset.nomic = "1";
  const lbl = el("b", { textContent: "Tap to talk" });
  const sub = el("small", { textContent: "It listens until you pause a moment." });
  return el("div", { className: "talk" },
    attachMic(el("button", { type: "button", className: "mic", title: "Tap and talk. It stops by itself." }, el("span", { className: "mic-ico", textContent: "🎤" })), field, onDone,
      { ...opts, onLive: (v) => { lbl.textContent = v ? "Listening…" : "Tap to talk"; sub.textContent = v ? "Tap again to stop" : "It listens until you pause a moment."; } }),
    el("div", { className: "talk-txt" }, lbl, sub));
}
// Spoken answer to a question card (Tyler 12/14): never moves on by itself. The best match is marked
// "I heard this" and the buyer taps it to go on. A card can handle voice itself (wz.onVoice).
function voiceAnswer(text) {
  const live = chatLive();
  if (!live || !wz || !text) return;
  if (WZ_ORDER[wz.i] === "buy" && saysBought(text)) { $("chatText").value = ""; grow($("chatText")); boughtIt(); return; }
  if (wz.onVoice) { $("chatText").value = ""; grow($("chatText")); wz.onVoice(text); return; }
  live.querySelectorAll(".big-opt.heard").forEach((b) => b.classList.remove("heard"));
  const opts = [...live.querySelectorAll(".big-opt:not(:disabled)")];
  const top = sayRank(text, opts, (b) => b.querySelector("b")?.textContent || "")[0];
  if (top && top.score >= 0.6) {
    top.item.classList.add("heard"); top.item.scrollIntoView({ block: "nearest" });
    $("chatText").value = ""; grow($("chatText"));
    $("wizHelp").textContent = `I heard "${text}". Tap it if that's right.`; show("wizHelp");
    return;
  }
  const box = live.querySelector("input:not([hidden]), textarea:not([hidden])");
  if (box) { box.value = text; box.focus(); $("chatText").value = ""; grow($("chatText")); $("wizHelp").textContent = `I heard "${text}". Fix it if needed, then go on.`; show("wizHelp"); return; }
  $("wizHelp").textContent = `I heard "${text}". Tap an answer, or tap ↑ to send what I heard.`; show("wizHelp");
}
// Tyler 12/14: a tap-to-talk mic on every box you fill in with words. Each one gets a small 🎤 beside it;
// what's heard goes in the box to check. One-line boxes in the question cards also get ✓ (same as pressing Enter), since some
// questions only take the answer on Enter. Number, date, email, card-digit and item-table boxes are left alone.
function wantsMic(f) {
  if (f.dataset.nomic || f.closest(".inp-mic, .lines, #sayLines, .talk, .chat-input")) return false;
  if (f.tagName === "TEXTAREA") return true;
  const t = (f.getAttribute("type") || "text").toLowerCase();
  return (t === "text" || t === "search") && f.inputMode !== "numeric" && f.inputMode !== "decimal" && !(f.maxLength > 0 && f.maxLength <= 6);
}
function addMics(root) {
  if (!(root instanceof Element)) return;
  const fields = root.matches?.("input, textarea") ? [root] : [...root.querySelectorAll("input, textarea")];
  for (const f of fields) {
    if (!wantsMic(f) || !f.parentNode) continue;
    const wrap = el("div", { className: "inp-mic" });
    f.replaceWith(wrap);
    const mic = el("button", { type: "button", className: "mini-mic", title: "Tap and talk. It stops by itself.", textContent: "🎤" });
    const ok = f.tagName === "INPUT" && f.closest("#chatLog") ? el("button", { type: "button", className: "mini-ok", title: "Use this (same as Enter)", textContent: "✓", hidden: !f.value.trim(),
      onclick: () => { f.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); } }) : null;
    if (ok) f.addEventListener("input", () => { ok.hidden = !f.value.trim(); });
    wrap.append(f, attachMic(mic, f, () => { f.focus(); if (ok) ok.hidden = !f.value.trim(); }, { quietMs: f.tagName === "TEXTAREA" ? 3500 : 3000, maxMs: 30000 }), ...(ok ? [ok] : []));
  }
}
addMics(document.body);
new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) addMics(n); }).observe(document.body, { childList: true, subtree: true });
// The chat box mic: outside the questions, what was heard stays in the box to check before sending.
attachMic($("chatMic"), $("chatText"), (t) => { grow($("chatText")); if (chatLive()) voiceAnswer(t); });   // Tyler/Claude 12/17: tapping again adds to what's in the box (was erasing it); same as every other 🎤
attachMic($("mic"), $("said"), () => understand(), { quietMs: 3500, maxMs: 60000, onLive: micLive });
// Tyler/Claude 12/17: Enter in the tap-to-talk box sends it (same as "Turn into items"); Shift+Enter still makes a new line.
$("said").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!$("understand").disabled) understand(); } });

let rawSaid = null;
async function understand() {
  const text = $("said").value.trim();
  if (!text) { say("Say or type what you ordered first.", "warn"); return false; }
  $("understand").disabled = true; $("understand").textContent = "Claude is checking…";
  try {
    const r = await service({ action: "parse_text", text, vendor: current?.vendor || "" });
    const stock = current?.purpose !== "job";
    if (!r.parsed) {
      sayLines = [{ description: text.slice(0, 300), vendor_part_number: "", qty: 1, unit_cost: 0, unit: "each", kanban: false }];
      say(r.warning || "Saved as one item.", "warn");
    } else {
      const p = r.parsed;
      if (p.cleaned_text && p.cleaned_text.trim() !== text) { rawSaid = text; $("said").value = p.cleaned_text.trim(); }
      $("fixes").replaceChildren();
      if (p.fixes?.length) {
        const u = el("button", { className: "link", textContent: "Undo" });
        u.onclick = () => { if (rawSaid) $("said").value = rawSaid; rawSaid = null; show("fixes", false); };
        $("fixes").append(el("div", { textContent: "Claude fixed: " + p.fixes.join(" · ") }), u);
      }
      show("fixes", !!p.fixes?.length);
      sayLines = p.lines.map((l) => toLine(l, stock));
      if (p.vendor_order_number) $("manualOrder").value = p.vendor_order_number;
      if (p.expected_date) $("manualDate").value = p.expected_date;
      if (current?.mode === "quick" || p.ordered) $("alreadyOrdered").checked = true;
      if (p.job_number && current && !current.job) {
        const hit = jobsCache.find((j) => j.job_number === p.job_number.toUpperCase()) || jobsCache.find((j) => j.job_number.endsWith("-" + p.job_number.replace(/\D/g, "")));
        if (hit) { current = { ...current, job: hit.job_number, job_name: hit.name || "", customer: hit.customer_name || "" }; await store.set("currentPO", current); renderIssued(); }
      }
      $("questions").textContent = p.questions.length ? "Check: " + p.questions.join(" · ") : "";
      show("questions", p.questions.length > 0);
      say(`Got ${sayLines.length} item${sayLines.length === 1 ? "" : "s"}. Check them, then Save.`);
    }
    renderSayLines();
    return true;
  } catch (e) { say(e.message, "bad"); return false; }
  finally { $("understand").disabled = false; $("understand").textContent = "Turn into items"; }
}
$("understand").onclick = understand;

// Tyler 12/14: Save "did nothing": the reason went to the top of the panel, out of sight. Say it by the button.
function saveWarn(text) {
  say(text, "warn");
  $("saveWarn").textContent = text; show("saveWarn", !!text);
  if (text) $("saveWarn").scrollIntoView({ block: "center", behavior: "smooth" });
}
$("saveSaid").onclick = async () => {
  saveWarn("");
  if (!$("said").value.trim() && !clean(sayLines).length) {
    // Tyler 12/14: on the phone it's about getting the number and getting it done, but it needs at least a short
    // description. Item numbers and prices can come later: the order filler adds them from the vendor's email / scans.
    saveWarn(current.mode === "quick" ? "Give it at least a short description, like \"MDF for Lockwood\". Item numbers and prices can come later: I fill them in from the vendor's email or the scans."
      : "Tell me what you ordered first: tap 🎤 and say it, or type it in the box above.");
    $("said").focus(); return;
  }
  if (!clean(sayLines).length && !(await understand())) { if ($("fixes").hidden && !clean(sayLines).length) saveWarn("I couldn't turn that into items. Check the box above, then Save again."); return; }
  const good = clean(sayLines);
  if (!good.length) { saveWarn("Add at least one item."); return; }
  if (current.purpose === "job" && !current.job && !current.skipJob) {
    // Tyler 12/14: ask, but let them skip it; it gets filled in later and doesn't hold anything up.
    saveWarn("Which job is this for? Pick it, then Save.");
    const w = $("saveWarn");
    w.append(" ", el("button", { className: "link", type: "button", textContent: "Skip, fill in later",
      onclick: () => { current.skipJob = true; saveWarn(""); $("saveSaid").click(); } }));
    $("issuedJobBtn").click(); return;
  }
  $("saveSaid").disabled = true;
  try {
    const ordered = $("alreadyOrdered").checked;
    const r = await rpc("reid_buy_set_lines", { p_po: current.po_id, p: {
      lines: good, job_number: current.job || "", work_order: current.wo || "",
      vendor_order_number: $("manualOrder").value.trim(), expected_at: $("manualDate").value, ordered,
      reason: current.mode === "quick" ? "Phone / quick order filled in" : "Lines filled in by buyer",
    } });
    if (r.status === "ordered") await markOrdered($("manualOrder").value.trim());
    else if (current.mode === "quick") {   // Tyler/Claude 12/30 (#5): once it's saved, clear it. It stays in the list below, open.
      const po = { ...current, total: Number(r.subtotal || 0) || current.total }, open0 = (await store.get("openPOs")) || {};
      await clearForNew(`${po.po_number} is saved (${money(r.subtotal)}). It isn't marked ordered yet. To mark it, open it from your recent orders.`);
      if (open0[po.po_id]) { const o = (await store.get("openPOs")) || {}; o[po.po_id] = open0[po.po_id]; await store.set("openPOs", o); }
      loadRecent();
    } else say(`${current.po_number} saved (${money(r.subtotal)}). Not marked ordered yet.`);
  } catch (e) { say(e.message, "bad"); saveWarn(`Didn't save: ${e.message}`); }
  finally { $("saveSaid").disabled = false; }
};

// "Check now" (Tyler 12/14): look in the emails and new scans for this PO right away.
async function checkFillNow(btn) {
  if (!current?.po_number) return;
  const was = btn.textContent; btn.disabled = true; btn.textContent = "Checking emails & scans… (up to a minute)";
  try {
    const r = await poFill({ action: "check", po: current.po_number });
    const got = (r.results || []).filter((x) => x.filled?.length || x.flag);
    const msg = got.length ? got.map((x) => `${x.filled?.length ? `Filled ${x.filled.join(", ")}` : ""}${x.flag ? ` ${x.flag}` : ""} (from ${x.from === "scan" ? `scan ${x.file}` : `email "${x.subject}"`})`).join(" · ")
      : `Nothing new about ${current.po_number} yet.`;
    say(`${msg}${r.still_missing?.length ? ` Still missing: ${r.still_missing.join(", ")}.` : " Nothing missing now."}`, got.length ? "ok" : "warn");
  } catch (e) { say(`Couldn't check: ${e.message}`, "bad"); }
  finally { btn.disabled = false; btn.textContent = was; }
}
$("checkFill").onclick = () => checkFillNow($("checkFill"));
// Expected date: starts on today (pickups are usually today); change it if it's another day.
$("dateToday").onclick = () => { $("manualDate").value = todayStr(); };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

let boughtAt = 0;
async function markOrdered(orderNo, r = {}) {
  const already = current.status === "ordered";
  const f = r.found || {};
  if (!already) boughtAt = Date.now();
  if (Number(f.total) > 0) current = { ...current, total: Number(f.total) };
  const vendorNow = r.vendor_changed?.to || current.vendor;
  current = { ...current, status: "ordered", vendor_order_number: orderNo || current.vendor_order_number, vendor: vendorNow, finishing: false };
  if (!already) {   // Tyler 12/7: "Hey, you bought this. It's purchased." One clear message, not a quiet status line.
    coRun++; show("coStop", false); show("coReady", false); show("coPlace", false);
    $("coStatus").textContent = "Purchased ✓";
    const row = (k, v) => v ? el("div", { className: "row" }, el("span", { textContent: k }), el("b", { textContent: v })) : null;
    chatBubble("claude", el("div", { className: "bought" },
      el("div", { className: "bought-h", textContent: `✓ Purchased: ${current.po_number}` }),
      row("Vendor", vendorNow),
      row("Order #", orderNo),
      row("Total", Number(f.total) > 0 ? money(f.total) : ""),
      row("Arriving", f.expected_date ? new Date(f.expected_date + "T12:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }) : ""),
      r.vendor_changed ? el("div", { className: "bought-note", textContent: `Bought at ${r.vendor_changed.to}, not ${r.vendor_changed.from}: the PO now says ${r.vendor_changed.to}.` }) : null,
      el("div", { className: "bought-note", textContent: r.byHand && !orderNo ? "Items, photos and part numbers are saved. I'm looking up the order number now. Nothing else for you to do." : "Saved on the PO. It goes to Innergy and accounting from here." })));
  }
  if (current.paid_with_source !== "buyer") {   // the card may already be on the PO (read at Place order): don't ask again
    const pr = await select(`purchase_orders?id=eq.${current.po_id}&select=paid_with,paid_with_source`).catch(() => null);
    if (pr?.[0]?.paid_with) current = { ...current, paid_with: pr[0].paid_with, paid_with_source: pr[0].paid_with_source };
  }
  await store.set("currentPO", current);
  const open = (await store.get("openPOs")) || {};
  delete open[current.po_id]; await store.set("openPOs", open);
  tellOpen = false;
  renderIssued();
  if (!poDone(current)) say(current.paid_with ? `${current.po_number} is ordered. Claude read card ··${current.paid_with}: tap it to confirm.`
    : `${current.po_number} is ordered. Tap the card you paid with.`);
}
$("captureNow").onclick = async () => {
  const t = await activeTab();
  if (t?.id) await captureOrder(t.id, { fromCheckout: true });
};
// ---------------- one clean finish (Tyler 12/8) ----------------
// Every way an order ends (bought, voided, bought somewhere else, fixed by hand) goes through clearForNew: the chat,
// the cart, the questions and the checkout notes all go, the panel is back on the start screen ready for the next
// purchase, and one short line says what happened, so nobody wonders whether it went through.
const boughtNote = (c) => `✓ ${c.po_number} is purchased${c.vendor ? ` at ${c.vendor}` : ""}`
  + `${c.vendor_order_number ? ` · order ${c.vendor_order_number}` : ""}${Number(c.total) > 0 ? ` · ${money(c.total)}` : ""}. All saved, nothing more to do.`;
async function clearForNew(note = "", kind = "") {
  const id = current?.po_id;
  store.del("resume").catch(() => {});
  if (coWorking()) coStop("");
  clearTimeout(clearTimer); clearTimer = null; clearFor = null;
  if (wz) { closeWiz(); wz = null; }
  coHome(); $("chatLog").replaceChildren(); setMode("cart");
  const open = (await store.get("openPOs")) || {}; if (id && open[id]) { delete open[id]; await store.set("openPOs", open); }
  const spare = await store.get("sparePO"); if (id && spare?.po_id === id) await store.del("sparePO");
  if (note) { const b = chatBubble("claude", el("div", { className: kind === "bought" ? "bought done-line" : "done-line", textContent: note }));
    setTimeout(() => b.remove(), 12000); }   // Tyler 12/17: the "purchased" line goes away by itself
  await resetForm();
  if (note) chatHello();
  say("");
}
// Ask the database what really happened to the PO on screen. Returns false if it cleared the panel.
let settling = false, lastSettle = 0;
async function settleCurrent() {
  if (!current?.po_id || settling || coWorking() || capturing || buying) return true;
  settling = true; lastSettle = Date.now();
  try {
    const id = current.po_id;
    const [rows, pay] = await Promise.all([
      select(`reid_buy_recent?id=eq.${id}&limit=1`).catch(() => null),
      select(`purchase_orders?id=eq.${id}&select=paid_with,paid_with_source`).catch(() => null)]);
    const row = rows?.[0];
    if (!row || current?.po_id !== id) return true;
    const before = current.status;
    current = { ...current, status: row.status, vendor: row.vendor || current.vendor,
      vendor_order_number: row.vendor_order_number || current.vendor_order_number || "",
      total: Number(row.total) > 0 ? Number(row.total) : current.total,
      paid_with: pay?.[0]?.paid_with ?? current.paid_with, paid_with_source: pay?.[0]?.paid_with_source ?? current.paid_with_source };
    await store.set("currentPO", current);
    if (current.status === "cancelled") { await clearForNew(`${current.po_number} was voided. Nothing was ordered on it.`); return false; }
    const fresh = Date.now() - boughtAt < 15000;   // the green "Purchased" box just went up: let autoClear show it first
    if (poDone(current) && !fresh && keepOpen !== id) { await clearForNew(boughtNote(current), "bought"); return false; }
    if (current.status !== before && screenNow === "issued") renderIssued();
    return true;
  } finally { settling = false; }
}
// Coming back to the panel (another tab, another window) checks again, so it never shows an order as still open.
const settleSoon = () => { if (current && Date.now() - lastSettle > 5000) settleCurrent(); };
window.addEventListener("focus", settleSoon);
document.addEventListener("visibilitychange", () => { if (!document.hidden) settleSoon(); });
// Void: answering "Don't need it" in the chat IS the go-ahead, so no second box. A PO that was really ordered
// (maybe at another site) is never voided: it says so and clears.
async function voidCurrent() {
  if (!current?.po_id) return;
  const n = current.po_number;
  if (!(await settleCurrent()) || !current) return;   // it was already bought or voided: settle cleared it
  if (!["draft", "waiting_approval", "approved"].includes(current.status)) { await clearForNew(boughtNote(current), "bought"); return; }
  try {
    await rpc("reid_buy_void", { p_po: current.po_id, p_reason: "Didn't need it" });
    await clearForNew(`${n} is voided. Nothing was ordered on it.`);
  } catch (e) {
    if (/already/i.test(e.message) && !(await settleCurrent())) return;
    say(e.message, "bad");
  }
}
let voidArm = 0;
$("voidPo").onclick = () => {   // the button on the PO screen: tap twice so a stray tap can't void
  if (Date.now() - voidArm > 4000) { voidArm = Date.now(); $("voidPo").textContent = "Tap again to void"; setTimeout(() => { $("voidPo").textContent = "Void (didn't order)"; }, 4000); return; }
  voidArm = 0; $("voidPo").textContent = "Void (didn't order)"; voidCurrent();
};
// Start over (Tyler 12/7): clears the cart reader, the questions, the chat and the PO screen. A PO number that was
// handed out but never ordered is kept: the next Get PO reuses it (the old record stays as a void).
async function startOver() {
  if (coWorking()) coStop("Stopped.");
  if (current?.po_id && !(await settleCurrent())) return;
  if (current?.status === "ordered") { await clearForNew(boughtNote(current), "bought"); return; }
  const keep = current?.po_id && ["approved", "waiting_approval"].includes(current.status) ? { po_id: current.po_id, po_number: current.po_number } : null;
  if (keep) await store.set("sparePO", keep);
  await clearForNew();
  const spare = keep || await store.get("sparePO");
  say(spare ? `Cleared. ${spare.po_number} wasn't used, so your next Get PO gets that number.` : "Cleared. Open a cart and tap Read cart.");
}
$("startOver").onclick = startOver;
$("newPo").onclick = () => { say(""); startOver(); };
async function resetForm() {
  current = null; tellOpen = false; buyChosen = null; await store.del("currentPO");
  $("coLog").replaceChildren(); $("coStatus").textContent = ""; show("coBox", false);
  gatherKey = null; gathered = {}; show("gathering", false); show("askBox", false);
  lines = []; sayLines = []; lastCart = null; renderLines(); renderSayLines();
  $("tax").value = 0; $("shipping").value = 0; $("said").value = ""; $("manualOrder").value = ""; $("manualDate").value = todayStr();
  pick = { job: null, wo: null, later: false };
  requester = null; $("reqOther").value = ""; $("repairFor").value = ""; renderReq(); coStop("");
  document.querySelectorAll("input[name=purpose]").forEach((r) => { r.checked = false; });
  renderFor();
  $("notes").value = ""; show("notes", false); show("noteToggle");
  $("readCart").textContent = "Read cart";
  ["cartNotes", "cartDone", "questions", "fixes", "claudeTips", "askAnswer"].forEach((id) => show(id, false));
  askPrev = []; askRemember = null; cartHist = undefined; $("askClaude").placeholder = "✦ Ask Claude about this order…";
  checkSeq++; $("askClaude").value = "";
  if (site?.manual) { site = null; refreshSite(); }
  screen("home");
}

// ---------------- my POs (anything missing info floats up with a Finish button) ----------------
async function loadRecent() {
  if (!me) return;
  const rows = await select(`reid_buy_recent?buyer_id=eq.${me.person_id}&order=issued_at.desc&limit=15`).catch(() => []);
  const label = { approved: "not ordered yet", waiting_approval: "needs approval", ordered: "ordered", received: "received", partially_received: "part received", cancelled: "void" };
  const attn = (r) => r.needs_info && r.status !== "cancelled";
  rows.sort((a, b) => attn(b) - attn(a));
  $("recent").replaceChildren(...rows.map((r) => {
    let pillTxt = r.line_count == 0 && r.status !== "cancelled" ? "what was ordered?" : (label[r.status] || r.status);
    let pillCls = r.line_count == 0 && r.status !== "cancelled" ? "info" : r.status;
    if (r.innergy_state === "conflict") { pillTxt = "Innergy # clash"; pillCls = "clash"; }
    const li = el("li", { className: attn(r) ? "attn" : "" },
      el("div", { className: "r-main" },
        el("div", { className: "r-top" }, el("span", { className: "r-po", textContent: r.po_number }), el("span", { className: "r-amt", textContent: r.line_count == 0 && !Number(r.total) ? "—" : money(r.total) })),
        el("div", { className: "r-sub" }, el("span", { className: "r-ven", textContent: [r.vendor, r.job_number].filter(Boolean).join(" · ") }), el("span", { className: `pill ${pillCls}`, textContent: pillTxt }))));
    // Tyler/Claude 12/30 (#5): a saved order that isn't marked ordered can be opened again from here.
    if ((attn(r) || r.status === "approved") && r.id !== current?.po_id) {
      const b = el("button", { className: "chip strong", textContent: attn(r) ? "Finish" : "Open" });
      b.onclick = async () => {
        current = { po_id: r.id, po_number: r.po_number, status: r.status, total: r.total, mode: r.quick ? "quick" : "cart", finishing: true,
          domain: r.site_domain, vendor: r.vendor, job: r.job_number || "", wo: "", purpose: r.purpose, issued_at: r.issued_at };
        await store.set("currentPO", current); renderIssued();
      };
      li.append(b);
    }
    // Tyler 12/31: bought it yourself, or it was voided by the clock and you really did buy it: say so from the list too.
    const lately = Date.now() - Date.parse(r.issued_at || 0) < 14 * 864e5 && /^PO-\d+$/.test(r.po_number);
    if (Number(r.line_count) > 0 && (r.status === "approved" || (r.status === "cancelled" && lately)) && r.id !== current?.po_id) {
      const b = el("button", { className: "chip", textContent: r.status === "cancelled" ? "I did buy this" : "✓ I checked out" });
      let arm = 0;
      b.onclick = async () => {   // a small button in a list: two taps, so a stray one can't mark it
        if (Date.now() - arm > 4000) { arm = Date.now(); b.textContent = "Tap again: it's bought"; setTimeout(() => { if (b.isConnected && !buying) b.textContent = r.status === "cancelled" ? "I did buy this" : "✓ I checked out"; }, 4000); return; }
        if (current?.po_id && current.status !== "ordered") { say(`Finish ${current.po_number} first, or tap Start another.`, "warn"); return; }
        current = { po_id: r.id, po_number: r.po_number, status: r.status, total: r.total, mode: "cart", domain: r.site_domain, vendor: r.vendor,
          job: r.job_number || "", wo: "", purpose: r.purpose, issued_at: r.issued_at };
        buyChosen = r.id; await store.set("currentPO", current); renderIssued(); boughtIt();
      };
      li.append(b);
    }
    return li;
  }));
  show("recentEmpty", !rows.length);
  const open = (await store.get("openPOs")) || {};
  for (const r of rows) if (open[r.id] && r.status !== "approved") delete open[r.id];
  await store.set("openPOs", open);
  if (current) {
    const mine = rows.find((r) => r.id === current.po_id);
    if (mine && mine.status !== current.status) settleCurrent();
  }
}

// ---------------- messages from the background ----------------
chrome.runtime.onMessage.addListener((m) => {
  if (m.type === "auth-changed") init();
  if (m.type === "auth-error") say(m.message, "bad");
  if (m.type === "po-ordered" && current?.po_id === m.po_id) markOrdered(m.found?.vendor_order_numbers?.join(" / ") || "", { found: m.found, vendor_changed: m.vendor_changed });
  else if (m.type === "po-ordered") loadRecent();
  if ((m.type === "gather-progress" || m.type === "gather-done") && m.key && m.key === gatherKey) {
    gathered = m.items || {};
    showGather({ done: m.type === "gather-done" ? m.total : m.done, total: m.total, finished: m.type === "gather-done" });
    if (!lines.some((l) => l._edit)) renderLines();
    if (screenNow === "issued") renderAsk();
  }
  if (m.type === "paid-read" && current?.po_id === m.po_id && current.paid_with_source !== "buyer") {
    current = { ...current, paid_with: m.paid_with, paid_with_source: "checkout" };
    store.set("currentPO", current); renderIssued();
  }
  if (m.type === "capture-error") say(`Couldn't catch the confirmation: ${m.message}. Say or type what you ordered instead.`, "warn");
});

renderLines();
init();
// ---------------- Updates and pick-up-where-you-left-off (Tyler 12/15) ----------------
// The screens come from reidshop.com/buy (GitHub). When a fix is pushed, every open Reid Buy reloads with it, even in
// the middle of an order: it saves where you are first (store, cart lines, answers, PO, the question on screen) and
// puts you right back. Never while Claude is in the middle of a step on the store page; it waits for that step.
// Card numbers, passwords and codes are never saved (they never come into these screens at all).
const RESUME_MAX = 2 * 3600e3;
function snapWz() {
  if (!wz) return null;
  return JSON.parse(JSON.stringify(wz, (k, v) => (typeof v === "function" || v instanceof Promise || k === "codeFirst") ? undefined : v));
}
async function saveResume(why = "") {
  if (!me) return;
  const snap = {
    at: Date.now(), why, screen: screenNow, mode, site, lines, sayLines, lastCart, pick, requester, gatherKey,
    purpose: purpose(), notes: $("notes").value, repairFor: $("repairFor").value, tax: $("tax").value, shipping: $("shipping").value,
    wz: snapWz(), wzLive: !!chatLive() && !!wz, po_id: current?.po_id || null,
    checkout: coWorking() || !!coPlaceFor || (!!current && WZ_ORDER[wz?.i] === "buy" && !!chatLive()),
  };
  await store.set("resume", snap).catch(() => {});
}
async function resumeIfSaved() {
  const r = await store.get("resume").catch(() => null);
  if (!r) return false;
  await store.del("resume").catch(() => {});
  if (Date.now() - r.at > RESUME_MAX) return false;
  if ((r.po_id || null) !== (current?.po_id || null)) return false;   // a different order now
  if (current?.status === "ordered") return false;
  const back = () => chatBubble("claude", el("div", { textContent: "✓ Reid Buy was just updated with a fix. Picking up where you left off." }));
  if (current) {   // a PO is out: its screen comes back by itself; carry on with checkout if it was running
    if (r.checkout && current.mode === "cart") {
      lines = r.lines?.length ? r.lines : lines; lastCart = r.lastCart || lastCart;
      setTimeout(() => { back(); buyChosen = current.po_id; runCheckout(); }, 600);
    } else if (r.wzLive) setTimeout(back, 600);
    return true;
  }
  if (!r.wz && r.screen !== "build") return false;
  mode = r.mode || "cart"; site = r.site; lines = r.lines || []; sayLines = r.sayLines || []; lastCart = r.lastCart;
  pick = r.pick || { job: null, wo: null, later: false }; requester = r.requester || null; gatherKey = r.gatherKey || gatherKey;
  setMode(mode); screen("build");
  document.querySelectorAll("input[name=purpose]").forEach((x) => { x.checked = x.value === r.purpose; });
  $("notes").value = r.notes || ""; $("repairFor").value = r.repairFor || ""; $("tax").value = r.tax || ""; $("shipping").value = r.shipping || "";
  renderLines(); renderReq(); renderFor(); showVendor();
  if (r.wz && r.wzLive) {
    wz = r.wz; wz.codeFirst = null;
    if (!wz.quick) activeTab().then((t) => { if (wz && !wz.cartTab) wz.cartTab = t?.id; });
    coHome(); $("chatLog").replaceChildren();
    show("wiz"); document.body.classList.add("chatting");
    back();
    wzRender();
  } else back();
  return true;
}
let updating = false, updateHeld = 0;
async function updateIfNewer(why = "", force = false) {
  if (updating) return;
  let v = "";
  try { v = (await (await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" })).json()).v || ""; } catch { return; }
  if (!v || !WEB_VERSION || v === WEB_VERSION) return;
  const busy = (jobBusy || finder.running) && !signGateEl; if (!busy) updateHeld = 0; else updateHeld ||= Date.now();   // filling carts or looking up prices: wait for it, 20 minutes at most
  if (coWorking() || tkPending || (busy && Date.now() - updateHeld < 20 * 60000)) { setTimeout(() => updateIfNewer(why), 5000); return; }   // Claude is mid-step on the store page
  // Never loop: if the last try for this version came back with the old copy (GitHub can take a minute), wait.
  const tried = await store.get("updateTry").catch(() => null);
  if (!force && tried?.v === v && Date.now() - tried.at < 3 * 60000) return;
  if (force && tried?.v === v && Date.now() - tried.at < 20000) return;
  updating = true;
  await store.set("updateTry", { v, at: Date.now() }).catch(() => {});
  await saveResume(why || `update to ${v}`);
  // Tyler/Claude 12/17 (fix-it #20): tell people it's updating, instead of the panel just blinking. The "just updated" note shows after the reload.
  const ov = document.createElement("div"); ov.className = "updating-ov";
  ov.innerHTML = '<div class="updating-box"><div class="updating-spin">⏳</div><b>Hang tight, we\'re updating Reid Buy</b><div>A fix just landed. This takes a few seconds, and you\'ll pick up right where you were.</div></div>';
  document.body.append(ov);
  await sleep(1800);
  const u = new URL(location.href); u.searchParams.set("t", Date.now()); location.replace(u.href);   // a fresh copy, not the cached one
}
// Checked when a fix lands (fixCheckDone), when the panel comes back into view, and once a minute (a tiny file, free).
updateIfNewer();
setInterval(updateIfNewer, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) updateIfNewer(); });

// ---------------- Claude can use the panel (Tyler 12/11) ----------------
// Claude drives the store tab with Claude in Chrome, but Chrome won't let it see or click a side panel.
// relay.js (in the store tab) passes Claude's requests here. Only while the buyer has it switched on (2 hours),
// with a bar at the top saying so. It uses the same buttons a person does: no back doors.
const DRIVE_MS = 2 * 60 * 60 * 1000;
async function driveUntil() { return (await chrome.storage.local.get("claudeDriveUntil")).claudeDriveUntil || 0; }
// Tyler 12/11: the switch was buried in the menu. When Claude asks while it's off, the bar offers it right at the top.
let driveAsked = 0;
async function showDriving() {
  const on = (await driveUntil()) > Date.now(), asked = !on && Date.now() - driveAsked < 10 * 60000;
  show("drivingBar", on || asked);
  $("driveText").textContent = on ? "✦ Claude can see and click this panel" : "✦ Claude is asking to see and click this panel";
  show("driveOff", on); show("driveOn", asked);
}
async function driveStart() {
  await chrome.storage.local.set({ claudeDriveUntil: Date.now() + DRIVE_MS });
  show("menu", false); driveAsked = 0; showDriving();
  say("Claude can now see and click this panel for 2 hours. Tap Stop at the top to end it.");
}
$("claudeDrive").onclick = driveStart;
$("driveOn").onclick = driveStart;
$("driveOff").onclick = async () => { await chrome.storage.local.set({ claudeDriveUntil: 0 }); driveTab = null; showDriving(); };
showDriving(); setInterval(showDriving, 30000);

const visible = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length) && !e.closest("[hidden]");
function driveLook() {
  let n = 0; const controls = [];
  document.querySelectorAll("[data-cn]").forEach((e) => e.removeAttribute("data-cn"));
  for (const e of document.querySelectorAll("button, a[href], input, textarea, select, [role=button], label.opt, .choice")) {
    if (!visible(e) || e.disabled) continue;
    if (e.closest("#drivingBar")) continue;
    e.setAttribute("data-cn", String(++n));
    const kind = e.tagName === "INPUT" ? (e.type || "text") : e.tagName.toLowerCase();
    const label = (e.innerText || e.value || e.placeholder || e.getAttribute("aria-label") || e.title || "").trim().replace(/\s+/g, " ").slice(0, 120);
    const it = { n, kind, label };
    if (["checkbox", "radio"].includes(e.type)) it.checked = e.checked;
    if (["text", "search", "number", "email", "textarea"].includes(kind) && e.value) it.value = e.value.slice(0, 200);
    controls.push(it);
  }
  const text = (document.body.innerText || "").replace(/\n{3,}/g, "\n\n").slice(0, 8000);
  return { version: chrome.runtime.getManifest().version, text, controls };
}
async function driveDo(cmd) {
  if ((await driveUntil()) < Date.now()) { driveAsked = Date.now(); showDriving(); return { error: "Claude isn't switched on in Reid Buy. The panel now shows a 'Let Claude in' button at the top: ask the buyer to tap it." }; }
  if (cmd.op === "look") return driveLook();
  const e = document.querySelector(`[data-cn="${Number(cmd.n)}"]`);
  if (!e || !visible(e)) return { error: `No control ${cmd.n} on screen now. Look again.`, ...driveLook() };
  e.scrollIntoView({ block: "center" });
  e.classList.add("claude-hit"); setTimeout(() => e.classList.remove("claude-hit"), 1200);
  if (cmd.op === "click") e.click();
  else if (cmd.op === "type") {
    e.focus(); e.value = String(cmd.text ?? "");
    e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true }));
    if (cmd.enter) e.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  } else return { error: `Unknown op ${cmd.op}. Use look, click or type.` };
  await sleep(Number(cmd.wait) || 800);
  return driveLook();
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (m.type !== "claude-drive") return;
  (async () => {
    // Follow Claude's tab and bring it to the front, so the buyer watches the same page the panel works on.
    if (sender.tab?.id && sender.tab.id !== driveTab && (await driveUntil()) > Date.now()) {
      driveTab = sender.tab.id;
      await chrome.tabs.update(driveTab, { active: true }).catch(() => {});
      refreshSite?.();
    }
    return driveDo(m.cmd || {});
  })().then(reply, (err) => reply({ error: String(err?.message || err) }));
  return true;
});

// ---------------- 🔧 Fix it (Tyler 12/15) ----------------
// "A little button that opens up: did I say I need to add this feature or fix this feature, and then it does it."
// The request goes to Supabase (fix_requests) with what's on screen; Tyler gets a push; Claude on Tyler's PC picks it
// right away (GitHub issue -> cloud fixer), fixes these screens in reid-shop/buy and bumps the version, and every open
// Reid Buy reloads itself with the fix and picks up where it was (updateIfNewer above).
// Reid Buy also watches itself: an error, a question left sitting a long time, or a dead end asks "Want it fixed?".
const fixErrs = [];                 // last few problems seen, sent along with a request
let fixKind = "fix", fixAskWhy = "", fixAskedAt = 0;
const fixDeclined = new Set();      // "No" means don't ask about that again today
function fixContext() {
  const key = wz && wz.i >= 0 ? WZ_ORDER[wz.i] : null;
  const txt = (id) => ($(id)?.innerText || "").replace(/\s+/g, " ").trim();
  return {
    version: chrome.runtime.getManifest().version, at: new Date().toISOString(),
    screen: screenNow, mode, question_key: key, question: key ? txt("wizQ") : null,
    question_screen: key ? txt("wizBody").slice(0, 1500) : null,
    asked_before: wz?.trail?.map((i) => WZ_ORDER[i]) || [],
    phone_order: !!wz?.quick, vendor: site?.vendor || site?.domain || null, ordering: wz?.what || null,
    cart_lines: (lines || []).length, po: current?.po_number || null,
    message: $("msg").hidden ? null : txt("msgText"), problems: fixErrs.slice(-8),
  };
}
function fixSawProblem(text, kind) {
  try {
    if (!text) return;
    fixErrs.push({ kind, text: String(text).slice(0, 300), at: new Date().toISOString() });
    if (fixErrs.length > 20) fixErrs.shift();
    if (kind === "bad" || kind === "error") fixOffer(`something went wrong: "${String(text).slice(0, 140)}"`);
  } catch (_) {}
}
// Errors anywhere in the panel count too.
// Tyler/Claude 12/17: the browser's ResizeObserver loop notice is harmless, not a real problem: don't offer a fix for it.
window.addEventListener("error", (e) => { if (/ResizeObserver loop/i.test(e.message || "")) { e.stopImmediatePropagation(); return; } fixSawProblem(e.message, "error"); });
window.addEventListener("unhandledrejection", (e) => fixSawProblem(e.reason?.message || String(e.reason), "error"));
const _say = say;
say = function (text, kind = "ok") { _say(text, kind); if (text && (kind === "bad" || kind === "warn")) fixSawProblem(text, kind); };

// "I see there's an issue. Want it fixed? Yes or No." At most one ask every 3 minutes, never the same one twice.
function fixOffer(why) {
  if (!me?.person_id || fixDeclined.has(why) || !$("fixBox").hidden) return;
  if (!$("fixAsk").hidden || Date.now() - fixAskedAt < 3 * 60000) return;
  fixAskWhy = why; fixAskedAt = Date.now();
  $("fixAskText").textContent = `🔧 Looks like ${why}. Want Claude to fix it?`;
  show("fixAsk");
}
$("fixAskNo").onclick = () => { fixDeclined.add(fixAskWhy); show("fixAsk", false); };
$("fixAskYes").onclick = async () => {
  show("fixAsk", false);
  await fixSend("auto", `Reid Buy noticed: ${fixAskWhy}`);
};
async function fixSend(kind, said) {
  try {
    const r = await rpc("fix_request_add", { p: { kind, said, context: fixContext() } });
    // Tyler 12/17: show the big "Claude is fixing it" card right away (not a small line that blends in)
    fixWorkShow([{ said, created_at: new Date().toISOString() }]);
    fixPending = Math.max(fixPending, 1);
    fixCheckDone();
    return true;
  } catch (e) { _say(`Couldn't send it: ${e.message}`, "bad"); return false; }
}

// Stuck: the same question on screen 4 minutes with no answer.
let fixStepKey = null, fixStepSince = 0;
setInterval(() => {
  const key = wz && wz.i >= 0 && chatLive() ? WZ_ORDER[wz.i] : null;
  if (key !== fixStepKey) { fixStepKey = key; fixStepSince = Date.now(); return; }
  if (key && key !== "review" && key !== "buy" && Date.now() - fixStepSince > 4 * 60000) {
    const q = ($("wizQ")?.textContent || key).trim();
    fixOffer(`you've been on "${q}" a while. Is it letting you go on`);
  }
}, 30000);

// The wrench: fix something or add something.
function fixKindSet(k) { fixKind = k; $("fixKindFix").classList.toggle("on", k === "fix"); $("fixKindAdd").classList.toggle("on", k === "add"); }
$("fixKindFix").onclick = () => fixKindSet("fix");
$("fixKindAdd").onclick = () => fixKindSet("add");
$("fixBtn").onclick = () => {
  if (!$("fixBox").hidden) { show("fixBox", false); return; }
  fixKindSet("fix"); $("fixText").value = "";
  if (!$("fixMicSlot").children.length) $("fixMicSlot").append(cardMic($("fixText"), () => {}, { quietMs: 2500, maxMs: 60000 }));
  show("fixAsk", false); show("fixBox"); window.scrollTo(0, 0); $("fixText").focus();
};
$("fixCancel").onclick = () => show("fixBox", false);
// Tyler/Claude 12/17: Enter sends the Fix it / Add it box (Shift+Enter = new line).
$("fixText").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("fixSend").click(); } });
$("fixSend").onclick = async () => {
  const t = $("fixText").value.trim();
  if (!t) { $("fixText").focus(); return; }
  const b = $("fixSend"); b.disabled = true; b.replaceChildren(el("span", { className: "spin" }), " Sending…");
  if (await fixSend(fixKind, t)) show("fixBox", false);
  b.disabled = false; b.textContent = "Send";
};

// "Fixed: ..." for anything done since this person last looked (checked when the panel opens and every 5 minutes).
let fixNoteQ = [], fixPending = 0;
const fixHidden = new Set();   // Tyler/Claude 12/29 (fix-it #63): requests whose "fixing it" card the person hid
async function fixCheckDone() {
  if (!me?.person_id) return;
  const rows = await rpc("fix_requests_mine").catch(() => []);
  // Tyler/Claude 12/17 (fix-it #19): show "Claude is working on it" while a request is waiting, then the Fixed note replaces it.
  const pend = (rows || []).filter((r) => ["new", "working"].includes(r.status));
  fixPending = pend.length;
  // Tyler 12/17: no green "Fixed" notes to click OK on. A landed fix is marked seen and the panel shows
  // "Fix is in, loading it" until it reloads with it.
  const landed = (rows || []).filter((r) => !r.seen_at && r.status === "fixed");
  landed.forEach((r) => rpc("fix_request_seen", { p_id: r.id }).catch(() => {}));
  if (landed.length) fixLanding(landed[0]);
  else if (pend.length) { const shown = pend.filter((r) => !fixHidden.has(r.id)); if (shown.length) fixWorkShow(shown); else if (!fixLandingOn) show("fixWork", false); }   // Tyler/Claude 12/29 (fix-it #63): "Hide this" on a card that's waited too long
  else if (!fixLandingOn) show("fixWork", false);
  fixNoteQ = (rows || []).filter((r) => !r.seen_at && ["wont_fix", "needs_tyler"].includes(r.status) && r.answer);
  fixNoteNext();
}
// Tyler 12/18: show the estimated wait while Claude is fixing it. The estimate comes from how long the last 20 fixes
// took (fix_eta), times the requests ahead in line, plus about a minute for the new copy to publish. It counts down
// every second; past the estimate it says so plainly instead of showing a negative number.
let fixEta = null, fixEtaAt = 0, fixEtaTimer = null;
const fmtWait = (sec) => sec < 60 ? "under a minute" : `about ${Math.round(sec / 60)} min`;
async function fixWorkShow(pend) {
  if (fixLandingOn) return;
  const first = pend[0];
  if (!fixEta || Date.now() - fixEtaAt > 30000) { fixEta = await rpc("fix_eta", { p_id: first.id }).catch(() => fixEta); fixEtaAt = Date.now(); }
  if (fixLandingOn) return;
  const per = Math.max(30, Number(fixEta?.median_sec) || 75), slow = Math.max(per, Number(fixEta?.p80_sec) || 120);
  const ahead = Number(fixEta?.ahead) || 0, PUBLISH = 60;
  const total = (ahead + pend.length) * per + PUBLISH, started = new Date(first.created_at || Date.now()).getTime();
  const left = el("small", { className: "fw-left" }), bar = el("div", { className: "fw-bar" }, el("div")), note = el("div", { className: "fw-sub" });
  const tick = () => {
    const gone = (Date.now() - started) / 1000, rem = total - gone;
    bar.firstChild.style.width = `${Math.min(97, Math.round(100 * gone / total))}%`;
    if (rem > 0) { left.textContent = `${fmtWait(rem)} left`; note.textContent = `${ahead ? `${ahead} other request${ahead === 1 ? "" : "s"} ahead of yours. ` : ""}Keep going with your order. Reid Buy refreshes by itself when the fix is in.`; }
    else if (gone < (ahead + pend.length) * slow + PUBLISH + 300) { left.textContent = "almost done"; note.textContent = `Taking a little longer than most (they usually take ${fmtWait(per + PUBLISH)}). Keep going; it refreshes by itself.`; }
    else { left.textContent = `${Math.round(gone / 60)} min so far`; note.textContent = "Taking longer than usual. It may be waiting on the fixer or on Tyler. Keep going; you'll see a note when it's done.";
      // Tyler/Claude 12/29 (fix-it #63): never a dead end: after a long wait, let them hide the card and carry on
      if (!note.querySelector("button")) note.append(" ", el("button", { type: "button", className: "link", textContent: "Hide this", onclick: () => { pend.forEach((r) => fixHidden.add(r.id)); clearInterval(fixEtaTimer); show("fixWork", false); } })); }
  };
  clearInterval(fixEtaTimer); fixEtaTimer = setInterval(() => { if ($("fixWork").hidden || fixLandingOn) { clearInterval(fixEtaTimer); return; } tick(); }, 1000);
  tick();
  $("fixWork").className = "fix-ask working";
  $("fixWorkText").replaceChildren(
    el("div", { className: "fw-head" }, el("span", { className: "fw-spin" }), el("b", { textContent: "Claude is fixing it" }), left),
    bar,
    el("div", { className: "fw-what", textContent: `"${String(first.said).slice(0, 120)}"${pend.length > 1 ? `  (+${pend.length - 1} more)` : ""}` }),
    note);
  show("fixWork");
}
// The fix is done: say so right away and keep saying it until the new copy loads (GitHub can take a minute).
let fixLandingOn = false;
async function fixLanding(r) {
  if (fixLandingOn) return;
  fixLandingOn = true;
  clearInterval(fixEtaTimer);
  const sub = el("div", { className: "fw-sub", textContent: "Loading it now (usually about a minute). Reid Buy refreshes by itself and picks up where you are." });
  $("fixWork").className = "fix-ask landing";
  $("fixWorkText").replaceChildren(
    el("div", { className: "fw-head" }, el("span", { className: "fw-spin" }), el("b", { textContent: "Fix is in. Updating Reid Buy…" })),
    el("div", { className: "fw-what", textContent: `"${String(r.said).slice(0, 120)}"` }), sub);
  show("fixWork");
  const t0 = Date.now();
  while (Date.now() - t0 < 4 * 60000) {
    if (coWorking()) sub.textContent = "Claude finishes this checkout step first, then Reid Buy refreshes with the fix.";
    await updateIfNewer("fix", true);
    if (updating) return;
    await sleep(4000);
  }
  fixLandingOn = false; show("fixWork", false);   // a fix on the server side only: nothing to reload
}
function fixNoteNext() {
  const r = fixNoteQ[0];
  if (!r) { show("fixNote", false); return; }
  const head = r.status === "fixed" ? "✅ Fixed" : r.status === "needs_tyler" ? "⏳ Waiting on Tyler" : "ℹ️ Not changed";
  $("fixNoteText").textContent = `${head}: "${String(r.said).slice(0, 90)}". ${r.answer}`;
  show("fixNote");
  // Tyler/Claude 12/28 (fix-it #51): no green box to click OK on. Mark it seen now and let it clear itself after a while (OK still works).
  rpc("fix_request_seen", { p_id: r.id }).catch(() => {});
  clearTimeout(fixNoteTimer); fixNoteTimer = setTimeout(() => { if (fixNoteQ[0] === r) { fixNoteQ.shift(); fixNoteNext(); } }, 20000);
}
let fixNoteTimer = null;
$("fixNoteOk").onclick = () => { const r = fixNoteQ.shift(); if (r) rpc("fix_request_seen", { p_id: r.id }).catch(() => {}); fixNoteNext(); };
setInterval(fixCheckDone, 5 * 60000);
// Tyler/Claude 12/17: while a request is pending, check every 20 seconds so "Fixed" shows as soon as it lands.
setInterval(() => { if (fixPending && !fixLandingOn) fixCheckDone(); }, 10000);   // Tyler 12/17: was 20s
// Local preview only (never on reidshop.com): lets the job checklist be looked at with sample data.
if (location.hostname === "127.0.0.1") window.__fixShow = (pend, eta) => { fixEta = eta; fixEtaAt = Date.now(); return fixWorkShow(pend); };
if (location.hostname === "127.0.0.1") window.__lists = (x) => showLists(x);
if (location.hostname === "127.0.0.1") window.__signGate = (v) => signGate(v);
if (location.hostname === "127.0.0.1") window.__jobPlan = () => { const n = planUsualStores(); renderJobList(); return n; };
if (location.hostname === "127.0.0.1") window.__jobPreview = (data, dom) => { site = dom ? { domain: dom, vendor: dom } : {}; jobBuy = data; screen("job"); show("jobSugg", false); renderJobList(); };
