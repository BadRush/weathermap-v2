<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Feature;

use BadRush\Weathermap\Data\RrdSource;
use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Document\MapSettings;
use BadRush\Weathermap\Document\TargetTerm;
use BadRush\Weathermap\Hooks\Settings;
use BadRush\Weathermap\Models\WeathermapMap;
use BadRush\Weathermap\Render\GdRenderer;
use BadRush\Weathermap\Render\SceneBuilder;
use BadRush\Weathermap\Services\MapRendererService;
use BadRush\Weathermap\Support\LibreNmsBridge;
use BadRush\Weathermap\Tests\TestCase;
use Illuminate\Console\Scheduling\Schedule;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

final class PollerIsolationHardeningTest extends TestCase
{
    public function test_scheduled_render_runs_in_background_staggered_with_bounded_overlap_and_honors_setting(): void
    {
        /** @var Schedule $schedule */
        $schedule = $this->app->make(Schedule::class);
        $renderEvents = array_values(array_filter(
            $schedule->events(),
            static fn ($event): bool => str_contains((string) $event->command, 'weathermap:render'),
        ));

        $this->assertCount(1, $renderEvents);
        $event = $renderEvents[0];

        $this->assertTrue($event->runInBackground, 'weathermap:render must run in background so it never blocks schedule:run / DispatchPollingWork');
        $this->assertTrue($event->withoutOverlapping);
        $this->assertSame(10, $event->expiresAt, 'withoutOverlapping mutex must expire in 10 minutes, not 24 hours');
        $this->assertTrue($event->onOneServer);
        $this->assertSame('2-59/5 * * * *', $event->expression, 'weathermap:render should be staggered away from :00/:05 poller spikes');

        // Honors png_rendering_enabled in Plugin Settings
        config(['weathermap.plugin_settings' => ['png_rendering_enabled' => '1']]);
        $this->assertTrue($event->filtersPass($this->app));
        $this->assertTrue(LibreNmsBridge::isPngRenderingEnabled());

        config(['weathermap.plugin_settings' => ['png_rendering_enabled' => '0']]);
        $this->assertFalse($event->filtersPass($this->app));
        $this->assertFalse(LibreNmsBridge::isPngRenderingEnabled());

        // Settings hook normalizes '0' -> false and Blade includes hidden value="0" before checkbox
        $settingsData = (new Settings)->handle(LibreNmsBridge::PLUGIN_NAME, ['png_rendering_enabled' => '0']);
        $this->assertFalse($settingsData['settings']['png_rendering_enabled']);

        $settingsHtml = view('weathermap::settings', [
            'settings' => $settingsData['settings'],
            'hasGd' => true,
            'hasFreeType' => true,
        ])->render();
        $this->assertStringContainsString('type="hidden" name="settings[png_rendering_enabled]" value="0"', $settingsHtml);
        $this->assertStringNotContainsString('checked', $settingsHtml);
    }

    public function test_render_command_skips_when_disabled_in_plugin_settings_unless_forced(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $map = WeathermapMap::query()->create([
            'name' => 'Backbone Schedule Test',
            'slug' => 'backbone-schedule-test',
            'document' => MapDocument::empty('Backbone Schedule Test')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);

        /** @var MapRendererService $renderer */
        $renderer = $this->app->make(MapRendererService::class);
        $pngPath = $renderer->pngPath($map);

        config(['weathermap.plugin_settings' => ['png_rendering_enabled' => '0']]);
        $this->artisan('weathermap:render')->assertSuccessful();
        $this->assertFileDoesNotExist($pngPath);
        $this->assertNull($map->fresh()?->last_rendered_at);

        // Explicit --force overrides the scheduled toggle
        $this->artisan('weathermap:render', ['--force' => true])->assertSuccessful();
        $this->assertFileExists($pngPath);
        $this->assertNotNull($map->fresh()?->last_rendered_at);
    }

    public function test_scene_builder_batch_prefetches_ports_in_single_query_and_clears_prefetch_between_renders(): void
    {
        DB::table('devices')->insert([
            'device_id' => 1,
            'hostname' => 'core-jkt-01',
            'status' => 1,
        ]);

        $now = time();
        for ($p = 1; $p <= 12; $p++) {
            DB::table('ports')->insert([
                'port_id' => $p,
                'device_id' => 1,
                'ifName' => "Te0/0/{$p}",
                'ifInOctets_rate' => 12_500_000.0, // 100 Mbps
                'ifOutOctets_rate' => 25_000_000.0, // 200 Mbps
                'ifSpeed' => 10_000_000_000.0,
                'ifOperStatus' => 'up',
                'poll_time' => $now - 30,
            ]);
        }

        $raw = MapDocument::empty('Batch Port Test')->toArray();
        $raw['nodes'] = [
            ['id' => 'n1', 'label' => 'N1', 'x' => 100, 'y' => 100, 'deviceId' => 1],
            ['id' => 'n2', 'label' => 'N2', 'x' => 400, 'y' => 100],
        ];
        $raw['links'] = [];
        for ($i = 0; $i < 6; $i++) {
            $pA = $i * 2 + 1;
            $pB = $i * 2 + 2;
            $raw['links'][] = [
                'id' => "l{$i}",
                'a' => ['nodeId' => 'n1', 'offset' => 'C'],
                'b' => ['nodeId' => 'n2', 'offset' => 'C'],
                'target' => [
                    'terms' => [
                        ['source' => 'port', 'portId' => $pA],
                        ['source' => 'port', 'portId' => $pB],
                    ],
                ],
            ];
        }
        // Also include a link referencing a deleted/missing port ID -> must NOT trigger fallback N+1 query
        $raw['links'][] = [
            'id' => 'l-missing',
            'a' => ['nodeId' => 'n1', 'offset' => 'C'],
            'b' => ['nodeId' => 'n2', 'offset' => 'C'],
            'target' => [
                'terms' => [
                    ['source' => 'port', 'portId' => 99999],
                ],
            ],
        ];
        $doc = MapDocument::fromArray($raw);

        /** @var SceneBuilder $builder */
        $builder = $this->app->make(SceneBuilder::class);

        DB::flushQueryLog();
        DB::enableQueryLog();
        $scene1 = $builder->build($doc, $now);
        $queries = DB::getQueryLog();
        DB::disableQueryLog();

        $portQueries = array_values(array_filter(
            $queries,
            static fn (array $q): bool => str_contains(strtolower((string) $q['query']), 'from "ports"')
                || str_contains(strtolower((string) $q['query']), 'from `ports`'),
        ));

        $this->assertCount(1, $portQueries, '12 port terms across 6 links must execute exactly 1 batch query against ports table');
        // Each 2-port LAG sums 100M+100M = 200Mbps in, 200M+200M = 400Mbps out
        $this->assertEqualsWithDelta(200_000_000.0, (float) $scene1->links[0]['inArrow']['bps'], 1.0);
        $this->assertEqualsWithDelta(400_000_000.0, (float) $scene1->links[0]['outArrow']['bps'], 1.0);

        // Update DB rate -> next build must observe fresh DB values (prefetch cache was cleared in finally)
        DB::table('ports')->whereIn('port_id', [1, 2])->update(['ifInOctets_rate' => 50_000_000.0]);
        $scene2 = $builder->build($doc, $now);
        $this->assertEqualsWithDelta(800_000_000.0, (float) $scene2->links[0]['inArrow']['bps'], 1.0);
    }

    public function test_rrd_source_catches_process_timeout_and_returns_empty_reading(): void
    {
        $tmpDir = sys_get_temp_dir().'/wm-rrd-timeout-'.uniqid('', true);
        mkdir($tmpDir.'/rtr1', 0750, true);
        $dummyRrd = $tmpDir.'/rtr1/slow.rrd';
        file_put_contents($dummyRrd, 'placeholder');

        $slowBin = $tmpDir.'/slow-rrdtool.sh';
        file_put_contents($slowBin, "#!/bin/sh\nsleep 3\n");
        chmod($slowBin, 0755);

        try {
            $source = new RrdSource($tmpDir, rrdtoolBin: $slowBin, timeoutSeconds: 1);
            $reading = $source->read(
                new TargetTerm(TargetTerm::SOURCE_RRD, rrdPath: 'rtr1/slow.rrd'),
                new MapSettings,
                time(),
            );

            $this->assertNull($reading->inBps);
            $this->assertNull($reading->outBps);
            $this->assertTrue($reading->isStale);
            $this->assertNotNull($reading->error);
            $this->assertStringContainsString('rrdtool fetch failed', $reading->error);
        } finally {
            @unlink($slowBin);
            @unlink($dummyRrd);
            @rmdir($tmpDir.'/rtr1');
            @rmdir($tmpDir);
        }
    }

    public function test_boot_does_not_seed_permissions_and_image_controller_uses_render_lock(): void
    {
        // ServiceProvider::boot() must never eagerly run permission seeding on poller/CLI boots
        $this->assertFalse(Cache::has(LibreNmsBridge::PERMISSION_SEEDED_CACHE_KEY));

        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $viewer = $this->makeUser('Viewer', ['global-read']);
        $map = WeathermapMap::query()->create([
            'name' => 'Lock Test Map',
            'slug' => 'lock-test-map',
            'document' => MapDocument::empty('Lock Test Map')->toArray(),
            'schema_version' => 1,
            'revision' => 1,
            'png_enabled' => true,
        ]);

        // Pre-hold the render lock with 0s wait -> concurrent uncached PNG request must NOT bypass lock
        /** @var MapRendererService $renderer */
        $renderer = $this->app->make(MapRendererService::class);
        config(['weathermap.png_lock_wait_seconds' => 0]);

        $lock = Cache::lock("weathermap:png-render:{$map->id}", 30);
        $this->assertTrue($lock->get());
        try {
            $this->actingAs($viewer)->get("/weathermap/maps/{$map->id}.png")->assertStatus(503);
            $this->assertFileDoesNotExist($renderer->pngPath($map));
        } finally {
            $lock->release();
        }

        // Once lock is released, request acquires lock, renders once, and persists PNG to disk
        $this->actingAs($viewer)->get("/weathermap/maps/{$map->id}.png")->assertOk();
        $this->assertFileExists($renderer->pngPath($map));
    }
}
