// Line drawings of the cabinets and parts we sell, made from the product code and the size. One generator draws them all. (Tyler 12/30/2026)
// These are drawings, not photos, and every one says so.
const clean = (c) => String(c ?? "").replace(/^MV /, "").replace(/\s+/g, " ").trim();

// What a product is, read from its code: what kind, how many doors, drawers and false fronts.
export function parse(code) {
  const c = clean(code), is = (r) => r.test(c), n = (r) => Number(c.match(r)?.[1] ?? 0), s = { code: c, kind: "panel", doors: 0, drawers: 0, ff: 0, rows: 1 };
  const k = is(/^(APD FIN BTM|CNTR|FIN BTM)/) ? "flat" : is(/CRNR FLR/) ? "corner" : is(/FILLER/) ? "filler" : is(/^(TOE SKIN|CLG FASCIA)/) ? "board" : is(/^INDIV PED/) ? "ped" : is(/^INDIV DO/) ? "door" : is(/^INDIV DF/) ? "front" : is(/^FLOATING SHELF/) ? "shelf" : is(/^(DO UNIT|SLAB DO)/) ? "passage" : is(/^V ADA/) ? "ada"
    : is(/^(APD|END PNL|REFER|RMV|SOFFIT|BAR BK|APPL PANEL|FIN BK)/) ? "panel" : is(/CLST$/) ? "closet" : is(/^(V )?SB /) ? "sink" : is(/^V /) ? "vanity" : is(/^B /) ? "base" : is(/^U /) ? "upper" : is(/^I /) ? "inter" : is(/^T /) ? "tall" : is(/^D /) ? "desk" : "panel";
  s.kind = k; s.framed = is(/RTF PNL|5PC/);
  if (k === "door") s.doors = 1; if (k === "front") s.drawers = 1;
  if (["sink", "vanity", "base", "upper", "inter", "tall", "desk"].includes(k)) {
    s.doors = n(/(\d)DO\b/); s.drawers = is(/PENCIL/) ? 1 : n(/(\d)DR\b/) || n(/(\d)DR\+/); if (is(/DR\+ FILE/)) s.drawers++;
    s.ff = is(/(\d)SF\b/) ? n(/(\d)SF\b/) : is(/\bSF\b/) ? 1 : 0; if (k === "tall" && is(/ DBL$/)) { s.rows = 2; s.doors *= 2; }
    Object.assign(s, { open: is(/OPEN|OVN|MW/), low: is(/BTM$/) && !is(/NO BTM/), nobtm: is(/NO BTM/), blind: is(/BC L/) ? "L" : is(/BC R/) ? "R" : null, trash: is(/TRSH/), pull: n(/(\d)PO\b/), oven: is(/OVN/), mw: is(/ MW /), wall: is(/ WH$/), pencil: is(/PENCIL/), file: is(/FILE/), pocket: is(/PKT/) });
  }
  if (k === "closet") Object.assign(s, { wall: is(/^WH/), rods: is(/DBL HANG/) ? 2 : is(/SNG HANG/) ? 1 : 0, shelving: is(/SHLF/), drawers: is(/ DR /) ? 4 : is(/HMPR/) ? 1 : 0, doors: is(/HMPR/) ? 1 : 0, hamper: is(/HMPR/) });
  if (k === "passage") s.jamb = is(/UNIT/), s.hand = is(/ RH /) ? "R" : "L", s.doors = 1;
  return s;
}

// The size we start with when nobody typed one.
export function usual(code) {
  const s = parse(code), wide = s.rows === 2 ? s.doors / 2 : s.doors, w = s.blind ? 42 : s.trash ? 18 : wide >= 2 ? 36 : wide === 1 ? 18 : s.drawers ? 24 : 30;
  if (s.kind === "panel" && / (B|I|T|U)$|^REFER/.test(s.code)) return { w: 0.75, h: / T$|^REFER/.test(s.code) ? 93 : / U$/.test(s.code) ? 30 : 34.8125, d: / U$/.test(s.code) ? 13 : 24 };
  if (s.kind === "filler" && /^T |R T$/.test(s.code)) return { w: 3, h: 93, d: 0.75 };
  if (s.pencil) return { w: 30, h: 6, d: s.kind === "vanity" ? 20.375 : 23.375 };
  return { base: { w: s.oven ? 30.25 : w, h: 34.8125, d: 23.375 }, sink: { w: 36, h: 34.8125, d: /^V/.test(s.code) ? 20.375 : 23.375 }, vanity: { w, h: 34.8125, d: 20.375 }, desk: { w: 18, h: 28.8125, d: 23.375 }, upper: { w, h: 30, d: 13 }, inter: { w, h: 48, d: 23.375 }, tall: { w, h: 93, d: 23.375 },
    closet: { w: 30, h: 95.3, d: 14 }, flat: { w: 36, h: /CNTR/.test(s.code) ? 1.5 : 0.75, d: /CNTR/.test(s.code) ? 25 : 13 }, corner: { w: 3, h: 34.8125, d: 3 }, filler: { w: 3, h: 34.8125, d: 0.75 }, board: { w: 96, h: 4, d: 0.75 }, ped: { w: 36, h: 4, d: 20 }, door: { w: 18, h: 30, d: 0.75 }, front: { w: 24, h: 7.75, d: 0.75 },
    shelf: { w: 36, h: 3, d: 10 }, passage: { w: 30, h: 80, d: 4.625 }, ada: { w: 36, h: 34, d: 21.25 }, panel: { w: 36, h: 34.8125, d: 0.75 } }[s.kind];
}

// Returns SVG text. o = { w, h, d in inches, shaker: true for framed doors, dims: false to hide the sizes }
export function draw(code, o = {}) {
  const s = parse(code), u = usual(code), ok = (v, d) => (Number(v) > 0 && Number(v) < 400 ? Number(v) : d); let w = ok(o.w, u.w), h = ok(o.h, u.h), d = ok(o.d, u.d); const real = { w, h, d };
  if (["panel", "filler"].includes(s.kind) && w <= 1.5 && d > w) [w, d] = [d, w]; // a panel for the side of a cabinet: its face is depth by height
  const W = 280, H = 236, L = 56, R = d > 2 ? 34 : 12, T = 12, B = 44, KX = 0.42, KY = 0.3, dims = o.dims !== false, k = Math.min((W - L - R) / (w + d * KX), (H - T - B) / (h + d * KY)), x0 = L + (W - L - R - (w + d * KX) * k) / 2, y0 = H - B - ((H - T - B) - (h + d * KY) * k) / 2;
  const f = (n) => Math.round(n * 10) / 10, P = (x, y, z = 0) => [f(x0 + (x + z * KX) * k), f(y0 - (y + z * KY) * k)], out = [], INK = "#1f2b4a";
  const poly = (pts, fill = "#fff", more = "") => out.push(`<path d="M${pts.map((p) => P(...p).join(" ")).join("L")}Z" fill="${fill}"${more}/>`), line = (a, b, more = "") => out.push(`<path d="M${P(...a).join(" ")}L${P(...b).join(" ")}" fill="none"${more}/>`);
  const dash = ' stroke-dasharray="4 3" stroke-width=".9" stroke="#8a94a8"', thick = ' stroke-width="2.6" stroke-linecap="round"', rect = (x, y, a, b, fill, more) => poly([[x, y], [x + a, y], [x + a, y + b], [x, y + b]], fill, more);
  const box = (x, y, z, a, b, c, front = "#fff") => { poly([[x + a, y, z], [x + a, y + b, z], [x + a, y + b, z + c], [x + a, y, z + c]], "#dfe5ee"); poly([[x, y + b, z], [x + a, y + b, z], [x + a, y + b, z + c], [x, y + b, z + c]], "#eef1f6"); poly([[x, y, z], [x + a, y, z], [x + a, y + b, z], [x, y + b, z]], front); };
  const face = (x, y, a, b, m = {}) => { // one door, drawer front or false front
    const g = Math.min(0.12, a / 20, b / 20); rect(x + g, y + g, a - 2 * g, b - 2 * g); const fr = Math.min(2.5, a / 4, b / 4);
    if ((o.shaker || s.framed) && a > 5 && b > 5) rect(x + fr, y + fr, a - 2 * fr, b - 2 * fr, "#f7f9fc", ' stroke-width=".9"');
    if (m.hinge) { const far = m.hinge === "L" ? x + a : x, near = m.hinge === "L" ? x : x + a; line([far, y + g], [near, y + b / 2], dash); line([far, y + b - g], [near, y + b / 2], dash); }
    if (m.pull === "h") { const p = Math.min(5, a * 0.4), c = x + a / 2, v = m.top ? y + b - Math.min(2.2, b / 3) : y + b / 2; line([c - p / 2, v], [c + p / 2, v], thick); }
    if (m.pull === "v") { const p = Math.min(5, b * 0.25), c = m.hinge === "L" ? x + a - Math.min(1.6, a / 6) : x + Math.min(1.6, a / 6), v = m.high ? y + b - 2 - p : m.mid ? y + b / 2 - p / 2 : y + 2; line([c, v], [c, v + p], thick); }
  };
  const doors = (x, y, a, b, n, m = {}) => { for (let i = 0; i < n; i++) face(x + (a / n) * i, y, a / n, b, { pull: "v", hinge: n === 1 ? (m.one ?? "L") : i % 2 ? "R" : "L", ...m }); };
  const inside = (x, y, a, b, n) => { rect(x, y, a, b, "#e6ebf3"); rect(x + 0.75, y + 0.75, a - 1.5, b - 1.5, "#cfd7e4"); for (let i = 1; i <= n; i++) rect(x + 0.75, y + 0.75 + ((b - 1.5) / (n + 1)) * i - 0.4, a - 1.5, 0.75, "#fff", ' stroke-width=".9"'); };
  const rod = (y) => { line([1, y], [w - 1, y], ' stroke-width="3.2" stroke="#6b7690"'); };

  if (["base", "sink", "vanity", "desk", "upper", "inter", "tall"].includes(s.kind)) {
    const toe = ["base", "sink", "vanity", "desk", "tall"].includes(s.kind) && !s.wall && !s.pencil && h > 14 && !(s.oven && h > 60) ? 4 : 0, z = Math.min(3, d / 4);
    if (toe && !s.nobtm) { poly([[0, 0, z], [w, 0, z], [w, toe, z], [0, toe, z]], "#b8c1d1"); poly([[w, toe, 0], [w, h, 0], [w, h, d], [w, 0, d], [w, 0, z], [w, toe, z]], "#dfe5ee"); } else poly([[w, 0, 0], [w, h, 0], [w, h, d], [w, 0, d]], "#dfe5ee");
    poly([[0, h, 0], [w, h, 0], [w, h, d], [0, h, d]], "#eef1f6"); const y = toe, b = h - toe; rect(0, y, w, b); if (s.nobtm && toe) { rect(0, 0, w, toe, "#cfd7e4"); rect(0, 0, 0.75, toe); rect(w - 0.75, 0, 0.75, toe); }
    const high = s.kind !== "upper" && s.kind !== "tall", top = Math.min(6.5, b / 3), rows = (yy, bb, n, first) => { const t = n > 2 && first ? Math.min(6.5, bb / n) : bb / n, r = n > 2 && first ? (bb - t) / (n - 1) : bb / n; let at = yy + bb; for (let i = 0; i < n; i++) { const q = i ? r : t; at -= q; face(0, at, w, q, { pull: "h", top: q > 9 }); } };
    if (s.oven) { if (h > 60) { rect(2, 4, w - 4, h - 8, "#cfd7e4"); line([2, h * 0.5], [w - 2, h * 0.5], dash); } else inside(0, y, w, b, 0); }
    else if (s.mw) { const q = Math.max(6.5, b * 0.35); inside(0, y + q, w, b - q, 0); face(0, y, w, q, { pull: "h" }); }
    else if (s.open) { const q = s.drawers ? (s.low ? Math.min(12, b * 0.4) : top) : 0; inside(0, y + (s.low ? q : 0), w, b - q, s.kind === "tall" ? 5 : s.kind === "base" ? 1 : Math.max(1, Math.round(h / 14) - 1)); if (q) face(0, s.low ? y : y + b - q, w, q, { pull: "h" }); }
    else if (s.ff && !s.doors) { face(0, y + b - top, w, top); rows(y, b - top, s.drawers); }
    else if (!s.doors) rows(y, b, Math.max(1, s.drawers), !s.file);
    else {
      let bb = b; const across = s.ff || s.drawers; if (across) { bb -= top; for (let i = 0; i < across; i++) face((w / across) * i, y + bb, w / across, top, { pull: s.ff ? null : "h" }); }
      if (s.blind) { const q = Math.max(w * 0.42, Math.min(w - 12, 21)), x = s.blind === "L" ? 0 : w - q; rect(x, y, q, bb, "#eef1f6"); line([x, y], [x + q, y + bb], dash); line([x, y + bb], [x + q, y], dash); doors(s.blind === "L" ? q : 0, y, w - q, bb, 1, { high, one: s.blind === "L" ? "R" : "L" }); }
      else if (s.trash) { face(0, y, w, bb, { pull: "h", top: true }); for (const x of [0.16, 0.54]) rect(w * x, y + bb * 0.12, w * 0.3, bb * 0.55, "none", dash); }
      else if (s.rows === 2) { const q = Math.min(54, bb * 0.6); doors(0, y, w, q, s.doors / 2, { high: true }); doors(0, y + q, w, bb - q, s.doors / 2, {}); }
      else doors(0, y, w, bb, s.doors, { high, mid: s.kind === "tall" });
      for (let i = 1; i <= s.pull; i++) line([1.5, y + (bb / (s.pull + 0.6)) * (i - 0.4)], [w - 1.5, y + (bb / (s.pull + 0.6)) * (i - 0.4)], ' stroke-dasharray="6 3" stroke-width="1.2" stroke="#6b7690"');
      if (s.kind === "sink") { const c = P(w / 2, y + b - 0.6), r = f(Math.min(10, w * 0.32) * k); out.push(`<path d="M${c[0] - r} ${c[1]}v${f(5.5 * k)}q0 ${f(2 * k)} ${f(2 * k)} ${f(2 * k)}h${f(2 * r - 4 * k)}q${f(2 * k)} 0 ${f(2 * k)} ${f(-2 * k)}v${f(-5.5 * k)}" fill="none"${dash}/>`); }
    }
  } else if (s.kind === "closet") {
    const toe = s.wall ? 0 : 3; box(0, 0, 0, w, h, d); inside(0, toe, w, h - toe, 0); if (toe) rect(0, 0, w, toe, "#b8c1d1");
    if (s.wall) line([0.75, h - 2.5], [w - 0.75, h - 2.5], ' stroke-width="2" stroke="#6b7690"');
    let y = toe; if (s.hamper) { face(0, y, w, 24, { pull: "h", top: true }); y += 24; } for (let i = 0; i < s.drawers; i++) { const q = s.hamper ? 8 : 9; face(0, y, w, q, { pull: "h" }); y += q; }
    const board = (v) => rect(0.75, v, w - 1.5, 0.9, "#fff", ' stroke-width=".9"'); if (y > toe) board(y);
    if (s.rods) { board(h - 12); rod(h - 15); if (s.rods === 2) { const m = (h - 12 + y) / 2; board(m); rod(m - 3); } } if (s.shelving) for (let v = y + 13; v < h - 6; v += 13) board(v);
  } else if (s.kind === "corner") { poly([[w, 0, 0], [w, h, 0], [w, h, Math.max(d, 2)], [w, 0, Math.max(d, 2)]], "#dfe5ee"); rect(0, 0, w, h); poly([[0, h, 0], [w, h, 0], [w, h, Math.max(d, 2)], [w - 0.75, h, Math.max(d, 2)], [w - 0.75, h, 0.75], [0, h, 0.75]], "#eef1f6"); }
  else if (s.kind === "ped") { poly([[0, h, 0], [w, h, 0], [w, h, d], [0, h, d]], "#cfd7e4"); poly([[0.75, h, 0.75], [w - 0.75, h, 0.75], [w - 0.75, h, d - 0.75], [0.75, h, d - 0.75]], "#fff"); line([w / 2, h, 0.75], [w / 2, h, d - 0.75]); poly([[w, 0, 0], [w, h, 0], [w, h, d], [w, 0, d]], "#dfe5ee"); rect(0, 0, w, h); }
  else if (s.kind === "ada") { const t = 6; poly([[w, 0, d], [w, h, d], [w, h, 0], [w, h - t, 0], [w, 9, d * 0.55], [w, 0, d * 0.55]], "#dfe5ee"); poly([[0.75, h - t, 0], [w - 0.75, h - t, 0], [w - 0.75, 9, d * 0.55], [0.75, 9, d * 0.55]], "#e6ebf3"); poly([[0, h, 0], [w, h, 0], [w, h, d], [0, h, d]], "#eef1f6"); rect(0, h - t, w, t); }
  else if (s.kind === "passage") { const j = s.jamb ? 2 : 0; if (j) { box(-j, 0, 0, w + 2 * j, h + j, d, "#e6ebf3"); } else box(0, 0, 0, w, h, Math.min(d, 1.75)); rect(0, 0, w, h); const x = s.hand === "L" ? w - 3 : 3, c = P(x, 36); out.push(`<circle cx="${c[0]}" cy="${c[1]}" r="2.6" fill="#fff"/>`); line([x, 36], [x + (s.hand === "L" ? -4.5 : 4.5), 36], thick); for (const v of [8, h / 2, h - 8]) line([s.hand === "L" ? 0 : w, v - 2], [s.hand === "L" ? 0 : w, v + 2], ' stroke-width="3"'); }
  else { box(0, 0, 0, w, h, d); if (s.kind === "door") face(0, 0, w, h, { pull: "v", hinge: "L", mid: true }); else if (s.kind === "front") face(0, 0, w, h, { pull: "h" }); else if (s.framed) face(0, 0, w, h); }

  const inch = (v) => { const a = Math.round(v * 16) / 16, i = Math.floor(a); let n = Math.round((a - i) * 16), q = 16; while (n && n % 2 === 0) { n /= 2; q /= 2; } return `${i || !n ? i : ""}${n ? `${i ? " " : ""}${n}/${q}` : ""}"`; };
  const text = (x, y, t, more = "") => `<text x="${f(x)}" y="${f(y)}" stroke="none" fill="#3a4560" font-size="11"${more}>${t}</text>`, [ax, ay] = P(0, 0), [bx] = P(w, 0), [, ty] = P(0, h), size = `${inch(real.w)} wide, ${inch(real.h)} high, ${inch(real.d)} deep`;
  if (dims) { const m = (ay + ty) / 2; out.push(`<path d="M${ax} ${ay + 7}H${bx}M${ax} ${ay + 4}v6M${bx} ${ay + 4}v6M${ax - 7} ${ay}V${ty}M${ax - 10} ${ay}h6M${ax - 10} ${ty}h6" stroke="#8a94a8" stroke-width=".9" fill="none"/>`, text((ax + bx) / 2, ay + 20, inch(w), ' text-anchor="middle"'), text(ax - 12, m + 4, inch(h), ' text-anchor="end"')); const e = P(w, 0, d), q = [(bx + e[0]) / 2 + 5, (ay + e[1]) / 2 + 11]; if (d > 2 && s.kind !== "flat") out.push(text(q[0], q[1], inch(d))); else if (s.kind === "flat") out.push(text(Math.min(e[0] - 4, W - 30), e[1] - (h + 3) * k, `${inch(d)} deep`, ' text-anchor="end"')); }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Drawing, not a photo. ${size}" font-family="Red Hat Text,system-ui,sans-serif" stroke="${INK}" stroke-width="1.3" stroke-linejoin="round"><rect width="${W}" height="${H}" rx="8" fill="#fff" stroke="none"/>${out.join("")}<text x="${W / 2}" y="${H - 6}" text-anchor="middle" stroke="none" fill="#5b6478" font-size="10.5">Drawing, not a photo</text></svg>`;
}
