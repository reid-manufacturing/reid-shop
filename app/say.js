// Talk, and Claude writes it in the box. You read it, change anything, and press Send yourself. (Tyler 12/31/2026)
export default ({ el, sb, toast, SR }) => {
  let on = null; // one microphone, one box at a time
  function talk(ta, what, { small = true, go = null, idle = "🎤 Say it, Claude writes it", live = "⏹ Done, write it" } = {}) {
    const b = el("button", { type: "button", className: `chip say${small ? " small" : ""}`, textContent: idle }), back = el("button", { type: "button", className: "link small", textContent: "Put my words back", hidden: true }), row = el("div", { className: "row wrap say-row" }, b, back);
    let was = "", busy = false; const put = (t) => { ta.value = t; ta.dispatchEvent(new Event("input", { bubbles: true })); };
    const stop = () => { const m = on; on = null; if (m) { m.rec.onend = null; m.rec.onerror = null; m.rec.stop(); } b.classList.remove("live"); };
    async function write() {
      const said = ta.value.trim(); if (!said) { b.textContent = idle; return; } was = said; busy = b.disabled = true; b.textContent = "Claude is writing…";
      if (go) { try { await go(said); } catch (e) { toast(e.message); } busy = b.disabled = false; b.textContent = idle; return; }
      try { const { data, error } = await sb.functions.invoke("task-write", { body: { op: "text", said, what: typeof what === "function" ? what() : what } }); if (error) { let m = "Claude didn't answer. Your words are still here."; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error);
        if (ta.value.trim() === said && data.body) { put(data.body); back.hidden = false; } } catch (e) { toast(e.message); }
      busy = b.disabled = false; b.textContent = idle; ta.focus();
    }
    b.onclick = () => {
      if (busy) return; if (on) { const mine = on.b === b; on.stop(); if (mine) return write(); }
      back.hidden = true; if (!SR) return ta.value.trim() ? write() : (ta.focus(), toast("Type it roughly, then tap this. For talking, use Chrome or Edge."));
      const start = ta.value.trim() ? `${ta.value.trim()} ` : "", rec = new SR(); rec.lang = "en-US"; rec.continuous = true; rec.interimResults = true;
      rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; put(start + t); }; rec.onerror = (e) => { if (e.error === "not-allowed") toast("Allow the microphone for this site, then try again."); }; rec.onend = () => { if (on?.rec === rec) { stop(); write(); } };
      on = { rec, b, stop: () => { stop(); b.textContent = idle; } }; rec.start(); b.classList.add("live"); b.textContent = live;
    };
    back.onclick = () => { put(was); back.hidden = true; ta.focus(); }; return row;
  }
  return { talk, quiet: () => on?.stop() };
};
