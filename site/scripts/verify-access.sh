#!/usr/bin/env bash
# Проверка доступов к серверу. Значения секретов не печатает.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck disable=SC1091
source "$ROOT/.secrets.env"
KEY="${SSH_KEY/#\~/$HOME}"
fail=0
ok()   { printf 'OK   %s\n' "$1"; }
bad()  { printf 'FAIL %s\n' "$1"; fail=1; }
[ -r "$KEY" ] && ok "SSH-ключ на месте (права $(stat -c %a "$KEY" 2>/dev/null))" || bad "нет SSH-ключа: $KEY"
[ -r "$GH_TOKEN_FILE" ] && ok "GitHub-токен на месте" || bad "нет токена: $GH_TOKEN_FILE"
out=$(ssh -i "$KEY" -o IdentitiesOnly=yes -o ConnectTimeout=15 -o StrictHostKeyChecking=accept-new "$SSH_HOST" 'cat /opt/neuro-army/VERSION; systemctl is-active neuro-army; test -w /opt/neuro-army' 2>&1)
if [ $? -eq 0 ]; then
  printf '%s\n' "$out" | sed 's/^/     /'
  ok "SSH до сервера, /opt/neuro-army доступен на запись"
else
  bad "SSH не проходит: $(printf '%s' "$out" | head -2 | tr '\n' ' ')"
fi
if getent hosts "$DOMAIN_PUNY" >/dev/null 2>&1 || host "$DOMAIN_PUNY" 8.8.8.8 >/dev/null 2>&1; then
  ok "DNS $DOMAIN_PUNY резолвится"
else
  bad "DNS $DOMAIN_PUNY не резолвится"
fi
exit "$fail"
