# Нейро-армия → ИИ-штат агентства

Рабочая папка проекта. Разрабатываем «ИИ-штат агентства»:
собственный резолвер моделей → сотрудники-агенты (промпты + скиллы) →
оркестратор /goal → память SQLite (досье клиента) → Telegram.

Факт на 04.12.2026, версия 0.5.11 (коммит 22ada64). Текущее состояние — в STATE.md, история — в CHANGELOG.md, по коммитам.
LiteLLM, Mastra, mem0 и MCP — пока не в коде, а решения pending с критериями ввода (см. STRATEGY.md).

## Структура

- `STRATEGY.md` — стратегия (цель, архитектура, стек, монетизация, план, риски, KPI).
- `STATE.md` — сжатый снимок текущего состояния: что работает в проде, что открыто, что дальше.
- `CHANGELOG.md` — полная история разработки, по коммитам git.
- `backend/` — ядро MVP: армия Telegram-ботов (grammY) + роутер + модель-резолвер + SQLite.
  - `config/bots.json` — армия ботов (токены — ссылки на `.env`, сами секреты в коде не хранятся).
  - `config/employees.json` — штат: роли, persona, слоты, RBAC, бюджеты (пока декларация, в коде не используется).
  - `config/models.yaml` — реестр моделей: слот способности → ранжированный список провайдеров.
  - `config/providers.yaml` — реестр каналов LLM.
  - `src/db.ts` — SQLite: лимиты, кэш ответов, досье клиентов, история тем, usage_log.
  - `skills/` — методологии сотрудников: seo-audit, copywriting-brief, content-strategy.
  - `src/` — код: точка входа, фабрика ботов, роутер, инструменты, резолвер, LLM-клиент.

## Быстрый старт

Нужен только Node.js ≥ 22 (у тебя v24; TypeScript выполняется нативно, bun не требуется).

```bash
cd backend
npm install
# .env: токены ботов + POSITIONAPI_KEY (основной) + REFORMBOSS_KEY (резерв)
npm run dev
```

Проверка без запуска ботов: `npm run doctor`, `npm run model:health` и `npm test`.

Провайдер LLM: **https://positionapi.top/v1** — основной (200M токенов), **https://api.reformboss.com/v1** — резерв. Оба OpenAI-совместимые.
Топ по A/B-бенчу 03.12: `claude-sonnet-5`, `gpt-6-astra`, `gpt-5.6-sol`, `deepseek-v4-pro`.
Слоты (по `npm run doctor`): writing:6, research:6, editing:5, reporting:4, orchestration:5.
Смена на лету: `npm run model:set -- --slot writing --model claude-sonnet-5 --base-url https://positionapi.top/v1 --api-key-env POSITIONAPI_KEY`.

## Команды ботов (в супергруппе с темами)

| Бот | Команда | Роль |
|---|---|---|
| @Briefsz_Bot | `/brief <тема>` | Копирайтер (free-гейт: 10/день на тему) |
| @Briefsz_Bot | `/goal <цель>` | Менеджер-диспетчер: сам раскладывает цель на задачи штата (3/день) |
| @SeoAna1ystBot | `/analyze <url>` | Исследователь |
| @C1usterBot | `/cluster <ключи>` | Кластеризатор |
| любой | `/client` | Досье клиента темы: его читают все команды |
| любой | `/help`, `/status` | справка и состояние моделей |

## Проверки

```bash
npm run doctor
npm run typecheck
npm test
npm run provider:test
npm run model:health
npm run usage -- --days 7
```

## Прод: FirstVDS

Боевой инстанс живёт на root@153.76.166.249 (Ubuntu 24.04, nginx + HTTPS от Certbot, Docker: PostgreSQL и PostgREST от проекта Slepa4ok).

- Код: /opt/neuro-army, Node 24: /opt/node24, БД: /opt/neuro-army/backend/data/app.db
- Сервис: systemd neuro-army.service (Restart=always), Mini App на 127.0.0.1:8787
- Пульт: https://staff.чекгорит.рф/ (nginx → 8787)
- Логи: sudo journalctl -u neuro-army -f

Деплой с ПК:

```bash
tar -czf /tmp/update.tar.gz --exclude=backend/node_modules --exclude=*.log --exclude=*.bak --exclude=.git -C .. backend deploy
git rev-parse --short HEAD > VERSION
scp -i ~/.ssh/id_rsa update.tar.gz root@153.76.166.249:/tmp/
scp -i ~/.ssh/id_rsa VERSION root@153.76.166.249:/opt/neuro-army/
ssh -i ~/.ssh/id_rsa root@153.76.166.249 "tar -xzf /tmp/update.tar.gz -C /opt/neuro-army && systemctl restart neuro-army"
```

## Если боты молчат (диагностика)

При старте приложение само проверяет доступ к api.telegram.org и пишет строку `[net]`.

По умолчанию включён **DC4-резолв**: `api.telegram.org` направляется на IP
`149.154.167.220 / 149.154.175.50`, доступные из RU-сетей (механизм проверен в
проекте Site_Slepa4ok). Управление в `.env`:

- `TG_DNS_OVERRIDE=0` — выключить (вернуться к обычному DNS);
- `TG_DIRECT_IPS="ip1,ip2"` — свои IP;
- `HTTPS_PROXY=http://127.0.0.1:PORT` — приоритет над DC4 (весь трафик через прокси).

Если `[net] ✅ Bot API доступен`, но бот молчит в группе — отправь команду ПОСЛЕ запуска
сервиса (старые апдейты отбрасываются) и проверь, что `/setprivacy Disable` сделан.

На VDS смотреть логи: `sudo journalctl -u neuro-army -f`, состояние: `systemctl status neuro-army`.
⚠️ Не запускай `npm run updates` по живому инстансу — вызов getUpdates прерывает
текущий long-polling и создаёт конфликт 409. Стабильность проверяй только по логам.

## Ближайшие шаги по плану

1. ✅ Прод на FirstVDS: сервис active, пульт https://staff.чекгорит.рф, деплой через scp + systemctl
2. ✅ Онбординг досье диалогом (0.5.0), Тимлид отдельный бот (0.5.2), шаблоны целей кнопками (0.5.3), Mini App v1 (0.5.4)
3. Дальше по аудиту: контрольный прогон эталона B1–B4 на 0.5.x, затем Mini App v2 (задачи, аппрувы, клиенты) и Stars после валидации спроса
