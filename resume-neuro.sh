#!/usr/bin/env bash
# Запуск omp с сессией Neuro_M_A от 2026-12-10.
# Использование: ./resume-neuro.sh
# Закрытие: Ctrl+C или /exit — сессия пишется на диск после каждого хода.
# Не использовать kill -9: последний незавершённый ход может не сохраниться.
set -euo pipefail
SESSION_ID="01a26043-27bc-77a5-8052-d43e76e9defa"
PROJECT_DIR="/root/Neuro_M_A"
cd "$PROJECT_DIR"
exec omp --resume "$SESSION_ID"
