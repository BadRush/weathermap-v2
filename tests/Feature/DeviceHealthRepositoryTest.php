<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Feature;

use BadRush\Weathermap\Data\DeviceRepositoryInterface;
use BadRush\Weathermap\Data\DeviceSnapshot;
use BadRush\Weathermap\Data\LibreNmsDeviceRepository;
use BadRush\Weathermap\Tests\TestCase;
use Illuminate\Support\Facades\DB;

final class DeviceHealthRepositoryTest extends TestCase
{
    public function test_normalizes_binary_and_string_ips_and_rejects_corrupt_bytes(): void
    {
        $this->assertSame('10.255.0.1', LibreNmsDeviceRepository::normalizeIp(inet_pton('10.255.0.1')));
        $this->assertSame('2001:db8::1', LibreNmsDeviceRepository::normalizeIp(inet_pton('2001:db8::1')));
        $this->assertSame('192.168.1.1', LibreNmsDeviceRepository::normalizeIp('192.168.1.1'));
        $this->assertNull(LibreNmsDeviceRepository::normalizeIp("\xFF\xFE\x01"));
        $this->assertNull(LibreNmsDeviceRepository::normalizeIp(''));
        $this->assertNull(LibreNmsDeviceRepository::normalizeIp(null));
    }

    public function test_batch_loads_devices_in_single_query_and_resolves_states_and_uptime(): void
    {
        DB::table('devices')->insert([
            [
                'device_id' => 1,
                'hostname' => 'rtr-core-01',
                'sysName' => 'rtr-core-01.isp.id',
                'ip' => inet_pton('10.255.0.1'),
                'os' => 'iosxr',
                'status' => 1,
                'disabled' => 0,
                'ignore' => 0,
                'ignore_status' => 0,
                'status_reason' => '',
                'uptime' => 12_301_140,
            ],
            [
                'device_id' => 2,
                'hostname' => 'fw-edge-01',
                'sysName' => 'fw-edge-01',
                'ip' => '10.255.8.254',
                'os' => 'fortios',
                'status' => 0,
                'disabled' => 0,
                'ignore' => 0,
                'ignore_status' => 0,
                'status_reason' => 'icmp',
                'uptime' => 0,
            ],
            [
                'device_id' => 3,
                'hostname' => 'sw-maint-01',
                'sysName' => null,
                'ip' => inet_pton('2001:db8::3'),
                'os' => 'nxos',
                'status' => 0,
                'disabled' => 1,
                'ignore' => 0,
                'ignore_status' => 0,
                'status_reason' => 'snmp',
                'uptime' => null,
            ],
            [
                'device_id' => 4,
                'hostname' => 'sw-ignored-01',
                'sysName' => 'sw-ignored-01',
                'ip' => null,
                'os' => 'routeros',
                'status' => 0,
                'disabled' => 0,
                'ignore' => 0,
                'ignore_status' => 1,
                'status_reason' => 'icmp',
                'uptime' => null,
            ],
        ]);

        /** @var DeviceRepositoryInterface $repo */
        $repo = $this->app->make(DeviceRepositoryInterface::class);

        DB::flushQueryLog();
        DB::enableQueryLog();
        $this->assertSame([], $repo->findManyByIds([]));
        $this->assertCount(0, DB::getQueryLog());

        $map = $repo->findManyByIds([1, 2, 3, 4, 1]);
        $this->assertCount(1, DB::getQueryLog());
        DB::disableQueryLog();

        $this->assertCount(4, $map);
        $this->assertSame('up', $map[1]->state());
        $this->assertSame('10.255.0.1', $map[1]->ip);
        $this->assertSame('142d 8h 59m', DeviceSnapshot::formatUptime($map[1]->uptimeSeconds));
        $this->assertSame('45s', DeviceSnapshot::formatUptime(45));
        $this->assertNull(DeviceSnapshot::formatUptime(0));

        $this->assertSame('down', $map[2]->state());
        $this->assertSame('10.255.8.254', $map[2]->ip);
        $this->assertSame('icmp', $map[2]->statusReason);

        $this->assertSame('disabled', $map[3]->state());
        $this->assertSame('2001:db8::3', $map[3]->ip);

        $this->assertSame('ignored-down', $map[4]->state());
    }
}
