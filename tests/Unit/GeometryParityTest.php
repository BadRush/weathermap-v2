<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Unit;

use BadRush\Weathermap\Document\LinkDef;
use BadRush\Weathermap\Document\LinkEndpoint;
use BadRush\Weathermap\Document\NodeDef;
use BadRush\Weathermap\Document\ScaleDef;
use BadRush\Weathermap\Document\ScaleStop;
use BadRush\Weathermap\Document\TargetExpr;
use BadRush\Weathermap\Document\TargetTerm;
use BadRush\Weathermap\Geometry\ArrowBuilder;
use BadRush\Weathermap\Geometry\BundleMarkerBuilder;
use BadRush\Weathermap\Geometry\EndpointOffset;
use BadRush\Weathermap\Geometry\LabelPlacer;
use BadRush\Weathermap\Geometry\LinkPathBuilder;
use BadRush\Weathermap\Geometry\NodeLayout;
use BadRush\Weathermap\Geometry\Point;
use BadRush\Weathermap\Geometry\ScaleResolver;
use PHPUnit\Framework\TestCase;

final class GeometryParityTest extends TestCase
{
    public function test_shared_geometry_fixtures_match_expected_coordinates(): void
    {
        $raw = file_get_contents(dirname(__DIR__).'/fixtures/geometry/cases.json');
        $this->assertIsString($raw);
        /** @var array<string, mixed> $fixtures */
        $fixtures = json_decode($raw, true, 512, JSON_THROW_ON_ERROR);

        foreach ($fixtures['endpointOffsets'] as $case) {
            $node = NodeDef::fromArray(array_merge(['id' => 'n', 'label' => 'N'], $case['node']));
            $pt = EndpointOffset::resolve($node, $case['offset']);
            $this->assertEqualsWithDelta($case['expected']['x'], $pt->x, 0.01);
            $this->assertEqualsWithDelta($case['expected']['y'], $pt->y, 0.01);
        }

        foreach ($fixtures['links'] as $case) {
            $nodeA = NodeDef::fromArray($case['nodeA']);
            $nodeB = NodeDef::fromArray($case['nodeB']);
            $link = LinkDef::fromArray($case['link']);

            $paths = LinkPathBuilder::build($link, $nodeA, $nodeB, $case['parallelIndex'], $case['parallelCount']);
            $outPoly = ArrowBuilder::buildPolygon($paths['outSpine'], $link->width, $link->arrowStyle);
            $inPoly = ArrowBuilder::buildPolygon($paths['inSpine'], $link->width, $link->arrowStyle);

            $exp = $case['expected'];
            $this->assertCount($exp['centerlineCount'], $paths['centerline'], "Case {$case['name']} centerline count");

            $outSpineEnd = $paths['outSpine'][count($paths['outSpine']) - 1];
            $this->assertEqualsWithDelta($exp['outTip']['x'], $outSpineEnd->x, 0.05, "Case {$case['name']} outTip X");
            $this->assertEqualsWithDelta($exp['outTip']['y'], $outSpineEnd->y, 0.05, "Case {$case['name']} outTip Y");

            if (isset($exp['inTip'])) {
                $inSpineEnd = $paths['inSpine'][count($paths['inSpine']) - 1];
                $this->assertEqualsWithDelta($exp['inTip']['x'], $inSpineEnd->x, 0.05);
                $this->assertEqualsWithDelta($exp['inTip']['y'], $inSpineEnd->y, 0.05);
            }

            if (isset($exp['outLabelPos'])) {
                $outLbl = LabelPlacer::onCenterline($paths['centerline'], $link->outLabelPos);
                $this->assertEqualsWithDelta($exp['outLabelPos']['x'], $outLbl->x, 0.05);
                $this->assertEqualsWithDelta($exp['outLabelPos']['y'], $outLbl->y, 0.05);
            }

            if (isset($exp['inLabelPos'])) {
                $inLbl = LabelPlacer::onCenterline($paths['centerline'], $link->inLabelPos);
                $this->assertEqualsWithDelta($exp['inLabelPos']['x'], $inLbl->x, 0.05);
                $this->assertEqualsWithDelta($exp['inLabelPos']['y'], $inLbl->y, 0.05);
            }

            if (isset($exp['outPolygonCount'])) {
                $this->assertCount($exp['outPolygonCount'], $outPoly);
            }

            if (isset($exp['miterCorners'])) {
                foreach ($exp['miterCorners'] as $corner) {
                    $found = false;
                    foreach ($outPoly as $polyPt) {
                        if (abs($polyPt->x - $corner['x']) < 0.05 && abs($polyPt->y - $corner['y']) < 0.05) {
                            $found = true;
                            break;
                        }
                    }
                    $this->assertTrue($found, "Case {$case['name']} missing exact miter corner ({$corner['x']}, {$corner['y']}).");
                }
            }

            if (isset($exp['maxCoordX'])) {
                foreach ($outPoly as $polyPt) {
                    $this->assertLessThanOrEqual($exp['maxCoordX'], $polyPt->x, "Case {$case['name']} hairpin miter spike exceeded bound.");
                }
            }

            $this->assertGreaterThanOrEqual(7, count($outPoly));
            $this->assertGreaterThanOrEqual(7, count($inPoly));
        }

        $classic = ScaleDef::classicDefault();
        foreach ($fixtures['scales'] as $case) {
            $this->assertSame($case['expected'], ScaleResolver::resolveColor($classic, (float) $case['percent']));
        }
    }

    public function test_gradient_scale_and_down_stale_states(): void
    {
        $gradientScale = new ScaleDef('GRAD', [
            new ScaleStop(0.0, 100.0, [0, 0, 0], [100, 200, 50]),
        ]);

        $this->assertSame('#326419', ScaleResolver::resolveColor($gradientScale, 50.0));
        $this->assertSame(ScaleResolver::COLOR_DOWN, ScaleResolver::resolveColor($gradientScale, 50.0, isDown: true));
        $this->assertSame(ScaleResolver::COLOR_STALE, ScaleResolver::resolveColor($gradientScale, 50.0, isStale: true));
        $this->assertSame('#0f172a', ScaleResolver::contrastText('#ffffff'));
        $this->assertSame('#f8fafc', ScaleResolver::contrastText('#0f172a'));
    }

    public function test_parallel_label_stagger_node_layout_pills_and_lacp_bundle_markers(): void
    {
        // Parallel label stagger activates on default 0.75/0.25 and preserves custom positions
        $this->assertSame(['inLabelPos' => 0.78, 'outLabelPos' => 0.22], LabelPlacer::resolveParallelLabelFractions(0.75, 0.25, 0, 2));
        $this->assertSame(['inLabelPos' => 0.69, 'outLabelPos' => 0.31], LabelPlacer::resolveParallelLabelFractions(0.75, 0.25, 1, 2));
        $this->assertSame(['inLabelPos' => 0.6, 'outLabelPos' => 0.4], LabelPlacer::resolveParallelLabelFractions(0.6, 0.4, 1, 2));

        // NodeLayout pill rules: shape centered = false, builtin icon = true, transparent = false
        $boxCentered = new NodeDef('b1', 'Core', 100.0, 100.0);
        $this->assertFalse(NodeLayout::shouldRenderLabelPill($boxCentered));
        $builtinSouth = new NodeDef('i1', 'Core', 100.0, 100.0, iconType: NodeDef::ICON_BUILTIN, labelOffset: 'S');
        $this->assertTrue(NodeLayout::shouldRenderLabelPill($builtinSouth));
        $builtinNoPill = new NodeDef('i2', 'Core', 100.0, 100.0, iconType: NodeDef::ICON_BUILTIN, labelOffset: 'S', labelBgColor: null);
        $this->assertFalse(NodeLayout::shouldRenderLabelPill($builtinNoPill));
        $pillDims = NodeLayout::labelPillDimensions('FW-CLUSTER-DMZ', 11);
        $this->assertGreaterThanOrEqual(NodeLayout::approxLabelWidth('FW-CLUSTER-DMZ', 11, true) + 20, $pillDims['width']);

        // Wide autoWidth node box clearance: outLabel at 0.22 must clear Node A's right edge
        $wideA = new NodeDef('wa', 'RTR-CORE-JAKARTA-DC1-01', 190.0, 130.0, iconWidth: 84, iconHeight: 38, autoWidth: true);
        $peerB = new NodeDef('pb', 'RTR-EDGE', 560.0, 130.0, iconType: NodeDef::ICON_BUILTIN, iconWidth: 52, iconHeight: 52, labelOffset: 'S');
        $wideLine = [new Point(190.0, 113.0), new Point(560.0, 113.0)];
        $safeOutFrac = LabelPlacer::clampFractionOutsideNodes($wideLine, 0.22, $wideA, $peerB, 0.5);
        $safeOutPt = LabelPlacer::onCenterline($wideLine, $safeOutFrac);
        $wideHalfW = NodeLayout::effectiveDimensions($wideA)['width'] / 2.0;
        $this->assertGreaterThan(190.0 + $wideHalfW + 16.0, $safeOutPt->x);

        // BundleMarkerBuilder: ring (24 pts + auto ×2 from 2 target terms), slash (3 ticks), double (2 seams), short double (0 seams)
        $centerline = [new Point(100.0, 200.0), new Point(500.0, 200.0)];
        $outSpine = [new Point(100.0, 200.0), new Point(300.0, 200.0)];
        $inSpine = [new Point(500.0, 200.0), new Point(300.0, 200.0)];

        $ringLink = new LinkDef(
            id: 'l-ring',
            a: new LinkEndpoint('a'),
            b: new LinkEndpoint('b'),
            width: 6.0,
            target: new TargetExpr([
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 1),
                new TargetTerm(TargetTerm::SOURCE_PORT, portId: 2),
            ]),
            bundleStyle: LinkDef::BUNDLE_RING,
        );
        $ringMarker = BundleMarkerBuilder::build($ringLink, $centerline, $outSpine, $inSpine);
        $this->assertNotNull($ringMarker);
        $this->assertSame('ring', $ringMarker['style']);
        $this->assertCount(24, $ringMarker['ringPolygon']);
        $this->assertSame('×2', $ringMarker['memberText']);

        $slashLink = new LinkDef('l-slash', new LinkEndpoint('a'), new LinkEndpoint('b'), bundleStyle: LinkDef::BUNDLE_SLASH, bundleMembers: 3);
        $slashMarker = BundleMarkerBuilder::build($slashLink, $centerline, $outSpine, $inSpine);
        $this->assertNotNull($slashMarker);
        $this->assertCount(3, $slashMarker['slashes']);
        $this->assertSame('×3', $slashMarker['memberText']);

        $doubleLink = new LinkDef('l-double', new LinkEndpoint('a'), new LinkEndpoint('b'), width: 6.0, bundleStyle: LinkDef::BUNDLE_DOUBLE);
        $doubleMarker = BundleMarkerBuilder::build($doubleLink, $centerline, $outSpine, $inSpine);
        $this->assertNotNull($doubleMarker);
        $this->assertCount(2, $doubleMarker['seams']);

        // Short spine (length 10 <= headLength 15) safely produces empty seams instead of slicing arrowhead
        $shortOut = [new Point(100.0, 200.0), new Point(110.0, 200.0)];
        $shortIn = [new Point(120.0, 200.0), new Point(110.0, 200.0)];
        $shortMarker = BundleMarkerBuilder::build($doubleLink, [new Point(100.0, 200.0), new Point(120.0, 200.0)], $shortOut, $shortIn);
        $this->assertNotNull($shortMarker);
        $this->assertSame([], $shortMarker['seams']);
    }
}
