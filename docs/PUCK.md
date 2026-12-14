# PUCK — визуальный редактор и редактирование сайта

Единый справочник по Puck и всем способам править сайт «Малая геодезия»: для редактора (как пользоваться)
и для разработчика/агента (как устроено, как менять). Сверено с кодом 2026-12-01, `@puckeditor/core` **0.23.0**.

Как получить этот файл из MCP-сервера проекта (`malaya-project`, `.mcp.json`):
- `puck_guide` — весь справочник; `puck_guide { "section": "Блоки" }` — один раздел по подстроке заголовка `## `.
- Поиск по коду рядом: `search_code { "query": "...", "path": "components/studio/puck" }`.

Разделы: 1 Карта · 2 Инструкция редактора · 3 Архитектура · 4 Формат данных · 5 Блоки · 6 Редактор: состояния и
сохранение · 7 Публикация и проверки · 8 Edit Mode · 9 API · 10 Безопасность и доступ · 11 Как добавить или изменить
блок · 12 Тесты · 13 Известные проблемы · 14 Техническое руководство по Puck 0.23 (модель, точки входа, props, формат
данных, config, поля, рендер и динамика, root, состояние и `dispatch`, плагины/overrides, миграции, Next.js, обновление,
частые ошибки) · 15 Ссылки.

## 1. Карта: что где лежит

| Что | Файл | Заметки |
|---|---|---|
| Конфиг блоков (единственный источник правды о блоках) | `components/studio/puck/config.tsx` | серверный + клиентский; `PuckSiteComponents`, `PuckSiteRootProps`, `initialPuckData` |
| Экран редактора | `components/studio/puck/editor.tsx` | `"use client"`, компонент `PuckStudio`: загрузка, автосохранение, публикация, конфликт, история, предпросмотр |
| Свои поля | `components/studio/puck/fields.tsx` | `LinkFieldInput` (ссылка с подсказками маршрутов), `MediaFieldInput` (картинка или видео: загрузить/перетащить, библиотека, URL), `ColorFieldInput` (палитра сайта или HEX, цвет для тёмной темы, контраст), `AnimationFieldInput`, `ScreenFlagsFieldInput` |
| Холст: выбор и перетаскивание | `components/studio/puck/canvas-controls.tsx` | overrides `iframe` + `actionBar`: клик только выбирает, двигает ручка ⠿ / «Выше» / «Ниже» (раздел 6) |
| Холст: файлы с компьютера | `components/studio/puck/canvas-drop.tsx`, `lib/studio-upload.ts` | drop файла на холст → загрузка в «Файлы» → блок «Изображение» или кнопка «Скачать» |
| Панель «Секции» и палитра | `components/studio/puck/sections-panel.tsx`, `drawer-item.tsx` | порядок секций = порядок на сайте, drag ячеек → `reorder`; плитка палитры: клик добавляет, ⠿ тащит |
| Свободная раскладка | `components/studio/puck/free-layout.ts`, `free-drag.ts`, `free-group.ts`, `free-elements.tsx`, `free-section-effects.tsx` | «Свободная секция» и библиотека её элементов: перетаскивание по сетке, направляющие, группа, авто-адаптивность, вид, анимации, проверки (раздел 6a) |
| Карточки на холсте | `components/studio/puck/card-tools.tsx`, `card-reorder.ts` | «← ⠿ →» у карточек сценариев, этапов, технологий и наборов Geo Index (п. 33) |
| Оформление блока | `components/studio/puck/layout.tsx` | общее поле `layout` у всех блоков: фон, ширина, отступы/выравнивание/размер заголовка для компьютера и телефона, скрытие |
| Ссылки | `components/studio/puck/links.ts` | `INTERNAL_ROUTES`, `linkProblem`, `safeHref`, `isExternal` — без React |
| Проверка перед публикацией | `components/studio/puck/publish-checks.ts` | `checkPuckPage(data)` → `PublishIssue[]` |
| Русский интерфейс | `components/studio/puck/dictionary.ts` | `puckDictionaryRu` (ключи `defaultDictionary` Puck 0.23) |
| Стили блоков | `components/studio/puck/puck.css` | только то, что видят посетители (раскладка, свободная секция, появление); подключён в `app/layout.tsx` |
| Стили редактора | `components/studio/puck/puck-editor.css` | панели, поля, инструменты холста; подключён только в `app/studio/layout.tsx`; полноэкранный режим через `body:has(.puck-studio-page)` |
| Поля редактора для конфига | `components/studio/puck/fields-lazy.tsx` | `fields.tsx` через `next/dynamic`: код полей (и пакет редактора) грузится только в Studio |
| Рендер страниц сайта | `app/page.tsx`, `components/puck-site-page.tsx` | `Render` из `@puckeditor/core/rsc` — на сервере, без кода редактора у посетителя |
| Маршрут редактора | `app/studio/page.tsx` | `/studio?engine=puck[&page=<slug>[&title=…]]` → `PuckStudio`; без `engine` → нативный workspace |
| Предпросмотр вне редактора | `app/studio/preview/page.tsx` | `/studio/preview?mode=draft` / `?mode=published` |
| Публичный рендер | `app/page.tsx` | `<Render config data metadata>`; без опубликованной Puck-страницы — `initialPuckData` (раскладка по умолчанию) |
| CMS-слой | `lib/cms.ts`, `lib/cms-types.ts` | `cms_content`, версии, аудит; тип `page` — готовые страницы из кода и новые адреса (`puckPageProblem`, раздел 6b) |
| Страницы в Puck | `lib/site-pages.ts`, `components/studio/puck/page-picker.tsx`, `page-starters.ts`, `components/puck-site-page.tsx`, `app/p/[slug]/page.tsx` | какие страницы в Puck, адреса новых, стартовые данные, рендер на сайте (раздел 6b) |
| Чтение для страниц | `lib/content-source.ts` | `getVisibleBySlug/getVisibleContent`: опубликованное или черновики в Draft Mode |
| Нормализаторы каталога | `lib/content-model.ts` | `toService`, `toCase` — то, что попадает в `metadata` |
| Edit Mode (правка на сайте) | `components/edit-mode/*`, `lib/edit-context.ts`, `app/api/admin/edit-context`, `app/api/admin/draft` | см. раздел 8 |
| Миграции | `db/migrations/0001_cms.sql`, `0002_puck_pages.sql`, `0003_cms_versions.sql` | `0002` добавляет `page` в CHECK и индекс `cms_page_path_idx` |
| Тесты | `tests/unit/edit-and-puck.test.ts`, `tests/e2e/edit-mode.spec.ts`, `tests/e2e/puck-editor.spec.ts` | см. раздел 12 |
| Аудит редактора 2026-12-01 | `docs/reviews/2026-12-01-editor/` | `facts.md` — находки F1–F40, см. раздел 13 |

## 2. Инструкция редактора (как править сайт)

### Вход
1. Откройте `/studio/login`, введите пароль Studio (`ADMIN_PASSWORD`). Сессия живёт 12 часов.
2. После входа открывается нативный workspace `/studio`. **Puck** — кнопка «Puck» в его панели, или прямой адрес
   `/studio?engine=puck`, или «Открыть в Puck» в CMS (`/studio/content`, тип «Страницы») и в панели Edit Mode на главной.

### Что чем редактируется
| Нужно изменить | Инструмент | Где |
|---|---|---|
| Главную страницу: состав и порядок секций, тексты, кнопки, картинки, SEO | **Puck** | `/studio?engine=puck` |
| Услуги, кейсы, статьи справочника, партнёров — все поля, списки, медиа, slug | **CMS** | `/studio/content?type=service\|case\|knowledge\|partner` |
| Заголовки и тексты услуги/кейса/статьи прямо на её странице | **Edit Mode** | панель внизу публичной страницы → «Черновик» → «Править текст» |
| Файлы (фото, видео, PDF, геоданные) | **CMS → Файлы** | `/studio/content` → вкладка «Файлы» (Vercel Blob) |
| Калькулятор, заявки, Telegram | свои экраны | `/studio` (калькулятор), `/studio/telegram` |
| Остальные страницы (`/calculator`, `/contacts`, `/technologies`…) | только код | Puck сейчас умеет только главную (ROADMAP PUCK-2) |

### Работа в Puck
- **Слева, первая вкладка — «Секции»**: секции страницы в порядке сайта, сверху вниз, ячейками; блоки внутри
  «Секции-контейнера» — с отступом под ней. Перетащите ячейку или нажмите ↑/↓ (видны при наведении и фокусе) —
  секция переедет на странице; клик — настройки. Вкладка «Структура» Puck на компьютере скрыта (дублировала «Секции»).
- **«Блоки» синхронизированы с «Секциями»**: та же сетка; блоки, которые уже есть на странице, стоят в порядке сайта
  с тем же номером (01, 02…), остальные — ниже со знаком «+».
- **«Блоки» — палитра для добавления**: клик по левой части плитки (или Enter) добавляет блок сразу после выбранной
  секции (без выбора — в конец); правая (⠿) — перетащить в нужное место на холсте (`drawer-item.tsx`).
- **Слева** — «Блоки» по категориям (Первый экран, Секции главной, Структура и текст, Действия) и «Структура» (дерево).
  Перетащите блок на холст.
- **Клик по блоку на холсте только выбирает его** (даже долгий или с дрожанием мыши). Переставить выбранный блок:
  потянуть за ручку ⠿ слева в его панели действий, кнопки «Выше»/«Ниже» там же или перетаскивание в «Структуре».
- **Файлы с компьютера**: перетащите картинку на блок «Изображение» — она заменит картинку; на любой другой блок —
  появится новый блок «Изображение» после него; PDF, видео и геоданные станут кнопкой «Скачать …». В поле «Файл»
  блока «Изображение» — «Загрузить с компьютера или перетащить сюда». Файлы попадают в CMS → «Файлы».
- **Свободная секция** (палитра → «Свободная раскладка»): клик по «Фигура» / «Кнопка (свободная)» кладёт элемент в
  выбранную (или первую) свободную секцию. Элемент тянется мышью куда угодно, размер — за синий уголок; края и
  центры примагничиваются к другим элементам и к секции (красные направляющие), иначе — к сетке (48 колонок × 8 px);
  Shift — без привязки. Стрелки — шаг сетки, Shift+стрелки — точно; Delete — удалить. «Слой выше/ниже», «Дублировать»
  (копия сдвигается), «Закрепить». Положение сохраняется для экрана над холстом; планшет и телефон по умолчанию —
  авто (раздел 6a).
- **Оформление блока** (в конце настроек любого блока): фон, ширина, «Показывать» (скрыть на телефоне/компьютере), и
  отдельно для «Компьютер и планшет» и «Телефон (до 760 px)» — отступы сверху/снизу, выравнивание, размер заголовка.
  «Как в дизайне»/«Авто» — без изменений. Скрытый на этом экране блок на холсте виден полупрозрачным. **Справа** — «Настройки» выбранного блока; без выбора — настройки страницы (SEO).
- **Текст правится прямо на холсте**: кликните по заголовку/описанию (поля с `contentEditable`). Списки (сценарии,
  этапы, технологии), ссылки и картинки — в правой панели.
- **Ссылки**: поле подсказывает внутренние страницы; допустимы `/путь`, `#якорь`, `https://…`, `mailto:`, `tel:`.
  Ошибка показывается под полем, такая ссылка не попадёт на сайт (заменится безопасной).
- **Картинка**: блок «Изображение» → «Выбрать из библиотеки» (сначала загрузите файл в CMS → Файлы) или вставьте URL.
  Заполните alt-текст.
- **Сохранение автоматическое** (через 0,8 с после правки) в черновик CMS; `Ctrl/Cmd+S` — сохранить сразу.
  Статус справа вверху: «Есть изменения» → «Сохранение…» → «Черновик сохранён в 14:05».
- **Посетители видят только опубликованное.** Кнопка «Опубликовать» (в шапке Puck) запускает проверку; ошибки
  блокируют публикацию, предупреждения можно пропустить («Опубликовать всё равно»).
- **Предпросмотр** — текущий черновик; **Опубликованная** — то, что видят посетители; **Открыть сайт ↗** — новая вкладка.
- **История** — список версий; «Восстановить» делает выбранную версию черновиком (сайт не меняется до публикации).
- **Размер экрана**: Десктоп 1440 / Планшет 1024 / Телефон 390 — переключатель над холстом.
- Puck — инструмент для десктопа; на телефоне не используется (E2E его там не проверяет).

### Баннеры и что делать
| Баннер / статус | Значит | Действие |
|---|---|---|
| «Только в браузере» + «База данных не подключена» | нет `DATABASE_URL` (локальная разработка) | правки живут в `localStorage` этого браузера, публикация недоступна |
| «Конфликт версий» | черновик изменили в другой вкладке/другим редактором | «Загрузить версию с сервера» (спросит подтверждение: правки этой вкладки будут заменены) или «Сохранить мою поверх» |
| «Найден несохранённый черновик из этого браузера» | после сбоя осталась локальная копия | «Восстановить» (если на сервере версия новее, баннер и подтверждение скажут об этом) или «Отбросить» |
| «Ошибка сохранения» + «Повторить» | сеть/сервер; текст ошибки во всплывающей подсказке статуса | «Повторить»; закрыть вкладку браузер не даст без предупреждения |
| «Страница не загружена» + «Перезагрузить» | CMS недоступна при открытии редактора | правки не сохраняются, пока страница не загрузится; перезагрузите позже |
| «Сессия истекла» | 12 часов прошло | редирект на `/studio/login` |

## 3. Архитектура

```
Редактор: /studio?engine=puck ─ PuckStudio (client)
  ├─ GET /api/health                      → databaseConfigured? (иначе режим «только в браузере»)
  ├─ GET /api/admin/content/page          → строка page/home (draft_data = { kind:"puck-page", puck })
  ├─ GET /api/admin/content/service|case  → опубликованные → toService/toCase → Puck metadata
  ├─ onChange → localStorage + debounce 800 мс → PATCH /api/admin/content/page/:id { data, expectedVersion }
  │                                         (первый раз POST /api/admin/content/page { slug:"home", data })
  └─ onPublish → checkPuckPage → сохранить → PATCH …/:id { action:"publish", expectedVersion } → revalidatePath("/")

Сайт: GET / ─ app/page.tsx (force-dynamic)
  ├─ getVisibleBySlug("page","home")  → publishedData.puck (или draft в Draft Mode у вошедшего редактора)
  ├─ getVisibleContent("service"|"case") → toService/toCase → metadata
  └─ есть валидный puck → <Render config data metadata/> ; нет → <Render data=initialPuckData/> (одна разметка на оба случая)
```

Ключевые решения:
- **Puck — только слой разметки страницы.** Каталоги (услуги, кейсы) не хранятся в странице: блоки
  `ServiceGridBlock`/`CaseGridBlock` берут их из `puck.metadata`, переданного страницей/редактором. Seed `lib/data.ts` —
  только запасной вариант внутри `catalog()`. Правило AGENTS.md №4: блоки не импортируют каталог напрямую.
- **Одна запись CMS на страницу**: `cms_content` с `content_type='page'`, `draft_slug='home'`, путь `/`.
  `createContent/updateContent` отклоняют любой другой slug («Only the home page is currently supported by Puck»).
- **Draft/publish — общий механизм CMS**: `draft_data` → `published_data` при публикации; `status` draft | changes |
  published; `version` растёт при каждом изменении (оптимистическая блокировка, 409 при несовпадении).
  Каждое изменение пишет `cms_content_versions` и `cms_audit_log` в одной транзакции.
- **Начальные данные** `initialPuckData` — единственное описание главной по умолчанию: его же рендерит `app/page.tsx`, пока страница не опубликована, и с него стартует редактор.
- **Холст в iframe** (`iframe={{ syncHostStyles: true }}`): стили сайта копируются в iframe, блоки выглядят как на сайте.
  Поэтому `next.config.ts` разрешает фреймы только `'self'` (`X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`).
- **Полноэкранный режим**: `puck-editor.css` скрывает публичные шапку/футер и прокрутку `body`, пока на странице есть
  `.puck-studio-page`. Edit Mode внутри `/studio` не грузится.

## 4. Формат данных

Строка `cms_content` для главной:

```jsonc
{
  "content_type": "page", "draft_slug": "home", "draft_path": "/",
  "draft_data": {                       // то, что сохраняет редактор (wrapForCms)
    "title": "Малая геодезия",          // = root.props.pageTitle (обязателен для normalizeContentData)
    "description": "…",                 // = root.props.pageDescription
    "slug": "home", "kind": "puck-page", "path": "/",
    "puck": {                           // Data<PuckSiteComponents, PuckSiteRootProps>
      "root": { "props": { "pageTitle": "…", "pageDescription": "…" } },
      "content": [ { "type": "HeroBlock", "props": { "id": "hero-home", "title": "…", … } }, … ],
      "zones": {}                        // может отсутствовать; слоты хранятся внутри props (SectionBlock.content)
    }
  },
  "published_data": { …тот же формат… } | null,
  "status": "draft" | "changes" | "published", "version": 7
}
```

- Валидность проверяют `isPuckData` (editor.tsx, app/page.tsx) и `extract` (preview): `kind === "puck-page"`,
  `puck.content` — массив, `puck.root` — объект. Невалидные данные → `initialPuckData`.
- SEO главной: `generateMetadata` в `app/page.tsx` берёт `root.props.pageTitle/pageDescription`, иначе
  `DEFAULT_PAGE_TITLE`/`DEFAULT_PAGE_DESCRIPTION` из конфига.
- localStorage редактора: `malaya-studio-puck-draft-v2` = `{ data, savedAt, baseVersion }`; старый ключ
  `malaya-studio-puck-draft` (просто `Data`) читается один раз и удаляется. Ключ один на браузер, не на вкладку.

## 5. Блоки (каталог `config.tsx`)

Имена типов и существующих props **хранятся в JSON** опубликованной страницы — не переименовывать и не удалять
(см. раздел 11). ✎ — поле редактируется прямо на холсте (`contentEditable`).

| Блок (type) | Подпись в UI | Категория | Поля | Данные |
|---|---|---|---|---|
| `HeroBlock` | Hero — первый экран | Первый экран | eyebrow✎, title✎, accentTitle✎, lead✎ (textarea), primaryLabel✎, primaryHref (ссылка), secondaryLabel✎, secondaryHref (ссылка) | рендерит `components/hero.tsx`; ссылки через `safeHref` с запасными `/calculator`, `/services` |
| `ScenarioGridBlock` | Сценарии «Под задачу» | Секции главной | eyebrow✎, title✎, link {label, href}, items[] {title, text, href} (до 8) | в странице |
| `PipelineBlock` | Pipeline — этапы работы | Секции главной | title✎, items[] {title, text} (1–12) | иконки по кругу: Crosshair, ScanLine, Boxes, Database |
| `ServiceGridBlock` | Услуги — из CMS | Секции главной | eyebrow✎ (+ авто-счётчик), title✎, linkLabel✎ (пусто — скрыть), linkHref, limit (1–24), picks[] {slug} — ручной выбор и порядок (опции из `metadata` через `resolveFields`) | `metadata.services` → `ServiceCard`; picks пусты → первые `limit` |
| `GeoIndexBlock` | Geospatial Index (интерактив) | Секции главной | eyebrow✎, title✎, description✎, records[] (1–8: код, название, метод, точки, покрытие, координаты, высота, описание), primaryLabel✎/primaryHref, secondaryLabel✎ (пусто — скрыть)/secondaryHref | `components/geospatial-index.tsx`; демо-наборы по умолчанию — `lib/geo-records.ts` |
| `TechGridBlock` | Технологии | Секции главной | eyebrow✎, title✎, items[] {name, short} (до 8) | по умолчанию копия `technologies` из `lib/data.ts`, дальше живёт в странице (не CMS) |
| `CaseGridBlock` | Кейсы — из CMS | Секции главной | как у услуг: eyebrow✎, title✎, linkLabel✎, linkHref, limit (1–12), picks[] | `metadata.cases` → карточки `/cases/:slug` |
| `ContactFormBlock` | Форма обратной связи | Секции главной | eyebrow✎, title✎, lead✎ | `components/contact-form.tsx` → `POST /api/contact` → Telegram |
| `CtaBlock` | CTA — призыв к действию | Секции главной | eyebrow✎, title✎, label✎, href (ссылка) | |
| `SectionBlock` | Секция-контейнер | Структура и текст | eyebrow✎, title✎, theme (light/dark/accent), content (**slot**) | в слот нельзя `HeroBlock` и `SectionBlock` |
| `HeadingBlock` | Заголовок | Структура и текст | eyebrow✎, title✎, align (left/center) | |
| `TextBlock` | Текст | Структура и текст | text✎ (textarea) | один абзац, без форматирования |
| `ImageBlock` | Изображение | Структура и текст | src (медиа-поле), alt, caption✎, ratio (16/9, 4/3, 1/1, auto) | `next/image` с `unoptimized` (ROADMAP PERF-2); только `http(s)://` или `/…` |
| `SpacerBlock` | Отступ | Структура и текст | height (0–480 px) | |
| `ButtonBlock` | Кнопка | Действия | label✎, href (ссылка), style (dark/light/ghost) | |

У **каждого** блока есть необязательное поле `layout` («Оформление блока», `layout.tsx`): добавляется в `config.tsx`
функцией `addLayout` (поле, default, обёртка `LayoutBox` вокруг `render`). Всё «auto» → обёртки нет, разметка как раньше.
Иначе `<div class="puck-layout" data-bg data-w data-hide data-pt-d|m data-pb-d|m data-align-d|m data-h-d|m>`, стили —
`puck.css` (телефон — до 760 px). Новые props блоков 2026-12-02 необязательные: страницы, сохранённые раньше,
рендерятся с прежними значениями (тест «renders pages saved before the new props existed»).

Root (настройки страницы): `pageTitle` («SEO: заголовок страницы»), `pageDescription` («SEO: описание, до 160 символов»).

Начальный порядок главной (`initialPuckData`): Hero → Scenarios → Pipeline → Services → GeoIndex → Tech → Cases →
ContactForm → CTA (id `hero-home`, `scenarios-home`, …). Тест следит, что он совпадает с главной из кода.

## 6. Редактор: состояния и сохранение (`editor.tsx`)

Состояния `SaveState` → текст статуса: `loading` «Загрузка…» · `synced` «Синхронизировано» · `dirty` «Есть изменения» ·
`saving` «Сохранение…» · `saved` «Черновик сохранён» (+время) · `published` «Опубликовано» (+время) ·
`local` «Только в браузере» · `conflict` «Конфликт версий» · `loadError` «Страница не загружена» ·
`error` «Ошибка сохранения» (+текст в `title`).

- **Загрузка**: параллельно health, page, services, cases. Нет БД → `local`, локальная копия подставляется сразу.
  Есть БД и локальная копия отличается от серверной → баннер восстановления. Ошибка загрузки → `loadError`:
  показывается локальная копия, автосохранение и создание страницы отключены до перезагрузки (F14).
- **Puck считает `data` начальными данными**: чтобы подменить содержимое (сервер, восстановление, откат), редактор
  меняет `key` (`editorKey`) и перемонтирует `<Puck>`.
- **onChange**: если данные изменились — пишет localStorage, ставит `dirty`, таймер 800 мс → `saveNow`. В `conflict`
  автосохранение не идёт, ждёт решения пользователя; во время публикации ждёт и запускается сразу после неё.
- **Очередь** (`queueRef`, `enqueue`): сохранения и публикация идут строго по одному. 409 → `conflict`; 404 — запись
  пропала: `remote` сбрасывается, «Повторить» создаёт страницу заново (N4); иначе `error` с понятным текстом.
  После успешного сохранения localStorage очищается, только если в нём нет более новых правок, иначе копия
  переписывается на новую версию (F10, F11). После любой ошибки в localStorage лежат последние правки.
- **Холст** (`canvas-controls.tsx`, override `iframe`): Puck 0.23 делает перетаскиваемым весь блок — удержание > 200 мс
  или сдвиг > 5 px начинали drag вместо выбора. Слушатель `pointerdown` в фазе захвата на документе iframe помечает
  настоящие нажатия свойством `sensor` — dnd-kit такие пропускает (`isCapturedBySensor`), а клик и правка текста
  работают как раньше. Ручка ⠿ в `actionBar` пересылает своё нажатие блоку синтетическим событием без пометки —
  запускается обычный drag Puck. «Выше/Ниже» — `dispatch({ type:"reorder" })`. Селекторы `usePuck` — только
  примитивы (объект из селектора зацикливает перерисовку). После обновления Puck проверить (раздел 14.13) — при
  смене механизма холст просто вернётся к поведению Puck.
- **Файлы на холст** (`canvas-drop.tsx`): `dragover/drop` на документе iframe, только если в перетаскивании есть файлы
  (`dataTransfer.types` содержит `Files`), поэтому перетаскивание блоков не затронуто. Загрузка — `uploadStudioFile`
  (`lib/studio-upload.ts`, те же правила форматов D4), вставка — `dispatch insert` + `replace`. Без
  `BLOB_READ_WRITE_TOKEN` показывается понятная ошибка.
- **Ctrl/Cmd+S** — немедленное сохранение; `beforeunload` предупреждает в состояниях dirty/saving/conflict/error.
- **401** на любом запросе → редирект на `/studio/login`.
- **Конфликт**: «Загрузить версию с сервера» (с подтверждением; GET → перемонтирование, локальная копия удаляется) или
  «Сохранить мою поверх» (`force`: перечитать версию и PATCH с ней).
- **История**: `GET /api/admin/content/page/:id/versions`; откат — `POST …/versions { version, expectedVersion }`,
  становится черновиком.
- **Предпросмотр**: модальное окно с `<Render>` по снимку правок на момент открытия (F12); «Опубликованная» рендерит
  `remote.publishedData`.
- **Восстановление**: `baseVersion` локальной копии сравнивается с версией на сервере; если сервер новее — предупреждение
  в баннере и подтверждение перед заменой (F10).
- **Стили Puck**: `import "@puckeditor/core/no-external.css"` — без запроса шрифта к rsms.me.

## 6a. Свободная раскладка (дебаг-список п. 6)

Блоки: `FreeSectionBlock` (слот `content`, только свободные элементы) и элементы из библиотеки `free-elements.tsx`
(все `inline`, `permissions.drag: false` — двигает свой код, а не список Puck). Данные элемента: `position: { desktop, tablet?, mobile? }`,
каждое — `{ x, y, w, h }`: x/w — % ширины секции, y/h — px эталонной ширины экрана (1440 / 1024 / 390 — как
переключатель над холстом); `locked?`. Секция: `height` (px при 1440), `heightTablet` (0 — авто), `heightMobile`
(только для ручного телефона), `mobileMode: "auto" | "manual"`, `background`.

**Рендер — «артборд»:** y/h выводятся в `cqw` (доля ширины секции, `container-type: inline-size`), высота секции —
`aspect-ratio`; на любой ширине экран масштабируется целиком, ничего не наезжает и не выходит за край.

**Авто-адаптивность:**
- планшет без своего положения = компьютерная раскладка, пропорционально; своё положение — только у сдвинутого элемента;
- телефон `auto` — поток (CSS flex): порядок чтения компьютерной раскладки (`phoneOrder`: полосы по 48 px по центру
  элемента, затем x), ширина (`phoneBasis`: узкие фигуры по 3, узкое по 2, широкое — 100 %), высота кнопок ≥ 44 px,
  высота секции по содержимому;
- первое перемещение на телефоне «замораживает» поток: измеряет элементы на холсте и пишет `position.mobile` всем,
  `mobileMode: "manual"`, `heightMobile` (`freezePhoneFlow`); «Вернуть авто» (поле «Телефон» секции) — обратно к
  потоку, ручные положения сохраняются.

**Библиотека элементов (этап 4, `free-elements.tsx`)** — одно место на все элементы: тип, поля, значения по умолчанию,
рендер. Список типов и их «поведение» (`FREE_ELEMENT_KIND` в `free-layout.ts`) читают палитра, слот секции, холст и
проверки. Новый элемент: строка в `FREE_ELEMENT_KIND` + запись в `freeElements`.

| Элемент | Тип | Вид раскладки | Своё |
|---|---|---|---|
| Фигура | `ShapeElement` | `shape` (1:1) | квадрат или круг, цвет |
| Иконка | `IconElement` | `shape` | 26 иконок lucide (`ICONS`), толщина линий, цвет |
| Кнопка (свободная) | `ButtonElement` | `button` (на телефоне ≥ 44 px) | текст, ссылка, стиль сайта |
| Текст | `TextElement` | `text` (на телефоне растёт по тексту) | размер, начертание, интервал, выравнивание, шрифт, цвет |
| Заголовок (свободный) | `HeadingElement` | `text` | то же + уровень H1/H2/H3 |
| Изображение (свободное) | `ImageElement` | `media` (держит пропорции) | файл (с перетаскиванием), alt, «заполнить / целиком» |
| Видео | `VideoElement` | `media` | mp4/webm/mov; фоном без звука по кругу или плеер |
| Линия | `LineElement` | `line` | цвет; толщина и длина — рамкой |

**Общее у всех элементов:**
- **Вид (этап 3):** скругление, рамка, тень, непрозрачность — поле `look`, CSS-переменные (`lookStyle`).
  У кнопки они применяются к самой кнопке сайта.
- **Цвет:** `token:<имя>` из палитры сайта (`PALETTE`: текст, приглушённый, бумага, фон, линии, акцент, голубой,
  тёмный — меняются с темой сами) или `#rrggbb`. Поле «… в тёмной теме» (`colorDark`) пустое — как в светлой.
  У текста поле цвета показывает контраст с фоном секции в своей теме (4.5:1, крупный текст 3:1).
  Фон секции — так же: `background` и `backgroundDark`.
- **Текст** масштабируется вместе с «артбордом» (`cqw`); на телефоне свой размер (`phoneFontSize`: крупные заголовки
  уменьшаются сильнее, не меньше 14 px). Длинный текст не обрезается — проверка перед публикацией предупреждает.
- **Скрыть на экране** (`hidden`): компьютер / планшет / телефон. На холсте скрытый элемент полупрозрачный.
- **Анимация появления (этап 6)** (`animation`): проявление, сдвиг с четырёх сторон, приближение, из размытия; при
  появлении на экране или сразу; задержка, длительность, «повторять». На сайте — класс `pk-anim` и
  `free-section-effects.tsx` (IntersectionObserver). Без JavaScript и при «уменьшить движение» элемент виден сразу;
  фоновое видео при «уменьшить движение» не играет. «Показать на холсте» проигрывает анимацию в редакторе.

**Несколько элементов (этап 2):** Shift + клик добавляет элемент в группу (`free-group.ts`; первый Shift + клик берёт
и выбранный ранее). Группа двигается мышью и стрелками, удаляется Delete, Escape её снимает. В панели действий —
«По левому / правому краю, по центру, по верху / низу», для трёх и больше — «Распределить» (`alignBoxes`).
Каждое действие — один шаг отмены.

**Проверка перед публикацией (этап 7, `sectionIssues`):** на 1440 / 768 / 375 px (телефон — только в ручной
раскладке): элемент выходит за нижний край, текст или кнопка наезжает на другой текст, текст может не поместиться в
рамку (оценка по числу букв), контраст текста в обеих темах, кнопка на телефоне ниже 44 px. Это предупреждения;
изображение или видео без файла — ошибка, публикация не пройдёт.

**Холст: подводные камни.** Puck выключает указатель у всего внутри блока (`[data-puck-component] *`), поэтому
уголок размера (`.pk-resize`) и кнопки карточек возвращают его себе в `puck.css`. Класс выделения Puck висит на
отдельном слое, а не на блоке: выбранный блок помечает `card-reorder.ts` атрибутом `data-pk-selected`. Панель действий
Puck тоже лежит в холсте: нажатие на неё не сбрасывает группу.

Все функции расчёта — без React в `free-layout.ts` (unit: `tests/unit/free-layout.test.ts`); холст — `free-drag.ts`
(мышь, группа, клавиатура, «Дублировать»), E2E — `tests/e2e/free-layout.spec.ts`. Узлы холста — из iframe: проверять
`typeof node.closest === "function"`, не `instanceof Element`.

**Карточки блоков на холсте (п. 33).** У сценариев, этапов Pipeline, технологий и наборов Geo Index в выбранном блоке —
«← ⠿ →»: стрелки (и Enter на них) переставляют карточку, за ⠿ её можно перетащить на место другой. Список помечен
`data-pk-cards="<поле>"`, карточка — `data-pk-card="<номер>"`; одно `replace` блока. E2E — `tests/e2e/puck-editor.spec.ts`.

Дальше (промпт п. 6, `docs/tasks/2026-12-debug-prompts.md`): самописные элементы (калькулятор, гора, форма, Geo Index,
карточки CMS), внутренняя библиотека блоков, пересборка блоков главной, новая страница без кода (вместе с п. 10).

## 6b. Страницы в Puck (дебаг-список п. 10)

План и решения владельца — `docs/tasks/2026-12-puck-all-pages-plan.md`.

- **Какие страницы:** `CODE_PAGES` в `lib/site-pages.ts`. Страница из кода попадает в Puck, когда у неё `ready: true`
  и есть стартовые данные (`page-starters.ts`), повторяющие код: сейчас это главная и «Контакты». Пока страница не
  готова, CMS не создаёт для неё запись (`puckPageProblem`): публикация пустого черновика подменила бы страницу.
- **Новые страницы:** адрес от корня, латиница, цифры и «-», не занятый сайтом (`newPageProblem`). На сайте —
  `app/p/[slug]` за fallback-перезаписью в `next.config.ts`: она срабатывает только для адресов, которые не обслужил
  ни маршрут, ни файл. Неопубликованная страница — 404, канонический адрес короткий.
- **Редактор:** `/studio?engine=puck&page=<slug>`; список страниц в шапке (готовые, новые из CMS и из браузера,
  «скоро» для остальных, «＋ Новая страница…» — название и адрес, который подставляется из названия). У каждой
  страницы свой черновик в браузере (`localKeyFor`; у главной ключ прежний).
- **Сайт:** страница из кода сначала спрашивает свою опубликованную версию (`publishedPuckPage(slug)`), иначе
  показывает код. В Draft Mode — черновик.
- **Edit Mode:** «Открыть в Puck» для главной, «Контактов» и новых страниц (последние ищутся в CMS).
- **Блок «Шапка страницы (H1 и карточки)»** (`PageIntroBlock`) — заголовок H1, вводный текст, до 4 карточек с кнопкой.
- Тесты: `tests/unit/site-pages.test.ts`, E2E «pages: …» в `tests/e2e/puck-editor.spec.ts`.

## 7. Публикация и проверки

`checkPuckPage(data)` (`publish-checks.ts`) обходит все props всех блоков:

| Уровень | Условие |
|---|---|
| ошибка | пустой `root.props.pageTitle` |
| ошибка | на странице нет блоков |
| ошибка | любое поле `href`, `primaryHref`, `secondaryHref`, `linkHref` (в т.ч. во вложенных `link`, `items[n]`) не проходит `linkProblem` |
| ошибка | `ImageBlock` без `src` |
| предупреждение | пустое SEO-описание или длиннее 160 символов |
| предупреждение | `ImageBlock` без `alt` |

Ошибки → модальное окно «Проверка перед публикацией» без кнопки публикации. Только предупреждения → «Опубликовать
всё равно». Без БД публикация запрещена. Порядок: сохранить черновик → в той же очереди убедиться, что черновик на
сервере — ровно проверенная страница (иначе «черновик изменился, опубликуйте ещё раз») → `PATCH { action:"publish",
expectedVersion }` → сервер копирует `draft_data` в `published_data` и вызывает `revalidatePath("/")`. 409 → баннер
конфликта (F8, F9).

Новое поле-ссылку с другим именем нужно добавить в `LINK_KEYS`, иначе проверка его не увидит (рендер всё равно
защищён `safeHref`/`SmartLink`).

## 8. Edit Mode — правка прямо на сайте

Это не Puck, но тот же CMS-черновик. Для главной панель ведёт в Puck.

- **Кто видит**: `EditModeLoader` в `app/layout.tsx`. В production без cookie-подсказки `malaya_editor` (ставится при
  входе, прав не даёт) не делает запросов и не грузит код. С подсказкой спрашивает `GET /api/admin/session`.
  Внутри `/studio/*` и внутри iframe (предпросмотр Studio) не показывается (F40).
- **«Сайт / Черновик»**: `GET /api/admin/draft?enable=1|0&redirect=<путь>` включает Next.js Draft Mode. Черновики видны
  только при Draft Mode **и** действующей сессии (`lib/content-source.ts → isDraftPreview`). На главной в режиме
  «Черновик» рендерится Puck-черновик.
- **Контекст страницы**: `GET /api/admin/edit-context?path=` → `resolveRoute` (`lib/edit-context.ts`): `/` → `puck-page`;
  `/services|cases|knowledge/:slug` → `entity`; списки и `/partners/*` → `collection`; остальное → `static`.
- **«Править текст»** (только `entity` в Draft Mode, запись из БД, не seed): кликабельны элементы с
  `data-edit-field="<поле>"`, разрешённые в `INLINE_FIELDS`:
  service — name, description, when, deliverable; case — title, result, task, duration, deliverables;
  knowledge — title, summary, body. `data-edit-multiline` разрешает Shift+Enter. Enter — сохранить, Esc — отменить.
  Сохранение: `PATCH /api/admin/content/:type/:id { data, expectedVersion }`; 409 → «Обновить страницу».
  Пустое название не сохраняется.
- **«Опубликовать»** в панели — `PATCH { action:"publish" }` с подтверждением, только для записей CMS; главную панель
  не публикует — только Puck с его проверками (N1). Отложенное сохранение текста не попадёт в другую запись после
  перехода по ссылке (F15). Страница из демо-контента (в БД нет записи) показывает подсказку про `npm run db:seed` (F34). **«Стили»** — старый DOM-инспектор,
  правки только в этом браузере.
- Добавляя редактируемый текст на публичную страницу: разметка `data-edit-field` + поле в `INLINE_FIELDS`
  (AGENTS.md, правило 4). Списки и медиа на странице не правятся (ROADMAP EDIT-2).

## 9. API, которое использует редактирование

Все `/api/admin/*` требуют cookie-сессию (`requireAdminApi`), иначе 401. Ошибки: `{ ok:false, message }` (JSON и при
сбое базы — 503, а не HTML).

| Метод и путь | Что делает |
|---|---|
| `GET /api/admin/content/page` | список страниц (на деле одна — `home`) |
| `POST /api/admin/content/page` | `{ slug:"home", data }` — создать; повтор → «URL already exists: /» |
| `GET /api/admin/content/page/:id` | одна запись |
| `PATCH /api/admin/content/page/:id` | `{ slug, data, expectedVersion }` — черновик; `{ action:"publish"\|"unpublish", expectedVersion }` (unpublish тоже проверяет версию) |
| `DELETE /api/admin/content/page/:id` | главную удалить нельзя (400, N3); для других типов — `{ expectedVersion }` в теле, 409 при расхождении |
| `GET /api/admin/content/page/:id/versions[?version=N]` | история / одна версия |
| `POST /api/admin/content/page/:id/versions` | `{ version, expectedVersion }` — откат в черновик |
| `GET /api/admin/content/service\|case` | каталоги для `metadata` (в редакторе берутся только с `publishedData`) |
| `GET /api/admin/files` · `POST /api/admin/files/upload` · `DELETE /api/admin/files` | библиотека файлов (Vercel Blob, `BLOB_READ_WRITE_TOKEN`). Форматы — `lib/upload-policy.ts` (медиа, PDF, геоданные; HTML/SVG/скрипты запрещены). Удаление используемого файла → 409 `FILE_IN_USE` + `usages`, повтор с `force:true` |
| `GET` · `PUT { config, expectedVersion }` · `POST { action:"publish", expectedVersion }` `/api/admin/calculator` | цены калькулятора (CAL-1): CMS-запись типа `calculator`, без БД под `next dev` — файл `.studio-local/calculator.json` |
| `GET /api/admin/edit-context?path=` · `GET /api/admin/draft` · `GET /api/admin/session` | Edit Mode |
| `GET /api/health` | `checks.databaseConfigured` — режим «только в браузере» |

Коды: 404 — не найдено / неизвестный тип; **409 — «Version conflict: refresh Studio»**; 503 — база не подключена или
недоступна; 400 — прочее.

## 10. Безопасность и доступ

- Вход: `ADMIN_PASSWORD`; подпись сессии `ADMIN_SESSION_SECRET` (≥ 32 символов). Смена любого из них разлогинивает всех.
  Вне production пароль выключен по умолчанию (`STUDIO_AUTH_DISABLED=false` возвращает его); в production всегда включён. Cookie сессии httpOnly; `malaya_editor` — только подсказка.
- `/studio/*` отдаётся с `X-Robots-Tag: noindex, nofollow`; `/api/*` — `noindex`.
- Ссылки из контента: `SAFE_LINK = /^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i`. `safeHref` подставляет запасной путь,
  `SmartLink` открывает внешние ссылки с `rel="noopener noreferrer"`. `javascript:`, `data:`, `//host` не рендерятся.
  Обратная косая черта и управляющие символы отклоняются (`UNSAFE_CHARS`): браузер читает `/\host` и `/<tab>/host`
  как `//host` (F18). Та же проверка в `safeRedirectPath` для `/api/admin/draft?redirect=` (F19).
- Тексты рендерятся только как children React (без `dangerouslySetInnerHTML`) — правило в шапке `config.tsx`:
  значения `contentEditable`-полей нельзя класть в атрибуты, ключи и строковую арифметику.
- Полный CSP ещё не включён: Puck нужен отдельный allowlist (ROADMAP SEC-CSP).

## 11. Как добавить или изменить блок (для разработчика/агента)

1. Тип props — в `PuckSiteComponents` (`config.tsx`).
2. Компонент в `config.components`: `label` (русский), `fields`, `defaultProps` **для каждого поля, кроме slot**,
   `render`. Текстовые поля, которые удобно править на холсте, — `contentEditable: true`.
3. Добавьте блок в одну из `config.categories` (иначе тест упадёт).
4. Ссылки — `linkField("…")`, рендер — через `SmartLink`/`safeHref`. Новое имя поля-ссылки — в `LINK_KEYS`
   (`publish-checks.ts`). Картинки — `MediaFieldInput`.
5. Данные из CMS — только через `puck.metadata` (расширить `PuckSiteMetadata`, передать в `app/page.tsx`,
   `app/studio/preview/page.tsx` и `editor.tsx`), не импортом из `lib/data.ts`.
6. Стили — существующие классы сайта (`section`, `section-heading`, `eyebrow`…) или новые `puck-*` в `puck.css`;
   проверить обе темы, 375 и 1440 px.
7. Совместимость: **не переименовывать** типы блоков и props, не менять смысл значений. Новые props — с default.
   Если переименование неизбежно — миграция данных (`migrate`/`transformProps` из `@puckeditor/core` при чтении или
   SQL-миграция `cms_content.draft_data/published_data`) + тест на старом JSON.
8. Если блок появился и на главной из кода — обновить `initialPuckData` и тест «initial data mirrors…».
9. Новые строки интерфейса Puck — в `dictionary.ts`.
10. `npm run check`; для видимых изменений — UI/UX-ревью; запись в `CHANGELOG.md`.

Другие страницы в Puck (PUCK-2): снять ограничение `type==="page"&&slug!=="home"` в `lib/cms.ts`, отдать `path`
из `rowPath`, научить редактор выбирать страницу, рендерить через catch-all или отдельные маршруты, расширить
`resolveRoute`/`studioUrl`, обновить `CHECK`/индексы при необходимости — отдельная задача с планом.

## 12. Тесты

- `tests/unit/edit-and-puck.test.ts`: `resolveRoute`, `studioUrl`, `safeRedirectPath`; `linkProblem/safeHref`;
  `checkPuckPage` (дефолтная главная проходит; битые ссылки, пустой SEO, картинка без файла блокируют); у каждого
  блока есть label, категория и defaults; `initialPuckData` = главная из кода; русский словарь;
  SSR-`Render` с CMS-данными из `metadata` и без `javascript:`.
- `tests/e2e/edit-mode.spec.ts`: посетитель не видит Edit Mode и не делает admin-запросов; редактор видит панель
  (не в Studio); переключение Draft Mode; выход; axe; admin-API отвечает 401 анониму;
  **Puck открывается на русском, во весь экран и сообщает про отсутствие БД** (desktop).
- `tests/e2e/puck-editor.spec.ts` (desktop): удержание и сдвиг на теле блока не начинают drag, медленный клик выбирает,
  ручка начинает drag; «Выше/Ниже»; в оболочке нет зелёного, «Структура» читается; картинка, брошенная на холст,
  загружается (сеть подменена) и становится блоком «Изображение».
- `tests/unit/edit-and-puck.test.ts` → «group B»: старый JSON без новых props, ручной выбор услуг, данные Geo Index,
  `layout` (всё auto — без обёртки), лимит Pipeline 12, `linkHref` в проверке публикации.
- `tests/integration/database.test.ts`: миграции, включая `0002_puck_pages.sql` (нужен `TEST_DATABASE_URL`).
- Ручная проверка — `docs/QA_CHECKLIST.md` (пункты Puck и Edit Mode).

## 13. Известные проблемы (аудит 2026-12-01)

Исправлены 2026-12-02 (журнал — `docs/reviews/2026-12-01-editor/README.md`): F8–F16, F18, F19, F23, F34, F40, N1, N3–N5,
PUCK-CSS. Открыто:

| ID | Где | Суть |
|---|---|---|
| N2 | `lib/content-source.ts` | в Draft Mode после смены slug страница показывает опубликованные данные, а правка текста идёт в черновик |

F37 закрыт 2026-12-02: диалоги «Проверка перед публикацией», «История», «Предпросмотр» закрываются по Escape, держат
фокус внутри и возвращают его на кнопку (`a11y.ts → useDialog`). Недостающие подписи Puck (масштаб, «+» в списках,
переключатели, индикатор загрузки) добавляет `usePuckA11yLabels`.

Связанные решения владельца: D1 (демо-контент при отсутствии опубликованных строк пока остаётся), D2 (нативный
workspace — отдельная задача). Открытые пункты ROADMAP: PUCK-2, EDIT-2, SEC-CSP, PERF-2.

## 14. Техническое руководство по Puck 0.23

Полное руководство по библиотеке в той версии, что стоит в проекте. Источник правды — типы установленного пакета
`node_modules/@puckeditor/core/dist/index.d.ts` и `actions-*.d.ts` (сверено 2026-12-01); онлайн-документация может
описывать более новую версию. Пакет `@puckeditor/core` (ранее публиковался как `@measured/puck`), лицензия MIT,
peer-зависимость `react ^18 || ^19`. Внутри: dnd-kit (перетаскивание), TipTap (richtext), zustand (состояние).

### 14.1 Модель: что такое Puck

Puck — React-компонент визуального редактора. Он не хранит данные и не знает про сервер: получает `config`
(какие блоки бывают и как их рисовать) и `data` (JSON страницы), отдаёт новый JSON через `onChange`/`onPublish`.
Куда сохранять, как публиковать, кто имеет доступ — решает приложение (у нас — `editor.tsx` + CMS).
Один и тот же `config` используется в двух местах:

| Где | Компонент | Окружение |
|---|---|---|
| Редактор | `<Puck config data …/>` | только клиент (`"use client"`), холст в iframe |
| Сайт | `<Render config data metadata/>` | сервер или клиент; на сервере экспорт `react-server` → `dist/rsc.mjs` |

Поэтому `render` блоков должен работать и в серверном рендере: без `window`, без хуков состояния в самом `render`
(интерактив — в отдельном клиентском компоненте, как `GeospatialIndex`, `ContactForm`).

### 14.2 Точки входа пакета

| Импорт | Что даёт |
|---|---|
| `@puckeditor/core` | всё: `Puck`, `Render`, типы, хуки, плагины, утилиты; в RSC автоматически подменяется на `rsc` |
| `@puckeditor/core/rsc` | `Render`, `migrate`, `transformProps`, `resolveAllData`, `walkTree` — без клиентского кода |
| `@puckeditor/core/puck.css` | статические стили интерфейса (с `@import` шрифта Inter с `rsms.me`) |
| `@puckeditor/core/no-external.css` | те же стили без внешнего шрифта |
| `@puckeditor/core/internal` | внутреннее API, не использовать |

**Стили в 0.23 подключаются сами**: если на странице нет статического CSS Puck (метка `--_puck-styles-loaded`),
редактор вставляет `<style>` из JS, и в нём есть `@import "https://rsms.me/inter/inter.css"`. В проекте статический
CSS не импортирован ⇒ **редактор тянет шрифт со стороннего домена** (важно для SEC-CSP и приватности).
Исправление — один импорт `@puckeditor/core/no-external.css` в `editor.tsx`; сейчас не сделано.

### 14.3 `<Puck>` — все props

| Prop | Тип | Назначение / как у нас |
|---|---|---|
| `config` | `Config` | блоки, категории, root — `config.tsx` |
| `data` | `Partial<Data>` | **начальные** данные. Смена prop после монтирования не перезагружает редактор → меняйте `key` (у нас `editorKey`) |
| `onChange` | `(data) => void` | на каждое изменение — у нас localStorage + автосохранение |
| `onPublish` | `(data) => void` | кнопка «Опубликовать» в шапке — у нас проверки + публикация |
| `onAction` | `(action, state, prevState) => void` | каждое внутреннее действие (insert/move/remove/…) — для аналитики/логов |
| `metadata` | `Record<string, any>` | данные, доступные всем блокам как `puck.metadata` — у нас каталоги CMS |
| `dictionary` | `Dictionary` | строки интерфейса — `puckDictionaryRu` |
| `ui` | `Partial<UiState>` | начальное состояние интерфейса (панели, viewport, выбранный блок) |
| `permissions` | `Partial<Permissions>` | глобально: `drag`, `duplicate`, `delete`, `edit`, `insert` (+ свои ключи) |
| `plugins` | `Plugin[]` | панели и переопределения (14.10) |
| `overrides` | `Partial<Overrides>` | замена частей интерфейса (14.10) |
| `fieldTransforms` | `FieldTransforms` | как значение поля превращается в prop при рендере на холсте (14.10) |
| `renderHeader`, `renderHeaderActions` | функции | своя шапка / свои кнопки шапки (получают `state`, `dispatch`) |
| `headerTitle`, `headerPath` | `string` | заголовок и путь в шапке — «Главная страница», `/` |
| `viewports` | `{ width: number\|"100%", height?, label?, icon?: "Smartphone"\|"Monitor"\|"Tablet"\|ReactNode }[]` | у нас 1440/1024/390 |
| `iframe` | `{ enabled?, waitForStyles?, syncHostStyles? }` | холст в iframe; `syncHostStyles` копирует стили сайта — у нас включено |
| `dnd` | `{ disableAutoScroll?, disableOutlineDrag?, behavior?: "auto"\|"fluid"\|"static" }` | поведение перетаскивания |
| `initialHistory` | `{ histories: { state, id? }[], index?, appendData? }` | восстановить undo/redo |
| `height` | CSS height | у нас `"100%"` |
| `children` | ReactNode | своя раскладка из `Puck.Components`, `Puck.Fields`, `Puck.Outline`, `Puck.Preview`, `Puck.Layout` |
| `_experimentalFullScreenCanvas`, `_experimentalVirtualization` | `boolean` | экспериментальные, не использовать |

### 14.4 Формат `Data`

```ts
type Data = {
  root: { props: RootProps; readOnly?: Partial<Record<keyof RootProps, boolean>> };
  content: ComponentData[];                 // блоки верхнего уровня, по порядку
  zones?: Record<string, ComponentData[]>;  // устаревшие DropZone: ключ "<id-блока>:<имя-зоны>"
};
type ComponentData = {
  type: string;                             // ключ в config.components — хранится навсегда
  props: { id: string; …props; [slot]: ComponentData[] };  // слоты лежат прямо в props
  readOnly?: Partial<Record<keyof Props, boolean>>;
};
```

- `id` генерирует Puck при вставке; при ручной сборке данных задайте уникальные id сами (как `initialPuckData`).
- Слоты (`type: "slot"`) хранят детей внутри props блока — это современный способ вложенности.
  `zones` — старый механизм `DropZone`; `migrate()` переносит его в слоты.
- `readOnly` в данных делает поле только для чтения (обычно выставляется из `resolveData`).

### 14.5 Config

```ts
const config: Config<Components, RootProps> = {
  root: { fields, defaultProps, render: ({ children, ...rootProps }) => <div>{children}</div> },
  categories: { key: { title?, components?: (keyof Components)[], visible?, defaultExpanded? }, other?: {…} },
  components: {
    Name: {
      label?: string,                 // подпись в списке блоков
      fields?: Fields<Props>,         // поля правой панели
      defaultProps?: Props,           // значения при вставке
      render: (props) => JSX,         // props + id + puck
      permissions?: Partial<Permissions>,
      inline?: boolean,               // без обёртки Puck: корневой элемент обязан принять ref={puck.dragRef}
      resolveData?, resolveFields?, resolvePermissions?,   // динамика, 14.7
      metadata?: object,              // метаданные только этого блока
    },
  },
};
```

Типизация: `Config<PuckSiteComponents, PuckSiteRootProps>` (как у нас) или объектная форма
`Config<{ components; root; categories; fields }>`; для своих типов полей — `fields` в параметрах.
Блок без категории попадает в «Другое» (`drawer-category-other`); у нас тест требует категорию для каждого блока.

### 14.6 Поля (все типы)

Общие свойства (`BaseField`): `label`, `labelIcon` (ReactElement), `visible` (скрыть поле), `metadata` (данные для
поля/трансформов).

| `type` | Свойства | Значение | Заметки |
|---|---|---|---|
| `text` | `placeholder`, `contentEditable` | `string` | |
| `textarea` | `placeholder`, `contentEditable` | `string` | перенос строк сохраняется как `\n`; рендерить в `<p>` → нужен `white-space: pre-line`, если важно |
| `number` | `placeholder`, `min`, `max`, `step` | `number` | `min/max` ограничивают ввод в панели, но не данные — в `render` всё равно клампить (у нас Spacer) |
| `select` | `options: { label, value }[]` | любое из `value` | |
| `radio` | `options` | любое из `value` | |
| `richtext` | `contentEditable`, `initialHeight`, `options`, `renderMenu`, `renderInlineMenu`, `tiptap: { selector, extensions }` | HTML-строка / ReactNode | TipTap; меню из `RichTextMenu.*`; у нас не используется |
| `array` | `arrayFields`, `defaultItemProps` (объект или `(index) => …`), `getItemSummary(item, index)`, `min`, `max` | `Item[]` | |
| `object` | `objectFields` | `{…}` | |
| `external` | `fetchList({ query, filters })`, `mapProp`, `mapRow`, `getItemSummary`, `showSearch`, `filterFields`, `initialFilters`, `initialQuery`, `renderFooter`, `cache: { enabled }`, `placeholder` | выбранная запись (через `mapProp`) | выбор из внешнего источника; вариант с `adaptor: { name, fetchList, mapProp }` |
| `custom` | `render({ field, name, id, value, onChange(value, uiState?), readOnly })`, `contentEditable`, `key` | любое | свой React-контрол — у нас `LinkFieldInput`, `MediaFieldInput` |
| `slot` | `allow?: string[]`, `disallow?: string[]` | `ComponentData[]` | вложенные блоки; в `render` приходит компонентом |

`contentEditable: true` (text, textarea, richtext, custom) включает правку прямо на холсте: Puck оборачивает
значение в редактируемый узел. Поэтому значение должно попадать в разметку **только как children** — не в атрибуты,
`key`, `className` или вычисления (иначе на холсте окажется обёртка вместо строки).

### 14.7 Рендер блока и динамика

`render(props)` получает все props блока, `id` и `puck`:

| `puck.*` | Что |
|---|---|
| `metadata` | общий `metadata` из `<Puck>/<Render>` + `metadata` блока |
| `isEditing` | `true` на холсте редактора, `false` на сайте — например, отключить анимацию/ленивую загрузку при правке |
| `dragRef` | ref для корня блока при `inline: true` |
| `renderDropZone(props)` | старый способ вложенности (`DropZone`), для новых блоков — слоты |

Слот в `render` — компонент: `<Content className="…" allow? disallow? minEmptyHeight? as? style? collisionAxis? />`.
У нас `SectionBlock` рендерит `<Content className="puck-section-slot" />`.

Динамические функции компонента (могут быть `async`):

| Функция | Вызывается | Возвращает | Параметры |
|---|---|---|---|
| `resolveData(data, p)` | `trigger`: `insert`, `replace` (смена props), `load`, `move`, `force` | `{ props?, readOnly? }` — дополнить/пересчитать props | `changed`, `lastData`, `metadata`, `trigger`, `parent`, `root` |
| `resolveFields(data, p)` | при выборе/изменении блока | набор полей (условные поля) | `changed`, `fields`, `lastFields`, `lastData`, `metadata`, `appState`, `parent` |
| `resolvePermissions(data, p)` | при изменении блока | `Partial<Permissions>` | `changed`, `permissions`, `lastPermissions`, `appState`, `lastData`, `parent` |

Сохранённый JSON содержит уже разрешённые props. Для сервера без редактора — `resolveAllData(data, config, metadata)`.
У нас динамики нет: каталоги приходят через `metadata` во время рендера, поэтому опубликованная страница всегда
показывает текущие услуги и кейсы без переопубликации.

### 14.8 Root (настройки страницы)

`config.root` устроен как компонент: `fields`, `defaultProps`, `render({ children, ...props })`, можно
`resolveData/resolveFields`. Данные — `data.root.props`. Панель root открывается, когда ни один блок не выбран.
По умолчанию у root есть поле `title`; у нас вместо него `pageTitle` и `pageDescription`.

### 14.9 Состояние и API изнутри редактора

Внутри дерева `<Puck>` (в плагинах, overrides, custom-полях):
- `usePuck()` — весь API (перерисовка на любое изменение); `createUsePuck<Config>()` → `usePuck(selector)` с селектором —
  рекомендуемый способ; `useGetPuck()` — функция, читающая актуальное состояние без перерисовки.
- API (`PuckApi`): `appState { data, ui }`, `config`, `dispatch(action)`, `selectedItem`, `getItemById(id)`,
  `getItemBySelector({ index, zone })`, `getSelectorForId(id)`, `getParentById(id)`, `getPermissions()`,
  `refreshPermissions()`, `resolveDataById(id, trigger?)`, `resolveDataBySelector(sel, trigger?)`,
  `history { back, forward, hasPast, hasFuture, histories, index, setHistories, setHistoryIndex }`, `dictionary`.
- `dispatch` действия (`PuckAction`, у каждого `recordHistory?`): `insert { componentType, destinationIndex,
  destinationZone, id? }`, `duplicate { sourceIndex, sourceZone }`, `replace { destinationIndex, destinationZone, data, ui? }`,
  `replaceRoot { root, ui? }`, `reorder`, `move { sourceIndex, sourceZone, destinationIndex, destinationZone }`,
  `remove { index, zone }`, `setData { data | (prev) => … }`, `setUi { ui | (prev) => … }`, `set { state }`,
  `registerZone/unregisterZone`. Зона верхнего уровня — `"root:default-zone"`, слот — `"<id-блока>:<имя-поля>"`.
- `UiState`: `leftSideBarVisible`, `rightSideBarVisible`, ширины панелей, `itemSelector` (выбранный блок),
  `arrayState`, `previewMode: "interactive" | "edit"`, `componentList`, `isDragging`, `itemExpanded`,
  `viewports { current, controlsVisible, options }`, `field.focus`, `plugin.current`.
- Снаружи `<Puck>` (как наш `PuckStudio`) хуки недоступны: состояние получаем через `onChange`/`onPublish`/`onAction`,
  а заменяем перемонтированием с новым `data`.

### 14.10 Расширение интерфейса: plugins, overrides, fieldTransforms

- **Плагин**: `{ name?, label?, icon?, render?: () => JSX, overrides?, fieldTransforms?, mobilePanelHeight? }` — своя
  вкладка в левой панели и/или набор переопределений. Встроенные: `blocksPlugin()`, `outlinePlugin()`,
  `fieldsPlugin({ desktopSideBar?: "left"|"right" })`, `legacySideBarPlugin()` (раскладка старых версий).
- **Overrides** (ключи): `header`, `headerActions`, `actionBar`, `fields`, `fieldLabel`, `fieldTypes` (свой рендер для
  типа поля), `components`, `componentItem`, `drawer`, `drawerItem`, `outline`, `componentOverlay`, `iframe`
  (доступ к `document` iframe — например, подключить шрифты), `preview`, `puck`. Каждый получает `children` и
  специфичные props.
- **fieldTransforms**: `{ [типПоля]: ({ value, propName, propPath, field, componentId, isReadOnly }) => что_рендерить }` —
  например, обернуть значение richtext в редактируемый узел; так Puck реализует `contentEditable`.
- Готовые UI-кирпичи для своих панелей: `ActionBar` (+ `Action`, `Group`, `Label`, `Separator`), `AutoField`
  (отрисовать любое поле по описанию), `FieldLabel`, `Button`, `IconButton`, `Drawer`/`Drawer.Item`, `RichTextMenu.*`,
  `registerOverlayPortal(el)` (сделать элемент кликабельным поверх оверлея блока).

### 14.11 Миграции данных и утилиты

| Функция | Сигнатура | Когда |
|---|---|---|
| `migrate` | `(data, config?, { migrateDynamicZonesForComponent? }) → Data` | после обновления Puck: старые форматы (`zones`/DropZone) → текущий |
| `transformProps` | `(data, { [Component]: (props) => newProps, root?: … }, config?) → Data` | переименовать/преобразовать props в сохранённом JSON |
| `walkTree` | `(data, config, (content, { parentId, propName }) => content \| null \| void) → data` | обойти/изменить все блоки, включая слоты |
| `resolveAllData` | `async (data, config, metadata?, onStart?, onEnd?) → Data` | прогнать `resolveData` всех блоков без редактора (сервер, скрипт) |
| `setDeep` | `(obj, "a.b.c", value) → copy` | иммутабельная запись по пути |

Рецепт переименования prop без потери опубликованных страниц: в местах чтения (`app/page.tsx`, preview, editor)
пропустить данные через `transformProps(data, { Block: ({ old, ...p }) => ({ ...p, new: old }) })`, проверить
тестом на старом JSON; после пересохранения всех страниц — убрать трансформацию (или сделать SQL-миграцию JSON).

### 14.12 Интеграция с Next.js (App Router) — как сделано у нас и почему

- Редактор — клиентский компонент на защищённом маршруте (`app/studio/page.tsx` проверяет сессию на сервере).
- Публичный рендер — серверный `Render` в `app/page.tsx` (`force-dynamic`), данные из БД каждый запрос; после
  публикации ещё и `revalidatePath`.
- `Render` и редактор получают одинаковый `metadata`, иначе холст и сайт разойдутся.
- iframe холста работает при `X-Frame-Options: SAMEORIGIN` (не `DENY`).
- CSP (будущий SEC-CSP) должен учесть: inline-`<style>` Puck, `blob:`/`data:` при необходимости, сторонний шрифт
  (или подключить `no-external.css`), изображения из Vercel Blob.

### 14.13 Обновление Puck — чек-лист

1. Прочитать changelog/upgrade guide между версиями (https://github.com/puckeditor/puck/releases).
2. Обновить точную версию в `package.json` (у нас зафиксирована `0.23.0`) и lockfile; `npm audit --omit=dev`
   (у Puck в зависимостях `happy-dom`, для которого в `package.json` есть `overrides`).
3. Сверить ключи `dictionary.ts` с `defaultDictionary` новой версии — он не экспортируется, список ключей есть в
   `dist/index-*.d.ts` (`declare const defaultDictionary`); недостающие строки появятся по-английски.
4. Если формат данных менялся — `migrate()` на чтении + тест на сохранённом JSON текущей главной.
5. `npm run check`, unit «server-renders the page», E2E «Puck editor opens…», ручная проверка: правка → автосохранение →
   публикация → главная; конфликт двух вкладок; холст 390/1024/1440; обе темы сайта.
6. Обновить версию в этом файле, `AGENTS.md` (Stack), `docs/PROJECT-DOCUMENTATION.md`.

Дополнительно для нашего кода: `canvas-controls.tsx` опирается на `isCapturedBySensor` в `@dnd-kit/dom` и на атрибут
`data-puck-dnd`; `puck.css` — на стабильные части хешированных классов (`_NavItem-link_`, `_Layer-name_`,
`_DraggableComponent--isSelected_` в E2E). После обновления — `tests/e2e/puck-editor.spec.ts`.

### 14.14 Частые ошибки

| Симптом | Причина | Решение |
|---|---|---|
| Новые `data` не появляются в редакторе | `data` — только начальные | сменить `key` у `<Puck>` |
| На холсте видна `[object Object]` или пропала правка на месте | значение `contentEditable`-поля использовано не как children | рендерить только как текстовый узел |
| Блок «пропал» на опубликованной странице | переименован/удалён тип в `config.components` | вернуть тип; переименование — только через `transformProps`/миграцию |
| Ошибка гидратации/`window is not defined` на `/` | браузерный код в `render` блока | вынести в клиентский компонент |
| Блоки каталога показывают демо-данные | не передан `metadata` | передать `{ services, cases }` в `<Puck>`/`<Render>` |
| Поле не попадает в проверку ссылок | имя не в `LINK_KEYS` | добавить имя в `publish-checks.ts` |
| Холст без стилей сайта | выключен `syncHostStyles` или стиль подключён не глобально | глобальный CSS через `app/layout.tsx` |

## 15. Ссылки

- Документация Puck: https://puckeditor.com/docs · исходники: https://github.com/puckeditor/puck · демо: https://demo.puckeditor.com/edit
- В проекте: `docs/ARCHITECTURE.md` («Редактирование контента»), `docs/ROADMAP.md` (PUCK-*, EDIT-*), `docs/QA_CHECKLIST.md`,
  `docs/reviews/2026-12-01-editor/`, `CHANGELOG.md` (2026-11-17 вечер — PUCK-1/EDIT-1), `docs/ai/PROJECT_MAP.md`.
