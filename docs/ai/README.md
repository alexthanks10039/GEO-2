# AI-среда разработки

Цель: чтобы нейросеть (Claude Code или другой агент) находила нужный код за один шаг, работала по единым правилам
и не могла «закрыть задачу» без реальных проверок.

## Что есть
| Компонент | Файл | Зачем |
|---|---|---|
| Правила и процесс | `AGENTS.md`, `CLAUDE.md` | Владение областями, цикл задачи, Definition of Done. `CLAUDE.md` подключает `AGENTS.md` автоматически |
| 6 агентов | `.claude/agents/*.md` | orchestrator, qa-reliability, ui-ux-specialist, frontend-engineer, backend-data-engineer, devops-engineer |
| Команды | `.claude/commands/*.md` | `/task`, `/qa`, `/ui-review`, `/release-check`, `/incident` |
| Карта проекта | `docs/ai/PROJECT_MAP.md` (генерируется) | Маршруты, API с типом авторизации, env-переменные с местами использования, таблицы БД с колонками, экспорты модулей, «горячие» файлы, тесты, ESLint-baseline |
| Поисковый индекс (RAG) | `scripts/ai/lib.mjs` → `.ai/index/index.json` | BM25 по ~730 фрагментам кода/SQL/CSS/доков; идентификаторы режутся по camelCase/snake_case; лёгкий стемминг русского и английского; перестраивается автоматически при изменении файлов |
| MCP-сервер | `scripts/ai/mcp-server.mjs`, `.mcp.json` | Инструменты `search_code`, `project_map`, `puck_guide`, `context_pack`, `read_lines` прямо в Claude Code |
| Справочник редактора | `docs/PUCK.md` → MCP `puck_guide` | Puck и всё редактирование сайта: инструкция, архитектура, формат данных, блоки, публикация, Edit Mode, API, известные проблемы, техническое руководство Puck 0.23. `puck_guide { "section": "Блоки" }` — один раздел |
| Контекст-пакет | `scripts/ai/context.mjs` | Самые релевантные фрагменты + правила под конкретную задачу — для любого чата/агента |

Без зависимостей и без внешних API: индекс строится локально за ~0,3 с, код никуда не отправляется.
Векторные эмбеддинги сознательно не используются — для кодовой базы такого размера лексический поиск по
идентификаторам точнее и не требует ключей; при росте проекта можно добавить pgvector (roadmap п. 8).

## Команды
```bash
npm run ai:index                                   # перестроить индекс и PROJECT_MAP.md
npm run ai:index -- --check                        # CI: карта актуальна?
npm run ai:search -- "outbox processing retry"     # поиск: файл:строки + совпавшие строки
npm run ai:search -- "расчёт срока" --path lib/ --limit 5
npm run ai:search -- "rate limit" --json           # для скриптов/агентов
npm run ai:context -- "перенести конфиг калькулятора в CMS" --out .ai/context/cal-1.md
```

## MCP-сервер в Docker
Тот же сервер по HTTP, доступен только с этого компьютера. Репозиторий смонтирован в контейнер только для чтения;
`.env*`, `.git` и `.studio-local` инструмент `read_lines` не отдаёт.

```bash
docker compose -f compose.mcp.yaml up -d      # http://127.0.0.1:8765/mcp, проверка: /health
docker compose -f compose.mcp.yaml restart    # после правки scripts/ai/*.mjs
docker compose -f compose.mcp.yaml down
```

`.mcp.json` запускает `scripts/ai/mcp-server.mjs --auto`: каждый вызов уходит в контейнер, если он работает, а если
нет — сервер отвечает сам, локально. Docker запускаете вы; ничего перенастраивать при его включении и выключении не нужно.
Поиск локально быстрее (доли секунды против 3–6 с в контейнере), ответы одинаковые.

## Claude Code
1. Откройте папку проекта в Claude Code — подхватятся `CLAUDE.md`, агенты и команды.
2. При первом запуске подтвердите MCP-сервер `malaya-project` из `.mcp.json`.
3. Работайте через `/task <описание или ID из docs/ROADMAP.md>`.

### Рекомендуемые разрешения (применить вручную)
Агент не может сам менять свои разрешения, поэтому файл `.claude/settings.json` не создан автоматически.
Если хотите меньше подтверждений для безопасных проверок и жёсткий запрет опасных действий, создайте его сами:
```json
{
  "permissions": {
    "allow": ["Bash(npm run typecheck)", "Bash(npm run lint)", "Bash(npm run test:*)", "Bash(npm run build)",
              "Bash(npm run check)", "Bash(npm run ai:*)", "mcp__malaya-project__search_code",
              "mcp__malaya-project__project_map", "mcp__malaya-project__puck_guide", "mcp__malaya-project__context_pack",
              "mcp__malaya-project__read_lines"],
    "deny": ["Bash(vercel --prod:*)", "Bash(vercel promote:*)", "Bash(git push --force:*)", "Bash(npm run db:migrate)",
             "Read(./.env)", "Read(./.env.local)", "Read(./.env.production*)"]
  }
}
```

## Другие агенты (Cursor, Copilot, ChatGPT)
`AGENTS.md` — общий стандарт. Для чатов без доступа к репозиторию: `npm run ai:context -- "<задача>"` и вставить результат.
