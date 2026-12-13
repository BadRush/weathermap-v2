<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Data;

interface PortRepositoryInterface
{
    public function findById(int $portId): ?PortSnapshot;

    /**
     * Batch-load port snapshots keyed by `port_id`.
     *
     * @param  list<int>  $portIds
     * @return array<int, PortSnapshot>
     */
    public function findManyByIds(array $portIds): array;
}
