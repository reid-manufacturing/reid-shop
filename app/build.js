// How Reid builds a cabinet, as math: a cabinet's size and choices in, every part out. The numbers come from the rule book (Microvellum > Rule book), worked out from real work orders. (1/2/2027)
// Every number is passed in from the rule book in the database; none are kept here.
// Used by the rule book's example and by tools/rules_test.mjs, which checks it against cabinets already built. Nothing here goes to a machine.
// c: kind base|upper|tall|sink|vanity|blind|filler, w, h, d, doors, drawers, gola, open; anything else given on the cabinet beats the rule
const full = (c, rules) => ({ ...rules, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v != null)) });
const step = (list, x) => list.reduce((a, [from, n]) => (x >= from ? n : a), 0);
const under = (k) => k === "under" || k === "luban", lengths = (r, k) => ({ under: r.slides_under, luban: r.slides_luban })[k] ?? r.slides_side;
// The Gola channel needs more room over the doors and over the bottom drawer
const gola = (r) => (r.gola ? { ...r, gap_top: r.gola_gap } : r);
export function parts(c, rules) {
  if (c.kind === "filler") return filler(c, rules);
  const r = gola(full(c, rules)), { w, h, d, t } = r, out = [], up = r.kind === "upper", toe = up ? 0 : r.toe_h, skirt = up ? r.skirt : 0, n = r.drawers ?? 0, doors = r.doors ?? 0, sink = r.kind === "sink" || r.kind === "vanity", tall = r.kind === "tall", split = !tall || !r.stacked && !r.split ? 0 : r.split ?? h - toe - r.gap_top - r.gap_bottom - r.gap_between - r.tall_top, two = doors && split;
  const add = (k, name, qty, l, wd, band = "") => { if (qty > 0) out.push({ k, name, qty, l, w: wd, band }); };
  const inside = w - 2 * t - r.loose, groove = 2 * r.groove, floor = r.base === "floor";
  add("side", "Side", 2, h - (up ? skirt : floor ? 0 : toe), d, up ? "front and bottom" : "front"); add("bottom", "Bottom", 1, inside, d, "front"); if (sink) add("sinkrail", "Sink rail", 1, inside, r.kind === "sink" ? r.sink_rail : r.vanity_rail, "top and bottom"); else add("top", "Top", 1, inside, r.gola ? d - r.gola_top : d, "front");
  add("back", "Back", 1, h - toe - skirt - (sink ? t + r.loose / 2 - r.groove : 2 * t + r.loose - groove), sink ? inside : inside + groove);
  const shelf = (q) => add("shelf", "Shelf", q, w - 2 * t - r.loose - r.shelf_side, d - r.shelf_front - t - r.back_in - r.shelf_back, "front");
  if (!up && toe > 0) { if (floor) add("toe", "Toe board", 1, inside, toe); else if (r.base === "set") { const pw = w - (r.toe_left ?? 0) - (r.toe_right ?? 0); add("base", "Base front and back", 2, pw, toe); add("sleeper", "Base cross piece", r.sleepers ?? (w > 36 ? 3 : 2), d - r.toe_back - r.sleeper_short, toe - r.sleeper_low); } }
  // doors and drawer fronts
  const face = h - toe - r.gap_top - r.gap_bottom, fw = w - 2 * r.gap_side, rows = n && doors ? n / (r.across ?? 1) : n; let fronts = r.fronts;
  if (n && !fronts && r.gola && !doors && n > 2) { const all = face - r.gola_front - r.gola_gap - r.gap_between * (n - 2); fronts = [...Array(n - 1).fill(all / (n - 1)), r.gola_front]; }
  if (n && !fronts) { const all = face - r.gap_between * (rows - 1); fronts = doors ? Array(rows).fill(r.top_front) : rows > 2 ? rows > 3 ? [...Array(rows - 2).fill(r.top_front), ...Array(2).fill((all - r.top_front * (rows - 2)) / 2)] : [r.top_front, ...Array(2).fill((all - r.top_front) / 2)] : Array(rows).fill(all / rows); }
  const a = r.across ?? 1; for (const f of fronts ?? []) add("front", sink ? "False front" : "Drawer front", a, f, (fw - r.gap_between * (a - 1)) / a, "all four");
  if (r.kind === "blind") { add("blind", "Blind panel", 1, h - toe, r.blind_w + r.blind_fill, "one long edge"); add("fill", "Corner filler", 1, h - toe, r.blind_fill, "one long edge"); add("door", "Door", 1, face, w - r.blind_w + r.blind_gap - r.blind_fill, "all four"); }
  else if (two) { const wd = (fw - r.gap_between * (doors - 1)) / doors; add("door", "Bottom door", doors, split, wd, "all four"); add("door", "Top door", doors, face - split - r.gap_between, wd, "all four"); add("stretcher", "Rail between the doors", 1, inside, r.stretch_w, "front"); }
  else if (doors) { add("door", "Door", doors, face - (fronts ?? []).reduce((s, f) => s + f + r.gap_between, 0), (fw - r.gap_between * (doors - 1)) / doors, "all four"); if (n && !sink) add("stretcher", "Rail under the drawer", rows, inside, r.stretch_w, "front"); }
  const open = out.find((x) => x.k === "door"); const fixed = r.fixed ?? (tall && (split || h > r.tall_fixed) ? 1 : 0); add("fixed", "Fixed shelf", fixed, inside, d - t - r.back_in - r.shelf_back, "front");
  shelf(r.shelves ?? (sink || n && !doors ? 0 : tall ? step(r.shelves_tall, h - toe) : step(up ? r.shelves_up : r.shelves_low, open?.l ?? h - toe)));
  // drawer boxes
  if (sink || r.kind === "blind") return out;
  const deep = d - r.back_in - t - r.rear; (fronts ?? []).forEach((f, i) => { const kind = r.slide_kinds?.[i] ?? r.slide, room = i && i < fronts.length - 1 ? r.room_mid : r.room_end + (r.gola && !i ? r.gola_low : 0), mm = r.boxes?.[i] ?? [...r.box_sizes].reverse().find((b) => b[0] <= f - room)?.[0] ?? r.box_sizes[0][0], high = r.box_sizes.find((b) => b[0] === mm)?.[1] ?? mm;
    const long = r.slide_long?.[i] ?? [...lengths(r, kind)].reverse().find((s) => s <= deep); if (!long) return; const bw = a > 1 ? (w - 4 * t) / 2 - (under(kind) ? r.box_under - 2 * r.t_plan : r.box_side) : under(kind) ? w - r.box_under : w - 2 * t - r.box_side;
    add("dside", "Drawer side", 2 * a, long, high, "top"); const tb = r.t_box ?? t; add("dend", "Drawer front and back", 2 * a, bw - 2 * tb - r.loose, high, "top"); add("dbottom", "Drawer bottom", a, bw - 2 * tb - r.loose + groove, long - 2 * tb - r.loose + groove); });
  return out;
}
export function hardware(c, rules) {
  const r = full(c, rules), p = parts(c, rules), ds = p.filter((x) => x.k === "door"), nd = ds.reduce((s, x) => s + x.qty, 0), n = p.filter((x) => x.k === "front").reduce((s, x) => s + x.qty, 0), out = [], add = (name, qty) => qty && out.push({ name, qty });
  add("Hinge and plate", ds.reduce((s, x) => s + step(r.hinges, x.l) * x.qty, 0)); if (!r.gola) add("Pull", nd + n); add("Bumper", (nd + n) * r.bumpers); add("Shelf pin", (p.find((x) => x.k === "shelf")?.qty ?? 0) * r.pins); add("Pair of drawer slides", p.filter((x) => x.k === "dbottom").reduce((s, x) => s + x.qty, 0)); return out;
}
// A corner filler: two strips that meet in the corner. Uppers also get a top and bottom closer with cleats.
function filler(c, rules) {
  const r = full(c, rules), toe = r.upper ? 0 : r.toe_h, L = r.h - toe, out = [{ k: "fillL", name: "Left strip", qty: 1, l: L, w: r.w, band: "" }, { k: "fillR", name: "Right strip (laps the left)", qty: 1, l: L, w: r.d + r.t_plan, band: "" }];
  if (r.upper) out.push({ k: "closer", name: "Top and bottom closer", qty: 2, l: r.w + r.beside, w: r.d + r.beside, band: "" }, { k: "cleat", name: "Cleat", qty: 4, l: r.beside - r.cleat, w: r.cleat, band: "" }); return out;
}
// Where the holes go. x runs up from the bottom of an upright part (or along its length), y from the front edge; on a door y runs from the hinge edge. dia and deep in inches.
export function holes(c, rules) {
  if (c.kind === "filler") return [];
  const r = gola(full(c, rules)), p = parts(c, rules), { h, d, t } = r, up = r.kind === "upper", floor = !up && r.base === "floor", toe = up ? 0 : r.toe_h, x0 = floor ? toe : 0, L = p.find((x) => x.k === "side").l, skirt = up ? r.skirt : 0, sink = r.kind === "sink" || r.kind === "vanity", out = [], mid = (t + r.loose / 2) / 2, MM = 1 / 25.4, G = 32 * MM;
  const put = (part, why, dia, deep, list, side) => list.length && out.push({ part, why, dia, deep, side: side ?? "", at: list.map(([x, y]) => [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]) });
  // dowel line across the depth: first one 25 mm in, one every 128 mm, and one more as far back as it can go on the 32 mm grid
  const line = (D, every = r.dowel_every, stop = r.dowel_back) => { const last = Math.floor((D - stop - r.dowel_in + 1e-6) / G), a = []; for (let i = 0; i < last; i += every) a.push(i); a.push(last); return a.map((i) => r.dowel_in + i * G); };
  const ys = line(d), low = x0 + mid, top = L - mid, across = (x, y) => y.map((v) => [x, v]), ends = (k, D, every) => { const q = p.find((x) => x.k === k); if (q) put(k, "Dowels in both ends, centered on the edge", r.dowel, r.dowel_in, line(D ?? q.w, every).map((y) => [0, y])); };
  put("side", "Dowels for the bottom", r.dowel, r.dowel_deep, across(low, ys)); if (!sink) put("side", "Dowels for the top", r.dowel, r.dowel_deep, across(top, r.gola ? line(d - r.gola_top) : ys)); ends("bottom"); ends("top");
  // a rail standing on edge: one hole 25 mm from each end, more between when there is room
  const edge = (w) => { const a = [], last = w - r.dowel_in; for (let x = r.dowel_in; x < last - G + 0.02; x += 2 * G) a.push(x); return [...a, last]; };
  if (sink) { const w = p.find((x) => x.k === "sinkrail").w, b = p.find((x) => x.k === "back"), n = Math.floor((b.l - r.groove - 2 * r.dowel_in) / G), a = []; for (let i = 0; i < n; i += 2 * r.dowel_every) a.push(i); a.push(n); const from = a.map((i) => r.dowel_in + i * G);
    put("side", "Dowels for the sink rail", r.dowel, r.dowel_deep, edge(w).map((x) => [L - x, mid])); put("sinkrail", "Dowels in both ends, centered on the edge", r.dowel, r.dowel_in, edge(w).map((y) => [0, y])); put("side", "Dowels for the back", r.dowel, r.dowel_deep, from.map((x) => [L - x, d - r.back_in - mid])); put("back", "Dowels in both long edges, measured from the top", r.dowel, r.dowel_in, from.map((x) => [x, 0])); }
  if (floor && toe > 2 * r.dowel_in) { put("side", "Dowels for the toe board", r.dowel, r.dowel_deep, [[r.dowel_in, r.toe_back + mid], [toe - r.dowel_in, r.toe_back + mid]]); put("toe", "Dowels in both ends, centered on the edge", r.dowel, r.dowel_in, [[0, r.dowel_in], [0, toe - r.dowel_in]]); }
  // hinges: 3 in from each end of the door, the rest spaced evenly
  const fr = p.filter((x) => x.k === "front"), ds = p.filter((x) => x.k === "door"); let at = x0 - (up ? skirt : 0) + r.gap_bottom; const two = (x, off, y) => [[x - off, y], [x + off, y]];
  for (const q of ds) { const n = step(r.hinges, q.l), base = at, lo = r.hinge_in + (up && q === ds[0] ? skirt : 0), hi = q.l - (sink && !fr.length ? r[r.kind === "sink" ? "sink_rail" : "vanity_rail"] + r.hinge_rail + (r.kind === "sink" ? r.t_plan - r.loose / 2 - t : 0) - r.gap_top : r.hinge_in), hs = Array.from({ length: n }, (_, i) => lo + (i * (hi - lo)) / (n - 1)); put("side", ds.length > 1 ? `Hinge plates, ${q.name.toLowerCase()}` : "Hinge plates", r.small, r.small_deep, hs.flatMap((v) => two(base + v, G / 2, r.front_row)), q.qty === 1 || r.kind === "blind" ? "hinge side only" : "");
    put("door", ds.length > 1 ? `Hinges, ${q.name.toLowerCase()}` : "Hinges", r.dowel, r.hinge_deep, hs.flatMap((v) => two(v, r.hinge_half, t + r.hinge_edge))); put("door", ds.length > 1 ? `Bumpers, ${q.name.toLowerCase()}` : "Bumpers", r.small, r.bumper_deep, [[r.bumper_in + (up && base <= x0 ? skirt : 0), q.w - r.bumper_in], [q.l - r.bumper_in, q.w - r.bumper_in]]);
    if (!r.gola) { const a = r.pull_end, b = a + r.pull_space, low = up || q === ds[1], mid2 = r.kind === "tall" && q === ds[0]; put("door", ds.length > 1 ? `Pull, ${q.name.toLowerCase()}` : "Pull", r.pull_dia, r.pull_deep, (mid2 ? [r.pull_tall - r.pull_space / 2, r.pull_tall + r.pull_space / 2] : low ? [a, b] : [q.l - b, q.l - a]).map((x) => [x, q.w - r.pull_edge])); } at += q.l + r.gap_between; }
  // rail under a drawer, or between tall doors
  const rail = p.find((x) => x.k === "stretcher"); let ceil = L, z = L - r.gap_top; const bots = fr.map((q) => { z -= q.l; const b = z; z -= r.gap_between; if (r.gola && fr.length > 2 && q === fr[fr.length - 2]) z -= r.gola_gap - r.gap_between; return b; });
  let shelfTop = null; const fix = p.find((x) => x.k === "fixed"); const topDoor = ds[1] ? x0 - skirt + r.gap_bottom + ds[0].l + r.gap_between : 0;
  if (fix && fix.qty === 1 && r.kind === "tall") { const x = topDoor ? topDoor + mid : x0 + r.tall_at; put("side", "Dowels for the fixed shelf", r.dowel, r.dowel_deep, across(x, line(fix.w, r.dowel_every, r.fixed_back))); put("fixed", "Dowels in both ends, centered on the edge", r.dowel, r.dowel_in, line(fix.w, r.dowel_every, r.fixed_back).map((y) => [0, y])); shelfTop = x + mid; }
  if (rail && (fr.length || topDoor)) { const x = (fr.length ? bots[bots.length - 1] : topDoor) - mid; put("side", "Dowels for the rail", r.dowel, r.dowel_deep, across(x, line(rail.w, 1))); ends("stretcher", null, 1); ceil = fr.length ? x + mid : x - mid; }
  // shelf pins: two rows on the 32 mm grid
  if (p.some((x) => x.k === "shelf")) { const back = d - t - r.pin_back, rows = (from, to, start = r.pin_start) => Array.from({ length: Math.max(0, Math.floor((to - r.pin_top - from - start + 1e-6) / G) + 1) }, (_, i) => from + start + i * G), xs = shelfTop ? [...rows(x0, topDoor ? ceil : shelfTop), ...rows(topDoor ? shelfTop : shelfTop - x0, L, topDoor ? r.pin_start - t : r.pin_start)] : rows(x0, ceil); if (back > r.pin_front + 3) put("side", "Shelf pins, front and back rows", r.pin_dia, r.small_deep, xs.flatMap((x) => [[x, r.pin_front], [x, back]])); }
  if (r.gola) put("side", "Gola channel clip", r.small, r.small_deep, [[L - r.clip_down, r.clip_in], [L - r.clip_down - G, r.clip_in]]);
  // drawers
  const sl = r.slide, box = p.filter((x) => x.k === "dside"), A = r.slide_holes[sl], bw = p.filter((x) => x.k === "dend"); let bi = 0;
  fr.forEach((q, i) => { put("front", `Bumpers, drawer ${i + 1}`, r.small, r.bumper_deep, [[r.bumper_in, r.bumper_in], [r.bumper_in, q.w - r.bumper_in], [q.l - r.bumper_in, r.bumper_in], [q.l - r.bumper_in, q.w - r.bumper_in]]); if (!r.gola) put("front", `Pull, drawer ${i + 1}`, r.pull_dia, r.pull_deep, [[q.l / 2, q.w / 2 - r.pull_space / 2], [q.l / 2, q.w / 2 + r.pull_space / 2]]);
    const b = box[bi], e = bw[bi++]; if (!b || !A) return; const on = !r.doors && i === fr.length - 1 ? 2 * mid : 0, row = A.up + on, want = b.l, set = A.rows.find((x) => want >= x[0])?.[1]; if (set) put("side", `Slide screws, drawer ${i + 1}`, r.small, r.small_deep, set.map((mm) => [bots[i] + row, mm * MM]));
    const ht = b.w, S = r.box_rows.find((x) => Math.abs(x[0] - ht) < 0.02); if (S) { put("dside", `Dowels at both ends, drawer ${i + 1}`, r.dowel, r.dowel_deep, S[1].flatMap((y) => [[r.bumper_in, y], [b.l - r.bumper_in, y]])); put("front", `Drawer front adjusters, drawer ${i + 1}`, r.adjust_dia, r.adjust_deep, [[S[2] + A.lift + on, A.edge], [S[2] + A.lift + on, q.w - A.edge]]); } });
  return out;
}
