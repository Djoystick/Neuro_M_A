# GitHub-референсы интерфейса Mini App «ИИ-штат агентства»

Дата проверки: 2026-12-04. **Ничего из этих проектов не переносилось в продукт.** Это подборка для просмотра и выбора направления.

## Короткая рекомендация

Посмотри в таком порядке:

1. **[Imolatte/telegram-miniapp](https://github.com/Imolatte/telegram-miniapp)** — наиболее близкий пример именно Telegram Mini App: dashboard, feed, создание записи, settings, тема Telegram, мобильная компоновка и браузерный fallback. В README есть [живое демо](https://telegram-miniapp-demo-pi.vercel.app/). Хорош для оценки экранов и навигации Mini App.
2. **[MekuHQ/saasboard](https://github.com/MekuHQ/saasboard)** — сильный визуальный референс SaaS-пульта: KPI, отчёты, подписка, плотность данных и карточки. Есть [живой preview](https://saasboard.meku.app/) и скриншоты. Ближе всего к будущей owner-аналитике и магазину.
3. **[satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin)** — полноценный responsive dashboard: светлая/тёмная темы, sidebar, поиск, таблицы, много экранов. Есть [live demo](https://shadcn-admin.netlify.app/). MIT. Это скорее десктопный SaaS-референс, не Telegram Mini App.
4. **[Telegram-Mini-Apps/TGUI-Example](https://github.com/Telegram-Mini-Apps/TGUI-Example)** — официальный пример на базе Telegram UI. Полезен для Telegram-native компонентов и поведения, менее интересен как продающий SaaS-визуал.
5. **[flatlogic/react-material-admin](https://github.com/flatlogic/react-material-admin)** — много реальных экранов и бизнес-панелей, есть [демо](https://flatlogic.com/templates/react-material-admin-full/demo). MIT; визуально более тяжёлый Material-style, чем нужен нашему компактному пульту.

## Референсы по конкретным задачам

| Сценарий | GitHub / демо | Что смотреть |
|---|---|---|
| Telegram-native: dashboard + feed + форма + настройки | [Imolatte/telegram-miniapp](https://github.com/Imolatte/telegram-miniapp) · [demo](https://telegram-miniapp-demo-pi.vercel.app/) | Быстрый просмотр экранов, тема Telegram, ошибки форм, mobile-first |
| Каталог продукта / SaaS-магазин / подписка | [MekuHQ/saasboard](https://github.com/MekuHQ/saasboard) · [preview](https://saasboard.meku.app/) | Подача ценности, KPI, подписка, визуальная иерархия; не копировать метрики/тексты |
| Большой admin dashboard | [satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) · [demo](https://shadcn-admin.netlify.app/) | Структура sidebar, поиск, таблицы, темы, доступность |
| Компоненты и нативное поведение Telegram | [TelegramUI](https://github.com/Telegram-Mini-Apps/TelegramUI) · [TGUI Example](https://github.com/Telegram-Mini-Apps/TGUI-Example) | Как выглядят элементы внутри Telegram, списки, формы, кнопки |
| Реальные CRUD/CRM-паттерны | [Refine CRM live demo](https://example.crm.refine.dev/) · [Refine GitHub](https://github.com/refinedev/refine) | Клиентские карточки, формы редактирования, фильтры и детали записи |
| Телефон + desktop SaaS dashboard | [flatlogic/react-material-admin](https://github.com/flatlogic/react-material-admin) · [demo](https://flatlogic.com/templates/react-material-admin-full/demo) | Сравнить плотный Material dashboard с более лёгким Mini App |
| Навигация и нативные экраны Telegram | [AndoGhevian/tg-screen](https://github.com/AndoGhevian/tg-screen) · [demo bot](https://t.me/tg_screen_demo_bot) | Back button, MainButton, раскрытие Mini App, нативный контейнер |

## Детали найденных проектов

### 1) Imolatte Telegram Mini App
- GitHub: https://github.com/Imolatte/telegram-miniapp
- Live demo: https://telegram-miniapp-demo-pi.vercel.app/
- По README: React + TypeScript + Vite; Telegram theme/haptics/popups/back button; dashboard, feed, create-post, settings; REST API и валидация формы.
- Лицензия: README содержит ссылку на LICENSE, но raw `main/LICENSE` на момент проверки вернул 404. **До повторного подтверждения считать лицензию неясной, брать только как визуальный референс.**

### 2) SaaSBoard
- GitHub: https://github.com/MekuHQ/saasboard
- Live preview: https://saasboard.meku.app/
- По README: SaaS dashboard с KPI, reports и subscription management; скриншоты в README.
- Лицензия: MIT подтверждена `LICENSE` в репозитории.
- Лучше смотреть как коммерческий UI-референс для будущего магазина и страницы ценности, а не переносить шаблон целиком.

### 3) shadcn-admin
- GitHub: https://github.com/satnaing/shadcn-admin
- Live demo: https://shadcn-admin.netlify.app/
- По README: светлая/тёмная темы, responsive, accessibility, sidebar, global search, 10+ pages, custom components.
- Лицензия: MIT подтверждена в `LICENSE`.
- Подходит для структуры и interaction patterns; sidebar не стоит переносить в узкое Telegram-окно напрямую.

### 4) Telegram UI и официальный пример
- UI Kit: https://github.com/Telegram-Mini-Apps/TelegramUI
- Пример приложения: https://github.com/Telegram-Mini-Apps/TGUI-Example
- По README UI Kit: компоненты, адаптивность, Telegram color scheme, поддержка известных клиентов.
- Лицензия UI Kit: MIT подтверждена.
- Мы уже используем `@telegram-apps/telegram-ui`, поэтому полезнее сравнивать настоящий пример приложения, а не менять библиотеку без причины.

### 5) Refine CRM
- GitHub: https://github.com/refinedev/refine
- Live example: https://example.crm.refine.dev/
- Найден как реальный CRM-кейс с overview, записями клиентов и CRUD-паттернами.
- Подходит для идей по экрану клиентов, карточке клиента и редактированию досье. Это не готовый Telegram-визуал.

### 6) React Material Admin
- GitHub: https://github.com/flatlogic/react-material-admin
- Demo: https://flatlogic.com/templates/react-material-admin-full/demo
- По README: React/MUI, dashboard, charts, auth layout, frontend-only mode; README называет проект бесплатным и бывшим premium.
- В README приведена демо-страница; перед переиспользованием кода отдельно перепроверить актуальную лицензию в репозитории.
- Полезен для общего обзора экранов, но может оказаться слишком тяжёлым для Mini App.

## Принятый референс магазина

- **indmdevbots/Telegram-Store-MiniApp** — https://github.com/indmdevbots/Telegram-Store-MiniApp (старый адрес indmdev/Telegram-Store-MiniApp даёт 404, репозиторий переехал). Демо-бот: https://t.me/indmdevminiappbot. Лицензия MIT. Принят как референс интерфейса магазина для этапа оплаты; берём витрину и сценарий покупки, стек (Python) не берём.
- Полный реестр только готовых интерфейсов (без SDK и шаблонов): `docs/MINIAPP-READY-INTERFACES.md`.

## Как выбирать

Оцени каждое демо по пяти вопросам:

1. **Первый экран:** сразу ясно, что продукт делает и что нажимать первым?
2. **Мобильный режим:** интерфейс помещается в Telegram WebView без горизонтальной прокрутки?
3. **Ценность сотрудников:** видно, какую задачу решает роль, а не просто название бота?
4. **Магазин:** можно сравнить сотрудников и понять бесплатную альтернативу без навязчивого paywall?
5. **Состояния:** есть хорошие пустые, загружаемые, ошибочные и недоступные состояния?

## Текущее замечание по нашему Mini App

- На экране **обычного пользователя модели штата не показываются**: он видит только личную активность. Модели относятся к техническому управлению владельца.
- Подборка не означает, что надо менять стек или копировать код. Сначала выбери визуальное направление по демо; после выбора адаптируем дизайн под наши реальные роли, данные и ограничения Telegram.
- Магазин остаётся отдельным будущим этапом: сначала UX и готовый Копирайтер, затем каталог-превью; Stars и реальные покупки позже.

## Ещё одна подборка

- Awesome Telegram Mini Apps: https://github.com/telegram-mini-apps-dev/awesome-telegram-mini-apps
- Официальная организация Telegram Mini Apps: https://github.com/Telegram-Mini-Apps
- Примечание: это каталоги проектов, а не все элементы там одинаково качественные или поддерживаемые. Выше оставлены только кандидаты, у которых удалось подтвердить конкретное демо, скриншоты или реальные экраны.
