# Changelog — ИИ-штат агентства

Все заметные изменения проекта в одном месте. Формат — Keep a Changelog. Даты — по коммитам git. Запись появляется в день изменения, по факту коммита, а не по памяти.

## [Unreleased]
### Качество выдачи (P0 к релизу)
- Q3: фактчек-самопроверка выдачи против досье до отправки клиенту
- Q4: скилл keyword-research для /cluster + программная проверка полноты ключей
- Q5: прогон эталона после каждой правки, оценки — в CHANGELOG
### Дальше по аудиту — валидация
- Этап 0 задним числом: 5 разговоров с агентствами по /goal-отчёту

## [0.3.7] - 2026-12-03 — Качество: Q1 эталон + Q2 редактор
### Добавлено
- testing/quality-benchmark.md: эталон Q1 — кейс Чек-Горит, задачи B1–B4 (/analyze, /cluster, /brief, /goal), 5 критериев оценки 1–5, порог релиза: среднее ≥ 4.0, без провалов по фактам
- backend/skills/editor.md + src/editor.ts: редакторский проход слотом editing — тон, вода, AI-штампы; фактов не добавляет, пометки [подтвердить] не удаляет
- Редактура подключена к /brief и к резюме менеджера в /goal перед сборкой отчёта и сводки в чат
- tests/editor.test.ts: защита acceptEdited — пустая, обрезанная (<50%) и раздутая (>250%) правки отбрасываются, отдаётся исходник
### Проверено
- typecheck чистый, тесты 22/22 (было 18/18, +4 новых теста редактора)
- Сбой редактора не роняет команду: editPass возвращает исходник с предупреждением в лог

## [0.3.6] - 2026-12-03 — Этап 11: документация по факту
### Исправлено
- README.md: positionapi — основной, reformboss — резерв; топ A/B-бенча; свой резолвер вместо LiteLLM; убраны _broken-nextjs-scaffold и устаревшие слоты qwen3.8-flash/deepseek-v4-flash
- backend/.env.example: убраны LLM_BASE_URL/LLM_API_KEY на DeepSeek; POSITIONAPI_KEY + REFORMBOSS_KEY, кандидаты закомментированы, APP_DB_PATH
- STRATEGY.md v1.2: §1, §2, §4, §5.2, §5.4, §6, §7, §8, §10, §11 — LiteLLM/Mastra/mem0/MCP помечены pending с критериями ввода; этапы 1–4 помечены выполненными своим кодом
### Проверено
- grep по STRATEGY: все упоминания LiteLLM/Mastra/mem0/MCP — только как pending с критерием
- npm run doctor 9/9, typecheck чистый, тесты 18/18

## [0.3.5] - 2026-12-03 — Этап 10: npm run doctor
### Добавлено
- src/cli/doctor.ts + npm run doctor: одна команда локальной проверки — конфиги, токены ботов и ключи включённых каналов (только имена, значения не печатаются), SQLite, скиллы, слоты моделей без пустых
- Сеть вынесена отдельно: provider:test и model:health, как и тесты/типы — doctor их только подсказывает в итоге
### Проверено
- npm run doctor на живой конфигурации: 9/9 проверок — 3 бота, 5 сотрудников, allowlist, 5 каналов (2 включено), слоты writing:6 research:6 editing:5 reporting:4 orchestration:5, SQLite таблиц: 6, скиллы 3/3
- typecheck чистый, тесты 18/18

## [0.3.4] - 2026-12-03 — Этап 9: единый кэш файлов по mtime
### Изменено
- src/file-cache.ts: единый хелпер cachedParse(path, parse) + invalidateCachedFile — stat по mtime, парсинг на стороне вызывающего
- config.ts, access.ts, skills.ts, providers.ts, resolver.ts: переведены на cachedParse, внешние API без изменений; 6 ручных копий mtime-кэша удалены
- providers.ts: инвалидация кэша при setProviderEnabled — через invalidateCachedFile
### Проверено
- grep mtimeMs по src: ручных кэшей вне file-cache.ts не осталось
- typecheck чистый, тесты 18/18

## [0.3.3] - 2026-12-03 — Этап 8: analyze — устойчивый парсер
### Исправлено
- analyze.ts: парсер meta переписан на чтение атрибутов по именам — порядок атрибутов в теге и тип кавычек больше не ломают description, keywords, og и canonical (раньше поля молча оставались пустыми)
- Добавлена структура H2–H6 (до 20 заголовков) в факты для LLM — аудит теперь видит структуру страницы, а не только H1
- Удалён Jina-fallback: r.jina.ai стабильно отдаёт 451 из нашей сети, мёртвая попытка добавляла 25 с к каждому упавшему разбору
- В факты возвращено досье клиента getClientContext — в текущей версии его там не было
### Проверено
- typecheck чистый, тесты 18/18
- extractMeta на контрольном HTML с обратным порядком атрибутов: description, canonical и заголовки H2/H3 извлечены корректно

## [0.3.2] - 2026-12-03 — Этап 7: учёт токенов и COGS-отчёт
### Добавлено
- src/cli/usage.ts + npm run usage -- --days 7: расход по слотам и моделям из usage_log — вызовы, prompt/completion/total токены, кэш-хиты и их доля, средний размер вызова
- Честная граница: денег в отчёте нет, пока в models.yaml нет цен за 1k — COGS пока считается в токенах, а не в выдуманных долларах
### Проверено
- typecheck чистый, тесты 18/18
- npm run usage на живой БД: usage_log за 7 дней пуст — записи появятся после первого вызова бота на новом коде (рестарт инстанса — следующий шаг)

## [0.3.1] - 2026-12-03 — Этап 6: скиллы при каждом вызове
### Исправлено
- analyze.ts, brief.ts: SEO_SYSTEM и BRIEF_SYSTEM были константами уровня модуля — скилл читался один раз при старте, правка skills/*.md без рестарта не работала
- Теперь seoSystem() и briefSystem() вызывают loadSkill() при каждом вызове команды; кэш в skills.ts по mtime подхватывает правку файла без рестарта процесса
### Проверено
- Старых констант SEO_SYSTEM/BRIEF_SYSTEM в src/tools не осталось
- typecheck чистый, тесты 18/18

## [0.3.0] - 2026-12-03 — Этап 5: A3 SQLite
### Добавлено
- src/db.ts — одна БД backend/data/app.db (встроенный node:sqlite, без зависимостей): таблицы limits, cache, clients, thread_history, usage_log
- Кэш ответов LLM: ключ слот+промпты+параметры, TTL 24 ч, orchestration не кэшируется; проверка кэша — до пингов резолвера
- usage_log: учёт prompt/completion/total токенов на каждый вызов + флаг cache-hit — база для COGS
### Изменено
- rate.ts, clients.ts, context.ts — с Map в памяти на SQLite, API сохранён 1:1; лимиты и история переживают рестарт
- setClient — синхронная запись в БД вместо execFile + atomic-write.mjs: гонка записи устранена
- .gitignore: добавлена data/ — файл БД в git не попадает
### Проверено
- typecheck чистый, тесты 18/18
- Персистентность двумя процессами: лимит persist-test во втором процессе — ok:false, used:2; досье PersistTest прочитано, контекст содержит бизнес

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
