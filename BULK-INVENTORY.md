# Bulk inventory and controlled substance tracking — staged pilot

> The practice screen is no longer linked from Medication Inventory. Real receipts now record schedule, supplier and invoice number, and real counts record opening, closing or spot check. This is not a DEA certification.

This draft adds a **fictional-data** bulk inventory ledger to Medication Inventory. It is separate from real patient charts, existing stock balances, prescription fulfillment and CSMD. Default-off: set `EDGE_BULK_PILOT=1` only in a dedicated fictional-data test deployment. The inventory catalog's name-based schedule-reference badges are advisory and do not enable controlled dispensing. They are not a comprehensive drug database.

## Workflow supported for test data
- Receive a shipment line with supplier, manufacturer, invoice/reference, labeled NDC, actual receipt date, bulk container count and contents, exact physical count, original lot, expiry and schedule.
- Prepare individual, uniquely identified packages from the same original lot. Each package retains source shipment/lot and a verified expiration no later than source expiration. The arithmetic moves individual dosage units from loose to prepared and does not increase or decrease total on-hand units.
- Simulate supply of selected whole prepared packages to a generated fictional case identifier; no real patient identifiers, prescriptions, patient labels or chart writes.
- Record exact loose/prepared physical counts, timing and variances without changing balances. History is server-side append-only, hash chained and protected against concurrent duplicate sequence writes. It is not tamper-proof against a privileged database administrator. Download a fictional JSON ledger.
- Name references flag a limited curated set of common controlled ingredients; unknowns remain unclassified. Phentermine is federally Schedule IV. A public FDA exact hyphenated package NDC lookup returns advisory product/schedule information; absence or ambiguity requires verification. The lookup sends only the package NDC to FDA, not clinic/patient information. External FDA connectivity has not been live-tested.
- Role and clinic scope enforced server-side, including suspended locations. No scheduler, CSMD transmission or real inventory change.

## Production work required before handling actual drugs
- Confirm dispensing and any advance repackaging authority, pharmacist/practitioner responsibility, Tennessee requirements, valid DEA registration by site, schedules permitted, source-product and repackaging/labeling/storage/expiration requirements.
- Integrate the validated server-authoritative inventory with actual patient dispense, prescription/encounter, patient chart/medication history and CSMD reporting; avoid duplicate ledgers. Include identity/address, date, quantity, dispenser staff identity and required Rx/CSMD fields. Make partial-package handling, recalls, voids, returns, quarantine, destruction, discrepancies, significant-loss workflow and approved adjustments complete and audited.
- Support required records of supplier identities/address/registration, invoices and source documents, initial and biennial inventories with opening/closing timing and signed review, separate Schedule II reports, readily retrievable III–V reports, exports and complete retention/backup rules. DEA federal minimum two-year retention; evaluate longer applicable state or organization rules. Exact physical counts for Schedule II and opened III–V containers holding more than 1,000 tablets/capsules. This test ledger always requires exact counts.
- Use authoritative, maintained medication classification/product data and clinician/authorized review; Tennessee scheduling may differ from federal schedules. For FDA NDC response, unresolved, unmatched or conflicting records cannot establish noncontrolled status.
- Validate real permissions, role grants, access review, transaction consistency, restore procedures, encrypted backup and regulatory reporting in production before activation. The audit file is not a DEA-certified inventory, not a DEA submission and not an official state report.

References: DEA Practitioner Manual (2023), 21 CFR 1304.04, 1304.11, 1304.21–22; 21 CFR 1308.14; FDA openFDA NDC Directory.

Run: `node --test tests/bulk-inventory.test.mjs tests/csmd.test.mjs`.
