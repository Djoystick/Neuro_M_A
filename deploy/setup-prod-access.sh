#!/usr/bin/env bash
set -euo pipefail

# =====================================================================
# ЗАПОЛНИ ЭТИ ПОЛЯ ПЕРЕД ЗАПУСКОМ
# =====================================================================
# IP/домен, пользователь и порт берутся из панели FirstVDS или из уже
# работающего SSH-подключения. Для текущего прода известны значения ниже.
PROD_HOST="153.76.166.249"
PROD_USER="root"
PROD_PORT="22"

# ОБЯЗАТЕЛЬНО ЗАМЕНИ это значение настоящим отпечатком сервера.
# Где взять: зайди на VDS через консоль FirstVDS или существующий SSH и выполни:
#   ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
# Команда покажет строку вида:
#   256 SHA256:AbCd... root@server (ED25519)
# Сюда вставь только часть SHA256:AbCd... целиком.
EXPECTED_HOST_FINGERPRINT="ВСТАВЬ_SHA256_ОТПЕЧАТОК_С_СЕРВЕРА"

# Папка проекта, БД и systemd-сервис на проде. Значения уже известны
# из STATE.md и deploy/neuro-army.service; менять только если прод переехал.
PROD_PROJECT_DIR="/opt/neuro-army"
PROD_DB_PATH="/opt/neuro-army/backend/data/app.db"
PROD_SERVICE="neuro-army"

# Эти значения придумываются локально и ниоткуда не копируются.
# KEY_PATH — куда сохранить новый приватный ключ на телефоне.
# SSH_HOST_ALIAS — короткое локальное имя сервера.
KEY_PATH="$HOME/.ssh/neuro_m_a_prod"
SSH_HOST_ALIAS="neuro-prod"

# yes — скрипт остановится и подождёт, пока публичный ключ добавят на VDS.
WAIT_FOR_AUTHORIZED_KEY="yes"
# =====================================================================

mkdir -p "$HOME/.ssh" "$(dirname "$KEY_PATH")"
chmod 700 "$HOME/.ssh"

if [[ ! -f "$KEY_PATH" ]]; then
  ssh-keygen -t ed25519 -C "neuro-m-a-prod" -f "$KEY_PATH" -N ""
else
  echo "Использую существующий ключ: $KEY_PATH"
fi
chmod 600 "$KEY_PATH"
chmod 644 "$KEY_PATH.pub"

PUBLIC_KEY="$(cat "$KEY_PATH.pub")"
cat <<EOF

=====================================================================
1. Скопируй этот ПУБЛИЧНЫЙ ключ целиком:
=====================================================================
$PUBLIC_KEY

2. Зайди на VDS через консоль FirstVDS или уже работающий SSH.

3. На сервере выполни команды ниже. Публичный ключ уже подставлен:

mkdir -p ~/.ssh
chmod 700 ~/.ssh
echo '$PUBLIC_KEY' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys

Если PROD_USER не root, эти команды нужно выполнять от имени PROD_USER,
чтобы ключ попал в его домашнюю папку.

Приватный ключ $KEY_PATH никому не отправляй и на сервер не копируй.
EOF

if [[ -z "$EXPECTED_HOST_FINGERPRINT" || "$EXPECTED_HOST_FINGERPRINT" == ВСТАВЬ_* ]]; then
  cat >&2 <<'EOF'

Остановлено: не заполнен EXPECTED_HOST_FINGERPRINT.
На VDS выполни:
  ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
Затем вставь SHA256:... в начало этого скрипта и запусти его снова.
Ключ уже создан и при повторном запуске не перезапишется.
EOF
  exit 2
fi

TMP_KNOWN_HOSTS="$(mktemp)"
trap 'rm -f "$TMP_KNOWN_HOSTS"' EXIT

echo
echo "Получаю host key сервера и сверяю отпечаток..."
ssh-keyscan -p "$PROD_PORT" -t ed25519 "$PROD_HOST" > "$TMP_KNOWN_HOSTS" 2>/dev/null
if [[ ! -s "$TMP_KNOWN_HOSTS" ]]; then
  echo "Ошибка: сервер не отдал ed25519 host key. Проверь PROD_HOST и PROD_PORT." >&2
  exit 1
fi

ACTUAL_HOST_FINGERPRINT="$(ssh-keygen -lf "$TMP_KNOWN_HOSTS" | awk '{print $2}')"
echo "Ожидаемый отпечаток: $EXPECTED_HOST_FINGERPRINT"
echo "Фактический отпечаток: $ACTUAL_HOST_FINGERPRINT"
if [[ "$ACTUAL_HOST_FINGERPRINT" != "$EXPECTED_HOST_FINGERPRINT" ]]; then
  echo "Ошибка: отпечатки не совпали. Подключение остановлено." >&2
  echo "Не отключай проверку host key; сначала выясни, почему ключ сервера другой." >&2
  exit 1
fi

touch "$HOME/.ssh/known_hosts"
chmod 600 "$HOME/.ssh/known_hosts"
ssh-keygen -R "$PROD_HOST" -f "$HOME/.ssh/known_hosts" >/dev/null 2>&1 || true
ssh-keygen -R "[$PROD_HOST]:$PROD_PORT" -f "$HOME/.ssh/known_hosts" >/dev/null 2>&1 || true
cat "$TMP_KNOWN_HOSTS" >> "$HOME/.ssh/known_hosts"

touch "$HOME/.ssh/config"
chmod 600 "$HOME/.ssh/config"
if grep -Eq "^Host[[:space:]]+$SSH_HOST_ALIAS([[:space:]]|$)" "$HOME/.ssh/config"; then
  echo "SSH-алиас $SSH_HOST_ALIAS уже есть в ~/.ssh/config — не дублирую."
else
  cat >> "$HOME/.ssh/config" <<EOF

Host $SSH_HOST_ALIAS
  HostName $PROD_HOST
  User $PROD_USER
  Port $PROD_PORT
  IdentityFile $KEY_PATH
  IdentitiesOnly yes
EOF
fi

if [[ "$WAIT_FOR_AUTHORIZED_KEY" == "yes" ]]; then
  read -r -p "После добавления публичного ключа на VDS нажми Enter... " _
fi

echo "Проверяю вход на прод без пароля..."
ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=yes "$SSH_HOST_ALIAS" \
  "hostname; whoami; test -d '$PROD_PROJECT_DIR'; systemctl is-active '$PROD_SERVICE'; ls -lh '$PROD_DB_PATH'"

echo
echo "Готово: SSH-доступ к проду настроен. Проверка: ssh $SSH_HOST_ALIAS"
echo "Теперь напиши ассистенту: доступ к проду готов."
