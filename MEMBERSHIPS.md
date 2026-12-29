# Optional clinic membership management

Clinic & team settings → Membership management → Membership settings. Disabled by
default at every site, including MedWoRx. Only an organization administrator or
the selected clinic's subadministrator can enable it, configure or archive plans,
and choose automatic ledger dues posting. When off, no extra staff billing or
chart control appears; previously posted charges remain payable.

Create a plan with a monthly, quarterly or annual price and included-benefits
description. Existing enrollments retain the agreed price, cadence and benefits
when a plan is edited or archived. Authorized billing/front desk staff or full
payment-access staff can enroll a patient after confirming patient acceptance,
set a future start date, post due periods, pause, resume, or cancel with a reason.
Pause and cancellation stop future postings; resumption skips elapsed dates and
returns to the original billing-day anchor. Month-end dates clamp to the last
day of shorter months, then return to the original day. No backdated enrollment.

Dues are posted to the existing patient accounting ledger, not to insurance
claims, appointments, or medication checkout. The clinic may optionally opt in
to automatic posting on the existing SMS reminder cron route; that creates only
a ledger entry on its clinic-local due date. A missed billing date requires
manual review and one-period-at-a-time confirmed posting. Zero-dollar plans
can advance their periods manually. No credit-card collection or recurring
card debits occur; use existing billing/payment tools. Membership dues are
excluded from mandatory pre-visit payments; normal optional account-balance
collection remains available if configured. Voids/credits preserve history and
do not reissue the same period. The clinic revision and deterministic charge ID
are committed atomically to reject duplicate/concurrent posting and stale
status changes. No membership state or terms are stored in patient portal
payloads; normal ledger balances are subject to existing portal permissions.

Membership plans, settings and enrollment history are in dedicated Firestore
collections. Include these collections in authorized encrypted disaster backups;
the current universal migration package contains the posted ledger charges but
does not yet include membership configuration/enrollments. If a patient chart
is merged, posting for the removed chart is blocked; reconcile or cancel that
membership and enroll the kept chart with patient authorization. Membership
benefits are descriptive, not automatic visit credits/discounts. Confirm
membership terms, cancellation/refund policy and applicable payer/contract
requirements before enabling. Staging must validate actual scheduler execution
and reconcile mock dues, payments, cancellation and repeated runs. No live
clinic configuration or actual card transaction is changed by this release.
