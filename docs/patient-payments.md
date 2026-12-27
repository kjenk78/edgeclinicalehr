# Patient payments setup

Everything is off until a clinic turns it on under **Manage site → Patient payments** and the organization administrator adds that clinic's own Stripe key there. Until both are done, no bill, link, reminder amount or hold is active for that clinic.

## Add a clinic's Stripe key

1. Sign in to the clinic's own Stripe account. Open **Developers → API keys → Create restricted key**.
2. Turn on **Write** for **Checkout Sessions** and **Webhook Endpoints**. If Stripe needs another permission, the EHR shows its name.
3. In the EHR, open **Manage site → Patient payments**, paste the key, confirm, and choose **Check and save key**.

The EHR opens and closes a $1.00 payment page to prove the key works (no one is charged), then creates the payment notice address in Stripe itself. The key and signing secret are stored encrypted (AES-256-GCM, bound to the clinic, using `CSMD_CRED_KEY` or `EDGE_MFA_KEY` from Secret Manager) and can't be viewed again.

Start with a test key (`rk_test_`) to try a bill. With a test key nothing posts to patient accounts, and reminders and holds stay off.

`EDGE_STRIPE_MODE=off` on the server stops online payments for every clinic at once. `demo` shows a pretend card page and works only with the in-memory test store.

## How it behaves

- Amounts are worked out on the server from the visit type's price, the patient's copay and posted balances. Staff can't type an amount, and a changed amount must be reviewed again before paying.
- Links hold a random token; only its hash is stored. They last 30 days, need the patient's date of birth, and lock after five wrong tries.
- Card details are typed on Stripe's page. Stripe receives the clinic's name, the amount and a bill number: no patient name, visit type or condition.
- A payment posts once, even if Stripe repeats its notice. If money was also taken at the desk, the extra shows as a credit with a notice in **Online bills**.
- Refunds are made in Stripe. The EHR shows a notice so staff can reverse the entry on the patient's account.
- If the amount due can't be worked out, a visit is never held.
- Kiosk check-in isn't held. Only check-in by staff is.
