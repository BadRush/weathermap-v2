---
name: weathermap-dev-release
description: >-
  Run local Docker-based PHP 8.4 and Node 22 verification suites, GD PNG visual
  smoke renders, and semantic version releases for badrush/weathermap-v2. Use
  this skill when testing, building frontend assets, troubleshooting local
  autoload/test runs, or cutting a new vX.Y.Z release tag.
---

# Weathermap v2 Verification & Release Runbook

Use the host Docker images (`weathermap-php:8.4` and `node:22-alpine`) so local checks match CI without mutating host file ownership.

## 1. PHP Verification (`weathermap-php:8.4`)

Run commands with non-root UID/GID mapping and `HOME=/tmp`:

```bash
docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
  composer lint

docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
  composer analyse

docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
  composer test

docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
  composer validate --no-check-lock --strict
```

- **Stale PSR-4 Autoload Recovery**: If PHPUnit reports `Class "BadRush\Weathermap\Tests\TestCase" not found`, regenerate autoload files first:
  ```bash
  docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
    -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
    composer dump-autoload
  ```
- **Workflow YAML Validation**: Validate `.github/workflows/*.yml` using Symfony YAML inside `weathermap-php:8.4` if host Python lacks PyYAML:
  ```bash
  docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
    -v "$PWD:/workspace" -w /workspace weathermap-php:8.4 \
    php -r 'require "vendor/autoload.php"; foreach (glob(".github/workflows/*.yml") as $f) { Symfony\Component\Yaml\Yaml::parseFile($f); echo "OK: $f\n"; }'
  ```

## 2. Frontend Verification & Build (`node:22-alpine`)

```bash
docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace node:22-alpine \
  npm run typecheck

docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace node:22-alpine \
  npm run test

docker run --rm --security-opt label=disable -u 1001:100 -e HOME=/tmp \
  -v "$PWD:/workspace" -w /workspace node:22-alpine \
  npm run build
```

## 3. Visual GD PNG Smoke Check (When Touching Rendering)

When modifying `SceneBuilder`, `GdPngRenderer`, vendor badges, link labels, annotations, or timestamps, render a sample PNG via `GdPngRenderer` in `weathermap-php:8.4` and inspect the output image visually to verify layout, contrast, vendor icons, and `WIB` timestamp formatting.

## 4. Release Checklist (`vX.Y.Z`)

1. Bump version in `package.json` AND `package-lock.json` (both root `version` and `packages[""].version`).
2. Add a dated `## [X.Y.Z] - YYYY-MM-DD` section to `CHANGELOG.md`.
3. Rebuild `dist/` via `npm run build` and verify `git status` shows clean expected changes.
4. Run all PHP and Frontend verification commands above (zero errors).
5. Commit changes to `main`, create annotated or lightweight tag `vX.Y.Z`, and push both `main` and `vX.Y.Z`.
6. Verify GitHub Actions **CI** and **Release** runs pass (`gh run list --limit 5`).
