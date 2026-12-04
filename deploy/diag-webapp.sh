#!/usr/bin/env bash
# Диагностика запуска Mini App: кнопка меню бота, привязка домена, запросы к странице.
set -u
cd /opt/neuro-army/backend || exit 1
TOKEN=$(grep -m1 '^LEAD_BOT_TOKEN=' .env | cut -d= -f2-)
echo "=== getMe ==="
curl -s --max-time 10 "https://api.telegram.org/bot${TOKEN}/getMe" | head -c 300; echo
echo "=== menu button ==="
curl -s --max-time 10 "https://api.telegram.org/bot${TOKEN}/getChatMenuButton" | head -c 400; echo
echo "=== requests to / and /admin (last 2h) ==="
grep -hE 'GET /(app|admin)?( |\?)' /var/log/nginx/access.log | tail -15
echo "=== page requests with UA ==="
grep -hE '"GET /(app)?[ ?]' /var/log/nginx/access.log | tail -10
echo "=== any Telegram UA ==="
grep -hic 'telegram' /var/log/nginx/access.log
echo "=== last 5 lines ==="
tail -5 /var/log/nginx/access.log
