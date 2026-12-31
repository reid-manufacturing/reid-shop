// Is everything working? (owners) 12/30/2026
export default ({ $, el, fill, rpc, when }) => {
  const S = { ok: ["✓", "Working"], warn: ["!", "Look at this"], bad: ["✕", "Not working"], off: ["–", "Not set up"] };
  async function load() {
    const box = $("health"); if (!box.childElementCount) fill(box, el("h2", { textContent: "Is everything working?" }), el("p", { className: "soft", textContent: "Checking…" }));
    const d = await rpc("health_home"), R = d.rows, bad = R.filter((r) => r.s === "bad"), warn = R.filter((r) => r.s === "warn"), groups = [...new Set(R.map((r) => r.g))];
    const row = (r) => el("div", { className: `hl-row hl-${r.s}` }, el("span", { className: "hl-dot", textContent: S[r.s][0], ariaHidden: "true" }), el("div", { className: "hl-m" }, el("b", { textContent: r.name }), el("div", { className: "small", textContent: [S[r.s][1], r.at ? `last ran ${when(r.at)}` : null, r.say].filter(Boolean).join(" · ") }), r.do ? el("div", { className: "hl-do", textContent: r.do }) : null));
    fill(box, el("div", { className: "row between wrap" }, el("h2", { textContent: "Is everything working?" }), el("button", { className: "btn ghost", textContent: "Check again", onclick: load })),
      el("div", { className: `card hl-top hl-${bad.length ? "bad" : warn.length ? "warn" : "ok"}` }, el("b", { textContent: bad.length ? `${bad.length} ${bad.length === 1 ? "thing isn't" : "things aren't"} working` : warn.length ? `Working. ${warn.length} ${warn.length === 1 ? "thing" : "things"} to look at` : "Everything is working" })),
      ...(bad.length + warn.length ? [el("div", { className: "card" }, ...bad.concat(warn).map(row))] : []), ...groups.map((g) => { const L = R.filter((r) => r.g === g && r.s !== "bad" && r.s !== "warn"); return L.length ? el("section", {}, el("h3", { textContent: g }), el("div", { className: "card" }, ...L.map(row))) : null; }).filter(Boolean),
      d.failed.length ? el("details", { className: "card" }, el("summary", { textContent: "Details for Claude" }), ...d.failed.map((f) => el("div", { className: "small", textContent: `${f.job}: failed ${f.n} times, last ${when(f.at)}. ${f.why ?? ""}` }))) : null);
  }
  return { load };
};
