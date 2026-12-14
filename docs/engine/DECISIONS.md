# Engine Architecture & Implementation Decisions

## 1. Script Locations Within Ownership Boundaries
- `OWNERSHIP.md` restricts ENGINE writes to `packages/engine/**`, `docs/engine/**`, and `docs/STATUS-engine.md`.
- Therefore `scripts/setup.sh` and `scripts/install-launchd.sh` are placed at `packages/engine/scripts/setup.sh` and `packages/engine/scripts/install-launchd.sh`, and exposed via `pnpm --filter engine run setup` (`run` is required because pnpm has its own `setup` command) and `pnpm --filter engine install-launchd`.

## 2. Java Runtime Discovery on macOS
- On this Mac, `/usr/bin/java` is the macOS stub and exits non-zero without a system JDK, while Homebrew OpenJDK 21 is installed keg-only at `/opt/homebrew/opt/openjdk@21/bin/java`.
- Both `setup.sh` and the Node LanguageTool process manager resolve Java in priority order: `QUILL_JAVA_BIN` -> `$JAVA_HOME/bin/java` -> `/opt/homebrew/opt/openjdk@21/bin/java` -> `/opt/homebrew/opt/openjdk/bin/java` -> `/usr/libexec/java_home` -> `java` on `PATH` (verified with `-version`).

## 3. SQLite Persistence
- Node v24 (and Node 22.5+) ships built-in `node:sqlite` (`DatabaseSync`), avoiding native C++ addon compilation (`better-sqlite3`) issues across Node ABI versions and under launchd.
- Weekly `words` count in `GET /stats/weekly` is tracked by hashing unique checked paragraphs/texts in SQLite (`checked_paragraphs`) so repeated keystroke checks of unchanged paragraphs do not inflate word counts.

## 4. HTTP Server & Proxy Keep-Alive
- Uses Node's built-in `node:http` for the local server (`127.0.0.1:8730`) and `undici` / Node `fetch` with a shared `undici.Agent` (`keepAliveTimeout`, `connections`) for persistent HTTP keep-alive connections to both LanguageTool (`127.0.0.1:8731`) and CLIProxyAPI (`127.0.0.1:8317`).
- Every suggestion offset is validated against the exact UTF-16 `text.slice(start, end) === original` invariant before returning.
