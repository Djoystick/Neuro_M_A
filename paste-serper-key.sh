#!/usr/bin/env bash
# Кладёт ключ Serper.dev в ~/.neuro-m-a-secrets/serper-key.txt.
# Ключ выдаёт https://serper.dev (2500 запросов бесплатно). Ввод скрытый, без аргументов.
set -u
dir="$HOME/.neuro-m-a-secrets"
mkdir -p "$dir"
chmod 700 "$dir" 2>/dev/null || true

printf 'Вставь ключ Serper и нажми Enter (ввод не отображается): '
IFS= read -rs key
echo

key=$(printf '%s' "$key" | tr -d '[:space:]')
if [ "${#key}" -lt 20 ]; then
  echo "Слишком коротко (${#key} символов) — ничего не записал."
  exit 1
fi

printf '%s\n' "$key" > "$dir/serper-key.txt"
chmod 600 "$dir/serper-key.txt"
echo "Сохранено: $dir/serper-key.txt (символов: ${#key}). Значение не печаталось."
