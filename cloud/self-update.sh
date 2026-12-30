#!/usr/bin/env bash
# What the Studio's "Update Studio" button runs, inside a Cloud Run job made by deploy.sh. It replaces the program and
# keeps every setting. PROJECT, REGION, SERVICE and SETUP come from the job.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(cat cloud/setup.txt)" != "$SETUP" ]; then echo "This update changes the Google setup. Run bash cloud/update.sh in Cloud Shell." >&2; exit 3; fi
gcloud run deploy "$SERVICE" --source=. --project="$PROJECT" --region="$REGION" --quiet \
  --update-env-vars="STUDIO_VERSION=$(git rev-parse HEAD)"
