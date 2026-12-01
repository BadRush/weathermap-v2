<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Hooks;

use BadRush\Weathermap\Models\WeathermapMap;
use BadRush\Weathermap\Models\WeathermapMapReference;
use BadRush\Weathermap\Policies\WeathermapMapPolicy;
use Illuminate\Contracts\Auth\Authenticatable;
use Illuminate\Contracts\View\View;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\Schema;
use LibreNMS\Interfaces\Plugins\Hooks\DeviceOverviewHook;

final class DeviceOverview implements DeviceOverviewHook
{
    public function authorize(?Authenticatable $user = null): bool
    {
        return $user !== null;
    }

    /**
     * @param  array<string, mixed>  $settings
     */
    public function handle(
        string $pluginName,
        array $settings,
        mixed $device = null,
        ?Authenticatable $user = null,
        ?WeathermapMapPolicy $policy = null,
    ): View {
        $deviceId = self::extractDeviceId($device);
        if ($user === null || $policy === null || $deviceId === null || $deviceId <= 0) {
            return view('weathermap::device-overview', [
                'maps' => [],
                'canEdit' => false,
            ]);
        }

        $maps = [];
        $canEdit = false;

        try {
            /** @var list<int> $directMapIds */
            $directMapIds = WeathermapMapReference::query()
                ->where('device_id', $deviceId)
                ->pluck('map_id')
                ->map(static fn (mixed $id): int => (int) $id)
                ->all();

            /** @var list<int> $portMapIds */
            $portMapIds = [];
            try {
                if (Schema::hasTable('ports')) {
                    $portMapIds = WeathermapMapReference::query()
                        ->join('ports', 'ports.port_id', '=', 'weathermap_map_references.port_id')
                        ->where('weathermap_map_references.ref_type', 'port')
                        ->where('ports.device_id', $deviceId)
                        ->pluck('weathermap_map_references.map_id')
                        ->map(static fn (mixed $id): int => (int) $id)
                        ->all();
                }
            } catch (\Throwable) {
                // Optional ports join failure must never discard valid direct device_id matches
            }

            $mapIds = array_values(array_unique(array_merge($directMapIds, $portMapIds)));
            if ($mapIds !== []) {
                /** @var Collection<int, WeathermapMap> $candidates */
                $candidates = WeathermapMap::query()
                    ->whereIn('id', $mapIds)
                    ->orderBy('name')
                    ->get();

                $maps = $candidates
                    ->filter(static fn (WeathermapMap $map): bool => $policy->view($user, $map))
                    ->values()
                    ->all();

                $canEdit = $maps !== [] && $policy->canEdit($user);
            }
        } catch (\Throwable) {
            // Table may not be migrated yet; never throw to prevent LibreNMS from disabling the plugin
            $maps = [];
            $canEdit = false;
        }

        return view('weathermap::device-overview', [
            'maps' => $maps,
            'canEdit' => $canEdit,
        ]);
    }

    private static function extractDeviceId(mixed $device): ?int
    {
        $raw = null;
        if ($device instanceof Model) {
            $raw = $device->getAttribute('device_id') ?? $device->getKey();
        } elseif (is_object($device) && isset($device->device_id)) {
            $raw = $device->device_id;
        } elseif (is_array($device) && array_key_exists('device_id', $device)) {
            $raw = $device['device_id'];
        }

        return is_numeric($raw) ? (int) $raw : null;
    }
}
