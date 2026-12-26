# EdgeClinical Medication Intelligence — pilot
## Current functionality
- Local medication autocomplete after two characters in the staff medication-history and new/edit local prescription dialogs and editable combined SOAP medication rows. Generic/brand/precise ingredient, combination, coded products and packs; keyboard or mouse selection. Product label retained exactly, strength/form populated only when a single unambiguous strength can be copied into an empty field. No SIG, route, frequency, indication or dose inference. Free-text entry remains available.
- Both lookup and interaction screening use the same versioned, local RxNorm catalog. Existing medication records retain their existing schema and display. The selected standardized name is persisted by the existing form; RxCUI is displayed at selection and recovered on exact matching (not yet a separately persisted field).
- The clinical workflow remains unchanged, including eNavvi, chart updates, printing, signed-note text, inventory, billing, patient access and sign/lock actions. Panels are advisory and only inserted in editable staff UI. Onsite stock-order and dispense panels use the existing lot-selected medication; no inventory fields are changed.
- The pilot compares a proposed medication against active and on-hold chart medications, or all current medications during medication review (including editable proposed SOAP rows). Historical and discontinued chart entries are excluded; held medications are included conservatively. Exact RxNorm name/alias matches only, no fuzzy clinical matches. Unmapped or ambiguous medications require independent review.

## Data and licensing
Bundled source: [NLM RxNorm Current Prescribable Content](https://www.nlm.nih.gov/research/umls/rxnorm/docs/prescribe.html), December 7, 2026 monthly release, archive MD5 `39d54c59bc981c02b063b8f053d0bcc4`. NLM identifies this subset as public-domain with no license required; it is not the licensed full monthly UMLS dataset. Imported 34,653 normalized concepts (34,352 ingredient-mapped); 301 unmapped precise ingredients are not treated as recognized. Clinical drug availability and appropriateness are not established by catalog inclusion. No DDInter, DrugBank or other restricted datasets are used.

The artifact is a gzip-compressed normalized JSON file. To update, download the monthly **Current Prescribable Content** archive from [NLM RxNorm Files](https://www.nlm.nih.gov/research/umls/rxnorm/docs/rxnormfiles.html) and verify its published checksum:
```sh
python3 scripts/import-rxnorm.py /path/to/RxNorm_full_prescribe_MMDDYYYY.zip --release YYYY-MM-DD --md5 PUBLISHED_MD5
node --test tests/medication-intelligence.test.mjs
```
Change the expected release/count in the acceptance test only after verifying the new release and regression results. Review catalog mappings, aliases, precise ingredients and rule coverage before shipping. No internet on the lookup or screening path: server only reads the bundled catalog and rules; same-origin authenticated POST, no patient identifiers are needed by the engine, no request bodies logged by this module. No external label API is called; linked DailyMed labels open only when the user chooses to view them.

## Clinical gate — do not use this pilot for clinical clearance
The draft rule file includes four independently written label-referenced rule groups and an ingredient-overlap check. It is **not** a comprehensive interaction database. It does not assess dose, route-specific exceptions, timing/washout, renal/hepatic function, disease contraindications, pregnancy, allergies, therapeutic class duplication, or QT risk. No absence-of-interaction or clearance claim is made. Only validated precise ingredient rules may be used for formulation-specific risks. Duplicate ingredient findings may represent duplicate documentation rather than actual concurrent therapy.

Autocomplete is available independently. Screening is enabled in mock mode or only when the server explicitly sets `EDGE_MEDICATION_SAFETY_PILOT=true`; use this flag solely in a synthetic-data staging environment. Production defaults to screening disabled. There is no blocking or electronic override log; existing clinician attestations/signing workflows remain unchanged. Do not interpret pilot results as prescriber recommendations. Independent medication safety review remains required.

Before activating clinical use:
1. Have a pharmacist/prescriber review each source label, scope, severity and management wording; document reviewer, evidence, date and approval. Validate against a comprehensive independent DDI reference and curated positive/negative scenarios, including product/salt/route and combination ambiguities.
2. Expand and version the rule library (including severity/route/dose/time exceptions), with repeatable DailyMed/openFDA label review and periodic updates; prevent stale/withdrawn rules from silently becoming active.
3. Design audited server-side review and justified overrides, using current scoped chart/medication data and preserving historical rule versions; test all local, stock and eNavvi workflows, including actual integration handoff.
4. Validate clinical workflow, access controls, privacy, failure modes, browser behavior, rollback, and independent release approval. Do not merge as production-ready clinical decision support without these steps.
