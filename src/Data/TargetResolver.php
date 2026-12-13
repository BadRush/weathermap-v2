<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Data;

use BadRush\Weathermap\Document\MapSettings;
use BadRush\Weathermap\Document\TargetExpr;
use BadRush\Weathermap\Document\TargetTerm;

/**
 * Resolves a TargetExpr (one or more port, RRD, or static terms) with scale factors,
 * direction reversal, negation, and summation (LAG/bundle aggregation).
 */
final class TargetResolver
{
    /**
     * @param  list<DataSourceInterface>  $sources
     */
    public function __construct(
        private readonly array $sources,
    ) {}

    /**
     * Batch-prefetch port snapshots for all TargetExpr instances in an upcoming map render.
     *
     * @param  iterable<TargetExpr>  $expressions
     */
    public function prefetch(iterable $expressions): void
    {
        $portIds = [];
        foreach ($expressions as $expr) {
            foreach ($expr->terms as $term) {
                if ($term->source === TargetTerm::SOURCE_PORT && $term->portId !== null && $term->portId > 0) {
                    $portIds[$term->portId] = $term->portId;
                }
            }
        }

        $ids = array_values($portIds);
        foreach ($this->sources as $source) {
            if ($source instanceof PortDbSource) {
                $source->prefetch($ids);
            }
        }
    }

    public function clearPrefetch(): void
    {
        foreach ($this->sources as $source) {
            if ($source instanceof PortDbSource) {
                $source->clearPrefetch();
            }
        }
    }

    public function resolve(TargetExpr $expr, MapSettings $settings, ?int $now = null): DataReading
    {
        $now ??= time();

        if ($expr->isEmpty()) {
            return DataReading::empty();
        }

        $totalIn = 0.0;
        $totalOut = 0.0;
        $configuredCapIn = 0.0;
        $configuredCapOut = 0.0;
        $hasConfiguredCap = false;
        $activeCapIn = 0.0;
        $activeCapOut = 0.0;
        $hasActiveCap = false;
        $hasValid = false;
        $allStale = true;
        $allDown = true;
        $anyTerm = false;
        $memberTotal = 0;
        $memberUp = 0;
        /** @var list<array{label: string, isDown: bool, isStale: bool, capacityBps: ?float}> $members */
        $members = [];
        $latestTs = null;
        $primaryPortId = null;
        $primaryDeviceId = null;
        $portLabel = null;
        $errors = [];

        foreach ($expr->terms as $term) {
            $anyTerm = true;
            $source = $this->findSource($term);
            if ($source === null) {
                $errors[] = "Unsupported datasource '{$term->source}'.";
                if (! $term->negate) {
                    $memberTotal++;
                    $members[] = [
                        'label' => ucfirst($term->source),
                        'isDown' => true,
                        'isStale' => true,
                        'capacityBps' => null,
                    ];
                }

                continue;
            }

            $reading = $source->read($term, $settings, $now);

            if ($primaryPortId === null && $reading->primaryPortId !== null) {
                $primaryPortId = $reading->primaryPortId;
                $primaryDeviceId = $reading->primaryDeviceId;
                $portLabel = $reading->portLabel;
            }

            if ($reading->error !== null) {
                $errors[] = $reading->error;
            }

            $termCapIn = 0.0;
            $termCapOut = 0.0;
            if ($reading->capacityInBps !== null && $reading->capacityInBps > 0.0) {
                $termCapIn = $term->reverse ? ($reading->capacityOutBps ?? $reading->capacityInBps) : $reading->capacityInBps;
                $termCapOut = $term->reverse ? $reading->capacityInBps : ($reading->capacityOutBps ?? $reading->capacityInBps);
            }

            if (! $term->negate) {
                $memberTotal++;
                $memberHasValue = $reading->inBps !== null || $reading->outBps !== null;
                if (! $reading->isDown && $memberHasValue) {
                    $memberUp++;
                }
                if ($termCapIn > 0.0 || $termCapOut > 0.0) {
                    $configuredCapIn += $termCapIn;
                    $configuredCapOut += $termCapOut;
                    $hasConfiguredCap = true;
                    if (! $reading->isDown) {
                        $activeCapIn += $termCapIn;
                        $activeCapOut += $termCapOut;
                        $hasActiveCap = true;
                    }
                }
                $memberLabel = $reading->portLabel
                    ?? ($term->portId !== null ? "Port #{$term->portId}" : ($term->rrdPath ?? ucfirst($term->source)));
                $members[] = [
                    'label' => $memberLabel,
                    'isDown' => $reading->isDown,
                    'isStale' => $reading->isStale,
                    'capacityBps' => $termCapOut > 0.0 ? $termCapOut : ($termCapIn > 0.0 ? $termCapIn : null),
                ];

                if (! $reading->isDown) {
                    $allDown = false;
                }
            }

            if (! $reading->isStale) {
                $allStale = false;
            }

            if ($reading->timestamp !== null && ($latestTs === null || $reading->timestamp > $latestTs)) {
                $latestTs = $reading->timestamp;
            }

            if ($reading->inBps === null && $reading->outBps === null) {
                continue;
            }

            $hasValid = true;
            $in = $reading->inBps ?? 0.0;
            $out = $reading->outBps ?? 0.0;

            if ($term->reverse) {
                [$in, $out] = [$out, $in];
            }

            $multiplier = $term->factor * ($term->negate ? -1.0 : 1.0);
            $totalIn += $in * $multiplier;
            $totalOut += $out * $multiplier;
        }

        $isPartialDown = $memberTotal >= 2 && $memberUp > 0 && $memberUp < $memberTotal;
        $effectiveCapIn = ($isPartialDown && $hasActiveCap && $activeCapIn > 0.0)
            ? $activeCapIn
            : ($hasConfiguredCap ? $configuredCapIn : null);
        $effectiveCapOut = ($isPartialDown && $hasActiveCap && $activeCapOut > 0.0)
            ? $activeCapOut
            : ($hasConfiguredCap ? $configuredCapOut : null);

        if (! $anyTerm || ! $hasValid) {
            return new DataReading(
                inBps: null,
                outBps: null,
                capacityInBps: $effectiveCapIn,
                capacityOutBps: $effectiveCapOut,
                timestamp: $latestTs,
                isStale: true,
                isDown: $anyTerm && $memberTotal > 0 && $allDown,
                primaryPortId: $primaryPortId,
                primaryDeviceId: $primaryDeviceId,
                portLabel: $portLabel,
                error: $errors !== [] ? implode('; ', $errors) : null,
                memberTotal: $memberTotal,
                memberUp: $memberUp,
                isPartialDown: false,
                configuredCapacityInBps: $hasConfiguredCap ? $configuredCapIn : null,
                configuredCapacityOutBps: $hasConfiguredCap ? $configuredCapOut : null,
                members: $members,
            );
        }

        return new DataReading(
            inBps: max(0.0, $totalIn),
            outBps: max(0.0, $totalOut),
            capacityInBps: $effectiveCapIn,
            capacityOutBps: $effectiveCapOut,
            timestamp: $latestTs ?? $now,
            isStale: $allStale,
            isDown: $memberTotal > 0 ? $allDown : false,
            primaryPortId: $primaryPortId,
            primaryDeviceId: $primaryDeviceId,
            portLabel: $portLabel,
            error: $errors !== [] ? implode('; ', $errors) : null,
            memberTotal: $memberTotal,
            memberUp: $memberUp,
            isPartialDown: $isPartialDown,
            configuredCapacityInBps: $hasConfiguredCap ? $configuredCapIn : null,
            configuredCapacityOutBps: $hasConfiguredCap ? $configuredCapOut : null,
            members: $members,
        );
    }

    private function findSource(TargetTerm $term): ?DataSourceInterface
    {
        foreach ($this->sources as $source) {
            if ($source->supports($term)) {
                return $source;
            }
        }

        return null;
    }
}
