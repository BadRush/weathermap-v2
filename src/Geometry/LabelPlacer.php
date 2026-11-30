<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Geometry;

use BadRush\Weathermap\Document\NodeDef;

final class LabelPlacer
{
    /**
     * Place a bandwidth label along a half-link spine at normalized position t in [0, 1].
     * Note: Weathermap's classic BWLABELPOS uses percentage along the full link (e.g. 0.75 / 0.25),
     * while our normalized link fields inLabelPos / outLabelPos place labels cleanly along the full centerline.
     *
     * @param  list<Point>  $centerline
     */
    public static function onCenterline(array $centerline, float $fraction): Point
    {
        return CatmullRom::pointAtFraction($centerline, max(0.05, min(0.95, $fraction)));
    }

    /**
     * Resolve node label center position based on node geometry and labelOffset (C, N, S, E, W, NE, NW, SE, SW, or dx:dy).
     */
    public static function forNode(NodeDef $node): Point
    {
        $offset = trim($node->labelOffset);
        if ($offset === '' || strtoupper($offset) === 'C') {
            return new Point($node->x, $node->y);
        }

        if (preg_match('/^([+-]?\d+(?:\.\d+)?):([+-]?\d+(?:\.\d+)?)$/', $offset, $m) === 1) {
            return new Point($node->x + (float) $m[1], $node->y + (float) $m[2]);
        }

        $dims = NodeLayout::effectiveDimensions($node);
        $padX = ($dims['width'] / 2.0) + 12.0;
        $padY = ($dims['height'] / 2.0) + 12.0;
        $dir = strtoupper($offset);

        $dx = match ($dir) {
            'E', 'NE', 'SE' => $padX,
            'W', 'NW', 'SW' => -$padX,
            default => 0.0,
        };
        $dy = match ($dir) {
            'S', 'SE', 'SW' => $padY,
            'N', 'NE', 'NW' => -$padY,
            default => 0.0,
        };

        return new Point($node->x + $dx, $node->y + $dy);
    }

    /**
     * Automatically stagger default bandwidth label positions across parallel sibling links so pills do not collide.
     *
     * @return array{inLabelPos: float, outLabelPos: float}
     */
    public static function resolveParallelLabelFractions(
        float $inLabelPos,
        float $outLabelPos,
        int $parallelIndex,
        int $parallelCount,
    ): array {
        if ($parallelCount > 1 && abs($outLabelPos - 0.25) < 0.001 && abs($inLabelPos - 0.75) < 0.001) {
            if ($parallelIndex % 2 === 0) {
                return ['inLabelPos' => 0.78, 'outLabelPos' => 0.22];
            }

            return ['inLabelPos' => 0.69, 'outLabelPos' => 0.31];
        }

        return [
            'inLabelPos' => $inLabelPos,
            'outLabelPos' => $outLabelPos,
        ];
    }

    /**
     * Nudge a bandwidth label fraction inward toward splitPos when a wide node box would otherwise cover it.
     *
     * @param  list<Point>  $centerline
     */
    public static function clampFractionOutsideNodes(
        array $centerline,
        float $fraction,
        NodeDef $nodeA,
        NodeDef $nodeB,
        float $splitPos = 0.5,
    ): float {
        if (count($centerline) < 2) {
            return $fraction;
        }

        $dimsA = NodeLayout::effectiveDimensions($nodeA);
        $dimsB = NodeLayout::effectiveDimensions($nodeB);
        $padX = 22.0;
        $padY = 12.0;

        if ($fraction < $splitPos) {
            $maxF = max($fraction, $splitPos - 0.07);
            $f = $fraction;
            while ($f < $maxF) {
                $pt = self::onCenterline($centerline, $f);
                $insideA = abs($pt->x - $nodeA->x) < ($dimsA['width'] / 2.0 + $padX)
                    && abs($pt->y - $nodeA->y) < ($dimsA['height'] / 2.0 + $padY);
                if (! $insideA) {
                    break;
                }
                $f = min($maxF, $f + 0.02);
            }

            return round($f, 3);
        }

        if ($fraction > $splitPos) {
            $minF = min($fraction, $splitPos + 0.07);
            $f = $fraction;
            while ($f > $minF) {
                $pt = self::onCenterline($centerline, $f);
                $insideB = abs($pt->x - $nodeB->x) < ($dimsB['width'] / 2.0 + $padX)
                    && abs($pt->y - $nodeB->y) < ($dimsB['height'] / 2.0 + $padY);
                if (! $insideB) {
                    break;
                }
                $f = max($minF, $f - 0.02);
            }

            return round($f, 3);
        }

        return $fraction;
    }
}
