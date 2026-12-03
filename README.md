# Нейро-армия → ИИ-штат агентства

Рабочая папка проекта. Разрабатываем «ИИ-штат агентства»:
один кастомный API-ключ → прокси (LiteLLM) → сотрудники-агенты →
оркестратор → память (mem0/RAG) → хаб + Telegram.

## Структура

- `STRATEGY.md` — стратегия (цель, архитектура, стек, монетизация, план, риски, KPI).
- `backend/` — ядро MVP: армия Telegram-ботов (grammY) + роутер + модель-резолвер.
  - `config/bots.json` — армия ботов (токены — ссылки на `.env`, сами секреты в коде не хранятся).
  - `config/employees.json` — штат: роли, persona, слоты, RBAC, бюджеты.
  - `config/models.yaml` — реестр моделей: слот способности → ранжированный список провайдеров.
  - `src/` — код: точка входа, фабрика ботов, роутер, инструменты, резолвер, LLM-клиент.
- `_broken-nextjs-scaffold/` — черновик мини-аппа (не работает; удалить при случае).

## Быстрый старт

## Быстрый старт

Нужен только Node.js ≥ 22 (у тебя v24; TypeScript выполняется нативно, bun не требуется).

```bash
cd backend
npm install
# .env полностью заполнен: токены ботов + reformboss-ключ (LLM_API_KEY)
npm run dev
```

Проверка без запуска ботов: `npm run model:health` (статус моделей) и `npm test`.

Провайдер LLM: **https://api.reformboss.com/v1** (OpenAI-совместимый).
Слоты: writing/editing/reporting/orchestration → `qwen3.8-flash` (резерв `deepseek-v4-flash`/`deepseek-v4.1-flash`), research → `deepseek-v4.1-flash` (резерв `Inkling-2-Mini`).
Смена на лету: `npm run model:set -- --slot writing --model qwen3.8-flash` или строка в `.env`.

## Команды ботов (в супергруппе с темами)

| Бот | Команда | Роль |
|---|---|---|
| @Briefsz_Bot | `/brief <тема>` | Копирайтер (free-гейт: 10/день на тему) |
| @Briefsz_Bot | `/goal <цель>` | Менеджер-диспетчер: сам раскладывает цель на задачи штата (3/день) |
| @SeoAna1ystBot | `/analyze <url>` | Исследователь |
| @C1usterBot | `/cluster <ключи>` | Кластеризатор |
| любой | `/help`, `/status` | справка и состояние моделей |

## Hot-swap модели/провайдера (на лету, без перезапуска)

```bash
npm run model:set -- --slot writing --base-url https://... --model model-name --api-key-env LLM_API_KEY
npm run model:health
```

## Проверки

```bash
npm run typecheck
npm test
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
`npm run dev` (старые апдейты отбрасываются) и проверь, что `/setprivacy Disable` сделан.

## Ближайшие шаги по плану

1. ✅ LLM-провайдер подключён (reformboss, проверен end-to-end).
2. У каждого бота в @BotFather: `/setprivacy` → **Disable** (иначе бот не увидит диалог темы).
3. В группе включить Темы; боты уже в админах.
4. `npm run dev` → протестировать `/brief` в тестовой теме.
5. Дальше: LiteLLM-прокси, оркестратор (Mastra), память (mem0), хаб (PWA).
