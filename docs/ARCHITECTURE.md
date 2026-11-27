# Architecture — weathermapV2

Technical map of the `badrush/weathermap-v2` package: how a map goes from stored
document to rendered pixels, and which invariants hold that pipeline together.

Read `/AGENTS.md` first — it states the rules. This document explains the *why*
and the *where*, so a change can be placed correctly.

---

## 1. Deployment model

```
LibreNMS 26.x+ (Laravel 12/13, PHP 8.4/8.5)
└── vendor/badrush/weathermap-v2        installed via ./lnms plugin:add
    ├── WeathermapServiceProvider       registers hooks, gate, scheduler, singletons
    ├── routes/web.php                  /weathermap/* (web + auth + policy)
    ├── database/migrations             weathermap_* tables
    ├── dist/                           pre-built Vue bundles (served, never published)
    └── resources/fonts/                DejaVu TTF for GD/FreeType
```

There are **no core LibreNMS file edits** and no `vendor:publish` step. The
provider hooks into plugin interfaces:

- `src/Hooks/MenuEntry.php` — navigation entry (MenuEntryHook)
- `src/Hooks/SinglePage.php` — plugin page (SinglePageHook)
- `src/Hooks/Settings.php` — `/plugin/settings/weathermapV2` (SettingsHook)

`src/Support/LibreNmsBridge.php` is the **only** boundary through which the
package reads LibreNMS state (config, `rrd_dir`, `rrdtool`, `rrdcached`,
timezone, plugin settings, user roles/permissions). Do not call
`config()`/`LibreNMS\*` helpers directly from feature code — go through the
bridge so behaviour stays testable under Testbench.

## 2. Document model (source of truth)

A map is a persisted JSON document, not a `.conf` file.

`src/Document/` defines the typed schema and validation:

| Type | Responsibility |
| --- | --- |
| `MapDocument`, `MapSettings`, `CanvasConfig` | map root, settings, canvas size/grid |
| `NodeDef`, `LinkDef`, `LinkEndpoint`, `ViaPoint` | topology primitives incl. multi-VIA routing |
| `AnnotationDef`, `LegendDef`, `ScaleDef`, `ScaleStop`, `CapacityDef` | static labels, legends, utilisation scales, capacity |
| `TargetExpr`, `TargetTerm`, `TargetResolver` (Data) | multi-term LAG/math datasource expressions |
| `DocumentValidator`, `SchemaMigrator` | validation and forward-migration of stored documents |

Documents are stored by `src/Models/WeathermapMap.php` with revisions
(optimistic locking). Per-map access control is `WeathermapMapAccess.php` +
`src/Policies/WeathermapMapPolicy.php`.

**Rule:** any new visible feature is a document field first. It must be
serialisable, validated, migratable and rendered by all surfaces.

## 3. Datasources

`src/Data/` resolves link metrics:

- `PortDbSource` + `LibreNmsPortRepository` — `ports.ifInOctets_rate` /
  `ifOutOctets_rate`, `ifSpeed`, down/stale detection.
- `RrdSource` — `rrdtool` via `Symfony\Process` with array arguments,
  `rrdcached` awareness, and a strict `rrd_dir` path jail.
- `StaticSource` — fixed values for documentation maps.
- `TargetResolver` + `TargetTerm` — aggregation of multiple ports (LAGs), scale
  factors, negation, direction swap.
- `BandwidthFormatter`, `DataReading`, `PortSnapshot` — normalisation and
  formatting shared by every renderer.

Unavailable, stale or errored readings must reach the renderer as an explicit
state. Never silently substitute zero.

## 4. Render pipeline (the parity core)

```
MapDocument (DB, revisioned)
        │
        ▼
src/Render/SceneBuilder.php          single scene transformer
        │  produces src/Render/Scene.php
        ├──────────────► src/Render/GdRenderer.php      → PNG + thumbnail (GD/FreeType)
        └──────────────► JSON scene API
                              │
                              ├─► resources/js/components/SceneSvg.vue   (viewer/kiosk/editor)
                              └─► resources/js/editor/EditorApp.vue      (authoring canvas)
```

**Parity is enforced as follows:**

1. `SceneBuilder` is the single place where document → geometry/labels happens.
   Renderers only paint; they do not compute layout independently.
2. Geometry math has a mirrored implementation: `src/Geometry/`
   (`LinkPathBuilder`, `CatmullRom`, `ArrowBuilder`, `EndpointOffset`,
   `LabelPlacer`, `ScaleResolver`) in PHP and `resources/js/shared/geometry.ts`
   / `layout.ts` in TypeScript.
3. Parity is *tested*, not assumed:
   - `tests/Unit/GeometryParityTest.php` + `tests/fixtures/geometry/cases.json`
     compare PHP and TS geometry output for the same fixtures.
   - `tests/js/geometry.test.ts`, `viewer.test.ts`, `history.test.ts` cover the
     client side.
   - `tests/Unit/GdRendererGoldenTest.php` pins GD PNG output.
4. Adding a case to `tests/fixtures/geometry/cases.json` is the expected way to
   prove a rendering change is consistent.

### Timezone invariant

Every timestamp goes through `LibreNmsBridge::timezone()` (default
`Asia/Jakarta` / `WIB`, overridable via plugin settings or
`WEATHERMAP_TIMEZONE`). `new DateTimeImmutable('@'.$ts)` is UTC-only — always
call `->setTimezone(...)` afterwards. See `AGENTS.md`.

## 5. HTTP surface

`src/Http/Controllers/` (all under `web` + `auth` + policy):

- `MapController` — index, show, edit, CRUD API, ACL updates
- `SceneController` — scene JSON (throttled)
- `ImageController` — PNG and thumbnail, served only after per-map authorization
- `AssetController` — raster asset upload/list/delete, vendor folder sync
  (`409 Conflict` when an asset is still referenced)
- `LookupController` — device/port/subject pickers (throttled)
- `ImportController` — legacy `.conf` upload
- `BundleController` — serves `dist/` and fonts from the package

Assets are stored by `src/Services/AssetStorageService.php` under
`storage/app/weathermap/` outside the webroot. Rendering output goes through
`MapRendererService.php`. **SVG uploads are rejected**; rasters are re-encoded
and dimension-capped through GD.

## 6. Console / automation

- `weathermap:render` — scheduled every 5 minutes via
  `WeathermapServiceProvider` (PNG + thumbnails, atomic writes).
- `weathermap:import <file>` — legacy `.conf` importer with `ImportReport`.
- `weathermap:sync-assets` — indexes the vendor asset folder, GD-sanitised and
  idempotent.

## 7. Frontend

- `resources/js/editor/` — authoring app (undo/redo via `history.ts`,
  `PropertyPanel`, `AccessModal`, `AssetsModal`, `ImportModal`,
  `ScaleLegendModal`).
- `resources/js/viewer/`, `resources/js/kiosk/` — read surfaces.
- `resources/js/shared/` — `api.ts`, `geometry.ts`, `layout.ts`, `types.ts`,
  `theme.css`: the client half of the parity contract.
- `vite.config.ts` emits `dist/{viewer,kiosk,editor}.js` and `dist/chunks/`.
  `dist/` is committed and `.github/workflows/release.yml` fails the release if
  `git diff --exit-code dist/` is non-empty.

## 8. Verification topology

| Layer | How |
| --- | --- |
| PHP unit/feature | `weathermap-php:8.4` container, `composer test` |
| Static analysis | `composer analyse` (PHPStan L8), `composer lint` (Pint) |
| Frontend type/test/build | `node:22-alpine`, `npm run typecheck`, `npm run test`, `npm run build` |
| End-to-end | `docker/compose.yaml` lab (`librenms`, `db`, `redis`, `rrdcached`) + `docker/bootstrap-dev.sh`; Playwright in `e2e/` |

See `.agents/skills/weathermap-dev-release/SKILL.md` for exact commands.
