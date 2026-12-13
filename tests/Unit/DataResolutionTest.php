<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Unit;

use BadRush\Weathermap\Data\BandwidthFormatter;
use BadRush\Weathermap\Data\PortDbSource;
use BadRush\Weathermap\Data\PortRepositoryInterface;
use BadRush\Weathermap\Data\PortSnapshot;
use BadRush\Weathermap\Data\RrdSource;
use BadRush\Weathermap\Data\StaticSource;
use BadRush\Weathermap\Data\TargetResolver;
use BadRush\Weathermap\Document\MapSettings;
use BadRush\Weathermap\Document\TargetExpr;
use BadRush\Weathermap\Document\TargetTerm;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\Process;

final class DataResolutionTest extends TestCase
{
    public function test_lag_aggregation_with_ports_and_math(): void
    {
        $now = 1_760_000_000;
        $repo = new class($now) implements PortRepositoryInterface
        {
            public function __construct(private readonly int $now) {}

            public function findById(int $portId): ?PortSnapshot
            {
                return match ($portId) {
                    10 => new PortSnapshot(10, 1, 'rtr1 - eth0', 25_000_000.0, 12_500_000.0, 1_000_000_000.0, 1_000_000_000.0, true, true, $this->now - 60),
                    11 => new PortSnapshot(11, 1, 'rtr1 - eth1', 12_500_000.0, 25_000_000.0, 1_000_000_000.0, 1_000_000_000.0, true, true, $this->now - 30),
                    12 => new PortSnapshot(12, 2, 'rtr2 - down', 0.0, 0.0, 1_000_000_000.0, 1_000_000_000.0, false, true, $this->now - 30),
                    default => null,
                };
            }

            public function findManyByIds(array $portIds): array
            {
                $out = [];
                foreach ($portIds as $id) {
                    $snap = $this->findById($id);
                    if ($snap !== null) {
                        $out[$id] = $snap;
                    }
                }

                return $out;
            }
        };

        $resolver = new TargetResolver([
            new PortDbSource($repo),
            new StaticSource,
        ]);

        // Sum two 1G ports (200M+100M in, 100M+200M out) and subtract static 50M/25M
        $expr = new TargetExpr([
            new TargetTerm(TargetTerm::SOURCE_PORT, portId: 10),
            new TargetTerm(TargetTerm::SOURCE_PORT, portId: 11),
            new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 50_000_000.0, staticOut: 25_000_000.0, negate: true),
        ]);

        $reading = $resolver->resolve($expr, new MapSettings, $now);
        $this->assertEqualsWithDelta(250_000_000.0, $reading->inBps, 0.01);
        $this->assertEqualsWithDelta(275_000_000.0, $reading->outBps, 0.01);
        $this->assertEqualsWithDelta(2_000_000_000.0, $reading->capacityInBps, 0.01);
        $this->assertFalse($reading->isDown);
        $this->assertFalse($reading->isStale);
        $this->assertSame(10, $reading->primaryPortId);

        // Down port is flagged down
        $downReading = $resolver->resolve(new TargetExpr([new TargetTerm(TargetTerm::SOURCE_PORT, portId: 12)]), new MapSettings, $now);
        $this->assertTrue($downReading->isDown);
    }

    public function test_lag_partial_down_computes_active_capacity_and_member_breakdown(): void
    {
        $now = 1_760_000_000;
        $repo = new class($now) implements PortRepositoryInterface
        {
            public function __construct(private readonly int $now) {}

            public function findById(int $portId): ?PortSnapshot
            {
                return match ($portId) {
                    101 => new PortSnapshot(101, 1, 'rtr1 - Te0/0/1', 400_000_000.0, 1_000_000_000.0, 10_000_000_000.0, 10_000_000_000.0, true, true, $this->now - 30),
                    102 => new PortSnapshot(102, 1, 'rtr1 - Te0/0/2', 0.0, 0.0, 10_000_000_000.0, 10_000_000_000.0, false, true, $this->now - 30),
                    103 => new PortSnapshot(103, 1, 'rtr1 - Te0/0/3', 0.0, 0.0, 10_000_000_000.0, 10_000_000_000.0, false, true, $this->now - 30),
                    104 => new PortSnapshot(104, 1, 'rtr1 - Te0/0/4', 125_000_000.0, 125_000_000.0, 0.0, 0.0, true, true, $this->now - 30),
                    default => null,
                };
            }

            public function findManyByIds(array $portIds): array
            {
                $out = [];
                foreach ($portIds as $id) {
                    $snap = $this->findById($id);
                    if ($snap !== null) {
                        $out[$id] = $snap;
                    }
                }

                return $out;
            }
        };

        $resolver = new TargetResolver([
            new PortDbSource($repo),
            new StaticSource,
        ]);

        // 1. 2x10G LAG: port 101 UP (3.2Gbps in / 8.0Gbps out), port 102 DOWN (10G)
        $partial = $resolver->resolve(
            new TargetExpr([
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 101),
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 102),
            ]),
            new MapSettings,
            $now,
        );
        $this->assertFalse($partial->isDown);
        $this->assertTrue($partial->isPartialDown);
        $this->assertSame(1, $partial->memberUp);
        $this->assertSame(2, $partial->memberTotal);
        $this->assertEqualsWithDelta(3_200_000_000.0, $partial->inBps, 0.01);
        $this->assertEqualsWithDelta(8_000_000_000.0, $partial->outBps, 0.01);
        // Active UP capacity is 10Gbps (not 20Gbps), while configured capacity preserves 20Gbps
        $this->assertEqualsWithDelta(10_000_000_000.0, $partial->capacityOutBps, 0.01);
        $this->assertEqualsWithDelta(20_000_000_000.0, $partial->configuredCapacityOutBps, 0.01);
        $this->assertCount(2, $partial->members);
        $this->assertFalse($partial->members[0]['isDown']);
        $this->assertTrue($partial->members[1]['isDown']);

        // 2. Subtracted static math term (negate=true) must NOT count as a physical LAG member
        $withMinus = $resolver->resolve(
            new TargetExpr([
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 101),
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 102),
                new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 100_000_000.0, staticOut: 100_000_000.0, negate: true),
            ]),
            new MapSettings,
            $now,
        );
        $this->assertSame(2, $withMinus->memberTotal);
        $this->assertSame(1, $withMinus->memberUp);
        $this->assertTrue($withMinus->isPartialDown);

        // 3. Both LAG ports DOWN -> full DOWN, NOT partial-down
        $bothDown = $resolver->resolve(
            new TargetExpr([
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 102),
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 103),
            ]),
            new MapSettings,
            $now,
        );
        $this->assertTrue($bothDown->isDown);
        $this->assertFalse($bothDown->isPartialDown);
        $this->assertSame(0, $bothDown->memberUp);
        $this->assertSame(2, $bothDown->memberTotal);

        // 4. Surviving UP port reports 0 speed -> falls back to configured capacity (10G) instead of 0
        $zeroSpeedUp = $resolver->resolve(
            new TargetExpr([
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 104),
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 102),
            ]),
            new MapSettings,
            $now,
        );
        $this->assertTrue($zeroSpeedUp->isPartialDown);
        $this->assertEqualsWithDelta(10_000_000_000.0, $zeroSpeedUp->capacityOutBps, 0.01);
        $this->assertEqualsWithDelta(10_000_000_000.0, $zeroSpeedUp->configuredCapacityOutBps, 0.01);
    }

    public function test_rrd_source_path_jail_blocks_traversal_and_reads_real_rrd(): void
    {
        $tmpDir = sys_get_temp_dir().'/wm-rrd-'.uniqid('', true);
        mkdir($tmpDir.'/rtr1', 0750, true);

        try {
            $source = new RrdSource($tmpDir);

            // Path traversal attempts must be rejected
            $this->assertNull($source->resolveSafePath('../etc/passwd'));
            $this->assertNull($source->resolveSafePath('/etc/passwd'));
            $this->assertNull($source->resolveSafePath('rtr1/../../secret.rrd'));
            $this->assertNotNull($source->resolveSafePath('rtr1/port-id5.rrd'));

            // Parse fetch output picks latest non-NaN row and scales OCTETS * 8
            $sampleFetch = <<<'TXT'
                            INOCTETS           OUTOCTETS

1760000000: 1.2500000000e+07 6.2500000000e+06
1760000300: -nan -nan
TXT;
            $parsed = RrdSource::parseFetchOutput($sampleFetch, 'INOCTETS', 'OUTOCTETS', 1_760_000_400, 660);
            $this->assertEqualsWithDelta(100_000_000.0, $parsed->inBps, 1.0);
            $this->assertEqualsWithDelta(50_000_000.0, $parsed->outBps, 1.0);
            $this->assertFalse($parsed->isStale);

            // Real rrdtool end-to-end test when rrdtool binary is installed
            $check = new Process(['rrdtool', '--version']);
            $check->run();
            if ($check->isSuccessful()) {
                // Step-aligned timestamp (divisible by 300) so RRDtool stores exact bucket values
                $now = 1_760_001_000;
                $rrdFile = $tmpDir.'/rtr1/port-id5.rrd';
                (new Process([
                    'rrdtool', 'create', $rrdFile,
                    '--start', (string) ($now - 900),
                    '--step', '300',
                    'DS:INOCTETS:GAUGE:600:0:U',
                    'DS:OUTOCTETS:GAUGE:600:0:U',
                    'RRA:AVERAGE:0.5:1:10',
                ]))->mustRun();

                (new Process(['rrdtool', 'update', $rrdFile, ($now - 600).':1000000:500000']))->mustRun();
                (new Process(['rrdtool', 'update', $rrdFile, ($now - 300).':2000000:1000000']))->mustRun();
                (new Process(['rrdtool', 'update', $rrdFile, $now.':2000000:1000000']))->mustRun();

                $reading = $source->read(
                    new TargetTerm(TargetTerm::SOURCE_RRD, rrdPath: 'rtr1/port-id5.rrd', dsIn: 'INOCTETS', dsOut: 'OUTOCTETS'),
                    new MapSettings(rrdPeriodSeconds: 900, stalenessSeconds: 660),
                    $now,
                );
                $this->assertEqualsWithDelta(16_000_000.0, $reading->inBps, 100.0);
                $this->assertEqualsWithDelta(8_000_000.0, $reading->outBps, 100.0);
                $this->assertFalse($reading->isStale);
            }
        } finally {
            @unlink($tmpDir.'/rtr1/port-id5.rrd');
            @rmdir($tmpDir.'/rtr1');
            @rmdir($tmpDir);
        }
    }

    public function test_bandwidth_formatter(): void
    {
        $this->assertSame('500', BandwidthFormatter::formatBits(500.0));
        $this->assertSame('12.5K', BandwidthFormatter::formatBits(12_500.0));
        $this->assertSame('250M', BandwidthFormatter::formatBits(250_000_000.0));
        $this->assertSame('1.5G', BandwidthFormatter::formatBits(1_500_000_000.0));
        $this->assertSame(10_000_000_000.0, BandwidthFormatter::parseBandwidth('10G'));
        $this->assertSame(2_500_000_000.0, BandwidthFormatter::parseBandwidth('2.5G'));
    }
}
