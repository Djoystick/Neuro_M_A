# Готовые интерфейсы Telegram Mini App — реестр

Дата проверки: 2026-12-04. Критерий отбора: это работающее приложение с экранами, а не библиотека, SDK, шаблон или boilerplate. У каждого есть хотя бы один проверяемый признак интерфейса: скриншоты в README, живой демо-бот, live demo или GIF сценария.

## Принято в работу

### Магазин — indmdevbots/Telegram-Store-MiniApp
- GitHub: https://github.com/indmdevbots/Telegram-Store-MiniApp
- Старый адрес indmdev/Telegram-Store-MiniApp больше не отдаётся (404) — в документации использовать только новый.
- Демо: бот https://t.me/indmdevminiappbot, видео настройки на YouTube из README.
- Что смотреть: витрина (Store Front), карточки товаров, сценарий покупки; стек Python + python-telegram-bot + SQLite/PostgreSQL нам не нужен, берём только интерфейс и сценарий.
- Лицензия: MIT (бейдж и LICENSE в репозитории).
- Статус в проекте: принятый референс экрана магазина для этапа оплаты (1.0, Stars). В пульт пользователя магазин не переносим до разделения интерфейсов.

### Бронирование — neSpecc/telebook
- GitHub: https://github.com/neSpecc/telebook
- Данные на 2026-12-04: 197 звёзд, MIT, последний push 2026-07-14, не архивный.
- Демо: https://t.me/tebook_bot/telebook — бронирование отелей, реальные оплаты отключены.
- Что смотреть: сценарий бронирования, выбор дат и вариантов, карточки предложений.
- Ограничение: стек — Vue, наш фронт — React. Берём экраны и сценарий, код не переиспользуем.
- Статус в проекте: принятый референс для клиентских сценариев бронирования и выбора слота.

### Заказ еды — telegram-bot-php/durger-king
- GitHub: https://github.com/telegram-bot-php/durger-king
- Данные на 2026-12-04: 148 звёзд, MIT, последний push 2022-11-28, не архивный.
- Демо: бот https://t.me/DurgerKingExampleBot, веб-демо apps.litehex.com.
- Что смотреть: классический эталон Telegram — каталог → корзина → заказ.
- Ограничение: проект не развивается с 2022 года, стек JavaScript + PHP. Берём только сценарий и компоновку, не код и не зависимости.
- Статус в проекте: принятый референс покупательского пути для магазина.

## Готовые интерфейсы по категориям

### Сервисы и повседневные продукты
| Проект | Что это | Доказательство интерфейса | Что смотреть нам |
|---|---|---|---|
| TBXark/mail2telegram https://github.com/TBXark/mail2telegram | Почта в Telegram: пуши с кнопками + Mini App-инбокс | Скриншоты Mini App в README (ветка master), docs/assets/miniapp_screens.png | Эталон «плотного» рабочего интерфейса: список, детали, вложения, настройки в одном Mini App |
| thesysdev/telegram-mini-app https://github.com/thesysdev/telegram-mini-app | Mini App, превращающий промпт в интерактивный UI: чат, графики, отчёты, презентации | Демо-бот @generativeuibot, persistence диалогов и артефактов | Сценарий «запрос → сгенерированный результат», история тредов |
| Imolatte/telegram-miniapp https://github.com/Imolatte/telegram-miniapp | Демо-приложение: dashboard, feed, создание записи, settings | Live demo https://telegram-miniapp-demo-pi.vercel.app/ | Компоновка простых пользовательских экранов без перегруза |

### Магазины и заказы
| Проект | Что это | Доказательство интерфейса | Что смотреть нам |
|---|---|---|---|
| picalabsuperadmin/tg-shop (TGCart) https://github.com/picalabsuperadmin/tg-shop | E-commerce Mini App с платёжным шлюзом | 3-е место официального конкурса Telegram Mini App, клиент развёрнут на Vercel | Корзина и оплата внутри Telegram |
| mini-woo/mini-woo https://github.com/mini-woo/mini-woo | Магазин на WooCommerce внутри Telegram | GIF в README: открытие магазина, каталог, корзина, оплата | Полный покупательский путь на реальном каталоге |
| jeraldlyh/telegram-shop (TeleShop) https://github.com/jeraldlyh/telegram-shop | Магазин в Telegram + веб-CRM владельца | Демо-бот @teleshop_beta_bot, оплата тестовой картой Stripe | Разделение клиентского интерфейса и панели владельца — прямо наш кейс разделения пульта и админки |
| crzbove/telegram-miniapp-pancitoshop https://github.com/crzbove/telegram-miniapp-pancitoshop | Магазин сладостей: витрина, редактор таблиц админа, логика курьеров | README на русском, экраны пользователя и администратора | Три роли в одном продукте: покупатель, админ, курьер |
| khajiev13/restaurant-mini-app (OLOT SOMSA) https://github.com/khajiev13/restaurant-mini-app | Продакшн-заказ еды: меню, корзина, оплата, статусы заказа | Бот @olotsomsa_zakaz_bot, React + Telegram UI | Живой заказной флоу и статусы, а не только каталог |
| telegram-bot-php/durger-king https://github.com/telegram-bot-php/durger-king | Клон официального @DurgerKingBot: заказ еды | Демо-бот @DurgerKingExampleBot, веб-демо apps.litehex.com, лицензия MIT | Классический эталон Telegram: каталог → корзина → заказ |

### Бронирование и CRM
| Проект | Что это | Доказательство интерфейса | Что смотреть нам |
|---|---|---|---|
| dimzes1985/telegram-mini-app https://github.com/dimzes1985/telegram-mini-app | CRM и бронирование услуг: каталог услуг, слоты в реальном времени, AI-ассистент; владелец управляет через веб-панель | Демо-режим без Supabase: вход demo@slot.app, панель Slot Studio | Пара «клиентский Mini App + админка владельца» и экран выбора слота |

### Игры
| Проект | Что это | Доказательство интерфейса | Что смотреть нам |
|---|---|---|---|
| nikandr-surkov/Notcoin-Telegram-Mini-App-Clone https://github.com/nikandr-surkov/Notcoin-Telegram-Mini-App-Clone | Клон Notcoin: кликер, финальная версия приложения в отдельной ветке | Скриншоты и ассеты оригинала в репозитории | Как один главный экран держит всё внимание пользователя; нам — как антипример перегруза главной |
| Malith-Rukshan/NotCoin-Mini-App-Clone https://github.com/Malith-Rukshan/NotCoin-Mini-App-Clone | Клон NotCoin с идентичным UI | Демо на Vercel: notcoin-mini-app.vercel.app | Сравнение точности повторения нативного интерфейса |

## Что сознательно не включаем

- SDK и библиотеки (tma.js, @twa-dev/SDK, TelegramUI как библиотека) — это инструменты, а не интерфейсы.
- Шаблоны и boilerplate (reactjs-template, etherwave boilerplate, softstack demo) — каркас без продуктовых экранов.
- Подборки (awesome-telegram-mini-apps) — источник поиска, а не референс.

## Как используем реестр

1. Пользовательский пульт: ориентиры — mail2telegram (плотность и настройки) и Imolatte (простота первого экрана).
2. Админка владельца: паттерн TeleShop и dimzes1985 — клиент и владелец разведены по разным интерфейсам.
3. Магазин на этапе оплаты: indmdevbots/Telegram-Store-MiniApp как принятый референс, TGCart и Mini Woo — для сценария корзины и оплаты.
