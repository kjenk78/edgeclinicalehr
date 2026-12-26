# Prescription defaults

All values are starting points and stay editable.

- **Ordering provider:** visit clinician, signed-in clinician, today's only appointment provider, the patient's last signed prescriber, or the clinic's only provider, in that order.
- **Dose:** the dose used on more than half of this clinic's signed orders for the same product and strength (at least two orders). Otherwise "1 tablet" or "1 capsule" for a solid oral product. Liquids and injections are left blank. No published dosing reference is used.
- **Route:** common routes, or free text.
- **Frequency:** remembered from this clinic's saved orders and dispenses, plus common frequencies and durations. Nothing extra is stored.
- **Inventory instructions:** set per stock item (`rxInstructions`, up to 8, one optional default). With none set, the clinic dosing schedule is offered but never applied automatically. An existing order or visit plan always wins over the default.
- **Indication:** diagnoses from the open visit, or else the chart (first four; the rest are in the list).

## eNavvi
Name, date of birth, phone, email, address and sex go from the chart. The panel lists what was sent and what was missing. The integration has a diagnosis field only on a medication item, which needs an 11-digit NDC. Orders normally have no NDC, so the panel tells the prescriber to enter the diagnosis. Confirm with eNavvi whether a diagnosis can be sent without an NDC.

## Refill
Active medications show **Refill** on the chart summary, the Medications tab, medication details, the visit's chart panel and visit medication rows. Only a clinician, a subadministrator marked as a provider, or an administrator linked to a clinician record sees it. The form fills from the medication entry and its last outside prescription. Refills start at 0.

## Medication list prompt before eNavvi
Asked once per order. **Yes** adds or updates the entry immediately, marked "sending not confirmed" until it is recorded as sent or eNavvi reports it. **No** leaves the list alone. When eNavvi reports a prescription with details, it is linked to that answer only on one clear match (same first drug word and strength, within two days). Without a clear match the clinic's normal eNavvi setting applies, so a combination product named differently by eNavvi may need review.
