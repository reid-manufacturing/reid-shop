// Receiving from a packing slip (Tyler 12/29/2026): a picture or a scan goes in the file cabinet, Claude finds the order
// and fills in the counts. A clear one counts itself in, here and in Innergy (Tyler 12/30); a person checks the rest and taps Save.
export default function (X) {
  const { $, el, fill, rpc, toast, sb, openReceive, list, when, reload } = X;
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  async function shrink(f) { if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 3e6) return f; try { const b = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(b.width, b.height)), c = el("canvas", { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); const o = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); return o ? new File([o], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f; } catch { return f; } }
  const say = el("p", { className: "small", role: "status" }), box = el("div"), top = el("div", { className: "row wrap" });
  $("rcvSlips").replaceChildren(top, say, box);
  // A clear slip: the server counts it in within a few seconds. Wait and say so; if it had second thoughts, a person counts it.
  async function auto(s) {
    say.textContent = `${s.po_number}: the slip is clear. Counting it in…`; let g = s;
    for (let i = 0; i < 12 && g.auto; i++) { await new Promise((r) => setTimeout(r, 2500)); g = ((await rpc("slip_get", { p_file: s.file }))?.all ?? []).find((x) => x.id === s.id) ?? { ...g, auto: false }; }
    await reload(); if (g.used) { say.textContent = ""; toast(`${s.po_number}: counted in from the slip.`); return true; }
    if (g.auto) { say.textContent = `${s.po_number}: the slip is saved and will be counted in shortly.`; return true; } return g;
  }
  async function begin(s) {
    const all = (s?.all ?? [s]).filter((x) => x && !x.used); if (!all.length) { say.textContent = `${s?.po_number ?? "That slip"} was already counted in. Look under "Came in lately".`; return; }
    const rest = []; let n = 0; for (const x of all) { const r = x.auto ? await auto(x) : x; r === true ? n++ : rest.push(r); }
    if (!rest.length) { if (all.length > 1) say.textContent = `${n} slips in that scan, all taken care of.`; return; }
    if (rest.length > 1) { say.textContent = `${all.length} slips in that scan.${n ? ` ${n} counted in.` : ""} ${rest.length} need you: see the list below.`; return; } start(rest[0]);
  }
  function start(s) {
    const po = list().open.find((p) => p.id === s.po);
    if (!po) { say.textContent = s.po_number ? `That slip is for ${s.po_number}, which is already all here.` : `Couldn't find the order for that slip. ${s.why ?? ""} Find it below and count it in. The slip is saved in the file cabinet.`; return; }
    say.textContent = ""; const other = s.other?.length ? `Also on the slip, not on this order: ${s.other.join(", ")}.` : "";
    openReceive(po, { items: s.items, slip: s.slip, note: "", file: s.file, slip_id: s.id, msg: [s.items.length ? "Filled in from the slip. Check it against what's in front of you, then save." : "Couldn't match the items on the slip. Count them in here.", s.why, other].filter(Boolean).join(" ") });
  }
  async function take(raw) {
    if (!raw) return; top.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      say.textContent = "Saving the slip…"; const f = await shrink(raw), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join(""), u = await ask({ action: "up", name: f.name, mime: f.type, size: f.size, sha256: sha });
      if (u.dup && !u.name) throw new Error("We already have that file, but it isn't open to you.");
      if (!u.dup) { const { error } = await sb.storage.from("cabinet").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined }); if (error) throw error; say.textContent = "Reading it. This takes about half a minute…"; await ask({ action: "file", id: u.id }); }
      say.textContent = "Finding the order…"; const s = await ask({ action: "slip", id: u.dup || u.id }); await reload(); await begin(s);
    } catch (e) { say.textContent = `${e.message} You can still find the order below and count it in.`; } finally { top.querySelectorAll("button").forEach((b) => (b.disabled = false)); }
  }
  const pick = (cam) => { const i = el("input", { type: "file", accept: cam ? "image/*" : "image/*,application/pdf" }); if (cam) i.setAttribute("capture", "environment"); i.style.display = "none"; i.onchange = () => { take(i.files[0]); i.remove(); }; document.body.append(i); i.click(); };
  fill(top, el("button", { className: "btn", textContent: "Take a picture of the slip", onclick: () => pick(true) }), el("button", { className: "btn ghost", textContent: "Pick a scan", onclick: () => pick(false) }));
  return { draw() {
    const L = list().slips ?? []; top.hidden = !list().can_enter;
    fill(box, L.length ? el("h3", { textContent: `Slips that need you (${L.length})` }) : null, ...L.map((s) => el("div", { className: "card row between" }, el("div", {}, el("b", { textContent: s.po_number }), ` ${s.party ?? ""}`, el("div", { className: "soft small", textContent: `Scanned ${when(s.at)} · ${s.items.length} item${s.items.length === 1 ? "" : "s"} matched` }), s.auto ? el("div", { className: "small", textContent: "Clear. It will count itself in shortly." }) : s.why || s.other?.length ? el("div", { className: "small", textContent: [s.why, s.other?.length ? `Not on this order: ${s.other.join(", ")}.` : ""].filter(Boolean).join(" ") }) : null),
      el("span", { className: "row" }, el("button", { className: "link small", textContent: "See it", onclick: async () => { const w = open("", "_blank"); try { const r = await ask({ action: "url", id: s.file }); w ? (w.location = r.url) : (location.href = r.url); } catch (e) { w?.close(); toast(e.message); } } }), list().can_enter ? el("button", { className: "link small", textContent: "Take it off", onclick: async () => { try { await rpc("slip_skip", { p_file: s.file, p_id: s.id }); await reload(); } catch (e) { toast(e.message); } } }) : null, list().can_enter ? el("button", { className: "btn", textContent: "Count it in", onclick: () => start(s) }) : null))));
  } };
}
