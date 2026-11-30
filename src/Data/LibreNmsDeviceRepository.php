<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Data;

use App\Models\Device;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Batch-reads live device status and metadata from LibreNMS's `devices` table.
 * Safely decodes both packed binary (`varbinary(16)`) and printable string IPv4/IPv6 values.
 */
final class LibreNmsDeviceRepository implements DeviceRepositoryInterface
{
    public function findManyByIds(array $deviceIds): array
    {
        $ids = array_values(array_unique(array_filter(
            $deviceIds,
            static fn (int $id): bool => $id > 0,
        )));
        if ($ids === []) {
            return [];
        }

        $result = [];

        if (class_exists(Device::class)) {
            $deviceClass = Device::class;
            $rows = $deviceClass::query()->whereIn('device_id', $ids)->get();
            foreach ($rows as $row) {
                if (! $row instanceof Model) {
                    continue;
                }
                $id = (int) $row->getAttribute('device_id');
                $uptimeRaw = $row->getAttribute('uptime');
                $result[$id] = new DeviceSnapshot(
                    deviceId: $id,
                    hostname: (string) ($row->getAttribute('hostname') ?? ''),
                    sysName: (string) ($row->getAttribute('sysName') ?? ''),
                    ip: self::normalizeIp($row->getAttribute('ip')),
                    os: (string) ($row->getAttribute('os') ?? ''),
                    status: (bool) ($row->getAttribute('status') ?? true),
                    disabled: (bool) ($row->getAttribute('disabled') ?? false),
                    ignore: (bool) ($row->getAttribute('ignore') ?? false),
                    ignoreStatus: (bool) ($row->getAttribute('ignore_status') ?? false),
                    statusReason: (string) ($row->getAttribute('status_reason') ?? ''),
                    uptimeSeconds: is_numeric($uptimeRaw) ? (int) $uptimeRaw : null,
                );
            }

            return $result;
        }

        try {
            $rows = DB::table('devices')->whereIn('device_id', $ids)->get();
        } catch (Throwable) {
            return [];
        }

        foreach ($rows as $row) {
            $id = (int) ($row->device_id ?? 0);
            if ($id <= 0) {
                continue;
            }
            $uptimeRaw = $row->uptime ?? null;
            $result[$id] = new DeviceSnapshot(
                deviceId: $id,
                hostname: (string) ($row->hostname ?? ''),
                sysName: (string) ($row->sysName ?? ''),
                ip: self::normalizeIp($row->ip ?? null),
                os: (string) ($row->os ?? ''),
                status: (bool) ($row->status ?? true),
                disabled: (bool) ($row->disabled ?? false),
                ignore: (bool) ($row->ignore ?? false),
                ignoreStatus: (bool) ($row->ignore_status ?? false),
                statusReason: (string) ($row->status_reason ?? ''),
                uptimeSeconds: is_numeric($uptimeRaw) ? (int) $uptimeRaw : null,
            );
        }

        return $result;
    }

    public static function normalizeIp(mixed $raw): ?string
    {
        if (! is_string($raw) || $raw === '') {
            return null;
        }

        $trimmed = trim($raw);
        if ($trimmed !== '' && filter_var($trimmed, FILTER_VALIDATE_IP) !== false) {
            return $trimmed;
        }

        $len = strlen($raw);
        if ($len === 4 || $len === 16) {
            $decoded = @inet_ntop($raw);

            return is_string($decoded) && $decoded !== '' ? $decoded : null;
        }

        return null;
    }
}
