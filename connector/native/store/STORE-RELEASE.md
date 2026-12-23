# EdgeClinical Scan Manager — Microsoft Store release

## Goal and current gate

The MSIX edition is a **Win32 desktop companion**, not a new cloud service. Microsoft Store signs the submitted MSIX after certification. No paid Azure Artifact Signing subscription or clinic-side certificate installation is necessary for Store-distributed MSIX. An unsigned Partner Center upload is not an installer and must never be copied to the EHR public download route. Do not publish the test-identity package or install it using an unsigned-package exception.

The package registers the same `edgeclinical-scan:` protocol as the original desktop manager through its manifest. Windows invokes the existing strict URI parser. The only protocol data is a random request ID (or the settings action); no patient identifier, credentials or path is passed. The full-trust medium-integrity process uses the existing native WinForms/WIA API and request-limited local file bridge. It does not require elevation, drivers bundled in the package, a local HTTP service, an external signing credential, or PowerShell on the clinic workstation. The default Store build does not create startup shortcuts; protocol activation launches on demand.

The app has **not** been certified by Microsoft or tested on a physical device merely because the CI package compiles. Submission, signed test installation, WIA/Chrome or Edge integration, release approval and publication are distinct gates.

## 1. Create the free company developer account

Go to https://storedeveloper.microsoft.com/ and choose the company/business onboarding route. Use the legal entity that will own and support EdgeClinical, not an invented company identity. Use the organization's work email. Microsoft may ask for the D-U-N-S number or business registration documentation and additional verification. Enter identity information directly into Microsoft, never in a chat, GitHub issue, or source repository. Microsoft determines approval; do not claim an organization name is verified before completion.

After verification, create/reserve the product name **EdgeClinical Scan Manager** in Partner Center. Copy the **Product identity** values exactly:
- Package/Identity/Name
- Package/Identity/Publisher (often a CN=... value)
- Package/Properties/PublisherDisplayName

These three package identity fields are non-secret. They are not the Microsoft account password or security codes. Pass the values to the build workflow only when the reservation is verified. The Store product ID is different; obtain it after the listing exists.

Microsoft guidance:
- https://learn.microsoft.com/windows/apps/publish/prepare-developer-account
- https://learn.microsoft.com/windows/apps/publish/store-readiness-checklist
- https://learn.microsoft.com/windows/apps/publish/publish-your-app/msix/app-package-requirements

## 2. Build the unsigned MSIX submission

The PR-triggered Windows workflow builds **a test-identity MSIX** and checks compilation, native URI/request self-tests, MakeAppx schema validation, unpacked file integrity, and SHA-256. That artifact is not a submission and is not an installable production package. No certificate is created or trusted by the workflow.

After review and merge, open GitHub > Actions > **Windows Scan Manager Store MSIX** > Run workflow, choose main, and enter the exact verified identity fields plus a version such as `2.0.0.0`. The workflow runs the same builder with the Partner Center identity from reviewed main. It publishes an unsigned MSIX and its JSON verification record as an Actions artifact. Download the artifact and extract the MSIX for Partner Center upload. Do not upload the ZIP or JSON as the application package. Future versions must be greater than the previously accepted Store version, with the fourth component zero.

The release workflow has read-only repository permissions, uses public package identity fields only, and does not sign, deploy, send patient data, access the EHR database, or submit anything to Microsoft. It is restricted to manual runs from main.

## 3. Prepare the Microsoft Store submission

Suggested listing:
- **Name:** EdgeClinical Scan Manager
- **Category:** Business
- **Short description:** Capture documents from a compatible Windows scanner into your EdgeClinical EHR workflow.
- **Description:** Select a Windows WIA-compatible document scanner and capture single pages or manual batches into the EdgeClinical EHR's dedicated local ScanInbox. Authorized EHR staff choose the patient and document type, review every page and confirm before saving. The companion is intended for EdgeClinical practice workstations and requires access to an EdgeClinical account for clinical chart use. No EHR password is entered into the scanner application. Driver multipage and duplex support vary by scanner.
- **Support contact:** support@edgeclinicalehr.com (confirm that this monitored address is correct).
- **Privacy URL:** https://edgeclinicalehr.com/scanner-privacy (only after the route has been deployed and the organization has reviewed/approved its accuracy and privacy notice).
- **Price:** Free companion (EHR subscription is separate).
- **Test access:** Provide a segregated fictional-data EHR demonstration environment if certification reviewers need a browser connection. Do not provide a real clinic account or patient records. Explain how they can test the local setup UI without a physical scanner.
- **Restricted capability justification:** `runFullTrust` is required for the existing WinForms desktop WIA COM scanner integration and the random-request local folder bridge with the authorized browser. The app runs at standard user privilege; it does not create a network listener, collect credentials, elevate rights, or register a service. No broadFileSystemAccess or unvirtualizedResources capability is requested. Confirm the current Partner Center restricted-capability disclosures.
- Capture actual screenshots from the installed candidate with fictional data only. Do not use mock screenshots as evidence of working Store installation.

The published technical privacy notice is deliberately specific to the companion and separately describes the browser/EHR transfer. The organization must review it, the Store listing and applicable legal/clinical requirements before submitting or publishing.

Upload the verified identity MSIX in the Packages section and follow Partner Center's certification guidance. Use a private audience/package flight, if available, to get a Microsoft-signed candidate for designated authorized test accounts before broader distribution. Do not treat certification as clinic device acceptance.

## 4. Validate the signed Store build

Use a clean Windows 10/11 account in an approved fictional-data environment; check the supported operating system and WIA driver. Exit and uninstall the legacy manager first if installed, and do not allow two versions to register the same protocol concurrently. Do not import custom root certificates or override SmartScreen. Review Windows installed app details and signer.

- Launch Scan Manager from Start. Verify the WIA discovery, default device, test connection, capture preferences, and **Copy path** action.
- The Store build uses `%USERPROFILE%\EdgeClinicalScanManager\ScanInbox` (not the legacy AppData folder). New writes under AppData may be virtualized by MSIX, so the dedicated non-AppData folder is intentional. Its parent must be a private local Windows profile and must not be redirected/synchronized; have IT check ACLs and encryption. Preference files and the inbox can persist outside the package after uninstall. Confirm the actual path and marker are visible in File Explorer and in the browser. Do not connect both folders.
- In EdgeClinical, Settings > Devices & scanners > Scanner settings, use **Open installed Windows Scan Manager**, then **Connect ScanInbox folder**, paste the copied path. Use Chrome or Edge. Verify the app opened the exact canonical settings protocol. Verify an invalid/expired URI cannot initiate capture. With a fictional chart, request Scan ID and verify the app receives the random-job protocol and only opens capture after a fresh request and user confirmation.
- Test single-page and manual front/back batch, document category, browser preview, save, read-back, cancellation and expiry. Test driver multipage/duplex separately only if supported. Verify other clinic identities cannot read the saved record and that residual local files are absent or controlled. If protocol activation or folder visibility is defective, stop and correct packaging rather than bypassing OS/browser protections.
- Uninstall and perform IT-controlled residual fictional-file cleanup. Verify no stale protocol/default handler and retest Store upgrade. Record actual version, signed package identity, device and driver, outcomes and reviewer.
- Perform the full [hardware checklist](../ACCEPTANCE.md). No real patient documents before organizational security/clinical approval.

## 5. Enable the EHR Store link only after release approval

The EHR link is absent by default. After the exact Store product is published and verified, with hardware and clinical acceptance recorded, set both Cloud Run variables in the existing service using the normal approved deployment process:
- `EDGE_SCAN_STORE_PRODUCT_ID`: actual Microsoft Store product ID (12 uppercase alphanumeric characters starting with 9)
- `EDGE_SCAN_STORE_APPROVED=true`

Do not set guessed IDs or enable the approval early. The EHR constructs only an `https://apps.microsoft.com/detail/` link from that strict ID; it cannot point to an arbitrary provider. The public signed EXE download's SHA-256 gate stays separate and unchanged. The no-install Add scanned file route remains available. Set `EDGE_SCAN_STORE_APPROVED=false` to hide only the Store link. Preserve existing Cloud Run databases, service identity and secrets. No cloud production configuration is changed by the build.

For packaging and protocol behavior see:
- https://learn.microsoft.com/windows/apps/desktop/modernize/desktop-to-uwp-extensions
- https://learn.microsoft.com/windows/uwp/schemas/appxpackage/uapmanifestschema/element-uap3-protocol
- https://learn.microsoft.com/windows/uwp/porting/desktop-to-uwp-behind-the-scenes
