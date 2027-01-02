// How Reid builds a cabinet, as math: a cabinet's size and choices in, every part out. The numbers come from the rule book (Microvellum > Rule book), worked out from real work orders. (1/2/2027)
// Every number is passed in from the rule book in the database; none are kept here.
// Used by the rule book's example and by tools/rules_test.mjs, which checks it against cabinets already built. Nothing here goes to a machine.
// c: kind base|upper|tall, w, h, d, doors, drawers; anything else given on the cabinet beats the rule
const full = (c, rules) => ({ ...rules, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v != null)) });
const step = (list, x) => list.reduce((a, [from, n]) => (x >= from ? n : a), 0);
export function parts(c, rules) {
  const r = full(c, rules), { w, h, d, t } = r, out = [], up = r.kind === "upper", toe = up ? 0 : r.toe_h, skirt = up ? r.skirt : 0, n = r.drawers ?? 0, doors = r.doors ?? 0;
  const add = (k, name, qty, l, wd, band = "") => { if (qty > 0) out.push({ k, name, qty, l, w: wd, band }); };
  const inside = w - 2 * t - r.loose, groove = 2 * r.groove, floor = r.base === "floor";
  add("side", "Side", 2, h - (up ? skirt : floor ? 0 : toe), d, up ? "front and bottom" : "front"); add("bottom", "Bottom", 1, inside, d, "front"); add("top", "Top", 1, inside, d, "front");
  add("back", "Back", 1, h - toe - skirt - 2 * t - r.loose + groove, inside + groove);
  const shelf = (q) => add("shelf", "Shelf", q, w - 2 * t - r.loose - r.shelf_side, d - r.shelf_front - t - r.back_in - r.shelf_back, "front");
  if (!up && toe > 0) { if (floor) add("toe", "Toe board", 1, inside, toe); else if (r.base === "set") { const pw = w - (r.toe_left ?? 0) - (r.toe_right ?? 0); add("base", "Base front and back", 2, pw, toe); add("sleeper", "Base cross piece", r.sleepers ?? (w > 36 ? 3 : 2), d - r.toe_back - r.sleeper_short, toe - r.sleeper_low); } }
  // doors and drawer fronts
  const face = h - toe - r.gap_top - r.gap_bottom, fw = w - 2 * r.gap_side, rows = n && doors ? n / (r.across ?? 1) : n; let fronts = r.fronts;
  if (n && !fronts) { const all = face - r.gap_between * (rows - 1); fronts = doors ? Array(rows).fill(r.top_front) : rows > 2 ? rows > 3 ? [...Array(rows - 2).fill(r.top_front), ...Array(2).fill((all - r.top_front * (rows - 2)) / 2)] : [r.top_front, ...Array(2).fill((all - r.top_front) / 2)] : Array(rows).fill(all / rows); }
  const a = r.across ?? 1; for (const f of fronts ?? []) add("front", "Drawer front", a, f, (fw - r.gap_between * (a - 1)) / a, "all four");
  if (doors) { add("door", "Door", doors, face - (fronts ?? []).reduce((s, f) => s + f + r.gap_between, 0), (fw - r.gap_between * (doors - 1)) / doors, "all four"); if (n) add("stretcher", "Rail under the drawer", rows, inside, r.stretch_w, "front"); }
  const open = out.find((x) => x.k === "door"); shelf(r.shelves ?? (open ? step(up ? r.shelves_up : r.shelves_low, open.l) : 0));
  // drawer boxes
  const deep = d - r.back_in - t - r.rear; (fronts ?? []).forEach((f, i) => { const kind = r.slide_kinds?.[i] ?? r.slide, room = i && i < fronts.length - 1 ? r.room_mid : r.room_end, mm = r.boxes?.[i] ?? [...r.box_sizes].reverse().find((b) => b[0] <= f - room)?.[0] ?? r.box_sizes[0][0], tall = r.box_sizes.find((b) => b[0] === mm)?.[1] ?? mm;
    const long = r.slide_long?.[i] ?? [...(kind === "under" ? r.slides_under : r.slides_side)].reverse().find((s) => s <= deep); if (!long) return; const bw = a > 1 ? (w - 4 * t) / 2 - (kind === "under" ? r.box_under - 2 * r.t_plan : r.box_side) : kind === "under" ? w - r.box_under : w - 2 * t - r.box_side;
    add("dside", "Drawer side", 2 * a, long, tall, "top"); const tb = r.t_box ?? t; add("dend", "Drawer front and back", 2 * a, bw - 2 * tb - r.loose, tall, "top"); add("dbottom", "Drawer bottom", a, bw - 2 * tb - r.loose + groove, long - 2 * tb - r.loose + groove); });
  return out;
}
export function hardware(c, rules) {
  const r = full(c, rules), p = parts(c, rules), door = p.find((x) => x.k === "door"), n = p.filter((x) => x.k === "front").reduce((s, x) => s + x.qty, 0), out = [], add = (name, qty) => qty && out.push({ name, qty });
  if (door) { const each = step(r.hinges, door.l); add("Hinge and plate", each * door.qty); } add("Pull", (door?.qty ?? 0) + n); add("Bumper", ((door?.qty ?? 0) + n) * r.bumpers); add("Shelf pin", (p.find((x) => x.k === "shelf")?.qty ?? 0) * r.pins); add("Pair of drawer slides", n); return out;
}
