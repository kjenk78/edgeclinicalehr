# Clinic-specific structured SOAP note templates

In **Settings → Templates → SOAP note templates**, an authorized administrator or subadministrator can see the clinic's existing custom templates and each read-only structured master (primary care, psychiatric and weight management initial/follow-up). Use **View** to inspect a master and **Copy & edit** to create an independent, renamed clinic copy. Staff with view-only Templates permission can inspect, not change, the templates. Full Templates permission (or the existing admin/subadmin role) is required to create, edit, retire or change availability.

A copy retains its canonical visit type and clinical workflow. Optional general history prompts can be included/hidden, and up to 20 additional named free-text prompts may be added to Subjective, Objective, Assessment and Plan. Clinical safety, medication, screening, exam, diagnosis and coding structures are protected. No answer or finding is preselected by a custom prompt. These are structured SOAP copies, not freely editable clinical rules or patient-facing screening instruments.

Clinicians choose a copy in **Visit template** in the encounter composer. The clinic can independently disable its master template using the existing availability toggle; a copy remains independently selectable. Existing drafts retain their selected version and signed notes retain their frozen text. Edits or retirement affect subsequent selections only. Other clinics cannot see or edit these clinic-specific copies. The master stays immutable. No changes are made to any current patient data.

The initial weight-management visit no longer presents the *Adherence and habits* tile (missed doses, protein, fluid intake, activity). Follow-up retains it. Prior documented adherence stays in an existing draft's note text and signed snapshots; no historical clinical content is deleted.

## Staging validation
Run `node --test tests/clinic-note-templates.test.cjs` and `node tests/clinic-note-templates-browser.cjs` with Playwright Chromium. Use fictional records to verify two sites, staff view-only permissions, applying and saving a copy, renaming, existing-draft preservation, and master follow-up behavior. Hosted clinic permission and signed/printed note checks are required before production use.
