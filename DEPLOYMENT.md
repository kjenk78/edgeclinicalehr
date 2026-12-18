# Google Cloud Run deployment

This repository contains a **fictional-data preview** only. The browser-local records and sample sign-ins do not provide a real EHR security boundary. Do not enter real credentials or patient data. Use an authenticated, development-only Cloud Run service; do not enable anonymous internet access.

## 1. Choose the Google Cloud project

Open [Cloud Run](https://console.cloud.google.com/run) in your Google Cloud account. Select an existing, dedicated development project or create one named EdgeClinical EHR Development. Review and approve billing in your own account before provisioning anything. Cloud Run, Cloud Build, Artifact Registry, logging, and network usage may incur charges.

## 2. Connect the repository

In Cloud Run, choose to create a service with continuous deployment from a repository. Use Cloud Build or Developer Connect, then authorize the GitHub connection for **only** `kjenk78/edgeclinicalehr`.

- Repository: `kjenk78/edgeclinicalehr`
- Branch: `^main$` (if a regular expression is requested)
- Build type: Dockerfile
- Dockerfile location: `/Dockerfile` (repository root)
- Service name: `edgeclinical-ehr-preview`
- Region: `us-central1` (recommended starting point; select your preferred region)
- Container port: 8080
- Authentication: Require authentication; leave anonymous invocation disabled
- Execution: request-based billing
- Minimum instances: 0
- Maximum instances: 1 (starting development cap)
- CPU: 1 vCPU
- Memory: 256 MiB, or the lowest supported setting offered for the configuration

Review the resource and billing settings, then create the service. Confirm successful build/deployment and copy the service URL. Settings may vary with project policy and console version. One maximum instance is not a guaranteed spending limit.

## 3. Alternative: deploy the current commit once from Cloud Shell

Use this path **only in the intended development project** and after reviewing billing. Enable the required APIs and build permissions if prompted. Replace the placeholder with your actual Google Cloud project ID. This path deploys source once; it does not create continuous deployment.

```bash
git clone https://github.com/kjenk78/edgeclinicalehr.git
cd edgeclinicalehr
PROJECT_ID='YOUR_GOOGLE_CLOUD_PROJECT_ID'
REGION='us-central1'
gcloud run deploy edgeclinical-ehr-preview \
  --project="$PROJECT_ID" \
  --region="$REGION" \
  --source=. \
  --no-allow-unauthenticated \
  --cpu=1 \
  --memory=256Mi \
  --min-instances=0 \
  --max-instances=1 \
  --port=8080
```

Prerequisites: Cloud Run, Cloud Build and Artifact Registry APIs; appropriate Cloud Run deployment/build and service-account permissions; an active billing account. If deployment fails due to permissions, grant only the necessary roles in accordance with your project policy; do not use broad Owner permissions as a workaround.

## 4. Test the private service

Grant the intended tester only Cloud Run Invoker access if needed. Run the following on your own computer using your authenticated Google Cloud CLI (or in Cloud Shell and open its web preview for port 8080, if available):

```bash
gcloud run services proxy edgeclinical-ehr-preview --project="$PROJECT_ID" --region="$REGION" --port=8080
```

Open http://localhost:8080 on the same computer. Alternatively configure Identity-Aware Proxy for authorized browser users through Google Cloud Console. Cloud Run IAM/IAP access is not the EHR's clinical authentication system.

Check the landing page, separate staff and patient login popups, assigned clinic workflow, administrator console, and browser-local demo data. The `/health` route returns `ok` when the container is responding. (Cloud Run reserves paths ending in `z`, so `/healthz` is not reachable there.)

## 5. Cost and deployment guardrails

Start at zero minimum instances with request-based billing and one maximum instance. Configure billing budget alerts and review Cloud Build, Artifact Registry, and logs separately. Budget alerts do not automatically cap ordinary spending. Avoid production databases, real telehealth traffic or patient files during this stage.

## Before a production EHR

Move clinical data to a securely configured server-side database and object storage. Establish authenticated identities, server-side clinic isolation and role permission enforcement, immutable signed notes, audit records, encrypted backups, incident response and recovery procedures. Verify the legal and compliance arrangements for the specific Google Cloud services and integration vendors before processing PHI. The current prototype is not an approved clinical system.

Official references:
- [Deploy from a repository](https://docs.cloud.google.com/run/docs/quickstarts/deploy-continuously)
- [Cloud Run container runtime contract](https://docs.cloud.google.com/run/docs/container-contract)
- [Test a private service](https://docs.cloud.google.com/run/docs/authenticating/developers)
- [IAP for Cloud Run](https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run)
- [Billing settings](https://docs.cloud.google.com/run/docs/configuring/billing-settings)
