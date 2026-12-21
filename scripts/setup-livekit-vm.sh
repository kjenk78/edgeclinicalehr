#!/usr/bin/env bash
# EdgeClinical telehealth pilot: self-hosted LiveKit media server on one small VM.
# Runs in the SEPARATE staging project (the one holding the edge-github-staging
# identity pool), never in the live EHR project. Safe to re-run: existing
# resources are reused, nothing is deleted.
#
#   bash scripts/setup-livekit-vm.sh [domain]
#
# Creates: compute + secret manager APIs, a static IP, one firewall rule for the
# media ports, two secrets (API key/secret, never printed), a VM service account
# that can read only those two secrets, and an e2-medium Debian VM running
# LiveKit + Caddy (automatic HTTPS once DNS points at the IP).
set -euo pipefail

DOMAIN="${1:-video.edgeclinicalehr.com}"
LIVE_PROJECT="project-69efb839-3564-4954-bd5"
REGION="us-central1"; ZONE="us-central1-a"
VM="edge-livekit"; IPNAME="edge-livekit-ip"; FW="edge-livekit-media"; TAG="edge-livekit"
SA_NAME="edge-livekit-vm"
LK_VERSION="${LK_VERSION:-v1.13.3}"   # pinned LiveKit server release (falls back to v1.10.0 if missing)

say(){ printf '\n== %s\n' "$*"; }

say "Finding the staging project"
P=""
for p in $(gcloud projects list --format='value(projectId)'); do
  [ "$p" = "$LIVE_PROJECT" ] && continue
  if gcloud iam workload-identity-pools describe edge-github-staging --location=global --project="$p" >/dev/null 2>&1; then P="$p"; break; fi
done
if [ -z "$P" ]; then echo "No staging project with the edge-github-staging pool was found. Nothing created."; exit 1; fi
[ "$P" != "$LIVE_PROJECT" ] || { echo "Refusing to use the live EHR project."; exit 1; }
echo "Staging project: $P"

say "Enabling APIs (compute, secret manager)"
gcloud services enable compute.googleapis.com secretmanager.googleapis.com --project "$P"

say "Static IP"
gcloud compute addresses describe "$IPNAME" --region "$REGION" --project "$P" >/dev/null 2>&1 || \
  gcloud compute addresses create "$IPNAME" --region "$REGION" --project "$P"
IP=$(gcloud compute addresses describe "$IPNAME" --region "$REGION" --project "$P" --format='value(address)')
echo "IP: $IP"

say "Firewall rule for media ports"
gcloud compute firewall-rules describe "$FW" --project "$P" >/dev/null 2>&1 || \
  gcloud compute firewall-rules create "$FW" --project "$P" --network default --direction INGRESS \
    --action allow --rules tcp:80,tcp:443,tcp:7881,udp:3478,udp:50000-60000 \
    --source-ranges 0.0.0.0/0 --target-tags "$TAG" \
    --description "EdgeClinical LiveKit pilot: HTTPS/WSS, TLS issuance, WebRTC TCP/UDP, TURN UDP"

say "API key and secret (stored in Secret Manager, not printed)"
if ! gcloud secrets describe edge-livekit-key --project "$P" >/dev/null 2>&1; then
  printf 'API%s' "$(openssl rand -hex 6)" | gcloud secrets create edge-livekit-key --project "$P" --replication-policy automatic --data-file=- >/dev/null
fi
if ! gcloud secrets describe edge-livekit-secret --project "$P" >/dev/null 2>&1; then
  printf '%s' "$(openssl rand -base64 48 | tr -dc 'A-Za-z0-9' | head -c 48)" | gcloud secrets create edge-livekit-secret --project "$P" --replication-policy automatic --data-file=- >/dev/null
fi
echo "Secrets: edge-livekit-key, edge-livekit-secret"

say "VM service account (reads only the two secrets)"
SA="$SA_NAME@$P.iam.gserviceaccount.com"
gcloud iam service-accounts describe "$SA" --project "$P" >/dev/null 2>&1 || \
  gcloud iam service-accounts create "$SA_NAME" --project "$P" --display-name "EdgeClinical LiveKit VM"
for s in edge-livekit-key edge-livekit-secret; do
  gcloud secrets add-iam-policy-binding "$s" --project "$P" --member "serviceAccount:$SA" --role roles/secretmanager.secretAccessor >/dev/null
done

say "VM"
STARTUP=$(mktemp)
cat > "$STARTUP" <<'BOOT'
#!/bin/bash
set -euo pipefail
md(){ curl -fs -H Metadata-Flavor:Google "http://metadata.google.internal/computeMetadata/v1/instance/attributes/$1"; }
DOMAIN=$(md livekit-domain); LKV=$(md livekit-version)
command -v docker >/dev/null || { apt-get update -y && apt-get install -y docker.io; }
systemctl enable --now docker
KEY=$(gcloud secrets versions access latest --secret=edge-livekit-key)
SECRET=$(gcloud secrets versions access latest --secret=edge-livekit-secret)
install -d -m 700 /opt/livekit
umask 077
cat > /opt/livekit/livekit.yaml <<EOF
port: 7880
rtc:
  tcp_port: 7881
  port_range_start: 50000
  port_range_end: 60000
  use_external_ip: true
turn:
  enabled: true
  domain: $DOMAIN
  udp_port: 3478
keys:
  $KEY: $SECRET
room:
  auto_create: false
  max_participants: 2
logging:
  level: info
EOF
cat > /opt/livekit/Caddyfile <<EOF
$DOMAIN {
  reverse_proxy 127.0.0.1:7880
}
EOF
chmod 644 /opt/livekit/Caddyfile
docker pull "livekit/livekit-server:$LKV" || LKV=v1.10.0
docker rm -f livekit caddy >/dev/null 2>&1 || true
docker run -d --name livekit --restart unless-stopped --network host \
  -v /opt/livekit/livekit.yaml:/etc/livekit.yaml:ro "livekit/livekit-server:$LKV" --config /etc/livekit.yaml
docker run -d --name caddy --restart unless-stopped --network host \
  -v /opt/livekit/Caddyfile:/etc/caddy/Caddyfile:ro -v caddy_data:/data caddy:2
BOOT
if ! gcloud compute instances describe "$VM" --zone "$ZONE" --project "$P" >/dev/null 2>&1; then
  gcloud compute instances create "$VM" --project "$P" --zone "$ZONE" \
    --machine-type e2-medium --image-family debian-12 --image-project debian-cloud \
    --boot-disk-size 20GB --address "$IP" --tags "$TAG" \
    --service-account "$SA" --scopes cloud-platform \
    --shielded-secure-boot --shielded-vtpm --shielded-integrity-monitoring \
    --metadata "livekit-domain=$DOMAIN,livekit-version=$LK_VERSION" \
    --metadata-from-file startup-script="$STARTUP"
else
  gcloud compute instances add-metadata "$VM" --zone "$ZONE" --project "$P" \
    --metadata "livekit-domain=$DOMAIN,livekit-version=$LK_VERSION" --metadata-from-file startup-script="$STARTUP"
fi
rm -f "$STARTUP"

say "DONE"
echo "Add this DNS record at your domain registrar:"
echo "   Type A   Host ${DOMAIN%%.*}   Value $IP"
echo "HTTPS starts automatically a few minutes after DNS updates."
