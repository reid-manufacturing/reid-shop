// A whole job from the rule book: every cabinet's parts, cut sizes, sheets, banding and hardware added up. For counting and pricing; nothing here goes to a machine. (1/2/2027)
const { parts, hardware } = await import(`./build.js${new URL(import.meta.url).search}`), { nest } = await import(`./nest.js${new URL(import.meta.url).search}`);
// Which board each part comes from
const SLOT = { door: "front", front: "front", blind: "front", fill: "front", fillL: "front", fillR: "front", closer: "front", panel: "front", sinkrail: "front", dside: "drawer", dend: "drawer", dbottom: "drawer", base: "base", sleeper: "base", cleat: "base" };
export const slot = (k) => SLOT[k] ?? "box";
// Banded edges: [how many long ones, how many short ones]. A shape's l is the length, w the width.
const EDGES = { "front": [1, 0], "top": [1, 0], "one long edge": [1, 0], "top and bottom": [2, 0], "front and bottom": [1, 1], "all four": [2, 2] };
// One cabinet's parts, cut to size. thick: { box, drawer } true board thickness. plain: doors and fronts aren't banded (thermofoil).
export function pieces(c, rules, { thick = {}, plain = false } = {}) {
  const list = c.kind === "panel" ? [{ k: "panel", name: "Panel", qty: 1, l: c.h, w: c.w, band: "all four" }] : parts({ ...c, t: c.t ?? thick.box ?? undefined, t_box: c.t_box ?? thick.drawer ?? undefined }, rules);
  return list.map((p) => { const s = slot(p.k), e = plain && s === "front" ? [0, 0] : EDGES[p.band] ?? [0, 0]; return { ...p, slot: s, cut: [p.l - e[1] * rules.band, p.w - e[0] * rules.band], feet: (e[0] * p.l + e[1] * p.w) / 12 * p.qty }; });
}
// job: { cabs: [{ qty, ...cabinet }], boards: { box, front, drawer, base }, plain }; a board is { name, l, w, thick, turn }. Drawers use the box board unless they have their own.
export function takeoff(job, rules, { gap = 0.375, trim = 0.19 } = {}) {
  const B = { ...job.boards }; if (!B.drawer?.name) B.drawer = B.box; const use = new Map(), band = {}, hw = new Map(), rows = [], T = { box: B.box?.thick || undefined, drawer: B.drawer?.thick || undefined };
  for (const c of job.cabs) { const q = c.qty ?? 1; if (!(q > 0)) continue; const ps = pieces(c, rules, { thick: T, plain: job.plain }); rows.push({ c, parts: ps });
    for (const p of ps) { const b = B[p.slot] ?? {}, key = `${b.name ?? p.slot}|${b.l}|${b.w}`, u = use.get(key) ?? use.set(key, { board: b, slots: new Set(), list: [], feet: 0, pieces: 0 }).get(key); u.slots.add(p.slot); u.pieces += p.qty * q; u.list.push({ l: p.cut[0], w: p.cut[1], qty: p.qty * q, turn: !!b.turn, name: p.name, from: c.name }); if (p.feet) band[p.slot] = (band[p.slot] ?? 0) + p.feet * q; }
    if (c.kind !== "panel" && c.kind !== "filler") for (const h of gear(c, rules, ps)) { const x = hw.get(h.key) ?? hw.set(h.key, { ...h, qty: 0 }).get(h.key); x.qty += h.qty * q; } }
  const boards = [...use.values()].map((u) => { const L = u.board.l, W = u.board.w, n = L && W ? nest(u.list, { L, W, gap, trim }) : null; return { ...u, slots: [...u.slots], sheets: n?.sheets ?? [], big: n?.big ?? [], used: n?.used ?? 0, area: u.list.reduce((s, p) => s + p.l * p.w * p.qty, 0) / 144 }; });
  return { rows, boards, band, hardware: [...hw.values()].sort((a, b) => a.sort - b.sort) };
}
// The hardware on one cabinet, with slides split by length
function gear(c, rules, ps) {
  const out = [], side = c.slide ?? rules.slide; for (const h of hardware(c, rules)) { if (h.name === "Hinge and plate") out.push({ key: "hinge", name: "Hinges", sort: 1, qty: h.qty }, { key: "plate", name: "Hinge plates", sort: 2, qty: h.qty }); else if (h.name === "Pull") out.push({ key: "pull", name: "Pulls", sort: 3, qty: h.qty }); else if (h.name === "Bumper") out.push({ key: "bumper", name: "Bumpers", sort: 8, qty: h.qty }); else if (h.name === "Shelf pin") out.push({ key: "pin", name: "Shelf pins", sort: 7, qty: h.qty }); }
  const under = side === "under" || side === "luban", box = ps.filter((p) => p.k === "dside"), bot = ps.filter((p) => p.k === "dbottom"); box.forEach((p, i) => { const n = Math.round(p.l + (under ? 0 : 0.25)); out.push({ key: `slide-${side}-${n}`, name: `${under ? "Undermount" : "Side mount"} slides, ${n} in, pairs`, sort: 4 + n / 100, qty: bot[i]?.qty ?? 1 }); });
  if (c.gola) out.push({ key: "gola", name: "Gola channel, inches", sort: 6, qty: c.w * ((c.drawers ?? 0) > 2 ? 2 : 1) }); return out;
}
