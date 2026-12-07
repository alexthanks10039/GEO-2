# TECHNICAL_AUDIT — Малая геодезия

Дата: 2026-11-17. Исходник: архив `malaya-Geodesia-main` (без `.git`, без lock-файла).
Ссылки `файл:строка` указывают на код **до исправлений** (baseline). Статус — на конец сессии 2026-11-17.

## Как проверялось
- Прочитан весь серверный код (`lib/`, `app/api/**`, страницы, миграции, скрипты, CI) и ключевые клиентские компоненты.
- Фактические прогоны: `tsc`, `next build`, `npm audit`, ESLint (`eslint-config-next`), Vitest (unit + integration на
  настоящем PostgreSQL 18 через `embedded-postgres`), Playwright (desktop + Pixel 7) + axe-core в светлой и тёмной теме,
  Lighthouse CI 0.16.0 на 4 страницах.
- Не проверялось вживую: production Vercel, реальный Telegram Bot API, реальный Vercel Blob (нет доступа и секретов).
  Выводы по ним — из кода и протоколов SDK; помечены как «логический вывод».
- Предыдущий аудит `malaya-geodesia-audit-2026-11-17.md` перепроверен по коду: все его P0 подтверждены. Одна его
  рекомендация была бы ошибкой: `GEO-${randomUUID()}` превышает лимит 64 байта `callback_data` Telegram
  (`lead:assign:GEO-<uuid>:<operatorId>`), поэтому выбран короткий криптослучайный ID.

## Исходное состояние (baseline)
| Проверка | Результат |
|---|---|
| `tsc --noEmit` | 0 ошибок |
| `next build` (без БД) | успешно, 30 маршрутов |
| ESLint (не был настроен; `lint` = `tsc`) | 29 ошибок, 29 предупреждений |
| Тесты | отсутствовали полностью |
| `npm audit --omit=dev` | 6 high (happy-dom через Puck, zod через @vercel/blob) |
| Lock-файл | отсутствовал; CI `npm install` по caret-диапазонам |
| axe (serious/critical) | нарушения на всех 7 проверенных страницах |

## Реестр проблем

Приоритеты: **P0** — потеря данных / безопасность / невозможность работы, **P1** — поломка ключевого функционала,
**P2** — интерфейс, производительность, стабильность, **P3** — техдолг.

### P0
| ID | Где | Причина | Последствие | Исправление | Статус |
|---|---|---|---|---|---|
| P0-1 | `app/studio/login/page.tsx:10` | Форма входа удалена, страница делает `router.replace("/studio")`; `/studio` без сессии редиректит на login | Вечный цикл редиректов, в Studio нельзя войти в production | Возвращена форма (серверная страница + `components/studio/studio-login-form.tsx`), вошедшие сразу уходят в Studio | ✅ исправлено, E2E |
| P0-2 | `app/api/leads/route.ts:75`, `lib/telegram-leads.ts:90` | ID `GEO-${Date.now()}` + `ON CONFLICT (id) DO UPDATE` | Две заявки в одну мс — вторая молча перезаписывает первую (телефон клиента теряется) | `lib/lead-id.ts` (`GEO-YYMMDD-XXXXXX`, crypto), `ON CONFLICT DO NOTHING` + повтор | ✅ unit + integration (мутационно проверено) |
| P0-3 | `lib/telegram.ts:296` | `\\d` в regex-литерале = буквальный `\d` | Кнопки «Новые»/«В работе» в боте всегда «Кнопка устарела» | `(\d+)` | ✅ unit (мутационно проверено) |
| P0-4 | `app/api/admin/files/upload/route.ts:1-2` | Cookie-guard стоит перед `handleUpload`; колбэк `blob.upload-completed` от Vercel идёт без cookie | Метаданные загрузок не сохраняются, файлы «сиротеют» (логический вывод) | Guard только для выдачи токена; подпись колбэка проверяет `handleUpload`; лимит 1 ГБ | ✅ код; ⚠️ нужна проверка реальной загрузкой на Preview |
| P0-5 | `app/page.tsx:7`, `app/services/page.tsx:1` | Главная и каталог услуг читают seed `lib/data.ts`, детальные — CMS | Новая услуга не видна в каталоге, снятая — висит и ведёт на 404 | Все публичные страницы читают опубликованный CMS-контент | ✅ E2E (seed-режим) + integration (CMS) |

### P1
| ID | Где | Проблема → последствие | Исправление | Статус |
|---|---|---|---|---|
| P1-1 | `app/api/admin/auth/login/route.ts` | Нет защиты от перебора пароля | 5 попыток/мин на IP, логирование неудач | ✅ E2E |
| P1-2 | `lib/admin-auth.ts` | Сессию нельзя отозвать; смена пароля не разлогинивает | Подпись включает отпечаток `ADMIN_PASSWORD` | ✅ unit |
| P1-3 | `app/api/leads/route.ts:82` | Цена заявки берётся от клиента → в Telegram можно прислать «1 ₸» | Сервер пересчитывает `calculateEstimate`, клиентская цена сохраняется как `clientPrice` | ✅ unit + integration |
| P1-4 | `app/api/health/route.ts:31`, `app/api/telegram/webhook/route.ts:37, GET` | Публичная утечка текста ошибок БД/исключений и конфигурации | Детали только в логах; GET webhook — только liveness | ✅ |
| P1-5 | `next.config.ts` | Нет security-заголовков | nosniff, `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, Referrer-Policy, Permissions-Policy, без `x-powered-by` | ✅ E2E; полный CSP — SEC-CSP в roadmap |
| P1-6 | зависимости | `npm audit`: 6 high | `overrides`: happy-dom ^21.0.4 (Puck его не импортирует — проверено по `dist`), zod ^4.6.6 | ✅ prod: 0 уязвимостей |
| P1-7 | `cron/telegram-retry:17`, `webhook:13` | Сравнение секретов через `===` | `secretsEqual` (SHA-256 + timingSafeEqual) | ✅ unit |
| P1-8 | `lib/telegram-outbox.ts:50,66` | Уведомление в `processing` после падения функции не берётся никогда | Повторный захват `processing` старше 10 мин; счётчик в `/api/health` | ✅ integration |
| P1-9 | `lib/rate-limit.ts` | При недоступной БД rate limit бросает → все заявки 500 | Fail-open на in-memory лимитер с логом | ✅ |
| P1-10 | `components/calculator.tsx` | Клиент не шлёт `Idempotency-Key` → повтор после сетевой ошибки = дубль | Ключ на попытку отправки | ✅ E2E + integration |
| P1-11 | `lib/telegram-leads.ts:241,259` | История собирается в JS → гонка операторов теряет записи | `history = history || $n::jsonb` в SQL | ✅ integration (мутационно проверено) |
| P1-12 | `app/services/[slug]/page.tsx` и др. | Страницы делают `s.features.map` без проверки → услуга без поля = 500 | `lib/content-model.ts` нормализует все типы | ✅ unit |
| P1-13 | `components/calculator.tsx:283` | Поле площади зажимается к min на каждый символ → «5000» не набрать с клавиатуры | Черновое значение, зажим на blur/Enter | ✅ E2E |
| P1-14 | `.github/workflows/*`, корень | Нет lock-файла, `npm install` → невоспроизводимые сборки | `package-lock.json`, `npm ci` во всех workflow | ✅ |
| P1-15 | `package.json:14` (`prebuild`) | Миграции на каждой сборке против `DATABASE_URL` окружения; Preview на боевой БД мигрирует production | Требует решения владельца (OPS-2) | ⏳ |
| P1-16 | `studio/runtime/storage.ts`, `calculator-editor` | Настройки калькулятора из Studio живут только в localStorage → посетители их не видят | Перенос в CMS (CAL-1) | ⏳ |
| P1-17 | весь проект | Нет тестов, `lint` = только `tsc` | Vitest/Playwright/axe/Lighthouse + ESLint + CI | ✅ |
| P1-18 | `lib/db.ts:3`, `scripts/db-migrate.mjs:17` | TLS к БД без проверки сертификата | `DATABASE_SSL=verify` / `DATABASE_CA` (по умолчанию прежнее поведение) | ✅ опция; включить в prod — OPS-3 |
| P1-19 | `components/case-media-carousel.tsx:103` | Любой посетитель видит «Добавить медиа»/«Удалить» на публичной странице кейса (сохраняется только в его браузере) | Карусель read-only по умолчанию | ✅ E2E |

### P2
| ID | Где | Проблема | Статус |
|---|---|---|---|
| P2-1 | `lib/formula-engine.ts:134,138` | Унарный минус работал только после `^`: `-x`, `max(-1,2)` — ошибка | ✅ unit |
| P2-2 | `app/studio/preview/page.tsx:24` | `mode=published` показывал черновик | ✅ |
| P2-3 | `api_rate_limits` | Таблица растёт бесконечно | ✅ очистка в cron, integration |
| P2-4 | `app/api/admin/files/route.ts:5` | Удаление: сначала БД, потом blob → осиротевшие файлы | ✅ порядок изменён |
| P2-5 | `.env.example:24`, `lib/cms.ts:16` | Документация `CMS_FALLBACK_TO_SEED` противоречит коду; ошибки БД глотаются молча | ✅ документация, логирование |
| P2-6 | `app/cases/[slug]/page.tsx` | «Запросить состав выдачи» — кнопка без действия | ✅ ссылка на калькулятор |
| P2-7 | `lib/telegram-leads.ts:163` | Пагинация бота ограничена 50 заявками, «из N» неверно | ✅ точный `count(*)` |
| P2-8 | `/api/leads` | Ошибки валидации без `code`/`requestId` | ✅ |
| P2-9 | тёмная тема, `components/theme.css` | Текст CTA-блоков на `--acid` 1.03:1 (невидим); кнопка «состав выдачи» 1.03:1 | ✅ axe |
| P2-10 | `components/theme.css`, `ui-polish.css` | `--muted` 4.38:1, подписи карточек калькулятора 2.84:1 | ✅ `#5b6359` (5.32:1), axe |
| P2-11 | header, карусель, 3D-сцена | Неверные/пустые доступные имена, `aria-label` на `div` без роли | ✅ axe |
| P2-12 | `components/knowledge-search.tsx` | Поиск не искал по тексту статьи | ✅ |
| P2-13 | `app/layout.tsx`, `components/site-header.tsx` | `StudioDevMode` грузится всем посетителям; кнопки «DEV» в шапке и «EDIT» видны на публичном сайте (подтверждено скриншотом) | ⏳ PERF-1 |
| P2-14 | `vercel.json:5` | Cron раз в сутки → недоставленное уведомление ждёт до 24 ч | ⏳ OPS-4 (зависит от тарифа) |
| P2-15 | `webhook` | Апдейт с ошибкой помечается обработанным; повтор Telegram получает `duplicate` | ⏳ TG-2 |
| P2-16 | `public/modules/time-cube` | Сторонний модуль с битыми ссылками (manifest, иконки, og) и Google Fonts; не связан с продуктом | ⏳ решение владельца |
| P2-17 | `.github/workflows/live-preview.yml` | Публичный `next dev` до 6 ч; `cloudflared` `latest` без хэша | ⏳ OPS-5 |
| P2-18 | ESLint baseline | 12 × `react-hooks/set-state-in-effect`, 22 предупреждения | ⏳ DEBT-2 (храповик в CI) |
| P2-19 | калькулятор | Контекст выбранной услуги не передаётся в калькулятор (UX-аудит №2) | ⏳ UX-2 |
| P2-20 | `app/globals.css:155` | Правило полосы прогресса `.progress div{height:5px;overflow:hidden}` задевало `div.progress-head` → «Шаг N из 4 / Метод» обрезано на всех ширинах (найдено при визуальной проверке) | ✅ E2E |
| P2-21 | `tests/unit/leads-api.test.ts` (новый) | Флаки: тест rate limit падал, если запросы попадали на границу 60-секундного окна (1 из 7 прогонов; воспроизведено фиксацией времени) | ✅ время зафиксировано в unit/integration, E2E ждёт безопасного окна |

### Найдено и исправлено 2026-11-17 (вторая сессия: Puck, Edit Mode, Telegram)
| ID | Где | Проблема | Статус |
|---|---|---|---|
| P1-20 | `scripts/seed.ts` | `npm run db:seed` падал (top-level await при запуске tsx в CJS) — документированный способ наполнить CMS не работал | ✅ проверено на PostgreSQL |
| P1-21 | `lib/telegram.ts` | Кнопки меню, статистики и списков не отвечали на callback → «часики» в Telegram-клиенте | ✅ unit (мутационно проверено) |
| P1-22 | `components/studio/puck/config.tsx` | Блоки «Услуги»/«Кейсы» в Puck показывали демо-данные из кода, а не CMS; ссылки без проверки (`javascript:`) | ✅ unit (SSR-рендер) |
| P2-22 | `components/studio/puck/config.tsx` | SEO-заголовок по умолчанию «Малая геодезия — Puck draft» попадал в `<title>` после публикации | ✅ |
| P2-23 | `components/studio/puck/editor.tsx` | Ошибки сохранения показывались как «ERROR» без текста; 409 не разрешался; без БД — бесконечная ERROR | ✅ |
| P2-24 | `components/studio/puck/puck.css`, `studio-auth.css` | Шрифты 7–8 px в тулбаре Puck | ✅ 11–13 px |
| P2-13 | `app/layout.tsx` | DEV/EDIT для всех посетителей | ✅ Edit Mode только для редакторов (E2E) |
| P2-15 | `webhook` | Упавший апдейт Telegram терялся | ✅ integration |

### P3
- `prisma/schema.prisma` — мёртвый код, не совпадает со схемой (помечен как устаревший).
- Минифицированный однострочный код (`lib/cms.ts`, `lib/data.ts`, `app/api/admin/content/*`, `content-studio.tsx`) плохо ревьюится.
- `studio-workspace.tsx` 2627 строк, `geo-scan-scene.tsx` 1178 — кандидаты на декомпозицию.
- 5 слоёв CSS с дублями токенов (`--muted` объявлен и в `globals.css`, и в `theme.css`).
- `scripts/seed.ts` — тот же баг двойного экранирования в regex (✅ исправлено).
- `getPublishedBySlug` отдавал опубликованный контент по черновому slug (✅ исправлено).
- Шрифты 7–9 px в моноширинных подписях (читаемость; axe не ловит).

## Что сделано хорошо (подтверждено)
Параметризованный SQL везде; оптимистичная блокировка CMS с `expectedVersion` → 409; версии и аудит в одной
транзакции; HMAC-сессии с `timingSafeEqual`; outbox с backoff и `FOR UPDATE SKIP LOCKED`; миграции с advisory lock;
Three.js-сцена корректно освобождает ресурсы и уважает `prefers-reduced-motion`.
