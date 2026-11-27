# Weathermap v2 (`badrush/weathermap-v2`) Engineering Rules

Follow these project invariants on every change in this repository.

## PHP 8.4 / 8.5 & Laravel Standards
- Every PHP file under `src/`, `config/`, `database/`, `routes/`, and `tests/` must start with `declare(strict_types=1);`.
- Keep PHPStan at **Level 8 with 0 errors** and **Laravel Pint** passing.
- Use `\GdImage` types and explicit `(int) round(...)` casts for all GD pixel coordinates and dimensions.
- **Timestamp Timezone Invariant**: Never format `new DateTimeImmutable('@'.$timestamp)` directly—PHP always initializes Unix-timestamp `DateTimeImmutable` instances in UTC (`GMT+0000`), ignoring `date_default_timezone_set()`. Always call `->setTimezone(...)` using `LibreNmsBridge::timezone()` (default `Asia/Jakarta` / `WIB`, configurable via Plugin Settings or `WEATHERMAP_TIMEZONE`).

## SVG & GD PNG Rendering Parity
- Any visual change (nodes, links, multiple vias, link static labels, vendor icons, free annotations, timestamp) must maintain parity across:
  - Viewer/Kiosk SVG (`resources/js/components/SceneSvg.vue`)
  - Editor Canvas (`resources/js/editor/EditorApp.vue`)
  - Server GD PNG renderer (`src/Render/GdPngRenderer.php`)
- **Viewer Sizing & Zoom Invariant**: Never rely on CSS `aspect-ratio` or `height: auto` alone on `<svg>` inside flex containers (`display: flex; align-items: center; justify-content: center`)—it collapses to `0x0` on initial load and after clicking `Fit`. Always set explicit numeric `width`/`height` dimensions, use `computed<CSSProperties>` for Vue inline styles, and use `margin: auto` inside scrollable wrappers so zoomed maps never clip at top/left.

## Security Invariants
- Never accept SVG files via asset uploads or folder sync (`sync-assets`). Allow only raster formats (PNG, JPEG, WebP), re-encoded and dimension-capped via GD.
- Enforce `isSafeUrl()` on all external/clickable URLs (`infoUrl`, `overlibUrl`, icon references).
- Keep all HTTP/API routes protected by `web`, `auth`, and `WeathermapMapPolicy` authorization checks.

## Pre-Built Frontend Assets & Release Hygiene
- Whenever files under `resources/js/` change, rebuild and commit `dist/` (`npm run build`). `.github/workflows/release.yml` enforces `git diff --exit-code dist/`.
- When bumping versions for a release, update `package.json`, `package-lock.json` (both top-level `version` and `packages[""].version`), and `CHANGELOG.md` together so `npm ci` passes cleanly in CI/Release.
- Keep repository documentation (`README.md`, `docs/`, `CHANGELOG.md`) and UI strings in English.
- Never document raw `composer config` (without `--global`), `composer update`, or `composer require` for LibreNMS end users; always document `./scripts/composer_wrapper.php` and `./lnms plugin:add` / `./lnms plugin:sync`.
