# Patient payments setup

Everything is off until (1) Stripe is connected to the server, (2) a clinic turns it on under **Manage site → Patient payments**, and (3) that clinic's own Stripe account is ready. Until all three are true, no bill, link, reminder amount or hold is active.

## Connect Stripe to the EHR (organization administrator, once)

1. Create a Stripe account for EdgeClinical and turn on **Connect** as a platform. Clinics are paid directly (direct charges), so each clinic is the seller on its own payments, refunds and disputes.
2. In Google Secret Manager, add the platform's Stripe secret key and the webhook signing secret. Never paste either into a chat, email or the EHR.
3. In Stripe, add a webhook for **events on connected accounts** to `https://edgeclinicalehr.com/api/stripe/webhook` with: `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `charge.refunded`, `charge.dispute.created`, `account.updated`.
4. Set on the server: `EDGE_STRIPE_SECRET_KEY` and `EDGE_STRIPE_WEBHOOK_SECRET` (from Secret Manager), and `EDGE_STRIPE_MODE`. Use `test` with test-mode keys first, then `live`.
5. For each clinic, choose **Connect Stripe** in its Patient payments settings and finish Stripe's form.

`EDGE_STRIPE_MODE=demo` shows a pretend card page and works only with the in-memory test store.

## How it behaves

- Amounts are worked out on the server from the visit type's price, the patient's copay and posted balances. Staff can't type an amount, and a changed amount must be reviewed again before paying.
- Links hold a random token; only its hash is stored. They last 30 days, need the patient's date of birth, and lock after five wrong tries.
- Card details are typed on Stripe's page. Stripe receives the clinic's name, the amount and a bill number: no patient name, visit type or condition.
- A payment posts once, even if Stripe repeats its notice. If money was also taken at the desk, the extra shows as a credit with a notice in **Online bills**.
- Refunds are made in Stripe. The EHR shows a notice so staff can reverse the entry on the patient's account.
- If the amount due can't be worked out, a visit is never held.
- Kiosk check-in isn't held. Only check-in by staff is.
