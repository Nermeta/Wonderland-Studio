#!/usr/bin/env bash
# Put Wonderland Studio on Google Cloud Run, behind Google sign-in. Safe to run again (that updates it).
#   bash cloud/deploy.sh PROJECT_ID [--new-token]
# Later runs reuse the project, name, email and token from the last one.
# Optional environment: REGION, ALLOWED_EMAILS (comma-separated), GIT_NAME, GIT_EMAIL
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="" NEW_TOKEN=""
for a in "$@"; do
  case "$a" in
    --new-token) NEW_TOKEN=1 ;;
    -*) echo "Unknown option: $a" >&2; exit 1 ;;
    *) PROJECT="$a" ;;
  esac
done
LAST_PROJECT="$(git rev-parse --git-path studio-project 2>/dev/null || echo .studio-project)"
[ -n "$PROJECT" ] || [ ! -s "$LAST_PROJECT" ] || PROJECT="$(cat "$LAST_PROJECT")"
PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}"
[ -n "$PROJECT" ] || { echo "Usage: bash cloud/deploy.sh PROJECT_ID" >&2; exit 1; }

REGION="${REGION:-us-central1}"   # one of the regions with free bucket storage
SERVICE=wonderland-studio
SECRET=studio-github-token
BUCKET="$PROJECT-$SERVICE"
SA="$SERVICE@$PROJECT.iam.gserviceaccount.com"
export CLOUDSDK_CORE_PROJECT="$PROJECT" CLOUDSDK_CORE_DISABLE_PROMPTS=1
say() { printf '\n♠ %s\n' "$*"; }
retry() { local n; for n in 1 2 3 4 5; do "$@" && return 0; sleep $((n * 4)); done; return 1; }  # new accounts take a moment to exist

NUMBER="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')"
ME="$(gcloud config get-value account 2>/dev/null)"
# What the Studio already online was set up with, so an update asks nothing.
RUNNING="$(gcloud run services describe "$SERVICE" --region="$REGION" --format=json 2>/dev/null || true)"
saved() {
  printf %s "$RUNNING" | python3 -c '
import json, sys
try: env = json.load(sys.stdin)["spec"]["template"]["spec"]["containers"][0].get("env", [])
except Exception: env = []
print(next((e.get("value", "") for e in env if e.get("name") == sys.argv[1]), ""))' "$1"
}
ALLOWED_EMAILS="${ALLOWED_EMAILS:-$(saved STUDIO_ALLOWED_EMAILS)}"; ALLOWED_EMAILS="${ALLOWED_EMAILS:-$ME}"
GIT_NAME="${GIT_NAME:-$(saved GIT_AUTHOR_NAME)}"; GIT_EMAIL="${GIT_EMAIL:-$(saved GIT_AUTHOR_EMAIL)}"
[ -n "$ALLOWED_EMAILS" ] || { echo "Sign in first: gcloud auth login" >&2; exit 1; }
if [ -z "${GIT_NAME:-}" ]; then read -rp "Name to put on your commits: " GIT_NAME; fi
if [ -z "${GIT_EMAIL:-}" ]; then read -rp "Email to put on your commits (public on GitHub) [$ME]: " GIT_EMAIL; GIT_EMAIL="${GIT_EMAIL:-$ME}"; fi
case "$GIT_NAME$GIT_EMAIL$ALLOWED_EMAILS" in *'|'*) echo "Names and emails cannot contain |" >&2; exit 1 ;; esac

say "Turning on the Google services it needs"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com storage.googleapis.com iap.googleapis.com cloudresourcemanager.googleapis.com

say "Private storage for your drafts"
if ! gcloud storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
  gcloud storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
fi
LIFECYCLE="$(mktemp)"; CLEANUP="$(mktemp)"; trap 'rm -f "$LIFECYCLE" "$CLEANUP"' EXIT
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"numNewerVersions":20}}]}' > "$LIFECYCLE"
gcloud storage buckets update "gs://$BUCKET" --versioning --lifecycle-file="$LIFECYCLE"

say "An account for the Studio that can reach only its own storage and token"
gcloud iam service-accounts describe "$SA" >/dev/null 2>&1 || gcloud iam service-accounts create "$SERVICE" --display-name="Wonderland Studio"
retry gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$SA" --role=roles/storage.objectUser >/dev/null

gcloud secrets describe "$SECRET" >/dev/null 2>&1 || gcloud secrets create "$SECRET" --replication-policy=automatic
if [ -n "$NEW_TOKEN" ] || ! gcloud secrets versions describe latest --secret="$SECRET" >/dev/null 2>&1; then
  cat <<TXT

Make the token here. The page opens filled in; you only choose
"Only select repositories" -> nermeta.github.io, then Generate token:

https://github.com/settings/personal-access-tokens/new?name=Wonderland+Studio+$(date +%F)&target_name=Nermeta&expires_in=90&contents=write&pull_requests=write

TXT
  read -rsp "Paste the GitHub token (it will not show): " TOKEN; echo
  [ -n "$TOKEN" ] || { echo "No token given." >&2; exit 1; }
  printf %s "$TOKEN" | gcloud secrets versions add "$SECRET" --data-file=-
  unset TOKEN
fi
retry gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor >/dev/null

# Lets Settings -> GitHub save a replacement token.
retry gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:$SA" --role=roles/secretmanager.secretVersionAdder >/dev/null

# New projects do not let Cloud Run build from source until its build account has this role.
retry gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$NUMBER-compute@developer.gserviceaccount.com" \
  --role=roles/run.builder --condition=None >/dev/null

# Google's ready-made sign-in only covers people in the project's own organization.
if gcloud projects get-ancestors "$PROJECT" --format='value(type)' | grep -qx organization; then ORG=1; IAP=(--iap); else ORG=""; IAP=(); fi

# The Studio's "Update Studio" button starts a job that installs the newest published version. The job has its own account;
# the Studio may only start it and see how it went. When this file changes in a way an update needs, raise cloud/setup.txt.
UPDATER="studio-updater@$PROJECT.iam.gserviceaccount.com" JOB=studio-update SETUP="$(cat cloud/setup.txt)"
quiet() { retry "$@" >/dev/null; }
updater() {
  { gcloud iam service-accounts describe "$UPDATER" >/dev/null 2>&1 || gcloud iam service-accounts create studio-updater --display-name="Wonderland Studio updates"; } &&
  quiet gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$UPDATER" --role=roles/run.sourceDeveloper --condition=None &&
  quiet gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$UPDATER" --role=roles/serviceusage.serviceUsageConsumer --condition=None &&
  quiet gcloud iam service-accounts add-iam-policy-binding "$SA" --member="serviceAccount:$UPDATER" --role=roles/iam.serviceAccountUser &&
  quiet gcloud run jobs deploy "$JOB" --region="$REGION" --image=gcr.io/google.com/cloudsdktool/google-cloud-cli:slim --service-account="$UPDATER" \
    --tasks=1 --max-retries=0 --task-timeout=20m --memory=1Gi --set-env-vars="PROJECT=$PROJECT,REGION=$REGION,SERVICE=$SERVICE,SETUP=$SETUP" \
    --command=bash --args="-c,git clone -q --depth 1 -b studio-online https://github.com/Nermeta/Wonderland-Studio /tmp/studio && exec bash /tmp/studio/cloud/self-update.sh" &&
  quiet gcloud run jobs add-iam-policy-binding "$JOB" --region="$REGION" --member="serviceAccount:$SA" --role=roles/run.jobsExecutor &&
  quiet gcloud run jobs add-iam-policy-binding "$JOB" --region="$REGION" --member="serviceAccount:$SA" --role=roles/run.viewer
}
say "The Update Studio button"
if updater; then UPDATE_JOB="projects/$PROJECT/locations/$REGION/jobs/$JOB"; else UPDATE_JOB=""; echo "Note: could not set up the button. Everything else still works; keep using cloud/update.sh."; fi

say "Building and starting the Studio (a few minutes the first time)"
gcloud run deploy "$SERVICE" --source=. --region="$REGION" --no-allow-unauthenticated ${IAP[@]+"${IAP[@]}"} \
  --service-account="$SA" --execution-environment=gen2 --cpu=1 --memory=1Gi --min-instances=0 --max-instances=1 --concurrency=20 --timeout=180 \
  --clear-volumes --clear-volume-mounts \
  --add-volume="name=state,type=cloud-storage,bucket=$BUCKET,mount-options=uid=1000;gid=1000" --add-volume-mount="volume=state,mount-path=/state" \
  --set-secrets="GITHUB_TOKEN=$SECRET:latest" \
  --set-env-vars="^|^STUDIO_HOSTED=1|STUDIO_STATE_DIR=/state|STUDIO_CONFIG=/state/config.json|STUDIO_TEMPLATES=/state/templates.json|JEKYLL_REPO=/tmp/site|STUDIO_IAP_AUDIENCE=/projects/$NUMBER/locations/$REGION/services/$SERVICE|STUDIO_TOKEN_SECRET=projects/$NUMBER/secrets/$SECRET|STUDIO_UPDATE_JOB=$UPDATE_JOB|STUDIO_SETUP=$SETUP|STUDIO_VERSION=$(git rev-parse HEAD 2>/dev/null || true)|STUDIO_ALLOWED_EMAILS=$ALLOWED_EMAILS|GIT_AUTHOR_NAME=$GIT_NAME|GIT_AUTHOR_EMAIL=$GIT_EMAIL|GIT_COMMITTER_NAME=$GIT_NAME|GIT_COMMITTER_EMAIL=$GIT_EMAIL"

say "Letting you in"
gcloud beta services identity create --service=iap.googleapis.com >/dev/null
retry gcloud run services add-iam-policy-binding "$SERVICE" --region="$REGION" \
  --member="serviceAccount:service-$NUMBER@gcp-sa-iap.iam.gserviceaccount.com" --role=roles/run.invoker >/dev/null
if [ -n "$ORG" ]; then
  for e in ${ALLOWED_EMAILS//,/ }; do
    retry gcloud iap web add-iam-policy-binding --resource-type=cloud-run --service="$SERVICE" --region="$REGION" \
      --member="user:$e" --role=roles/iap.httpsResourceAccessor >/dev/null
  done
fi

echo '[{"name":"keep","action":{"type":"Keep"},"mostRecentVersions":{"keepCount":2}},{"name":"old","action":{"type":"Delete"},"condition":{"tagState":"any","olderThan":"1d"}}]' > "$CLEANUP"
gcloud artifacts repositories set-cleanup-policies cloud-run-source-deploy --location="$REGION" --policy="$CLEANUP" --no-dry-run >/dev/null \
  || echo "Note: could not set up deletion of old builds; they may slowly use up free storage."

printf %s "$PROJECT" > "$LAST_PROJECT"
URL="$(gcloud run services describe "$SERVICE" --region="$REGION" --format='value(status.url)')"
if [ -n "$ORG" ]; then
  say "Done. Open $URL and sign in as $ALLOWED_EMAILS (access can take a few minutes to start working)."
else
  cat <<TXT

♠ The Studio is running but still closed to everyone. This project has no Google organization,
  so sign-in needs these steps once in your browser:

  1. https://console.cloud.google.com/auth/overview?project=$PROJECT
     Set up the consent screen: audience External, and add $ALLOWED_EMAILS as a test user.
  2. https://console.cloud.google.com/run/detail/$REGION/$SERVICE/security?project=$PROJECT
     Under Authentication choose Identity-Aware Proxy (IAP), add $ALLOWED_EMAILS, and save.
  3. If signing in is refused, IAP needs its own OAuth client:
     https://docs.cloud.google.com/run/docs/securing/identity-aware-proxy-cloud-run

  Never choose "Allow public access". Then open $URL
TXT
fi
