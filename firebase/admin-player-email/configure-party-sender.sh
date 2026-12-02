#!/usr/bin/env bash
set +x
set +a
set -euo pipefail
unset sender_token

if [[ $# -ne 2 || ! $1 =~ ^AC[[:xdigit:]]{32}$ || ! $2 =~ ^MG[[:xdigit:]]{32}$ ]]; then
  echo "Usage: bash configure-party-sender.sh ACCOUNT_SID MESSAGING_SERVICE_SID" >&2
  exit 2
fi

account_sid=$1
service_sid=$2
project=usairsoftfield
cd -- "$(dirname -- "$0")"
for tool in firebase gcloud npm jq curl sha256sum; do
  command -v "$tool" >/dev/null || { echo "Missing $tool. Run this command in Google Cloud Shell." >&2; exit 1; }
done

# Complete local checks before collecting or changing credentials.
npm ci --prefix functions
npm test --prefix functions
export CLOUDSDK_CORE_LOG_HTTP=false
secret_names=$(gcloud secrets list --project="$project" --format='value(name.basename())')

IFS= read -rs -p "Paste the USAW Twilio Auth Token (hidden), then press Enter: " sender_token </dev/tty
printf '\n' >/dev/tty
[[ -n $sender_token ]] || { echo "A Twilio Auth Token is required." >&2; exit 1; }
# The credential travels through stdin, never in curl's command-line arguments.
{
  printf 'Authorization: Basic '
  printf '%s:%s' "$account_sid" "$sender_token" | base64 -w0
  printf '\n'
} | curl --disable --fail --silent --show-error --max-time 20 --header @- \
  "https://messaging.twilio.com/v1/Services/$service_sid" |
  jq -e --arg account "$account_sid" --arg service "$service_sid" \
    '(.account_sid == $account) and (.sid == $service)' >/dev/null || {
    echo "Twilio could not verify the account, token and Messaging Service together. No secrets were changed." >&2
    exit 1
  }

save_secret() {
  local name=$1 value=$2 latest_state current_hash requested_hash
  if grep -Fxq "$name" <<<"$secret_names"; then
    latest_state=$(gcloud secrets versions list "$name" --project="$project" --limit=1 \
      --sort-by='~createTime' --format='value(state)')
    if [[ $latest_state == ENABLED ]]; then
      current_hash=$(gcloud secrets versions access latest --secret="$name" --project="$project" \
        --format='get(payload.data)' | tr '_-' '/+' | base64 -d | sha256sum)
      requested_hash=$(printf '%s' "$value" | sha256sum)
      if [[ $current_hash == "$requested_hash" ]]; then
        printf 'Keeping the existing version of %s.\n' "$name"
        return
      fi
    fi
    printf '%s' "$value" | gcloud secrets versions add "$name" --project="$project" --data-file=-
  else
    printf '%s' "$value" | gcloud secrets create "$name" --project="$project" --replication-policy=automatic --data-file=-
  fi
}

save_secret TWILIO_ACCOUNT_SID "$account_sid"
save_secret TWILIO_AUTH_TOKEN "$sender_token"
save_secret TWILIO_MESSAGING_SERVICE_SID "$service_sid"
unset sender_token
firebase deploy --config firebase.json --project "$project" --only functions:admin-player-email:sendPartyOrganizerText
