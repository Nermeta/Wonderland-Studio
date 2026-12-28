#!/usr/bin/env bash
# Get the newest Studio and put it online. Remembers your project, name, email and token from last time.
#   bash cloud/update.sh [PROJECT_ID]
set -euo pipefail
{ # read whole before running: the pull may replace this file
  cd "$(dirname "$0")/.."
  git pull --ff-only
  exec bash cloud/deploy.sh "$@"
}
