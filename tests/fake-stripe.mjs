// A small pretend Stripe for tests: customers, invoices, card pages and saved cards. Not used by the app.
export function fakeStripe({ good = ["rk_test_" + "a".repeat(24), "rk_live_" + "b".repeat(24)] } = {}) {
  const db = { customers: {}, invoices: {}, sessions: {}, emails: [], charges: [], calls: [], decline: false, failOn: "", n: 0 }, id = p => p + "_" + String(++db.n).padStart(6, "0"), seen = new Map();
  const reply = (b, status = 200) => new Response(JSON.stringify(b), { status }), miss = () => reply({ error: { code: "resource_missing" } }, 404), url = i => "https://invoice.stripe.com/i/" + i;
  const fetchImpl = async (u, o) => {
    const path = new URL(u).pathname.replace("/v1/", ""), f = Object.fromEntries(new URLSearchParams(String(o.body || ""))), key = o.headers.Authorization.replace("Bearer ", ""), idem = o.headers["Idempotency-Key"], m = o.method; db.calls.push({ m, path, f, key });
    if (!good.includes(key)) return reply({ error: { type: "invalid_request_error", message: "KEY ECHO " + key } }, 401); if (db.failOn && (m + " " + path).includes(db.failOn)) { db.failOn = ""; throw new Error("down"); }
    if (idem && seen.has(idem)) return reply(seen.get(idem)); const done = x => { if (idem) seen.set(idem, x); return reply(x); }, [kind, i, act] = path.split("/"), c = db.customers[i], v = db.invoices[i];
    if (kind === "customers") { if (m === "POST" && !i) { const x = { id: id("cus"), name: f.name, email: f.email, key }; db.customers[x.id] = x; return done(x); } if (!c || c.key !== key) return miss(); if (act) return reply({ data: [] }); if (m === "DELETE") { delete db.customers[i]; return reply({ id: i, deleted: true }); } if (m === "POST") { if (f["invoice_settings[default_payment_method]"]) c.card = f["invoice_settings[default_payment_method]"]; if (f.email) c.email = f.email; } return reply(c); }
    if (path === "invoiceitems") { const x = db.invoices[f.invoice]; if (x.status !== "draft") return reply({ error: { code: "invoice_not_editable" } }, 400); x.lines.push(f.description); x.subtotal += Number(f.amount); x.amount_due = x.subtotal; return done({ id: id("ii") }); }
    if (kind === "invoices") {
      if (m === "GET" && !i) return reply({ data: Object.values(db.invoices).filter(x => x.customer === new URL(u).searchParams.get("customer")) });
      if (m === "POST" && !i) { const x = { id: id("in"), status: "draft", customer: f.customer, collection_method: f.collection_method, card: f.default_payment_method, days: Number(f.days_until_due || 0), metadata: { edge_bill: f["metadata[edge_bill]"] }, description: f.description, lines: [], subtotal: 0, amount_due: 0 }; db.invoices[x.id] = x; return done(x); }
      if (!v) return miss(); if (m === "GET") return reply(v); if (m === "DELETE") { delete db.invoices[i]; return reply({ deleted: true }); }
      if (act === "finalize") { v.status = "open"; v.number = "EDGE-" + i.slice(-4); v.hosted_invoice_url = url(i); if (v.days) v.due_date = Math.floor(Date.now() / 1000) + v.days * 86400; }
      if (act === "send") db.emails.push({ to: db.customers[v.customer].email, amount: v.amount_due });
      if (act === "pay") { v.attempted = true; if (db.decline) return reply({ error: { code: "card_declined" } }, 402); db.charges.push({ card: v.card, amount: v.amount_due }); v.status = "paid"; v.status_transitions = { paid_at: Math.floor(Date.now() / 1000) }; }
      if (act === "void") v.status = "void"; return done({ ...v });
    }
    if (path === "checkout/sessions") { const x = { id: id("cs"), mode: f.mode, customer: f.customer, status: "open", url: "https://checkout.stripe.com/c/" + db.n, success: f.success_url, setup_intent: null }; db.sessions[x.id] = x; return done(x); }
    if (kind === "checkout") { const x = db.sessions[act]; if (!x) return miss(); if (path.endsWith("/expire")) x.status = "expired"; return reply(x); }
    if (kind === "payment_methods") { if (act === "detach") { for (const x of Object.values(db.customers)) if (x.card === i) x.card = ""; return reply({ id: i }); } return reply({ id: i, card: { brand: "visa", last4: "4242", exp_month: 4, exp_year: 2030 } }); }
    return miss();
  };
  const saveCard = () => { const x = Object.values(db.sessions).at(-1); x.status = "complete"; x.setup_intent = { status: "succeeded", payment_method: id("pm") }; return x; };
  return { db, fetchImpl, saveCard };
}
