<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Feature;

use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Hooks\DeviceOverview;
use BadRush\Weathermap\Models\WeathermapMap;
use BadRush\Weathermap\Models\WeathermapMapAccess;
use BadRush\Weathermap\Policies\WeathermapMapPolicy;
use BadRush\Weathermap\Support\LibreNmsBridge;
use BadRush\Weathermap\Tests\TestCase;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

final class DeviceOverviewAndKioskTest extends TestCase
{
    public function test_device_overview_hook_surfaces_device_and_port_maps_with_acl_and_null_safety(): void
    {
        $editor = $this->makeUser('Editor', ['user'], [LibreNmsBridge::EDIT_PERMISSION]);
        $viewerNoc = $this->makeUser('ViewerNoc', ['noc']);
        $viewerOther = $this->makeUser('ViewerOther', ['sales']);

        // Map 1: references device 42 directly on a node, accessible to role 'noc'
        $doc1 = MapDocument::empty('Core Jakarta')->toArray();
        $doc1['nodes'] = [
            ['id' => 'n1', 'label' => 'RTR-42', 'x' => 120, 'y' => 120, 'deviceId' => 42],
        ];
        $map1 = WeathermapMap::query()->create([
            'name' => 'Core Jakarta',
            'slug' => 'core-jakarta',
            'document' => $doc1,
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $map1->syncReferences($map1->toDocument());
        WeathermapMapAccess::query()->create([
            'map_id' => $map1->id,
            'subject_type' => 'role',
            'subject_id' => 'noc',
        ]);

        // Map 2: also references device 42, restricted to role 'admin-only' (hidden from viewerNoc)
        $doc2 = MapDocument::empty('Secret Backbone')->toArray();
        $doc2['nodes'] = [
            ['id' => 'n1', 'label' => 'RTR-42', 'x' => 120, 'y' => 120, 'deviceId' => 42],
        ];
        $map2 = WeathermapMap::query()->create([
            'name' => 'Secret Backbone',
            'slug' => 'secret-backbone',
            'document' => $doc2,
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $map2->syncReferences($map2->toDocument());
        WeathermapMapAccess::query()->create([
            'map_id' => $map2->id,
            'subject_type' => 'role',
            'subject_id' => 'security',
        ]);

        // Map 3: references device 77 ONLY via port 501 on a link
        DB::table('devices')->insert(['device_id' => 77, 'hostname' => 'sw-edge-77']);
        DB::table('ports')->insert(['port_id' => 501, 'device_id' => 77, 'ifName' => 'Gi0/1']);

        $doc3 = MapDocument::empty('Access Ring 77')->toArray();
        $doc3['nodes'] = [
            ['id' => 'a', 'label' => 'A', 'x' => 100, 'y' => 100],
            ['id' => 'b', 'label' => 'B', 'x' => 300, 'y' => 100],
        ];
        $doc3['links'] = [
            [
                'id' => 'l1',
                'a' => ['nodeId' => 'a', 'offset' => 'C'],
                'b' => ['nodeId' => 'b', 'offset' => 'C'],
                'target' => ['terms' => [['source' => 'port', 'portId' => 501]]],
            ],
        ];
        $map3 = WeathermapMap::query()->create([
            'name' => 'Access Ring 77',
            'slug' => 'access-ring-77',
            'document' => $doc3,
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $map3->syncReferences($map3->toDocument());
        WeathermapMapAccess::query()->create([
            'map_id' => $map3->id,
            'subject_type' => 'role',
            'subject_id' => 'noc',
        ]);

        $hook = new DeviceOverview;
        $policy = new WeathermapMapPolicy;

        $this->assertFalse($hook->authorize(null));
        $this->assertTrue($hook->authorize($viewerNoc));

        // Eloquent Model device (tests getAttribute('device_id'), not property_exists)
        $eloquentDevice42 = new FakeOverviewDevice;
        $eloquentDevice42->forceFill(['device_id' => 42]);

        // Editor sees BOTH Map 1 and Map 2 + Edit links
        $editorHtml = $hook->handle(LibreNmsBridge::PLUGIN_NAME, [], $eloquentDevice42, $editor, $policy)->render();
        $this->assertStringContainsString('Core Jakarta', $editorHtml);
        $this->assertStringContainsString('Secret Backbone', $editorHtml);
        $this->assertStringContainsString("/weathermap/maps/{$map1->id}", $editorHtml);
        $this->assertStringContainsString("/weathermap/maps/{$map1->id}.png", $editorHtml);
        $this->assertStringContainsString("/weathermap/maps/{$map1->id}/edit", $editorHtml);

        // Viewer in 'noc' sees ONLY Map 1 (not Secret Backbone, and no /edit link)
        $nocHtml = $hook->handle(LibreNmsBridge::PLUGIN_NAME, [], $eloquentDevice42, $viewerNoc, $policy)->render();
        $this->assertStringContainsString('Core Jakarta', $nocHtml);
        $this->assertStringNotContainsString('Secret Backbone', $nocHtml);
        $this->assertStringNotContainsString("/weathermap/maps/{$map1->id}/edit", $nocHtml);

        // Unauthorized viewer sees empty output (zero panel chrome)
        $otherHtml = $hook->handle(LibreNmsBridge::PLUGIN_NAME, [], $eloquentDevice42, $viewerOther, $policy)->render();
        $this->assertSame('', trim($otherHtml));

        // Port-only device 77 surfaces Access Ring 77
        $portDevice77 = (object) ['device_id' => 77];
        $portHtml = $hook->handle(LibreNmsBridge::PLUGIN_NAME, [], $portDevice77, $viewerNoc, $policy)->render();
        $this->assertStringContainsString('Access Ring 77', $portHtml);

        // Null / invalid args never throw and return empty output
        $this->assertSame('', trim($hook->handle(LibreNmsBridge::PLUGIN_NAME, [], null, $viewerNoc, $policy)->render()));
        $this->assertSame('', trim($hook->handle(LibreNmsBridge::PLUGIN_NAME, [], $eloquentDevice42, null, $policy)->render()));
    }

    public function test_kiosk_controller_deduplicates_ordered_playlist_isolates_invalid_ids_and_exposes_all_visible_maps(): void
    {
        $viewerNoc = $this->makeUser('ViewerNoc', ['noc']);

        $m1 = WeathermapMap::query()->create([
            'name' => 'Alpha Map',
            'slug' => 'alpha-map',
            'document' => MapDocument::empty('Alpha Map')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $m2 = WeathermapMap::query()->create([
            'name' => 'Beta Map',
            'slug' => 'beta-map',
            'document' => MapDocument::empty('Beta Map')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $m3 = WeathermapMap::query()->create([
            'name' => 'Gamma Map',
            'slug' => 'gamma-map',
            'document' => MapDocument::empty('Gamma Map')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $mSecret = WeathermapMap::query()->create([
            'name' => 'Restricted Map',
            'slug' => 'restricted-map',
            'document' => MapDocument::empty('Restricted Map')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);

        foreach ([$m1, $m2, $m3] as $m) {
            WeathermapMapAccess::query()->create([
                'map_id' => $m->id,
                'subject_type' => 'role',
                'subject_id' => 'noc',
            ]);
        }
        WeathermapMapAccess::query()->create([
            'map_id' => $mSecret->id,
            'subject_type' => 'role',
            'subject_id' => 'security',
        ]);

        // Duplicate IDs ?maps=3,1,3,secret -> deduplicated order [3, 1] in data-maps; all 3 visible maps in data-all-maps
        $res = $this->actingAs($viewerNoc)
            ->get("/weathermap/kiosk?maps={$m3->id},{$m1->id},{$m3->id},{$mSecret->id}&rotate=45")
            ->assertOk();
        $html = (string) $res->getContent();
        $this->assertSame([$m3->id, $m1->id], array_column($this->extractJsonAttr($html, 'data-maps'), 'id'));
        $this->assertSame([$m1->id, $m2->id, $m3->id], array_column($this->extractJsonAttr($html, 'data-all-maps'), 'id'));
        $this->assertStringNotContainsString('Restricted Map', $html);

        // Explicit non-existent/restricted IDs ?maps=999 -> MUST isolate to empty [] (NOT fall back to all maps)
        $emptyRes = $this->actingAs($viewerNoc)
            ->get("/weathermap/kiosk?maps=999,{$mSecret->id}")
            ->assertOk();
        $emptyHtml = (string) $emptyRes->getContent();
        $this->assertSame([], $this->extractJsonAttr($emptyHtml, 'data-maps'));
        $this->assertSame([$m1->id, $m2->id, $m3->id], array_column($this->extractJsonAttr($emptyHtml, 'data-all-maps'), 'id'));
    }

    public function test_maps_index_renders_kiosk_playlist_builder_for_readonly_viewers_only_when_visible_maps_exist(): void
    {
        $viewerNoc = $this->makeUser('ViewerNoc', ['noc']);
        $viewerBlocked = $this->makeUser('ViewerBlocked', ['sales']);

        $m1 = WeathermapMap::query()->create([
            'name' => 'Jakarta Core',
            'slug' => 'jakarta-core',
            'document' => MapDocument::empty('Jakarta Core')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);
        $mSecret = WeathermapMap::query()->create([
            'name' => 'Hidden Core',
            'slug' => 'hidden-core',
            'document' => MapDocument::empty('Hidden Core')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);

        WeathermapMapAccess::query()->create([
            'map_id' => $m1->id,
            'subject_type' => 'role',
            'subject_id' => 'noc',
        ]);
        WeathermapMapAccess::query()->create([
            'map_id' => $mSecret->id,
            'subject_type' => 'role',
            'subject_id' => 'security',
        ]);

        // Read-only NOC viewer sees Kiosk Playlist button + dialog + JSON data (WITHOUT restricted map or editor import dialog)
        $nocHtml = (string) $this->actingAs($viewerNoc)->get('/weathermap')->assertOk()->getContent();
        $this->assertStringContainsString('id="wm-kiosk-playlist-btn"', $nocHtml);
        $this->assertStringContainsString('id="wm-kiosk-playlist-dialog"', $nocHtml);
        $this->assertStringContainsString('id="wm-kiosk-maps-data"', $nocHtml);
        $this->assertStringContainsString('Jakarta Core', $nocHtml);
        $this->assertStringNotContainsString('Hidden Core', $nocHtml);
        $this->assertStringNotContainsString('wm-quick-import-dialog', $nocHtml);

        // Viewer with 0 visible maps does NOT see Kiosk Playlist controls
        $emptyHtml = (string) $this->actingAs($viewerBlocked)->get('/weathermap')->assertOk()->getContent();
        $this->assertStringNotContainsString('id="wm-kiosk-playlist-btn"', $emptyHtml);
        $this->assertStringNotContainsString('id="wm-kiosk-playlist-dialog"', $emptyHtml);
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function extractJsonAttr(string $html, string $attr): array
    {
        if (preg_match('/'.preg_quote($attr, '/')."='([^']*)'/", $html, $m) !== 1) {
            $this->fail("Missing attribute {$attr} in HTML.");
        }
        $decoded = json_decode(html_entity_decode($m[1], ENT_QUOTES | ENT_HTML5), true);
        $this->assertIsArray($decoded);

        /** @var list<array<string, mixed>> $decoded */
        return $decoded;
    }
}

final class FakeOverviewDevice extends Model
{
    protected $table = 'devices';

    protected $primaryKey = 'device_id';
}
