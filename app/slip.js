// Receiving from a packing slip (Tyler 12/29/2026): a picture or a scan goes in the file cabinet, Claude finds the order
// and fills in the counts, and a person checks them and taps Save. Nothing is received until they do.
export default function (X) {
  const { $, el, fill, rpc, toast, sb, openReceive, list, when, reload } = X;
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("cabinet", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  async function shrink(f) { if (!/^image\/(jpeg|png|webp)$/.test(f.type) || f.size < 3e6) return f; try { const b = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(b.width, b.height)), c = el("canvas", { width: Math.round(b.width * k), height: Math.round(b.height * k) }); c.getContext("2d").drawImage(b, 0, 0, c.width, c.height); const o = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85)); return o ? new File([o], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f; } catch { return f; } }
  const say = el("p", { className: "small", role: "status" }), box = el("div"), top = el("div", { className: "row wrap" });
  $("rcvSlips").replaceChildren(top, say, box);
  function start(s) {
    const po = list().open.find((p) => p.id === s.po);
    if (!po) { say.textContent = s.po_number ? `That slip is for ${s.po_number}, which is already all here.` : `Couldn't find the order for that slip. ${s.why ?? ""} Find it below and count it in. The slip is saved in the file cabinet.`; return; }
    say.textContent = ""; const other = s.other?.length ? `Also on the slip, not on this order: ${s.other.join(", ")}.` : "";
    openReceive(po, { items: s.items, slip: s.slip, note: "", file: s.file, msg: [s.items.length ? "Filled in from the slip. Check it against what's in front of you, then save." : "Couldn't match the items on the slip. Count them in here.", s.why, other].filter(Boolean).join(" ") });
  }
  async function take(raw) {
    if (!raw) return; top.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      say.textContent = "Saving the slip…"; const f = await shrink(raw), sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].map((x) => x.toString(16).padStart(2, "0")).join(""), u = await ask({ action: "up", name: f.name, mime: f.type, size: f.size, sha256: sha });
      if (u.dup && !u.name) throw new Error("We already have that file, but it isn't open to you.");
      if (!u.dup) { const { error } = await sb.storage.from("cabinet").uploadToSignedUrl(u.path, u.token, f, { contentType: f.type || undefined }); if (error) throw error; say.textContent = "Reading it. This takes about half a minute…"; await ask({ action: "file", id: u.id }); }
      say.textContent = "Finding the order…"; const s = await ask({ action: "slip", id: u.dup || u.id }); await reload(); start(s);
    } catch (e) { say.textContent = `${e.message} You can still find the order below and count it in.`; } finally { top.querySelectorAll("button").forEach((b) => (b.disabled = false)); }
  }
  const pick = (cam) => { const i = el("input", { type: "file", accept: cam ? "image/*" : "image/*,application/pdf" }); if (cam) i.setAttribute("capture", "environment"); i.style.display = "none"; i.onchange = () => { take(i.files[0]); i.remove(); }; document.body.append(i); i.click(); };
  fill(top, el("button", { className: "btn", textContent: "Take a picture of the slip", onclick: () => pick(true) }), el("button", { className: "btn ghost", textContent: "Pick a scan", onclick: () => pick(false) }));
  return { draw() {
    const L = list().slips ?? []; top.hidden = !list().can_enter;
    fill(box, L.length ? el("h3", { textContent: `Slips scanned, not counted in (${L.length})` }) : null, ...L.map((s) => el("div", { className: "card row between" }, el("div", {}, el("b", { textContent: s.po_number }), ` ${s.party ?? ""}`, el("div", { className: "soft small", textContent: `Scanned ${when(s.at)} · ${s.items.length} item${s.items.length === 1 ? "" : "s"} matched` })),
      el("span", { className: "row" }, el("button", { className: "link small", textContent: "See it", onclick: async () => { const w = open("", "_blank"); try { const r = await ask({ action: "url", id: s.file }); w ? (w.location = r.url) : (location.href = r.url); } catch (e) { w?.close(); toast(e.message); } } }), list().can_enter ? el("button", { className: "link small", textContent: "Take it off", onclick: async () => { try { await rpc("slip_skip", { p_file: s.file }); await reload(); } catch (e) { toast(e.message); } } }) : null, list().can_enter ? el("button", { className: "btn", textContent: "Count it in", onclick: () => start(s) }) : null))));
  } };
}
