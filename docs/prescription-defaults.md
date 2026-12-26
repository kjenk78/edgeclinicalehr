# Prescription defaults

All values are starting points and stay editable.

- **Ordering provider:** visit clinician, signed-in clinician, today's only appointment provider, the patient's last signed prescriber, or the clinic's only provider, in that order.
- **Dose:** the dose used on more than half of this clinic's signed orders for the same product and strength (at least two orders). Otherwise "1 tablet" or "1 capsule" for a solid oral product. Liquids and injections are left blank. No published dosing reference is used.
- **Route:** common routes, or free text.
- **Frequency:** remembered from this clinic's saved orders and dispenses, plus common frequencies and durations. Nothing extra is stored.
- **Inventory instructions:** set per stock item (`rxInstructions`, up to 8, one optional default). With none set, the clinic dosing schedule is offered but never applied automatically. An existing order or visit plan always wins over the default.
- **Indication:** diagnoses from the open visit, or else the chart (first four; the rest are in the list).

## eNavvi
Name, date of birth, phone, email, address and sex go from the chart. The panel lists what was sent and what was missing. Diagnosis goes with a medication, so it is passed for orders with a matched product code.

## Refill
Active medications show **Refill** on the chart summary, the Medications tab, medication details, the visit's chart panel and visit medication rows. Only a clinician, a subadministrator marked as a provider, or an administrator linked to a clinician record sees it. The form fills from the medication entry and its last outside prescription. Refills start at 0.

## Medication list prompt before eNavvi
Asked once per order. **Yes** adds or updates the entry immediately, marked "sending not confirmed" until it is recorded as sent or eNavvi reports it. **No** leaves the list alone. When eNavvi reports a prescription with details, it is linked to that answer only on one clear match (same first drug word and strength, within two days). Without a clear match the clinic's normal eNavvi setting applies, so a combination product named differently by eNavvi may need review.

## Product code (NDC)
When the medication is an exact RxNorm product, the server asks the public FDA NDC Directory for one representative, currently listed code. Only the RxNorm code is sent to FDA. Product, strength and dose form must all agree. A listing that covers several strengths is used only for its own strength. Typed names, edited strengths, packs, and injections or liquids whose listing is shared by several products get no code, and the panel tells the prescriber to enter them in eNavvi. The code is matched again from the saved order each time eNavvi opens. If FDA can't be reached, no code is sent.

Quantity is passed only for tablets and capsules. Additional notes are not passed. Only the first diagnosis code is passed.

## Several prescriptions
**Save & add another** keeps the pharmacy, provider and indication. **Prescriptions to send** lists a patient's drafts, asks once about the medication list, opens eNavvi once with every matched order, and records each result. Orders not marked as sent stay drafts.

Whether eNavvi accepts several items, or a representative NDC, has not been confirmed with eNavvi. "Reopen with patient details only" is the fallback.

If a medication was added or updated on the list but not sent, the results screen, the list, the order and the cancel form offer to undo it. An updated entry returns to its earlier version; a new entry is marked "Entered in error". Undo is refused if the entry was edited, supplied from stock or reported by eNavvi in the meantime.

## Deleting a medication or prescription record
Organization administrators and subadministrators can delete an entry from the medication list, history or prescriptions, with a reason. The entry leaves the chart but is kept, with who, when and why, under **Deleted** for administrators to view or restore. Signed notes are unchanged. Prescriptions tied to dispensed stock can't be deleted; void the dispense. Deleting a sent prescription does not cancel it in eNavvi. The server keeps medications that a non-administrator's save leaves out, and ignores deleted ones that a stale chart sends back.

## eNavvi address
eNavvi loads only inside the address registered with it (`ENAVVI_EMBED_ORIGIN`, default `https://edgeclinicalehr.com`). At any other address the app stops before sending patient details.
