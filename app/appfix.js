// Change the app by telling Claude (Tyler 12/30/2026). One tap starts the builder; this shows how it's going, a Refresh when it's live, and Undo.
export default ({ el, fill, rpc, toast, when, build }) => {
  const watch = new Map(); let timer = null, live = build;
  const newer = (v) => v && (v.slice(0, 8) > live.slice(0, 8) || (v.slice(0, 8) === live.slice(0, 8) && (v.length > live.length || (v.length === live.length && v > live))));
  // Published takes a minute or two after the change is made, so look at what the website is really serving.
  const site = async () => { try { const m = (await (await fetch(`index.html?x=${Date.now()}`, { cache: "no-store" })).text()).match(/name="build" content="(\w+)"/); if (m) live = m[1]; } catch {} };
  const fresh = async () => { await fetch(location.pathname, { cache: "reload" }).catch(() => {}); location.reload(); };
  const btn = (t, cls, run) => { const b = el("button", { className: cls, type: "button", textContent: t }); b.onclick = async () => { b.disabled = true; try { await run(b); } catch (e) { toast(e.message); b.disabled = false; } }; return b; };
  const seen = (r) => r.version && !newer(r.version) && build === live;
  const says = (r) => r.status === "new" || r.status === "working" ? "Claude is making this change. It usually takes a few minutes, and you can keep working." : r.status === "fixed" ? newer(r.version) ? "Done. Putting it on the website now…" : `Live for everyone${r.answer ? `: ${r.answer}` : "."}` : r.status === "needs_tyler" ? `${r.needs === "ok" ? "Waiting for an owner's OK." : "This one needs the builder. It's on Tyler's list."}${r.answer ? ` ${r.answer.replace(/^(Needs Tyler's OK: |Waiting for an owner's OK\.)/, "")}` : ""}` : `Not changed${r.answer ? `: ${r.answer}` : "."}`;
  function paint(box, r, owner) {
    const act = (d, say) => async () => { const x = await rpc("app_change_do", { p_id: r.id, p_do: d }); toast(say); if (d === "undo") follow(box, x.id); else follow(box, r.id); };
    fill(box, el("div", { className: `small${r.status === "wont_fix" ? " soft" : ""}`, textContent: says(r) }), el("div", { className: "row wrap" },
      r.status === "fixed" && !newer(r.version) && !seen(r) ? btn("Refresh to see it", "btn ok", fresh) : null, r.can_undo && !newer(r.version) ? btn("Undo it", "btn ghost", act("undo", "Putting it back the way it was")) : null,
      owner && r.status === "needs_tyler" && r.needs === "ok" ? btn("OK, do it", "btn ok", act("ok", "Started")) : null, owner && r.status === "needs_tyler" && r.needs === "ok" ? btn("No", "btn ghost", act("no", "Told them no")) : null));
  }
  const open = (r) => ["new", "working"].includes(r.status) || (r.status === "fixed" && newer(r.version));
  async function look() { timer = null; for (const b of watch.keys()) if (!b.isConnected) watch.delete(b); if (!watch.size) return; let d = null; try { d = await rpc("app_changes"); if (d.rows.some((r) => r.status === "fixed" && newer(r.version))) await site(); } catch {}
    if (d) for (const [b, id] of watch) { const r = d.rows.find((x) => x.id === id); if (r) { paint(b, r, d.owner); if (!open(r)) watch.delete(b); } } if (watch.size) timer = setTimeout(look, 8000); }
  function follow(box, id) { watch.set(box, id); clearTimeout(timer); timer = setTimeout(look, 300); }

  function card(c, screen) {
    const st = el("div", {}), b = btn("Make this change", "btn ok", async () => { const r = await rpc("fix_request_add", { p: { app: "reid-shop", kind: c.kind, said: `${c.label}\n\n${c.what}`, context: { screen } } }); b.remove(); follow(st, r.id); });
    return el("div", { className: "card small" }, el("b", { textContent: `Change the app: ${c.label}` }), el("div", { textContent: c.what }), el("div", { className: "soft", textContent: "Everyone will see this change. You can undo it." }), b, st);
  }
  async function list() {
    const d = await rpc("app_changes"); await site(); const dlg = el("dialog", { className: "mini" }), x = el("button", { className: "link", type: "button", textContent: "✕ Close", onclick: () => dlg.close() }); dlg.onclose = () => dlg.remove();
    dlg.append(el("div", { className: "row between" }, el("h3", { textContent: "Changes to the app" }), x), el("p", { className: "soft small", textContent: d.can ? "Tell Claude what you want fixed, changed or added, then tap Make this change." : "Ask for \"Change the app\" on the Permissions page to make changes yourself." }),
      ...(d.rows.length ? d.rows.map((r) => { const b = el("div", {}); paint(b, r, d.owner); if (open(r)) follow(b, r.id); return el("div", { className: "card small" }, el("b", { textContent: r.said.split("\n")[0] }), el("div", { className: "soft small", textContent: `${r.who}, ${when(r.at)}` }), b); }) : [el("p", { className: "soft", textContent: "No changes yet." })])); document.body.append(dlg); dlg.showModal();
  }
  return { card, list };
};
