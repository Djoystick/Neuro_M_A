#!/usr/bin/env bash
# Атомарная выгрузка статики: rsync в новый релиз + симлинк current.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/.secrets.env"
KEY="${SSH_KEY/#\~/$HOME}"
SSH_OPTS=(-i "$KEY" -o IdentitiesOnly=yes -o ConnectTimeout=15)
TS="$(date +%Y%m%d-%H%M%S)"
REMOTE="$SITE_REMOTE_DIR"

test -r "$KEY" || { echo "нет SSH-ключа: $KEY" >&2; exit 1; }
test -f "$ROOT/index.html" || { echo "нет $ROOT/index.html — сначала собери сайт" >&2; exit 1; }

ssh "${SSH_OPTS[@]}" "$SSH_HOST" "mkdir -p '$REMOTE/releases/$TS'"
rsync -az --delete \
  --exclude '.secrets.env' --exclude 'releases' --exclude '.git' \
  -e "ssh -i $KEY -o IdentitiesOnly=yes" \
  "$ROOT/" "$SSH_HOST:$REMOTE/releases/$TS/"

ssh "${SSH_OPTS[@]}" "$SSH_HOST" "
  set -e
  ln -sfn 'releases/$TS' '$REMOTE/current'
  printf '%s\n' '$TS' > '$REMOTE/VERSION'
  nginx -t
  systemctl reload nginx
"
echo "выгружено: $TS → https://$DOMAIN"
