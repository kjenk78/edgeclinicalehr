# Update 30 — local stock prescription documentation and shipment NDC entry

- Inventory → Receive by NDC searches the FDA NDC Directory for an exact, original
  hyphenated package NDC (leading zeros preserved). FDA only receives this public
  identifier. On a unique non-compounded match, product, active ingredient strengths,
  dosage form, labeler, package description and advisory schedule are shown. Staff must
  verify packaging, strength and unit and enter actual lot, expiry, count and supplier
  reference. Existing identical NDC goes to the receive form; no match or offline
  lookup supports manual entry. Compounded products are expressly manual, with no
  NDC required or recorded. NDC listing does not mean FDA approval or determine schedule.
- Both existing Sign & dispense stock and encounter Record onsite dispense now require
  an explicit local chart attestation by the authenticated named clinician. An organization
  administrator's login alone cannot attest. The clinician records the actual authorized
  dispensing staff separately. One linked prescription, dispense, inventory deduction,
  medication record and (if applicable) encounter snapshot are saved together. Historical
  dispense records remain unchanged.
- Server validates paired prescription and dispense data, stock product/lot, inventory
  amount, patient chart link and clinician identity. Server creates a timestamp and
  authenticated account attribution; browser cannot set the signature identity. Posted
  stock prescriptions and dispense history are immutable through the normal records API.
  Chart record print/PDF is available to clinicians after the signed record is saved.
- This is documentation of a clinician-authorized supply in the chart, NOT a lawful
  prescription issuance system, pharmacy transmission, DEA-certified EPCS or an
  automatic reuse of a provider signature. Controlled prescriptions require an
  appropriate compliant prescribing process, including two-factor signing as applicable.
  CSMD upload remains test-only pending approval and validation. The bulk pilot remains
  fictional and isolated.
- FDA live connectivity, end-to-end user testing in a dedicated staging environment,
  staff identity/clinical permissions, full concurrency/transaction controls, validation
  of the existing clinic permissions/data model and applicable Tennessee requirements
  must be completed before using this change to support real medication dispensing.
  The current optimistic balance check is not a multi-instance serializable transaction.
