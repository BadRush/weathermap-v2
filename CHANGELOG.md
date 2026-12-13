# Changelog

All notable changes to **`badrush/weathermap-v2`** (**weathermapV2**) will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.1] - 2026-12-13

### Fixed
- **Zero-Impact LibreNMS Poller Boot Isolation**:
  - Removed `LibreNmsBridge::ensureEditPermissionExists()` from `WeathermapServiceProvider::boot()` so `poller.php`, `lnms device:poll`, and `poller-wrapper.py` execute zero Weathermap DB writes and zero Spatie `forgetCachedPermissions()` cache flushes on boot.
  - Moved permission seeding lazily to Weathermap web/settings entrypoints (`Settings::handle()`, `SinglePage::handle()`, `MapController::index()`), guarded by a 12-hour cache key (`weathermap:edit_permission_seeded`) and a `hasPermissionTo()` check before calling `givePermissionTo()`.
- **Non-Blocking Staggered Scheduler & Working PNG Toggle**:
  - Updated scheduled `weathermap:render` to run with `->runInBackground()`, staggered `->cron('2-59/5 * * * *')` (configurable via `WEATHERMAP_SCHEDULE_CRON`), bounded `->withoutOverlapping(10)`, `->onOneServer()`, and `->when(fn () => LibreNmsBridge::isPngRenderingEnabled())`, preventing `artisan schedule:run` from ever delaying LibreNMS 26.x's 10-second `DispatchPollingWork` loop or colliding with `:00/:05` poller bursts.
  - Added `<input type="hidden" name="settings[png_rendering_enabled]" value="0">` in `settings.blade.php` + boolean normalization in `Settings::handle()` and `LibreNmsBridge::isPngRenderingEnabled()` so unchecking **Enable Scheduled PNG Rendering** persists cleanly and is honored by `weathermap:render` (overridable via `--force` or `--map=`).
  - Added `gc_collect_cycles()` per map iteration in `RenderCommand` to keep memory flat across large deployments.
- **Zero N+1 Queries on `ports` & `devices` During Renders**:
  - Added batch `PortRepositoryInterface::findManyByIds()` and projected Eloquent/DB queries in `LibreNmsPortRepository` (preserving `Port::getLabel()` and `Port::getSpeeds()` with eager-loaded `device:device_id,hostname,os,status`).
  - Added request-scoped `prefetch()` / `clearPrefetch()` on `PortDbSource` and `TargetResolver`, wrapped in `try { ... } finally { ... }` inside `SceneBuilder::build()` to fetch all map port metrics in a single query.
- **RRD Timeout Safety & On-Demand PNG Render Stampede Lock**:
  - Added configurable `rrd_timeout` (`WEATHERMAP_RRD_TIMEOUT`, default `5s`, clamped `1–30s`) and `try/catch (Throwable)` around `$process->run()` in `RrdSource` so slow or timed-out `rrdtool` invocations gracefully return an empty reading instead of aborting renders or returning HTTP 500.
  - Guarded on-demand PNG generation in `ImageController::serve()` with `Cache::lock("weathermap:png-render:{$map->id}", 30)->block(...)` (wait configurable via `WEATHERMAP_PNG_LOCK_WAIT_SECONDS`, default `15s`) and double-checked `is_file($path)` to prevent concurrent GD render stampedes.

## [1.2.0] - 2026-12-01

### Added
- **Editor Productivity Tools (Align, Distribute, Clipboard & Multi-Link Bulk Edit)**:
  - Pure geometry helpers (`alignSelection`, `distributeSelection`, `copySelection`, `pasteSelection`, `applyBulkLinkPatch`) supporting mixed center-anchored nodes and top-left annotations with canvas clamping and grid snap.
  - Multi-Select Inspector upgrades: 6 **Align** buttons (`Left`, `Center H`, `Right`, `Top`, `Middle V`, `Bottom`), 2 **Distribute** buttons (`Distribute H`, `Distribute V`), **Duplicate Selected (`Ctrl+D`)**, and a **Bulk Edit Connected Links** card for internal links between selected nodes.
  - `Shift+Click` multi-link selection (`selectedLinkIds[]`) with a dedicated **Bulk Edit Links** inspector (partial patch semantics preserving unset per-link properties), atomic multi-link `Delete`, and `Undo`/`Redo` selection pruning.
  - `Ctrl/Cmd+C`, `Ctrl/Cmd+V`, and `Ctrl/Cmd+D` clipboard cloning selected nodes, annotations, and internal links (remapping endpoints, shifting `VIA` waypoints, and generating clean `_copy` / `_copy2` IDs) while respecting focused inputs and open dialogs.
- **Map Lifecycle (Duplicate, JSON Export & Cross-Server Safe JSON Import)**:
  - `POST /weathermap/api/maps/{map}/duplicate` enforcing `view` + `create` policies while atomically preserving `accessRules` ACLs and `weathermap_map_references`.
  - `GET /weathermap/api/maps/{map}/export` downloading portable `.weathermap.json` backups with `LibreNmsBridge::timezone()` timestamps and `X-Content-Type-Options: nosniff`.
  - `POST /weathermap/api/maps/import-json` validating envelopes and bare documents through `DocumentValidator` and batch-sanitizing missing or non-positive cross-server asset IDs (with `builtin: router` fallback and explicit `warnings[]`).
  - Wired into Maps Index (`page.blade.php`), Editor toolbar (`Import`, `Export JSON`, `Duplicate`), and dual-tab `ImportModal.vue` (**Classic `.conf`** | **Backup `.json`**).
- **Submap Drill-Down Picker & LibreNMS Integration**:
  - **Link to Submap (Drill-Down)** selector on Editor Node and Static Label inspectors synced with `/weathermap/maps/{id}` (including synthetic fallback options for unavailable/current map IDs) and `"Click to open submap →"` Viewer tooltips.
  - Native LibreNMS **`DeviceOverviewHook`** (`BadRush\Weathermap\Hooks\DeviceOverview`) surfacing a **Weathermaps** panel on Device Overview pages for devices referenced via nodes or ports, strictly filtered by `WeathermapMapPolicy::view()` with null-safe DI and zero output when empty.
  - 1-click **Embed** modal in Viewer toolbar displaying exact LibreNMS Dashboard **External Images** widget fields (`Widget Title`, `Image URL`, `Target URL`) with plain-HTTP & top-layer `<dialog>`-safe clipboard copy.
- **24/7 Kiosk Anti-Blank Resilience & Selective Playlists**:
  - Per-map scene cache, `AbortController` + monotonic `loadSeq` race guards, capped exponential backoff (`5s → 10s → 20s → 30s`), automatic multi-map skip past 403/404 or failing maps, `online` / `visibilitychange` recovery, HTTP 200 non-JSON / proxy HTML defense, and synchronized HUD map titles.
  - Selective **Kiosk Playlist** builder dialog on `/weathermap` (available to all read-only viewers) and inline **Playlist** drawer inside Kiosk HUD (map toggle, `↑`/`↓` reorder, `5–600s` rotation interval, and `history.replaceState` bookmarkable URL sync), plus strict `?maps=...` playlist isolation and deduplicated ordering in `MapController::kiosk()`.

### Security
- Hardened `SceneSvg.vue` `openUrl()` via `isSafeNavigateUrl()` to reject protocol-relative `//` URLs alongside `javascript:` URLs.
- Hardened `DocumentValidator::validate()` to reject non-object `canvas` payloads and `apiImportJson` to reject empty/list document wrappers.

## [1.1.0] - 2026-11-30

### Added
- **Live LibreNMS Device Health & Rich Node Tooltips**:
  - Single-query batch `LibreNmsDeviceRepository` (`WHERE device_id IN (...)`) safely decoding LibreNMS packed binary (`varbinary(16)` via `inet_ntop`) and printable string IPv4/IPv6 addresses while distinguishing `UP`, `DOWN`, `DISABLED`, and `IGNORED` states.
  - Full SVG Viewer, Kiosk, and GD PNG visual parity: live green `UP` dot on device-bound nodes, crimson box + `DOWN` badge for shape nodes, red alert halo + `DOWN` corner badge preserving custom/built-in icons on icon nodes, and muted `DISABLED` badge without false alarms.
  - Rich node hover tooltips in Viewer displaying live status (`status_reason`), `Hostname`, `IP`, `OS`, and formatted `Uptime`.
- **Multi-Port LAG Partial-Down (`M/N UP`) & Active Capacity Math**:
  - `TargetResolver` tracks non-negated physical bundle members (`memberUp`/`memberTotal`/`isPartialDown`) and automatically calculates `ifSpeed` utilization against surviving active `UP` capacity (falling back to configured capacity if active speeds are `0`).
  - Amber `M/N UP` degraded badge rendered identically in SVG and GD PNG opposite LACP `×N` tags, plus `DEGRADED LAG` banner and per-member breakdown inside Viewer link tooltips (with dynamic viewport clamping and 8-row overflow summary).
- **Automatic LLDP/CDP Neighbor Port Detection**:
  - Permission-filtered `GET /weathermap/api/lookup/neighbors` endpoint querying LibreNMS's `links` table with bidirectional reciprocal deduplication and reverse-only row orientation to `device_a`.
  - Auto-binds single LLDP/CDP links on `+ Link` creation in the Editor, and renders a **Detected Neighbor Links (LLDP/CDP)** card in the Link Inspector with 1-click **Bind** and **Bind All as LACP (`N` ports)** actions.
- **Classic Node Auto-Width & Custom Topology Logos**:
  - `autoWidth` (default `true`) dynamically expands shape node boxes to fit long hostnames across `EndpointOffset`, `LabelPlacer`, Editor, SVG Viewer, and GD PNG, with automatic bandwidth-pill clearance outside wide node boxes.
  - 8 bundled `64×64` RGBA PNG topology icons (`router`, `switch-l2`, `switch-l3`, `firewall`, `server`, `cloud`, `wireless-ap`, `olt`) served via `BundleController`, reusable `storage/app/weathermap/assets/icons/` folder sync (`POST /weathermap/api/assets/sync` & dual-tab `AssetsModal`), proportional `contain` icon rendering in GD PNG, and classic customizable bottom label pill boxes.
- **True Parallel Multi-Links & LACP Bundle Visuals**:
  - Straight `===` parallel `angled` lanes, 4+ lane `22px` dogleg knees, endpoint-separated `curved` arcs, automatic parallel bandwidth-pill staggering, and 90°-orthogonal **Clone Parallel Link** for routed `L-Bend`/`Z-Bend` `VIA` links.
  - LACP / Link Aggregation visual markers (`ring`, `slash`, `double`) with optional or auto-derived `×N` member tag across Editor, Viewer SVG, and GD PNG.
- **Editor UX Improvements**:
  - New links default to `5px` width and auto-scale `bits` (`K`/`M`/`G`) bandwidth labels.
  - `Ctrl/Cmd+A` selects all nodes and free annotations together and translates nodes, both-endpoint link `VIA` points, and annotations with one shared snapped delta.
  - Interactive click, edit, drag, and canvas-bounds clamping for Map Title and Updated Timestamp directly on the Editor canvas.

## [1.0.2] - 2026-11-27

### Added
- **Project engineering rules (`AGENTS.md`)**: PHP 8.4/8.5, PHPStan Level 8, Laravel Pint, SVG/GD render parity, timestamp timezone, security and release invariants for every change.
- **Verification runbook (`.agents/skills/weathermap-dev-release/`)**: containerized PHP and frontend verification, GD PNG smoke renders, and the semantic version release checklist.
- **Architecture documentation (`docs/ARCHITECTURE.md`)**: document model, datasources, render parity pipeline, HTTP surface, console automation and verification topology.
- **Roadmap (`docs/ROADMAP.md`)**: shipped scope, upcoming 1.1–1.3 themes, out-of-scope items and standing release constraints.
- **Agent context (`.agents/CONTEXT.md`)**: operating identity, target operators and the non-negotiable render-parity core.

### Changed
- `.gitattributes` now marks `/.agents` and `/AGENTS.md` as `export-ignore` so Packagist dist archives stay lightweight.

## [1.0.1] - 2026-11-21

### Added
- **Centralized Reusable Vendor Icon Folder (`storage/app/weathermap/assets/vendors/`)**:
  - New `vendor` asset kind shared globally across all links and maps with SHA-256 deduplication and ETag caching.
  - Multi-file bulk upload, live filename search filter, and safe deletion (`DELETE /weathermap/api/assets/{asset}` returns `409 Conflict` when referenced in any map).
  - Drop-in server folder indexing via UI **Sync Folder** (`POST /weathermap/api/assets/sync-vendors`) and CLI `./lnms weathermap:sync-assets` (GD PNG sanitization, SVG rejected, idempotent).
- **Link Static Labels & Vendor Badges**:
  - Per-link static description (ISP/vendor name, CID, circuit info) with optional vendor logo, position slider, Offset X/Y, direct canvas drag, colors/font size, optional direction comments (`outComment`/`inComment`), and vendor header inside Viewer hover tooltips.
- **Free-Floating Static Labels (`+ Text` / `annotations[]`)**:
  - Multi-line text boxes (`card` or `plain` style), left/center/right alignment, font size & colors, optional vendor logo (`left` or `top`), optional safe click `infoUrl`, drag with grid snap, and undo/redo support.
  - Full visual parity across SVG Viewer, Kiosk, Editor preview, and server-side GD PNG output.

### Fixed
- **Map Timestamp Timezone (WIB)**: Fixed `SceneBuilder` rendering UTC (`GMT+0000`) timestamps regardless of system timezone due to PHP `new DateTimeImmutable('@' . $now)`. Timestamps now default to `Asia/Jakarta` (`WIB`) across SVG Viewer, Kiosk, and GD PNG renders, and can be customized via Plugin Settings (`/plugin/settings/weathermapV2`) or `WEATHERMAP_TIMEZONE`.
- **Viewer Blank Map on Initial Load & After Clicking Fit**: Added intrinsic SVG `width`/`height` attributes, CSS aspect-ratio fallback, `ResizeObserver`-based `fitZoom` viewport calculation, `margin: auto` safe zoom scrolling (no left-edge clipping or `max-width` squashing), live zoom percentage indicator, and explicit `fitMode="kiosk"` for Kiosk view.
- **CI Style Check**: Fixed import ordering in `LookupController.php` for Laravel Pint.

## [1.0.0] - 2026-11-20

### Added
- **LibreNMS Plugin v2 Package** (`badrush/weathermap-v2`, registered as `weathermapV2`) compatible with LibreNMS 26.x+ (Laravel 12/13, PHP `^8.4` / `8.5`).
- **Hooks & Integration**: `MenuEntryHook`, `SinglePageHook`, `SettingsHook`, automatic Laravel Scheduler registration (`weathermap:render` every 5 minutes), and built-in `dist/` + DejaVu font serving without `vendor:publish`.
- **Drag & Drop Vue 3 + SVG Editor**:
  - Click-to-route multi-VIA link drawing (`angled` default, switchable to `curved` Catmull-Rom splines).
  - Segment midpoint `+` insert handles, segment-aware double-click insertion, numbered VIA waypoints, single-waypoint `Delete`/`Backspace`, orthogonal `Align 90°` snap with cyan alignment guides, and **L-Bend** / **Z-Bend** presets.
  - Constant-thickness miter-join corner geometry with bevel fallback on acute hairpins and corner-safe arrowheads (verified pixel-identical between PHP and TypeScript).
  - Zoom/pan, snap-to-grid, marquee multi-select + group drag, undo/redo history stack, optimistic-lock revision conflict detection, Scale & Legend editor, GD-sanitized raster image uploads (SVG blocked), searchable permission-filtered Device & Port pickers, and per-map ACL manager.
- **Hybrid Live Viewer, NOC Kiosk & GD PNG Renderer**:
  - Live auto-refresh SVG viewer with hover tooltips + LibreNMS `graph.php` 24h mini graph and click-through links.
  - Fullscreen NOC Kiosk mode (`/weathermap/kiosk?maps=...&rotate=...`) with multi-map rotation.
  - PHP 8.4/8.5-clean `GdRenderer` (`\GdImage`, explicit `(int) round()` casts, FreeType support, atomic PNG/thumbnail storage outside webroot).
- **Datasources**: LibreNMS Port DB (`ifInOctets_rate`/`ifOutOctets_rate`, `ifSpeed` + manual override), `rrdcached`-aware RRD (`Symfony\Process` + `rrd_dir` path jail), Static values, and multi-term LAG/math aggregation.
- **Classic `.conf` Importer**: UI modal and `./lnms weathermap:import` CLI command with structured `ImportReport`.
- **Quality & Dev Infrastructure**: PHPUnit 13 unit/feature/golden-PNG tests, PHPStan Level 8, Laravel Pint, Vitest PHP/TS parity suite, Playwright E2E spec, Docker Compose LibreNMS 26.x lab, and GitHub Actions CI/Release workflows.
