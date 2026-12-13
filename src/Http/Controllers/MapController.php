<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Http\Controllers;

use BadRush\Weathermap\Document\DocumentValidator;
use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Document\NodeDef;
use BadRush\Weathermap\Models\WeathermapAsset;
use BadRush\Weathermap\Models\WeathermapMap;
use BadRush\Weathermap\Models\WeathermapMapAccess;
use BadRush\Weathermap\Policies\WeathermapMapPolicy;
use BadRush\Weathermap\Render\GdRenderer;
use BadRush\Weathermap\Services\MapRendererService;
use BadRush\Weathermap\Support\AssetManifest;
use BadRush\Weathermap\Support\LibreNmsBridge;
use DateTimeImmutable;
use DateTimeInterface;
use DateTimeZone;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Contracts\View\View;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Illuminate\Routing\Controller;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

final class MapController extends Controller
{
    public function __construct(
        private readonly WeathermapMapPolicy $policy,
        private readonly MapRendererService $renderer,
    ) {}

    public function index(Request $request): View
    {
        $user = $this->requireUser($request);
        LibreNmsBridge::ensureEditPermissionExists();

        /** @var Collection<int, WeathermapMap> $all */
        $all = WeathermapMap::query()->orderBy('name')->get();
        $maps = $all
            ->filter(fn (WeathermapMap $map): bool => $this->policy->view($user, $map))
            ->values();

        return view('weathermap::index', [
            'title' => __('weathermap::weathermap.title'),
            'maps' => $maps,
            'canEdit' => $this->policy->canEdit($user),
            'hasFreeType' => GdRenderer::hasFreeType(),
        ]);
    }

    public function show(Request $request, WeathermapMap $map): View
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->view($user, $map), 403);

        return view('weathermap::viewer', [
            'title' => $map->name,
            'map' => $map,
            'canEdit' => $this->policy->canEdit($user),
            'assets' => AssetManifest::entry('viewer'),
        ]);
    }

    public function edit(Request $request, WeathermapMap $map): View
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->update($user, $map), 403);

        return view('weathermap::editor', [
            'title' => __('weathermap::weathermap.editing_map', ['name' => $map->name]),
            'map' => $map,
            'assets' => AssetManifest::entry('editor'),
        ]);
    }

    public function kiosk(Request $request): View
    {
        $user = $this->requireUser($request);
        $rawIds = trim($request->string('maps')->toString());
        $requestedIds = array_values(array_unique(array_filter(
            array_map('intval', explode(',', $rawIds)),
            static fn (int $id): bool => $id > 0,
        )));

        /** @var Collection<int, WeathermapMap> $all */
        $all = WeathermapMap::query()->orderBy('name')->get();
        $visible = $all
            ->filter(fn (WeathermapMap $map): bool => $this->policy->view($user, $map))
            ->values();

        if ($rawIds === '') {
            $active = $visible;
        } else {
            $order = array_flip($requestedIds);
            $active = $visible
                ->filter(static fn (WeathermapMap $m): bool => isset($order[$m->id]))
                ->sortBy(static fn (WeathermapMap $m): int => $order[$m->id] ?? PHP_INT_MAX)
                ->values();
        }

        $serialize = static fn (WeathermapMap $m): array => [
            'id' => $m->id,
            'name' => $m->name,
            'slug' => $m->slug,
        ];

        $rotateSeconds = max(5, min(600, $request->integer('rotate', 30)));

        return view('weathermap::kiosk', [
            'title' => __('weathermap::weathermap.kiosk_title'),
            'maps' => $active->map($serialize)->all(),
            'allMaps' => $visible->map($serialize)->all(),
            'rotateSeconds' => $rotateSeconds,
            'assets' => AssetManifest::entry('kiosk'),
        ]);
    }

    public function apiIndex(Request $request): JsonResponse
    {
        $user = $this->requireUser($request);
        /** @var Collection<int, WeathermapMap> $all */
        $all = WeathermapMap::query()->orderBy('name')->get();
        $maps = $all
            ->filter(fn (WeathermapMap $map): bool => $this->policy->view($user, $map))
            ->values()
            ->map(static fn (WeathermapMap $m): array => [
                'id' => $m->id,
                'name' => $m->name,
                'slug' => $m->slug,
                'revision' => $m->revision,
                'png_enabled' => $m->png_enabled,
                'last_rendered_at' => $m->last_rendered_at?->toIso8601String(),
                'updated_at' => $m->updated_at?->toIso8601String(),
            ]);

        return response()->json(['maps' => $maps]);
    }

    public function apiStore(Request $request): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->create($user), 403);

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:160'],
            'png_enabled' => ['sometimes', 'boolean'],
            'document' => ['sometimes', 'array'],
        ]);

        $rawDoc = $validated['document'] ?? MapDocument::empty($validated['name'])->toArray();
        $errors = DocumentValidator::validate($rawDoc);
        if ($errors !== []) {
            return response()->json(['message' => 'Invalid map document.', 'errors' => $errors], 422);
        }

        $doc = MapDocument::fromArray($rawDoc);
        $userId = LibreNmsBridge::userId($user);

        $map = DB::transaction(function () use ($validated, $doc, $userId): WeathermapMap {
            $map = WeathermapMap::query()->create([
                'name' => $validated['name'],
                'slug' => $this->uniqueSlug($validated['name']),
                'document' => $doc->toArray(),
                'schema_version' => $doc->schemaVersion,
                'revision' => 1,
                'png_enabled' => (bool) ($validated['png_enabled'] ?? true),
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);
            $map->syncReferences($doc);

            return $map;
        });

        return response()->json([
            'map' => $this->serializeMapDetail($map),
        ], 201);
    }

    public function apiShow(Request $request, WeathermapMap $map): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->view($user, $map), 403);

        $map->load('accessRules');

        return response()->json([
            'map' => $this->serializeMapDetail($map),
            'canEdit' => $this->policy->update($user, $map),
        ]);
    }

    public function apiUpdate(Request $request, WeathermapMap $map): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->update($user, $map), 403);

        $validated = $request->validate([
            'name' => ['sometimes', 'string', 'min:1', 'max:160'],
            'png_enabled' => ['sometimes', 'boolean'],
            'revision' => ['required', 'integer', 'min:1'],
            'document' => ['required', 'array'],
        ]);

        if ((int) $validated['revision'] !== $map->revision) {
            return response()->json([
                'message' => __('weathermap::weathermap.revision_conflict'),
                'currentRevision' => $map->revision,
                'updatedAt' => $map->updated_at?->toIso8601String(),
            ], 409);
        }

        $errors = DocumentValidator::validate($validated['document']);
        if ($errors !== []) {
            return response()->json(['message' => 'Invalid map document.', 'errors' => $errors], 422);
        }

        $doc = MapDocument::fromArray($validated['document']);
        $userId = LibreNmsBridge::userId($user);

        DB::transaction(function () use ($map, $validated, $doc, $userId): void {
            if (isset($validated['name'])) {
                $map->name = $validated['name'];
            }
            if (isset($validated['png_enabled'])) {
                $map->png_enabled = (bool) $validated['png_enabled'];
            }
            $map->document = $doc->toArray();
            $map->schema_version = $doc->schemaVersion;
            $map->revision = $map->revision + 1;
            $map->updated_by = $userId;
            $map->save();

            $map->syncReferences($doc);
        });

        $this->renderer->invalidateSceneCache($map);

        return response()->json([
            'map' => $this->serializeMapDetail($map->fresh() ?? $map),
        ]);
    }

    public function apiDestroy(Request $request, WeathermapMap $map): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->delete($user, $map), 403);

        $this->renderer->invalidateSceneCache($map);
        $this->renderer->deleteRenderedFiles($map);
        $map->delete();

        return response()->json(['deleted' => true]);
    }

    public function apiDuplicate(Request $request, WeathermapMap $map): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->view($user, $map) && $this->policy->create($user), 403);

        $validated = $request->validate([
            'name' => ['nullable', 'string', 'min:1', 'max:160'],
        ]);

        $requestedName = isset($validated['name']) ? trim((string) $validated['name']) : '';
        $newName = $requestedName !== '' ? $requestedName : Str::limit($map->name, 150, '').' (Copy)';
        $doc = $map->toDocument();
        $userId = LibreNmsBridge::userId($user);

        $map->load('accessRules');

        $copy = DB::transaction(function () use ($map, $newName, $doc, $userId): WeathermapMap {
            $copy = WeathermapMap::query()->create([
                'name' => $newName,
                'slug' => $this->uniqueSlug($newName),
                'document' => $doc->toArray(),
                'schema_version' => $doc->schemaVersion,
                'revision' => 1,
                'png_enabled' => $map->png_enabled,
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);

            foreach ($map->accessRules as $rule) {
                WeathermapMapAccess::query()->create([
                    'map_id' => $copy->id,
                    'subject_type' => $rule->subject_type,
                    'subject_id' => $rule->subject_id,
                ]);
            }

            $copy->syncReferences($doc);

            return $copy;
        });

        $copy->load('accessRules');

        return response()->json([
            'map' => $this->serializeMapDetail($copy),
            'editUrl' => "/weathermap/maps/{$copy->id}/edit",
        ], 201);
    }

    public function apiExport(Request $request, WeathermapMap $map): Response
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->view($user, $map), 403);

        $doc = $map->toDocument();
        $tz = new DateTimeZone(LibreNmsBridge::timezone());
        $exportedAt = (new DateTimeImmutable('now', $tz))->format(DateTimeInterface::ATOM);

        $payload = [
            'format' => 'weathermap-v2-export',
            'schemaVersion' => $doc->schemaVersion,
            'exportedAt' => $exportedAt,
            'name' => $map->name,
            'pngEnabled' => $map->png_enabled,
            'document' => $doc->toArray(),
        ];

        $safeSlug = preg_replace('/[^a-zA-Z0-9._-]+/', '-', $map->slug) ?: 'weathermap';
        $json = (string) json_encode($payload, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);

        return response($json."\n", 200, [
            'Content-Type' => 'application/json; charset=utf-8',
            'Content-Disposition' => 'attachment; filename="'.$safeSlug.'.weathermap.json"',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    public function apiImportJson(Request $request): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->create($user), 403);

        $request->validate([
            'name' => ['nullable', 'string', 'max:160'],
            'content' => ['nullable', 'string', 'max:2097152'],
            'file' => ['nullable', 'file', 'max:2048'],
        ]);

        $raw = $request->input('content');
        $file = $request->file('file');
        if ($file instanceof UploadedFile) {
            $raw = file_get_contents($file->getRealPath());
        }

        if (! is_string($raw) || trim($raw) === '') {
            return response()->json(['message' => 'Please provide a .json backup file or JSON content.'], 422);
        }

        $decoded = json_decode($raw, true);
        if (! is_array($decoded)) {
            return response()->json(['message' => 'Invalid JSON syntax.'], 422);
        }

        $pngEnabled = true;
        $envelopeName = null;
        if (array_key_exists('document', $decoded)) {
            $candidate = $decoded['document'];
            if (
                ! is_array($candidate)
                || $candidate === []
                || array_is_list($candidate)
                || (! array_key_exists('canvas', $candidate) && ! array_key_exists('nodes', $candidate) && ! array_key_exists('links', $candidate))
            ) {
                return response()->json(['message' => 'JSON payload does not contain a valid weathermap document.'], 422);
            }
            /** @var array<string, mixed> $rawDoc */
            $rawDoc = $candidate;
            if (is_string($decoded['name'] ?? null) && trim($decoded['name']) !== '') {
                $envelopeName = trim($decoded['name']);
            }
            if (array_key_exists('pngEnabled', $decoded)) {
                $pngEnabled = (bool) $decoded['pngEnabled'];
            }
        } elseif (
            $decoded !== []
            && ! array_is_list($decoded)
            && (array_key_exists('canvas', $decoded) || array_key_exists('nodes', $decoded) || array_key_exists('links', $decoded))
        ) {
            /** @var array<string, mixed> $rawDoc */
            $rawDoc = $decoded;
        } else {
            return response()->json(['message' => 'JSON payload does not contain a valid weathermap document.'], 422);
        }

        $errors = DocumentValidator::validate($rawDoc);
        if ($errors !== []) {
            return response()->json(['message' => 'Invalid map document.', 'errors' => $errors], 422);
        }

        [$sanitizedRawDoc, $warnings] = $this->sanitizeImportedAssetIds($rawDoc);
        $doc = MapDocument::fromArray($sanitizedRawDoc);

        $overrideName = trim((string) ($request->input('name') ?? ''));
        $name = $overrideName !== ''
            ? $overrideName
            : ($envelopeName ?? (trim($doc->canvas->title) !== '' ? trim($doc->canvas->title) : 'Imported Weathermap'));
        $name = Str::limit($name, 160, '');

        $userId = LibreNmsBridge::userId($user);

        $map = DB::transaction(function () use ($name, $doc, $pngEnabled, $userId): WeathermapMap {
            $map = WeathermapMap::query()->create([
                'name' => $name,
                'slug' => $this->uniqueSlug($name),
                'document' => $doc->toArray(),
                'schema_version' => $doc->schemaVersion,
                'revision' => 1,
                'png_enabled' => $pngEnabled,
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);
            $map->syncReferences($doc);

            return $map;
        });

        return response()->json([
            'map' => [
                'id' => $map->id,
                'name' => $map->name,
                'slug' => $map->slug,
                'editUrl' => "/weathermap/maps/{$map->id}/edit",
            ],
            'summary' => [
                'nodesImported' => count($doc->nodes),
                'linksImported' => count($doc->links),
                'annotationsImported' => count($doc->annotations),
                'scalesImported' => count($doc->scales),
            ],
            'warnings' => $warnings,
        ], 201);
    }

    /**
     * Clear asset IDs that do not exist on the target LibreNMS instance to avoid broken image URLs on cross-server restore.
     *
     * @param  array<string, mixed>  $rawDoc
     * @return array{0: array<string, mixed>, 1: list<string>}
     */
    private function sanitizeImportedAssetIds(array $rawDoc): array
    {
        $referencedIds = [];

        $canvas = is_array($rawDoc['canvas'] ?? null) ? $rawDoc['canvas'] : [];
        if (is_numeric($canvas['backgroundAssetId'] ?? null) && (int) $canvas['backgroundAssetId'] > 0) {
            $referencedIds[(int) $canvas['backgroundAssetId']] = true;
        }

        if (is_array($rawDoc['nodes'] ?? null)) {
            foreach ($rawDoc['nodes'] as $node) {
                if (is_array($node) && is_numeric($node['iconAssetId'] ?? null) && (int) $node['iconAssetId'] > 0) {
                    $referencedIds[(int) $node['iconAssetId']] = true;
                }
            }
        }

        if (is_array($rawDoc['links'] ?? null)) {
            foreach ($rawDoc['links'] as $link) {
                if (is_array($link) && is_numeric($link['vendorIconAssetId'] ?? null) && (int) $link['vendorIconAssetId'] > 0) {
                    $referencedIds[(int) $link['vendorIconAssetId']] = true;
                }
            }
        }

        if (is_array($rawDoc['annotations'] ?? null)) {
            foreach ($rawDoc['annotations'] as $ann) {
                if (is_array($ann) && is_numeric($ann['iconAssetId'] ?? null) && (int) $ann['iconAssetId'] > 0) {
                    $referencedIds[(int) $ann['iconAssetId']] = true;
                }
            }
        }

        $existingSet = [];
        if ($referencedIds !== []) {
            /** @var list<int> $existingIds */
            $existingIds = WeathermapAsset::query()
                ->whereIn('id', array_keys($referencedIds))
                ->pluck('id')
                ->map(static fn (mixed $v): int => (int) $v)
                ->all();
            $existingSet = array_flip($existingIds);
        }
        $warnings = [];

        if (is_numeric($canvas['backgroundAssetId'] ?? null)) {
            $bgId = (int) $canvas['backgroundAssetId'];
            if ($bgId <= 0 || ! isset($existingSet[$bgId])) {
                $canvas['backgroundAssetId'] = null;
                $rawDoc['canvas'] = $canvas;
                $warnings[] = "Missing background asset #{$bgId} on this server was cleared.";
            }
        }

        if (is_array($rawDoc['nodes'] ?? null)) {
            foreach ($rawDoc['nodes'] as $idx => $node) {
                if (! is_array($node) || ! is_numeric($node['iconAssetId'] ?? null)) {
                    continue;
                }
                $aid = (int) $node['iconAssetId'];
                if ($aid <= 0 || ! isset($existingSet[$aid])) {
                    $node['iconAssetId'] = null;
                    if (($node['iconType'] ?? null) === NodeDef::ICON_ASSET) {
                        $node['iconType'] = NodeDef::ICON_BUILTIN;
                        $node['builtinIcon'] = 'router';
                    }
                    $rawDoc['nodes'][$idx] = $node;
                    $nodeLabel = is_string($node['label'] ?? null) && $node['label'] !== '' ? $node['label'] : (string) ($node['id'] ?? $idx);
                    $warnings[] = "Missing node icon asset #{$aid} on '{$nodeLabel}' was replaced with built-in router icon.";
                }
            }
        }

        if (is_array($rawDoc['links'] ?? null)) {
            foreach ($rawDoc['links'] as $idx => $link) {
                if (! is_array($link) || ! is_numeric($link['vendorIconAssetId'] ?? null)) {
                    continue;
                }
                $aid = (int) $link['vendorIconAssetId'];
                if ($aid <= 0 || ! isset($existingSet[$aid])) {
                    $link['vendorIconAssetId'] = null;
                    $rawDoc['links'][$idx] = $link;
                    $linkId = (string) ($link['id'] ?? $idx);
                    $warnings[] = "Missing link vendor icon asset #{$aid} on link '{$linkId}' was cleared.";
                }
            }
        }

        if (is_array($rawDoc['annotations'] ?? null)) {
            foreach ($rawDoc['annotations'] as $idx => $ann) {
                if (! is_array($ann) || ! is_numeric($ann['iconAssetId'] ?? null)) {
                    continue;
                }
                $aid = (int) $ann['iconAssetId'];
                if ($aid <= 0 || ! isset($existingSet[$aid])) {
                    $ann['iconAssetId'] = null;
                    $rawDoc['annotations'][$idx] = $ann;
                    $annId = (string) ($ann['id'] ?? $idx);
                    $warnings[] = "Missing annotation icon asset #{$aid} on label '{$annId}' was cleared.";
                }
            }
        }

        return [$rawDoc, $warnings];
    }

    public function apiUpdateAccess(Request $request, WeathermapMap $map): JsonResponse
    {
        $user = $this->requireUser($request);
        abort_unless($this->policy->manageAccess($user, $map), 403);

        $validated = $request->validate([
            'rules' => ['present', 'array'],
            'rules.*.subject_type' => ['required', 'in:role,user'],
            'rules.*.subject_id' => ['required', 'string', 'min:1', 'max:128'],
        ]);

        DB::transaction(function () use ($map, $validated): void {
            $map->accessRules()->delete();
            $seen = [];
            foreach ($validated['rules'] as $rule) {
                $key = $rule['subject_type'].':'.$rule['subject_id'];
                if (isset($seen[$key])) {
                    continue;
                }
                $seen[$key] = true;
                WeathermapMapAccess::query()->create([
                    'map_id' => $map->id,
                    'subject_type' => $rule['subject_type'],
                    'subject_id' => $rule['subject_id'],
                ]);
            }
        });

        $map->load('accessRules');

        return response()->json([
            'accessRules' => $map->accessRules->map(static fn (WeathermapMapAccess $r): array => [
                'subject_type' => $r->subject_type,
                'subject_id' => $r->subject_id,
            ])->values()->all(),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeMapDetail(WeathermapMap $map): array
    {
        return [
            'id' => $map->id,
            'name' => $map->name,
            'slug' => $map->slug,
            'revision' => $map->revision,
            'schema_version' => $map->schema_version,
            'png_enabled' => $map->png_enabled,
            'last_rendered_at' => $map->last_rendered_at?->toIso8601String(),
            'last_render_error' => $map->last_render_error,
            'document' => $map->toDocument()->toArray(),
            'accessRules' => $map->relationLoaded('accessRules')
                ? $map->accessRules->map(static fn (WeathermapMapAccess $r): array => [
                    'subject_type' => $r->subject_type,
                    'subject_id' => $r->subject_id,
                ])->values()->all()
                : [],
        ];
    }

    private function uniqueSlug(string $name): string
    {
        $base = Str::slug($name);
        if ($base === '') {
            $base = 'map';
        }
        $slug = $base;
        $counter = 2;
        while (WeathermapMap::query()->where('slug', $slug)->exists()) {
            $slug = "{$base}-{$counter}";
            $counter++;
        }

        return $slug;
    }

    private function requireUser(Request $request): Authenticatable
    {
        $user = $request->user();
        abort_if($user === null, 401);

        return $user;
    }
}
