#!/usr/bin/env bash
# Кладёт новый ключ Reformboss в ~/.neuro-m-a-secrets/reformboss-key.txt.
# Ключ не печатается и не попадает в историю bash: ввод скрытый, без аргументов.
# Ключи выдаёт бот @iishkogatewaybot командой /key.
set -u
dir="$HOME/.neuro-m-a-secrets"
mkdir -p "$dir"
chmod 700 "$dir" 2>/dev/null || true

printf 'Вставь ключ Reformboss и нажми Enter (ввод не отображается): '
IFS= read -rs key
echo

key=$(printf '%s' "$key" | tr -d '[:space:]')
if [ "${#key}" -lt 20 ]; then
  echo "Слишком коротко (${#key} символов) — ничего не записал."
  exit 1
fi

printf '%s\n' "$key" > "$dir/reformboss-key.txt"
chmod 600 "$dir/reformboss-key.txt"
echo "Сохранено: $dir/reformboss-key.txt (символов: ${#key}). Значение не печаталось."
