<script setup lang="ts">
import { computed, type CSSProperties } from 'vue';
import type { Scene, SceneAnnotation, SceneLink, SceneNode } from '../shared/types';
import { nodeLabelPillDimensions, polygonToSvgPoints } from '../shared/geometry';
import { layoutAnnotation, layoutStaticBadge } from '../shared/layout';
import { isSafeNavigateUrl, parseSubmapId } from '../shared/utils';

const props = defineProps<{
    scene: Scene;
    zoom?: number;
    fitMode?: 'contain' | 'kiosk';
}>();

const emit = defineEmits<{
    (e: 'hover-link', payload: { link: SceneLink; event: MouseEvent } | null): void;
    (e: 'hover-node', payload: { node: SceneNode; event: MouseEvent } | null): void;
}>();

const viewBox = computed(() => `0 0 ${props.scene.canvas.width} ${props.scene.canvas.height}`);

const svgStyle = computed<CSSProperties>(() => {
    if (props.zoom !== undefined && props.zoom > 0) {
        return {
            width: `${Math.round(props.scene.canvas.width * props.zoom)}px`,
            height: `${Math.round(props.scene.canvas.height * props.zoom)}px`,
            maxWidth: 'none',
            maxHeight: 'none',
        };
    }
    if (props.fitMode === 'kiosk') {
        return {
            width: '100%',
            height: '100%',
            maxWidth: '100%',
            maxHeight: '100%',
        };
    }
    return {
        width: `${props.scene.canvas.width}px`,
        maxWidth: '100%',
        height: 'auto',
        aspectRatio: `${props.scene.canvas.width} / ${props.scene.canvas.height}`,
    };
});

const sceneAnnotations = computed(() => {
    const items = props.scene.annotations ?? [];
    return items.map((ann) => ({
        ann,
        layout: layoutAnnotation({
            lines: ann.lines,
            style: ann.style,
            align: ann.align,
            fontSize: ann.fontSize,
            hasIcon: Boolean(ann.iconAssetUrl),
            iconPosition: ann.iconPosition,
            iconSize: ann.iconSize,
        }),
    }));
});

const legendBox = computed(() => {
    const leg = props.scene.legend;
    if (!leg || leg.stops.length === 0) return null;
    const pad = 10;
    const headerH = 22;
    if (leg.style === 'horizontal') {
        const barW = 240;
        const barH = 16;
        return {
            width: barW + pad * 2,
            height: headerH + barH + 26,
            barW,
            barH,
            pad,
            headerH,
        };
    }
    return {
        width: 154,
        height: headerH + leg.stops.length * 17 + pad,
        rowH: 17,
        swatchW: 22,
        pad,
        headerH,
    };
});

function openUrl(url: string | null): void {
    if (!url) return;
    const trimmed = url.trim();
    if (isSafeNavigateUrl(trimmed)) {
        window.location.assign(trimmed);
    }
}

function approxLabelWidth(text: string, fontSize: number): number {
    return Math.max(24, text.length * (fontSize * 0.65) + 10);
}

function getStaticBadgeLayout(link: SceneLink) {
    const badge = link.staticBadge;
    if (!badge) return null;
    return layoutStaticBadge(
        badge.pos.x,
        badge.pos.y,
        badge.text,
        badge.fontSize,
        Boolean(badge.iconAssetUrl),
        badge.iconSize,
    );
}

function onAnnotationClick(ann: SceneAnnotation): void {
    openUrl(ann.infoUrl);
}
</script>

<template>
    <svg
        :width="scene.canvas.width"
        :height="scene.canvas.height"
        :viewBox="viewBox"
        class="wm-scene-svg"
        role="img"
        :aria-label="scene.canvas.title || 'Network Weathermap'"
        preserveAspectRatio="xMidYMid meet"
        :style="svgStyle"
    >
        <defs>
            <template v-if="scene.legend">
                <linearGradient
                    v-for="(stop, idx) in scene.legend.stops"
                    :id="`wm-leg-grad-${idx}`"
                    :key="idx"
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="0%"
                >
                    <stop offset="0%" :stop-color="stop.color1" />
                    <stop offset="100%" :stop-color="stop.color2 ?? stop.color1" />
                </linearGradient>
            </template>
        </defs>

        <!-- Canvas background -->
        <rect
            x="0"
            y="0"
            :width="scene.canvas.width"
            :height="scene.canvas.height"
            :fill="scene.canvas.bgColor"
        />
        <image
            v-if="scene.canvas.backgroundAssetUrl"
            :href="scene.canvas.backgroundAssetUrl"
            x="0"
            y="0"
            :width="scene.canvas.width"
            :height="scene.canvas.height"
            preserveAspectRatio="none"
        />

        <!-- Links -->
        <g v-for="link in scene.links" :key="link.id" class="wm-link-group">
            <g
                :data-scene-link-id="link.id"
                :style="{ cursor: link.infoUrl ? 'pointer' : 'default' }"
                @mouseenter="emit('hover-link', { link, event: $event })"
                @mousemove="emit('hover-link', { link, event: $event })"
                @mouseleave="emit('hover-link', null)"
                @click="openUrl(link.infoUrl)"
            >
                <polygon
                    v-if="link.outArrow.polygon.length >= 3"
                    :points="polygonToSvgPoints(link.outArrow.polygon)"
                    :fill="link.outArrow.color"
                    :stroke="link.outlineColor"
                    stroke-width="1"
                    stroke-linejoin="round"
                />
                <polygon
                    v-if="link.inArrow.polygon.length >= 3"
                    :points="polygonToSvgPoints(link.inArrow.polygon)"
                    :fill="link.inArrow.color"
                    :stroke="link.outlineColor"
                    stroke-width="1"
                    stroke-linejoin="round"
                />

                <!-- LACP / Link Aggregation Bundle Marker -->
                <g v-if="link.bundleMarker" data-testid="link-bundle-marker" pointer-events="none">
                    <template v-if="link.bundleMarker.style === 'ring' && link.bundleMarker.ringPolygon.length >= 3">
                        <polygon
                            :points="polygonToSvgPoints(link.bundleMarker.ringPolygon)"
                            fill="none"
                            :stroke="link.outlineColor"
                            stroke-width="4"
                            stroke-linejoin="round"
                        />
                        <polygon
                            :points="polygonToSvgPoints(link.bundleMarker.ringPolygon)"
                            fill="none"
                            stroke="#38bdf8"
                            stroke-width="2"
                            stroke-linejoin="round"
                        />
                    </template>
                    <template v-else-if="link.bundleMarker.style === 'slash'">
                        <g v-for="(tick, tIdx) in link.bundleMarker.slashes" :key="`slash-${tIdx}`">
                            <line
                                :x1="tick.a.x"
                                :y1="tick.a.y"
                                :x2="tick.b.x"
                                :y2="tick.b.y"
                                :stroke="link.outlineColor"
                                stroke-width="4"
                                stroke-linecap="round"
                            />
                            <line
                                :x1="tick.a.x"
                                :y1="tick.a.y"
                                :x2="tick.b.x"
                                :y2="tick.b.y"
                                stroke="#f8fafc"
                                stroke-width="2"
                                stroke-linecap="round"
                            />
                        </g>
                    </template>
                    <template v-else-if="link.bundleMarker.style === 'double'">
                        <polyline
                            v-for="(seam, sIdx) in link.bundleMarker.seams"
                            :key="`seam-${sIdx}`"
                            :points="polygonToSvgPoints(seam)"
                            fill="none"
                            :stroke="link.outlineColor"
                            stroke-width="1.6"
                            stroke-linecap="round"
                            stroke-linejoin="round"
                        />
                    </template>

                    <g v-if="link.bundleMarker.memberText && link.bundleMarker.memberPos">
                        <rect
                            :x="link.bundleMarker.memberPos.x - approxLabelWidth(link.bundleMarker.memberText, Math.max(7, link.bwFontSize - 1)) / 2"
                            :y="link.bundleMarker.memberPos.y - (Math.max(7, link.bwFontSize - 1) + 5) / 2"
                            :width="approxLabelWidth(link.bundleMarker.memberText, Math.max(7, link.bwFontSize - 1))"
                            :height="Math.max(7, link.bwFontSize - 1) + 5"
                            rx="3"
                            fill="#0f172a"
                            :stroke="link.outlineColor"
                            stroke-width="0.9"
                        />
                        <text
                            :x="link.bundleMarker.memberPos.x"
                            :y="link.bundleMarker.memberPos.y"
                            text-anchor="middle"
                            dominant-baseline="central"
                            :font-size="Math.max(7, link.bwFontSize - 1)"
                            font-weight="700"
                            fill="#bae6fd"
                            font-family="WeathermapSans, sans-serif"
                        >
                            {{ link.bundleMarker.memberText }}
                        </text>
                    </g>
                </g>

                <!-- Partial-Down LAG Degraded Badge (e.g. 1/2 UP) -->
                <g v-if="link.degradedBadge && link.degradedBadge.text" data-testid="link-degraded-badge">
                    <rect
                        :x="link.degradedBadge.pos.x - approxLabelWidth(link.degradedBadge.text, Math.max(7, link.bwFontSize - 1)) / 2"
                        :y="link.degradedBadge.pos.y - (Math.max(7, link.bwFontSize - 1) + 6) / 2"
                        :width="approxLabelWidth(link.degradedBadge.text, Math.max(7, link.bwFontSize - 1))"
                        :height="Math.max(7, link.bwFontSize - 1) + 6"
                        rx="4"
                        fill="#78350f"
                        stroke="#f59e0b"
                        stroke-width="1.2"
                    />
                    <text
                        :x="link.degradedBadge.pos.x"
                        :y="link.degradedBadge.pos.y"
                        text-anchor="middle"
                        dominant-baseline="central"
                        :font-size="Math.max(7, link.bwFontSize - 1)"
                        font-weight="700"
                        fill="#fef3c7"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ link.degradedBadge.text }}
                    </text>
                </g>

                <!-- Outbound bandwidth label pill -->
                <g v-if="link.outArrow.label">
                    <rect
                        :x="link.outArrow.labelPos.x - approxLabelWidth(link.outArrow.label, link.bwFontSize) / 2"
                        :y="link.outArrow.labelPos.y - (link.bwFontSize + 6) / 2"
                        :width="approxLabelWidth(link.outArrow.label, link.bwFontSize)"
                        :height="link.bwFontSize + 6"
                        rx="3"
                        :fill="link.outArrow.color"
                        :stroke="link.outlineColor"
                        stroke-width="1"
                    />
                    <text
                        :x="link.outArrow.labelPos.x"
                        :y="link.outArrow.labelPos.y"
                        text-anchor="middle"
                        dominant-baseline="central"
                        :font-size="link.bwFontSize"
                        font-weight="700"
                        :fill="link.outArrow.labelTextColor"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ link.outArrow.label }}
                    </text>
                </g>

                <!-- Inbound bandwidth label pill -->
                <g v-if="link.inArrow.label">
                    <rect
                        :x="link.inArrow.labelPos.x - approxLabelWidth(link.inArrow.label, link.bwFontSize) / 2"
                        :y="link.inArrow.labelPos.y - (link.bwFontSize + 6) / 2"
                        :width="approxLabelWidth(link.inArrow.label, link.bwFontSize)"
                        :height="link.bwFontSize + 6"
                        rx="3"
                        :fill="link.inArrow.color"
                        :stroke="link.outlineColor"
                        stroke-width="1"
                    />
                    <text
                        :x="link.inArrow.labelPos.x"
                        :y="link.inArrow.labelPos.y"
                        text-anchor="middle"
                        dominant-baseline="central"
                        :font-size="link.bwFontSize"
                        font-weight="700"
                        :fill="link.inArrow.labelTextColor"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ link.inArrow.label }}
                    </text>
                </g>

                <!-- Optional Direction Comments -->
                <g v-if="link.outComment && link.outCommentPos">
                    <rect
                        :x="link.outCommentPos.x - approxLabelWidth(link.outComment, Math.max(7, link.bwFontSize - 1)) / 2"
                        :y="link.outCommentPos.y - (Math.max(7, link.bwFontSize - 1) + 5) / 2"
                        :width="approxLabelWidth(link.outComment, Math.max(7, link.bwFontSize - 1))"
                        :height="Math.max(7, link.bwFontSize - 1) + 5"
                        rx="3"
                        fill="#0f172a"
                        :stroke="link.outlineColor"
                        stroke-width="0.8"
                    />
                    <text
                        :x="link.outCommentPos.x"
                        :y="link.outCommentPos.y"
                        text-anchor="middle"
                        dominant-baseline="central"
                        :font-size="Math.max(7, link.bwFontSize - 1)"
                        font-weight="600"
                        fill="#cbd5e1"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ link.outComment }}
                    </text>
                </g>
                <g v-if="link.inComment && link.inCommentPos">
                    <rect
                        :x="link.inCommentPos.x - approxLabelWidth(link.inComment, Math.max(7, link.bwFontSize - 1)) / 2"
                        :y="link.inCommentPos.y - (Math.max(7, link.bwFontSize - 1) + 5) / 2"
                        :width="approxLabelWidth(link.inComment, Math.max(7, link.bwFontSize - 1))"
                        :height="Math.max(7, link.bwFontSize - 1) + 5"
                        rx="3"
                        fill="#0f172a"
                        :stroke="link.outlineColor"
                        stroke-width="0.8"
                    />
                    <text
                        :x="link.inCommentPos.x"
                        :y="link.inCommentPos.y"
                        text-anchor="middle"
                        dominant-baseline="central"
                        :font-size="Math.max(7, link.bwFontSize - 1)"
                        font-weight="600"
                        fill="#cbd5e1"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ link.inComment }}
                    </text>
                </g>

                <!-- Static Vendor / Circuit Badge -->
                <template v-if="link.staticBadge">
                    <g v-for="badgeLayout in [getStaticBadgeLayout(link)]" :key="`${link.id}-badge`">
                        <template v-if="badgeLayout">
                            <rect
                                :x="badgeLayout.boxX"
                                :y="badgeLayout.boxY"
                                :width="badgeLayout.boxW"
                                :height="badgeLayout.boxH"
                                rx="4"
                                :fill="link.staticBadge.bgColor"
                                :stroke="link.staticBadge.borderColor"
                                stroke-width="1"
                            />
                            <image
                                v-if="badgeLayout.hasIcon && link.staticBadge.iconAssetUrl"
                                :href="link.staticBadge.iconAssetUrl"
                                :x="badgeLayout.iconX"
                                :y="badgeLayout.iconY"
                                :width="badgeLayout.iconSize"
                                :height="badgeLayout.iconSize"
                                preserveAspectRatio="xMidYMid meet"
                            />
                            <text
                                v-if="badgeLayout.hasText"
                                :x="badgeLayout.textX"
                                :y="badgeLayout.textY"
                                text-anchor="middle"
                                dominant-baseline="central"
                                :font-size="link.staticBadge.fontSize"
                                font-weight="700"
                                :fill="link.staticBadge.textColor"
                                font-family="WeathermapSans, sans-serif"
                            >
                                {{ link.staticBadge.text }}
                            </text>
                        </template>
                    </g>
                </template>
            </g>
        </g>

        <!-- Nodes -->
        <g
            v-for="node in scene.nodes"
            :key="node.id"
            :data-scene-node-id="node.id"
            :style="{ cursor: node.infoUrl ? 'pointer' : 'default' }"
            @mouseenter="emit('hover-node', { node, event: $event })"
            @mousemove="emit('hover-node', { node, event: $event })"
            @mouseleave="emit('hover-node', null)"
            @click="openUrl(node.infoUrl)"
        >
            <rect
                v-if="node.statusHalo === 'down'"
                data-testid="node-status-halo"
                :x="node.x - node.iconWidth / 2 - 3"
                :y="node.y - node.iconHeight / 2 - 3"
                :width="node.iconWidth + 6"
                :height="node.iconHeight + 6"
                rx="8"
                fill="rgba(239, 68, 68, 0.16)"
                stroke="#ef4444"
                stroke-width="2"
                stroke-dasharray="5 3"
            />
            <image
                v-if="(node.iconType === 'asset' || node.iconType === 'builtin' || node.iconType === 'device-os') && node.iconAssetUrl"
                :href="node.iconAssetUrl"
                :x="node.x - node.iconWidth / 2"
                :y="node.y - node.iconHeight / 2"
                :width="node.iconWidth"
                :height="node.iconHeight"
                preserveAspectRatio="xMidYMid meet"
            />
            <ellipse
                v-else-if="node.iconType === 'shape:round'"
                :cx="node.x"
                :cy="node.y"
                :rx="node.iconWidth / 2"
                :ry="node.iconHeight / 2"
                :fill="node.bgColor"
                :stroke="node.outlineColor"
                stroke-width="1.5"
            />
            <rect
                v-else
                :x="node.x - node.iconWidth / 2"
                :y="node.y - node.iconHeight / 2"
                :width="node.iconWidth"
                :height="node.iconHeight"
                rx="6"
                :fill="node.bgColor"
                :stroke="node.outlineColor"
                stroke-width="1.5"
            />

            <rect
                v-if="node.label && node.showLabelPill && node.labelBgColor"
                data-testid="node-label-pill"
                :x="node.labelPos.x - nodeLabelPillDimensions(node.label, node.labelFontSize).width / 2"
                :y="node.labelPos.y - nodeLabelPillDimensions(node.label, node.labelFontSize).height / 2"
                :width="nodeLabelPillDimensions(node.label, node.labelFontSize).width"
                :height="nodeLabelPillDimensions(node.label, node.labelFontSize).height"
                rx="4"
                :fill="node.labelBgColor"
                :stroke="node.labelBorderColor ?? 'none'"
                :stroke-width="node.labelBorderColor ? 1 : 0"
            />
            <text
                v-if="node.label"
                :x="node.labelPos.x"
                :y="node.labelPos.y"
                text-anchor="middle"
                dominant-baseline="central"
                :font-size="node.labelFontSize"
                font-weight="700"
                :fill="node.labelColor"
                font-family="WeathermapSans, sans-serif"
            >
                {{ node.label }}
            </text>

            <!-- Live LibreNMS Device Status Corner Badge (DOWN / DISABLED) or UP Dot -->
            <g v-if="node.statusBadge === 'DOWN' || node.statusBadge === 'DISABLED'" data-testid="node-status-badge">
                <rect
                    :x="node.x + node.iconWidth / 2 - 4 - approxLabelWidth(node.statusBadge, 7) / 2"
                    :y="node.y - node.iconHeight / 2 - 2 - 7"
                    :width="approxLabelWidth(node.statusBadge, 7)"
                    height="14"
                    rx="4"
                    :fill="node.statusBadge === 'DOWN' ? '#dc2626' : '#334155'"
                    :stroke="node.statusBadge === 'DOWN' ? '#fca5a5' : '#64748b'"
                    stroke-width="1"
                />
                <text
                    :x="node.x + node.iconWidth / 2 - 4"
                    :y="node.y - node.iconHeight / 2 - 2"
                    text-anchor="middle"
                    dominant-baseline="central"
                    font-size="7"
                    font-weight="700"
                    :fill="node.statusBadge === 'DOWN' ? '#ffffff' : '#cbd5e1'"
                    font-family="WeathermapSans, sans-serif"
                >
                    {{ node.statusBadge }}
                </text>
            </g>
            <circle
                v-else-if="node.statusDot === 'up'"
                data-testid="node-status-dot"
                :cx="node.x + node.iconWidth / 2 - 2"
                :cy="node.y - node.iconHeight / 2 + 2"
                r="4"
                fill="#22c55e"
                stroke="#0f172a"
                stroke-width="1.5"
            />
        </g>

        <!-- Free-Floating Static Labels (Annotations) -->
        <g
            v-for="item in sceneAnnotations"
            :key="item.ann.id"
            :transform="`translate(${item.ann.x}, ${item.ann.y})`"
            :style="{ cursor: item.ann.infoUrl ? 'pointer' : 'default' }"
            @click="onAnnotationClick(item.ann)"
        >
            <title v-if="item.ann.infoUrl">
                {{ parseSubmapId(item.ann.infoUrl) ? 'Open submap' : 'Open link' }}
            </title>
            <rect
                v-if="item.ann.style === 'card'"
                x="0"
                y="0"
                :width="item.layout.boxW"
                :height="item.layout.boxH"
                rx="6"
                :fill="item.ann.bgColor"
                :stroke="item.ann.borderColor"
                stroke-width="1"
            />
            <image
                v-if="item.layout.hasIcon && item.ann.iconAssetUrl"
                :href="item.ann.iconAssetUrl"
                :x="item.layout.iconX"
                :y="item.layout.iconY"
                :width="item.layout.iconSize"
                :height="item.layout.iconSize"
                preserveAspectRatio="xMidYMid meet"
            />
            <template v-if="item.layout.hasText">
                <text
                    v-for="(line, lineIdx) in item.ann.lines"
                    :key="lineIdx"
                    :x="item.layout.textX"
                    :y="item.layout.textStartY + lineIdx * item.layout.lineHeight"
                    :text-anchor="item.layout.textAnchor"
                    dominant-baseline="central"
                    :font-size="item.ann.fontSize"
                    :fill="item.ann.textColor"
                    font-family="WeathermapSans, sans-serif"
                >
                    {{ line }}
                </text>
            </template>
        </g>

        <!-- Legend -->
        <g v-if="scene.legend && legendBox" :transform="`translate(${scene.legend.x}, ${scene.legend.y})`">
            <rect
                x="0"
                y="0"
                :width="legendBox.width"
                :height="legendBox.height"
                rx="6"
                :fill="scene.legend.bgColor"
                :stroke="scene.legend.outlineColor"
                stroke-width="1"
            />
            <text
                :x="legendBox.pad"
                y="18"
                :font-size="scene.legend.fontSize"
                font-weight="700"
                :fill="scene.legend.textColor"
                font-family="WeathermapSans, sans-serif"
            >
                {{ scene.legend.title }}
            </text>

            <template v-if="scene.legend.style === 'horizontal'">
                <rect
                    v-for="(_stop, idx) in scene.legend.stops"
                    :key="idx"
                    :x="legendBox.pad + (idx * (legendBox.barW ?? 240)) / scene.legend.stops.length"
                    :y="legendBox.headerH + 4"
                    :width="(legendBox.barW ?? 240) / scene.legend.stops.length + 0.5"
                    :height="legendBox.barH ?? 16"
                    :fill="`url(#wm-leg-grad-${idx})`"
                />
                <rect
                    :x="legendBox.pad"
                    :y="legendBox.headerH + 4"
                    :width="legendBox.barW ?? 240"
                    :height="legendBox.barH ?? 16"
                    fill="none"
                    :stroke="scene.legend.outlineColor"
                    stroke-width="1"
                />
                <text
                    :x="legendBox.pad"
                    :y="legendBox.height - 6"
                    :font-size="Math.max(8, scene.legend.fontSize - 1)"
                    :fill="scene.legend.textColor"
                    font-family="WeathermapSans, sans-serif"
                >
                    0%
                </text>
                <text
                    :x="legendBox.pad + (legendBox.barW ?? 240)"
                    :y="legendBox.height - 6"
                    text-anchor="end"
                    :font-size="Math.max(8, scene.legend.fontSize - 1)"
                    :fill="scene.legend.textColor"
                    font-family="WeathermapSans, sans-serif"
                >
                    100%
                </text>
            </template>

            <template v-else>
                <g v-for="(stop, idx) in scene.legend.stops" :key="idx">
                    <rect
                        :x="legendBox.pad"
                        :y="legendBox.headerH + 4 + idx * (legendBox.rowH ?? 17)"
                        :width="legendBox.swatchW ?? 22"
                        height="12"
                        :fill="`url(#wm-leg-grad-${idx})`"
                        :stroke="scene.legend.outlineColor"
                        stroke-width="0.8"
                    />
                    <text
                        :x="legendBox.pad + (legendBox.swatchW ?? 22) + 8"
                        :y="legendBox.headerH + 14 + idx * (legendBox.rowH ?? 17)"
                        :font-size="Math.max(8, scene.legend.fontSize - 1)"
                        :fill="scene.legend.textColor"
                        font-family="WeathermapSans, sans-serif"
                    >
                        {{ stop.label }}
                    </text>
                </g>
            </template>
        </g>

        <!-- Title & Timestamp -->
        <text
            v-if="scene.canvas.title"
            :x="scene.canvas.titleX"
            :y="scene.canvas.titleY"
            :font-size="scene.canvas.titleFontSize"
            font-weight="700"
            :fill="scene.canvas.titleColor"
            font-family="WeathermapSans, sans-serif"
        >
            {{ scene.canvas.title }}
        </text>
        <text
            v-if="scene.canvas.showTimestamp"
            :x="scene.canvas.timestampX"
            :y="scene.canvas.timestampY"
            :font-size="scene.canvas.timestampFontSize"
            :fill="scene.canvas.timestampColor"
            font-family="WeathermapSans, sans-serif"
        >
            {{ scene.timestampText }}
        </text>
    </svg>
</template>

<style scoped>
.wm-scene-svg {
    display: block;
    user-select: none;
}
.wm-link-group:hover polygon {
    filter: brightness(1.12);
}
</style>
