<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Feature;

use BadRush\Weathermap\Support\LibreNmsBridge;
use BadRush\Weathermap\Tests\TestCase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

final class NeighborLookupTest extends TestCase
{
    public function test_neighbor_lookup_requires_edit_permission(): void
    {
        $this->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=2')
            ->assertStatus(401);

        $viewer = $this->makeUser('Viewer', ['user']);
        $this->actingAs($viewer)
            ->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=2')
            ->assertStatus(403);
    }

    public function test_neighbor_lookup_deduplicates_bidirectional_and_normalizes_reverse_rows(): void
    {
        $editor = $this->makeUser('Editor', ['user'], [LibreNmsBridge::EDIT_PERMISSION]);

        DB::table('devices')->insert([
            ['device_id' => 1, 'hostname' => 'rtr-core-01', 'status' => 1],
            ['device_id' => 2, 'hostname' => 'sw-dist-01', 'status' => 1],
        ]);

        DB::table('ports')->insert([
            ['port_id' => 101, 'device_id' => 1, 'ifName' => 'Te0/0/1', 'ifAlias' => 'To-SW-01', 'ifSpeed' => 10_000_000_000, 'ifOperStatus' => 'up'],
            ['port_id' => 102, 'device_id' => 1, 'ifName' => 'Te0/0/2', 'ifAlias' => 'To-SW-02', 'ifSpeed' => 10_000_000_000, 'ifOperStatus' => 'down'],
            ['port_id' => 201, 'device_id' => 2, 'ifName' => 'Eth1/1', 'ifAlias' => 'From-RTR-01', 'ifSpeed' => 10_000_000_000, 'ifOperStatus' => 'up'],
            ['port_id' => 202, 'device_id' => 2, 'ifName' => 'Eth1/2', 'ifAlias' => 'From-RTR-02', 'ifSpeed' => 10_000_000_000, 'ifOperStatus' => 'down'],
            ['port_id' => 103, 'device_id' => 1, 'ifName' => 'Gi0/0/3', 'ifAlias' => 'Inactive', 'ifSpeed' => 1_000_000_000, 'ifOperStatus' => 'up'],
            ['port_id' => 203, 'device_id' => 2, 'ifName' => 'Eth1/3', 'ifAlias' => 'Inactive', 'ifSpeed' => 1_000_000_000, 'ifOperStatus' => 'up'],
        ]);

        DB::table('links')->insert([
            // Bidirectional reciprocal LLDP pair (101 <-> 201) -> must deduplicate to ONE row
            [
                'local_device_id' => 1,
                'local_port_id' => 101,
                'remote_device_id' => 2,
                'remote_port_id' => 201,
                'active' => 1,
                'protocol' => 'lldp',
                'remote_hostname' => 'sw-dist-01',
                'remote_port' => 'Eth1/1',
            ],
            [
                'local_device_id' => 2,
                'local_port_id' => 201,
                'remote_device_id' => 1,
                'remote_port_id' => 101,
                'active' => 1,
                'protocol' => 'lldp',
                'remote_hostname' => 'rtr-core-01',
                'remote_port' => 'Te0/0/1',
            ],
            // Reverse-only CDP row (stored only on device 2 -> device 1) -> must orient port_a_id to device 1 (102)
            [
                'local_device_id' => 2,
                'local_port_id' => 202,
                'remote_device_id' => 1,
                'remote_port_id' => 102,
                'active' => 1,
                'protocol' => 'cdp',
                'remote_hostname' => 'rtr-core-01',
                'remote_port' => 'Te0/0/2',
            ],
            // Inactive row -> excluded
            [
                'local_device_id' => 1,
                'local_port_id' => 103,
                'remote_device_id' => 2,
                'remote_port_id' => 203,
                'active' => 0,
                'protocol' => 'lldp',
                'remote_hostname' => 'sw-dist-01',
                'remote_port' => 'Eth1/3',
            ],
            // Unresolved remote_port_id = 0 -> excluded
            [
                'local_device_id' => 1,
                'local_port_id' => 103,
                'remote_device_id' => 2,
                'remote_port_id' => 0,
                'active' => 1,
                'protocol' => 'lldp',
                'remote_hostname' => 'sw-dist-01',
                'remote_port' => 'Unknown',
            ],
        ]);

        $res = $this->actingAs($editor)
            ->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=2')
            ->assertOk()
            ->json('neighbors');

        $this->assertCount(2, $res);

        $this->assertSame(101, $res[0]['port_a_id']);
        $this->assertSame('Te0/0/1', $res[0]['port_a_name']);
        $this->assertSame('To-SW-01', $res[0]['port_a_alias']);
        $this->assertSame(201, $res[0]['port_b_id']);
        $this->assertSame('Eth1/1', $res[0]['port_b_name']);
        $this->assertSame('lldp', $res[0]['protocol']);
        $this->assertEqualsWithDelta(10_000_000_000.0, (float) $res[0]['if_speed'], 0.01);
        $this->assertTrue($res[0]['is_oper_up']);

        // Reverse-only CDP row oriented to device_a (port 102 -> port 202)
        $this->assertSame(102, $res[1]['port_a_id']);
        $this->assertSame('Te0/0/2', $res[1]['port_a_name']);
        $this->assertSame(202, $res[1]['port_b_id']);
        $this->assertSame('Eth1/2', $res[1]['port_b_name']);
        $this->assertSame('cdp', $res[1]['protocol']);
        $this->assertFalse($res[1]['is_oper_up']);

        // Same device or missing params returns empty neighbors array
        $this->actingAs($editor)
            ->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=1')
            ->assertOk()
            ->assertExactJson(['neighbors' => []]);
    }

    public function test_neighbor_lookup_drops_pairs_with_missing_or_unauthorized_endpoint_port_and_handles_missing_links_table(): void
    {
        $editor = $this->makeUser('Editor', ['user'], [LibreNmsBridge::EDIT_PERMISSION]);

        DB::table('devices')->insert([
            ['device_id' => 1, 'hostname' => 'rtr-a', 'status' => 1],
            ['device_id' => 2, 'hostname' => 'rtr-b', 'status' => 1],
        ]);
        DB::table('ports')->insert([
            ['port_id' => 101, 'device_id' => 1, 'ifName' => 'Te0/0/1', 'ifAlias' => '', 'ifSpeed' => 10_000_000_000, 'ifOperStatus' => 'up'],
        ]);
        // port 999 on device 2 does not exist / is inaccessible -> must NOT leak fallback remote_port
        DB::table('links')->insert([
            'local_device_id' => 1,
            'local_port_id' => 101,
            'remote_device_id' => 2,
            'remote_port_id' => 999,
            'active' => 1,
            'protocol' => 'lldp',
            'remote_hostname' => 'rtr-b',
            'remote_port' => 'Eth9/9-Secret',
        ]);

        $this->actingAs($editor)
            ->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=2')
            ->assertOk()
            ->assertExactJson(['neighbors' => []]);

        // Gracefully returns [] if links table does not exist
        Schema::drop('links');
        $this->actingAs($editor)
            ->getJson('/weathermap/api/lookup/neighbors?device_a=1&device_b=2')
            ->assertOk()
            ->assertExactJson(['neighbors' => []]);
    }
}
