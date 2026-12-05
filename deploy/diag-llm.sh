#!/usr/bin/env bash
# Диагностика каналов LLM: реальный chat-запрос в 1 токен на каждый канал. Ключи не печатаются.
cd /opt/neuro-army/backend || exit 1
set -a; . <(tr -d $'\r' < ./.env); set +a
echo '--- providers.yaml (имена и base_url)'
grep -nE '^[[:space:]]*[a-z_]+:|base_url' config/providers.yaml | head -40
url_of() { grep -A2 -- "- id: $1" config/providers.yaml | grep 'base_url:' | head -1 | sed -E 's/.*base_url:[[:space:]]*//; s/[[:space:]]*$//'; }
probe() {
  name=$1; url=$2; key=$3; model=$4
  echo "--- $name / $model ($url)"
  if [ -z "$url" ] || [ -z "$key" ]; then echo 'нет base_url или ключа'; return; fi
  curl -s -m 60 -o /tmp/llm-probe.json -w 'HTTP %{http_code} за %{time_total}s\n' "${url%/}/chat/completions" \
    -H "Authorization: Bearer $key" -H 'Content-Type: application/json' \
    -d "{\"model\":\"$model\",\"messages\":[{\"role\":\"user\",\"content\":\"ping\"}],\"max_tokens\":5}"
  head -c 500 /tmp/llm-probe.json; echo
}
PA=$(url_of positionapi); RB=$(url_of reformboss)
probe positionapi "$PA" "$POSITIONAPI_KEY" claude-sonnet-5
probe positionapi "$PA" "$POSITIONAPI_KEY" gpt-5.6-sol
probe reformboss "$RB" "$REFORMBOSS_KEY" claude-sonnet-5
echo '--- ошибки LLM в сервисе за 30 мин'
journalctl -u neuro-army --since '-30 min' --no-pager | grep -iE 'llm|aborted|quota|insufficient|429|402|403|503' | tail -15
