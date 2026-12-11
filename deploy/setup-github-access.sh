#!/usr/bin/env bash
set -euo pipefail

# =====================================================================
# ЗАПОЛНИ ЭТИ ПОЛЯ ПЕРЕД ЗАПУСКОМ
# =====================================================================
# Владелец и имя репозитория берутся из адреса GitHub:
# https://github.com/Djoystick/Neuro_M_A
#                    ^^^^^^^^^ ^^^^^^^^^
#                    владелец  репозиторий
REPO_OWNER="Djoystick"
REPO_NAME="Neuro_M_A"

# Папка проекта на телефоне. Узнать можно командой pwd, находясь в проекте.
PROJECT_DIR="/root/Neuro_M_A"

# Эти значения придумываются локально и ниоткуда не копируются.
# KEY_PATH — куда сохранить новый приватный ключ. Файл не должен существовать
#            как чужой ключ; если ключ уже создан этим скриптом, он сохранится.
# SSH_HOST_ALIAS — короткое локальное имя для github.com.
KEY_PATH="$HOME/.ssh/neuro_m_a_github"
SSH_HOST_ALIAS="github-neuro"
GIT_REMOTE_NAME="origin"

# yes — скрипт остановится и подождёт, пока публичный ключ добавят на GitHub.
WAIT_FOR_DEPLOY_KEY="yes"
# =====================================================================

if [[ ! -d "$PROJECT_DIR/.git" ]]; then
  echo "Ошибка: в PROJECT_DIR нет Git-репозитория: $PROJECT_DIR" >&2
  exit 1
fi

mkdir -p "$HOME/.ssh" "$(dirname "$KEY_PATH")"
chmod 700 "$HOME/.ssh"

if [[ ! -f "$KEY_PATH" ]]; then
  ssh-keygen -t ed25519 -C "neuro-m-a-github" -f "$KEY_PATH" -N ""
else
  echo "Использую существующий ключ: $KEY_PATH"
fi
chmod 600 "$KEY_PATH"
chmod 644 "$KEY_PATH.pub"

cat <<EOF

=====================================================================
1. Скопируй этот ПУБЛИЧНЫЙ ключ целиком:
=====================================================================
EOF
cat "$KEY_PATH.pub"
cat <<EOF

2. Открой страницу добавления deploy key:
   https://github.com/$REPO_OWNER/$REPO_NAME/settings/keys/new

3. Заполни на GitHub:
   Title: Neuro_M_A phone
   Key: вставь публичный ключ выше
   Allow write access: ВКЛЮЧИ обязательно

4. Нажми Add key.

Приватный ключ $KEY_PATH никому не отправляй и никуда не вставляй.
EOF

if [[ "$WAIT_FOR_DEPLOY_KEY" == "yes" ]]; then
  read -r -p "После добавления ключа на GitHub нажми Enter... " _
fi

touch "$HOME/.ssh/config"
chmod 600 "$HOME/.ssh/config"
if grep -Eq "^Host[[:space:]]+$SSH_HOST_ALIAS([[:space:]]|$)" "$HOME/.ssh/config"; then
  echo "SSH-алиас $SSH_HOST_ALIAS уже есть в ~/.ssh/config — не дублирую."
else
  cat >> "$HOME/.ssh/config" <<EOF

Host $SSH_HOST_ALIAS
  HostName github.com
  User git
  IdentityFile $KEY_PATH
  IdentitiesOnly yes
EOF
fi

cd "$PROJECT_DIR"
REMOTE_URL="git@$SSH_HOST_ALIAS:$REPO_OWNER/$REPO_NAME.git"
if git remote get-url "$GIT_REMOTE_NAME" >/dev/null 2>&1; then
  git remote set-url "$GIT_REMOTE_NAME" "$REMOTE_URL"
else
  git remote add "$GIT_REMOTE_NAME" "$REMOTE_URL"
fi

echo
echo "Проверяю SSH-авторизацию GitHub..."
SSH_OUTPUT="$(ssh -T "git@$SSH_HOST_ALIAS" 2>&1 || true)"
printf '%s\n' "$SSH_OUTPUT"
if ! grep -Eiq 'successfully authenticated|Hi .*! You' <<<"$SSH_OUTPUT"; then
  echo "Ошибка: GitHub не принял ключ. Проверь deploy key и Allow write access." >&2
  exit 1
fi

echo "Проверяю чтение репозитория..."
git ls-remote "$GIT_REMOTE_NAME" HEAD

echo
echo "Готово: GitHub-доступ настроен. Remote: $REMOTE_URL"
echo "Теперь напиши ассистенту: доступ к GitHub готов."
