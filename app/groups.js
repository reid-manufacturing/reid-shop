// Tasks lined up by kind of work (Tyler 12/31/2026): pick one thing to work on, see five at a time, steps stay inside their task.
export const AREAS = [["money", "💵", "Money and bills"], ["email", "✉️", "Emails and calls"], ["buying", "📦", "Buying and deliveries"], ["jobs", "🔨", "Jobs and customers"], ["shop", "⚙️", "Shop and machines"], ["papers", "📄", "Papers and receipts"], ["other", "🗂", "Office and other"]];
export const areaName = (k) => { const a = AREAS.find((x) => x[0] === k); return a ? `${a[1]} ${a[2]}` : ""; };
// Late, due in two days, marked urgent or high, or somebody is waiting on an answer. "Blocked" isn't first: it can't be worked yet.
export const isFirst = (t, today) => t.status !== "blocked" && (["urgent", "high"].includes(t.priority) || (!!t.due_on && t.due_on <= today) || t.unread > 0);
// A scanned paper's name is a file name. Show the words, not the date in front or the .pdf behind.
export const plain = (s) => /^\d{4}-\d{2}-\d{2} .+\.(pdf|jpe?g|png)$/i.test(s) ? s.replace(/^\d{4}-\d{2}-\d{2} /, "").replace(/\.\w+$/, "") : s;

export default ({ $, el, fill, rpc, toast, taskCard, openTask, dragSort, refresh, state }) => {
  const FEW = 5, keep = (v) => { try { localStorage.setItem("reidTaskArea", v); } catch {} }, kept = () => { try { return localStorage.getItem("reidTaskArea"); } catch { return null; } };
  let pick = kept(), more = false, last = null;
  const soon = () => { const d = new Date(); d.setDate(d.getDate() + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

  // The steps of a task that is also on this list sit inside it, not beside it.
  function nest(tasks) {
    const ids = new Set(tasks.map((t) => t.id)), kids = new Map();
    for (const t of tasks) if (t.parent_id && ids.has(t.parent_id)) kids.set(t.parent_id, [...(kids.get(t.parent_id) ?? []), t]);
    return { top: tasks.filter((t) => !(t.parent_id && ids.has(t.parent_id))), kids };
  }

  function steps(list) {
    const box = el("div", { className: "tg-steps" });
    const row = (s) => { const c = el("input", { type: "checkbox", ariaLabel: `Done: ${s.title}` }); c.onchange = async () => { c.disabled = true; try { await rpc("task_step_check", { p_task: s.id, p_done: true }); toast("Checked off."); await refresh(); } catch (e) { c.checked = false; c.disabled = false; toast(e.message); } };
      return el("div", { className: "tg-step" }, el("label", {}, c), el("button", { type: "button", className: "tg-open", textContent: s.title, onclick: () => openTask(s.id) })); };
    const draw = (n) => fill(box, ...list.slice(0, n).map(row), list.length > n ? el("button", { type: "button", className: "link small", textContent: `${list.length - n} more step${list.length - n === 1 ? "" : "s"}`, onclick: () => draw(99) }) : null);
    draw(3); return box;
  }

  function card(t, kids, o) {
    const c = taskCard({ ...t, title: plain(t.title) }, o), k = kids.get(t.id); c.classList.add("tidy");
    if (k) c.querySelector(".tools").before(steps(k));
    const mv = el("select", { className: "tg-move", ariaLabel: "Move to another kind of work" }, el("option", { value: "", textContent: "Move to…" }), ...AREAS.filter((a) => a[0] !== t.area).map((a) => el("option", { value: a[0], textContent: `${a[1]} ${a[2]}` })));
    mv.onchange = async () => { const to = mv.value; if (!to) return; mv.disabled = true; try { await rpc("task_set", { p_task: t.id, p: { area: to } }); toast(`Moved to ${areaName(to)}.`); await refresh(); } catch (e) { mv.value = ""; mv.disabled = false; toast(e.message); } };
    const b = el("button", { type: "button", className: "chip tg-more", textContent: "⋯ More", ariaExpanded: "false" }); b.onclick = () => { const on = c.classList.toggle("open"); b.textContent = on ? "Less" : "⋯ More"; b.ariaExpanded = String(on); };
    c.querySelector(".tools").append(mv, b); return c;
  }

  function draw(d) {
    if (d) last = d; const all = state.tasks, { top, kids } = nest(all), today = soon(), done = last?.done_today ?? {}, doneAll = Object.values(done).reduce((a, b) => a + b, 0);
    const inA = (k) => k === "all" ? top : k === "first" ? top.filter((t) => isFirst(t, today) || (kids.get(t.id) ?? []).some((s) => isFirst(s, today))) : top.filter((t) => t.area === k);
    const live = AREAS.filter((a) => inA(a[0]).length || done[a[0]]), first = inA("first"), plainList = top.length <= FEW && !doneAll;
    let at = pick; if (plainList) at = "all"; else if (!at || !["all", "first", ...live.map((a) => a[0])].includes(at)) at = first.length ? "first" : live[0]?.[0] ?? "all";
    const tile = (k, icon, name) => { const n = inA(k).length, dn = k === "all" ? doneAll : k === "first" ? 0 : done[k] ?? 0;
      return el("button", { type: "button", className: `tg-tile${at === k ? " on" : ""}${k === "first" ? " hot" : ""}`, ariaPressed: String(at === k), onclick: () => { pick = k; more = false; keep(k); draw(); } },
        el("span", { className: "tg-ic", textContent: icon, ariaHidden: "true" }), el("span", { className: "tg-nm", textContent: name }), el("span", { className: "tg-n", textContent: n ? `${n} left` : "All done ✓" }), dn ? el("span", { className: "tg-dn", textContent: `${dn} done today` }) : null); };
    $("myTilesH").hidden = $("myTiles").hidden = plainList || !(top.length || doneAll);
    fill($("myTiles"), ...(plainList ? [] : [first.length || at === "first" ? tile("first", "⭐", "Do first") : null, ...live.map((a) => tile(...a)), tile("all", "☰", "Everything")]));
    const list = inA(at), show = more ? list : list.slice(0, FEW), dn = done[at] ?? 0, name = at === "first" ? "Do first" : at === "all" ? "Everything" : AREAS.find((a) => a[0] === at)[2];
    fill($("myHead"), plainList || !list.length ? null : el("h3", { textContent: name }), plainList || !list.length ? null : el("div", { className: "soft small", textContent: at === "first" ? "Late, due in the next two days, marked urgent, or somebody is waiting on you." : `${list.length} left${dn ? ` · ${dn} done today` : ""}` }),
      dn && list.length ? el("div", { className: "tg-bar", role: "img", ariaLabel: `${dn} of ${dn + list.length} done` }, el("div", { style: `width:${Math.round(100 * dn / (dn + list.length))}%` })) : null);
    const box = $("myList"); box.replaceChildren(...show.map((t, n) => card(t, kids, { drag: true, next: n === 0 })));
    if (list.length > show.length) box.append(el("button", { type: "button", className: "chip tg-all", textContent: `Show ${list.length - show.length} more`, onclick: () => { more = true; draw(); } }));
    if (!list.length && !plainList && (top.length || doneAll)) { const nx = first.length && at !== "first" ? ["first", "⭐", "Do first"] : live.find((a) => a[0] !== at && inA(a[0]).length);
      box.append(el("div", { className: "card tg-clear" }, el("b", { textContent: at === "all" ? "Your whole list is done. ✓" : `${name}: all done. ✓` }), nx ? el("button", { type: "button", className: "btn", textContent: `Next: ${nx[2]} (${inA(nx[0]).length})`, onclick: () => { pick = nx[0]; more = false; keep(pick); draw(); } }) : null)); }
    // Dragging inside one group keeps everyone else's place: the moved ones trade the spots they already had.
    dragSort(box, async (ids) => { const mine = new Set(ids), q = [...ids], full = all.map((t) => mine.has(t.id) ? q.shift() : t.id); if (full.every((x, i) => x === all[i].id)) return;
      state.tasks = full.map((x) => all.find((t) => t.id === x)); draw(); try { await rpc("task_reorder", { p_person: state.me.id, p_ids: full }); } catch (e) { toast(e.message); refresh(); } });
  }
  return { draw };
};
