# Outbound fax through SignalWire

Send-only. It reuses the SignalWire project, signing key and number already set up for texting (see SIGNALWIRE-SETUP.md). It is off until the settings below are added to the server. The EHR never receives faxes.

## Before turning it on

1. Confirm in writing that the signed SignalWire BAA covers fax, including stored documents and logs.
2. In SignalWire, confirm the sending number supports fax. If it doesn't, get a fax-capable number and set `SIGNALWIRE_FAX_FROM`.
3. Create an API token with the Fax permission. Store it in Secret Manager as its own secret and reference it as `SIGNALWIRE_FAX_API_TOKEN`. Don't paste it into chat, GitHub or the EHR.

## Settings on the Cloud Run service

| Name | Value |
|---|---|
| `EDGE_FAX_MODE` | `pilot` first, then `live` |
| `SIGNALWIRE_FAX_TEST_TO` | The clinic's own fax machine, `+1` and ten digits |
| `SIGNALWIRE_FAX_API_TOKEN` | Secret reference. Optional if the texting token already has the Fax permission |
| `SIGNALWIRE_FAX_FROM` | Optional. Defaults to `SIGNALWIRE_FROM` |
| `EDGE_FAX_BAA_CONFIRMED` | `true`, only after step 1. Required for `live` |

In `pilot`, the only fax that can be sent is a fixed test page with no patient information, to the clinic's own machine (Fax records > Send test page). Patient records can be sent only in `live`.

SignalWire downloads the document from `https://edgeclinicalehr.com/api/fax/media/...` and reports results to `https://edgeclinicalehr.com/api/fax/signalwire/status`, so the tested code must be serving that domain. A tagged revision without traffic can't complete a fax.

## Turning clinics on

The settings above make faxing available. Each clinic site is still off until the organization administrator turns it on in Administrator console > Manage site > Outbound fax. All sites send from the same number. The choice is stored in `faxSites`, which ordinary record saves can't write.

## How patient information is protected

- The person sees the exact PDF before sending. The server sends that stored PDF once.
- Only signed, unmasked notes for the selected patient are accepted.
- The cover page lists record types only, never the patient's name, dates or diagnoses.
- The document address holds a random 256-bit key for one fax. It stops working when the fax finishes, or after 90 minutes. Request logs can contain the address, so limit who can read them.
- The PDF is deleted when SignalWire reports a final result. Unsent previews and unfinished faxes expire (30 and 90 minutes) and are removed the next time someone at the clinic opens the fax window.
- The recipient, number, record list, page count, sender and result are kept for disclosure records, and each send is written to the audit log.
- Failed or unclear sends are never retried automatically.
