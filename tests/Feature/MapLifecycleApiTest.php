<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Feature;

use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Models\WeathermapAsset;
use BadRush\Weathermap\Models\WeathermapMap;
use BadRush\Weathermap\Models\WeathermapMapAccess;
use BadRush\Weathermap\Support\LibreNmsBridge;
use BadRush\Weathermap\Tests\TestCase;

final class MapLifecycleApiTest extends TestCase
{
    public function test_duplicate_map_enforces_view_and_create_policies_and_preserves_acls_and_references(): void
    {
        $admin = $this->makeUser('Admin', ['admin']);
        $editorAllowed = $this->makeUser('EditorAllowed', ['noc'], [LibreNmsBridge::EDIT_PERMISSION]);
        $viewerBlocked = $this->makeUser('ViewerBlocked', ['sales']);
        $viewerOnly = $this->makeUser('ViewerOnly', ['noc']);

        $doc = MapDocument::empty('Core Jakarta')->toArray();
        $doc['nodes'] = [
            ['id' => 'n1', 'label' => 'RTR-1', 'x' => 120, 'y' => 120, 'deviceId' => 42],
        ];

        $map = WeathermapMap::query()->create([
            'name' => 'Core Jakarta',
            'slug' => 'core-jakarta',
            'document' => $doc,
            'schema_version' => 1,
            'revision' => 5,
            'png_enabled' => false,
        ]);
        $map->syncReferences($map->toDocument());
        WeathermapMapAccess::query()->create([
            'map_id' => $map->id,
            'subject_type' => 'role',
            'subject_id' => 'noc',
        ]);

        // Unauthenticated -> 401
        $this->postJson("/weathermap/api/maps/{$map->id}/duplicate")->assertStatus(401);
        // Viewers without edit permission -> 403
        $this->actingAs($viewerOnly)->postJson("/weathermap/api/maps/{$map->id}/duplicate")->assertStatus(403);
        $this->actingAs($viewerBlocked)->postJson("/weathermap/api/maps/{$map->id}/duplicate")->assertStatus(403);

        // Editor with view + edit access -> 201 with ACLs & references preserved
        $res = $this->actingAs($editorAllowed)
            ->postJson("/weathermap/api/maps/{$map->id}/duplicate")
            ->assertStatus(201)
            ->json();

        $this->assertSame('Core Jakarta (Copy)', $res['map']['name']);
        $this->assertSame('core-jakarta-copy', $res['map']['slug']);
        $this->assertSame(1, $res['map']['revision']);
        $this->assertFalse($res['map']['png_enabled']);
        $this->assertSame("/weathermap/maps/{$res['map']['id']}/edit", $res['editUrl']);
        $this->assertSame([['subject_type' => 'role', 'subject_id' => 'noc']], $res['map']['accessRules']);

        $copy = WeathermapMap::query()->with(['accessRules', 'references'])->findOrFail($res['map']['id']);
        $this->assertCount(1, $copy->accessRules);
        $this->assertCount(1, $copy->references);
        $this->assertSame(42, $copy->references->first()?->device_id);

        // Restricted clone preserves ACL: viewerOnly (noc) can view, viewerBlocked (sales) remains 403
        $this->actingAs($viewerOnly)->getJson("/weathermap/api/maps/{$copy->id}")->assertOk();
        $this->actingAs($viewerBlocked)->getJson("/weathermap/api/maps/{$copy->id}")->assertStatus(403);

        // Second duplicate produces unique slug
        $res2 = $this->actingAs($admin)
            ->postJson("/weathermap/api/maps/{$map->id}/duplicate")
            ->assertStatus(201)
            ->json();
        $this->assertSame('core-jakarta-copy-2', $res2['map']['slug']);
    }

    public function test_export_map_returns_portable_json_with_wib_timestamp_and_enforces_view_policy(): void
    {
        $viewerAllowed = $this->makeUser('ViewerAllowed', ['noc']);
        $viewerBlocked = $this->makeUser('ViewerBlocked', ['guest']);

        $map = WeathermapMap::query()->create([
            'name' => 'Backbone East',
            'slug' => 'backbone-east',
            'document' => MapDocument::empty('Backbone East')->toArray(),
            'schema_version' => 1,
            'revision' => 2,
            'png_enabled' => true,
        ]);
        WeathermapMapAccess::query()->create([
            'map_id' => $map->id,
            'subject_type' => 'role',
            'subject_id' => 'noc',
        ]);

        $this->actingAs($viewerBlocked)->get("/weathermap/api/maps/{$map->id}/export")->assertStatus(403);

        $response = $this->actingAs($viewerAllowed)->get("/weathermap/api/maps/{$map->id}/export");
        $response->assertOk();
        $response->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('backbone-east.weathermap.json', (string) $response->headers->get('Content-Disposition'));

        /** @var array<string, mixed> $payload */
        $payload = json_decode((string) $response->getContent(), true);
        $this->assertSame('weathermap-v2-export', $payload['format']);
        $this->assertSame(1, $payload['schemaVersion']);
        $this->assertSame('Backbone East', $payload['name']);
        $this->assertTrue($payload['pngEnabled']);
        $this->assertStringEndsWith('+07:00', (string) $payload['exportedAt']);
        $this->assertIsArray($payload['document']);
    }

    public function test_import_json_validates_payload_and_sanitizes_missing_cross_server_asset_ids(): void
    {
        $editor = $this->makeUser('Editor', ['user'], [LibreNmsBridge::EDIT_PERMISSION]);
        $viewer = $this->makeUser('Viewer', ['user']);

        $this->actingAs($viewer)->postJson('/weathermap/api/maps/import-json', ['content' => '{}'])->assertStatus(403);

        // Malformed JSON -> 422
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => '{invalid-json'])
            ->assertStatus(422);

        // Non-object / empty document envelopes and non-object canvas -> 422
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => '{"document":[]}'])
            ->assertStatus(422);
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => '{"document":["str"]}'])
            ->assertStatus(422);
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => '{"canvas":"not-an-object"}'])
            ->assertStatus(422);

        // Unsafe javascript: URL -> 422
        $badDoc = MapDocument::empty('Bad Map')->toArray();
        $badDoc['nodes'] = [
            ['id' => 'n1', 'label' => 'XSS', 'x' => 100, 'y' => 100, 'infoUrl' => 'javascript:alert(1)'],
        ];
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => json_encode($badDoc)])
            ->assertStatus(422);

        // Create 1 existing asset on this server
        $existingAsset = WeathermapAsset::query()->create([
            'kind' => 'vendor',
            'original_name' => 'telkom.png',
            'mime' => 'image/png',
            'path' => 'assets/vendors/telkom.png',
            'sha256' => str_repeat('a', 64),
            'size' => 123,
        ]);

        // Export envelope containing 1 valid asset + 4 missing cross-server asset IDs
        $doc = MapDocument::empty('Cross-Server Backup')->toArray();
        $doc['canvas']['backgroundAssetId'] = 9991;
        $doc['nodes'] = [
            [
                'id' => 'n-valid',
                'label' => 'Valid-Icon',
                'x' => 120,
                'y' => 120,
                'iconType' => 'asset',
                'iconAssetId' => $existingAsset->id,
                'deviceId' => 11,
            ],
            [
                'id' => 'n-missing',
                'label' => 'Missing-Icon',
                'x' => 320,
                'y' => 120,
                'iconType' => 'asset',
                'iconAssetId' => 9992,
            ],
        ];
        $doc['links'] = [
            [
                'id' => 'l1',
                'a' => ['nodeId' => 'n-valid', 'offset' => 'C'],
                'b' => ['nodeId' => 'n-missing', 'offset' => 'C'],
                'vendorIconAssetId' => 9993,
            ],
        ];
        $doc['annotations'] = [
            [
                'id' => 'a1',
                'text' => 'Note',
                'x' => 80,
                'y' => 240,
                'iconAssetId' => 9994,
            ],
        ];

        $envelope = [
            'format' => 'weathermap-v2-export',
            'schemaVersion' => 1,
            'name' => 'Imported Regional Map',
            'pngEnabled' => false,
            'document' => $doc,
        ];

        $res = $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', [
                'content' => json_encode($envelope),
            ])
            ->assertStatus(201)
            ->json();

        $this->assertSame('Imported Regional Map', $res['map']['name']);
        $this->assertSame(2, $res['summary']['nodesImported']);
        $this->assertSame(1, $res['summary']['linksImported']);
        $this->assertSame(1, $res['summary']['annotationsImported']);
        $this->assertCount(4, $res['warnings']);

        $imported = WeathermapMap::query()->with('references')->findOrFail($res['map']['id']);
        $this->assertFalse($imported->png_enabled);
        $importedDoc = $imported->toDocument();
        $this->assertNull($importedDoc->canvas->backgroundAssetId);
        $this->assertSame($existingAsset->id, $importedDoc->nodes[0]->iconAssetId);
        $this->assertSame('asset', $importedDoc->nodes[0]->iconType);
        $this->assertNull($importedDoc->nodes[1]->iconAssetId);
        $this->assertSame('builtin', $importedDoc->nodes[1]->iconType);
        $this->assertSame('router', $importedDoc->nodes[1]->builtinIcon);
        $this->assertNull($importedDoc->links[0]->vendorIconAssetId);
        $this->assertNull($importedDoc->annotations[0]->iconAssetId);
        $this->assertCount(1, $imported->references);

        // Bare MapDocument JSON (without export envelope) also imports cleanly
        $bare = MapDocument::empty('Bare Backup Map')->toArray();
        $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', [
                'name' => 'Override Name',
                'content' => json_encode($bare),
            ])
            ->assertStatus(201)
            ->assertJsonPath('map.name', 'Override Name');

        // Zero / negative cross-server asset IDs are also cleared safely with warnings
        $negDoc = MapDocument::empty('Negative Asset Map')->toArray();
        $negDoc['canvas']['backgroundAssetId'] = -1;
        $negDoc['nodes'] = [
            [
                'id' => 'n-zero',
                'label' => 'Zero-Icon',
                'x' => 120,
                'y' => 120,
                'iconType' => 'asset',
                'iconAssetId' => 0,
            ],
        ];
        $negRes = $this->actingAs($editor)
            ->postJson('/weathermap/api/maps/import-json', ['content' => json_encode($negDoc)])
            ->assertStatus(201)
            ->json();
        $this->assertCount(2, $negRes['warnings']);
        $negImportedDoc = WeathermapMap::query()->findOrFail($negRes['map']['id'])->toDocument();
        $this->assertNull($negImportedDoc->canvas->backgroundAssetId);
        $this->assertNull($negImportedDoc->nodes[0]->iconAssetId);
        $this->assertSame('builtin', $negImportedDoc->nodes[0]->iconType);
        $this->assertSame('router', $negImportedDoc->nodes[0]->builtinIcon);
    }

    public function test_maps_index_renders_lifecycle_actions_per_role(): void
    {
        $editor = $this->makeUser('Editor', ['user'], [LibreNmsBridge::EDIT_PERMISSION]);
        $viewer = $this->makeUser('Viewer', ['user']);

        $map = WeathermapMap::query()->create([
            'name' => 'Metro Ring',
            'slug' => 'metro-ring',
            'document' => MapDocument::empty('Metro Ring')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        WeathermapMapAccess::query()->create([
            'map_id' => $map->id,
            'subject_type' => 'role',
            'subject_id' => 'user',
        ]);

        // Editor sees Export link, Duplicate action, and dual-mode (.conf / .json) quick-import dialog
        $editorHtml = $this->actingAs($editor)
            ->get('/weathermap')
            ->assertOk()
            ->getContent();
        $this->assertStringContainsString("/weathermap/api/maps/{$map->id}/export", (string) $editorHtml);
        $this->assertStringContainsString("data-wm-duplicate=\"{$map->id}\"", (string) $editorHtml);
        $this->assertStringContainsString('/weathermap/api/maps/import-json', (string) $editorHtml);
        $this->assertStringContainsString('.json', (string) $editorHtml);

        // Read-only viewer sees Export link, but NOT Duplicate or Quick Import dialog
        $viewerHtml = $this->actingAs($viewer)
            ->get('/weathermap')
            ->assertOk()
            ->getContent();
        $this->assertStringContainsString("/weathermap/api/maps/{$map->id}/export", (string) $viewerHtml);
        $this->assertStringNotContainsString("data-wm-duplicate=\"{$map->id}\"", (string) $viewerHtml);
        $this->assertStringNotContainsString('wm-quick-import-dialog', (string) $viewerHtml);
    }
}
