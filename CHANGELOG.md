# Changelog — ИИ-штат агентства

Все заметные изменения проекта в одном месте. Формат — Keep a Changelog. Даты — по коммитам git. Запись появляется в день изменения, по факту коммита, а не по памяти.

## [Unreleased]
### В работе — Этап 5: A3 SQLite
- Одна БД backend/data/app.db: лимиты, кэш ответов с TTL 24 ч, досье клиентов, история тем, лог расходов usage_log
- rate.ts, clients.ts, context.ts — на SQLite, API без изменений
- setClient — синхронная атомарная запись, без execFile и гонок
- llm.ts — проверка кэша до пингов резолвера, учёт токенов на каждый вызов
- Миграция config/clients.json при первом запуске

### Дальше по аудиту (P1)
- Учёт токенов и COGS на команду
- Скиллы: загрузка при каждом вызове или документированный рестарт
- analyze: устойчивый парсер meta, H2-H6, отказ от jina с 451
- Единый хелпер кэша по mtime вместо 6 копий
- npm run doctor — одна команда проверки всего

## [0.2.0] - 2026-12-03 — Аудит и P0-фиксы
### Исправлено
- P0-1: не было git — git init, первый коммит 89e37e4, 66 файлов. .gitignore закрывает backend/.env, config/clients.json, логи, node_modules
- P0-2: лимиты списывались 3 раза за 1 команду — чужие команды отсекаются до гейтов, start, help, status лимит не тратят. Коммит 6ad5ea3
- P0-3: /goal — менеджер планировал без досье клиента. Досье передано в buildGoalPrompt, резюме менеджера добавлено в текст чата. Коммит d8bba26
- P0-4: _broken-nextjs-scaffold — в листинге не найден, удалять нечего. Папку telegram-mini-app-neuro-army не трогали
### Проверено
- typecheck чистый, тесты 18/18 после каждого P0-коммита

## [0.1.1] - 2026-12-03 — Качество и отказоустойчивость
### Добавлено
- Скиллы backend/skills: seo-audit, copywriting-brief, content-strategy. Адаптация coreyhaines31/marketingskills, MIT. Загрузка через src/skills.ts
- Память клиента B3-лайт: /client, досье на тему, контекст подмешивается в brief, analyze, cluster, goal
- Доступ: config/access.json, режим allowlist, src/access.ts
- Лимиты: 15 запросов в сутки на пользователя, 300 исполнений в сутки на армию, brief 10 в день на тему, goal 3 в день
- Резюме менеджера в /goal: что показал анализ, план действий, что проверить
### Исправлено
- /goal: rich-карточка резала вывод, файл не слался — теперь карточка превью, файл полной версии всегда
- /goal: цепочная оркестрация — дайджест предыдущих шагов в следующие
- /help, /status, /start в группе отвечали 3 бота — теперь только по обращению с именем бота
- Резолвер: пинг 4 с — 8 с, ключ кэша канал плюс модель, пинг подсказка, а не ворота
- analyze: домен без протокола, например чекгорит.рф, теперь распознается
- Менеджер: правило цель — результат, аргументы — бизнес клиента из досье

## [0.1.0] - 2026-12-03 — MVP
### Добавлено
- 3 бота grammY: Briefsz_Bot с brief и goal, SeoAna1ystBot с analyze, C1usterBot с cluster. Long-polling, супервизор с авторестартом 10 с, изоляция по message_thread_id
- Команды: brief, analyze, cluster, goal, client, help, status. Роутер вручную, без CommandPlugin
- Двухъярусная схема LLM: основной positionapi.top, 200M токенов, резерв reformboss. models.yaml, providers.yaml, probeRanked, hot-swap, model:health, provider:test
- A/B-бенч 12 моделей positionapi: лучшие claude-sonnet-5, gpt-6-astra, gpt-5.6-sol, deepseek-v4-pro
- Формат: Markdown в Telegram HTML, rich-карточки Bot API 10.3, HTML-отчёт файлом
- Тест-протокол testing/test-protocol.html, раунд 1 по кейсу Чек-Горит
- DC4-резолв api.telegram.org в src/net.ts
