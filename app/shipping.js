// Shipping (Tyler 12/29/2026): what's ready to go, one paper for the driver, mark it shipped, then bill it.
// Work orders still come from Innergy every hour, so what ships is kept in our own list and nothing here changes Innergy.
export default ({ held, $, el, fill, rpc, sb, toast, money2, day, openJob, openFile, bill }) => {
  let D = null, picks = new Set(), run = 0;
  const soft = (t, c = "") => el("p", { className: `soft small ${c}`, textContent: t }), n_ = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const btn = (t, run, cls = "chip") => { const b = el("button", { type: "button", className: cls, textContent: t }); b.onclick = async () => { b.disabled = true; try { await run(); } catch (e) { toast(e.message); } finally { b.disabled = false; } }; return b; };
  const step = (s) => (s ?? "").replace(/^[\d.]+\s*-?\s*/, ""), wo = (w) => (w.name ?? "").trim() || w.no, jobLine = (w) => [w.job?.replace(/^P-/, ""), w.job_name?.trim()].filter(Boolean).join(" ");
  const root = $("shipping"), list = el("div"), bar = el("div", { className: "card sh-bar", hidden: true });

  let holds = {}; const stop = (ids) => { const w = [...new Set(ids.map((i) => holds[i]).filter((h) => h?.ship).map((h) => h.why))].join("; "); return w ? el("div", { className: "hold-line", textContent: `✋ HOLD, don't let it leave: ${w}` }) : null; };
  async function load() {
    const me = ++run; if (!D) fill(root, el("h2", { textContent: "Shipping" }), soft("Getting the list…"));
    const [d, H] = await Promise.all([rpc("shipping_list"), held().catch(() => ({}))]); if (me !== run) return; D = d; holds = H;
    if (!d.can_see) return fill(root, el("h2", { textContent: "Shipping" }), el("p", { textContent: "This isn't turned on for you. You can ask for it on the Permissions page." }));
    picks = new Set([...picks].filter((id) => d.ready.some((w) => w.id === id))); draw();
  }
  function draw() {
    const late = D.ready.filter((w) => w.late > 0), now = D.ready.filter((w) => !(w.late > 0) && w.staged), next = D.ready.filter((w) => !(w.late > 0) && !w.staged);
    const part = (t, L) => L.length ? [el("h3", { textContent: `${t} (${L.length})` }), el("div", { className: "card owe" }, ...L.map(pickRow))] : [];
    fill(list, ...(D.going.length ? [el("h3", { textContent: `Waiting for the truck (${D.going.length})` }), ...D.going.map(goingCard)] : []), ...part("Late", late), ...part("Ready to ship", now), ...part("Due in the next two weeks", next),
      D.ready.length || D.going.length ? null : el("p", { className: "card", textContent: "Nothing is ready or due to ship in the next two weeks." }),
      el("h3", { textContent: "Shipped" }), ...(D.shipped.length ? D.shipped.map(shippedCard) : [soft("Nothing marked shipped here yet.")]),
      D.other.length ? el("details", { className: "card owe" }, el("summary", {}, el("span", { className: "body", textContent: `Shipped in Innergy, the last 30 days (${D.other.length})` })), ...D.other.map((w) => el("button", { type: "button", className: "owe-row tap", onclick: () => openJob(w.job_id) }, el("span", { className: "body" }, wo(w), el("span", { className: "soft small", textContent: `${w.no} · ${jobLine(w)}` })), el("span", { textContent: day(w.dt) })))) : null);
    fill(root, el("h2", { textContent: "Shipping" }), D.can_enter ? soft("Check what's going together, then make one shipment for it.") : null, list, bar); drawBar();
  }
  function pickRow(w) {
    const c = el("input", { type: "checkbox", checked: picks.has(w.id), disabled: !D.can_enter, ariaLabel: `Ship ${w.no}`, onchange: () => { c.checked ? picks.add(w.id) : picks.delete(w.id); drawBar(); } });
    return el("div", { className: "owe-row sh-row" }, el("label", { className: "sh-pick" }, D.can_enter ? c : null, el("span", { className: "body" }, stop([w.job_id]), el("b", { textContent: wo(w) }), el("span", { className: "soft small", textContent: [w.no, w.customer].filter(Boolean).join(" · ") }), w.part?.length ? el("span", { className: "small", textContent: `Part of it already went on ${w.part.join(", ")}` }) : null)),
      el("span", { className: "amt" }, el("span", { className: w.late > 0 ? "neg" : "", textContent: w.late > 0 ? `${n_(w.late, "day")} late` : w.due ? `Due ${day(w.due)}` : "No date" }), el("span", { className: "soft small", textContent: step(w.step) }), w.total ? el("span", { className: "soft small", title: "The whole job's order total", textContent: `${money2(w.total)} job` }) : null), el("button", { type: "button", className: "link sh-job", textContent: jobLine(w), onclick: () => openJob(w.job_id) }));
  }
  function drawBar() { const P = D.ready.filter((w) => picks.has(w.id)); bar.hidden = !P.length; fill(bar, el("b", { textContent: `${P.length} picked` }), el("button", { type: "button", className: "link", textContent: "Clear", onclick: () => { picks.clear(); draw(); } }), el("button", { type: "button", className: "btn", textContent: "Make a shipment", onclick: () => form(null, P) })); }
  const head = (s) => el("div", { className: "sh-head" }, el("b", { textContent: s.to_name }), el("span", { className: "soft small", textContent: [`Shipment ${s.no}`, n_(s.pieces, "piece"), s.carrier, s.tracking, s.more ? "part of the order" : null].filter(Boolean).join(" · ") }), ...s.wos.map((w) => el("span", { className: "small", textContent: `${wo(w)} · ${w.no}` })));
  const goingCard = (s) => el("div", { className: "card sh-card" }, stop(s.wos.map((w) => w.job_id)), head(s), D.can_enter ? el("div", { className: "chips" }, btn("Mark shipped", async () => shipped(s), "btn"), btn("Print the bill of lading", async () => paper(s)), btn("Change", async () => form(s, s.wos)), sure("Cancel it", "Yes, cancel it", async () => { await set({ id: s.id, do: "cancel" }); toast("Canceled. The work orders are back on the list."); })) : null);
  function shippedCard(s) {
    const old = s.wos.filter((w) => w.behind);
    return el("div", { className: "card sh-card" }, el("div", { className: "sh-top" }, head(s), el("b", { textContent: day(s.shipped_on) })),
      old.length ? el("p", { className: "small sh-behind", textContent: `Innergy still says "${step(old[0].step)}". Mark it shipped there too.` }) : null,
      ...(D.money ? s.jobs.map((j) => el("div", { className: "small", textContent: `${j.no.replace(/^P-/, "")}: ${j.billed ? `${money2(j.billed)} billed${j.total ? ` of ${money2(j.total)}` : ""}` : `not billed yet${j.total ? `, ${money2(j.total)} order` : ""}`}` })) : []),
      el("div", { className: "chips" }, ...(D.can_bill ? s.jobs.filter((j) => !j.billed || (j.total && j.total - j.billed >= 1)).map((j) => btn(s.jobs.length > 1 ? `Bill ${j.no.replace(/^P-/, "")}` : "Bill this", () => bill(j.id), "btn")) : []), s.file ? btn("See the signed paper", () => openFile(s.file)) : s.has_file ? el("span", { className: "small soft", textContent: "Signed paper is in the file cabinet" }) : D.can_enter ? btn("Add the signed paper", async () => shipped(s)) : null, btn("Print again", async () => paper(s)), D.can_enter ? sure("Undo", "Yes, it didn't ship", async () => { await set({ id: s.id, do: "undo" }); toast("Okay, it's waiting for the truck again."); }) : null));
  }
  const sure = (t, yes, run) => { const b = el("button", { type: "button", className: "chip", textContent: t }); let armed = null; b.onclick = async () => { if (!armed) { b.textContent = yes; b.classList.add("jb-sure"); armed = setTimeout(() => { armed = null; b.textContent = t; b.classList.remove("jb-sure"); }, 4000); return; } clearTimeout(armed); armed = null; b.disabled = true; try { await run(); } catch (e) { toast(e.message); b.disabled = false; b.textContent = t; b.classList.remove("jb-sure"); } }; return b; };
  const set = async (p) => { const r = await rpc("shipping_set", { p }); await load(); return r; };

  // ---------- make or change a shipment ----------
  const box = el("div"), dlg = el("dialog", { id: "shipDlg", className: "page sh-dlg" }, box); document.body.append(dlg);
  const top = (t) => el("div", { className: "pagehead" }, el("h2", { textContent: t }), el("button", { type: "button", className: "link", textContent: "✕ Close", onclick: () => dlg.close() }));
  const open = (...k) => { fill(box, ...k); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; };
  // The job's address comes over as one line, like "Shop name 555-555-0100, Town, State". Split it the best we can; the person checks it.
  function guess(w) {
    const a = (w.address ?? "").split(",").map((x) => x.trim()).filter(Boolean), city = a.length > 1 ? a.splice(-2).join(", ") : "", first = a.join(", "), tel = first.match(/\(?\d{3}\)?[ .-]?\d{3}[ .-]\d{4}/)?.[0] ?? "", rest = first.replace(tel, "").replace(/\((office|cell|mobile)\)/i, "").trim(), m = rest.split(/\s*\bAtt(?:entio)?n\b:?\s*/i), clean = (x) => (x ?? "").replace(/[\s,-]+$/, "").trim();
    return /^\d+\s/.test(rest) ? { to_name: (w.customer ?? "").split(" - ")[0], to_street: rest, to_city: city, to_phone: tel } : { to_name: clean(m[0]) || (w.customer ?? "").split(" - ")[0], to_contact: clean(m[1]), to_phone: tel, to_city: city, to_street: "" };
  }
  function form(s, W) {
    const g = s ? s : guess(W[0]), low = (x) => (x ?? "").trim().toLowerCase(), town = (x) => low(x).split(",")[0], known = D.places.find((p) => low(g.to_name).startsWith(low(p.to_name)) && town(p.to_city) === town(g.to_city)), S = { freight: "Prepaid", ...g, ...(s ? {} : known ?? {}) }, pcs = Object.fromEntries(W.map((w) => [w.id, w.pieces ?? ""]));
    const I = {}, inp = (k, t, p = {}, cls = "") => el("label", { className: cls, textContent: t }, I[k] = el("input", { value: S[k] ?? "", autocomplete: "off", ...p })), dl = el("datalist", { id: "shPlaces" }, ...D.places.map((p) => el("option", { value: p.to_name })));
    const name = inp("to_name", "Going to", { required: true, maxLength: 120 }, "sh-2"); I.to_name.setAttribute("list", "shPlaces"); I.to_name.addEventListener("change", () => { const p = D.places.find((x) => x.to_name.toLowerCase() === I.to_name.value.trim().toLowerCase()); if (p) for (const k of ["to_contact", "to_phone", "to_street", "to_city"]) I[k].value = p[k] ?? ""; });
    const total = () => { const v = Object.values(pcs).map(Number).filter((x) => x > 0); if (v.length === W.length) I.pieces.value = v.reduce((a, b) => a + b, 0); };
    const fr = el("select", {}, ...[["Prepaid", "We pay (prepaid)"], ["Collect", "They pay (collect)"], ["Third party", "Someone else pays"]].map(([v, t]) => el("option", { value: v, textContent: t }))); fr.value = S.freight; const more = el("input", { type: "checkbox", checked: !!s?.more }), msg = el("p", { className: "neg", role: "status" }), apart = !s && new Set(W.map((w) => w.address ?? "")).size > 1;
    const save = async (after) => { fill(msg); if (!f.reportValidity()) return; try { const r = await rpc("shipping_save", { p: { id: s?.id ?? null, wos: W.map((w) => ({ id: w.id, pieces: String(pcs[w.id] ?? "") })), ...Object.fromEntries(Object.entries(I).map(([k, i]) => [k, i.value])), freight: fr.value, more: more.checked } }); picks.clear(); dlg.close(); await load(); after?.(r); } catch (e) { msg.textContent = e.message; msg.scrollIntoView({ block: "nearest" }); } };
    const f = el("form", { onsubmit: (e) => { e.preventDefault(); save((r) => paper(r)); } },
      apart ? el("p", { className: "card sh-behind", textContent: "These work orders have different addresses. Check that they really go to one place." }) : null,
      el("div", { className: "sh-form" }, name, inp("to_contact", "Ask for", { maxLength: 120 }), inp("to_phone", "Phone", { maxLength: 40, inputMode: "tel" }), inp("to_street", "Street", { maxLength: 160 }, "sh-2"), inp("to_city", "City, state, ZIP", { maxLength: 120 }, "sh-2")), S.to_street ? null : soft("The street isn't on the job. Type it once and we'll remember it."), dl,
      el("h3", { textContent: "What's going" }), ...W.map((w) => el("div", { className: "owe-row" }, el("span", { className: "body" }, wo(w), el("span", { className: "soft small", textContent: `${w.no} · ${jobLine(w)}` })), el("label", { className: "sh-pc", textContent: "Pieces" }, el("input", { type: "number", min: 1, max: 9999, value: pcs[w.id], inputMode: "numeric", oninput: (e) => { pcs[w.id] = e.target.value; total(); } })))),
      el("div", { className: "sh-form" }, inp("pieces", "Pieces in all", { type: "number", min: 1, max: 9999, required: true, inputMode: "numeric" }), inp("pack", "Packed as", { placeholder: "Crate, pallet, boxes", maxLength: 60 }), inp("weight", "Weight in pounds", { type: "number", min: 0, step: "any", inputMode: "decimal" }), inp("carrier", "Who's hauling it", { placeholder: "UPS, freight line, our truck", maxLength: 80 }), inp("tracking", "Tracking or PRO number", { maxLength: 80 }), el("label", { textContent: "Who pays the freight" }, fr), inp("note", "Note for the driver", { maxLength: 400 }, "sh-2")),
      el("label", { className: "tick" }, more, "Only part of it is going. Keep the rest on the list."), msg, el("div", { className: "row sh-go" }, el("button", { className: "btn", textContent: "Save and print" }), btn("Just save", () => save(), "btn ghost")));
    open(top(s ? `Change shipment ${s.no}` : "Make a shipment"), f); if (s) I.pieces.value = s.pieces;
  }

  // ---------- it left ----------
  function shipped(s) {
    const done = s.status === "shipped", dt = el("input", { type: "date", value: D.today, max: D.today, required: true }), tr = el("input", { value: s.tracking ?? "", maxLength: 80, autocomplete: "off" }), file = el("input", { type: "file", accept: "image/*,.pdf", required: done });
    const f = el("form", { onsubmit: async (e) => { e.preventDefault(); const b = f.querySelector(".btn"); b.disabled = true;
        try { if (!done) await rpc("shipping_set", { p: { id: s.id, do: "shipped", date: dt.value, tracking: tr.value } }); const p = file.files[0]; dlg.close(); toast(done ? "Saving the paper…" : p ? "Marked shipped. Saving the paper…" : "Marked shipped."); await load(); if (p) await putIn(s.id, p); } catch (x) { toast(x.message); } finally { b.disabled = false; } } },
      soft(`Shipment ${s.no} to ${s.to_name}, ${n_(s.pieces, "piece")}`), done ? null : el("div", { className: "sh-form" }, el("label", { textContent: "What day did it leave?" }, dt), el("label", { textContent: "Tracking or PRO number" }, tr)),
      el("label", { textContent: done ? "Photo or scan of the signed bill of lading" : "Photo or scan of the signed bill of lading, if you have it" }, file), done ? null : soft("You can add the paper later too."), el("div", { className: "row sh-go" }, el("button", { className: "btn", textContent: done ? "Save the paper" : "It shipped" })));
    open(top(done ? "Add the signed paper" : "Mark it shipped"), f);
  }
  // Same way in as the file cabinet: it goes in the cabinet, Claude names and files it, and the shipment points at it.
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  async function shrink(f) { if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 3.5e6) return f; try { const b = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(b.width, b.height)), c = el("canvas", { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); const o = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); return o ? new File([o], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f; } catch { return f; } }
  async function putIn(id, raw) {
    const f = await shrink(raw), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join(""), u = await ask({ action: "up", name: f.name, mime: f.type, size: f.size, sha256: sha });
    if (u.dup && !u.name) throw new Error("We already have that file, but it isn't open to you. Ask the office to add it.");
    if (!u.dup) { const { error } = await sb.storage.from("cabinet").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined }); if (error) throw new Error(`The paper didn't go in: ${error.message}`); }
    await set({ id, do: "file", file: u.dup || u.id }); toast("The paper is saved with the shipment.");
    if (!u.dup) ask({ action: "file", id: u.id }).catch(() => toast("The paper is saved, but it still has to be filed. Look in the file cabinet."));
  }

  // ---------- the bill of lading ----------
  function paper(s) {
    let p = $("bolPaper"); if (!p) document.body.append(p = el("div", { id: "bolPaper" })); const F = D.from ?? {}, dt = new Date(`${s.shipped_on ?? D.today}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }), po = (n) => n?.match(/PO[\s#:.-]*([A-Za-z0-9-]*\d{4,}\w*)/i)?.[1] ?? "";
    const part = (t, ...L) => el("div", { className: "bol-b" }, el("small", { textContent: t }), ...L.filter(Boolean).map((x, i) => el(i ? "div" : "b", { textContent: x }))), sign = (t, sub) => el("div", { className: "bol-s" }, el("div", { className: "bol-line" }), el("b", { textContent: t }), el("small", { textContent: sub }));
    const logo = el("img", { src: "icon-512.png", alt: "Reid Cabinetry" });
    fill(p, el("div", { className: "bol-top" }, logo, el("div", { className: "bol-co" }, el("b", { textContent: F.co ?? "" }), ...(F.lines ?? []).map((x) => el("div", { textContent: x }))), el("div", { className: "bol-t" }, el("h1", { textContent: "Bill of lading" }), el("div", { textContent: `Number ${s.no}` }), el("div", { textContent: dt }))),
      el("div", { className: "bol-2" }, part("Ship to", s.to_name, s.to_contact ? `Attn: ${s.to_contact}` : null, s.to_street, s.to_city, s.to_phone), part("Carrier", s.carrier || "________________________", `Tracking or PRO: ${s.tracking || "________________________"}`, `Freight: ${s.freight}`)),
      el("table", {}, el("thead", {}, el("tr", {}, ...["Work order", "What it is", "Customer PO", "Pieces"].map((h) => el("th", { textContent: h })))), el("tbody", {}, ...s.wos.map((w) => el("tr", {}, ...[w.no, wo(w), po(w.job_name), w.pieces ?? ""].map((v) => el("td", { textContent: v }))))), el("tfoot", {}, el("tr", {}, el("td", { colSpan: 3, textContent: ["Total", s.pack, s.weight ? `${Number(s.weight).toLocaleString()} lb` : null].filter(Boolean).join(" · ") }), el("td", { textContent: s.pieces })))),
      s.note ? part("Note", s.note) : null, s.more ? el("p", { textContent: "This is part of the order. More will follow." }) : null, el("p", { textContent: "Received in good order unless noted here:" }), el("div", { className: "bol-line" }),
      el("div", { className: "bol-3" }, sign("Shipper", "Sign and date"), sign("Driver", "Sign and date"), sign("Received by", "Print name, sign and date")));
    if (!s.to_street) toast("There's no street on this one. Write it in, or tap Change.");
    const off = () => document.body.classList.remove("printing-bol"); document.body.classList.add("printing-bol"); addEventListener("afterprint", off, { once: true });
    (logo.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => print());
  }
  return { load };
};
