#!/usr/bin/env bash
# Кладёт ключ NEXUS AI в ~/.neuro-m-a-secrets/nexus-key.txt.
# Значение не печатается, ввод скрытый, история bash чистая.
# Запуск: bash paste-nexus-key.sh
set -u
dir="$HOME/.neuro-m-a-secrets"
mkdir -p "$dir"
chmod 700 "$dir" 2>/dev/null || true

printf 'Вставь ключ NEXUS AI и нажми Enter (ввод не отображается): '
IFS= read -rs key
echo

key=$(printf '%s' "$key" | tr -d '[:space:]')
if [ "${#key}" -lt 20 ]; then
  echo "Слишком коротко (${#key} символов) — ничего не записал."
  exit 1
fi

printf '%s\n' "$key" > "$dir/nexus-key.txt"
chmod 600 "$dir/nexus-key.txt"
echo "Сохранено: $dir/nexus-key.txt (символов: ${#key}). Значение не печаталось."
