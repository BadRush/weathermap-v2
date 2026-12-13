# weathermapV2 — Modern Network Weathermap Plugin for LibreNMS

[![CI](https://github.com/BadRush/weathermap-v2/actions/workflows/ci.yml/badge.svg)](https://github.com/BadRush/weathermap-v2/actions/workflows/ci.yml)
[![Packagist Version](https://img.shields.io/packagist/v/badrush/weathermap-v2.svg)](https://packagist.org/packages/badrush/weathermap-v2)
[![PHP Version](https://img.shields.io/badge/PHP-%5E8.4%20%7C%208.5-777BB4?logo=php&logoColor=white)](https://www.php.net/)
[![LibreNMS](https://img.shields.io/badge/LibreNMS-26.x%2B%20Plugin%20v2-38bdf8)](https://docs.librenms.org/Extensions/Plugin-System/)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e.svg)](./LICENSE)

**weathermapV2** (`badrush/weathermap-v2`) is a modernized **Network Weathermap** plugin built as a native **LibreNMS Plugin v2 Composer package** for **LibreNMS 26.x+** (Laravel 12/13, **PHP 8.4 / 8.5**).

It brings the visual clarity of classic [PHP Network Weathermap](http://www.network-weathermap.com/manual/pages/main.html) (two-way directional bandwidth arrows, curved Catmull-Rom & crisp miter-joined angled multi-VIA paths, customizable utilization color scales & legends, multi-target LAG aggregation, `.conf` migration) into a secure, database-backed **drag-and-drop Vue 3 + SVG editor**, **live auto-refresh viewer & NOC kiosk**, and **server-side GD PNG renderer**.

---

## Why weathermapV2?

| Capability | Legacy v1 Weathermap (`html/plugins`) | LibreNMS Built-in Custom Maps | **weathermapV2 (`badrush/weathermap-v2`)** |
|---|---|---|---|
| PHP 8.4 / 8.5 & LibreNMS 26.x | Broken / unsupported | Supported | **Native Plugin v2 (PHP ^8.4 / 8.5)** |
| Authentication & Per-Map ACL | Unauthenticated by default | Device-based | **Full auth + Spatie RBAC + per-map ACL** |
| Drag & Drop Editor | Legacy `editor.php` | vis.js network | **Vue 3 + SVG (multi-VIA, grid/90° snap, undo/redo)** |
| Angled & Curved Multi-VIA Paths | Text `.conf` only | Single midpoint | **Click-to-route multi-VIA, miter corners, L/Z presets** |
| Server-Side PNG & Thumbnails | External `map-poller.php` cron | None | **PHP GD + FreeType via Laravel Scheduler (5 min)** |
| LAG / Multi-Port Aggregation & RRD | RRD only | Single port DB | **Port DB + RRD (`rrdcached`) + Static + Math sums** |
| Classic `.conf` Migration | Native | Not supported | **Built-in UI & CLI `.conf` importer + report** |

---

## Key Features

- **Native LibreNMS Plugin v2**: Installed via `./lnms plugin:add badrush/weathermap-v2` — registers cleanly under **Overview → Plugins → WeathermapV2** (`weathermapV2`), zero core file edits, zero `vendor:publish` required.
- **Drag & Drop SVG Editor**:
  - Click-to-route multi-VIA link drawing (defaults to crisp `angled` bends with `Shift` 90° lock; switchable to `curved` Catmull-Rom splines anytime).
  - Segment midpoint `+` ghost handles, segment-aware double-click insertion, numbered VIA waypoints, `Delete` removes only the selected waypoint, orthogonal alignment guides (`Align 90°`), and quick **L-Bend** / **Z-Bend** presets.
  - Constant-thickness miter joins across 90° and arbitrary bends with bevel fallback on acute hairpins (pixel-identical between browser SVG and server PNG).
  - Zoom/pan, snap-to-grid, marquee multi-select + group drag, undo/redo (`Ctrl+Z` / `Ctrl+Shift+Z`), optimistic-lock revision conflict protection, searchable LibreNMS Device & Port pickers, Scale & Legend editor, and GD-sanitized background/icon uploads (SVG blocked).
  - **Link Static Labels & Free-Floating Annotations (`+ Text`)**: Per-link vendor/ISP badges with drag positioning & optional direction comments, multi-line floating text cards (`card`/`plain`), and a **centralized reusable vendor logo library** (`storage/app/weathermap/assets/vendors/`) with multi-file upload, live search, folder sync (`./lnms weathermap:sync-assets`), and safe delete.
- **Hybrid Live SVG Viewer, NOC Kiosk & Server PNG**:
  - Live SVG viewer with `ResizeObserver` viewport-fit scaling, smooth zoom controls (`Ctrl/Cmd+Wheel`), auto-refresh (pauses when tab is hidden), hover tooltips with vendor header + tabular metrics + LibreNMS 24h `graph.php` mini graph, configurable map timestamp timezone (defaults to `Asia/Jakarta` / `WIB`), and click-through links.
  - Bare fullscreen NOC Kiosk mode (`/weathermap/kiosk?maps=1,2&rotate=30`) with auto-rotation and keyboard shortcuts (`Space`, `←`, `→`, `F`).
  - Scheduled 5-minute GD PNG & thumbnail generation stored outside the webroot (`storage/app/weathermap/`) and served behind per-map authorization.
- **Flexible Datasources**:
  - **LibreNMS Port DB** (`ports.ifInOctets_rate` / `ifOutOctets_rate`, `ifSpeed` with per-link manual override, down & stale detection).
  - **RRDtool (`rrdcached`-aware)** via `Symfony\Component\Process\Process` with array args and strict `rrd_dir` path jail.
  - **Static** values and **multi-term aggregation** (sum multiple ports for LAGs, scale factor, negate, swap direction).
- **Classic `.conf` Importer**: Migrate existing Weathermap 0.97/0.98 configs through the Editor modal or `./lnms weathermap:import file.conf` with a transparent `ImportReport`.

---

## Installation in LibreNMS

> For full step-by-step instructions (Docker `librenms/librenms`, SELinux, `rrdcached`, Kiosk TV setup, and troubleshooting), see **[docs/INSTALLATION.md](./docs/INSTALLATION.md)**.

### Prerequisites

- **LibreNMS 26.x+** (Laravel 12/13, Plugin v2)
- **PHP `^8.4` / `8.5`** with **`php-gd` (FreeType enabled)**
- **`rrdtool`** *(optional — required only if using RRD targets)*
- *No Node.js required on your LibreNMS server* — pre-built frontend bundles (`dist/`) and DejaVu fonts are shipped inside every Composer release.

> **Important:** Always run commands as the **`librenms`** user in `/opt/librenms` and use LibreNMS's bundled **`./lnms plugin:*`** and **`./scripts/composer_wrapper.php`** instead of OS `/usr/bin/composer` or raw `composer update`.

### 1. Install from Packagist (Recommended)

```bash
sudo su - librenms
cd /opt/librenms

./lnms plugin:add badrush/weathermap-v2 '^1.0'
./lnms migrate --force
php artisan optimize:clear
```

### 2. Enable & Verify in LibreNMS

1. Log in to LibreNMS as an administrator.
2. Go to **Overview → Plugins → Plugin Admin** (`/plugin/settings`) and verify **`weathermapV2`** is enabled.
3. Open **Settings** (`/plugin/settings/weathermapV2`) to confirm there are no GD/FreeType warnings and optionally adjust timezone (defaults to `Asia/Jakarta` / `WIB`), additional editor roles, or scheduled PNG rendering.
4. Open **Overview → Plugins → WeathermapV2** (or go directly to `/weathermap`).

### 3. Upgrade & Auto-Updates

- **Manual upgrade** (pulls the latest `1.x` release from Packagist matching `^1.0`):
  ```bash
  sudo su - librenms
  cd /opt/librenms

  ./lnms plugin:sync
  ./lnms migrate --force
  php artisan optimize:clear
  ```
- **Nightly auto-updates**: Because `badrush/weathermap-v2` is installed with the caret constraint `'^1.0'` in `/opt/librenms/composer.plugins.json`, LibreNMS's nightly `daily.sh` automatically updates the plugin and runs migrations whenever auto-updates are enabled.

### 4. Alternative: Install Directly from GitHub (VCS, `daily.sh`-Safe)

If you prefer pulling directly from GitHub instead of Packagist, register the repository with **`--global`** so LibreNMS's nightly `daily.sh` (`git checkout -- composer.json composer.lock`) does not wipe it:

```bash
sudo su - librenms
cd /opt/librenms

./scripts/composer_wrapper.php config --global repositories.weathermap-v2 vcs https://github.com/BadRush/weathermap-v2
./lnms plugin:add badrush/weathermap-v2 '^1.0'
./lnms migrate --force
php artisan optimize:clear
```

### 5. Uninstall

```bash
sudo su - librenms
cd /opt/librenms

./lnms plugin:remove badrush/weathermap-v2
php artisan optimize:clear
```

---

## Permissions & Access Control

- **Editing Maps**: Users with the `admin` role, the `weathermap.edit` permission (seeded automatically when Spatie Permission is available), or any comma-separated role configured under **Plugin Settings (`/plugin/settings/weathermapV2`) → Additional Editor Roles**.
- **Viewing Maps**: Editors, users with `global-read`, and any additional roles or users granted per map via the **Access** dialog in the editor.
- **Device/Port Pickers**: Strictly filtered through LibreNMS `Device::hasAccess($user)` and `Port::hasAccess($user)`.

---

## CLI Commands

```bash
# Render all PNG-enabled maps (also scheduled automatically every 5 minutes)
./lnms weathermap:render

# Render a specific map by ID or slug
./lnms weathermap:render --map=1 --force

# Import a classic PHP Network Weathermap .conf file
./lnms weathermap:import /path/to/legacy.conf --name="Core Backbone"

# Index drop-in vendor logos copied to storage/app/weathermap/assets/vendors/
./lnms weathermap:sync-assets
```

---

## Local Development & Testing

This repository ships a full Docker Compose LibreNMS 26.x lab (`docker/compose.yaml`) and a lightweight PHP 8.4 + GD + FreeType + `rrdtool` test image (`docker/Dockerfile.php`):

```bash
# Build PHP 8.4 test image
docker build -f docker/Dockerfile.php -t weathermap-php:8.4 .

# PHP quality gates (Composer strict validate, PHPUnit, PHPStan Level 8, Laravel Pint)
docker run --rm -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
  sh -c "composer validate --strict && composer install && composer test && composer analyse && composer lint"

# Frontend quality gates (vue-tsc, Vitest PHP/TS geometry parity, Vite dist build)
docker run --rm -v "$PWD:/workspace" -w /workspace node:22-alpine \
  sh -c "npm ci && npm run typecheck && npm run test && npm run build"

# Spin up full LibreNMS 26.x Docker lab + seed demo devices/maps
docker compose -f docker/compose.yaml up -d --wait
docker exec weathermapv2-dev-librenms-1 bash /opt/librenms-weathermap-plugin/docker/bootstrap-dev.sh
```

---

## Documentation

- [Installation & Operations Guide](./docs/INSTALLATION.md)
- [Architecture](./docs/ARCHITECTURE.md)
- [Roadmap](./docs/ROADMAP.md)
- [Changelog](./CHANGELOG.md)
- [Contributing Guidelines](./CONTRIBUTING.md)
- [Security Policy](./SECURITY.md)
- [Third-Party Notices & Attributions](./THIRD_PARTY_NOTICES.md)

---

## License

Licensed under the **[MIT License](./LICENSE)** — Copyright © 2026 BadRush.
See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for attributions covering bundled DejaVu fonts and PHP Network Weathermap 0.98a inspirations.
