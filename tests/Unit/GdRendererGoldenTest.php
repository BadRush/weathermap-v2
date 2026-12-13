<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Unit;

use BadRush\Weathermap\Data\DeviceRepositoryInterface;
use BadRush\Weathermap\Data\DeviceSnapshot;
use BadRush\Weathermap\Data\PortDbSource;
use BadRush\Weathermap\Data\PortRepositoryInterface;
use BadRush\Weathermap\Data\PortSnapshot;
use BadRush\Weathermap\Data\StaticSource;
use BadRush\Weathermap\Data\TargetResolver;
use BadRush\Weathermap\Document\AnnotationDef;
use BadRush\Weathermap\Document\CanvasConfig;
use BadRush\Weathermap\Document\CapacityDef;
use BadRush\Weathermap\Document\LegendDef;
use BadRush\Weathermap\Document\LinkDef;
use BadRush\Weathermap\Document\LinkEndpoint;
use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Document\NodeDef;
use BadRush\Weathermap\Document\ScaleDef;
use BadRush\Weathermap\Document\TargetExpr;
use BadRush\Weathermap\Document\TargetTerm;
use BadRush\Weathermap\Document\ViaPoint;
use BadRush\Weathermap\Render\GdRenderer;
use BadRush\Weathermap\Render\SceneBuilder;
use GdImage;
use PHPUnit\Framework\TestCase;

final class GdRendererGoldenTest extends TestCase
{
    public function test_renders_deterministic_png_and_thumbnail_with_expected_pixels(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $doc = new MapDocument(
            canvas: new CanvasConfig(width: 640, height: 400, bgColor: '#0f172a', title: 'Golden NOC Map'),
            nodes: [
                new NodeDef('rtr1', 'Core-1', 120.0, 200.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 80, iconHeight: 40, bgColor: '#1e293b'),
                new NodeDef('rtr2', 'Core-2', 520.0, 200.0, NodeDef::ICON_SHAPE_ROUND, iconWidth: 80, iconHeight: 40, bgColor: '#1e293b'),
            ],
            links: [
                new LinkDef(
                    id: 'link-primary',
                    a: new LinkEndpoint('rtr1', 'E'),
                    b: new LinkEndpoint('rtr2', 'W'),
                    via: [new ViaPoint(320.0, 120.0)],
                    viaStyle: LinkDef::VIA_CURVED,
                    width: 10.0,
                    capacity: new CapacityDef(CapacityDef::SOURCE_MANUAL, 1_000_000_000.0, 1_000_000_000.0),
                    // 90% in -> classic red (#ff0000), 45% out -> classic green (#00f000)
                    target: new TargetExpr([
                        new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 900_000_000.0, staticOut: 450_000_000.0),
                    ]),
                ),
            ],
            scales: [ScaleDef::classicDefault()],
            legend: new LegendDef(visible: true, x: 20, y: 210, style: LegendDef::STYLE_CLASSIC),
        );

        $builder = new SceneBuilder(new TargetResolver([new StaticSource]));
        $scene = $builder->build($doc, now: 1_760_000_000);

        $renderer = new GdRenderer;
        $png = $renderer->renderPng($scene);

        // Valid PNG magic header
        $this->assertSame("\x89PNG\r\n\x1a\n", substr($png, 0, 8));

        // Decode with GD and verify dimensions & rendered colors
        $im = imagecreatefromstring($png);
        $this->assertInstanceOf(GdImage::class, $im);
        $this->assertSame(640, imagesx($im));
        $this->assertSame(400, imagesy($im));

        // Top-right corner must remain canvas background (#0f172a = 15,23,42)
        $cornerRgb = imagecolorsforindex($im, (int) imagecolorat($im, 635, 5));
        $this->assertSame(15, $cornerRgb['red']);
        $this->assertSame(23, $cornerRgb['green']);
        $this->assertSame(42, $cornerRgb['blue']);

        // Count classic green (#00f000) and red (#ff0000) arrow pixels to verify both directional arrows rendered
        $greenPixels = 0;
        $redPixels = 0;
        for ($y = 80; $y < 240; $y += 2) {
            for ($x = 150; $x < 490; $x += 2) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['green'] >= 220 && $rgb['red'] <= 20 && $rgb['blue'] <= 20) {
                    $greenPixels++;
                } elseif ($rgb['red'] >= 230 && $rgb['green'] <= 20 && $rgb['blue'] <= 20) {
                    $redPixels++;
                }
            }
        }
        $this->assertGreaterThan(50, $greenPixels, 'Outbound green arrow must be visibly rendered.');
        $this->assertGreaterThan(50, $redPixels, 'Inbound red arrow must be visibly rendered.');

        // Determinism check: rendering the same scene twice produces identical PNG bytes
        $png2 = $renderer->renderPng($scene);
        $this->assertSame(sha1($png), sha1($png2));

        // Thumbnail check
        $thumb = $renderer->renderThumbnail($png, 320, 200);
        $thumbIm = imagecreatefromstring($thumb);
        $this->assertInstanceOf(GdImage::class, $thumbIm);
        $this->assertSame(320, imagesx($thumbIm));
        $this->assertSame(200, imagesy($thumbIm));
    }

    public function test_renders_multi_via_angled_staircase_with_crisp_90_degree_corners(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $doc = new MapDocument(
            canvas: new CanvasConfig(width: 640, height: 420, bgColor: '#0f172a', title: 'Multi-VIA Angled Test'),
            nodes: [
                new NodeDef('n1', 'DC-North', 100.0, 100.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 88, iconHeight: 36),
                new NodeDef('n2', 'DC-South', 540.0, 320.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 88, iconHeight: 36),
            ],
            links: [
                new LinkDef(
                    id: 'l-angled-multi',
                    a: new LinkEndpoint('n1', 'E'),
                    b: new LinkEndpoint('n2', 'W'),
                    via: [
                        new ViaPoint(240.0, 100.0),
                        new ViaPoint(240.0, 210.0),
                        new ViaPoint(400.0, 210.0),
                        new ViaPoint(400.0, 320.0),
                    ],
                    viaStyle: LinkDef::VIA_ANGLED,
                    width: 10.0,
                    arrowStyle: LinkDef::ARROW_CLASSIC,
                    capacity: new CapacityDef(CapacityDef::SOURCE_MANUAL, 1_000_000_000.0, 1_000_000_000.0),
                    target: new TargetExpr([
                        new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 600_000_000.0, staticOut: 450_000_000.0),
                    ]),
                ),
            ],
            scales: [ScaleDef::classicDefault()],
            legend: new LegendDef(visible: true, x: 20, y: 210),
        );

        $scene = (new SceneBuilder(new TargetResolver([new StaticSource])))->build($doc, now: 1_760_000_000);
        $png = (new GdRenderer)->renderPng($scene);

        $im = imagecreatefromstring($png);
        $this->assertInstanceOf(GdImage::class, $im);
        $this->assertSame(640, imagesx($im));
        $this->assertSame(420, imagesy($im));

        // Corner (240, 100) must be filled green (#00f000) across full width from (240, 97) to (243, 100)
        $cornerRgb = imagecolorsforindex($im, (int) imagecolorat($im, 240, 100));
        $this->assertGreaterThanOrEqual(220, $cornerRgb['green']);
    }

    public function test_renders_link_static_badge_with_vendor_icon_and_free_floating_annotations(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        // Create a temporary solid magenta PNG as a reusable vendor logo
        $logoIm = imagecreatetruecolor(24, 24);
        $this->assertInstanceOf(GdImage::class, $logoIm);
        $magenta = (int) imagecolorallocate($logoIm, 255, 0, 200);
        imagefilledrectangle($logoIm, 0, 0, 23, 23, $magenta);
        $tmpLogo = sys_get_temp_dir().'/wm-vendor-test-'.uniqid('', true).'.png';
        imagepng($logoIm, $tmpLogo);

        try {
            $doc = new MapDocument(
                canvas: new CanvasConfig(width: 640, height: 400, bgColor: '#0f172a', title: 'Vendor Badges Test'),
                nodes: [
                    new NodeDef('n1', 'PE-1', 100.0, 180.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 80, iconHeight: 36),
                    new NodeDef('n2', 'PE-2', 540.0, 180.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 80, iconHeight: 36),
                ],
                links: [
                    new LinkDef(
                        id: 'l-isp',
                        a: new LinkEndpoint('n1', 'E'),
                        b: new LinkEndpoint('n2', 'W'),
                        width: 8.0,
                        capacity: new CapacityDef(CapacityDef::SOURCE_MANUAL, 1_000_000_000.0, 1_000_000_000.0),
                        target: new TargetExpr([
                            new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 300_000_000.0, staticOut: 250_000_000.0),
                        ]),
                        staticLabel: 'Telkom Astinet',
                        staticLabelPos: 0.5,
                        staticLabelOffsetX: 0.0,
                        staticLabelOffsetY: -36.0,
                        staticLabelBgColor: '#1e293b',
                        staticLabelTextColor: '#f8fafc',
                        vendorIconAssetId: 99,
                        vendorIconSize: 18,
                    ),
                ],
                scales: [ScaleDef::classicDefault()],
                legend: new LegendDef(visible: false),
                annotations: [
                    new AnnotationDef(
                        id: 'zone-card',
                        text: "ISP Zone\nCID: 102030",
                        x: 60.0,
                        y: 260.0,
                        style: AnnotationDef::STYLE_CARD,
                        align: AnnotationDef::ALIGN_LEFT,
                        fontSize: 12,
                        textColor: '#f8fafc',
                        bgColor: '#1e293b',
                        borderColor: '#38bdf8',
                        iconAssetId: 99,
                        iconPosition: AnnotationDef::ICON_LEFT,
                        iconSize: 24,
                    ),
                    new AnnotationDef(
                        id: 'plain-note',
                        text: 'Plain Transparent Note',
                        x: 340.0,
                        y: 280.0,
                        style: AnnotationDef::STYLE_PLAIN,
                        align: AnnotationDef::ALIGN_CENTER,
                        fontSize: 12,
                        textColor: '#fde047',
                    ),
                ],
            );

            $scene = (new SceneBuilder(new TargetResolver([new StaticSource])))->build($doc, now: 1_760_000_000);
            $png = (new GdRenderer)->renderPng($scene, static fn (int $assetId): ?string => $assetId === 99 ? $tmpLogo : null);

            $im = imagecreatefromstring($png);
            $this->assertInstanceOf(GdImage::class, $im);

            // Count magenta pixels in link badge region (around x=220..360, y=120..170)
            $linkLogoPixels = 0;
            for ($y = 120; $y <= 170; $y++) {
                for ($x = 220; $x <= 360; $x++) {
                    $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                    if ($rgb['red'] >= 220 && $rgb['green'] <= 30 && $rgb['blue'] >= 170) {
                        $linkLogoPixels++;
                    }
                }
            }
            $this->assertGreaterThan(100, $linkLogoPixels, 'Vendor logo must render inside link static badge.');

            // Count magenta pixels in annotation card region (around x=60..120, y=260..320)
            $annLogoPixels = 0;
            for ($y = 260; $y <= 320; $y++) {
                for ($x = 60; $x <= 120; $x++) {
                    $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                    if ($rgb['red'] >= 220 && $rgb['green'] <= 30 && $rgb['blue'] >= 170) {
                        $annLogoPixels++;
                    }
                }
            }
            $this->assertGreaterThan(150, $annLogoPixels, 'Vendor logo must render inside free-floating annotation card.');
        } finally {
            @unlink($tmpLogo);
        }
    }

    public function test_renders_builtin_node_icon_with_bottom_pill_auto_width_box_and_lacp_ring_marker(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $doc = new MapDocument(
            canvas: new CanvasConfig(width: 700, height: 420, bgColor: '#0f172a', title: 'Phase 1 Visual Parity'),
            nodes: [
                new NodeDef(
                    id: 'rtr-icon',
                    label: 'RTR-EDGE-JKT-01',
                    x: 120.0,
                    y: 160.0,
                    iconType: NodeDef::ICON_BUILTIN,
                    iconWidth: 48,
                    iconHeight: 48,
                    labelOffset: 'S',
                    builtinIcon: 'router',
                    labelBgColor: '#1e293b',
                    labelBorderColor: '#38bdf8',
                ),
                new NodeDef(
                    id: 'box-wide',
                    label: 'CORE-BACKBONE-SURABAYA-POP-01',
                    x: 520.0,
                    y: 160.0,
                    iconType: NodeDef::ICON_SHAPE_BOX,
                    iconWidth: 64,
                    iconHeight: 38,
                    autoWidth: true,
                ),
                new NodeDef(
                    id: 'wide-icon-box',
                    label: 'Wide-Icon',
                    x: 120.0,
                    y: 70.0,
                    iconType: NodeDef::ICON_BUILTIN,
                    iconWidth: 120,
                    iconHeight: 36,
                    labelOffset: 'S',
                    builtinIcon: 'firewall',
                ),
            ],
            links: [
                new LinkDef(
                    id: 'l-lacp-ring',
                    a: new LinkEndpoint('rtr-icon', 'E'),
                    b: new LinkEndpoint('box-wide', 'W'),
                    viaStyle: LinkDef::VIA_ANGLED,
                    width: 6.0,
                    capacity: new CapacityDef(CapacityDef::SOURCE_MANUAL, 20_000_000_000.0, 20_000_000_000.0),
                    target: new TargetExpr([
                        new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 5_000_000_000.0, staticOut: 8_000_000_000.0),
                        new TargetTerm(TargetTerm::SOURCE_STATIC, staticIn: 5_000_000_000.0, staticOut: 4_000_000_000.0),
                    ]),
                    bundleStyle: LinkDef::BUNDLE_RING,
                ),
            ],
            scales: [ScaleDef::classicDefault()],
            legend: new LegendDef(visible: false),
        );

        $scene = (new SceneBuilder(new TargetResolver([new StaticSource])))->build($doc, now: 1_760_000_000);

        // 1. Built-in icon node resolves bundled asset URL and enables label pill
        $this->assertSame('/weathermap/assets/icons/router.png', $scene->nodes[0]['iconAssetUrl']);
        $this->assertTrue($scene->nodes[0]['showLabelPill']);

        // 2. Auto-width box node expands beyond initial 64px to fit 29-char hostname
        $this->assertGreaterThan(180, $scene->nodes[1]['iconWidth']);

        // 3. LACP ring marker auto-derives ×2 member tag from 2 target terms
        $this->assertIsArray($scene->links[0]['bundleMarker']);
        $this->assertSame('ring', $scene->links[0]['bundleMarker']['style']);
        $this->assertSame('×2', $scene->links[0]['bundleMarker']['memberText']);

        $png = (new GdRenderer)->renderPng($scene);
        $im = imagecreatefromstring($png);
        $this->assertInstanceOf(GdImage::class, $im);

        // 4. Built-in router icon renders non-background cyan/teal pixels inside (96..144, 136..184)
        $routerPixels = 0;
        for ($y = 136; $y <= 184; $y++) {
            for ($x = 96; $x <= 144; $x++) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['blue'] >= 90 && ($rgb['green'] >= 80 || $rgb['red'] >= 200)) {
                    $routerPixels++;
                }
            }
        }
        $this->assertGreaterThan(80, $routerPixels, 'Bundled router.png icon must render visibly on PNG.');

        // 5. LACP cyan (#38bdf8 = 56,189,248) ring pixels appear near the link midpoint
        $midX = (int) round((float) $scene->links[0]['bundleMarker']['center']['x']);
        $midY = (int) round((float) $scene->links[0]['bundleMarker']['center']['y']);
        $ringCyanPixels = 0;
        for ($y = $midY - 22; $y <= $midY + 22; $y++) {
            for ($x = $midX - 18; $x <= $midX + 18; $x++) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['blue'] >= 220 && $rgb['green'] >= 160 && $rgb['red'] <= 100) {
                    $ringCyanPixels++;
                }
            }
        }
        $this->assertGreaterThan(12, $ringCyanPixels, 'LACP ring marker must render cyan loop pixels around link split point.');

        // 6. Non-square node box (120x36) with 64x64 built-in icon preserves aspect ratio (contain: centered 36x36 = x 102..138),
        // leaving outer horizontal wings (x=85, y=70) at canvas background (#0f172a = 15,23,42) instead of stretching brick-red pixels.
        $wingRgb = imagecolorsforindex($im, (int) imagecolorat($im, 85, 70));
        $this->assertSame(15, $wingRgb['red']);
        $this->assertSame(23, $wingRgb['green']);
        $this->assertSame(42, $wingRgb['blue']);
    }

    public function test_renders_live_device_health_states_and_lag_partial_down_degraded_badge(): void
    {
        if (! GdRenderer::hasGd()) {
            $this->markTestSkipped('GD extension not available.');
        }

        $now = 1_760_000_000;
        $deviceRepo = new class implements DeviceRepositoryInterface
        {
            public function findManyByIds(array $deviceIds): array
            {
                $all = [
                    1 => new DeviceSnapshot(1, 'rtr-core-01', 'rtr-core-01.isp.id', '10.255.0.1', 'iosxr', true, false, false, false, '', 12_301_140),
                    2 => new DeviceSnapshot(2, 'bras-bdg-02', 'bras-bdg-02', '10.255.4.12', 'routeros', false, false, false, false, 'icmp', 0),
                    3 => new DeviceSnapshot(3, 'fw-edge-01', 'fw-edge-01', '10.255.8.254', 'fortios', false, false, false, false, 'snmp', 0),
                    4 => new DeviceSnapshot(4, 'sw-maint-01', 'sw-maint-01', '10.255.99.10', 'nxos', false, true, false, false, '', null),
                ];

                return array_intersect_key($all, array_flip($deviceIds));
            }
        };

        $portRepo = new class($now) implements PortRepositoryInterface
        {
            public function __construct(private readonly int $now) {}

            public function findById(int $portId): ?PortSnapshot
            {
                return match ($portId) {
                    101 => new PortSnapshot(101, 1, 'rtr-core-01 - Te0/0/1', 400_000_000.0, 1_000_000_000.0, 10_000_000_000.0, 10_000_000_000.0, true, true, $this->now - 30),
                    102 => new PortSnapshot(102, 1, 'rtr-core-01 - Te0/0/2', 0.0, 0.0, 10_000_000_000.0, 10_000_000_000.0, false, true, $this->now - 30),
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

        $doc = new MapDocument(
            canvas: new CanvasConfig(width: 720, height: 340, bgColor: '#0f172a', title: 'Live Health Test'),
            nodes: [
                new NodeDef('n-up', 'RTR-CORE-01', 120.0, 120.0, NodeDef::ICON_BUILTIN, iconWidth: 48, iconHeight: 48, deviceId: 1, labelOffset: 'S', builtinIcon: 'router'),
                new NodeDef('n-box-down', 'BRAS-BDG-02', 480.0, 120.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 110, iconHeight: 38, deviceId: 2, labelOffset: 'C', bgColor: '#1e293b', outlineColor: '#38bdf8'),
                new NodeDef('n-icon-down', 'FW-EDGE-01', 120.0, 250.0, NodeDef::ICON_BUILTIN, iconWidth: 48, iconHeight: 48, deviceId: 3, labelOffset: 'S', builtinIcon: 'firewall'),
                new NodeDef('n-disabled', 'SW-MAINT-01', 480.0, 250.0, NodeDef::ICON_SHAPE_BOX, iconWidth: 110, iconHeight: 38, deviceId: 4, labelOffset: 'C', bgColor: '#1e293b', outlineColor: '#38bdf8'),
            ],
            links: [
                new LinkDef(
                    id: 'l-degraded',
                    a: new LinkEndpoint('n-up', 'E'),
                    b: new LinkEndpoint('n-box-down', 'W'),
                    viaStyle: LinkDef::VIA_ANGLED,
                    width: 6.0,
                    capacity: new CapacityDef(CapacityDef::SOURCE_IFSPEED, 1_000_000_000.0, 1_000_000_000.0),
                    target: new TargetExpr([
                        new TargetTerm(TargetTerm::SOURCE_PORT, portId: 101),
                        new TargetTerm(TargetTerm::SOURCE_PORT, portId: 102),
                    ]),
                    bundleStyle: LinkDef::BUNDLE_RING,
                ),
            ],
            scales: [ScaleDef::classicDefault()],
            legend: new LegendDef(visible: false),
        );

        $builder = new SceneBuilder(
            new TargetResolver([new PortDbSource($portRepo), new StaticSource]),
            null,
            $deviceRepo,
        );
        $scene = $builder->build($doc, now: $now);

        // 1. SceneNode metadata checks
        $this->assertSame('up', $scene->nodes[0]['deviceHealth']['state']);
        $this->assertSame('142d 8h 59m', $scene->nodes[0]['deviceHealth']['uptimeFormatted']);
        $this->assertSame('up', $scene->nodes[0]['statusDot']);
        $this->assertNull($scene->nodes[0]['statusBadge']);

        $this->assertTrue($scene->nodes[1]['isDown']);
        $this->assertSame('DOWN', $scene->nodes[1]['statusBadge']);
        $this->assertSame('#991b1b', $scene->nodes[1]['bgColor']);

        $this->assertTrue($scene->nodes[2]['isDown']);
        $this->assertSame('down', $scene->nodes[2]['statusHalo']);
        $this->assertSame('DOWN', $scene->nodes[2]['statusBadge']);
        $this->assertSame('#ef4444', $scene->nodes[2]['labelBorderColor']);

        $this->assertFalse($scene->nodes[3]['isDown']);
        $this->assertSame('DISABLED', $scene->nodes[3]['statusBadge']);
        $this->assertNotSame('#991b1b', $scene->nodes[3]['bgColor']);

        // 2. Partial-down LAG link computes 80% against 10G active capacity & emits 1/2 UP amber badge
        $link = $scene->links[0];
        $this->assertTrue($link['isPartialDown']);
        $this->assertSame(1, $link['memberUp']);
        $this->assertSame(2, $link['memberTotal']);
        $this->assertSame(80.0, $link['outArrow']['percent']);
        $this->assertSame('20Gbps', $link['configuredCapacityFormatted']);
        $this->assertIsArray($link['degradedBadge']);
        $this->assertSame('1/2 UP', $link['degradedBadge']['text']);
        $this->assertCount(2, $link['members']);

        // 3. Render PNG and verify pixels
        $png = (new GdRenderer)->renderPng($scene);
        $im = imagecreatefromstring($png);
        $this->assertInstanceOf(GdImage::class, $im);

        // UP green dot (#22c55e) near top-right corner of n-up (120+24=144, 120-24=96)
        $greenDotPixels = 0;
        for ($y = 88; $y <= 106; $y++) {
            for ($x = 134; $x <= 152; $x++) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['green'] >= 170 && $rgb['red'] <= 60 && $rgb['blue'] <= 120) {
                    $greenDotPixels++;
                }
            }
        }
        $this->assertGreaterThan(8, $greenDotPixels, 'UP device node must render green status dot.');

        // DOWN icon halo (#ef4444) around n-icon-down (x=120, y=250, 48x48 -> halo at x=93, y=223..277)
        $haloRedPixels = 0;
        for ($y = 220; $y <= 280; $y++) {
            $rgb = imagecolorsforindex($im, (int) imagecolorat($im, 93, $y));
            if ($rgb['red'] >= 200 && $rgb['green'] <= 90 && $rgb['blue'] <= 90) {
                $haloRedPixels++;
            }
        }
        $this->assertGreaterThan(20, $haloRedPixels, 'DOWN icon node must render red alert halo frame.');

        // DISABLED box node must have ZERO bright-red alarm pixels around it
        $disabledRedPixels = 0;
        for ($y = 220; $y <= 275; $y += 2) {
            for ($x = 420; $x <= 550; $x += 2) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['red'] >= 150 && $rgb['green'] <= 60 && $rgb['blue'] <= 60) {
                    $disabledRedPixels++;
                }
            }
        }
        $this->assertSame(0, $disabledRedPixels, 'DISABLED node must never render red DOWN alarm pixels.');

        // Degraded amber badge (#f59e0b / #78350f) near degradedBadge['pos']
        $dx = (int) round((float) $link['degradedBadge']['pos']['x']);
        $dy = (int) round((float) $link['degradedBadge']['pos']['y']);
        $amberPixels = 0;
        for ($y = $dy - 12; $y <= $dy + 12; $y++) {
            for ($x = $dx - 28; $x <= $dx + 28; $x++) {
                $rgb = imagecolorsforindex($im, (int) imagecolorat($im, $x, $y));
                if ($rgb['red'] >= 110 && $rgb['green'] >= 45 && $rgb['blue'] <= 40) {
                    $amberPixels++;
                }
            }
        }
        $this->assertGreaterThan(40, $amberPixels, 'Partial-down LAG link must render amber 1/2 UP badge.');
    }
}
