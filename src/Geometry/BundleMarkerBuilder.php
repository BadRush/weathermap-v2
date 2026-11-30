<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Geometry;

use BadRush\Weathermap\Document\LinkDef;

final class BundleMarkerBuilder
{
    /**
     * Build LACP / Link Aggregation visual marker geometry along a link's centerline and spines.
     *
     * @param  list<Point>  $centerline
     * @param  list<Point>  $outSpine
     * @param  list<Point>  $inSpine
     * @return array{
     *     style: string,
     *     center: array{x: float, y: float},
     *     ringPolygon: list<array{x: float, y: float}>,
     *     slashes: list<array{a: array{x: float, y: float}, b: array{x: float, y: float}}>,
     *     seams: list<list<array{x: float, y: float}>>,
     *     memberText: ?string,
     *     memberPos: ?array{x: float, y: float}
     * }|null
     */
    public static function build(LinkDef $link, array $centerline, array $outSpine, array $inSpine): ?array
    {
        if ($link->bundleStyle === LinkDef::BUNDLE_NONE || count($centerline) < 2) {
            return null;
        }

        $splitPos = max(0.1, min(0.9, $link->splitPos));
        $center = CatmullRom::pointAtFraction($centerline, $splitPos);

        $before = CatmullRom::pointAtFraction($centerline, max(0.0, $splitPos - 0.02));
        $after = CatmullRom::pointAtFraction($centerline, min(1.0, $splitPos + 0.02));
        $tangent = $before->vectorTo($after)->normalise();
        if ($tangent->length() < 1e-6) {
            $tangent = new Vector(1.0, 0.0);
        }
        $normal = $tangent->normal();

        $rMinor = max(6.0, $link->width * 0.85);
        $rMajor = max(12.0, $link->width * 1.85);

        $termCount = count($link->target->terms);
        $effectiveMembers = $link->bundleMembers ?? ($termCount >= 2 ? min(32, $termCount) : null);

        $ringPolygon = [];
        $slashes = [];
        $seams = [];

        if ($link->bundleStyle === LinkDef::BUNDLE_RING) {
            $steps = 24;
            for ($k = 0; $k < $steps; $k++) {
                $theta = (2.0 * M_PI * $k) / $steps;
                $pt = $center
                    ->add($tangent->scale($rMinor * cos($theta)))
                    ->add($normal->scale($rMajor * sin($theta)));
                $ringPolygon[] = $pt->toArray();
            }
        } elseif ($link->bundleStyle === LinkDef::BUNDLE_SLASH) {
            $tickCount = max(2, min(4, $effectiveMembers ?? 2));
            $halfLen = max(8.5, $link->width * 1.35);
            $spacing = 5.5;
            for ($i = 0; $i < $tickCount; $i++) {
                $slot = $i - (($tickCount - 1) / 2.0);
                $tickCenter = $center->add($tangent->scale($slot * $spacing));
                $a = $tickCenter
                    ->add($tangent->scale(-$halfLen * 0.45))
                    ->add($normal->scale(-$halfLen));
                $b = $tickCenter
                    ->add($tangent->scale($halfLen * 0.45))
                    ->add($normal->scale($halfLen));
                $slashes[] = [
                    'a' => $a->toArray(),
                    'b' => $b->toArray(),
                ];
            }
        } elseif ($link->bundleStyle === LinkDef::BUNDLE_DOUBLE) {
            $headLength = $link->arrowStyle === LinkDef::ARROW_COMPACT
                ? $link->width * 1.8
                : $link->width * 2.5;

            foreach ([$outSpine, $inSpine] as $spine) {
                if (count($spine) >= 2 && CatmullRom::polylineLength($spine) > $headLength + 1.0) {
                    $trimmed = CatmullRom::trimEnd($spine, $headLength)['spine'];
                    if (count($trimmed) >= 2) {
                        $seams[] = array_map(static fn (Point $p): array => $p->toArray(), $trimmed);
                    }
                }
            }
        }

        $memberText = $effectiveMembers !== null ? "×{$effectiveMembers}" : null;
        $memberPos = $effectiveMembers !== null
            ? $center->add($normal->scale($rMajor + 9.0))->toArray()
            : null;

        return [
            'style' => $link->bundleStyle,
            'center' => $center->toArray(),
            'ringPolygon' => $ringPolygon,
            'slashes' => $slashes,
            'seams' => $seams,
            'memberText' => $memberText,
            'memberPos' => $memberPos,
        ];
    }

    /**
     * Compute anchor position for a partial-down LAG degraded badge opposite the bundle member tag.
     *
     * @param  list<Point>  $centerline
     */
    public static function degradedBadgePosition(array $centerline, float $splitPos, float $width): ?Point
    {
        if (count($centerline) < 2) {
            return null;
        }

        $clampedSplit = max(0.1, min(0.9, $splitPos));
        $center = CatmullRom::pointAtFraction($centerline, $clampedSplit);
        $before = CatmullRom::pointAtFraction($centerline, max(0.0, $clampedSplit - 0.02));
        $after = CatmullRom::pointAtFraction($centerline, min(1.0, $clampedSplit + 0.02));
        $tangent = $before->vectorTo($after)->normalise();
        if ($tangent->length() < 1e-6) {
            $tangent = new Vector(1.0, 0.0);
        }
        $normal = $tangent->normal();
        $rMajor = max(12.0, $width * 1.85);

        return $center->add($normal->scale(-($rMajor + 11.0)));
    }
}
