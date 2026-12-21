#!/usr/bin/env bash
# EdgeClinical staging-only GitHub OIDC identity verification. No deployment rights.
set -euo pipefail
[[ $# == 1 ]] || { echo "Usage: bash scripts/bootstrap-gcp-wif.sh STAGING_PROJECT_ID" >&2; exit 2; }
project="$1"
[[ "$project" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || { echo "Use a valid Google Cloud project ID." >&2; exit 2; }
command -v gcloud >/dev/null || { echo "Use authenticated Google Cloud Shell." >&2; exit 2; }

pool="edge-github-staging"
provider="github"
sa="edge-ci-verifier"
repo_id="1502065826"
owner_id="360012419"
workflow="kjenk78/edgeclinicalehr/.github/workflows/gcp-wif-verify.yml@refs/heads/main"
email="$sa@$project.iam.gserviceaccount.com"
number="$(gcloud projects describe "$project" --format='value(projectNumber)')"
[[ "$number" =~ ^[0-9]+$ ]] || { echo "Cannot verify staging project number." >&2; exit 1; }

echo "Target project:"
gcloud projects describe "$project" --format='table(projectId,projectNumber,name,lifecycleState)'
echo "Active identity:"
gcloud auth list --filter='status:ACTIVE' --format='value(account)'
echo "Continue only if this is a dedicated non-production project with no patient data."
echo "Creates a dedicated identity pool/provider and service account, enables authentication APIs."
echo "The account will have NO explicit project-level roles; only federation impersonation."
read -r -p "Type STAGING $project to confirm: " confirmation
[[ "$confirmation" == "STAGING $project" ]] || { echo "Cancelled."; exit 1; }

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com --project="$project"

# Fail closed rather than modifying existing resources or reusing a trust pool.
pool_list="$(gcloud iam workload-identity-pools list --location=global --project="$project" --show-deleted --format='value(name)')"
if grep -qE "/$pool$" <<<"$pool_list"; then
  echo "Pool already exists (or is soft-deleted); stop and inspect manually." >&2; exit 1
fi
sa_list="$(gcloud iam service-accounts list --project="$project" --format='value(email)')"
if grep -Fxq "$email" <<<"$sa_list"; then
  echo "Service account exists; stop and inspect manually." >&2; exit 1
fi

gcloud iam workload-identity-pools create "$pool" --project="$project" --location=global --display-name="EdgeClinical GitHub staging"
gcloud iam workload-identity-pools providers create-oidc "$provider" --project="$project" --location=global --workload-identity-pool="$pool" --display-name="EdgeClinical verifier workflow" --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.ref=assertion.ref,attribute.workflow_ref=assertion.workflow_ref,attribute.event_name=assertion.event_name,attribute.runner_environment=assertion.runner_environment" \
  --attribute-condition="attribute.repository_id == '$repo_id' && attribute.repository_owner_id == '$owner_id' && attribute.ref == 'refs/heads/main' && attribute.workflow_ref == '$workflow' && attribute.event_name == 'workflow_dispatch' && attribute.runner_environment == 'github-hosted'"

gcloud iam service-accounts create "$sa" --project="$project" --display-name="EdgeClinical staging OIDC verifier"
gcloud iam service-accounts add-iam-policy-binding "$email" --project="$project" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/$number/locations/global/workloadIdentityPools/$pool/attribute.repository_id/$repo_id" --condition=None

echo ""
echo "Identity resources created. Allow several minutes for IAM propagation."
echo "Use these non-secret values in the GitHub manual verification workflow after review/merge:"
printf 'workload_identity_provider: projects/%s/locations/global/workloadIdentityPools/%s/providers/%s\n' "$number" "$pool" "$provider"
printf 'service_account: %s\n' "$email"
echo "No deploy permissions, service account keys, video server, or patient-data access were granted by this script."
