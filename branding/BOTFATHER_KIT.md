# BotFather-кит: оформление армии (копируй в @BotFather)

Единый стиль имён: «Роль · Neuro_M_A». Usernames не трогаем (к ним привязаны токены).

## 0. Аватары (файлы уже скачаны, `branding/avatars/`)

Три стиля на выбор — посмотри папку и выбери один (все из DiceBear, MIT-лицензия, использование свободно):

| Стиль | Файлы | Характер |
|---|---|---|
| **bottts** | `bottts-{briefer,seo,cluster,group}.png` | дружелюбные цветные роботы — «Neuro_M_A» буквально |
| **notionists** | `notionists-{...}.png` | минималистичные люди-иллюстрации — «агентские сотрудники» |
| **bottts-neutral** | `bottts-neutral-{...}.png` | монохромные роботы на тёмном — строже и дороже на вид |

Установка: в @BotFather `/setuserpic` → выбрать бота → прикрепить PNG; аватар группы — в настройках группы.

## 1. @Briefsz_Bot

```
/setname Briefsz_Bot
→ Брифёр · Neuro_M_A

/setdescription Briefsz_Bot
→ Готовит ТЗ копирайтеру за минуту. Команда: /brief <товар или тема>

/setabouttext Briefsz_Bot
→ Сотрудник агентства: брифы, техзадания, контент-планы. /help — список команд, /status — состояние моделей.

/setuserpic Briefsz_Bot
→ (прикрепить avatars/<стиль>-briefer.png)
```

## 2. @SeoAna1ystBot

```
/setname SeoAna1ystBot
→ SEO-аналитик · Neuro_M_A

/setdescription SeoAna1ystBot
→ Разбирает сайты конкурентов: мета-теги, заголовки, рекомендации. Команда: /analyze <url>

/setabouttext SeoAna1ystBot
→ Сотрудник агентства: конкурентный анализ и ресёрч. /help — список команд, /status — состояние моделей.

/setuserpic SeoAna1ystBot
→ (прикрепить avatars/<стиль>-seo.png)
```

## 3. @C1usterBot

```
/setname C1usterBot
→ Кластеризатор · Neuro_M_A

/setdescription C1usterBot
→ Группирует ключи по интенту и предлагает структуру. Команда: /cluster <тема или ключи>

/setabouttext C1usterBot
→ Сотрудник агентства: семантика и кластеризация. /help — список команд, /status — состояние моделей.

/setuserpic C1usterBot
→ (прикрепить avatars/<стиль>-cluster.png)
```

## 3.5. @NeuroMarketLeadBot — Тимлид

```
/setname NeuroMarketLeadBot
→ Тимлид · Neuro_M_A

/setdescription NeuroMarketLeadBot
→ Руководит Neuro_M_A: принимает цели, ведёт досье клиента и раздаёт задачи сотрудникам. Команды: /goal <цель>, /client

/setabouttext NeuroMarketLeadBot
→ Тимлид агентства — единственная точка входа. /goal — делегировать цель команде, /client — досье клиента темы, /help — все команды, /status — состояние штата и моделей.

/setuserpic NeuroMarketLeadBot
→ (прикрепить avatars/<стиль>-lead.png)
```

## 4. Группа

- Название: **SlepaLife · Neuro_M_A**
- Фото группы: avatars/<стиль>-group.png
- Описание группы (в настройках): «Рабочее пространство агентства. Каждая тема = клиент. Внутри работают ИИ-сотрудники.»

## 5. Текст-закреп в General (прикрепить)

```
🏢 Добро пожаловать в Neuro_M_A

Как это работает:
• Создай тему для каждого клиента (⋮ → Темы → Создать тему)
• В теме пиши команды — сотрудники ответят здесь же, контекст клиентов не смешивается

Команды:
/brief <тема> — ТЗ копирайтеру (бесплатно: 10 брифов/день на тему)
/analyze <url> — разбор конкурента: мета, заголовки, что обыграть
/cluster <тема или ключи> — кластеры ключей по интенту + структура сайта
/help — все команды
/status — какие модели сейчас живы

Кто есть кто:
👔 Тимлид · Neuro_M_A — @NeuroMarketLeadBot (цели, досье, статус)
🖋 Брифёр · Neuro_M_A — @Briefsz_Bot
🔍 SEO-аналитик · Neuro_M_A — @SeoAna1ystBot
🗂 Кластеризатор · Neuro_M_A — @C1usterBot

Тариф «Команда» ($49/мес): весь штат, повышенные лимиты, отчёты — позже.
```

## 6. Что откладывается на Этап 5 (осознанно)

Лендинг, demo-видео, PDF-гайд «подключи за 2 минуты», white-label-настройки —
делаем из финального состояния продукта, чтобы не переделывать.
