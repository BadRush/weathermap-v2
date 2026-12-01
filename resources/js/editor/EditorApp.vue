<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { ApiError, apiGet, apiJson } from '../shared/api';
import {
    type AlignGuide,
    type GroupDragSnapshot,
    alignSelection,
    applyBulkLinkPatch,
    applyGroupTranslation,
    buildArrowPolygon,
    buildBundleMarker,
    buildLinkPaths,
    buildOrthogonalRoute,
    captureGroupDragSnapshot,
    clampLabelFractionOutsideNodes,
    classicDefaultScale,
    cloneParallelRoutedLink,
    computeGroupMoveDelta,
    copySelection,
    distributeSelection,
    effectiveNodeDimensions,
    findNearestSegmentIndex,
    lerp,
    nodeLabelPillDimensions,
    pasteSelection,
    placeLabelOnCenterline,
    placeNodeLabel,
    polygonToSvgPoints,
    resolveEndpointOffset,
    resolveParallelLabelFractions,
    resolveScaleColor,
    rgbToHex,
    selectItemsInMarquee,
    shouldRenderNodeLabelPill,
    snapOrthogonal,
} from '../shared/geometry';
import { approxTextWidth, layoutAnnotation, layoutStaticBadge } from '../shared/layout';
import type {
    AccessRule,
    AlignMode,
    AnnotationDef,
    AssetItem,
    AssetKind,
    BulkLinkPatch,
    ClipboardSelection,
    DistributeAxis,
    LegendDef,
    LinkDef,
    MapDetail,
    MapDocument,
    MapSummary,
    NeighborLookupItem,
    NodeDef,
    Point,
    ScaleDef,
} from '../shared/types';
import { EditorHistory } from './history';
import AccessModal from './AccessModal.vue';
import AssetsModal from './AssetsModal.vue';
import ImportModal from './ImportModal.vue';
import PropertyPanel from './PropertyPanel.vue';
import ScaleLegendModal from './ScaleLegendModal.vue';

const props = defineProps<{
    mapId: number;
}>();

type ToolMode = 'select' | 'add-node' | 'add-link' | 'add-text';

const mapName = ref('');
const revision = ref(1);
const pngEnabled = ref(true);
const accessRules = ref<AccessRule[]>([]);
const doc = ref<MapDocument | null>(null);
const loading = ref(true);
const saving = ref(false);
const dirty = ref(false);
const statusToast = ref<string | null>(null);
const errorBanner = ref<string | null>(null);

const tool = ref<ToolMode>('select');
const selectedNodeIds = ref<string[]>([]);
const selectedLinkIds = ref<string[]>([]);
const selectedAnnotationIds = ref<string[]>([]);
const selectedCanvasItem = ref<'title' | 'timestamp' | null>(null);
const selectedViaIndex = ref<number | null>(null);
const clipboard = ref<ClipboardSelection | null>(null);
const pasteCascadeCount = ref(0);
const duplicating = ref(false);
const availableMaps = ref<MapSummary[]>([]);
const linkStartNodeId = ref<string | null>(null);
const newLinkViaStyle = ref<'angled' | 'curved'>('angled');
const draftLinkWaypoints = ref<Point[]>([]);
const draftCursorPos = ref<Point | null>(null);
const orthoSnap = ref(true);
const alignGuides = ref<AlignGuide[]>([]);
const routeFlipToggle = ref(false);

const zoom = ref(1);
const pan = ref<Point>({ x: 0, y: 0 });
const isPanning = ref(false);
const panStart = ref<Point>({ x: 0, y: 0 });

const dragState = ref<
    | null
    | { kind: 'group'; startSvg: Point; snapshot: GroupDragSnapshot; moved: boolean }
    | { kind: 'via'; linkId: string; viaIndex: number }
    | { kind: 'link-badge'; linkId: string; anchor: Point; pointerOffset: Point }
    | { kind: 'title'; startSvg: Point; orig: Point; moved: boolean }
    | { kind: 'timestamp'; startSvg: Point; orig: Point; moved: boolean }
    | { kind: 'legend'; offset: Point }
    | { kind: 'marquee'; start: Point; current: Point }
>(null);

const TIMESTAMP_PREVIEW_TEXT = 'Updated: 2026-01-01 12:00:00 WIB';

const scaleModalOpen = ref(false);
const assetsModalOpen = ref(false);
const assetsModalKind = ref<AssetKind>('background');
const importModalOpen = ref(false);
const accessModalOpen = ref(false);
const conflictDialogRef = ref<HTMLDialogElement | null>(null);
const conflictServerRevision = ref<number | null>(null);

const svgRef = ref<SVGSVGElement | null>(null);
let history: EditorHistory<MapDocument> | null = null;
const historyVersion = ref(0);

const canUndo = computed(() => {
    void historyVersion.value;
    return history?.canUndo() ?? false;
});
const canRedo = computed(() => {
    void historyVersion.value;
    return history?.canRedo() ?? false;
});

const multiSelectionCount = computed(() => selectedNodeIds.value.length + selectedAnnotationIds.value.length);

const selectedNode = computed<NodeDef | null>(() => {
    if (!doc.value || selectedNodeIds.value.length !== 1 || selectedAnnotationIds.value.length > 0) return null;
    return doc.value.nodes.find((n) => n.id === selectedNodeIds.value[0]) ?? null;
});

const selectedLink = computed<LinkDef | null>(() => {
    if (
        !doc.value ||
        selectedLinkIds.value.length !== 1 ||
        selectedNodeIds.value.length > 0 ||
        selectedAnnotationIds.value.length > 0
    ) {
        return null;
    }
    return doc.value.links.find((l) => l.id === selectedLinkIds.value[0]) ?? null;
});

const connectedLinkIds = computed<string[]>(() => {
    if (!doc.value || selectedNodeIds.value.length < 2) return [];
    const nodeSet = new Set(selectedNodeIds.value);
    return doc.value.links
        .filter((l) => nodeSet.has(l.a.nodeId) && nodeSet.has(l.b.nodeId))
        .map((l) => l.id);
});

const selectedAnnotation = computed<AnnotationDef | null>(() => {
    if (!doc.value || selectedAnnotationIds.value.length !== 1 || selectedNodeIds.value.length > 0) return null;
    return doc.value.annotations.find((a) => a.id === selectedAnnotationIds.value[0]) ?? null;
});

const titleHitBox = computed(() => {
    if (!doc.value || !doc.value.canvas.title) return null;
    const fs = doc.value.canvas.titleFontSize || 18;
    const w = Math.max(48, approxTextWidth(doc.value.canvas.title, fs, true) + 14);
    const h = Math.max(18, Math.round(fs * 1.35));
    return {
        x: doc.value.canvas.titleX - 6,
        y: doc.value.canvas.titleY - fs,
        width: w,
        height: h,
    };
});

const timestampHitBox = computed(() => {
    if (!doc.value || !doc.value.canvas.showTimestamp) return null;
    const fs = doc.value.canvas.timestampFontSize || 10;
    const w = Math.max(80, approxTextWidth(TIMESTAMP_PREVIEW_TEXT, fs, false) + 12);
    const h = Math.max(14, Math.round(fs * 1.45));
    return {
        x: doc.value.canvas.timestampX - 4,
        y: doc.value.canvas.timestampY - fs,
        width: w,
        height: h,
    };
});

const previewLinks = computed(() => {
    if (!doc.value) return [];
    const nodeMap = new Map(doc.value.nodes.map((n) => [n.id, n]));
    const selectedSet = new Set(selectedNodeIds.value);
    const pairGroups = new Map<string, string[]>();
    for (const l of doc.value.links) {
        const key = l.a.nodeId <= l.b.nodeId ? `${l.a.nodeId}::${l.b.nodeId}` : `${l.b.nodeId}::${l.a.nodeId}`;
        const list = pairGroups.get(key) ?? [];
        list.push(l.id);
        pairGroups.set(key, list);
    }

    const scale = doc.value.scales[0] ?? classicDefaultScale();
    const previewOutColor = resolveScaleColor(scale, 35);
    const previewInColor = resolveScaleColor(scale, 50);

    return doc.value.links
        .map((link) => {
            const nodeA = nodeMap.get(link.a.nodeId);
            const nodeB = nodeMap.get(link.b.nodeId);
            if (!nodeA || !nodeB) return null;
            const key = nodeA.id <= nodeB.id ? `${nodeA.id}::${nodeB.id}` : `${nodeB.id}::${nodeA.id}`;
            const siblings = pairGroups.get(key) ?? [link.id];
            const idx = siblings.indexOf(link.id);
            const paths = buildLinkPaths(link, nodeA, nodeB, idx, siblings.length);
            const outPoly = buildArrowPolygon(paths.outSpine, link.width, link.arrowStyle);
            const inPoly = buildArrowPolygon(paths.inSpine, link.width, link.arrowStyle);
            const isDefaultLabelPos = Math.abs(link.outLabelPos - 0.25) < 0.001 && Math.abs(link.inLabelPos - 0.75) < 0.001;
            const labelFractions = resolveParallelLabelFractions(
                link.inLabelPos,
                link.outLabelPos,
                idx,
                siblings.length,
            );
            const outFrac = isDefaultLabelPos
                ? clampLabelFractionOutsideNodes(paths.centerline, labelFractions.outLabelPos, nodeA, nodeB, link.splitPos)
                : labelFractions.outLabelPos;
            const inFrac = isDefaultLabelPos
                ? clampLabelFractionOutsideNodes(paths.centerline, labelFractions.inLabelPos, nodeA, nodeB, link.splitPos)
                : labelFractions.inLabelPos;
            const outLabelPos = placeLabelOnCenterline(paths.centerline, outFrac);
            const inLabelPos = placeLabelOnCenterline(paths.centerline, inFrac);
            const bundleMarker = buildBundleMarker(link, paths.centerline, paths.outSpine, paths.inSpine);
            const badgeAnchor = placeLabelOnCenterline(paths.centerline, link.staticLabelPos ?? 0.5);
            const hasBadge = Boolean(link.staticLabel) || link.vendorIconAssetId !== null;
            const badgePos = {
                x: badgeAnchor.x + (link.staticLabelOffsetX ?? 0),
                y: badgeAnchor.y + (link.staticLabelOffsetY ?? -18),
            };
            const badgeLayout = hasBadge
                ? layoutStaticBadge(
                      badgePos.x,
                      badgePos.y,
                      link.staticLabel ?? '',
                      link.staticLabelFontSize ?? 10,
                      link.vendorIconAssetId !== null,
                      link.vendorIconSize ?? 16,
                  )
                : null;
            const outPreviewLabel = link.bwLabel === 'bits' ? '350M' : '35%';
            const inPreviewLabel = link.bwLabel === 'bits' ? '500M' : '50%';
            return {
                link,
                outPoints: polygonToSvgPoints(outPoly),
                inPoints: polygonToSvgPoints(inPoly),
                outColor: previewOutColor,
                inColor: previewInColor,
                outLabelPos,
                inLabelPos,
                outPreviewLabel,
                inPreviewLabel,
                outPreviewWidth: Math.max(32, approxTextWidth(outPreviewLabel, 8, true) + 10),
                inPreviewWidth: Math.max(32, approxTextWidth(inPreviewLabel, 8, true) + 10),
                isGroupSelected: selectedSet.has(link.a.nodeId) && selectedSet.has(link.b.nodeId),
                bundleMarker,
                badgeAnchor,
                badgeLayout,
                outCommentPos: link.outComment ? { x: outLabelPos.x, y: outLabelPos.y + link.bwFontSize + 10 } : null,
                inCommentPos: link.inComment ? { x: inLabelPos.x, y: inLabelPos.y + link.bwFontSize + 10 } : null,
            };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
});

const previewNodes = computed(() => {
    if (!doc.value) return [];
    return doc.value.nodes.map((node) => {
        const dims = effectiveNodeDimensions(node);
        const labelPos = placeNodeLabel(node);
        const showPill = shouldRenderNodeLabelPill(node);
        const pillDims = nodeLabelPillDimensions(node.label, node.labelFontSize);
        let iconUrl: string | null = null;
        if (node.iconType === 'asset' && node.iconAssetId) {
            iconUrl = `/weathermap/api/assets/${node.iconAssetId}`;
        } else if (node.iconType === 'builtin' || node.iconType === 'device-os') {
            iconUrl = `/weathermap/assets/icons/${node.builtinIcon || 'router'}.png`;
        }
        return {
            node,
            dims,
            labelPos,
            showPill,
            pillDims,
            iconUrl,
        };
    });
});

const previewAnnotations = computed(() => {
    if (!doc.value) return [];
    return doc.value.annotations.map((ann) => {
        const lines = ann.text ? ann.text.split('\n') : [];
        return {
            ann,
            lines,
            layout: layoutAnnotation({
                lines,
                style: ann.style,
                align: ann.align,
                fontSize: ann.fontSize,
                hasIcon: ann.iconAssetId !== null,
                iconPosition: ann.iconPosition,
                iconSize: ann.iconSize,
            }),
        };
    });
});

const activeLegendScale = computed<ScaleDef>(() => {
    if (!doc.value) return classicDefaultScale();
    return doc.value.scales.find((s) => s.name === doc.value!.legend.scaleName) ?? doc.value.scales[0] ?? classicDefaultScale();
});

function getLinkControlPoints(link: LinkDef): Point[] {
    if (!doc.value) return [];
    const nodeA = doc.value.nodes.find((n) => n.id === link.a.nodeId);
    const nodeB = doc.value.nodes.find((n) => n.id === link.b.nodeId);
    if (!nodeA || !nodeB) return [];
    return [
        resolveEndpointOffset(nodeA, link.a.offset),
        ...link.via.map((v) => ({ x: v.x, y: v.y })),
        resolveEndpointOffset(nodeB, link.b.offset),
    ];
}

const selectedLinkOverlay = computed(() => {
    if (!selectedLink.value) return null;
    const pts = getLinkControlPoints(selectedLink.value);
    if (pts.length < 2) return null;
    const midpoints: Array<{ segmentIndex: number; point: Point }> = [];
    for (let i = 0; i < pts.length - 1; i++) {
        midpoints.push({
            segmentIndex: i,
            point: lerp(pts[i]!, pts[i + 1]!, 0.5),
        });
    }
    return {
        link: selectedLink.value,
        polylinePoints: polygonToSvgPoints(pts),
        midpoints,
    };
});

const draftLinkPreview = computed(() => {
    if (tool.value !== 'add-link' || !linkStartNodeId.value || !doc.value) return null;
    const startNode = doc.value.nodes.find((n) => n.id === linkStartNodeId.value);
    if (!startNode) return null;
    const pts: Point[] = [{ x: startNode.x, y: startNode.y }, ...draftLinkWaypoints.value];
    if (draftCursorPos.value) {
        pts.push(draftCursorPos.value);
    }
    return {
        points: pts,
        polyline: polygonToSvgPoints(pts),
    };
});

async function loadMap(): Promise<void> {
    loading.value = true;
    errorBanner.value = null;
    try {
        const res = await apiGet<{ map: MapDetail }>(`/weathermap/api/maps/${props.mapId}`);
        mapName.value = res.map.name;
        revision.value = res.map.revision;
        pngEnabled.value = res.map.png_enabled;
        accessRules.value = res.map.accessRules;
        const normalizedDoc: MapDocument = {
            ...res.map.document,
            annotations: Array.isArray(res.map.document.annotations) ? res.map.document.annotations : [],
            nodes: res.map.document.nodes.map((node) => ({
                ...node,
                autoWidth: node.autoWidth ?? true,
                builtinIcon: node.builtinIcon ?? null,
                labelBgColor: node.labelBgColor === undefined ? '#0f172a' : node.labelBgColor,
                labelBorderColor: node.labelBorderColor === undefined ? '#334155' : node.labelBorderColor,
            })),
            links: res.map.document.links.map((link) => ({
                ...link,
                staticLabel: link.staticLabel ?? '',
                staticLabelPos: link.staticLabelPos ?? 0.5,
                staticLabelOffsetX: link.staticLabelOffsetX ?? 0,
                staticLabelOffsetY: link.staticLabelOffsetY ?? -18,
                staticLabelFontSize: link.staticLabelFontSize ?? 10,
                staticLabelBgColor: link.staticLabelBgColor ?? '#0f172a',
                staticLabelTextColor: link.staticLabelTextColor ?? '#e2e8f0',
                vendorIconAssetId: link.vendorIconAssetId ?? null,
                vendorIconSize: link.vendorIconSize ?? 16,
                bundleStyle: link.bundleStyle ?? 'none',
                bundleMembers: link.bundleMembers ?? null,
            })),
        };
        doc.value = normalizedDoc;
        history = new EditorHistory(normalizedDoc);
        historyVersion.value += 1;
        dirty.value = false;
    } catch (e) {
        errorBanner.value = e instanceof Error ? e.message : 'Failed to load map.';
    } finally {
        loading.value = false;
    }
}

function commitHistory(): void {
    if (!doc.value || !history) return;
    history.commit(doc.value);
    historyVersion.value += 1;
    dirty.value = true;
}

function pruneSelection(): void {
    if (!doc.value) return;
    const nodeIds = new Set(doc.value.nodes.map((n) => n.id));
    const annIds = new Set(doc.value.annotations.map((a) => a.id));
    const linkIds = new Set(doc.value.links.map((l) => l.id));
    selectedNodeIds.value = selectedNodeIds.value.filter((id) => nodeIds.has(id));
    selectedAnnotationIds.value = selectedAnnotationIds.value.filter((id) => annIds.has(id));
    selectedLinkIds.value = selectedLinkIds.value.filter((id) => linkIds.has(id));
    if (selectedLinkIds.value.length !== 1) {
        selectedViaIndex.value = null;
    } else {
        const link = doc.value.links.find((l) => l.id === selectedLinkIds.value[0]);
        if (!link || (selectedViaIndex.value !== null && selectedViaIndex.value >= link.via.length)) {
            selectedViaIndex.value = null;
        }
    }
    if (selectedCanvasItem.value === 'title' && !doc.value.canvas.title) {
        selectedCanvasItem.value = null;
    } else if (selectedCanvasItem.value === 'timestamp' && !doc.value.canvas.showTimestamp) {
        selectedCanvasItem.value = null;
    }
}

function undo(): void {
    if (!history) return;
    const prev = history.undo();
    if (prev) {
        doc.value = prev;
        pruneSelection();
        historyVersion.value += 1;
        dirty.value = true;
    }
}

function redo(): void {
    if (!history) return;
    const next = history.redo();
    if (next) {
        doc.value = next;
        pruneSelection();
        historyVersion.value += 1;
        dirty.value = true;
    }
}

async function saveMap(): Promise<void> {
    if (!doc.value || saving.value) return;
    saving.value = true;
    errorBanner.value = null;
    try {
        const res = await apiJson<{ map: MapDetail }>('PUT', `/weathermap/api/maps/${props.mapId}`, {
            name: mapName.value.trim() || 'Untitled Map',
            png_enabled: pngEnabled.value,
            revision: revision.value,
            document: doc.value,
        });
        revision.value = res.map.revision;
        dirty.value = false;
        showToast(`Saved (rev ${res.map.revision})`);
    } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
            conflictServerRevision.value = typeof e.payload.currentRevision === 'number' ? e.payload.currentRevision : null;
            conflictDialogRef.value?.showModal();
        } else {
            errorBanner.value = e instanceof Error ? e.message : 'Save failed.';
        }
    } finally {
        saving.value = false;
    }
}

function showToast(msg: string): void {
    statusToast.value = msg;
    window.setTimeout(() => {
        if (statusToast.value === msg) statusToast.value = null;
    }, 2600);
}

function snap(v: number): number {
    if (!doc.value?.settings.snapToGrid) return Math.round(v);
    const g = doc.value.settings.gridSize || 20;
    return Math.round(v / g) * g;
}

function clientToSvg(e: MouseEvent): Point {
    const svg = svgRef.value;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = (e.clientX - rect.left - pan.value.x) / zoom.value;
    const y = (e.clientY - rect.top - pan.value.y) / zoom.value;
    return { x, y };
}

function onCanvasMouseDown(e: MouseEvent): void {
    if (!doc.value) return;

    // Middle mouse button or Alt+drag pans the canvas
    if (e.button === 1 || e.altKey) {
        isPanning.value = true;
        panStart.value = { x: e.clientX - pan.value.x, y: e.clientY - pan.value.y };
        return;
    }

    if (e.button !== 0) return;
    const pt = clientToSvg(e);

    if (tool.value === 'add-node') {
        const nextNum = doc.value.nodes.length + 1;
        let id = `node_${nextNum}`;
        let suffix = nextNum;
        while (doc.value.nodes.some((n) => n.id === id)) {
            suffix += 1;
            id = `node_${suffix}`;
        }
        doc.value.nodes.push({
            id,
            label: `Node ${suffix}`,
            x: snap(pt.x),
            y: snap(pt.y),
            iconType: 'shape:box',
            iconAssetId: null,
            builtinIcon: null,
            deviceOsIcon: null,
            iconWidth: 84,
            iconHeight: 38,
            autoWidth: true,
            deviceId: null,
            labelOffset: 'C',
            labelFontSize: 11,
            labelColor: '#f8fafc',
            labelBgColor: '#0f172a',
            labelBorderColor: '#334155',
            bgColor: '#1e293b',
            outlineColor: '#38bdf8',
            zOrder: 600,
            infoUrl: null,
            scaleName: null,
            target: null,
            maxValue: 100,
        });
        selectedNodeIds.value = [id];
        selectedLinkIds.value = [];
        selectedAnnotationIds.value = [];
        selectedCanvasItem.value = null;
        tool.value = 'select';
        commitHistory();
        return;
    }

    if (tool.value === 'add-text') {
        const nextNum = doc.value.annotations.length + 1;
        let id = `label_${nextNum}`;
        let suffix = nextNum;
        while (doc.value.annotations.some((a) => a.id === id)) {
            suffix += 1;
            id = `label_${suffix}`;
        }
        doc.value.annotations.push({
            id,
            text: 'Vendor / Zone Note',
            x: snap(pt.x),
            y: snap(pt.y),
            style: 'card',
            align: 'left',
            fontSize: 12,
            textColor: '#f8fafc',
            bgColor: '#1e293b',
            borderColor: '#475569',
            iconAssetId: null,
            iconPosition: 'left',
            iconSize: 24,
            infoUrl: null,
            zOrder: 700,
        });
        selectedAnnotationIds.value = [id];
        selectedNodeIds.value = [];
        selectedLinkIds.value = [];
        selectedCanvasItem.value = null;
        selectedViaIndex.value = null;
        tool.value = 'select';
        commitHistory();
        return;
    }

    if (tool.value === 'add-link' && linkStartNodeId.value) {
        const anchor =
            draftLinkWaypoints.value.length > 0
                ? draftLinkWaypoints.value[draftLinkWaypoints.value.length - 1]!
                : (() => {
                      const startNode = doc.value!.nodes.find((n) => n.id === linkStartNodeId.value);
                      return startNode ? { x: startNode.x, y: startNode.y } : null;
                  })();
        const rawPt = { x: snap(pt.x), y: snap(pt.y) };
        const snapped =
            anchor && (e.shiftKey || orthoSnap.value)
                ? snapOrthogonal(rawPt, [anchor], 14, e.shiftKey ? anchor : null).point
                : rawPt;
        draftLinkWaypoints.value = [...draftLinkWaypoints.value, { x: Math.round(snapped.x), y: Math.round(snapped.y) }];
        alignGuides.value = [];
        return;
    }

    if (tool.value === 'select') {
        selectedNodeIds.value = [];
        selectedLinkIds.value = [];
        selectedAnnotationIds.value = [];
        selectedCanvasItem.value = null;
        selectedViaIndex.value = null;
        dragState.value = { kind: 'marquee', start: pt, current: pt };
    }
}

function onNodeMouseDown(node: NodeDef, e: MouseEvent): void {
    if (!doc.value) return;
    e.stopPropagation();

    if (tool.value === 'add-link') {
        if (!linkStartNodeId.value) {
            linkStartNodeId.value = node.id;
            draftLinkWaypoints.value = [];
            draftCursorPos.value = null;
            showToast(`Start: ${node.label || node.id}. Click canvas to add bends (Shift=90°), then click destination node.`);
        } else if (linkStartNodeId.value !== node.id) {
            const startNode = doc.value.nodes.find((n) => n.id === linkStartNodeId.value);
            const id = `link_${Date.now().toString(36)}`;
            doc.value.links.push({
                id,
                a: { nodeId: linkStartNodeId.value, offset: 'C' },
                b: { nodeId: node.id, offset: 'C' },
                via: draftLinkWaypoints.value.map((p) => ({ x: p.x, y: p.y })),
                viaStyle: newLinkViaStyle.value,
                width: 5,
                arrowStyle: 'classic',
                splitPos: 0.5,
                bwLabel: 'bits',
                inLabelPos: 0.75,
                outLabelPos: 0.25,
                bwFontSize: 9,
                outlineColor: '#0f172a',
                scaleName: 'DEFAULT',
                capacity: { source: 'ifSpeed', inBps: 1_000_000_000, outBps: 1_000_000_000 },
                target: { terms: [] },
                infoUrl: null,
                inComment: '',
                outComment: '',
                zOrder: 300,
                staticLabel: '',
                staticLabelPos: 0.5,
                staticLabelOffsetX: 0,
                staticLabelOffsetY: -18,
                staticLabelFontSize: 10,
                staticLabelBgColor: '#0f172a',
                staticLabelTextColor: '#e2e8f0',
                vendorIconAssetId: null,
                vendorIconSize: 16,
                bundleStyle: 'none',
                bundleMembers: null,
            });
            linkStartNodeId.value = null;
            draftLinkWaypoints.value = [];
            draftCursorPos.value = null;
            alignGuides.value = [];
            selectedNodeIds.value = [];
            selectedLinkIds.value = [id];
            selectedAnnotationIds.value = [];
            selectedCanvasItem.value = null;
            selectedViaIndex.value = null;
            tool.value = 'select';
            commitHistory();

            if (startNode?.deviceId && node.deviceId && startNode.deviceId !== node.deviceId) {
                void autoDetectLinkNeighbors(id, startNode.deviceId, node.deviceId);
            }
        }
        return;
    }

    selectedLinkIds.value = [];
    selectedCanvasItem.value = null;
    selectedViaIndex.value = null;
    let deselected = false;
    if (e.shiftKey) {
        if (selectedNodeIds.value.includes(node.id)) {
            selectedNodeIds.value = selectedNodeIds.value.filter((id) => id !== node.id);
            deselected = true;
        } else {
            selectedNodeIds.value = [...selectedNodeIds.value, node.id];
        }
    } else if (!selectedNodeIds.value.includes(node.id)) {
        selectedNodeIds.value = [node.id];
        selectedAnnotationIds.value = [];
    }

    if (!deselected && (selectedNodeIds.value.length > 0 || selectedAnnotationIds.value.length > 0)) {
        const snapshot = captureGroupDragSnapshot(
            doc.value.nodes,
            doc.value.links,
            doc.value.annotations,
            selectedNodeIds.value,
            selectedAnnotationIds.value,
            { x: node.x, y: node.y },
        );
        dragState.value = { kind: 'group', startSvg: clientToSvg(e), snapshot, moved: false };
    }
}

function onLinkMouseDown(e: MouseEvent): void {
    if (tool.value === 'select' && e.button === 0 && !e.altKey) {
        e.stopPropagation();
    }
}

function onLinkClick(link: LinkDef, e: MouseEvent): void {
    e.stopPropagation();
    if (tool.value !== 'select') return;
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedCanvasItem.value = null;
    selectedViaIndex.value = null;
    if (e.shiftKey) {
        if (selectedLinkIds.value.includes(link.id)) {
            selectedLinkIds.value = selectedLinkIds.value.filter((id) => id !== link.id);
        } else {
            selectedLinkIds.value = [...selectedLinkIds.value, link.id];
        }
    } else {
        selectedLinkIds.value = [link.id];
    }
}

function onLinkDoubleClick(link: LinkDef, e: MouseEvent): void {
    e.stopPropagation();
    const pt = clientToSvg(e);
    const controlPts = getLinkControlPoints(link);
    const segIdx = findNearestSegmentIndex(controlPts, pt);
    link.via.splice(segIdx, 0, { x: snap(pt.x), y: snap(pt.y) });
    selectedLinkIds.value = [link.id];
    selectedViaIndex.value = segIdx;
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedCanvasItem.value = null;
    commitHistory();
}

function onMidpointMouseDown(link: LinkDef, segmentIndex: number, pt: Point, e: MouseEvent): void {
    e.stopPropagation();
    link.via.splice(segmentIndex, 0, { x: snap(pt.x), y: snap(pt.y) });
    selectedLinkIds.value = [link.id];
    selectedViaIndex.value = segmentIndex;
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedCanvasItem.value = null;
    dragState.value = { kind: 'via', linkId: link.id, viaIndex: segmentIndex };
}

function onViaMouseDown(link: LinkDef, idx: number, e: MouseEvent): void {
    e.stopPropagation();
    selectedLinkIds.value = [link.id];
    selectedViaIndex.value = idx;
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedCanvasItem.value = null;
    dragState.value = { kind: 'via', linkId: link.id, viaIndex: idx };
}

function onLinkBadgeMouseDown(link: LinkDef, anchor: Point, e: MouseEvent): void {
    if (e.button !== 0 || tool.value !== 'select') return;
    e.stopPropagation();
    selectedLinkIds.value = [link.id];
    selectedViaIndex.value = null;
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedCanvasItem.value = null;
    const pt = clientToSvg(e);
    const currentCenter = {
        x: anchor.x + (link.staticLabelOffsetX ?? 0),
        y: anchor.y + (link.staticLabelOffsetY ?? -18),
    };
    dragState.value = {
        kind: 'link-badge',
        linkId: link.id,
        anchor,
        pointerOffset: {
            x: pt.x - currentCenter.x,
            y: pt.y - currentCenter.y,
        },
    };
}

function onAnnotationMouseDown(ann: AnnotationDef, e: MouseEvent): void {
    if (!doc.value || e.button !== 0 || tool.value !== 'select') return;
    e.stopPropagation();
    selectedLinkIds.value = [];
    selectedCanvasItem.value = null;
    selectedViaIndex.value = null;
    let deselected = false;
    if (e.shiftKey) {
        if (selectedAnnotationIds.value.includes(ann.id)) {
            selectedAnnotationIds.value = selectedAnnotationIds.value.filter((id) => id !== ann.id);
            deselected = true;
        } else {
            selectedAnnotationIds.value = [...selectedAnnotationIds.value, ann.id];
        }
    } else if (!selectedAnnotationIds.value.includes(ann.id)) {
        selectedAnnotationIds.value = [ann.id];
        selectedNodeIds.value = [];
    }

    if (!deselected && (selectedNodeIds.value.length > 0 || selectedAnnotationIds.value.length > 0)) {
        const snapshot = captureGroupDragSnapshot(
            doc.value.nodes,
            doc.value.links,
            doc.value.annotations,
            selectedNodeIds.value,
            selectedAnnotationIds.value,
            { x: ann.x, y: ann.y },
        );
        dragState.value = { kind: 'group', startSvg: clientToSvg(e), snapshot, moved: false };
    }
}

function onTitleMouseDown(e: MouseEvent): void {
    if (!doc.value || e.button !== 0 || tool.value !== 'select') return;
    e.stopPropagation();
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedLinkIds.value = [];
    selectedViaIndex.value = null;
    selectedCanvasItem.value = 'title';
    dragState.value = {
        kind: 'title',
        startSvg: clientToSvg(e),
        orig: { x: doc.value.canvas.titleX, y: doc.value.canvas.titleY },
        moved: false,
    };
}

function onTimestampMouseDown(e: MouseEvent): void {
    if (!doc.value || e.button !== 0 || tool.value !== 'select') return;
    e.stopPropagation();
    selectedNodeIds.value = [];
    selectedAnnotationIds.value = [];
    selectedLinkIds.value = [];
    selectedViaIndex.value = null;
    selectedCanvasItem.value = 'timestamp';
    dragState.value = {
        kind: 'timestamp',
        startSvg: clientToSvg(e),
        orig: { x: doc.value.canvas.timestampX, y: doc.value.canvas.timestampY },
        moved: false,
    };
}

function removeViaPoint(link: LinkDef, idx: number, e: MouseEvent): void {
    e.preventDefault();
    e.stopPropagation();
    link.via.splice(idx, 1);
    selectedViaIndex.value = null;
    commitHistory();
}

function applyRoutePreset(kind: 'L' | 'Z'): void {
    if (!selectedLink.value || !doc.value) return;
    const nodeA = doc.value.nodes.find((n) => n.id === selectedLink.value!.a.nodeId);
    const nodeB = doc.value.nodes.find((n) => n.id === selectedLink.value!.b.nodeId);
    if (!nodeA || !nodeB) return;

    const start = resolveEndpointOffset(nodeA, selectedLink.value.a.offset);
    const end = resolveEndpointOffset(nodeB, selectedLink.value.b.offset);
    routeFlipToggle.value = !routeFlipToggle.value;
    const mode = kind === 'L' ? (routeFlipToggle.value ? 'L-h' : 'L-v') : routeFlipToggle.value ? 'Z-h' : 'Z-v';

    selectedLink.value.viaStyle = 'angled';
    selectedLink.value.via = buildOrthogonalRoute(start, end, mode);
    selectedViaIndex.value = null;
    commitHistory();
}

function addViaMidpoint(): void {
    if (!selectedLink.value) return;
    const pts = getLinkControlPoints(selectedLink.value);
    if (pts.length < 2) return;
    // Insert at the midpoint of the longest segment
    let longestIdx = 0;
    let longestLen = -1;
    for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len > longestLen) {
            longestLen = len;
            longestIdx = i;
        }
    }
    const mid = lerp(pts[longestIdx]!, pts[longestIdx + 1]!, 0.5);
    selectedLink.value.via.splice(longestIdx, 0, { x: snap(mid.x), y: snap(mid.y) });
    selectedViaIndex.value = longestIdx;
    commitHistory();
}

async function autoDetectLinkNeighbors(linkId: string, deviceA: number, deviceB: number): Promise<void> {
    try {
        const res = await apiGet<{ neighbors: NeighborLookupItem[] }>(
            `/weathermap/api/lookup/neighbors?device_a=${deviceA}&device_b=${deviceB}`,
        );
        const neighbors = res.neighbors ?? [];
        const liveLink = doc.value?.links.find((l) => l.id === linkId);
        if (!liveLink || liveLink.target.terms.length > 0) {
            return;
        }
        if (neighbors.length === 1) {
            const n = neighbors[0]!;
            liveLink.target.terms.push({
                source: 'port',
                portId: n.port_a_id,
                rrdPath: null,
                dsIn: 'INOCTETS',
                dsOut: 'OUTOCTETS',
                cf: 'AVERAGE',
                staticIn: 0,
                staticOut: 0,
                factor: 1,
                negate: false,
                reverse: false,
            });
            commitHistory();
            showToast(`Auto-bound ${n.protocol.toUpperCase()}: ${n.port_a_name} ↔ ${n.port_b_name}`);
        } else if (neighbors.length >= 2) {
            showToast(`${neighbors.length} LLDP/CDP links detected — bind single or LACP in Inspector`);
        }
    } catch {
        // Non-fatal: manual port search remains available in Inspector
    }
}

function onCloneParallelLink(): void {
    if (!selectedLink.value || !doc.value) return;
    const src = selectedLink.value;
    const nodeA = doc.value.nodes.find((n) => n.id === src.a.nodeId);
    const nodeB = doc.value.nodes.find((n) => n.id === src.b.nodeId);
    if (!nodeA || !nodeB) return;

    const siblings = doc.value.links.filter(
        (l) =>
            (l.a.nodeId === src.a.nodeId && l.b.nodeId === src.b.nodeId) ||
            (l.a.nodeId === src.b.nodeId && l.b.nodeId === src.a.nodeId),
    );
    const baseId = src.id.replace(/_p\d+$/, '');
    let suffix = siblings.length + 1;
    let newId = `${baseId}_p${suffix}`;
    while (doc.value.links.some((l) => l.id === newId)) {
        suffix += 1;
        newId = `${baseId}_p${suffix}`;
    }

    let routeTemplate: LinkDef = src;
    if (src.via.length > 0) {
        const firstRouted = siblings.find((l) => l.via.length > 0) ?? src;
        if (firstRouted.a.nodeId === src.a.nodeId && firstRouted.b.nodeId === src.b.nodeId) {
            routeTemplate = {
                ...src,
                a: { ...firstRouted.a },
                b: { ...firstRouted.b },
                via: firstRouted.via.map((v) => ({ x: v.x, y: v.y })),
            };
        } else {
            routeTemplate = {
                ...src,
                a: { nodeId: src.a.nodeId, offset: firstRouted.b.offset },
                b: { nodeId: src.b.nodeId, offset: firstRouted.a.offset },
                via: [...firstRouted.via].reverse().map((v) => ({ x: v.x, y: v.y })),
            };
        }
    }

    const cloned = cloneParallelRoutedLink(routeTemplate, nodeA, nodeB, siblings.length, newId);
    doc.value.links.push(cloned);
    selectedLinkIds.value = [cloned.id];
    selectedViaIndex.value = null;
    commitHistory();
    showToast(`Cloned parallel link (${cloned.id})`);
}

function onLegendMouseDown(e: MouseEvent): void {
    if (!doc.value) return;
    e.stopPropagation();
    selectedCanvasItem.value = null;
    const pt = clientToSvg(e);
    dragState.value = {
        kind: 'legend',
        offset: { x: pt.x - doc.value.legend.x, y: pt.y - doc.value.legend.y },
    };
}

function onMouseMove(e: MouseEvent): void {
    if (isPanning.value) {
        pan.value = { x: e.clientX - panStart.value.x, y: e.clientY - panStart.value.y };
        return;
    }

    if (!doc.value) return;
    const pt = clientToSvg(e);

    // Live cursor preview while drawing multi-VIA link
    if (tool.value === 'add-link' && linkStartNodeId.value) {
        const anchor =
            draftLinkWaypoints.value.length > 0
                ? draftLinkWaypoints.value[draftLinkWaypoints.value.length - 1]!
                : (() => {
                      const startNode = doc.value!.nodes.find((n) => n.id === linkStartNodeId.value);
                      return startNode ? { x: startNode.x, y: startNode.y } : null;
                  })();
        const rawPt = { x: snap(pt.x), y: snap(pt.y) };
        if (anchor && (e.shiftKey || orthoSnap.value)) {
            const res = snapOrthogonal(rawPt, [anchor], 14, e.shiftKey ? anchor : null);
            draftCursorPos.value = res.point;
            alignGuides.value = res.guides;
        } else {
            draftCursorPos.value = rawPt;
            alignGuides.value = [];
        }
        return;
    }

    if (!dragState.value) return;

    if (dragState.value.kind === 'group') {
        const rawDx = pt.x - dragState.value.startSvg.x;
        const rawDy = pt.y - dragState.value.startSvg.y;
        const delta = computeGroupMoveDelta(
            dragState.value.snapshot.anchorInitial,
            rawDx,
            rawDy,
            Boolean(doc.value.settings.snapToGrid),
            doc.value.settings.gridSize || 20,
        );
        if (delta.x !== 0 || delta.y !== 0) {
            dragState.value.moved = true;
        }
        applyGroupTranslation(doc.value.nodes, doc.value.links, doc.value.annotations, dragState.value.snapshot, delta);
    } else if (dragState.value.kind === 'via') {
        const { linkId, viaIndex } = dragState.value;
        const link = doc.value.links.find((l) => l.id === linkId);
        const viaPt = link?.via[viaIndex];
        if (link && viaPt) {
            const rawPt = { x: snap(pt.x), y: snap(pt.y) };
            const controlPts = getLinkControlPoints(link);
            // Neighbor control points: prev is index `viaIndex`, next is index `viaIndex + 2`
            const prevPt = controlPts[viaIndex];
            const nextPt = controlPts[viaIndex + 2];
            const neighbors = [prevPt, nextPt].filter((p): p is Point => p !== undefined);

            if (e.shiftKey || orthoSnap.value) {
                const res = snapOrthogonal(rawPt, neighbors, 14, e.shiftKey ? (prevPt ?? null) : null);
                viaPt.x = Math.round(res.point.x);
                viaPt.y = Math.round(res.point.y);
                alignGuides.value = res.guides;
            } else {
                viaPt.x = rawPt.x;
                viaPt.y = rawPt.y;
                alignGuides.value = [];
            }
        }
    } else if (dragState.value.kind === 'link-badge') {
        const { linkId, anchor, pointerOffset } = dragState.value;
        const targetLink = doc.value.links.find((l) => l.id === linkId);
        if (targetLink) {
            const targetCenterX = pt.x - pointerOffset.x;
            const targetCenterY = pt.y - pointerOffset.y;
            targetLink.staticLabelOffsetX = Math.max(-400, Math.min(400, Math.round(targetCenterX - anchor.x)));
            targetLink.staticLabelOffsetY = Math.max(-400, Math.min(400, Math.round(targetCenterY - anchor.y)));
        }
    } else if (dragState.value.kind === 'title') {
        const minY = Math.max(10, doc.value.canvas.titleFontSize || 18);
        const maxX = Math.max(0, doc.value.canvas.width - 20);
        const maxY = Math.max(minY, doc.value.canvas.height - 4);
        const nx = Math.max(0, Math.min(maxX, snap(dragState.value.orig.x + (pt.x - dragState.value.startSvg.x))));
        const ny = Math.max(minY, Math.min(maxY, snap(dragState.value.orig.y + (pt.y - dragState.value.startSvg.y))));
        if (nx !== doc.value.canvas.titleX || ny !== doc.value.canvas.titleY) {
            dragState.value.moved = true;
            doc.value.canvas.titleX = nx;
            doc.value.canvas.titleY = ny;
        }
    } else if (dragState.value.kind === 'timestamp') {
        const minY = Math.max(10, doc.value.canvas.timestampFontSize || 10);
        const maxX = Math.max(0, doc.value.canvas.width - 20);
        const maxY = Math.max(minY, doc.value.canvas.height - 4);
        const nx = Math.max(0, Math.min(maxX, snap(dragState.value.orig.x + (pt.x - dragState.value.startSvg.x))));
        const ny = Math.max(minY, Math.min(maxY, snap(dragState.value.orig.y + (pt.y - dragState.value.startSvg.y))));
        if (nx !== doc.value.canvas.timestampX || ny !== doc.value.canvas.timestampY) {
            dragState.value.moved = true;
            doc.value.canvas.timestampX = nx;
            doc.value.canvas.timestampY = ny;
        }
    } else if (dragState.value.kind === 'legend') {
        doc.value.legend.x = snap(pt.x - dragState.value.offset.x);
        doc.value.legend.y = snap(pt.y - dragState.value.offset.y);
    } else if (dragState.value.kind === 'marquee') {
        dragState.value.current = pt;
    }
}

function onMouseUp(): void {
    alignGuides.value = [];
    if (isPanning.value) {
        isPanning.value = false;
        return;
    }
    if (!dragState.value || !doc.value) return;

    if (dragState.value.kind === 'marquee') {
        const minX = Math.min(dragState.value.start.x, dragState.value.current.x);
        const maxX = Math.max(dragState.value.start.x, dragState.value.current.x);
        const minY = Math.min(dragState.value.start.y, dragState.value.current.y);
        const maxY = Math.max(dragState.value.start.y, dragState.value.current.y);
        if (maxX - minX > 4 || maxY - minY > 4) {
            const hit = selectItemsInMarquee(doc.value.nodes, doc.value.annotations, { minX, maxX, minY, maxY });
            selectedNodeIds.value = hit.nodeIds;
            selectedAnnotationIds.value = hit.annotationIds;
        }
    } else if (dragState.value.kind === 'group' || dragState.value.kind === 'title' || dragState.value.kind === 'timestamp') {
        if (dragState.value.moved) {
            commitHistory();
        }
    } else {
        commitHistory();
    }

    dragState.value = null;
}

function onWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    zoom.value = Math.max(0.25, Math.min(3, Math.round((zoom.value + delta) * 100) / 100));
}

function deleteSelected(): void {
    if (!doc.value) return;
    if (selectedCanvasItem.value === 'title' && doc.value.canvas.title) {
        doc.value.canvas.title = '';
        selectedCanvasItem.value = null;
        commitHistory();
        return;
    }
    if (selectedCanvasItem.value === 'timestamp' && doc.value.canvas.showTimestamp) {
        doc.value.canvas.showTimestamp = false;
        selectedCanvasItem.value = null;
        commitHistory();
        return;
    }
    // If a specific VIA waypoint is selected, delete ONLY that waypoint (not the entire link)
    if (selectedLink.value && selectedViaIndex.value !== null) {
        selectedLink.value.via.splice(selectedViaIndex.value, 1);
        selectedViaIndex.value = null;
        commitHistory();
        return;
    }
    if (selectedLinkIds.value.length > 0) {
        const removedLinks = new Set(selectedLinkIds.value);
        doc.value.links = doc.value.links.filter((l) => !removedLinks.has(l.id));
        selectedLinkIds.value = [];
        selectedViaIndex.value = null;
        commitHistory();
        return;
    }
    if (selectedNodeIds.value.length > 0 || selectedAnnotationIds.value.length > 0) {
        const removedNodes = new Set(selectedNodeIds.value);
        const removedAnnotations = new Set(selectedAnnotationIds.value);
        if (removedNodes.size > 0) {
            doc.value.nodes = doc.value.nodes.filter((n) => !removedNodes.has(n.id));
            doc.value.links = doc.value.links.filter(
                (l) => !removedNodes.has(l.a.nodeId) && !removedNodes.has(l.b.nodeId),
            );
        }
        if (removedAnnotations.size > 0) {
            doc.value.annotations = doc.value.annotations.filter((a) => !removedAnnotations.has(a.id));
        }
        selectedNodeIds.value = [];
        selectedAnnotationIds.value = [];
        commitHistory();
    }
}

function openAssetsModal(kind: AssetKind): void {
    assetsModalKind.value = kind;
    assetsModalOpen.value = true;
}

function onAssetSelected(asset: AssetItem): void {
    if (!doc.value) return;
    if (assetsModalKind.value === 'background') {
        doc.value.canvas.backgroundAssetId = asset.id;
        doc.value.canvas.backgroundAssetUrl = asset.url;
        commitHistory();
    } else if (assetsModalKind.value === 'vendor') {
        if (selectedAnnotation.value) {
            selectedAnnotation.value.iconAssetId = asset.id;
            commitHistory();
        } else if (selectedLink.value) {
            selectedLink.value.vendorIconAssetId = asset.id;
            commitHistory();
        }
    } else if (selectedNode.value) {
        selectedNode.value.iconType = 'asset';
        selectedNode.value.iconAssetId = asset.id;
        if ((selectedNode.value.labelOffset || 'C').trim().toUpperCase() === 'C') {
            selectedNode.value.labelOffset = 'S';
        }
        if (selectedNode.value.iconWidth === 84 && selectedNode.value.iconHeight === 38) {
            selectedNode.value.iconWidth = 48;
            selectedNode.value.iconHeight = 48;
        }
        commitHistory();
    }
}

function onApplyScaleLegend(payload: { scales: ScaleDef[]; legend: LegendDef }): void {
    if (!doc.value) return;
    doc.value.scales = payload.scales;
    doc.value.legend = payload.legend;
    commitHistory();
}

function onAlignSelection(mode: AlignMode): void {
    if (!doc.value) return;
    const changed = alignSelection(
        doc.value.nodes,
        doc.value.annotations,
        selectedNodeIds.value,
        selectedAnnotationIds.value,
        mode,
        Boolean(doc.value.settings.snapToGrid),
        doc.value.settings.gridSize || 20,
        { width: doc.value.canvas.width, height: doc.value.canvas.height },
    );
    if (changed) {
        commitHistory();
        showToast(`Aligned selection (${mode})`);
    }
}

function onDistributeSelection(axis: DistributeAxis): void {
    if (!doc.value) return;
    const changed = distributeSelection(
        doc.value.nodes,
        doc.value.annotations,
        selectedNodeIds.value,
        selectedAnnotationIds.value,
        axis,
        Boolean(doc.value.settings.snapToGrid),
        doc.value.settings.gridSize || 20,
        { width: doc.value.canvas.width, height: doc.value.canvas.height },
    );
    if (changed) {
        commitHistory();
        showToast(`Distributed ${axis === 'horizontal' ? 'horizontally' : 'vertically'}`);
    }
}

function onBulkEditLinks(payload: { linkIds: string[]; patch: BulkLinkPatch }): void {
    if (!doc.value) return;
    const updated = applyBulkLinkPatch(doc.value.links, payload.linkIds, payload.patch);
    if (updated > 0) {
        commitHistory();
        showToast(`Updated ${updated} ${updated === 1 ? 'link' : 'links'}`);
    }
}

function onCopySelection(): void {
    if (!doc.value) return;
    const clip = copySelection(doc.value, selectedNodeIds.value, selectedAnnotationIds.value);
    if (!clip) return;
    clipboard.value = clip;
    pasteCascadeCount.value = 0;
    const count = clip.nodes.length + clip.annotations.length;
    showToast(`Copied ${count} ${count === 1 ? 'item' : 'items'}`);
}

function onPasteSelection(): void {
    if (!doc.value || !clipboard.value) return;
    pasteCascadeCount.value += 1;
    const step = doc.value.settings.gridSize || 20;
    const offset = pasteCascadeCount.value * step;
    const pasted = pasteSelection(
        doc.value,
        clipboard.value,
        offset,
        offset,
        Boolean(doc.value.settings.snapToGrid),
        step,
    );
    selectedNodeIds.value = pasted.nodeIds;
    selectedAnnotationIds.value = pasted.annotationIds;
    selectedLinkIds.value = [];
    selectedViaIndex.value = null;
    selectedCanvasItem.value = null;
    commitHistory();
    const count = pasted.nodeIds.length + pasted.annotationIds.length;
    showToast(`Pasted ${count} ${count === 1 ? 'item' : 'items'}`);
}

function onDuplicateSelection(): void {
    if (!doc.value) return;
    const clip = copySelection(doc.value, selectedNodeIds.value, selectedAnnotationIds.value);
    if (!clip) return;
    const step = doc.value.settings.gridSize || 20;
    const pasted = pasteSelection(
        doc.value,
        clip,
        step,
        step,
        Boolean(doc.value.settings.snapToGrid),
        step,
    );
    clipboard.value = clip;
    pasteCascadeCount.value = 1;
    selectedNodeIds.value = pasted.nodeIds;
    selectedAnnotationIds.value = pasted.annotationIds;
    selectedLinkIds.value = [];
    selectedViaIndex.value = null;
    selectedCanvasItem.value = null;
    commitHistory();
    const count = pasted.nodeIds.length + pasted.annotationIds.length;
    showToast(`Duplicated ${count} ${count === 1 ? 'item' : 'items'}`);
}

async function onDuplicateMap(): Promise<void> {
    if (duplicating.value) return;
    if (dirty.value && !window.confirm('You have unsaved changes. Duplicate the last saved version of this map?')) {
        return;
    }
    duplicating.value = true;
    errorBanner.value = null;
    try {
        const res = await apiJson<{ map: MapDetail; editUrl: string }>(
            'POST',
            `/weathermap/api/maps/${props.mapId}/duplicate`,
            {},
        );
        dirty.value = false;
        window.location.assign(res.editUrl);
    } catch (e) {
        errorBanner.value = e instanceof Error ? e.message : 'Failed to duplicate map.';
    } finally {
        duplicating.value = false;
    }
}

function onKeydown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
    if (
        scaleModalOpen.value ||
        assetsModalOpen.value ||
        importModalOpen.value ||
        accessModalOpen.value ||
        conflictDialogRef.value?.open ||
        (target instanceof Element && Boolean(target.closest('dialog[open]')))
    ) {
        return;
    }

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
    } else if (mod && key === 'y') {
        e.preventDefault();
        redo();
    } else if (mod && key === 's') {
        e.preventDefault();
        void saveMap();
    } else if (mod && key === 'c') {
        if (selectedNodeIds.value.length > 0 || selectedAnnotationIds.value.length > 0) {
            e.preventDefault();
            onCopySelection();
        }
    } else if (mod && key === 'v') {
        if (clipboard.value) {
            e.preventDefault();
            onPasteSelection();
        }
    } else if (mod && key === 'd') {
        if (selectedNodeIds.value.length > 0 || selectedAnnotationIds.value.length > 0) {
            e.preventDefault();
            onDuplicateSelection();
        }
    } else if (mod && key === 'a') {
        if (!doc.value) return;
        e.preventDefault();
        tool.value = 'select';
        linkStartNodeId.value = null;
        draftLinkWaypoints.value = [];
        draftCursorPos.value = null;
        alignGuides.value = [];
        selectedNodeIds.value = doc.value.nodes.map((n) => n.id);
        selectedAnnotationIds.value = doc.value.annotations.map((a) => a.id);
        selectedLinkIds.value = [];
        selectedViaIndex.value = null;
        selectedCanvasItem.value = null;
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (tool.value === 'add-link' && linkStartNodeId.value && draftLinkWaypoints.value.length > 0) {
            draftLinkWaypoints.value = draftLinkWaypoints.value.slice(0, -1);
            return;
        }
        deleteSelected();
    } else if (e.key === 'Escape') {
        tool.value = 'select';
        linkStartNodeId.value = null;
        selectedCanvasItem.value = null;
        draftLinkWaypoints.value = [];
        draftCursorPos.value = null;
        alignGuides.value = [];
    }
}

function onBeforeUnload(e: BeforeUnloadEvent): void {
    if (dirty.value) {
        e.preventDefault();
        e.returnValue = '';
    }
}

async function loadAvailableMaps(): Promise<void> {
    try {
        const res = await apiGet<{ maps?: MapSummary[] }>('/weathermap/api/maps');
        if (Array.isArray(res?.maps)) {
            availableMaps.value = res.maps
                .filter((m) => m && typeof m.id === 'number' && m.id !== props.mapId)
                .map((m) => ({ id: m.id, name: String(m.name ?? ''), slug: String(m.slug ?? '') }));
        }
    } catch {
        // Non-fatal: manual Custom Click URL input remains available
    }
}

onMounted(() => {
    void loadMap();
    void loadAvailableMaps();
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('beforeunload', onBeforeUnload);
});

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('beforeunload', onBeforeUnload);
});
</script>

<template>
    <div class="wm-root wm-editor-shell">
        <header class="wm-toolbar">
            <a class="wm-btn" href="/weathermap">&larr; Maps</a>
            <input
                v-model="mapName"
                aria-label="Map name"
                class="wm-input"
                style="width: 210px; font-weight: 700"
                @change="dirty = true"
            />
            <span v-if="dirty" class="wm-badge wm-badge-dirty">Unsaved</span>
            <span v-if="statusToast" class="wm-badge" style="color: #86efac">{{ statusToast }}</span>

            <div style="display: flex; gap: 4px; margin-left: 8px">
                <button
                    type="button"
                    class="wm-btn"
                    :class="{ 'wm-btn-active': tool === 'select' }"
                    @click="tool = 'select'; linkStartNodeId = null; draftLinkWaypoints = []; draftCursorPos = null"
                >
                    Select
                </button>
                <button
                    type="button"
                    class="wm-btn"
                    :class="{ 'wm-btn-active': tool === 'add-node' }"
                    @click="tool = 'add-node'; linkStartNodeId = null; draftLinkWaypoints = []; draftCursorPos = null"
                >
                    + Node
                </button>
                <button
                    type="button"
                    class="wm-btn"
                    :class="{ 'wm-btn-active': tool === 'add-link' }"
                    @click="tool = 'add-link'; linkStartNodeId = null; draftLinkWaypoints = []; draftCursorPos = null"
                >
                    + Link
                </button>
                <button
                    type="button"
                    class="wm-btn"
                    :class="{ 'wm-btn-active': tool === 'add-text' }"
                    title="Click canvas to place a free-floating static label or vendor note"
                    @click="tool = 'add-text'; linkStartNodeId = null; draftLinkWaypoints = []; draftCursorPos = null"
                >
                    + Text
                </button>
                <select
                    v-if="tool === 'add-link'"
                    v-model="newLinkViaStyle"
                    aria-label="New link corner style"
                    class="wm-select"
                    style="width: auto; min-height: 36px"
                >
                    <option value="angled">Angled</option>
                    <option value="curved">Curved</option>
                </select>
            </div>

            <div style="display: flex; gap: 4px; margin-left: 6px">
                <button type="button" class="wm-btn" :disabled="!canUndo" title="Undo (Ctrl+Z)" @click="undo">Undo</button>
                <button type="button" class="wm-btn" :disabled="!canRedo" title="Redo (Ctrl+Shift+Z)" @click="redo">Redo</button>
            </div>

            <label v-if="doc" style="display: flex; align-items: center; gap: 6px; font-size: 12px; margin-left: 6px">
                <input v-model="doc.settings.snapToGrid" type="checkbox" /> Grid
            </label>
            <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; margin-left: 4px" title="Snap dragged VIA points to align with neighbors (hold Shift to lock 90°)">
                <input v-model="orthoSnap" type="checkbox" /> Align 90°
            </label>

            <div class="wm-spacer" />

            <button type="button" class="wm-btn" aria-label="Zoom out" @click="zoom = Math.max(0.25, +(zoom - 0.15).toFixed(2))">-</button>
            <button type="button" class="wm-btn wm-tabular" @click="zoom = 1; pan = { x: 0, y: 0 }">{{ Math.round(zoom * 100) }}%</button>
            <button type="button" class="wm-btn" aria-label="Zoom in" @click="zoom = Math.min(3, +(zoom + 0.15).toFixed(2))">+</button>

            <button type="button" class="wm-btn" @click="scaleModalOpen = true">Scale &amp; Legend</button>
            <button type="button" class="wm-btn" @click="importModalOpen = true">Import</button>
            <a class="wm-btn" :href="`/weathermap/api/maps/${mapId}/export`" download>Export JSON</a>
            <button type="button" class="wm-btn" :disabled="duplicating" @click="onDuplicateMap">
                {{ duplicating ? 'Duplicating...' : 'Duplicate' }}
            </button>
            <button type="button" class="wm-btn" @click="accessModalOpen = true">Access</button>
            <a class="wm-btn" :href="`/weathermap/maps/${mapId}`">View</a>
            <button type="button" class="wm-btn wm-btn-primary" :disabled="saving" :aria-busy="saving" @click="saveMap">
                {{ saving ? 'Saving...' : 'Save' }}
            </button>
        </header>

        <div v-if="errorBanner" style="padding: 8px 14px; background: rgba(239, 68, 68, 0.16); color: #fca5a5; font-size: 13px" role="alert">
            {{ errorBanner }}
        </div>

        <div class="wm-editor-body">
            <div v-if="loading || !doc" style="flex: 1; padding: 24px">
                <div class="wm-skeleton" style="height: 540px; width: 100%" />
            </div>

            <template v-else>
                <main class="wm-canvas-wrap" @wheel="onWheel">
                    <svg
                        ref="svgRef"
                        class="wm-editor-svg"
                        :style="{ cursor: tool === 'add-node' || tool === 'add-text' ? 'crosshair' : isPanning ? 'grabbing' : 'default' }"
                        @mousedown="onCanvasMouseDown"
                        @mousemove="onMouseMove"
                        @mouseup="onMouseUp"
                        @mouseleave="onMouseUp"
                    >
                        <defs>
                            <pattern
                                id="wm-grid"
                                :width="doc.settings.gridSize"
                                :height="doc.settings.gridSize"
                                patternUnits="userSpaceOnUse"
                            >
                                <path
                                    :d="`M ${doc.settings.gridSize} 0 L 0 0 0 ${doc.settings.gridSize}`"
                                    fill="none"
                                    stroke="rgba(148,163,184,0.14)"
                                    stroke-width="1"
                                />
                            </pattern>
                        </defs>

                        <g :transform="`translate(${pan.x}, ${pan.y}) scale(${zoom})`">
                            <!-- Canvas surface -->
                            <rect
                                x="0"
                                y="0"
                                :width="doc.canvas.width"
                                :height="doc.canvas.height"
                                :fill="doc.canvas.bgColor"
                                stroke="#334155"
                                stroke-width="1.5"
                            />
                            <image
                                v-if="doc.canvas.backgroundAssetId"
                                :href="`/weathermap/api/assets/${doc.canvas.backgroundAssetId}`"
                                x="0"
                                y="0"
                                :width="doc.canvas.width"
                                :height="doc.canvas.height"
                                preserveAspectRatio="none"
                            />
                            <rect
                                x="0"
                                y="0"
                                :width="doc.canvas.width"
                                :height="doc.canvas.height"
                                fill="url(#wm-grid)"
                                pointer-events="none"
                            />

                            <!-- Links -->
                            <g
                                v-for="item in previewLinks"
                                :key="item.link.id"
                                :data-link-id="item.link.id"
                                @mousedown="onLinkMouseDown($event)"
                                @click="onLinkClick(item.link, $event)"
                                @dblclick="onLinkDoubleClick(item.link, $event)"
                            >
                                <polygon
                                    v-if="item.outPoints"
                                    :points="item.outPoints"
                                    :fill="item.outColor"
                                    :stroke="selectedLinkIds.includes(item.link.id) || item.isGroupSelected ? '#38bdf8' : item.link.outlineColor"
                                    :stroke-width="selectedLinkIds.includes(item.link.id) ? 2.5 : item.isGroupSelected ? 2 : 1"
                                    style="cursor: pointer"
                                />
                                <polygon
                                    v-if="item.inPoints"
                                    :points="item.inPoints"
                                    :fill="item.inColor"
                                    :stroke="selectedLinkIds.includes(item.link.id) || item.isGroupSelected ? '#38bdf8' : item.link.outlineColor"
                                    :stroke-width="selectedLinkIds.includes(item.link.id) ? 2.5 : item.isGroupSelected ? 2 : 1"
                                    style="cursor: pointer"
                                />

                                <!-- Live LACP / Bundle Marker Preview -->
                                <g v-if="item.bundleMarker" data-testid="editor-bundle-marker" pointer-events="none">
                                    <template v-if="item.bundleMarker.style === 'ring' && item.bundleMarker.ringPolygon.length >= 3">
                                        <polygon
                                            :points="polygonToSvgPoints(item.bundleMarker.ringPolygon)"
                                            fill="none"
                                            :stroke="item.link.outlineColor"
                                            stroke-width="4"
                                            stroke-linejoin="round"
                                        />
                                        <polygon
                                            :points="polygonToSvgPoints(item.bundleMarker.ringPolygon)"
                                            fill="none"
                                            stroke="#38bdf8"
                                            stroke-width="2"
                                            stroke-linejoin="round"
                                        />
                                    </template>
                                    <template v-else-if="item.bundleMarker.style === 'slash'">
                                        <g v-for="(tick, tIdx) in item.bundleMarker.slashes" :key="`eslash-${tIdx}`">
                                            <line
                                                :x1="tick.a.x"
                                                :y1="tick.a.y"
                                                :x2="tick.b.x"
                                                :y2="tick.b.y"
                                                :stroke="item.link.outlineColor"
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
                                    <template v-else-if="item.bundleMarker.style === 'double'">
                                        <polyline
                                            v-for="(seam, sIdx) in item.bundleMarker.seams"
                                            :key="`eseam-${sIdx}`"
                                            :points="polygonToSvgPoints(seam)"
                                            fill="none"
                                            :stroke="item.link.outlineColor"
                                            stroke-width="1.6"
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                        />
                                    </template>
                                    <g v-if="item.bundleMarker.memberText && item.bundleMarker.memberPos">
                                        <rect
                                            :x="item.bundleMarker.memberPos.x - 13"
                                            :y="item.bundleMarker.memberPos.y - 7"
                                            width="26"
                                            height="14"
                                            rx="3"
                                            fill="#0f172a"
                                            :stroke="item.link.outlineColor"
                                        />
                                        <text
                                            :x="item.bundleMarker.memberPos.x"
                                            :y="item.bundleMarker.memberPos.y"
                                            text-anchor="middle"
                                            dominant-baseline="central"
                                            font-size="8"
                                            font-weight="700"
                                            fill="#bae6fd"
                                        >
                                            {{ item.bundleMarker.memberText }}
                                        </text>
                                    </g>
                                </g>

                                <g v-if="item.link.bwLabel !== 'none'" pointer-events="none">
                                    <rect
                                        :x="item.outLabelPos.x - item.outPreviewWidth / 2"
                                        :y="item.outLabelPos.y - 8"
                                        :width="item.outPreviewWidth"
                                        height="16"
                                        rx="3"
                                        :fill="item.outColor"
                                        stroke="#0f172a"
                                    />
                                    <text :x="item.outLabelPos.x" :y="item.outLabelPos.y" text-anchor="middle" dominant-baseline="central" font-size="8" font-weight="700" fill="#0f172a">
                                        {{ item.outPreviewLabel }}
                                    </text>
                                    <rect
                                        :x="item.inLabelPos.x - item.inPreviewWidth / 2"
                                        :y="item.inLabelPos.y - 8"
                                        :width="item.inPreviewWidth"
                                        height="16"
                                        rx="3"
                                        :fill="item.inColor"
                                        stroke="#0f172a"
                                    />
                                    <text :x="item.inLabelPos.x" :y="item.inLabelPos.y" text-anchor="middle" dominant-baseline="central" font-size="8" font-weight="700" fill="#0f172a">
                                        {{ item.inPreviewLabel }}
                                    </text>
                                </g>

                                <!-- Optional Direction Comments Preview -->
                                <g v-if="item.link.outComment && item.outCommentPos" pointer-events="none">
                                    <text
                                        :x="item.outCommentPos.x"
                                        :y="item.outCommentPos.y"
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        font-size="8"
                                        fill="#cbd5e1"
                                    >
                                        {{ item.link.outComment }}
                                    </text>
                                </g>
                                <g v-if="item.link.inComment && item.inCommentPos" pointer-events="none">
                                    <text
                                        :x="item.inCommentPos.x"
                                        :y="item.inCommentPos.y"
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        font-size="8"
                                        fill="#cbd5e1"
                                    >
                                        {{ item.link.inComment }}
                                    </text>
                                </g>

                                <!-- Draggable Link Vendor / Static Badge Preview -->
                                <g
                                    v-if="item.badgeLayout"
                                    style="cursor: move"
                                    @mousedown="onLinkBadgeMouseDown(item.link, item.badgeAnchor, $event)"
                                    @dblclick.stop
                                >
                                    <rect
                                        :x="item.badgeLayout.boxX"
                                        :y="item.badgeLayout.boxY"
                                        :width="item.badgeLayout.boxW"
                                        :height="item.badgeLayout.boxH"
                                        rx="4"
                                        :fill="item.link.staticLabelBgColor || '#0f172a'"
                                        :stroke="selectedLinkIds.includes(item.link.id) ? '#38bdf8' : item.link.outlineColor"
                                        :stroke-width="selectedLinkIds.includes(item.link.id) ? 1.5 : 1"
                                    />
                                    <image
                                        v-if="item.badgeLayout.hasIcon && item.link.vendorIconAssetId"
                                        :href="`/weathermap/api/assets/${item.link.vendorIconAssetId}`"
                                        :x="item.badgeLayout.iconX"
                                        :y="item.badgeLayout.iconY"
                                        :width="item.badgeLayout.iconSize"
                                        :height="item.badgeLayout.iconSize"
                                        preserveAspectRatio="xMidYMid meet"
                                        pointer-events="none"
                                    />
                                    <text
                                        v-if="item.badgeLayout.hasText"
                                        :x="item.badgeLayout.textX"
                                        :y="item.badgeLayout.textY"
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        :font-size="item.link.staticLabelFontSize || 10"
                                        font-weight="700"
                                        :fill="item.link.staticLabelTextColor || '#e2e8f0'"
                                        pointer-events="none"
                                    >
                                        {{ item.link.staticLabel }}
                                    </text>
                                </g>

                                <!-- VIA handles rendered in dedicated selected-link overlay below -->
                            </g>

                            <!-- Selected-Link Control Overlay: dashed skeleton, midpoint '+' insert handles, numbered VIA dots -->
                            <g v-if="selectedLinkOverlay">
                                <polyline
                                    :points="selectedLinkOverlay.polylinePoints"
                                    fill="none"
                                    stroke="rgba(56,189,248,0.55)"
                                    stroke-width="1.2"
                                    stroke-dasharray="5 4"
                                    pointer-events="none"
                                />

                                <!-- Midpoint '+' ghost handles for inserting a VIA right inside that segment -->
                                <g
                                    v-for="mid in selectedLinkOverlay.midpoints"
                                    :key="`mid-${mid.segmentIndex}`"
                                    style="cursor: copy"
                                    @mousedown="onMidpointMouseDown(selectedLinkOverlay.link, mid.segmentIndex, mid.point, $event)"
                                >
                                    <circle
                                        :cx="mid.point.x"
                                        :cy="mid.point.y"
                                        r="7"
                                        fill="rgba(15,23,42,0.85)"
                                        stroke="#38bdf8"
                                        stroke-width="1.2"
                                        stroke-dasharray="2 2"
                                    />
                                    <text
                                        :x="mid.point.x"
                                        :y="mid.point.y"
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        font-size="10"
                                        font-weight="700"
                                        fill="#7dd3fc"
                                        pointer-events="none"
                                    >
                                        +
                                    </text>
                                </g>

                                <!-- Draggable numbered VIA handles -->
                                <g
                                    v-for="(vp, vIdx) in selectedLinkOverlay.link.via"
                                    :key="`via-${vIdx}`"
                                    style="cursor: move"
                                    @mousedown="onViaMouseDown(selectedLinkOverlay.link, vIdx, $event)"
                                    @contextmenu="removeViaPoint(selectedLinkOverlay.link, vIdx, $event)"
                                >
                                    <circle
                                        :cx="vp.x"
                                        :cy="vp.y"
                                        r="8"
                                        :fill="selectedViaIndex === vIdx ? '#f8fafc' : '#38bdf8'"
                                        :stroke="selectedViaIndex === vIdx ? '#0284c7' : '#0f172a'"
                                        :stroke-width="selectedViaIndex === vIdx ? 2.5 : 1.5"
                                    />
                                    <text
                                        :x="vp.x"
                                        :y="vp.y"
                                        text-anchor="middle"
                                        dominant-baseline="central"
                                        font-size="9"
                                        font-weight="700"
                                        fill="#0f172a"
                                        pointer-events="none"
                                    >
                                        {{ vIdx + 1 }}
                                    </text>
                                </g>
                            </g>

                            <!-- Live click-to-route multi-VIA preview while drawing a new link -->
                            <g v-if="draftLinkPreview" pointer-events="none">
                                <polyline
                                    :points="draftLinkPreview.polyline"
                                    fill="none"
                                    stroke="#38bdf8"
                                    stroke-width="2.5"
                                    stroke-dasharray="6 4"
                                />
                                <circle
                                    v-for="(dp, idx) in draftLinkWaypoints"
                                    :key="`draft-${idx}`"
                                    :cx="dp.x"
                                    :cy="dp.y"
                                    r="5"
                                    fill="#38bdf8"
                                    stroke="#0f172a"
                                    stroke-width="1.5"
                                />
                            </g>

                            <!-- Orthogonal alignment guides while dragging VIA or drawing waypoints -->
                            <g v-if="alignGuides.length > 0" pointer-events="none">
                                <line
                                    v-for="(g, gIdx) in alignGuides"
                                    :key="`guide-${gIdx}`"
                                    :x1="g.axis === 'x' ? g.value : 0"
                                    :y1="g.axis === 'y' ? g.value : 0"
                                    :x2="g.axis === 'x' ? g.value : doc.canvas.width"
                                    :y2="g.axis === 'y' ? g.value : doc.canvas.height"
                                    stroke="#22d3ee"
                                    stroke-width="1"
                                    stroke-dasharray="4 4"
                                    opacity="0.75"
                                />
                            </g>

                            <!-- Nodes -->
                            <g
                                v-for="nItem in previewNodes"
                                :key="nItem.node.id"
                                :data-node-id="nItem.node.id"
                                style="cursor: grab"
                                @mousedown="onNodeMouseDown(nItem.node, $event)"
                            >
                                <template v-if="nItem.iconUrl">
                                    <rect
                                        v-if="selectedNodeIds.includes(nItem.node.id) || linkStartNodeId === nItem.node.id"
                                        :x="nItem.node.x - nItem.dims.width / 2 - 4"
                                        :y="nItem.node.y - nItem.dims.height / 2 - 4"
                                        :width="nItem.dims.width + 8"
                                        :height="nItem.dims.height + 8"
                                        rx="6"
                                        fill="rgba(56,189,248,0.1)"
                                        stroke="#38bdf8"
                                        stroke-width="1.8"
                                        stroke-dasharray="4 3"
                                    />
                                    <image
                                        :href="nItem.iconUrl"
                                        :x="nItem.node.x - nItem.dims.width / 2"
                                        :y="nItem.node.y - nItem.dims.height / 2"
                                        :width="nItem.dims.width"
                                        :height="nItem.dims.height"
                                        preserveAspectRatio="xMidYMid meet"
                                    />
                                </template>
                                <ellipse
                                    v-else-if="nItem.node.iconType === 'shape:round'"
                                    :cx="nItem.node.x"
                                    :cy="nItem.node.y"
                                    :rx="nItem.dims.width / 2"
                                    :ry="nItem.dims.height / 2"
                                    :fill="nItem.node.bgColor"
                                    :stroke="selectedNodeIds.includes(nItem.node.id) || linkStartNodeId === nItem.node.id ? '#38bdf8' : nItem.node.outlineColor"
                                    :stroke-width="selectedNodeIds.includes(nItem.node.id) || linkStartNodeId === nItem.node.id ? 2.5 : 1.5"
                                />
                                <rect
                                    v-else
                                    :x="nItem.node.x - nItem.dims.width / 2"
                                    :y="nItem.node.y - nItem.dims.height / 2"
                                    :width="nItem.dims.width"
                                    :height="nItem.dims.height"
                                    rx="6"
                                    :fill="nItem.node.bgColor"
                                    :stroke="selectedNodeIds.includes(nItem.node.id) || linkStartNodeId === nItem.node.id ? '#38bdf8' : nItem.node.outlineColor"
                                    :stroke-width="selectedNodeIds.includes(nItem.node.id) || linkStartNodeId === nItem.node.id ? 2.5 : 1.5"
                                />
                                <rect
                                    v-if="nItem.node.label && nItem.showPill && nItem.node.labelBgColor"
                                    data-testid="editor-node-pill"
                                    :x="nItem.labelPos.x - nItem.pillDims.width / 2"
                                    :y="nItem.labelPos.y - nItem.pillDims.height / 2"
                                    :width="nItem.pillDims.width"
                                    :height="nItem.pillDims.height"
                                    rx="4"
                                    :fill="nItem.node.labelBgColor"
                                    :stroke="selectedNodeIds.includes(nItem.node.id) ? '#38bdf8' : (nItem.node.labelBorderColor ?? 'none')"
                                    :stroke-width="selectedNodeIds.includes(nItem.node.id) ? 1.5 : (nItem.node.labelBorderColor ? 1 : 0)"
                                    pointer-events="none"
                                />
                                <text
                                    v-if="nItem.node.label"
                                    :x="nItem.labelPos.x"
                                    :y="nItem.labelPos.y"
                                    text-anchor="middle"
                                    dominant-baseline="central"
                                    :font-size="nItem.node.labelFontSize"
                                    font-weight="700"
                                    :fill="nItem.node.labelColor"
                                    pointer-events="none"
                                >
                                    {{ nItem.node.label }}
                                </text>
                            </g>

                            <!-- Draggable Free-Floating Static Labels (Annotations) -->
                            <g
                                v-for="item in previewAnnotations"
                                :key="item.ann.id"
                                :data-annotation-id="item.ann.id"
                                :transform="`translate(${item.ann.x}, ${item.ann.y})`"
                                style="cursor: grab"
                                @mousedown="onAnnotationMouseDown(item.ann, $event)"
                            >
                                <rect
                                    x="0"
                                    y="0"
                                    :width="item.layout.boxW"
                                    :height="item.layout.boxH"
                                    rx="6"
                                    :fill="item.ann.style === 'card' ? item.ann.bgColor : 'transparent'"
                                    :stroke="selectedAnnotationIds.includes(item.ann.id) ? '#38bdf8' : item.ann.style === 'card' ? item.ann.borderColor : 'rgba(148,163,184,0.35)'"
                                    :stroke-width="selectedAnnotationIds.includes(item.ann.id) ? 2 : 1"
                                    :stroke-dasharray="item.ann.style === 'plain' ? '4 3' : undefined"
                                />
                                <image
                                    v-if="item.layout.hasIcon && item.ann.iconAssetId"
                                    :href="`/weathermap/api/assets/${item.ann.iconAssetId}`"
                                    :x="item.layout.iconX"
                                    :y="item.layout.iconY"
                                    :width="item.layout.iconSize"
                                    :height="item.layout.iconSize"
                                    preserveAspectRatio="xMidYMid meet"
                                    pointer-events="none"
                                />
                                <template v-if="item.layout.hasText">
                                    <text
                                        v-for="(line, lineIdx) in item.lines"
                                        :key="lineIdx"
                                        :x="item.layout.textX"
                                        :y="item.layout.textStartY + lineIdx * item.layout.lineHeight"
                                        :text-anchor="item.layout.textAnchor"
                                        dominant-baseline="central"
                                        :font-size="item.ann.fontSize"
                                        :fill="item.ann.textColor"
                                        pointer-events="none"
                                    >
                                        {{ line }}
                                    </text>
                                </template>
                            </g>

                            <!-- Draggable Legend Preview -->
                            <g
                                v-if="doc.legend.visible"
                                :transform="`translate(${doc.legend.x}, ${doc.legend.y})`"
                                style="cursor: move"
                                @mousedown="onLegendMouseDown"
                            >
                                <rect
                                    x="0"
                                    y="0"
                                    :width="doc.legend.style === 'horizontal' ? 260 : 154"
                                    :height="doc.legend.style === 'horizontal' ? 64 : 32 + activeLegendScale.stops.length * 17"
                                    rx="6"
                                    :fill="doc.legend.bgColor"
                                    :stroke="doc.legend.outlineColor"
                                />
                                <text x="10" y="18" :font-size="doc.legend.fontSize" font-weight="700" :fill="doc.legend.textColor">
                                    {{ doc.legend.title }}
                                </text>
                                <template v-if="doc.legend.style !== 'horizontal'">
                                    <g v-for="(stop, idx) in activeLegendScale.stops" :key="idx">
                                        <rect x="10" :y="26 + idx * 17" width="22" height="12" :fill="rgbToHex(stop.rgb1)" />
                                        <text x="40" :y="36 + idx * 17" font-size="9" :fill="doc.legend.textColor">
                                            {{ stop.min === stop.max ? `${stop.min}%` : `${stop.min}-${stop.max}%` }}
                                        </text>
                                    </g>
                                </template>
                            </g>

                            <!-- Draggable & Editable Map Title -->
                            <g
                                v-if="doc.canvas.title && titleHitBox"
                                data-testid="canvas-title"
                                style="cursor: grab"
                                @mousedown="onTitleMouseDown"
                            >
                                <rect
                                    :x="titleHitBox.x"
                                    :y="titleHitBox.y"
                                    :width="titleHitBox.width"
                                    :height="titleHitBox.height"
                                    rx="4"
                                    :fill="selectedCanvasItem === 'title' ? 'rgba(56,189,248,0.12)' : 'transparent'"
                                    :stroke="selectedCanvasItem === 'title' ? '#38bdf8' : 'rgba(148,163,184,0.22)'"
                                    :stroke-width="selectedCanvasItem === 'title' ? 1.5 : 0.8"
                                    stroke-dasharray="4 3"
                                />
                                <text
                                    :x="doc.canvas.titleX"
                                    :y="doc.canvas.titleY"
                                    :font-size="doc.canvas.titleFontSize"
                                    font-weight="700"
                                    :fill="doc.canvas.titleColor"
                                    pointer-events="none"
                                >
                                    {{ doc.canvas.title }}
                                </text>
                            </g>

                            <!-- Draggable & Editable Timestamp Preview -->
                            <g
                                v-if="doc.canvas.showTimestamp && timestampHitBox"
                                data-testid="canvas-timestamp"
                                style="cursor: grab"
                                @mousedown="onTimestampMouseDown"
                            >
                                <rect
                                    :x="timestampHitBox.x"
                                    :y="timestampHitBox.y"
                                    :width="timestampHitBox.width"
                                    :height="timestampHitBox.height"
                                    rx="4"
                                    :fill="selectedCanvasItem === 'timestamp' ? 'rgba(56,189,248,0.12)' : 'transparent'"
                                    :stroke="selectedCanvasItem === 'timestamp' ? '#38bdf8' : 'rgba(148,163,184,0.18)'"
                                    :stroke-width="selectedCanvasItem === 'timestamp' ? 1.5 : 0.8"
                                    stroke-dasharray="4 3"
                                />
                                <text
                                    :x="doc.canvas.timestampX"
                                    :y="doc.canvas.timestampY"
                                    :font-size="doc.canvas.timestampFontSize"
                                    :fill="doc.canvas.timestampColor"
                                    pointer-events="none"
                                >
                                    {{ TIMESTAMP_PREVIEW_TEXT }}
                                </text>
                            </g>

                            <!-- Marquee multi-select box -->
                            <rect
                                v-if="dragState && dragState.kind === 'marquee'"
                                :x="Math.min(dragState.start.x, dragState.current.x)"
                                :y="Math.min(dragState.start.y, dragState.current.y)"
                                :width="Math.abs(dragState.current.x - dragState.start.x)"
                                :height="Math.abs(dragState.current.y - dragState.start.y)"
                                fill="rgba(56,189,248,0.12)"
                                stroke="#38bdf8"
                                stroke-dasharray="4 3"
                            />
                        </g>
                    </svg>
                </main>

                <PropertyPanel
                    :doc="doc"
                    :selected-node="selectedNode"
                    :selected-link="selectedLink"
                    :selected-link-ids="selectedLinkIds"
                    :connected-link-ids="connectedLinkIds"
                    :selected-annotation="selectedAnnotation"
                    :selected-canvas-item="selectedCanvasItem"
                    :selected-via-index="selectedViaIndex"
                    :multi-count="multiSelectionCount"
                    :multi-node-count="selectedNodeIds.length"
                    :multi-annotation-count="selectedAnnotationIds.length"
                    :available-maps="availableMaps"
                    :current-map-id="mapId"
                    :png-enabled="pngEnabled"
                    @commit="commitHistory"
                    @delete-selected="deleteSelected"
                    @open-assets="openAssetsModal"
                    @select-via="selectedViaIndex = $event"
                    @apply-route="applyRoutePreset"
                    @add-via-midpoint="addViaMidpoint"
                    @clone-parallel-link="onCloneParallelLink"
                    @align="onAlignSelection"
                    @distribute="onDistributeSelection"
                    @duplicate-selection="onDuplicateSelection"
                    @bulk-edit-links="onBulkEditLinks"
                    @update:png-enabled="pngEnabled = $event; dirty = true"
                />
            </template>
        </div>

        <!-- Modals -->
        <ScaleLegendModal
            v-if="doc"
            :open="scaleModalOpen"
            :scales="doc.scales"
            :legend="doc.legend"
            @close="scaleModalOpen = false"
            @apply="onApplyScaleLegend"
        />

        <AssetsModal
            :open="assetsModalOpen"
            :kind="assetsModalKind"
            @close="assetsModalOpen = false"
            @select="onAssetSelected"
        />

        <ImportModal :open="importModalOpen" @close="importModalOpen = false" />

        <AccessModal
            :open="accessModalOpen"
            :map-id="mapId"
            :rules="accessRules"
            @close="accessModalOpen = false"
            @updated="accessRules = $event; showToast('Access updated')"
        />

        <!-- Revision conflict dialog -->
        <dialog ref="conflictDialogRef" class="wm-dialog" aria-labelledby="wm-conflict-title">
            <div class="wm-dialog-header">
                <h3 id="wm-conflict-title" style="margin: 0; font-size: 16px; color: #fde68a">Save Conflict</h3>
            </div>
            <div class="wm-dialog-body">
                <p style="margin: 0; font-size: 14px">
                    Another user saved a newer revision (rev {{ conflictServerRevision ?? '?' }}) of this map since you opened it.
                    Reload the latest version to avoid overwriting their changes.
                </p>
            </div>
            <div class="wm-dialog-footer">
                <button type="button" class="wm-btn" @click="conflictDialogRef?.close()">Keep Editing</button>
                <button type="button" class="wm-btn wm-btn-primary" @click="conflictDialogRef?.close(); loadMap()">
                    Reload Latest Map
                </button>
            </div>
        </dialog>
    </div>
</template>

<style scoped>
.wm-editor-shell {
    height: calc(100vh - 56px);
    min-height: 620px;
    display: flex;
    flex-direction: column;
}
.wm-editor-body {
    flex: 1 1 auto;
    display: flex;
    min-height: 0;
}
.wm-canvas-wrap {
    flex: 1 1 auto;
    background: #020617;
    overflow: hidden;
    position: relative;
}
.wm-editor-svg {
    width: 100%;
    height: 100%;
    display: block;
    user-select: none;
}
</style>
