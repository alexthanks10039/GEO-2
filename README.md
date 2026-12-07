# Малая геодезия

Next.js-сайт геодезической компании: калькулятор → заявка → Telegram, каталог услуг, кейсы, справочник, Studio (CMS + Puck). Данные — PostgreSQL (SQL-миграции в `db/migrations`).

## Запуск

```bash
npm ci
npm run dev
```

## Документация

Указатель: [docs/README.md](docs/README.md). MCP-сервер проекта для AI-агентов, в том числе в Docker:
[docs/ai/README.md](docs/ai/README.md).

## Маршруты

- / — главная
- /services — услуги
- /calculator — калькулятор
- /cases — кейсы
- /knowledge — справочник и поиск
- /contacts — контакты (можно пересобрать в Puck)
- /<адрес> — страницы, созданные в Puck без кода (`app/p/[slug]`, fallback-перезапись в `next.config.ts`)
- /api/leads — endpoint заявок
- /studio — Studio: CMS и визуальный редактор Puck (вход по паролю); /studio/cad-preview — предпросмотр 3D-сцены чертежей
- любой несуществующий адрес (например /404) — страница 404 с 3D-моделью Алматы (`app/not-found.tsx`)

## Архитектура

Приложение разворачивается единым Next.js-проектом. Статические seed-данные для витрины находятся в lib/data.ts; редактируемый CMS, версии, журнал изменений, метаданные файлов, очередь Telegram и постоянный rate limit используют PostgreSQL через lib/db.ts и SQL-миграции из scripts/db-migrate.mjs. Без DATABASE_URL витрина может показывать seed-данные, но запись/публикация в Studio, долговременный журнал и файловый каталог работать не будут.

## Design

Визуальный язык: geospatial / engineering / digital twin. Motion используется для UI-анимаций; GSAP и React Three Fiber заложены в следующих этапах.


## Live Preview

### Вариант 1: автоматически через GitHub Actions

Каждый push в `main` запускает отдельный live-preview:

1. GitHub Actions запускает `next dev`.
2. Cloudflare Quick Tunnel публикует его наружу.
3. URL появляется в GitHub Actions в блоке **Live Preview** и в статусе коммита **Live Preview**.
4. Новый push в `main` автоматически перезапускает preview на новом состоянии проекта.

Это именно dev-preview, не production. Quick Tunnel генерирует временный публичный `trycloudflare.com` адрес. Для разработки это удобно, но ссылку нельзя считать закрытой.

### Вариант 2: локально с одной командой

После `npm install`:

```bash
npm run live
```

Команда поднимает Next.js dev server и Cloudflare Quick Tunnel. В консоли появится:

```
LIVE PREVIEW: https://....trycloudflare.com
```

За счёт `next dev` изменения кода видны сразу после сохранения.

### С телефона в той же сети Wi-Fi

Пока работает `npm run dev`, откройте на телефоне `http://<адрес компьютера>:<порт>`. Адрес показывает `ipconfig`
(строка IPv4), Next.js тоже пишет его при запуске (`Network`). Собственные адреса компьютера разрешены в
`next.config.ts` (`allowedDevOrigins`, только для разработки); после смены сети перезапустите сервер. Сайт при этом виден
всем в этой сети, а при `STUDIO_AUTH_DISABLED=true` им открыта и Studio без пароля: только для домашней сети.

Запуск в один клик (`start-local.cmd`, ярлык «Запустить сайт» → `scripts/local-up.mjs`) по умолчанию открывает Studio
**без пароля**: в разработке пароль выключен по умолчанию. Чтобы вернуть его, добавьте в `.env.local`
`STUDIO_AUTH_DISABLED=false`. В production пароль всегда включён, эта настройка там не действует.

### Вариант 3: GitHub Codespaces

В репозитории подготовлен `.devcontainer/devcontainer.json`:

- Node 24
- автоматический `npm install`
- порт 3000 пробрасывается автоматически
- видимость порта по умолчанию приватная
- изменения в `next dev` отображаются сразу после сохранения

Открывать Codespace можно прямо из GitHub для этого репозитория.

### Почему здесь нет второго проекта

Все три режима работают поверх текущего `malaya-Geodesia`. Отдельного фронтенда, отдельного API или отдельного репозитория не создаётся.

## 3D-модели

Модели собираются заранее, сайт загружает готовый бинарный файл.

```bash
npm run model:almaty   # город Алматы для страницы 404 → public/models/almaty-city.bin.gz
npm run model:cad      # чертежи AutoCAD для /studio/cad-preview → content/cad/*.bin.gz (приватно, не в git)
```

Подробно: [docs/3d/almaty-model.md](docs/3d/almaty-model.md), [docs/3d/cad-scene.md](docs/3d/cad-scene.md).

<!-- deployment-heartbeat: 2026-09-23 -->
## Документация

- [docs/README.md](docs/README.md) — указатель: что актуально, что снимок на дату
- [docs/PUCK.md](docs/PUCK.md) — редактирование сайта и Puck; [docs/blocks/](docs/blocks/README.md) — страница на каждый блок
- [docs/3d/](docs/3d/cad-scene.md) — 3D-сцены: город Алматы (404) и чертежи AutoCAD
- [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) — состояние на 17.11.2026 (снимок)
- [docs/TECHNICAL_AUDIT.md](docs/TECHNICAL_AUDIT.md) — результаты аудита
- [docs/ROADMAP.md](docs/ROADMAP.md) — план исправлений и развития
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — архитектура
- [AGENTS.md](AGENTS.md) — правила и цикл работы для людей и AI-агентов; [docs/ai/README.md](docs/ai/README.md) — AI-среда
- [docs/QA_CHECKLIST.md](docs/QA_CHECKLIST.md), [CHANGELOG.md](CHANGELOG.md), [docs/INCIDENTS.md](docs/INCIDENTS.md)
- [docs/PROJECT-DOCUMENTATION.md](docs/PROJECT-DOCUMENTATION.md) — подробное описание функций (местами старше кода; при расхождении верить коду и `docs/ai/PROJECT_MAP.md`)

## Переменные окружения

Настрой их в Vercel → Project → Settings → Environment Variables для Production и Preview:

- DATABASE_URL — PostgreSQL connection string. Обязателен для CMS CRUD, публикаций, версий, аудита и устойчивой очереди уведомлений.
- ADMIN_PASSWORD и ADMIN_SESSION_SECRET — вход в Studio; секрет сессии должен быть не короче 32 символов.
- BLOB_READ_WRITE_TOKEN — загрузка файлов в Vercel Blob.
- TG_KEY, OWNER_ID, TG_WEBHOOK_SECRET, CRON_SECRET — Telegram-уведомления, webhook и cron-повтор отправки.
- DATABASE_SSL=false — только для локальной PostgreSQL без TLS; `DATABASE_SSL=verify` или `DATABASE_CA` — проверка сертификата (рекомендуется).
- CMS_FALLBACK_TO_SEED=false — в production после публикации реального контента.
- SITE_URL — настоящий домен сайта (`https://…`) для canonical, sitemap.xml, robots.txt и превью в соцсетях. Без него берётся адрес production-проекта на Vercel. Индексируется только production; preview и локальные серверы отдают `noindex`.

Полный шаблон находится в .env.example. Не коммить реальные секреты. STUDIO_AUTH_DISABLED действует только вне production.

## Проверка перед релизом

```bash
npm ci
npm run check          # typecheck + ESLint + unit-тесты + build
npm run test:e2e       # Playwright + axe (после build)
```

Интеграционные тесты на одноразовой PostgreSQL, Lighthouse и ручной чеклист: [docs/QA_CHECKLIST.md](docs/QA_CHECKLIST.md).

После деплоя проверь статус Vercel Ready, форму заявки, вход в Studio, создание/сохранение/публикацию черновика, загрузку файла и доставку Telegram. Успешная сборка сама по себе не подтверждает, что переменные окружения и внешние сервисы настроены.
