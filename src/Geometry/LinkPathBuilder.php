<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Geometry;

use BadRush\Weathermap\Document\LinkDef;
use BadRush\Weathermap\Document\NodeDef;

final class LinkPathBuilder
{
    /**
     * Build the full centerline and split outbound/inbound spines for a link.
     *
     * @param  int  $parallelIndex  0-based index among parallel links sharing the same node pair
     * @param  int  $parallelCount  total parallel links sharing the same node pair
     * @return array{centerline: list<Point>, outSpine: list<Point>, inSpine: list<Point>}
     */
    public static function build(
        LinkDef $link,
        NodeDef $nodeA,
        NodeDef $nodeB,
        int $parallelIndex = 0,
        int $parallelCount = 1,
    ): array {
        $start = EndpointOffset::resolve($nodeA, $link->a->offset);
        $end = EndpointOffset::resolve($nodeB, $link->b->offset);

        $controlPoints = [];

        if ($link->via !== []) {
            $controlPoints[] = $start;
            foreach ($link->via as $v) {
                $controlPoints[] = new Point($v->x, $v->y);
            }
            $controlPoints[] = $end;
        } elseif ($parallelCount > 1 && strtoupper(trim($link->a->offset)) === 'C' && strtoupper(trim($link->b->offset)) === 'C') {
            $canonicalDir = ($nodeA->id <= $nodeB->id)
                ? $start->vectorTo($end)
                : $end->vectorTo($start);
            $normal = $canonicalDir->normal();
            $forward = $start->vectorTo($end)->normalise();
            $totalDist = $start->distanceTo($end);

            $slot = $parallelIndex - (($parallelCount - 1) / 2.0);
            $spacing = max(34.0, $link->width * 4.5);
            $laneOffset = $slot * $spacing;

            $dimsA = NodeLayout::effectiveDimensions($nodeA);
            $dimsB = NodeLayout::effectiveDimensions($nodeB);
            $hwA = max(0.0, ($dimsA['width'] / 2.0) - 4.0);
            $hhA = max(0.0, ($dimsA['height'] / 2.0) - 4.0);
            $hwB = max(0.0, ($dimsB['width'] / 2.0) - 4.0);
            $hhB = max(0.0, ($dimsB['height'] / 2.0) - 4.0);

            $maxAttachA = abs($normal->dx) * $hwA + abs($normal->dy) * $hhA;
            $maxAttachB = abs($normal->dx) * $hwB + abs($normal->dy) * $hhB;

            if ($link->viaStyle === LinkDef::VIA_ANGLED) {
                if (abs($laneOffset) <= min($maxAttachA, $maxAttachB) || $totalDist < 60.0) {
                    $attachA = max(-$maxAttachA, min($maxAttachA, $laneOffset));
                    $attachB = max(-$maxAttachB, min($maxAttachB, $laneOffset));
                    $controlPoints = [
                        $start->add($normal->scale($attachA)),
                        $end->add($normal->scale($attachB)),
                    ];
                } else {
                    $attachA = max(-$maxAttachA, min($maxAttachA, $laneOffset));
                    $attachB = max(-$maxAttachB, min($maxAttachB, $laneOffset));
                    $kneeStep = min(22.0, $totalDist * 0.25);
                    $controlPoints = [
                        $start->add($normal->scale($attachA)),
                        $start->add($forward->scale($kneeStep))->add($normal->scale($laneOffset)),
                        $end->add($forward->scale(-$kneeStep))->add($normal->scale($laneOffset)),
                        $end->add($normal->scale($attachB)),
                    ];
                }
            } else {
                $attachA = max(-$maxAttachA, min($maxAttachA, $laneOffset * 0.35));
                $attachB = max(-$maxAttachB, min($maxAttachB, $laneOffset * 0.35));
                $mid = $start->lerp($end, 0.5)->add($normal->scale($laneOffset));
                $controlPoints = [
                    $start->add($normal->scale($attachA)),
                    $mid,
                    $end->add($normal->scale($attachB)),
                ];
            }
        } else {
            $controlPoints = [$start, $end];
        }

        $centerline = ($link->viaStyle === LinkDef::VIA_CURVED && count($controlPoints) > 2)
            ? CatmullRom::sample($controlPoints, 16)
            : $controlPoints;

        [$outSpine, $inSpine] = CatmullRom::splitPolyline($centerline, $link->splitPos);

        return [
            'centerline' => $centerline,
            'outSpine' => $outSpine,
            'inSpine' => $inSpine,
        ];
    }
}
