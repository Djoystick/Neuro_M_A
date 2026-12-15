#!/usr/bin/env bash
# Сессия разработки сайта ai.чекгорит.рф.
# Запуск: cd /root/Neuro_M_A && ./start-site-session.sh
# Выход: /exit или Ctrl+D (не kill -9 — ход может не сохраниться).
set -euo pipefail
SESSION_ID="2d1740be-62d7-4eab-a58a-36f00b825bcc"
PROJECT_DIR="/root/Neuro_M_A"
cd "$PROJECT_DIR"
SESS_FILE=$(ls "$HOME/.omp/agent/sessions/"*/*_"$SESSION_ID".jsonl 2>/dev/null | head -1 || true)
if [ -n "$SESS_FILE" ]; then
  exec omp --resume "$SESSION_ID"
fi
exec omp --session-id "$SESSION_ID" "Ты — отдельная сессия разработки сайта ai.чекгорит.рф. Прочитай site/HANDOFF.md, site/CONTENT.md и docs/SITE-PLAN.md. Работай только в site/** и site/nginx/**. Backend, боты и пульт не трогай. Начни с P1: дизайн-токены и wireframe одной страницы."
