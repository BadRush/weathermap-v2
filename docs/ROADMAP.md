# Roadmap — weathermapV2

Current released version: **1.0.2** (see `CHANGELOG.md`).
This roadmap is a direction document, not a commitment schedule.

---

## Shipped

- **1.0.0** — LibreNMS Plugin v2 package, Vue 3 + SVG editor with multi-VIA
  routing, live viewer, NOC kiosk, GD PNG renderer, Port DB / RRD / static
  datasources, legacy `.conf` importer.
- **1.0.1** — Centralised vendor icon library, link static labels and vendor
  badges, free-floating annotations, WIB timestamp fix, viewer fit/zoom fix.
- **1.0.2** — Repository agent rules, Docker verification runbook, project
  architecture and roadmap documentation.

## Next

### 1.1 — Operational completeness

- **Lab verification sign-off**: run the full `docker/compose.yaml` LibreNMS lab
  flow (`bootstrap-dev.sh` → plugin install → create map → PNG render) and
  record the result, so end-to-end behaviour is evidence-backed rather than
  inferred from Testbench.
- **Kiosk reliability**: supervised long-run rotation soak test, recovery from a
  scene fetch failure without a blank wall display.
- **Datasource transparency**: surface per-link source and collection age in the
  editor so operators can distinguish stale from down.

### 1.2 — Scale

- Large-map performance budget (500+ nodes / 1000+ links): scene endpoint
  latency, client paint time, and PNG render duration measured and bounded.
- Server-side PNG render queueing so a slow map cannot delay the scheduled batch.

### 1.3 — Migration & interoperability

- Broaden `.conf` importer coverage and report fidelity for legacy 0.97/0.98
  constructs.
- Optional JSON export/import of documents for backup and cross-instance
  movement.

## Explicitly out of scope

- SVG asset uploads (raster-only stays a security invariant).
- Reintroducing a file-based `.conf` as a source of truth.
- Per-renderer layout logic — layout belongs to `SceneBuilder` only.

## Standing constraints for every release

1. Render parity across viewer SVG, editor canvas and GD PNG.
2. PHPStan L8 clean, Pint clean, PHPUnit and Vitest green.
3. `dist/` rebuilt and committed when `resources/js/` changed.
4. Version bumped in `package.json`, `package-lock.json` (root and
   `packages[""].version`) and `CHANGELOG.md` together.
