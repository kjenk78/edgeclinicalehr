#!/usr/bin/env bash
# Recent test-EHR API requests and server messages (no record contents).
P=edgeclinical-staging; M=${1:-40m}
echo "== API requests (last $M)"
gcloud logging read 'httpRequest.requestUrl:"/api/" AND NOT httpRequest.requestUrl:"/api/records"' --project $P --freshness $M --limit 25 \
  --format='value(timestamp.date("%H:%M:%S"),httpRequest.requestMethod,httpRequest.status,httpRequest.requestUrl.segment(3))' 2>/dev/null | sed 's#https://[^/]*##'
echo "== Server messages (last $M)"
gcloud logging read 'resource.type="cloud_run_revision" AND textPayload:*' --project $P --freshness $M --limit 15 --format='value(timestamp.date("%H:%M:%S"),textPayload)' 2>/dev/null | cut -c1-200
