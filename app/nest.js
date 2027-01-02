// Fits rectangles onto sheets, to count how many sheets a job takes. It's an estimate for buying and pricing; it makes no machine program. (1/2/2027)
// parts: [{ l, w, qty, turn }] cut sizes, l along the sheet. opt: { L, W, gap, trim }. turn: the part may be turned (no grain).
export function nest(parts, { L, W, gap, trim }) {
  const big = [], all = []; for (const p of parts) for (let i = 0; i < p.qty; i++) { const fits = (a, b) => a <= L - 2 * trim + 1e-6 && b <= W - 2 * trim + 1e-6; (fits(p.l, p.w) || (p.turn && fits(p.w, p.l)) ? all : big).push(p); }
  let best = null; const area = all.reduce((s, p) => s + p.l * p.w, 0), floor = Math.ceil(area / ((L - 2 * trim) * (W - 2 * trim)) - 1e-9);
  const orders = [(a, b) => b.w - a.w || b.l - a.l, (a, b) => b.l * b.w - a.l * a.w, (a, b) => b.l - a.l || b.w - a.w, (a, b) => Math.max(b.l, b.w) - Math.max(a.l, a.w) || b.l * b.w - a.l * a.w];
  for (const o of orders) for (const score of ["short", "low"]) { const s = pack([...all].sort(o), L - 2 * trim + gap, W - 2 * trim + gap, gap, score); if (!best || s.length < best.length) best = s; if (best.length <= floor) break; }
  return { sheets: (best ?? []).map((s) => s.put.map((q) => ({ ...q, x: q.x + trim, y: q.y + trim }))), big, used: best?.length ? area / (best.length * L * W) : 0 };
}
// Every sheet keeps a list of the open rectangles left on it; each part goes in the one it fits tightest, on the first sheet with room.
function pack(list, L, W, gap, score) {
  const sheets = []; for (const p of list) { let hit = null; const turns = p.turn && p.l !== p.w ? [[p.l, p.w, false], [p.w, p.l, true]] : [[p.l, p.w, false]];
    for (const s of sheets) { for (const [a, b, t] of turns) { const l = a + gap, w = b + gap; for (const f of s.free) if (l <= f.l + 1e-6 && w <= f.w + 1e-6) { const v = score === "low" ? f.y * 1e4 + f.x : Math.min(f.l - l, f.w - w) * 1e4 + Math.max(f.l - l, f.w - w); if (!hit || v < hit.v) hit = { v, s, x: f.x, y: f.y, l, w, t }; } } if (hit) break; }
    if (!hit) { const s = { free: [{ x: 0, y: 0, l: L, w: W }], put: [] }, t = turns.find(([a, b]) => a + gap <= L + 1e-6 && b + gap <= W + 1e-6); sheets.push(s); hit = { s, x: 0, y: 0, l: t[0] + gap, w: t[1] + gap, t: t[2] }; }
    const { s, x, y, l, w } = hit; s.put.push({ x, y, l: l - gap, w: w - gap, turned: hit.t, p }); const next = [];
    for (const f of s.free) { if (x >= f.x + f.l - 1e-6 || x + l <= f.x + 1e-6 || y >= f.y + f.w - 1e-6 || y + w <= f.y + 1e-6) { next.push(f); continue; }
      if (x > f.x + 1e-6) next.push({ x: f.x, y: f.y, l: x - f.x, w: f.w }); if (x + l < f.x + f.l - 1e-6) next.push({ x: x + l, y: f.y, l: f.x + f.l - x - l, w: f.w }); if (y > f.y + 1e-6) next.push({ x: f.x, y: f.y, l: f.l, w: y - f.y }); if (y + w < f.y + f.w - 1e-6) next.push({ x: f.x, y: y + w, l: f.l, w: f.y + f.w - y - w }); }
    const inside = (a, b) => a.x >= b.x - 1e-6 && a.y >= b.y - 1e-6 && a.x + a.l <= b.x + b.l + 1e-6 && a.y + a.w <= b.y + b.w + 1e-6; s.free = next.filter((a, i) => a.l > 2 && a.w > 1 && !next.some((b, j) => i !== j && inside(a, b) && (!inside(b, a) || j < i))); }
  return sheets;
}
