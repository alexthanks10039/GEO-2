# QA_CHECKLIST — контроль качества

## 1. Автоматические гейты (каждый PR, `.github/workflows/ci.yml`)
| Гейт | Команда | Блокирует | Что ловит |
|---|---|---|---|
| Prod-зависимости | `npm audit --omit=dev --audit-level=high` | да | уязвимые runtime-пакеты |
| TypeScript | `npm run typecheck` | да | ошибки типов |
| ESLint | `npm run lint` | да | новые ошибки (baseline в `eslint-suppressions.json` может только уменьшаться), > 22 предупреждений |
| Карта проекта | `npm run ai:index -- --check` | да | устаревший `docs/ai/PROJECT_MAP.md` |
| Unit | `npm run test:unit` | да | калькулятор/формулы, ID заявок, сессии, API заявок, бот, нормализация CMS |
| Build | `npm run build` | да | ошибки сборки Next.js |
| E2E + a11y | `npm run test:e2e` | да | все публичные маршруты (200, без ошибок консоли, без горизонтального скролла), навигация desktop/mobile, тема, калькулятор → заявка, вход в Studio, rate limit, заголовки, axe serious/critical в обеих темах |
| Lighthouse | `npx -y @lhci/cli@0.16.0 autorun` | accessibility < 0.9 | производительность/SEO/best practices — предупреждения |
| Integration | `npm run test:integration` (PostgreSQL service) | да | миграции, коллизии ID, идемпотентность, гонки истории, outbox, rate limit, жизненный цикл CMS |

## 2. Локальный запуск
```bash
npm ci
npm run check                 # typecheck + lint + unit + build
npx playwright install chromium   # один раз
npm run test:e2e
```
### Integration tests
Нужна **одноразовая** PostgreSQL (тест удаляет схему `public`!). Никогда не указывайте боевую БД.
```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=malaya_test --name malaya-pg postgres:17
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/malaya_test npm run test:integration
```
Без Docker можно использовать пакет `embedded-postgres` во временной папке (так проверялось 2026-11-17).

## 3. Ручная проверка перед релизом (на Vercel Preview)
- [ ] `GET /api/health` → 200, `migrations.ok=true`, `telegramOutbox.staleProcessing=0`, `studioAuthConfigured=true`.
- [ ] Калькулятор → заявка с реальным телефоном → сообщение в Telegram владельцу с серверной ценой.
- [ ] Бот: «Новые», «В работе», открыть заявку, взять в работу, передать оператору, сменить статус.
- [ ] Studio: вход, неверный пароль, выход; создать услугу → опубликовать → видна в `/services` и на главной; снять → исчезла.
- [ ] Studio → Файлы: загрузить изображение → появилось в списке (проверка P0-4) → удалить.
- [ ] Puck: изменить главную → Draft preview → Publish → главная обновилась.
- [ ] Мобильный (реальное устройство): меню, калькулятор, кейс, тёмная тема.
- [ ] Edit Mode: войти → на странице услуги «Черновик» → «Править текст» → изменить заголовок → в другом браузере
      (без входа) виден старый → «Опубликовать» → виден новый. Выйти — панель исчезла.
- [ ] Puck: изменить блок → «Черновик сохранён» → «Опубликовать»; поставить ссылку `javascript:` → публикация блокируется.
- [ ] Telegram: Studio → «Заявки и Telegram» → «Подключить webhook…» → webhook «Подключён к этому сайту» → «Тест» →
      сообщение пришло; в боте `/new`, `/find <телефон>`, «Взять в работу», «Передать».

## 4. UI/UX-чеклист (ui-ux-specialist)
- [ ] Светлая и тёмная тема: текст на `--acid` тёмный; контраст ≥ 4.5:1 (крупный ≥ 3:1).
- [ ] 375 / 768 / 1440 px, без горизонтального скролла.
- [ ] Фокус виден на всех интерактивных элементах; меню закрывается Escape; скролл разблокирован.
- [ ] `prefers-reduced-motion`: анимации отключены, 3D-сцена не анимируется.
- [ ] Состояния: hover, focus-visible, disabled, loading, пустые и ошибочные.
- [ ] Один `<main>`, у кнопок/ссылок доступные имена, содержащие видимый текст.

## 5. Результаты последнего прогона (2026-11-17 вечер, после Puck / Edit Mode / Telegram)
| Проверка | Результат |
|---|---|
| typecheck / lint | ✅ 0 ошибок; 22 предупреждения (лимит не превышен) |
| unit | ✅ 94/94 (в т.ч. SSR-рендер Puck с CMS-данными, бот, Edit Mode-маршрутизация) |
| integration (PostgreSQL) | ✅ 16/16 (миграция 0009, повторы апдейтов Telegram, поиск заявок) |
| E2E + axe | ✅ 118 passed, 2 skipped (desktop-only/mobile-only сценарии) |
| npm audit --omit=dev | ✅ 0 |
| Ручная проверка на PostgreSQL | ✅ Edit Mode: черновик → правка → публикация → видно посетителю; Puck: автосохранение → публикация → главная из Puck с каталогом CMS; Studio → Telegram: заявка с предупреждением о цене |
Не проверено: реальный Telegram Bot API (нет токена) — логика проверена на перехваченных запросах.

## 5a. Результаты прогона (2026-11-17, утро, локально, Windows, Node 24.15)
| Проверка | Результат |
|---|---|
| typecheck | ✅ 0 ошибок |
| lint | ✅ 0 ошибок (12 в baseline), 22 предупреждения |
| unit | ✅ 63/63 |
| integration (PostgreSQL 18, embedded) | ✅ 12/12 |
| build | ✅ |
| E2E desktop + mobile + axe | ✅ 103 passed, 1 skipped (мобильный тест на desktop-проекте) |
| Lighthouse (desktop) | a11y 100 ×4; perf 80 (/), 100, 100, 94; best practices 96; SEO 100 |
| npm audit --omit=dev | ✅ 0 |
| Мутационная проверка | тесты падают при возврате багов P0-2, P0-3, P1-11, P2-1 |
Не проверено: GitHub Actions (нет доступа к репозиторию), Vercel Preview/Production, реальные Telegram и Blob.
