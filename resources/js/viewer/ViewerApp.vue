<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import SceneSvg from '../components/SceneSvg.vue';
import { apiGet } from '../shared/api';
import { computeFitZoom } from '../shared/layout';
import { copyText, parseSubmapId } from '../shared/utils';
import type { Scene, SceneLink, SceneNode } from '../shared/types';

const props = defineProps<{
    mapId: number;
    mapName: string;
    canEdit: boolean;
}>();

const scene = ref<Scene | null>(null);
const loading = ref(true);
const errorMsg = ref<string | null>(null);
const zoom = ref<number | undefined>(undefined);
const secondsLeft = ref(60);
const graphFailed = ref<Record<string, boolean>>({});

const stageRef = ref<HTMLElement | null>(null);
const stageSize = ref<{ width: number; height: number }>({ width: 0, height: 0 });

const hoveredLink = ref<{ link: SceneLink; x: number; y: number } | null>(null);
const hoveredNode = ref<{ node: SceneNode; x: number; y: number } | null>(null);

const embedDialogRef = ref<HTMLDialogElement | null>(null);
const embedOpen = ref(false);
const embedCopyState = ref<Record<string, string>>({});
const copyTimers = new Map<string, number>();

const embedImageUrl = computed(() => `${window.location.origin}/weathermap/maps/${props.mapId}.png`);
const embedTargetUrl = computed(() => `${window.location.origin}/weathermap/maps/${props.mapId}`);

function openEmbedModal(): void {
    hoveredLink.value = null;
    hoveredNode.value = null;
    embedCopyState.value = {};
    embedOpen.value = true;
    const dlg = embedDialogRef.value;
    if (dlg) {
        if (typeof dlg.showModal === 'function') {
            if (!dlg.open) dlg.showModal();
        } else {
            dlg.setAttribute('open', '');
        }
    }
}

function closeEmbedModal(): void {
    embedOpen.value = false;
    const dlg = embedDialogRef.value;
    if (dlg) {
        if (typeof dlg.close === 'function' && dlg.open) {
            dlg.close();
        } else {
            dlg.removeAttribute('open');
        }
    }
}

async function copyEmbedField(key: string, value: string, inputId: string): Promise<void> {
    const ok = await copyText(value, embedDialogRef.value);
    const existing = copyTimers.get(key);
    if (existing !== undefined) window.clearTimeout(existing);

    if (ok) {
        embedCopyState.value = { ...embedCopyState.value, [key]: 'Copied!' };
    } else {
        const inputEl = embedDialogRef.value?.querySelector<HTMLInputElement>(`#${inputId}`);
        inputEl?.focus();
        inputEl?.select();
        embedCopyState.value = { ...embedCopyState.value, [key]: 'Press Ctrl+C' };
    }

    const handle = window.setTimeout(() => {
        const next = { ...embedCopyState.value };
        delete next[key];
        embedCopyState.value = next;
        copyTimers.delete(key);
    }, 1800);
    copyTimers.set(key, handle);
}

let tickHandle: number | null = null;
let resizeObserver: ResizeObserver | null = null;

const fitZoom = computed<number | undefined>(() => {
    if (!scene.value) return undefined;
    return computeFitZoom(
        scene.value.canvas.width,
        scene.value.canvas.height,
        stageSize.value.width,
        stageSize.value.height,
    );
});

const effectiveZoom = computed<number | undefined>(() => zoom.value ?? fitZoom.value);
const displayZoomPercent = computed(() => Math.round((effectiveZoom.value ?? 1) * 100));

function measureStage(): void {
    const el = stageRef.value;
    if (!el) return;
    stageSize.value = {
        width: el.clientWidth,
        height: el.clientHeight,
    };
}

async function fetchScene(): Promise<void> {
    try {
        const data = await apiGet<{ scene: Scene }>(`/weathermap/api/maps/${props.mapId}/scene`);
        scene.value = data.scene;
        secondsLeft.value = data.scene.refreshSeconds;
        errorMsg.value = null;
        measureStage();
    } catch (e) {
        errorMsg.value = e instanceof Error ? e.message : 'Failed to load map scene.';
    } finally {
        loading.value = false;
    }
}

function handleHoverLink(payload: { link: SceneLink; event: MouseEvent } | null): void {
    if (!payload) {
        hoveredLink.value = null;
        return;
    }
    hoveredNode.value = null;
    const link = payload.link;
    const memberCount = link.members?.length ?? 0;
    const visibleMembers = memberCount >= 2 ? Math.min(8, memberCount) : 0;
    const hasGraph = Boolean(link.graphUrl) && !graphFailed.value[link.id];
    const estW = 380;
    const estH =
        140 +
        (link.staticBadge && (link.staticBadge.text || link.staticBadge.iconAssetUrl) ? 34 : 0) +
        (link.isDown || link.isPartialDown || link.isStale ? 26 : 0) +
        (visibleMembers > 0 ? 28 + visibleMembers * 18 + (memberCount > 8 ? 18 : 0) : 0) +
        (hasGraph ? 124 : 0);

    hoveredLink.value = {
        link,
        x: Math.max(8, Math.min(window.innerWidth - estW - 8, payload.event.clientX + 16)),
        y: Math.max(8, Math.min(window.innerHeight - estH - 8, payload.event.clientY + 16)),
    };
}

function handleHoverNode(payload: { node: SceneNode; event: MouseEvent } | null): void {
    if (!payload) {
        hoveredNode.value = null;
        return;
    }
    hoveredLink.value = null;
    const hasHealth = Boolean(payload.node.deviceHealth);
    const estW = hasHealth ? 340 : 280;
    const estH = hasHealth ? 220 : 140;
    hoveredNode.value = {
        node: payload.node,
        x: Math.max(8, Math.min(window.innerWidth - estW - 8, payload.event.clientX + 16)),
        y: Math.max(8, Math.min(window.innerHeight - estH - 8, payload.event.clientY + 16)),
    };
}

function onVisibilityChange(): void {
    if (!document.hidden && secondsLeft.value <= 1) {
        void fetchScene();
    }
}

function adjustZoom(delta: number): void {
    const current = zoom.value ?? fitZoom.value ?? 1;
    zoom.value = Math.max(0.25, Math.min(3, Math.round((current + delta) * 100) / 100));
}

function resetFit(): void {
    zoom.value = undefined;
    measureStage();
}

function onWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    adjustZoom(e.deltaY < 0 ? 0.1 : -0.1);
}

onMounted(() => {
    measureStage();
    if (typeof ResizeObserver !== 'undefined' && stageRef.value) {
        resizeObserver = new ResizeObserver(() => measureStage());
        resizeObserver.observe(stageRef.value);
    }
    window.addEventListener('resize', measureStage);
    void fetchScene();
    document.addEventListener('visibilitychange', onVisibilityChange);
    tickHandle = window.setInterval(() => {
        if (document.hidden) return;
        secondsLeft.value = Math.max(0, secondsLeft.value - 1);
        if (secondsLeft.value === 0) {
            void fetchScene();
        }
    }, 1000);
});

onBeforeUnmount(() => {
    resizeObserver?.disconnect();
    window.removeEventListener('resize', measureStage);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (tickHandle !== null) {
        window.clearInterval(tickHandle);
    }
    copyTimers.forEach((handle) => window.clearTimeout(handle));
    copyTimers.clear();
});
</script>

<template>
    <div class="wm-root wm-viewer-shell">
        <header class="wm-toolbar">
            <a class="wm-btn" href="/weathermap">&larr; All Maps</a>
            <strong style="font-size: 15px">{{ mapName }}</strong>
            <span class="wm-badge wm-tabular" title="Auto-refresh countdown (pauses when tab hidden)">
                Refresh in {{ secondsLeft }}s
            </span>
            <div class="wm-spacer" />
            <button type="button" class="wm-btn" aria-label="Zoom out" @click="adjustZoom(-0.15)">-</button>
            <button
                type="button"
                class="wm-btn"
                :class="{ 'wm-btn-active': zoom === undefined }"
                title="Fit map to viewport"
                @click="resetFit"
            >
                Fit
            </button>
            <button
                type="button"
                class="wm-btn wm-tabular"
                :class="{ 'wm-btn-active': zoom === 1 }"
                title="Reset to 100% native size"
                @click="zoom = 1"
            >
                {{ displayZoomPercent }}%
            </button>
            <button type="button" class="wm-btn" aria-label="Zoom in" @click="adjustZoom(0.15)">+</button>
            <button type="button" class="wm-btn" :disabled="loading" @click="fetchScene">Refresh</button>
            <a class="wm-btn" :href="`/weathermap/maps/${mapId}.png`" target="_blank" rel="noopener">PNG</a>
            <button
                type="button"
                data-testid="viewer-embed-btn"
                class="wm-btn"
                title="Copy URLs for LibreNMS Dashboard External Images widget"
                @click="openEmbedModal"
            >
                Embed
            </button>
            <a class="wm-btn" :href="`/weathermap/kiosk?maps=${mapId}`">Kiosk</a>
            <a v-if="canEdit" class="wm-btn wm-btn-primary" :href="`/weathermap/maps/${mapId}/edit`">Edit Map</a>
        </header>

        <main ref="stageRef" class="wm-viewer-stage" @wheel="onWheel">
            <div v-if="loading && !scene" class="wm-skeleton" style="width: 100%; height: 520px" />

            <div v-else-if="errorMsg && !scene" class="wm-error-box" role="alert">
                <p>{{ errorMsg }}</p>
                <button type="button" class="wm-btn wm-btn-primary" @click="fetchScene">Retry</button>
            </div>

            <div v-else-if="scene" class="wm-canvas-scroll">
                <SceneSvg
                    :scene="scene"
                    :zoom="effectiveZoom"
                    @hover-link="handleHoverLink"
                    @hover-node="handleHoverNode"
                />
            </div>
        </main>

        <!-- Link Tooltip with Vendor Badge & Mini Graph -->
        <div
            v-if="hoveredLink"
            class="wm-tooltip wm-tabular"
            :style="{ left: `${hoveredLink.x}px`, top: `${hoveredLink.y}px` }"
            role="status"
        >
            <div
                v-if="hoveredLink.link.staticBadge && (hoveredLink.link.staticBadge.text || hoveredLink.link.staticBadge.iconAssetUrl)"
                style="display: flex; align-items: center; gap: 6px; margin-bottom: 6px; padding-bottom: 6px; border-bottom: 1px solid var(--wm-border)"
            >
                <img
                    v-if="hoveredLink.link.staticBadge.iconAssetUrl"
                    :src="hoveredLink.link.staticBadge.iconAssetUrl"
                    alt=""
                    style="width: 18px; height: 18px; object-fit: contain; flex: 0 0 auto"
                />
                <span style="font-weight: 700; color: var(--wm-primary); font-size: 12px">
                    {{ hoveredLink.link.staticBadge.text || 'Vendor Link' }}
                </span>
            </div>
            <div style="font-weight: 700; margin-bottom: 6px; font-size: 13px">
                {{ hoveredLink.link.portLabel || `${hoveredLink.link.nodeA} ↔ ${hoveredLink.link.nodeB}` }}
            </div>
            <div class="wm-tt-grid">
                <span style="color: var(--wm-muted)">Out ({{ hoveredLink.link.nodeA }} → {{ hoveredLink.link.nodeB }})</span>
                <strong>
                    {{ hoveredLink.link.outArrow.bpsFormatted }}
                    <template v-if="hoveredLink.link.outArrow.percent !== null">({{ hoveredLink.link.outArrow.percent }}%)</template>
                </strong>
                <span style="color: var(--wm-muted)">In ({{ hoveredLink.link.nodeB }} → {{ hoveredLink.link.nodeA }})</span>
                <strong>
                    {{ hoveredLink.link.inArrow.bpsFormatted }}
                    <template v-if="hoveredLink.link.inArrow.percent !== null">({{ hoveredLink.link.inArrow.percent }}%)</template>
                </strong>
                <span style="color: var(--wm-muted)">Capacity</span>
                <span>
                    {{ hoveredLink.link.outArrow.capacityFormatted }}
                    <template v-if="hoveredLink.link.isPartialDown && hoveredLink.link.configuredCapacityFormatted">
                        (of {{ hoveredLink.link.configuredCapacityFormatted }})
                    </template>
                </span>
            </div>
            <div v-if="hoveredLink.link.isDown" style="color: #fca5a5; font-weight: 700; margin-top: 6px">
                Status: PORT / DEVICE DOWN
            </div>
            <div v-else-if="hoveredLink.link.isPartialDown" style="color: #fcd34d; font-weight: 700; margin-top: 6px">
                Status: DEGRADED LAG ({{ hoveredLink.link.memberUp }}/{{ hoveredLink.link.memberTotal }} UP)
            </div>
            <div v-else-if="hoveredLink.link.isStale" style="color: #fde68a; margin-top: 6px">
                Status: Data stale or unavailable
            </div>
            <div
                v-if="hoveredLink.link.members && hoveredLink.link.members.length >= 2"
                style="margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--wm-border); font-size: 11px"
            >
                <div style="color: var(--wm-muted); font-weight: 700; margin-bottom: 3px">Bundle Members</div>
                <div
                    v-for="(m, mIdx) in hoveredLink.link.members.slice(0, 8)"
                    :key="mIdx"
                    style="display: flex; justify-content: space-between; gap: 10px"
                >
                    <span>{{ m.isDown ? '✕' : '✓' }} {{ m.label }}</span>
                    <span :style="{ color: m.isDown ? '#fca5a5' : m.isStale ? '#fde68a' : '#86efac', fontWeight: 700 }">
                        {{ m.isDown ? 'DOWN' : m.isStale ? 'STALE' : 'UP' }}{{ m.capacityFormatted ? ` · ${m.capacityFormatted}` : '' }}
                    </span>
                </div>
                <div v-if="hoveredLink.link.members.length > 8" style="color: var(--wm-muted); margin-top: 2px">
                    +{{ hoveredLink.link.members.length - 8 }} more members
                </div>
            </div>
            <img
                v-if="hoveredLink.link.graphUrl && !graphFailed[hoveredLink.link.id]"
                :src="`${hoveredLink.link.graphUrl}&width=320&height=110`"
                alt="24h traffic mini graph"
                width="320"
                height="110"
                style="display: block; width: 100%; height: auto; margin-top: 8px; border-radius: 4px; background: #020617"
                @error="graphFailed[hoveredLink.link.id] = true"
            />
        </div>

        <!-- Node Tooltip -->
        <div
            v-if="hoveredNode"
            class="wm-tooltip wm-tabular"
            :style="{ left: `${hoveredNode.x}px`, top: `${hoveredNode.y}px` }"
            role="status"
        >
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px">
                <span style="font-weight: 700; font-size: 13px">{{ hoveredNode.node.label || hoveredNode.node.id }}</span>
                <span
                    v-if="hoveredNode.node.deviceHealth"
                    class="wm-badge"
                    :style="{
                        background:
                            hoveredNode.node.deviceHealth.state === 'up'
                                ? '#14532d'
                                : hoveredNode.node.deviceHealth.state === 'down'
                                  ? '#dc2626'
                                  : '#334155',
                        color:
                            hoveredNode.node.deviceHealth.state === 'up'
                                ? '#bbf7d0'
                                : hoveredNode.node.deviceHealth.state === 'down'
                                  ? '#ffffff'
                                  : '#cbd5e1',
                        fontWeight: 700,
                    }"
                >
                    {{
                        hoveredNode.node.deviceHealth.state === 'up'
                            ? 'UP'
                            : hoveredNode.node.deviceHealth.state === 'down'
                              ? hoveredNode.node.deviceHealth.statusReason
                                  ? `DOWN (${hoveredNode.node.deviceHealth.statusReason})`
                                  : 'DOWN'
                              : hoveredNode.node.deviceHealth.state === 'disabled'
                                ? 'DISABLED'
                                : 'IGNORED'
                    }}
                </span>
            </div>
            <div v-if="hoveredNode.node.deviceHealth" class="wm-tt-grid" style="margin-top: 6px; font-size: 12px">
                <template v-if="hoveredNode.node.deviceHealth.hostname">
                    <span style="color: var(--wm-muted)">Hostname</span>
                    <strong>{{ hoveredNode.node.deviceHealth.hostname }}</strong>
                </template>
                <template v-if="hoveredNode.node.deviceHealth.ip">
                    <span style="color: var(--wm-muted)">IP</span>
                    <strong>{{ hoveredNode.node.deviceHealth.ip }}</strong>
                </template>
                <template v-if="hoveredNode.node.deviceHealth.os">
                    <span style="color: var(--wm-muted)">OS</span>
                    <span>{{ hoveredNode.node.deviceHealth.os }}</span>
                </template>
                <template v-if="hoveredNode.node.deviceHealth.state === 'up' && hoveredNode.node.deviceHealth.uptimeFormatted">
                    <span style="color: var(--wm-muted)">Uptime</span>
                    <strong>{{ hoveredNode.node.deviceHealth.uptimeFormatted }}</strong>
                </template>
            </div>
            <div v-else-if="hoveredNode.node.deviceId" style="color: var(--wm-muted); margin-top: 4px">
                LibreNMS Device #{{ hoveredNode.node.deviceId }}
            </div>
            <div v-if="hoveredNode.node.percent !== null" style="margin-top: 4px">
                Load: <strong>{{ hoveredNode.node.percent }}%</strong>
            </div>
            <div v-if="hoveredNode.node.infoUrl" style="color: var(--wm-primary); margin-top: 6px">
                {{ parseSubmapId(hoveredNode.node.infoUrl) ? 'Click to open submap →' : 'Click to inspect' }}
            </div>
        </div>

        <!-- LibreNMS Dashboard External Images Embed Helper -->
        <dialog
            ref="embedDialogRef"
            class="wm-dialog"
            aria-labelledby="wm-embed-title"
            @close="embedOpen = false"
            @cancel.prevent="closeEmbedModal"
        >
            <div class="wm-dialog-header">
                <h3 id="wm-embed-title" style="margin: 0; font-size: 16px">Embed on LibreNMS Dashboard</h3>
                <button type="button" class="wm-btn" aria-label="Close" @click="closeEmbedModal">&times;</button>
            </div>
            <div class="wm-dialog-body">
                <p style="margin: 0 0 12px; font-size: 12px; color: var(--wm-muted)">
                    In LibreNMS, open your Dashboard &rarr; <strong>Add Widgets</strong> &rarr; <strong>External Images</strong>, then paste these fields:
                </p>
                <div class="wm-field">
                    <label class="wm-label" for="wm-embed-widget-title">Widget Title</label>
                    <div style="display: flex; gap: 6px">
                        <input id="wm-embed-widget-title" :value="mapName" readonly class="wm-input" />
                        <button
                            type="button"
                            data-testid="embed-copy-title"
                            class="wm-btn"
                            @click="copyEmbedField('title', mapName, 'wm-embed-widget-title')"
                        >
                            {{ embedCopyState.title || 'Copy' }}
                        </button>
                    </div>
                </div>
                <div class="wm-field">
                    <label class="wm-label" for="wm-embed-image-url">Image URL (Live / Scheduled PNG)</label>
                    <div style="display: flex; gap: 6px">
                        <input id="wm-embed-image-url" :value="embedImageUrl" readonly class="wm-input" style="font-family: ui-monospace, monospace; font-size: 12px" />
                        <button
                            type="button"
                            data-testid="embed-copy-image"
                            class="wm-btn"
                            @click="copyEmbedField('image', embedImageUrl, 'wm-embed-image-url')"
                        >
                            {{ embedCopyState.image || 'Copy' }}
                        </button>
                    </div>
                </div>
                <div class="wm-field">
                    <label class="wm-label" for="wm-embed-target-url">Target URL (Opens Interactive Viewer)</label>
                    <div style="display: flex; gap: 6px">
                        <input id="wm-embed-target-url" :value="embedTargetUrl" readonly class="wm-input" style="font-family: ui-monospace, monospace; font-size: 12px" />
                        <button
                            type="button"
                            data-testid="embed-copy-target"
                            class="wm-btn"
                            @click="copyEmbedField('target', embedTargetUrl, 'wm-embed-target-url')"
                        >
                            {{ embedCopyState.target || 'Copy' }}
                        </button>
                    </div>
                </div>
                <p style="margin: 6px 0 0; font-size: 11px; color: var(--wm-muted)">
                    Tip: Uses your authenticated LibreNMS session (same origin). PNGs refresh automatically every 5 minutes via scheduler (or on demand).
                </p>
            </div>
            <div class="wm-dialog-footer">
                <button type="button" class="wm-btn wm-btn-primary" @click="closeEmbedModal">Done</button>
            </div>
        </dialog>
    </div>
</template>

<style scoped>
.wm-viewer-shell {
    height: calc(100vh - 56px);
    min-height: 480px;
    display: flex;
    flex-direction: column;
}
.wm-viewer-stage {
    flex: 1 1 auto;
    min-height: 0;
    padding: 16px;
    display: flex;
    overflow: auto;
}
.wm-canvas-scroll {
    margin: auto;
    flex: 0 0 auto;
    border-radius: 10px;
    border: 1px solid var(--wm-border);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    overflow: hidden;
}
.wm-tt-grid {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 4px 12px;
}
.wm-error-box {
    margin: auto;
    padding: 24px;
    border: 1px solid var(--wm-danger);
    border-radius: 10px;
    background: rgba(239, 68, 68, 0.1);
    text-align: center;
}
</style>
