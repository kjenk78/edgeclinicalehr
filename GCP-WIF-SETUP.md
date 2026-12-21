# EdgeClinical: Google Cloud keyless staging connection

## Scope and safety

This is phase 1 of a reviewed deployment connection, **authentication only**. It does not deploy LiveKit, the EHR, or any other resource. It does not grant the verifier project roles or create any private key. Use a dedicated, non-production Google Cloud project without patient data. Do not use the existing clinical production project. Check inherited IAM policies before relying on the service account having no resource permissions.

The trust policy matches the immutable GitHub repository ID and owner ID, the main branch, the exact verifier workflow path, a manual dispatch, and a GitHub-hosted runner. The only IAM grant created is Workload Identity User on the new verifier service account. The verification requests a five-minute access token and neither writes nor displays credentials. It does not confer Google Cloud console access or general admin access to ChatGPT.

## One-time Google Cloud setup

1. In your own authenticated Google Cloud Shell, identify an existing dedicated staging project ID. Make sure you have permissions to manage the required APIs, WIF pool/provider, and service account IAM. Do not share credentials or service account keys.
2. Retrieve and review this branch:

```sh
git clone --branch infra/edge-gcp-oidc-bootstrap --single-branch https://github.com/kjenk78/edgeclinicalehr.git edgeclinical-wif-setup
cd edgeclinical-wif-setup
cat scripts/bootstrap-gcp-wif.sh
```

3. With your staging project ID substituted, run:

```sh
bash scripts/bootstrap-gcp-wif.sh YOUR_STAGING_PROJECT_ID
```

The script requires an exact project confirmation and stops if the pool or service account already exists. It enables only the authentication-related APIs, creates the dedicated pool/provider/account, and binds the restricted GitHub principal. A failed partial run may leave new resources present. Stop and inspect them rather than rerunning blindly or replacing an existing pool. Allow several minutes for IAM propagation.

## Validate GitHub-to-Google connectivity

1. Review and merge this authentication-only PR to main when approved. GitHub requires the manual workflow to exist on the default branch.
2. On GitHub, navigate to Actions > Verify EdgeClinical staging Google Cloud OIDC > Run workflow. Select main.
3. Enter the two non-secret values printed by the script: workload_identity_provider and service_account.
4. A successful run reports that authentication succeeded. Do not paste token output, keys, or patient information into an issue or chat. This confirms token issuance only; not deployment access or HIPAA compliance.

## Future LiveKit pilot

After the authentication test succeeds, review the telehealth staging architecture, Google Cloud project and BAA coverage, firewall/TLS configuration, secrets storage, cost controls, and deployment/rollback plan. Create a **separate** staging deployment identity with narrowly scoped permissions for the chosen resources and a distinct protected workflow. Do not expand the verifier or grant Owner/Editor. Use synthetic patient data only, and do not connect production EHR/telehealth until security and functional checks pass.

## Disable the connection

An authorized cloud administrator can disable the dedicated workload identity provider or remove its Workload Identity User binding from the verifier service account. Inspect the project, pool, provider and account names before changing any existing resources. Allow outstanding short-lived tokens to expire. No production runtime uses this verifier.

## Official references

- https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines
- https://docs.github.com/en/actions/reference/security/oidc
- https://github.com/google-github-actions/auth/tree/v3.0.0
