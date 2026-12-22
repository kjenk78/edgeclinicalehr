# Private, self-signed Windows Scan Manager pilot (no Azure account)

This is an **internal, fictional-document test** on an IT-approved Windows test account, not a public or clinical release. The certificate is created locally, expires after 30 days, and is not publicly trusted. The private key is non-exportable and stays in the current user's Windows certificate store. Never use this method to open a public download gate, sign clinical prescriptions, or install on other clinics' machines.

## One-time preparation

1. Use an isolated Windows 10/11 test account on the scanner workstation, or an IT-approved build/test Windows machine connected to the scanner. Ensure no actual patient data is accessible to the test account. Have IT approve the temporary certificate trust. The manufacturer WIA driver and .NET Framework 4.8+ are required.
2. Obtain the **reviewed GitHub source revision**, not the unsigned CI installer. Extract the source to a private local folder. Review the builder and the source under `connector/native`. Do not run an unreviewed pull request.
3. Install the approved Windows SDK Signing Tools from Microsoft (https://developer.microsoft.com/windows/downloads/windows-sdk/) and Inno Setup 6 from the official publisher (https://jrsoftware.org/isdl.php). These are free build tools. IT should verify their publishers and installation sources. SignTool is usually under `C:\Program Files (x86)\Windows Kits\10\bin\<SDK version>\x64\signtool.exe`.
4. Open Windows PowerShell 5.1 normally (not elevated), change to the extracted `connector/native` directory. If the workstation policy prohibits running the reviewed builder, ask IT to run it under an approved build process or perform the documented signing/build steps. Do not change execution policies, use a bypass, turn off SmartScreen, or override organization controls.

## Build and sign

Run the reviewed builder, replacing the SignTool path with the installed path:

```powershell
.\build-private-pilot.ps1 -PilotOnly -SignToolPath 'C:\Program Files (x86)\Windows Kits\10\bin\<SDK version>\x64\signtool.exe'
```

The builder checks the signatures of the installed build tools, creates a fresh private build directory, and creates a 30-day code-signing certificate in the current user's Personal store. It exports **only the public .cer** and prints the exact thumbprint, then pauses. Do not proceed unless IT explicitly approves this trust change.

- Use `certmgr.msc` from that same test user. Inspect the displayed public certificate, confirm the subject, thumbprint and code-signing purpose, and import that exact certificate into **Current User > Trusted Root Certification Authorities > Certificates**. Do not add it to Local Computer or distribute it to anyone else. A root trust change is security-sensitive; if IT does not permit it, cancel and use the standard public release route instead.
- Return to PowerShell, enter the displayed thumbprint, and allow the builder to compile the native application, sign it with the exact certificate, run its fictional self-test, compile/sign the installer and uninstaller through Inno Setup, then verify the installer signature and SHA-256.
- The resulting file is **EdgeClinical_Scan_Manager_Private_Pilot_Setup.exe** under the printed private local build directory. The signed package must never be copied to `dist/downloads` or used to set `EDGE_SCAN_INSTALLER_SHA256`. Private pilot signatures intentionally do not have a public timestamp or publicly trusted identity. Public release verification requirements are unchanged.
- If a build or verify step fails, do not install the candidate. Windows policies can still block the private certificate. Do not override them.

## Install and test

1. Verify the installer digest against the builder's output using `Get-FileHash -Algorithm SHA256 -LiteralPath <full path>`. In File Explorer > installer Properties > Digital Signatures, confirm the signature is valid and the publisher thumbprint matches the printed local certificate. Do not continue if Windows blocks the install.
2. Double-click the verified installer on the same approved test user. Select Open Scan Manager. Check that the installed application and uninstaller in `%LOCALAPPDATA%\EdgeClinical\ScanManager` both have valid signatures from the exact same certificate. (Use Properties > Digital Signatures or Get-AuthenticodeSignature; never approve an unsigned uninstall helper.)
3. Select the Brother MFC as default scanner and test the connection. Use only fictional paper documents. Open the EHR test clinic, choose Settings > Devices & scanners, select Connect ScanInbox folder, then select `%LOCALAPPDATA%\EdgeClinical\ScanInbox`. In a fictional chart choose Scan ID, Scan insurance card or Scan document, confirm the type, scan, preview and save. Complete the rest of the hardware acceptance checklist in [ACCEPTANCE.md](ACCEPTANCE.md). Record the actual results, not patient information.
4. This test does not authorize real clinical scanning or public distribution. Use the scanned-file upload route for ordinary approved workflows while public installer signing is pending.

## Remove temporary trust after the test

Uninstall the pilot using Windows Installed apps **before** removing certificate trust. Exit Scan Manager. Have IT use certmgr.msc to remove the exact pilot certificate thumbprint from Current User Trusted Root Certification Authorities and Current User Personal, including its associated private key as appropriate. Do not remove other certificates. If the builder was canceled or failed, remove the exact certificate it created as well. Delete the private pilot build output and inspect the dedicated ScanInbox for fictional test files, following clinic IT policy. Do not delete real records. A new certificate and a new signed build are needed for a new pilot after expiry or removal.

## Public release

The private build is a separate local pilot. See RELEASE.md for the publicly trusted Authenticode route with independent publisher verification, trusted timestamp, clinical/hardware approval, approved binary hash, and Cloud Run release. A self-signed signature is not evidence of publicly validated publisher identity.
