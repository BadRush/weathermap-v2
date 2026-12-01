<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { apiGet } from '../shared/api';
import { BUILTIN_ICONS, formatBits, isIconNode } from '../shared/geometry';
import { parseSubmapId } from '../shared/utils';
import type {
    AlignMode,
    AnnotationDef,
    AssetKind,
    BuiltinIconName,
    BulkLinkPatch,
    BundleStyle,
    DeviceLookupItem,
    DistributeAxis,
    LinkDef,
    MapDocument,
    MapSummary,
    NeighborLookupItem,
    NodeDef,
    PortLookupItem,
    TargetTerm,
} from '../shared/types';

const props = withDefaults(
    defineProps<{
        doc: MapDocument;
        selectedNode: NodeDef | null;
        selectedLink: LinkDef | null;
        selectedLinkIds?: string[];
        connectedLinkIds?: string[];
        selectedAnnotation: AnnotationDef | null;
        selectedCanvasItem?: 'title' | 'timestamp' | null;
        selectedViaIndex: number | null;
        multiCount: number;
        multiNodeCount?: number;
        multiAnnotationCount?: number;
        availableMaps?: MapSummary[];
        currentMapId?: number;
        pngEnabled: boolean;
    }>(),
    {
        selectedLinkIds: () => [],
        connectedLinkIds: () => [],
        selectedCanvasItem: null,
        multiNodeCount: 0,
        multiAnnotationCount: 0,
        availableMaps: () => [],
        currentMapId: undefined,
    },
);

const multiSelectionSummary = computed(() => {
    const parts: string[] = [];
    if (props.multiNodeCount > 0) {
        parts.push(`${props.multiNodeCount} ${props.multiNodeCount === 1 ? 'Node' : 'Nodes'}`);
    }
    if (props.multiAnnotationCount > 0) {
        parts.push(`${props.multiAnnotationCount} ${props.multiAnnotationCount === 1 ? 'Label' : 'Labels'}`);
    }
    if (parts.length === 0) {
        return `${props.multiCount} Items Selected`;
    }
    return `${parts.join(', ')} Selected`;
});

const emit = defineEmits<{
    (e: 'commit'): void;
    (e: 'delete-selected'): void;
    (e: 'open-assets', kind: AssetKind): void;
    (e: 'update:pngEnabled', value: boolean): void;
    (e: 'select-via', index: number | null): void;
    (e: 'apply-route', mode: 'L' | 'Z'): void;
    (e: 'add-via-midpoint'): void;
    (e: 'clone-parallel-link'): void;
    (e: 'align', mode: AlignMode): void;
    (e: 'distribute', axis: DistributeAxis): void;
    (e: 'duplicate-selection'): void;
    (e: 'bulk-edit-links', payload: { linkIds: string[]; patch: BulkLinkPatch }): void;
}>();

const bulkWidth = ref<string | number>('');
const bulkBwLabel = ref<'' | 'percent' | 'bits' | 'none'>('');
const bulkViaStyle = ref<'' | 'curved' | 'angled'>('');
const bulkArrowStyle = ref<'' | 'classic' | 'compact'>('');
const bulkBundleStyle = ref<'' | BundleStyle>('');
const bulkScaleName = ref('');
const bulkApplyOutline = ref(false);
const bulkOutlineColor = ref('#0f172a');

function resetBulkLinkForm(): void {
    bulkWidth.value = '';
    bulkBwLabel.value = '';
    bulkViaStyle.value = '';
    bulkArrowStyle.value = '';
    bulkBundleStyle.value = '';
    bulkScaleName.value = '';
    bulkApplyOutline.value = false;
    bulkOutlineColor.value = '#0f172a';
}

watch(
    () => `${props.selectedLinkIds.join(',')}|${props.connectedLinkIds.join(',')}`,
    () => {
        resetBulkLinkForm();
    },
);

const availableScaleNames = computed<string[]>(() => {
    const names = props.doc.scales.map((s) => s.name);
    if (!names.includes('DEFAULT')) {
        names.unshift('DEFAULT');
    }
    return names;
});

const hasBulkLinkChanges = computed(
    () =>
        String(bulkWidth.value ?? '').trim() !== '' ||
        bulkBwLabel.value !== '' ||
        bulkViaStyle.value !== '' ||
        bulkArrowStyle.value !== '' ||
        bulkBundleStyle.value !== '' ||
        bulkScaleName.value !== '' ||
        bulkApplyOutline.value,
);

function submitBulkLinkEdit(targetLinkIds: string[]): void {
    if (targetLinkIds.length === 0 || !hasBulkLinkChanges.value) return;
    const patch: BulkLinkPatch = {};
    const trimmedWidth = String(bulkWidth.value ?? '').trim();
    if (trimmedWidth !== '') {
        const parsed = Number(trimmedWidth);
        if (Number.isFinite(parsed)) {
            patch.width = Math.max(1, Math.min(40, Math.round(parsed)));
        }
    }
    if (bulkBwLabel.value !== '') patch.bwLabel = bulkBwLabel.value;
    if (bulkViaStyle.value !== '') patch.viaStyle = bulkViaStyle.value;
    if (bulkArrowStyle.value !== '') patch.arrowStyle = bulkArrowStyle.value;
    if (bulkBundleStyle.value !== '') patch.bundleStyle = bulkBundleStyle.value;
    if (bulkScaleName.value !== '') patch.scaleName = bulkScaleName.value;
    if (bulkApplyOutline.value) patch.outlineColor = bulkOutlineColor.value;

    emit('bulk-edit-links', { linkIds: [...targetLinkIds], patch });
    resetBulkLinkForm();
}

function getSelectedSubmapId(url: string | null): string {
    return parseSubmapId(url) ?? '';
}

function getFallbackSubmapLabel(id: string): string {
    if (props.currentMapId !== undefined && Number(id) === props.currentMapId) {
        return `Map #${id} (current map)`;
    }
    return `Map #${id} (unavailable)`;
}

function hasSubmapOption(id: string): boolean {
    if (id === '') return true;
    return props.availableMaps.some((m) => String(m.id) === id);
}

function onSubmapSelect(target: { infoUrl: string | null }, event: Event): void {
    const rawId = (event.target as HTMLSelectElement).value;
    if (rawId !== '') {
        target.infoUrl = `/weathermap/maps/${rawId}`;
        emit('commit');
    } else if (parseSubmapId(target.infoUrl) !== null) {
        target.infoUrl = null;
        emit('commit');
    }
}

function onNodeIconTypeChange(): void {
    if (!props.selectedNode) return;
    if (isIconNode(props.selectedNode)) {
        if (props.selectedNode.iconType === 'builtin' && !props.selectedNode.builtinIcon) {
            props.selectedNode.builtinIcon = 'router';
        }
        if ((props.selectedNode.labelOffset || 'C').trim().toUpperCase() === 'C') {
            props.selectedNode.labelOffset = 'S';
        }
        if (props.selectedNode.iconWidth === 84 && props.selectedNode.iconHeight === 38) {
            props.selectedNode.iconWidth = 48;
            props.selectedNode.iconHeight = 48;
        }
    } else {
        if ((props.selectedNode.labelOffset || '').trim().toUpperCase() === 'S') {
            props.selectedNode.labelOffset = 'C';
        }
        if (props.selectedNode.iconWidth === 48 && props.selectedNode.iconHeight === 48) {
            props.selectedNode.iconWidth = 84;
            props.selectedNode.iconHeight = 38;
        }
    }
    emit('commit');
}

function selectBuiltinIcon(slug: BuiltinIconName): void {
    if (!props.selectedNode) return;
    props.selectedNode.iconType = 'builtin';
    props.selectedNode.builtinIcon = slug;
    emit('commit');
}

function toggleNodeLabelPill(checked: boolean): void {
    if (!props.selectedNode) return;
    props.selectedNode.labelBgColor = checked ? '#0f172a' : null;
    if (checked && !props.selectedNode.labelBorderColor) {
        props.selectedNode.labelBorderColor = '#334155';
    }
    emit('commit');
}

function onBundleMembersChange(event: Event): void {
    if (!props.selectedLink) return;
    const raw = (event.target as HTMLInputElement).value.trim();
    if (raw === '') {
        props.selectedLink.bundleMembers = null;
    } else {
        const num = Number(raw);
        props.selectedLink.bundleMembers = Number.isFinite(num) ? Math.max(2, Math.min(32, Math.round(num))) : null;
    }
    emit('commit');
}

const deviceQuery = ref('');
const deviceResults = ref<DeviceLookupItem[]>([]);
const portQuery = ref('');
const portResults = ref<PortLookupItem[]>([]);
const activeTermIdx = ref<number | null>(null);
const detectedNeighbors = ref<NeighborLookupItem[]>([]);
const neighborsLoading = ref(false);
let neighborFetchSeq = 0;

const selectedLinkDevicePair = computed<{ deviceA: number; deviceB: number } | null>(() => {
    if (!props.selectedLink) return null;
    const nodeA = props.doc.nodes.find((n) => n.id === props.selectedLink!.a.nodeId);
    const nodeB = props.doc.nodes.find((n) => n.id === props.selectedLink!.b.nodeId);
    if (!nodeA?.deviceId || !nodeB?.deviceId || nodeA.deviceId === nodeB.deviceId) {
        return null;
    }
    return { deviceA: nodeA.deviceId, deviceB: nodeB.deviceId };
});

watch(
    selectedLinkDevicePair,
    async (pair) => {
        const seq = ++neighborFetchSeq;
        detectedNeighbors.value = [];
        if (!pair) {
            neighborsLoading.value = false;
            return;
        }
        neighborsLoading.value = true;
        try {
            const res = await apiGet<{ neighbors: NeighborLookupItem[] }>(
                `/weathermap/api/lookup/neighbors?device_a=${pair.deviceA}&device_b=${pair.deviceB}`,
            );
            if (seq === neighborFetchSeq) {
                detectedNeighbors.value = res.neighbors ?? [];
            }
        } catch {
            if (seq === neighborFetchSeq) {
                detectedNeighbors.value = [];
            }
        } finally {
            if (seq === neighborFetchSeq) {
                neighborsLoading.value = false;
            }
        }
    },
    { immediate: true },
);

function makePortTerm(portId: number): TargetTerm {
    return {
        source: 'port',
        portId,
        rrdPath: null,
        dsIn: 'INOCTETS',
        dsOut: 'OUTOCTETS',
        cf: 'AVERAGE',
        staticIn: 0,
        staticOut: 0,
        factor: 1,
        negate: false,
        reverse: false,
    };
}

function bindNeighborSingle(neighbor: NeighborLookupItem): void {
    if (!props.selectedLink) return;
    props.selectedLink.target.terms = [makePortTerm(neighbor.port_a_id)];
    emit('commit');
}

function bindAllNeighborsLacp(): void {
    if (!props.selectedLink || detectedNeighbors.value.length === 0) return;
    props.selectedLink.target.terms = detectedNeighbors.value.map((n) => makePortTerm(n.port_a_id));
    if (!props.selectedLink.bundleStyle || props.selectedLink.bundleStyle === 'none') {
        props.selectedLink.bundleStyle = 'ring';
    }
    emit('commit');
}

let deviceDebounce: number | null = null;
let portDebounce: number | null = null;

function searchDevices(): void {
    if (deviceDebounce !== null) window.clearTimeout(deviceDebounce);
    deviceDebounce = window.setTimeout(async () => {
        try {
            const res = await apiGet<{ devices: DeviceLookupItem[] }>(
                `/weathermap/api/lookup/devices?q=${encodeURIComponent(deviceQuery.value)}`,
            );
            deviceResults.value = res.devices;
        } catch {
            deviceResults.value = [];
        }
    }, 220);
}

function pickDevice(d: DeviceLookupItem): void {
    if (!props.selectedNode) return;
    props.selectedNode.deviceId = d.device_id;
    if (!props.selectedNode.label || props.selectedNode.label.startsWith('Node ')) {
        props.selectedNode.label = d.display || d.hostname;
    }
    if (d.os) {
        props.selectedNode.deviceOsIcon = d.os;
    }
    deviceResults.value = [];
    deviceQuery.value = '';
    emit('commit');
}

function searchPorts(termIdx: number): void {
    activeTermIdx.value = termIdx;
    if (portDebounce !== null) window.clearTimeout(portDebounce);
    portDebounce = window.setTimeout(async () => {
        try {
            const res = await apiGet<{ ports: PortLookupItem[] }>(
                `/weathermap/api/lookup/ports?q=${encodeURIComponent(portQuery.value)}`,
            );
            portResults.value = res.ports;
        } catch {
            portResults.value = [];
        }
    }, 220);
}

function pickPort(p: PortLookupItem, term: TargetTerm): void {
    term.source = 'port';
    term.portId = p.port_id;
    portResults.value = [];
    portQuery.value = '';
    activeTermIdx.value = null;
    emit('commit');
}

function addTargetTerm(source: 'port' | 'rrd' | 'static'): void {
    if (!props.selectedLink) return;
    props.selectedLink.target.terms.push({
        source,
        portId: null,
        rrdPath: null,
        dsIn: 'INOCTETS',
        dsOut: 'OUTOCTETS',
        cf: 'AVERAGE',
        staticIn: source === 'static' ? 100_000_000 : 0,
        staticOut: source === 'static' ? 100_000_000 : 0,
        factor: 1,
        negate: false,
        reverse: false,
    });
    emit('commit');
}

function removeTargetTerm(idx: number): void {
    if (!props.selectedLink) return;
    props.selectedLink.target.terms.splice(idx, 1);
    emit('commit');
}

function clearViaPoints(): void {
    if (!props.selectedLink) return;
    props.selectedLink.via = [];
    emit('select-via', null);
    emit('commit');
}

function removeSingleVia(idx: number): void {
    if (!props.selectedLink) return;
    props.selectedLink.via.splice(idx, 1);
    if (props.selectedViaIndex === idx) {
        emit('select-via', null);
    } else if (props.selectedViaIndex !== null && props.selectedViaIndex > idx) {
        emit('select-via', props.selectedViaIndex - 1);
    }
    emit('commit');
}

function moveVia(idx: number, delta: -1 | 1): void {
    if (!props.selectedLink) return;
    const target = idx + delta;
    if (target < 0 || target >= props.selectedLink.via.length) return;
    const item = props.selectedLink.via[idx]!;
    props.selectedLink.via.splice(idx, 1);
    props.selectedLink.via.splice(target, 0, item);
    emit('select-via', target);
    emit('commit');
}
</script>

<template>
    <aside class="wm-inspector" aria-label="Properties inspector">
        <!-- Multi-Link Bulk Edit Inspector (Shift+Click 2+ links) -->
        <template v-if="selectedLinkIds.length > 1">
            <h3 class="wm-panel-title">{{ selectedLinkIds.length }} Links Selected</h3>
            <p style="font-size: 12px; color: var(--wm-muted); margin-top: 0">
                Only changed fields are updated. Leave any control on &ldquo;Keep existing&rdquo; to preserve each link&rsquo;s current value.
            </p>

            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-width">Width (px)</label>
                        <input
                            id="wm-bl-width"
                            v-model="bulkWidth"
                            type="number"
                            min="1"
                            max="40"
                            placeholder="Keep existing"
                            class="wm-input wm-tabular"
                        />
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-bwlabel">Bandwidth Label</label>
                        <select id="wm-bl-bwlabel" v-model="bulkBwLabel" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="percent">Percent (%)</option>
                            <option value="bits">Bits (K/M/G)</option>
                            <option value="none">None</option>
                        </select>
                    </div>
                </div>

                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-via">VIA Style</label>
                        <select id="wm-bl-via" v-model="bulkViaStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="angled">Angled</option>
                            <option value="curved">Curved</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-arrow">Arrow Style</label>
                        <select id="wm-bl-arrow" v-model="bulkArrowStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="classic">Classic</option>
                            <option value="compact">Compact</option>
                        </select>
                    </div>
                </div>

                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-bundle">LACP / Bundle</label>
                        <select id="wm-bl-bundle" v-model="bulkBundleStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="none">None</option>
                            <option value="ring">Ring Loop</option>
                            <option value="slash">Slash Ticks</option>
                            <option value="double">Double-Strand</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-scale">Scale</label>
                        <select id="wm-bl-scale" v-model="bulkScaleName" class="wm-select">
                            <option value="">Keep existing</option>
                            <option v-for="sName in availableScaleNames" :key="sName" :value="sName">{{ sName }}</option>
                        </select>
                    </div>
                </div>

                <div class="wm-field" style="display: flex; align-items: center; gap: 8px">
                    <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; flex: 1">
                        <input v-model="bulkApplyOutline" type="checkbox" />
                        Set Outline Color
                    </label>
                    <input
                        id="wm-bl-outline"
                        v-model="bulkOutlineColor"
                        type="color"
                        :disabled="!bulkApplyOutline"
                        class="wm-input"
                        style="width: 56px; padding: 2px"
                    />
                </div>

                <button
                    type="button"
                    data-testid="bulk-links-apply"
                    class="wm-btn wm-btn-primary"
                    style="width: 100%"
                    :disabled="!hasBulkLinkChanges"
                    @click="submitBulkLinkEdit(selectedLinkIds)"
                >
                    Apply to {{ selectedLinkIds.length }} Links
                </button>
            </div>

            <button type="button" class="wm-btn wm-btn-danger" style="width: 100%" @click="emit('delete-selected')">
                Delete Selected Links
            </button>
        </template>

        <!-- Multi-select summary (Nodes & Labels) -->
        <template v-else-if="multiCount > 1">
            <h3 class="wm-panel-title">{{ multiSelectionSummary }}</h3>
            <p style="font-size: 12px; color: var(--wm-muted); margin-top: 0">
                Drag any selected node or label on the canvas to move nodes, routed cables (VIA), and labels together.
            </p>

            <!-- Align & Distribute Controls -->
            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <span class="wm-label" style="color: var(--wm-primary); margin-bottom: 6px">Align &amp; Distribute</span>
                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin-bottom: 6px">
                    <button type="button" class="wm-btn" data-align="left" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'left')">Left</button>
                    <button type="button" class="wm-btn" data-align="center-x" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'center-x')">Center H</button>
                    <button type="button" class="wm-btn" data-align="right" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'right')">Right</button>
                    <button type="button" class="wm-btn" data-align="top" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'top')">Top</button>
                    <button type="button" class="wm-btn" data-align="middle-y" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'middle-y')">Middle V</button>
                    <button type="button" class="wm-btn" data-align="bottom" style="padding: 4px 6px; font-size: 11px" @click="emit('align', 'bottom')">Bottom</button>
                </div>
                <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px; margin-bottom: 6px">
                    <button
                        type="button"
                        class="wm-btn"
                        data-distribute="horizontal"
                        :disabled="multiCount < 3"
                        style="padding: 4px 6px; font-size: 11px"
                        @click="emit('distribute', 'horizontal')"
                    >
                        Distribute H
                    </button>
                    <button
                        type="button"
                        class="wm-btn"
                        data-distribute="vertical"
                        :disabled="multiCount < 3"
                        style="padding: 4px 6px; font-size: 11px"
                        @click="emit('distribute', 'vertical')"
                    >
                        Distribute V
                    </button>
                </div>
                <button
                    type="button"
                    data-testid="duplicate-selection-btn"
                    class="wm-btn"
                    style="width: 100%; font-size: 12px"
                    @click="emit('duplicate-selection')"
                >
                    Duplicate Selected (Ctrl+D)
                </button>
            </div>

            <!-- Bulk Edit Connected Links (internal links between selected nodes) -->
            <div
                v-if="connectedLinkIds.length > 0"
                data-testid="connected-links-bulk-card"
                class="wm-field"
                style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)"
            >
                <span class="wm-label" style="color: var(--wm-primary); margin-bottom: 6px">
                    Bulk Edit Connected Links ({{ connectedLinkIds.length }})
                </span>
                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-width">Width (px)</label>
                        <input
                            id="wm-bl-width"
                            v-model="bulkWidth"
                            type="number"
                            min="1"
                            max="40"
                            placeholder="Keep existing"
                            class="wm-input wm-tabular"
                        />
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-bwlabel">Bandwidth Label</label>
                        <select id="wm-bl-bwlabel" v-model="bulkBwLabel" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="percent">Percent (%)</option>
                            <option value="bits">Bits (K/M/G)</option>
                            <option value="none">None</option>
                        </select>
                    </div>
                </div>
                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-via">VIA Style</label>
                        <select id="wm-bl-via" v-model="bulkViaStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="angled">Angled</option>
                            <option value="curved">Curved</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-arrow">Arrow Style</label>
                        <select id="wm-bl-arrow" v-model="bulkArrowStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="classic">Classic</option>
                            <option value="compact">Compact</option>
                        </select>
                    </div>
                </div>
                <div class="wm-row wm-field">
                    <div>
                        <label class="wm-label" for="wm-bl-bundle">LACP / Bundle</label>
                        <select id="wm-bl-bundle" v-model="bulkBundleStyle" class="wm-select">
                            <option value="">Keep existing</option>
                            <option value="none">None</option>
                            <option value="ring">Ring Loop</option>
                            <option value="slash">Slash Ticks</option>
                            <option value="double">Double-Strand</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-bl-scale">Scale</label>
                        <select id="wm-bl-scale" v-model="bulkScaleName" class="wm-select">
                            <option value="">Keep existing</option>
                            <option v-for="sName in availableScaleNames" :key="sName" :value="sName">{{ sName }}</option>
                        </select>
                    </div>
                </div>
                <div class="wm-field" style="display: flex; align-items: center; gap: 8px">
                    <label style="display: flex; align-items: center; gap: 6px; font-size: 12px; flex: 1">
                        <input v-model="bulkApplyOutline" type="checkbox" />
                        Set Outline Color
                    </label>
                    <input
                        id="wm-bl-outline"
                        v-model="bulkOutlineColor"
                        type="color"
                        :disabled="!bulkApplyOutline"
                        class="wm-input"
                        style="width: 56px; padding: 2px"
                    />
                </div>
                <button
                    type="button"
                    data-testid="bulk-links-apply"
                    class="wm-btn wm-btn-primary"
                    style="width: 100%"
                    :disabled="!hasBulkLinkChanges"
                    @click="submitBulkLinkEdit(connectedLinkIds)"
                >
                    Apply to {{ connectedLinkIds.length }} Connected {{ connectedLinkIds.length === 1 ? 'Link' : 'Links' }}
                </button>
            </div>

            <button type="button" class="wm-btn wm-btn-danger" style="width: 100%" @click="emit('delete-selected')">
                Delete Selected Items
            </button>
        </template>

        <!-- Selected Map Title Inspector -->
        <template v-else-if="selectedCanvasItem === 'title'">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
                <h3 class="wm-panel-title" style="margin: 0">Map Title</h3>
                <button
                    type="button"
                    class="wm-btn wm-btn-danger"
                    @click="doc.canvas.title = ''; emit('commit')"
                >
                    Clear Title
                </button>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-t-text">Title Text</label>
                <input id="wm-t-text" v-model="doc.canvas.title" class="wm-input" placeholder="Network Weathermap" @change="emit('commit')" />
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-t-x">X</label>
                    <input id="wm-t-x" v-model.number="doc.canvas.titleX" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-t-y">Y</label>
                    <input id="wm-t-y" v-model.number="doc.canvas.titleY" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-t-size">Font Size (px)</label>
                    <input id="wm-t-size" v-model.number="doc.canvas.titleFontSize" type="number" min="6" max="72" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-t-color">Text Color</label>
                    <input id="wm-t-color" v-model="doc.canvas.titleColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <p style="font-size: 12px; color: var(--wm-muted); margin: 0">
                Tip: Drag the title directly on the canvas to reposition it.
            </p>
        </template>

        <!-- Selected Timestamp Inspector -->
        <template v-else-if="selectedCanvasItem === 'timestamp'">
            <h3 class="wm-panel-title">Timestamp</h3>

            <div class="wm-field">
                <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
                    <input id="wm-ts-show" v-model="doc.canvas.showTimestamp" type="checkbox" @change="emit('commit')" />
                    Show Updated Timestamp
                </label>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-ts-x">X</label>
                    <input id="wm-ts-x" v-model.number="doc.canvas.timestampX" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-ts-y">Y</label>
                    <input id="wm-ts-y" v-model.number="doc.canvas.timestampY" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-ts-size">Font Size (px)</label>
                    <input id="wm-ts-size" v-model.number="doc.canvas.timestampFontSize" type="number" min="6" max="48" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-ts-color">Text Color</label>
                    <input id="wm-ts-color" v-model="doc.canvas.timestampColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <p style="font-size: 12px; color: var(--wm-muted); margin: 0">
                Tip: Drag the timestamp directly on the canvas to reposition it.
            </p>
        </template>

        <!-- Selected Free-Floating Static Label (Annotation) Inspector -->
        <template v-else-if="selectedAnnotation">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
                <h3 class="wm-panel-title" style="margin: 0">Static Label</h3>
                <button type="button" class="wm-btn wm-btn-danger" @click="emit('delete-selected')">Delete</button>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-a-text">Label Text (multi-line supported)</label>
                <textarea
                    id="wm-a-text"
                    v-model="selectedAnnotation.text"
                    rows="3"
                    class="wm-input"
                    style="resize: vertical; min-height: 70px"
                    placeholder="e.g. Telkom Astinet&#10;CID: 1029384&#10;10 Gbps"
                    @change="emit('commit')"
                />
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-a-x">X</label>
                    <input id="wm-a-x" v-model.number="selectedAnnotation.x" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-a-y">Y</label>
                    <input id="wm-a-y" v-model.number="selectedAnnotation.y" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-a-style">Style</label>
                    <select id="wm-a-style" v-model="selectedAnnotation.style" class="wm-select" @change="emit('commit')">
                        <option value="card">Card (Background + Border)</option>
                        <option value="plain">Plain Text (Transparent)</option>
                    </select>
                </div>
                <div>
                    <label class="wm-label" for="wm-a-align">Alignment</label>
                    <select id="wm-a-align" v-model="selectedAnnotation.align" class="wm-select" @change="emit('commit')">
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                    </select>
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-a-fsize">Font Size (px)</label>
                    <input id="wm-a-fsize" v-model.number="selectedAnnotation.fontSize" type="number" min="8" max="48" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-a-tcol">Text Color</label>
                    <input id="wm-a-tcol" v-model="selectedAnnotation.textColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <div v-if="selectedAnnotation.style === 'card'" class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-a-bg">Background</label>
                    <input id="wm-a-bg" v-model="selectedAnnotation.bgColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-a-border">Border</label>
                    <input id="wm-a-border" v-model="selectedAnnotation.borderColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <!-- Vendor Logo Attachment for Static Label -->
            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <span class="wm-label" style="color: var(--wm-primary)">Vendor Logo / Icon (Reusable Folder)</span>
                <div v-if="selectedAnnotation.iconAssetId" style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px">
                    <img
                        :src="`/weathermap/api/assets/${selectedAnnotation.iconAssetId}`"
                        alt="Vendor logo preview"
                        style="width: 36px; height: 36px; object-fit: contain; background: #020617; border: 1px solid var(--wm-border); border-radius: 4px; padding: 3px"
                    />
                    <span style="font-size: 12px; color: var(--wm-muted); flex: 1">Asset #{{ selectedAnnotation.iconAssetId }}</span>
                    <button
                        type="button"
                        class="wm-btn wm-btn-danger"
                        style="min-height: 26px; padding: 2px 8px; font-size: 11px"
                        @click="selectedAnnotation.iconAssetId = null; emit('commit')"
                    >
                        Remove
                    </button>
                </div>
                <button type="button" class="wm-btn" style="width: 100%; margin-bottom: 8px" @click="emit('open-assets', 'vendor')">
                    Choose / Upload Vendor Logo
                </button>
                <div v-if="selectedAnnotation.iconAssetId" class="wm-row">
                    <div>
                        <label class="wm-label" for="wm-a-ipos">Logo Position</label>
                        <select id="wm-a-ipos" v-model="selectedAnnotation.iconPosition" class="wm-select" @change="emit('commit')">
                            <option value="left">Left of Text</option>
                            <option value="top">Above Text</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-a-isize">Logo Size (px)</label>
                        <input id="wm-a-isize" v-model.number="selectedAnnotation.iconSize" type="number" min="12" max="128" class="wm-input wm-tabular" @change="emit('commit')" />
                    </div>
                </div>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-a-submap">Link to Submap (Drill-Down)</label>
                <select
                    id="wm-a-submap"
                    class="wm-select"
                    :value="getSelectedSubmapId(selectedAnnotation.infoUrl)"
                    @change="onSubmapSelect(selectedAnnotation, $event)"
                >
                    <option value="">&mdash; None / Custom URL &mdash;</option>
                    <option
                        v-if="!hasSubmapOption(getSelectedSubmapId(selectedAnnotation.infoUrl))"
                        :value="getSelectedSubmapId(selectedAnnotation.infoUrl)"
                    >
                        {{ getFallbackSubmapLabel(getSelectedSubmapId(selectedAnnotation.infoUrl)) }}
                    </option>
                    <option v-for="m in availableMaps" :key="m.id" :value="String(m.id)">
                        {{ m.name }} (#{{ m.id }})
                    </option>
                </select>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-a-url">Click URL (optional)</label>
                <input id="wm-a-url" v-model="selectedAnnotation.infoUrl" class="wm-input" placeholder="https://... or /device/..." @change="emit('commit')" />
            </div>
        </template>

        <!-- Selected Node Inspector -->
        <template v-else-if="selectedNode">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
                <h3 class="wm-panel-title" style="margin: 0">Node: {{ selectedNode.id }}</h3>
                <button type="button" class="wm-btn wm-btn-danger" @click="emit('delete-selected')">Delete</button>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-n-label">Label</label>
                <input id="wm-n-label" v-model="selectedNode.label" class="wm-input" @change="emit('commit')" />
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-n-x">X</label>
                    <input id="wm-n-x" v-model.number="selectedNode.x" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-n-y">Y</label>
                    <input id="wm-n-y" v-model.number="selectedNode.y" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-n-dev-search">Link to LibreNMS Device (ID: {{ selectedNode.deviceId ?? 'none' }})</label>
                <input
                    id="wm-n-dev-search"
                    v-model="deviceQuery"
                    class="wm-input"
                    placeholder="Search device hostname..."
                    @input="searchDevices"
                />
                <div v-if="deviceResults.length > 0" class="wm-dropdown">
                    <button
                        v-for="d in deviceResults"
                        :key="d.device_id"
                        type="button"
                        class="wm-dropdown-item"
                        @click="pickDevice(d)"
                    >
                        <strong>{{ d.display || d.hostname }}</strong>
                        <span style="color: var(--wm-muted); font-size: 11px">{{ d.os || 'device' }} #{{ d.device_id }}</span>
                    </button>
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-n-icon">Icon Style</label>
                    <select id="wm-n-icon" v-model="selectedNode.iconType" class="wm-select" @change="onNodeIconTypeChange">
                        <option value="shape:box">Box</option>
                        <option value="shape:round">Round</option>
                        <option value="builtin">Built-in Topology Icon</option>
                        <option value="asset">Custom Logo (Library / Upload)</option>
                    </select>
                </div>
                <div>
                    <label class="wm-label" for="wm-n-loff">Label Offset</label>
                    <input
                        id="wm-n-loff"
                        v-model="selectedNode.labelOffset"
                        class="wm-input"
                        placeholder="C, N, S, E, W, dx:dy"
                        @change="emit('commit')"
                    />
                </div>
            </div>

            <div v-if="!isIconNode(selectedNode)" class="wm-field">
                <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
                    <input v-model="selectedNode.autoWidth" type="checkbox" @change="emit('commit')" />
                    Auto-fit width to label length
                </label>
            </div>

            <div
                v-if="selectedNode.iconType === 'builtin' || selectedNode.iconType === 'device-os'"
                class="wm-field"
                style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)"
            >
                <span class="wm-label" style="color: var(--wm-primary); margin-bottom: 6px">Built-in Topology Icons</span>
                <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px">
                    <button
                        v-for="item in BUILTIN_ICONS"
                        :key="item.slug"
                        type="button"
                        class="wm-btn"
                        :class="{ 'wm-btn-active': (selectedNode.builtinIcon || 'router') === item.slug }"
                        style="flex-direction: column; padding: 6px 4px; height: auto; gap: 4px"
                        @click="selectBuiltinIcon(item.slug)"
                    >
                        <img :src="`/weathermap/assets/icons/${item.slug}.png`" :alt="item.label" style="width: 30px; height: 30px; object-fit: contain" />
                        <span style="font-size: 10px; line-height: 1.1; text-align: center">{{ item.label }}</span>
                    </button>
                </div>
            </div>

            <div v-if="selectedNode.iconType === 'asset'" class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <div v-if="selectedNode.iconAssetId" style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px">
                    <img
                        :src="`/weathermap/api/assets/${selectedNode.iconAssetId}`"
                        alt="Custom node logo preview"
                        style="width: 36px; height: 36px; object-fit: contain; background: #020617; border: 1px solid var(--wm-border); border-radius: 4px; padding: 3px"
                    />
                    <span style="font-size: 12px; color: var(--wm-muted); flex: 1">Asset #{{ selectedNode.iconAssetId }}</span>
                </div>
                <button type="button" class="wm-btn" style="width: 100%" @click="emit('open-assets', 'icon')">
                    Choose / Upload Custom Logo ({{ selectedNode.iconAssetId ? `#${selectedNode.iconAssetId}` : 'None' }})
                </button>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-n-w">{{ !isIconNode(selectedNode) && selectedNode.autoWidth ? 'Min Width' : 'Width' }}</label>
                    <input id="wm-n-w" v-model.number="selectedNode.iconWidth" type="number" min="16" max="512" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-n-h">Height</label>
                    <input id="wm-n-h" v-model.number="selectedNode.iconHeight" type="number" min="16" max="512" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-n-lfsize">Label Size (px)</label>
                    <input id="wm-n-lfsize" v-model.number="selectedNode.labelFontSize" type="number" min="6" max="48" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-n-lcol">Label Text</label>
                    <input id="wm-n-lcol" v-model="selectedNode.labelColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <div
                v-if="isIconNode(selectedNode) || (selectedNode.labelOffset || 'C').trim().toUpperCase() !== 'C'"
                class="wm-field"
                style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)"
            >
                <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 6px">
                    <input
                        type="checkbox"
                        :checked="selectedNode.labelBgColor !== null && selectedNode.labelBgColor !== ''"
                        @change="toggleNodeLabelPill(($event.target as HTMLInputElement).checked)"
                    />
                    Show label background box (Classic Weathermap)
                </label>
                <div v-if="selectedNode.labelBgColor !== null && selectedNode.labelBgColor !== ''" class="wm-row">
                    <div>
                        <label class="wm-label" for="wm-n-lbg">Label BG</label>
                        <input id="wm-n-lbg" v-model="selectedNode.labelBgColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                    </div>
                    <div>
                        <label class="wm-label" for="wm-n-lborder">Label Border</label>
                        <input
                            id="wm-n-lborder"
                            :value="selectedNode.labelBorderColor || '#334155'"
                            type="color"
                            class="wm-input"
                            style="padding: 2px"
                            @change="selectedNode.labelBorderColor = ($event.target as HTMLInputElement).value; emit('commit')"
                        />
                    </div>
                </div>
            </div>

            <div v-if="!isIconNode(selectedNode)" class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-n-bg">Fill Color</label>
                    <input id="wm-n-bg" v-model="selectedNode.bgColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-n-out">Outline</label>
                    <input id="wm-n-out" v-model="selectedNode.outlineColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-n-submap">Link to Submap (Drill-Down)</label>
                <select
                    id="wm-n-submap"
                    class="wm-select"
                    :value="getSelectedSubmapId(selectedNode.infoUrl)"
                    @change="onSubmapSelect(selectedNode, $event)"
                >
                    <option value="">&mdash; None / Custom URL &mdash;</option>
                    <option
                        v-if="!hasSubmapOption(getSelectedSubmapId(selectedNode.infoUrl))"
                        :value="getSelectedSubmapId(selectedNode.infoUrl)"
                    >
                        {{ getFallbackSubmapLabel(getSelectedSubmapId(selectedNode.infoUrl)) }}
                    </option>
                    <option v-for="m in availableMaps" :key="m.id" :value="String(m.id)">
                        {{ m.name }} (#{{ m.id }})
                    </option>
                </select>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-n-url">Custom Click URL (optional)</label>
                <input id="wm-n-url" v-model="selectedNode.infoUrl" class="wm-input" placeholder="/device/device=1/" @change="emit('commit')" />
            </div>
        </template>

        <!-- Selected Link Inspector -->
        <template v-else-if="selectedLink">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px">
                <h3 class="wm-panel-title" style="margin: 0">Link: {{ selectedLink.a.nodeId }} &harr; {{ selectedLink.b.nodeId }}</h3>
                <button type="button" class="wm-btn wm-btn-danger" @click="emit('delete-selected')">Delete</button>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-l-offa">Offset A</label>
                    <input id="wm-l-offa" v-model="selectedLink.a.offset" class="wm-input" placeholder="C, N, E, 10:0" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-l-offb">Offset B</label>
                    <input id="wm-l-offb" v-model="selectedLink.b.offset" class="wm-input" placeholder="C, S, W, -10:0" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-l-via">VIA Style</label>
                    <select id="wm-l-via" v-model="selectedLink.viaStyle" class="wm-select" @change="emit('commit')">
                        <option value="curved">Curved (Catmull-Rom)</option>
                        <option value="angled">Angled</option>
                    </select>
                </div>
                <div>
                    <label class="wm-label" for="wm-l-arrow">Arrow Style</label>
                    <select id="wm-l-arrow" v-model="selectedLink.arrowStyle" class="wm-select" @change="emit('commit')">
                        <option value="classic">Classic</option>
                        <option value="compact">Compact</option>
                    </select>
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-l-width">Width (px)</label>
                    <input id="wm-l-width" v-model.number="selectedLink.width" type="number" min="2" max="40" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-l-bwlabel">Bandwidth Label</label>
                    <select id="wm-l-bwlabel" v-model="selectedLink.bwLabel" class="wm-select" @change="emit('commit')">
                        <option value="percent">Percent (%)</option>
                        <option value="bits">Bits (K/M/G)</option>
                        <option value="none">None</option>
                    </select>
                </div>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-l-split">Split Position ({{ Math.round(selectedLink.splitPos * 100) }}%)</label>
                <input
                    id="wm-l-split"
                    v-model.number="selectedLink.splitPos"
                    type="range"
                    min="0.15"
                    max="0.85"
                    step="0.05"
                    style="width: 100%"
                    @change="emit('commit')"
                />
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-l-inpos">In Label Pos ({{ Math.round(selectedLink.inLabelPos * 100) }}%)</label>
                    <input id="wm-l-inpos" v-model.number="selectedLink.inLabelPos" type="range" min="0.1" max="0.9" step="0.05" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-l-outpos">Out Label Pos ({{ Math.round(selectedLink.outLabelPos * 100) }}%)</label>
                    <input id="wm-l-outpos" v-model.number="selectedLink.outLabelPos" type="range" min="0.1" max="0.9" step="0.05" @change="emit('commit')" />
                </div>
            </div>

            <!-- LACP / Link Aggregation & Parallel Clone -->
            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <span class="wm-label" style="color: var(--wm-primary); margin-bottom: 6px">LACP / Multi-Link Tools</span>
                <div class="wm-row" style="margin-bottom: 8px">
                    <div>
                        <label class="wm-label" for="wm-l-bundle">LACP / Bundle Marker</label>
                        <select id="wm-l-bundle" v-model="selectedLink.bundleStyle" class="wm-select" @change="emit('commit')">
                            <option value="none">None (Single Link)</option>
                            <option value="ring">Ring Loop (Port-Channel)</option>
                            <option value="slash">Slash Tick Marks (//)</option>
                            <option value="double">Double-Strand Core</option>
                        </select>
                    </div>
                    <div>
                        <label class="wm-label" for="wm-l-bundle-members">Members (&times;N)</label>
                        <input
                            id="wm-l-bundle-members"
                            :value="selectedLink.bundleMembers ?? ''"
                            type="number"
                            min="2"
                            max="32"
                            placeholder="Auto"
                            class="wm-input wm-tabular"
                            @change="onBundleMembersChange"
                        />
                    </div>
                </div>
                <button
                    type="button"
                    class="wm-btn"
                    style="width: 100%; min-height: 30px; font-size: 12px"
                    title="Duplicate this link as a parallel lane between the same two nodes (keeps 90° VIA routes orthogonal)"
                    @click="emit('clone-parallel-link')"
                >
                    Clone Parallel Link
                </button>
            </div>

            <!-- Vendor / Static Label Section -->
            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <span class="wm-label" style="color: var(--wm-primary); margin-bottom: 6px">Vendor / Static Label</span>

                <div class="wm-field" style="margin-bottom: 8px">
                    <label class="wm-label" for="wm-l-slabel">Static Description (ISP, Vendor, CID)</label>
                    <input
                        id="wm-l-slabel"
                        v-model="selectedLink.staticLabel"
                        class="wm-input"
                        placeholder="e.g. Telkom Astinet 10G"
                        @change="emit('commit')"
                    />
                </div>

                <div style="margin-bottom: 8px">
                    <div v-if="selectedLink.vendorIconAssetId" style="display: flex; align-items: center; gap: 8px; margin-bottom: 6px">
                        <img
                            :src="`/weathermap/api/assets/${selectedLink.vendorIconAssetId}`"
                            alt="Vendor logo preview"
                            style="width: 28px; height: 28px; object-fit: contain; background: #020617; border: 1px solid var(--wm-border); border-radius: 4px; padding: 2px"
                        />
                        <span style="font-size: 12px; color: var(--wm-muted); flex: 1">Logo #{{ selectedLink.vendorIconAssetId }}</span>
                        <button
                            type="button"
                            class="wm-btn wm-btn-danger"
                            style="min-height: 24px; padding: 2px 8px; font-size: 11px"
                            @click="selectedLink.vendorIconAssetId = null; emit('commit')"
                        >
                            Remove
                        </button>
                    </div>
                    <button type="button" class="wm-btn" style="width: 100%; min-height: 30px; font-size: 12px" @click="emit('open-assets', 'vendor')">
                        Choose / Upload Vendor Logo
                    </button>
                </div>

                <template v-if="selectedLink.staticLabel || selectedLink.vendorIconAssetId">
                    <div class="wm-field" style="margin-bottom: 6px">
                        <label class="wm-label" for="wm-l-spos">Badge Position ({{ Math.round(selectedLink.staticLabelPos * 100) }}%)</label>
                        <input
                            id="wm-l-spos"
                            v-model.number="selectedLink.staticLabelPos"
                            type="range"
                            min="0.05"
                            max="0.95"
                            step="0.05"
                            style="width: 100%"
                            @change="emit('commit')"
                        />
                    </div>

                    <div class="wm-row" style="margin-bottom: 6px">
                        <div>
                            <label class="wm-label" for="wm-l-sox">Offset X</label>
                            <input id="wm-l-sox" v-model.number="selectedLink.staticLabelOffsetX" type="number" min="-400" max="400" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                        <div>
                            <label class="wm-label" for="wm-l-soy">Offset Y</label>
                            <input id="wm-l-soy" v-model.number="selectedLink.staticLabelOffsetY" type="number" min="-400" max="400" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                    </div>

                    <div class="wm-row" style="margin-bottom: 6px">
                        <div>
                            <label class="wm-label" for="wm-l-sfsize">Font Size</label>
                            <input id="wm-l-sfsize" v-model.number="selectedLink.staticLabelFontSize" type="number" min="7" max="24" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                        <div v-if="selectedLink.vendorIconAssetId">
                            <label class="wm-label" for="wm-l-visize">Logo Size (px)</label>
                            <input id="wm-l-visize" v-model.number="selectedLink.vendorIconSize" type="number" min="12" max="40" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                    </div>

                    <div class="wm-row" style="margin-bottom: 6px">
                        <div>
                            <label class="wm-label" for="wm-l-sbg">Badge BG</label>
                            <input id="wm-l-sbg" v-model="selectedLink.staticLabelBgColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                        </div>
                        <div>
                            <label class="wm-label" for="wm-l-stxt">Badge Text</label>
                            <input id="wm-l-stxt" v-model="selectedLink.staticLabelTextColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                        </div>
                    </div>

                    <div style="font-size: 11px; color: var(--wm-muted)">
                        Tip: Drag the badge directly on the canvas to adjust Offset X/Y.
                    </div>
                </template>

                <details style="margin-top: 8px">
                    <summary style="cursor: pointer; font-size: 12px; color: var(--wm-muted)">
                        Direction Comments (Out / In)
                    </summary>
                    <div style="margin-top: 6px">
                        <div class="wm-field" style="margin-bottom: 6px">
                            <label class="wm-label" for="wm-l-outc">Out Comment ({{ selectedLink.a.nodeId }} &rarr; {{ selectedLink.b.nodeId }})</label>
                            <input id="wm-l-outc" v-model="selectedLink.outComment" class="wm-input" placeholder="Optional note" @change="emit('commit')" />
                        </div>
                        <div class="wm-field" style="margin-bottom: 0">
                            <label class="wm-label" for="wm-l-inc">In Comment ({{ selectedLink.b.nodeId }} &rarr; {{ selectedLink.a.nodeId }})</label>
                            <input id="wm-l-inc" v-model="selectedLink.inComment" class="wm-input" placeholder="Optional note" @change="emit('commit')" />
                        </div>
                    </div>
                </details>
            </div>

            <!-- VIA Waypoints Manager -->
            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
                    <span class="wm-label" style="margin: 0; color: var(--wm-primary)">VIA Waypoints ({{ selectedLink.via.length }})</span>
                    <button
                        v-if="selectedLink.via.length > 0"
                        type="button"
                        class="wm-btn wm-btn-danger"
                        style="min-height: 24px; padding: 2px 8px; font-size: 11px"
                        @click="clearViaPoints"
                    >
                        Clear
                    </button>
                </div>

                <div style="display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; margin-bottom: 8px">
                    <button type="button" class="wm-btn" style="min-height: 28px; padding: 2px 6px; font-size: 11px" @click="emit('add-via-midpoint')">
                        + Bend
                    </button>
                    <button
                        type="button"
                        class="wm-btn"
                        style="min-height: 28px; padding: 2px 6px; font-size: 11px"
                        title="Generate 1-corner L-shape angled route (click again to flip)"
                        @click="emit('apply-route', 'L')"
                    >
                        L-Bend
                    </button>
                    <button
                        type="button"
                        class="wm-btn"
                        style="min-height: 28px; padding: 2px 6px; font-size: 11px"
                        title="Generate 2-corner Z-shape angled route (click again to flip)"
                        @click="emit('apply-route', 'Z')"
                    >
                        Z-Bend
                    </button>
                </div>

                <div v-if="selectedLink.via.length === 0" style="font-size: 11px; color: var(--wm-muted)">
                    Click the <strong>+</strong> midpoint handles on the canvas or double-click any segment to add bends.
                </div>

                <div v-else style="display: flex; flex-direction: column; gap: 5px">
                    <div
                        v-for="(vp, vIdx) in selectedLink.via"
                        :key="vIdx"
                        style="display: grid; grid-template-columns: 24px 1fr 1fr 24px 24px 24px; gap: 4px; align-items: center; padding: 3px; border-radius: 4px"
                        :style="{ background: selectedViaIndex === vIdx ? 'rgba(56,189,248,0.18)' : 'transparent' }"
                        @click="emit('select-via', vIdx)"
                    >
                        <span class="wm-tabular" style="font-size: 11px; font-weight: 700; color: var(--wm-muted)">#{{ vIdx + 1 }}</span>
                        <input
                            v-model.number="vp.x"
                            type="number"
                            aria-label="VIA X"
                            class="wm-input wm-tabular"
                            style="min-height: 26px; padding: 2px 6px; font-size: 12px"
                            @change="emit('commit')"
                        />
                        <input
                            v-model.number="vp.y"
                            type="number"
                            aria-label="VIA Y"
                            class="wm-input wm-tabular"
                            style="min-height: 26px; padding: 2px 6px; font-size: 12px"
                            @change="emit('commit')"
                        />
                        <button
                            type="button"
                            class="wm-btn"
                            style="min-height: 24px; padding: 0; font-size: 11px"
                            :disabled="vIdx === 0"
                            aria-label="Move waypoint up"
                            @click.stop="moveVia(vIdx, -1)"
                        >
                            &uarr;
                        </button>
                        <button
                            type="button"
                            class="wm-btn"
                            style="min-height: 24px; padding: 0; font-size: 11px"
                            :disabled="vIdx === selectedLink.via.length - 1"
                            aria-label="Move waypoint down"
                            @click.stop="moveVia(vIdx, 1)"
                        >
                            &darr;
                        </button>
                        <button
                            type="button"
                            class="wm-btn wm-btn-danger"
                            style="min-height: 24px; padding: 0; font-size: 11px"
                            aria-label="Remove waypoint"
                            @click.stop="removeSingleVia(vIdx)"
                        >
                            &times;
                        </button>
                    </div>
                </div>
            </div>

            <hr style="border: 0; border-top: 1px solid var(--wm-border); margin: 12px 0" />

            <!-- Capacity -->
            <div class="wm-field">
                <label class="wm-label" for="wm-l-capsrc">Capacity Source</label>
                <select id="wm-l-capsrc" v-model="selectedLink.capacity.source" class="wm-select" @change="emit('commit')">
                    <option value="ifSpeed">Auto from Port ifSpeed</option>
                    <option value="manual">Manual Override (rate-limited links)</option>
                </select>
            </div>
            <div v-if="selectedLink.capacity.source === 'manual'" class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-l-capin">In bps ({{ formatBits(selectedLink.capacity.inBps) }})</label>
                    <input id="wm-l-capin" v-model.number="selectedLink.capacity.inBps" type="number" min="1000" step="1000000" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-l-capout">Out bps ({{ formatBits(selectedLink.capacity.outBps) }})</label>
                    <input id="wm-l-capout" v-model.number="selectedLink.capacity.outBps" type="number" min="1000" step="1000000" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <hr style="border: 0; border-top: 1px solid var(--wm-border); margin: 12px 0" />

            <!-- Detected Neighbor Links (LLDP / CDP) -->
            <div
                v-if="detectedNeighbors.length > 0"
                data-testid="neighbor-links-card"
                class="wm-field"
                style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.55)"
            >
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px">
                    <span class="wm-label" style="margin: 0; color: var(--wm-primary)">
                        Detected Neighbor Links (LLDP/CDP)
                    </span>
                    <span class="wm-badge">{{ detectedNeighbors.length }}</span>
                </div>
                <div style="display: flex; flex-direction: column; gap: 5px; margin-bottom: 6px">
                    <div
                        v-for="n in detectedNeighbors"
                        :key="`${n.port_a_id}:${n.port_b_id}`"
                        style="display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 5px 6px; border: 1px solid var(--wm-border); border-radius: 5px; font-size: 11px"
                    >
                        <div style="min-width: 0; flex: 1">
                            <div style="font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">
                                {{ n.port_a_name }} &harr; {{ n.port_b_name }}
                            </div>
                            <div style="color: var(--wm-muted)">
                                {{ n.protocol.toUpperCase() }}
                                <template v-if="n.if_speed > 0"> · {{ formatBits(n.if_speed) }}bps</template>
                                · {{ n.is_oper_up ? 'UP' : 'DOWN' }}
                            </div>
                        </div>
                        <button
                            type="button"
                            class="wm-btn"
                            style="min-height: 24px; padding: 2px 8px; font-size: 11px; flex: 0 0 auto"
                            @click="bindNeighborSingle(n)"
                        >
                            Bind
                        </button>
                    </div>
                </div>
                <button
                    v-if="detectedNeighbors.length >= 2"
                    type="button"
                    class="wm-btn wm-btn-primary"
                    style="width: 100%; min-height: 28px; font-size: 11px"
                    @click="bindAllNeighborsLacp"
                >
                    Bind All as LACP ({{ detectedNeighbors.length }} ports)
                </button>
            </div>

            <!-- Target Expression Builder (LAG / aggregation / math) -->
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px">
                <span class="wm-label" style="margin: 0; color: var(--wm-primary)">Data Targets (summed)</span>
                <div style="display: flex; gap: 4px">
                    <button type="button" class="wm-btn" style="min-height: 28px; padding: 2px 8px" @click="addTargetTerm('port')">+ Port</button>
                    <button type="button" class="wm-btn" style="min-height: 28px; padding: 2px 8px" @click="addTargetTerm('rrd')">+ RRD</button>
                    <button type="button" class="wm-btn" style="min-height: 28px; padding: 2px 8px" @click="addTargetTerm('static')">+ Static</button>
                </div>
            </div>

            <div v-if="selectedLink.target.terms.length === 0" style="font-size: 12px; color: var(--wm-muted); margin-bottom: 10px">
                No datasource attached yet. Add a Port, RRD, or Static target.
            </div>

            <div
                v-for="(term, idx) in selectedLink.target.terms"
                :key="idx"
                style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; margin-bottom: 8px; background: rgba(15,23,42,0.6)"
            >
                <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 6px">
                    <span class="wm-badge">{{ term.source.toUpperCase() }} #{{ idx + 1 }}</span>
                    <button type="button" class="wm-btn wm-btn-danger" style="min-height: 24px; padding: 2px 8px" @click="removeTargetTerm(idx)">
                        &times;
                    </button>
                </div>

                <template v-if="term.source === 'port'">
                    <div class="wm-field" style="margin-bottom: 6px">
                        <label class="wm-label">Port ID: {{ term.portId ?? 'Unassigned' }}</label>
                        <input
                            v-model="portQuery"
                            class="wm-input"
                            placeholder="Search hostname or ifName..."
                            @focus="searchPorts(idx)"
                            @input="searchPorts(idx)"
                        />
                        <div v-if="activeTermIdx === idx && portResults.length > 0" class="wm-dropdown">
                            <button
                                v-for="p in portResults"
                                :key="p.port_id"
                                type="button"
                                class="wm-dropdown-item"
                                @click="pickPort(p, term)"
                            >
                                <strong>{{ p.hostname }} — {{ p.ifName }}</strong>
                                <span style="color: var(--wm-muted); font-size: 11px">
                                    {{ p.ifAlias || 'port' }} · {{ formatBits(p.ifSpeed) }}bps (#{{ p.port_id }})
                                </span>
                            </button>
                        </div>
                    </div>
                </template>

                <template v-else-if="term.source === 'rrd'">
                    <div class="wm-field" style="margin-bottom: 6px">
                        <label class="wm-label">Relative RRD Path (inside rrd_dir)</label>
                        <input v-model="term.rrdPath" class="wm-input" placeholder="core-rtr-01/port-id12.rrd" @change="emit('commit')" />
                    </div>
                    <div class="wm-row" style="margin-bottom: 6px">
                        <input v-model="term.dsIn" class="wm-input" placeholder="INOCTETS" aria-label="DS In" @change="emit('commit')" />
                        <input v-model="term.dsOut" class="wm-input" placeholder="OUTOCTETS" aria-label="DS Out" @change="emit('commit')" />
                    </div>
                </template>

                <template v-else>
                    <div class="wm-row" style="margin-bottom: 6px">
                        <div>
                            <label class="wm-label">In bps</label>
                            <input v-model.number="term.staticIn" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                        <div>
                            <label class="wm-label">Out bps</label>
                            <input v-model.number="term.staticOut" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                        </div>
                    </div>
                </template>

                <div style="display: flex; align-items: center; gap: 8px; font-size: 12px">
                    <label style="display: flex; align-items: center; gap: 4px">
                        Factor
                        <input v-model.number="term.factor" type="number" step="0.5" class="wm-input wm-tabular" style="width: 64px; min-height: 26px" @change="emit('commit')" />
                    </label>
                    <label style="display: flex; align-items: center; gap: 4px">
                        <input v-model="term.negate" type="checkbox" @change="emit('commit')" /> Minus
                    </label>
                    <label style="display: flex; align-items: center; gap: 4px">
                        <input v-model="term.reverse" type="checkbox" @change="emit('commit')" /> Swap
                    </label>
                </div>
            </div>

            <div class="wm-field">
                <label class="wm-label" for="wm-l-url">Custom Click URL (optional)</label>
                <input id="wm-l-url" v-model="selectedLink.infoUrl" class="wm-input" placeholder="/device/device=1/tab=port/..." @change="emit('commit')" />
            </div>
        </template>

        <!-- Canvas Inspector (when nothing is selected) -->
        <template v-else>
            <h3 class="wm-panel-title">Canvas Properties</h3>

            <div class="wm-field">
                <label class="wm-label" for="wm-c-title">Map Title</label>
                <input id="wm-c-title" v-model="doc.canvas.title" class="wm-input" placeholder="Leave empty to hide title" @change="emit('commit')" />
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-c-title-x">Title X</label>
                    <input id="wm-c-title-x" v-model.number="doc.canvas.titleX" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-c-title-y">Title Y</label>
                    <input id="wm-c-title-y" v-model.number="doc.canvas.titleY" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-c-title-size">Title Size (px)</label>
                    <input id="wm-c-title-size" v-model.number="doc.canvas.titleFontSize" type="number" min="6" max="72" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-c-title-color">Title Color</label>
                    <input id="wm-c-title-color" v-model="doc.canvas.titleColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-field" style="padding: 8px; border: 1px solid var(--wm-border); border-radius: 6px; background: rgba(15,23,42,0.5)">
                <label style="display: flex; align-items: center; gap: 8px; font-size: 13px; margin-bottom: 8px">
                    <input id="wm-c-ts-show" v-model="doc.canvas.showTimestamp" type="checkbox" @change="emit('commit')" />
                    Show Updated Timestamp
                </label>
                <div class="wm-row" style="margin-bottom: 6px">
                    <div>
                        <label class="wm-label" for="wm-c-ts-x">Timestamp X</label>
                        <input id="wm-c-ts-x" v-model.number="doc.canvas.timestampX" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                    </div>
                    <div>
                        <label class="wm-label" for="wm-c-ts-y">Timestamp Y</label>
                        <input id="wm-c-ts-y" v-model.number="doc.canvas.timestampY" type="number" class="wm-input wm-tabular" @change="emit('commit')" />
                    </div>
                </div>
                <div class="wm-row">
                    <div>
                        <label class="wm-label" for="wm-c-ts-size">Size (px)</label>
                        <input id="wm-c-ts-size" v-model.number="doc.canvas.timestampFontSize" type="number" min="6" max="48" class="wm-input wm-tabular" @change="emit('commit')" />
                    </div>
                    <div>
                        <label class="wm-label" for="wm-c-ts-color">Color</label>
                        <input id="wm-c-ts-color" v-model="doc.canvas.timestampColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                    </div>
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-c-w">Width (px)</label>
                    <input id="wm-c-w" v-model.number="doc.canvas.width" type="number" min="200" max="8000" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-c-h">Height (px)</label>
                    <input id="wm-c-h" v-model.number="doc.canvas.height" type="number" min="200" max="8000" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-row wm-field">
                <div>
                    <label class="wm-label" for="wm-c-bg">Background</label>
                    <input id="wm-c-bg" v-model="doc.canvas.bgColor" type="color" class="wm-input" style="padding: 2px" @change="emit('commit')" />
                </div>
                <div>
                    <label class="wm-label" for="wm-c-ref">Refresh (sec)</label>
                    <input id="wm-c-ref" v-model.number="doc.settings.refreshSeconds" type="number" min="10" max="3600" class="wm-input wm-tabular" @change="emit('commit')" />
                </div>
            </div>

            <div class="wm-field">
                <button type="button" class="wm-btn" style="width: 100%" @click="emit('open-assets', 'background')">
                    Background Image ({{ doc.canvas.backgroundAssetId ? `#${doc.canvas.backgroundAssetId}` : 'None' }})
                </button>
                <button
                    v-if="doc.canvas.backgroundAssetId"
                    type="button"
                    class="wm-btn wm-btn-danger"
                    style="width: 100%; margin-top: 6px"
                    @click="doc.canvas.backgroundAssetId = null; doc.canvas.backgroundAssetUrl = null; emit('commit')"
                >
                    Remove Background Image
                </button>
            </div>

            <div class="wm-field">
                <button type="button" class="wm-btn" style="width: 100%" @click="emit('open-assets', 'vendor')">
                    Manage Vendor Logo Folder
                </button>
            </div>

            <div class="wm-field">
                <label style="display: flex; align-items: center; gap: 8px; font-size: 13px">
                    <input
                        type="checkbox"
                        :checked="pngEnabled"
                        @change="emit('update:pngEnabled', ($event.target as HTMLInputElement).checked)"
                    />
                    Scheduled 5-min PNG render (NOC / Thumbnails)
                </label>
            </div>
        </template>
    </aside>
</template>

<style scoped>
.wm-inspector {
    width: 320px;
    flex: 0 0 320px;
    background: var(--wm-surface);
    border-left: 1px solid var(--wm-border);
    padding: 14px;
    overflow-y: auto;
}
.wm-panel-title {
    font-size: 14px;
    font-weight: 700;
    margin: 0 0 12px;
    color: var(--wm-fg);
}
.wm-dropdown {
    margin-top: 4px;
    border: 1px solid var(--wm-border);
    border-radius: 6px;
    background: #020617;
    max-height: 180px;
    overflow-y: auto;
}
.wm-dropdown-item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    width: 100%;
    padding: 6px 8px;
    background: transparent;
    border: 0;
    border-bottom: 1px solid rgba(51, 65, 85, 0.5);
    color: var(--wm-fg);
    font-size: 12px;
    text-align: left;
    cursor: pointer;
}
.wm-dropdown-item:hover {
    background: rgba(56, 189, 248, 0.16);
}
</style>
