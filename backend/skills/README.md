# Skills штата — методологии сотрудников

Перенос framework-подходов из open-source библиотек (MIT) в наши системные промпты:

| Наш скилл | Источник | Что берём |
|---|---|---|
| seo-audit.md | coreyhaines31/marketingskills (43.6k★, MIT) | структура аудита, приоритизация, «untrusted data» |
| copywriting.md | coreyhaines31/marketingskills | диагностика ситуации A/B/C, запрет AI-штампов, claims evidence |
| content-strategy.md | coreyhaines31/marketingskills | searchable/shareable, content-as-product, приоритизация |
| brief.md | наш (дорожка /brief) | формат ТЗ для русскоязычных копирайтеров |

Загрузка: src/skills.ts читает тело файла и подмешивает как system-промпт инструмента.
Досье клиента (clients.ts) играет роль product-marketing.md из оригинала.
