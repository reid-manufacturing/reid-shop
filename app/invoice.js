// Look at, print or email one of our invoices (12/29/2026). The PDF is made by the invoice-mail function; nothing is emailed until a person presses Send.
export default ({ $, el, fill, sb, rpc, toast, money2, day, when, sales }) => {
  const soft = (t) => el("div", { className: "soft small", textContent: t });
  const ask = async (body) => { const { data, error } = await sb.functions.invoke("invoice-mail", { body }); if (error) { let m = error.message; try { m = (await error.context.json()).error ?? m; } catch {} throw new Error(m); } if (data?.error) throw new Error(data.error); return data; };
  const list = (t) => t.split(/[;,\s]+/).map((x) => x.trim()).filter(Boolean);

  async function open(key) {
    const S = await sales(), dlg = el("dialog", { className: "iv" }), body = el("div", { className: "iv-b" }, soft("Making the invoice…")), head = el("h2", { textContent: "Invoice" }), shut = () => dlg.close(); let url = null;
    dlg.append(el("div", { className: "row between" }, head, S.btn("✕ Close", "link", shut)), body); dlg.addEventListener("close", () => { if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); dlg.remove(); }); document.body.append(dlg); dlg.showModal();
    let r; try { r = await ask({ do: "pdf", key }); } catch (e) { return fill(body, el("p", { textContent: e.message })); } if (!dlg.open) return;
    const d = r.doc; url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0))], { type: "application/pdf" })); head.textContent = `Invoice ${d.no}`;
    const small = matchMedia("(max-width: 760px)").matches, frame = small ? null : el("iframe", { className: "iv-f", src: `${url}#navpanes=0`, title: `Invoice ${d.no}` });
    const sent = d.sends.map((s) => el("div", { className: `small ${s.st === "failed" ? "neg" : "soft"}`, textContent: `${s.st === "sent" ? "Emailed" : s.st === "failed" ? "Didn't send" : "Sending, or not sure it went"} ${when(s.at)} to ${s.to.join(", ")}${s.by ? `, by ${s.by}` : ""}${s.err ? `. ${s.err}` : ""}` }));
    fill(body, el("div", {}, el("b", { textContent: d.who }), soft([money2(d.total), d.paid > 0 ? (d.total - d.paid > 0.004 ? `${money2(d.total - d.paid)} still owed` : "paid") : null, d.due ? `due ${day(d.due)}` : null].filter(Boolean).join(" · "))), d.draft ? el("p", { className: "neg", textContent: "This is a draft. Save it for real before you email it." }) : null, ...sent,
      el("div", { className: "row wrap" }, d.can_send && !d.draft ? S.btn("Email it", "btn", () => mail(S, key, d, shut)) : null, frame ? S.btn("Print", "btn ghost", async () => { frame.contentWindow.focus(); frame.contentWindow.print(); }) : null, el("a", { className: frame ? "chip" : "btn ghost", href: url, target: "_blank", rel: "noopener", textContent: frame ? "Open by itself" : "Open to look or print" }), el("a", { className: "chip", href: url, download: r.name, textContent: "Save the PDF" }), d.own ? S.btn("Words at the bottom", "link small", () => words(S, d, () => { shut(); open(key); })) : null),
      d.own && !d.pay_line ? soft("There's no line about how to pay us yet. Tap \"Words at the bottom\" to add the wiring line.") : null, frame);
  }

  function mail(S, key, d, shut) {
    const left = d.total - d.paid, to = S.inp({ type: "text", inputMode: "email", value: d.emails.join(", "), placeholder: "name@company.com" }), cc = S.inp({ type: "text", inputMode: "email", placeholder: "Optional" }), subject = S.inp({ maxLength: 200, value: `Reid Manufacturing - Invoice ${d.no}${d.job ? ` - ${d.job.replace(/^\d\d-\d{4} /, "")}` : ""}` });
    let id = crypto.randomUUID();   // one id per try, so a double tap or a lost connection can't send it twice
    const body = el("textarea", { rows: 9, maxLength: 6000, value: `Hello,\n\nAttached is invoice ${d.no}${d.job ? ` for ${d.job.replace(/^\d\d-\d{4} /, "")}` : ""}. ${left > 0.004 ? `Balance due: ${money2(left)}${d.due ? `, due ${day(d.due)}` : ""}.` : "It's paid in full. Thank you!"}\n\nPlease let us know if you have any questions.\n\nThank you,\nReid Manufacturing LLC\naccounting@reidmfgllc.com\n405-606-7006` });
    S.form(`Email invoice ${d.no}`, [soft("It goes from accounting@reidmfgllc.com with the PDF attached. A copy lands in the Sent folder."), S.lab("To", to), S.lab("Copy", cc), S.lab("Subject", subject), S.lab("Message", body), d.sends.some((s) => s.st === "sent") ? el("p", { className: "neg", textContent: "This invoice was already emailed once." }) : null], "Send it", async () => { const T = list(to.value); if (!T.length) throw new Error("Who is it going to?"); try { await ask({ do: "send", id, key, to: T, cc: list(cc.value), subject: subject.value, body: body.value }); } catch (e) { if (/^Microsoft/.test(e.message)) id = crypto.randomUUID(); throw e; } shut(); return `Sent to ${T.join(", ")}`; });
  }

  function words(S, d, again) {
    const pay = S.inp({ maxLength: 300, value: d.pay_line ?? "", placeholder: "Like: Bank Wiring: Account … Routing …" }), fine = el("textarea", { rows: 7, maxLength: 1200, value: d.fine_print ?? "" });
    S.form("Words at the bottom of every invoice", [S.lab("How to pay us", pay), soft("Type this one yourself and check every digit. Customers send money to it."), S.lab("Fine print", fine)], "Save", async () => { await rpc("invoice_form_save", { p: { pay_line: pay.value, fine_print: fine.value } }); again(); return "Saved. Every invoice uses it now."; });
  }
  return { open };
};
