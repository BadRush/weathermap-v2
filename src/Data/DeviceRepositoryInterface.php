<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Data;

interface DeviceRepositoryInterface
{
    /**
     * Batch-fetch live device health snapshots keyed by device_id.
     *
     * @param  list<int>  $deviceIds
     * @return array<int, DeviceSnapshot>
     */
    public function findManyByIds(array $deviceIds): array;
}
