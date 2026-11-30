<?php

declare(strict_types=1);

namespace BadRush\Weathermap\Geometry;

use BadRush\Weathermap\Document\NodeDef;

final class NodeLayout
{
    public static function approxLabelWidth(string $text, int $fontSize, bool $bold = true): int
    {
        if ($text === '') {
            return 0;
        }
        $factor = $bold ? 0.64 : 0.6;

        return max(8, (int) ceil(mb_strlen($text) * $fontSize * $factor));
    }

    public static function isIconNode(NodeDef $node): bool
    {
        return in_array(
            $node->iconType,
            [NodeDef::ICON_BUILTIN, NodeDef::ICON_ASSET, NodeDef::ICON_DEVICE_OS],
            true,
        );
    }

    /**
     * @return array{width: int, height: int}
     */
    public static function effectiveDimensions(NodeDef $node): array
    {
        $trimmedOffset = strtoupper(trim($node->labelOffset));
        $isCenteredLabel = $trimmedOffset === '' || $trimmedOffset === 'C';

        if (! self::isIconNode($node) && $node->autoWidth && $node->label !== '' && $isCenteredLabel) {
            $neededWidth = self::approxLabelWidth($node->label, $node->labelFontSize, true) + 20;
            $width = min(512, max($node->iconWidth, $neededWidth));

            return [
                'width' => $width,
                'height' => $node->iconHeight,
            ];
        }

        return [
            'width' => $node->iconWidth,
            'height' => $node->iconHeight,
        ];
    }

    public static function shouldRenderLabelPill(NodeDef $node): bool
    {
        if ($node->label === '' || $node->labelBgColor === null) {
            return false;
        }
        if (self::isIconNode($node)) {
            return true;
        }

        $trimmedOffset = strtoupper(trim($node->labelOffset));

        return $trimmedOffset !== '' && $trimmedOffset !== 'C';
    }

    /**
     * @return array{width: int, height: int}
     */
    public static function labelPillDimensions(string $label, int $fontSize): array
    {
        return [
            'width' => max(24, self::approxLabelWidth($label, $fontSize, true) + 22),
            'height' => $fontSize + 8,
        ];
    }
}
