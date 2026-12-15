# ARCHITECTURE — Малая геодезия

Единое Next.js 16 приложение (App Router) на Vercel. Без отдельного бэкенда: API — route handlers в `app/api`.
Актуальная машинно-сгенерированная карта (маршруты, API, env, таблицы): `docs/ai/PROJECT_MAP.md`.

## Слои
```
Browser ── public pages (server components) ──► lib/cms.ts ──► PostgreSQL (cms_content.published_data)
   │                                   └─ fallback ─► lib/data.ts (seed) when no DB / no published rows / DB error
   ├── Calculator (client) ── POST /api/leads ──► lib/telegram-leads.ts ─► geo_leads
   │                                          └► lib/telegram-outbox.ts ─► telegram_notifications ─► Telegram Bot API
   ├── Studio (/studio, cookie session) ── /api/admin/* ──► lib/cms.ts (drafts, versions, audit), Vercel Blob
Telegram ── POST /api/telegram/webhook (secret header) ──► lib/telegram.ts (operator bot) ─► geo_leads
Vercel Cron ── GET /api/cron/telegram-retry (Bearer CRON_SECRET) ──► outbox retry + rate-limit cleanup
```

## Данные
- **CMS** (`cms_content`): одна строка на элемент; `draft_*` и `published_*` колонки; `status` = draft | published | changes;
  `version` для оптимистичной блокировки (`expectedVersion` → 409). Все изменения пишут `cms_content_versions` и `cms_audit_log`
  в одной транзакции. Типы: case, service, knowledge, partner, page (только главная через Puck).
- **Публичное чтение**: `getPublishedContent(type)` → `lib/content-model.ts` (`toService/toCase/toKnowledge/toPartner`)
  гарантирует форму данных для страниц. Маршрут определяется `published_slug`.
- **Заявки** (`geo_leads`): ID `GEO-YYMMDD-XXXXXX`; вставка без перезаписи; `Idempotency-Key` → уникальный индекс;
  история — append в SQL; цена пересчитывается сервером (`lib/calculator.ts` с конфигом по умолчанию).
- **Outbox** (`telegram_notifications`): pending → processing → sent | failed (экспоненциальный backoff до 1 ч);
  `processing` старше 10 мин считается брошенным и забирается повторно.
- **Rate limits** (`api_rate_limits`): фиксированное окно в БД, общий для всех инстансов; при ошибке БД — in-memory.
- Миграции: `db/migrations/NNNN_*.sql`, только вперёд, через `scripts/db-migrate.mjs` (advisory lock, транзакция на файл),
  автоматически на `prebuild` при наличии `DATABASE_URL`.

## Калькулятор
`studio/config/calculator.ts` (типы, коэффициенты, формулы) → `lib/calculator.ts` → `lib/formula-engine.ts`
(собственный парсер без `eval`: + − * / ^, унарные ±, функции min/max/abs/ceil/floor/round/pow/clamp/roundTo,
зависимости формул, обнаружение циклов). При ошибке формул — `legacyEstimate` с теми же коэффициентами.
Конфигурация из Studio сейчас хранится только в localStorage (ROADMAP CAL-1).

## Редактирование контента
Подробный справочник (инструкция, блоки, формат данных, известные проблемы, руководство по Puck 0.23): `docs/PUCK.md`,
MCP-инструмент `puck_guide`.

Три инструмента, одна модель данных (CMS `cms_content`, draft → publish):
| Инструмент | Где | Что правит |
|---|---|---|
| **Edit Mode** | панель внизу публичного сайта, только для вошедших | текст услуг/кейсов/статей прямо на странице; публикация; переход в CMS/Puck |
| **Puck** | `/studio?engine=puck` | главная страница из блоков (page `home`); каталоги в блоках берутся из CMS через `metadata` |
| **CMS** | `/studio/content?type=…&id=…` | все поля, списки, медиа, файлы, версии, журнал |

**Draft Mode.** `GET /api/admin/draft?enable=1&redirect=/x` включает Next.js Draft Mode. Страницы читают контент через
`lib/content-source.ts`: черновики показываются, только если включён Draft Mode **и** есть сессия редактора.
`GET /api/admin/edit-context?path=` сообщает панели, какая сущность рисует страницу, её статус и версию.
Инлайн-правка отправляет `PATCH /api/admin/content/:type/:id` с `expectedVersion` (409 → предложение обновить).

**Загрузка панели.** `components/edit-mode/edit-mode-loader.tsx` в layout. Без cookie-подсказки `malaya_editor`
(ставится при входе, не даёт прав) в production не делает запросов и не грузит код панели.

**Telegram в Studio.** `/studio/telegram` → `GET/POST /api/admin/telegram` (статус бота/webhook/очереди,
`setWebhook` + `setMyCommands`, тестовое сообщение) и `/api/admin/leads` (список и статусы заявок).

## Аутентификация Studio
Один пароль `ADMIN_PASSWORD`; cookie `malaya_studio_session` = `expiresAt.HMAC(expiresAt | sha256(password))`,
httpOnly, SameSite=Lax, Secure в production, TTL 12 ч. Смена пароля или секрета отзывает все сессии.
Вход ограничен 5 попытками/мин на IP. Вне production пароль выключен по умолчанию (`STUDIO_AUTH_DISABLED=false` возвращает его); в production всегда включён.

## Фронтенд
- Серверные компоненты по умолчанию; клиентские: калькулятор, header (мобильное меню), theme toggle, анимации появления (CSS),
  Three.js-сцена (`geo-scan-scene.tsx`, рельеф из открытых тайлов с процедурным fallback; нижняя сцена монтируется лениво через `components/lazy-mount.tsx`; колесо прокручивает страницу, масштаб — Ctrl/⌘ + колесо), Studio.
- Анимации появления — CSS + IntersectionObserver (`components/scroll-reveal.tsx`, правила «Reveal» в `components/theme.css`): HTML всегда видим, скрытие для анимации только при `html.js` и без `prefers-reduced-motion`.
- Темы: `data-theme` на `<html>`, инлайн-скрипт до гидрации, токены в `components/theme.css`.
- CSS: `app/globals.css` → `product-polish.css` → `components/ui-polish.css` → `theme.css` → `design-sprint.css` → стили блоков Puck (`puck/puck.css`) → `studio-frame-overlays.css`. Порядок важен. `services-archive.css` подключает сам каталог услуг (`components/services-archive.tsx`), только на `/services`. Стили Studio (`studio.css`, `studio-workspace.css`, `content-studio.css`, `puck/puck-editor.css`, `studio-auth.css`) подключает только `app/studio/layout.tsx`; инспектор Edit Mode (`dev-mode.tsx`) приносит `studio.css` сам.
- Скорость (2026-12-15): посетитель не получает код редактора — страницы Puck рисуются через `@puckeditor/core/rsc`, поля редактора идут через `fields-lazy.tsx`. Three.js грузится отдельным файлом только там, где есть сцена: рельеф — `geo-scan-scene-lazy.tsx` (после загрузки страницы, в простое браузера), город 404 — `almaty-city/start.ts` (только когда 404 показана). Чтение контента кэшируется в пределах запроса (`lib/content-source.ts`, React `cache`). Защитный тест — `tests/unit/public-bundle.test.ts`.

## 3D-сцены
Три сцены на Three.js. WebGL работает только в браузере (сцены создаются в эффектах клиентских компонентов),
освобождают ресурсы при уходе со страницы, учитывают
`prefers-reduced-motion` и не перехватывают прокрутку.
- **Рельеф главной** — `components/geo-scan-scene.tsx` (Hero и Geospatial Index): открытые тайлы высот,
  процедурный запасной вариант. Подключается через `components/geo-scan-scene-lazy.tsx`: код и сборка — после
  загрузки страницы; на телефонах и слабых компьютерах без сглаживания, 1 px на CSS-пиксель, 30 кадров/с.
- **Город Алматы на странице 404** — `components/almaty-city-scene.tsx` (разметка, без Three.js) +
  `components/almaty-city/start.ts` (сцена, грузится только на 404) + `components/almaty-city/`. Модель
  собирается заранее из OpenStreetMap и рельефа (`npm run model:almaty`) в `public/models/almaty-city.bin.gz`.
  Подробно: `docs/3d/almaty-model.md`.
- **Чертежи AutoCAD** — `components/cad-scene/` + `components/cad-scene-view.tsx`. DWG/DXF собираются в формат
  CADM (`lib/cad-model/`, `npm run model:cad`). Движение страницы 404 вынесено в данные (`motion.ts`) и общий
  движок (`animator.ts`), который принимает любую сцену через `ScenePort`. Модели приватные: `content/cad/` вне git,
  выдача только вошедшим в Studio (`/api/admin/cad-model/[name]`). Предпросмотр со всеми параметрами —
  `/studio/cad-preview`. Подробно: `docs/3d/cad-scene.md`.

## Безопасность (кратко)
Параметризованный SQL; `requireAdminApi()` на всех `/api/admin/*` (кроме подписанного колбэка Blob);
секреты сравниваются за постоянное время; публичные ошибки без внутренних деталей; security-заголовки в `next.config.ts`.

## Качество
Vitest (unit без внешних сервисов; integration на одноразовом PostgreSQL), Playwright (desktop + mobile) с axe,
Lighthouse CI, ESLint с храповиком, свежесть `PROJECT_MAP.md` — всё в `.github/workflows/ci.yml`. Подробно: `docs/QA_CHECKLIST.md`.

## AI-среда
`.claude/agents` (6 ролей), `.claude/commands` (/task, /qa, /ui-review, /release-check, /incident), MCP-сервер
`scripts/ai/mcp-server.mjs` с BM25-индексом проекта. Подробно: `docs/ai/README.md`.
