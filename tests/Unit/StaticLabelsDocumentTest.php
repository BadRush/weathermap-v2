<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Tests\Unit;

use BadRush\Weathermap\Data\StaticSource;
use BadRush\Weathermap\Data\TargetResolver;
use BadRush\Weathermap\Document\AnnotationDef;
use BadRush\Weathermap\Document\DocumentValidator;
use BadRush\Weathermap\Document\LinkDef;
use BadRush\Weathermap\Document\LinkEndpoint;
use BadRush\Weathermap\Document\MapDocument;
use BadRush\Weathermap\Document\NodeDef;
use BadRush\Weathermap\Render\SceneBuilder;
use PHPUnit\Framework\TestCase;

final class StaticLabelsDocumentTest extends TestCase
{
    public function test_serializes_and_restores_link_static_badges_and_annotations(): void
    {
        $doc = new MapDocument(
            nodes: [
                new NodeDef('r1', 'Core-1', 100.0, 100.0),
                new NodeDef('r2', 'Core-2', 400.0, 100.0),
            ],
            links: [
                new LinkDef(
                    id: 'l1',
                    a: new LinkEndpoint('r1'),
                    b: new LinkEndpoint('r2'),
                    staticLabel: 'Telkom Astinet 10G',
                    staticLabelPos: 0.45,
                    staticLabelOffsetX: 12.0,
                    staticLabelOffsetY: -24.0,
                    staticLabelFontSize: 11,
                    staticLabelBgColor: '#111827',
                    staticLabelTextColor: '#f8fafc',
                    vendorIconAssetId: 42,
                    vendorIconSize: 20,
                ),
            ],
            annotations: [
                new AnnotationDef(
                    id: 'ann1',
                    text: "DC Jakarta\r\nISP Primary",
                    x: 150.0,
                    y: 260.0,
                    style: AnnotationDef::STYLE_CARD,
                    align: AnnotationDef::ALIGN_CENTER,
                    fontSize: 14,
                    textColor: '#ffffff',
                    bgColor: '#0f172a',
                    borderColor: '#38bdf8',
                    iconAssetId: 42,
                    iconPosition: AnnotationDef::ICON_TOP,
                    iconSize: 32,
                    infoUrl: 'https://status.example.com',
                ),
            ],
        );

        $array = $doc->toArray();
        $this->assertSame([], DocumentValidator::validate($array));

        $restored = MapDocument::fromArray($array);
        $this->assertCount(1, $restored->links);
        $this->assertSame('Telkom Astinet 10G', $restored->links[0]->staticLabel);
        $this->assertSame(42, $restored->links[0]->vendorIconAssetId);
        $this->assertSame(20, $restored->links[0]->vendorIconSize);
        $this->assertSame(-24.0, $restored->links[0]->staticLabelOffsetY);

        $this->assertCount(1, $restored->annotations);
        $this->assertSame("DC Jakarta\nISP Primary", $restored->annotations[0]->text);
        $this->assertSame(AnnotationDef::ICON_TOP, $restored->annotations[0]->iconPosition);
        $this->assertSame(42, $restored->annotations[0]->iconAssetId);
    }

    public function test_validator_rejects_unsafe_annotation_urls_duplicate_ids_and_invalid_colors(): void
    {
        $payload = [
            'nodes' => [
                ['id' => 'n1'],
                ['id' => 'n2'],
            ],
            'links' => [
                [
                    'id' => 'l1',
                    'a' => ['nodeId' => 'n1'],
                    'b' => ['nodeId' => 'n2'],
                    'staticLabelBgColor' => 'not-a-hex',
                ],
            ],
            'annotations' => [
                [
                    'id' => 'note1',
                    'text' => 'XSS test',
                    'infoUrl' => 'javascript:alert(1)',
                    'textColor' => 'red',
                ],
                [
                    'id' => 'note1',
                    'text' => 'Duplicate ID',
                ],
            ],
        ];

        $errors = DocumentValidator::validate($payload);
        $joined = implode("\n", $errors);

        $this->assertStringContainsString('links[0].staticLabelBgColor', $joined);
        $this->assertStringContainsString('annotations[0].infoUrl', $joined);
        $this->assertStringContainsString('annotations[0].textColor', $joined);
        $this->assertStringContainsString("Duplicate annotation id 'note1'", $joined);
    }

    public function test_scene_builder_formats_timestamp_in_wib_by_default_and_supports_overrides(): void
    {
        $doc = MapDocument::empty('Timezone Check');
        $builder = new SceneBuilder(new TargetResolver([new StaticSource]));

        // 2025-10-09 08:53:20 UTC == 2025-10-09 15:53:20 WIB (Asia/Jakarta, UTC+7)
        $wibScene = $builder->build($doc, now: 1_760_000_000);
        $this->assertSame('Updated: 2025-10-09 15:53:20 WIB', $wibScene->timestampText);

        // Explicit WITA override
        $witaScene = $builder->build($doc, now: 1_760_000_000, timezone: 'Asia/Makassar');
        $this->assertSame('Updated: 2025-10-09 16:53:20 WITA', $witaScene->timestampText);

        // Invalid timezone safely falls back to WIB instead of throwing
        $fallbackScene = $builder->build($doc, now: 1_760_000_000, timezone: 'Invalid/Timezone');
        $this->assertSame('Updated: 2025-10-09 15:53:20 WIB', $fallbackScene->timestampText);
    }

    public function test_link_defaults_use_width_5_and_auto_bits_while_preserving_explicit_legacy_values(): void
    {
        $constructed = new LinkDef('l-default', new LinkEndpoint('n1'), new LinkEndpoint('n2'));
        $this->assertSame(5.0, $constructed->width);
        $this->assertSame(LinkDef::BWLABEL_BITS, $constructed->bwLabel);

        $fromMinimal = LinkDef::fromArray([
            'id' => 'l-min',
            'a' => ['nodeId' => 'n1'],
            'b' => ['nodeId' => 'n2'],
        ]);
        $this->assertSame(5.0, $fromMinimal->width);
        $this->assertSame(LinkDef::BWLABEL_BITS, $fromMinimal->bwLabel);

        $legacy = LinkDef::fromArray([
            'id' => 'l-legacy',
            'a' => ['nodeId' => 'n1'],
            'b' => ['nodeId' => 'n2'],
            'width' => 7,
            'bwLabel' => 'percent',
        ]);
        $this->assertSame(7.0, $legacy->width);
        $this->assertSame(LinkDef::BWLABEL_PERCENT, $legacy->bwLabel);
    }

    public function test_validator_rejects_invalid_canvas_title_and_timestamp_colors(): void
    {
        $errors = DocumentValidator::validate([
            'canvas' => [
                'width' => 1000,
                'height' => 640,
                'bgColor' => '#0f172a',
                'titleColor' => 'not-a-color',
                'timestampColor' => '#12345',
            ],
            'nodes' => [],
            'links' => [],
        ]);
        $joined = implode("\n", $errors);
        $this->assertStringContainsString('canvas.titleColor', $joined);
        $this->assertStringContainsString('canvas.timestampColor', $joined);
    }

    public function test_node_auto_width_builtin_icons_and_nullable_label_pill_colors_round_trip(): void
    {
        $defaultNode = new NodeDef('n-def', 'Core Router', 100.0, 200.0);
        $this->assertTrue($defaultNode->autoWidth);
        $this->assertNull($defaultNode->builtinIcon);
        $this->assertSame('#0f172a', $defaultNode->labelBgColor);
        $this->assertSame('#334155', $defaultNode->labelBorderColor);

        $builtinNode = NodeDef::fromArray([
            'id' => 'n-fw',
            'label' => 'FW-PERIMETER-01',
            'x' => 250,
            'y' => 180,
            'iconType' => NodeDef::ICON_BUILTIN,
            'builtinIcon' => 'firewall',
            'autoWidth' => false,
            'labelOffset' => 'S',
            'labelBgColor' => '#111827',
            'labelBorderColor' => '#38bdf8',
        ]);
        $this->assertSame(NodeDef::ICON_BUILTIN, $builtinNode->iconType);
        $this->assertSame('firewall', $builtinNode->builtinIcon);
        $this->assertFalse($builtinNode->autoWidth);
        $this->assertSame('#111827', $builtinNode->labelBgColor);
        $this->assertSame('#38bdf8', $builtinNode->labelBorderColor);

        $restoredBuiltin = NodeDef::fromArray($builtinNode->toArray());
        $this->assertSame('firewall', $restoredBuiltin->builtinIcon);
        $this->assertFalse($restoredBuiltin->autoWidth);

        // Unknown builtinIcon safely falls back to 'router'
        $fallbackBuiltin = NodeDef::fromArray([
            'id' => 'n-unk',
            'label' => 'RTR',
            'iconType' => 'builtin',
            'builtinIcon' => 'non-existent-icon',
        ]);
        $this->assertSame('router', $fallbackBuiltin->builtinIcon);

        // Explicit null or empty string (from ConvertEmptyStringsToNull) keeps pill disabled (null)
        $transparentPill = NodeDef::fromArray([
            'id' => 'n-plain',
            'label' => 'Plain Node',
            'labelBgColor' => null,
            'labelBorderColor' => '',
        ]);
        $this->assertNull($transparentPill->labelBgColor);
        $this->assertNull($transparentPill->labelBorderColor);
        $this->assertSame([], DocumentValidator::validate([
            'nodes' => [$transparentPill->toArray()],
            'links' => [],
        ]));

        // Invalid hex strings on node colors are rejected
        $badNodeErrors = DocumentValidator::validate([
            'nodes' => [
                [
                    'id' => 'n-bad',
                    'labelBgColor' => 'not-hex',
                    'labelBorderColor' => '#12345',
                ],
            ],
            'links' => [],
        ]);
        $joinedBad = implode("\n", $badNodeErrors);
        $this->assertStringContainsString('nodes[0].labelBgColor', $joinedBad);
        $this->assertStringContainsString('nodes[0].labelBorderColor', $joinedBad);
    }

    public function test_link_lacp_bundle_style_and_members_round_trip_and_clamp(): void
    {
        $defaultLink = new LinkDef('l-def', new LinkEndpoint('n1'), new LinkEndpoint('n2'));
        $this->assertSame(LinkDef::BUNDLE_NONE, $defaultLink->bundleStyle);
        $this->assertNull($defaultLink->bundleMembers);

        $ringLink = LinkDef::fromArray([
            'id' => 'l-ring',
            'a' => ['nodeId' => 'n1'],
            'b' => ['nodeId' => 'n2'],
            'bundleStyle' => LinkDef::BUNDLE_RING,
            'bundleMembers' => 4,
        ]);
        $this->assertSame(LinkDef::BUNDLE_RING, $ringLink->bundleStyle);
        $this->assertSame(4, $ringLink->bundleMembers);
        $this->assertSame(4, LinkDef::fromArray($ringLink->toArray())->bundleMembers);

        $clampedLow = LinkDef::fromArray([
            'id' => 'l-low',
            'a' => ['nodeId' => 'n1'],
            'b' => ['nodeId' => 'n2'],
            'bundleStyle' => 'slash',
            'bundleMembers' => 1,
        ]);
        $this->assertSame(LinkDef::BUNDLE_SLASH, $clampedLow->bundleStyle);
        $this->assertSame(2, $clampedLow->bundleMembers);

        $clampedHigh = LinkDef::fromArray([
            'id' => 'l-high',
            'a' => ['nodeId' => 'n1'],
            'b' => ['nodeId' => 'n2'],
            'bundleStyle' => 'double',
            'bundleMembers' => 99,
        ]);
        $this->assertSame(LinkDef::BUNDLE_DOUBLE, $clampedHigh->bundleStyle);
        $this->assertSame(32, $clampedHigh->bundleMembers);
    }
}
