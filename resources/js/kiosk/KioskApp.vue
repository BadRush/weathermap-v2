<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import SceneSvg from '../components/SceneSvg.vue';
import { ApiError, apiGet } from '../shared/api';
import { computeBackoffSeconds } from '../shared/utils';
import type { KioskMapItem, Scene } from '../shared/types';

interface DraftPlaylistItem extends KioskMapItem {
    selected: boolean;
}

const props = defineProps<{
    maps: KioskMapItem[];
    allMaps?: KioskMapItem[];
    rotateSeconds: number;
}>();

function clampRotate(val: number): number {
    if (!Number.isFinite(val)) return 30;
    return Math.max(5, Math.min(600, Math.round(val)));
}

const effectiveAllMaps = computed<KioskMapItem[]>(() =>
    props.allMaps && props.allMaps.length > 0 ? props.allMaps : props.maps,
);

const activeMaps = ref<KioskMapItem[]>([...props.maps]);
const rotateInterval = ref<number>(clampRotate(props.rotateSeconds));
const currentIndex = ref(0);
const paused = ref(false);
const elapsed = ref(0);

const scene = ref<Scene | null>(null);
const displayedMapId = ref<number | null>(null);
const displayedMapName = ref<string>('');
const errorMsg = ref<string | null>(null);
const failedMapName = ref<string | null>(null);
const consecutiveErrors = ref(0);
const currentMapFailures = ref(0);
const retryCountdown = ref(0);
const isFetching = ref(false);

const playlistOpen = ref(false);
const draftPlaylist = ref<DraftPlaylistItem[]>([]);
const draftRotate = ref<number>(rotateInterval.value);

const sceneCache = new Map<number, { scene: Scene; fetchedAt: number }>();

let timer: number | null = null;
let loadSeq = 0;
let cycleSkipCount = 0;
let abortController: AbortController | null = null;

const currentMap = computed(() => activeMaps.value[currentIndex.value] ?? null);
const hudMapTitle = computed(() => displayedMapName.value || currentMap.value?.name || '');
const progressPct = computed(() =>
    activeMaps.value.length <= 1 ? 0 : Math.min(100, (elapsed.value / rotateInterval.value) * 100),
);
const draftSelectedCount = computed(() => draftPlaylist.value.filter((item) => item.selected).length);

const statusBannerText = computed<string | null>(() => {
    if (!errorMsg.value || !scene.value) return null;
    const retryPart = isFetching.value ? 'Reconnecting...' : `Retrying in ${retryCountdown.value}s`;
    if (failedMapName.value && displayedMapName.value && failedMapName.value !== displayedMapName.value) {
        return `Unable to load ${failedMapName.value} — holding ${displayedMapName.value} · ${retryPart}`;
    }
    return `Connection lost — showing cached data · ${retryPart}`;
});

function syncBrowserUrl(mapsList: KioskMapItem[], rotate: number): void {
    if (typeof window === 'undefined' || !window.history || typeof window.history.replaceState !== 'function') return;
    try {
        const ids = mapsList.map((m) => m.id).join(',');
        const query = ids ? `?maps=${ids}&rotate=${rotate}` : `?rotate=${rotate}`;
        window.history.replaceState(null, '', `${window.location.pathname}${query}`);
    } catch {
        // Ignore SecurityError in restricted iframe environments
    }
}

async function loadCurrent(): Promise<void> {
    const target = currentMap.value;
    if (!target) return;

    if (abortController) {
        abortController.abort();
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    abortController = controller;

    const seq = ++loadSeq;
    retryCountdown.value = 0;
    isFetching.value = true;

    const cached = sceneCache.get(target.id);
    if (cached) {
        scene.value = cached.scene;
        displayedMapId.value = target.id;
        displayedMapName.value = target.name;
    }

    try {
        const res = await apiGet<{ scene: Scene }>(
            `/weathermap/api/maps/${target.id}/scene`,
            controller ? { signal: controller.signal } : undefined,
        );
        if (seq !== loadSeq) return;
        if (!res?.scene || typeof res.scene !== 'object' || !res.scene.canvas) {
            throw new Error('Invalid scene response from server.');
        }

        sceneCache.set(target.id, { scene: res.scene, fetchedAt: Date.now() });
        scene.value = res.scene;
        displayedMapId.value = target.id;
        displayedMapName.value = target.name;
        errorMsg.value = null;
        failedMapName.value = null;
        consecutiveErrors.value = 0;
        currentMapFailures.value = 0;
        cycleSkipCount = 0;
        retryCountdown.value = 0;
    } catch (e) {
        if (seq !== loadSeq || controller?.signal.aborted) return;

        consecutiveErrors.value += 1;
        currentMapFailures.value += 1;

        const isPermanentError = e instanceof ApiError && (e.status === 403 || e.status === 404);
        const canSkip =
            activeMaps.value.length > 1 &&
            (isPermanentError || currentMapFailures.value >= 2) &&
            cycleSkipCount < activeMaps.value.length - 1;

        if (canSkip) {
            cycleSkipCount += 1;
            currentMapFailures.value = 0;
            failedMapName.value = target.name;
            errorMsg.value = e instanceof Error ? e.message : 'Unable to load scene.';
            currentIndex.value = (currentIndex.value + 1) % activeMaps.value.length;
            elapsed.value = 0;
            isFetching.value = false;
            void loadCurrent();
            return;
        }

        cycleSkipCount = 0;
        failedMapName.value = target.name;
        errorMsg.value = e instanceof Error ? e.message : 'Unable to load scene.';
        retryCountdown.value = computeBackoffSeconds(consecutiveErrors.value);
    } finally {
        if (seq === loadSeq) {
            isFetching.value = false;
        }
    }
}

function step(delta: number): void {
    if (activeMaps.value.length === 0) return;
    currentIndex.value = (currentIndex.value + delta + activeMaps.value.length) % activeMaps.value.length;
    elapsed.value = 0;
    currentMapFailures.value = 0;
    cycleSkipCount = 0;
    retryCountdown.value = 0;
    void loadCurrent();
}

function openPlaylistDrawer(): void {
    const activeIds = new Set(activeMaps.value.map((m) => m.id));
    const ordered: DraftPlaylistItem[] = [];
    for (const active of activeMaps.value) {
        const match = effectiveAllMaps.value.find((m) => m.id === active.id) ?? active;
        ordered.push({ ...match, selected: true });
    }
    for (const candidate of effectiveAllMaps.value) {
        if (!activeIds.has(candidate.id)) {
            ordered.push({ ...candidate, selected: false });
        }
    }
    draftPlaylist.value = ordered;
    draftRotate.value = rotateInterval.value;
    playlistOpen.value = true;
}

function moveDraftItem(idx: number, delta: -1 | 1): void {
    const target = idx + delta;
    if (target < 0 || target >= draftPlaylist.value.length) return;
    const copy = [...draftPlaylist.value];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved!);
    draftPlaylist.value = copy;
}

function applyPlaylist(): void {
    const nextMaps = draftPlaylist.value
        .filter((item) => item.selected)
        .map(({ id, name, slug }) => ({ id, name, slug }));
    if (nextMaps.length === 0) return;

    const nextRotate = clampRotate(Number(draftRotate.value));
    activeMaps.value = nextMaps;
    rotateInterval.value = nextRotate;
    if (nextMaps.length <= 1) {
        paused.value = false;
    }

    const preservedIdx = displayedMapId.value !== null
        ? nextMaps.findIndex((m) => m.id === displayedMapId.value)
        : -1;
    currentIndex.value = preservedIdx >= 0 ? preservedIdx : 0;
    elapsed.value = 0;
    currentMapFailures.value = 0;
    cycleSkipCount = 0;
    retryCountdown.value = 0;
    playlistOpen.value = false;

    syncBrowserUrl(nextMaps, nextRotate);
    void loadCurrent();
}

function showAllMaps(): void {
    if (effectiveAllMaps.value.length === 0) return;
    activeMaps.value = [...effectiveAllMaps.value];
    if (activeMaps.value.length <= 1) {
        paused.value = false;
    }
    currentIndex.value = 0;
    elapsed.value = 0;
    currentMapFailures.value = 0;
    cycleSkipCount = 0;
    retryCountdown.value = 0;
    playlistOpen.value = false;
    syncBrowserUrl(activeMaps.value, rotateInterval.value);
    void loadCurrent();
}

function toggleFullscreen(): void {
    if (!document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
    } else {
        void document.exitFullscreen?.();
    }
}

function onOnline(): void {
    if (consecutiveErrors.value > 0 && activeMaps.value.length > 0 && !isFetching.value) {
        retryCountdown.value = 0;
        void loadCurrent();
    }
}

function onVisibilityChange(): void {
    if (!document.hidden && consecutiveErrors.value > 0 && activeMaps.value.length > 0 && !isFetching.value) {
        retryCountdown.value = 0;
        void loadCurrent();
    }
}

function onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && playlistOpen.value) {
        e.preventDefault();
        playlistOpen.value = false;
        return;
    }
    if (playlistOpen.value) return;

    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        target?.isContentEditable
    ) {
        return;
    }

    if (e.key === 'ArrowRight' && activeMaps.value.length > 1) {
        step(1);
    } else if (e.key === 'ArrowLeft' && activeMaps.value.length > 1) {
        step(-1);
    } else if (e.key === ' ' && activeMaps.value.length > 1) {
        e.preventDefault();
        paused.value = !paused.value;
    } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
    }
}

onMounted(() => {
    if (activeMaps.value.length > 0) {
        void loadCurrent();
    }
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    timer = window.setInterval(() => {
        if (document.hidden || isFetching.value || activeMaps.value.length === 0) return;

        if (retryCountdown.value > 0) {
            retryCountdown.value -= 1;
            if (retryCountdown.value === 0) {
                void loadCurrent();
            }
            return;
        }

        if (activeMaps.value.length > 1) {
            if (paused.value) return;
            elapsed.value += 1;
            if (elapsed.value >= rotateInterval.value) {
                step(1);
            }
        } else {
            elapsed.value += 1;
            const refreshEvery = Math.max(5, scene.value?.refreshSeconds ?? 60);
            if (elapsed.value >= refreshEvery) {
                elapsed.value = 0;
                void loadCurrent();
            }
        }
    }, 1000);
});

onBeforeUnmount(() => {
    abortController?.abort();
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('online', onOnline);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    if (timer !== null) window.clearInterval(timer);
});
</script>

<template>
    <div class="wm-root wm-kiosk">
        <div v-if="activeMaps.length === 0" class="wm-kiosk-empty">
            <h2>
                {{ effectiveAllMaps.length > 0 ? 'Selected playlist maps are unavailable' : 'No maps available for Kiosk mode' }}
            </h2>
            <div style="display: flex; gap: 8px; flex-wrap: wrap; justify-content: center">
                <button
                    v-if="effectiveAllMaps.length > 0"
                    type="button"
                    data-testid="kiosk-show-all-btn"
                    class="wm-btn wm-btn-primary"
                    @click="showAllMaps"
                >
                    Show All Maps ({{ effectiveAllMaps.length }})
                </button>
                <button
                    v-if="effectiveAllMaps.length > 0"
                    type="button"
                    data-testid="kiosk-playlist-btn"
                    class="wm-btn"
                    @click="openPlaylistDrawer"
                >
                    Configure Playlist
                </button>
                <a class="wm-btn" :class="{ 'wm-btn-primary': effectiveAllMaps.length === 0 }" href="/weathermap">
                    Return to Weathermap
                </a>
            </div>
        </div>

        <template v-else>
            <div v-if="statusBannerText" data-testid="kiosk-status-banner" class="wm-kiosk-banner" role="status">
                <span>{{ statusBannerText }}</span>
                <button
                    type="button"
                    class="wm-btn"
                    style="padding: 2px 8px; min-height: 24px; font-size: 11px"
                    :disabled="isFetching"
                    @click="loadCurrent"
                >
                    Retry Now
                </button>
            </div>

            <div class="wm-kiosk-stage">
                <div v-if="errorMsg && !scene" class="wm-kiosk-reconnect" role="alert">
                    <div style="font-weight: 700; font-size: 15px; color: #fde68a">Connection interrupted</div>
                    <div style="font-size: 13px; color: #cbd5e1">{{ errorMsg }}</div>
                    <div class="wm-tabular" style="font-size: 12px; color: #94a3b8">
                        {{ isFetching ? 'Reconnecting...' : `Retrying in ${retryCountdown}s...` }}
                    </div>
                    <button type="button" class="wm-btn wm-btn-primary" :disabled="isFetching" @click="loadCurrent">
                        Retry Now
                    </button>
                </div>
                <SceneSvg v-else-if="scene" :scene="scene" fit-mode="kiosk" class="wm-kiosk-svg" />
            </div>

            <div class="wm-kiosk-hud">
                <span data-testid="kiosk-hud-title" style="font-weight: 700">{{ hudMapTitle }}</span>
                <span v-if="activeMaps.length > 1" class="wm-badge wm-tabular">
                    {{ currentIndex + 1 }} / {{ activeMaps.length }}
                </span>
                <button v-if="activeMaps.length > 1" type="button" class="wm-btn" aria-label="Previous map" @click="step(-1)">
                    &lsaquo;
                </button>
                <button
                    v-if="activeMaps.length > 1"
                    type="button"
                    class="wm-btn"
                    :aria-label="paused ? 'Resume rotation' : 'Pause rotation'"
                    @click="paused = !paused"
                >
                    {{ paused ? 'Resume' : 'Pause' }}
                </button>
                <button v-if="activeMaps.length > 1" type="button" class="wm-btn" aria-label="Next map" @click="step(1)">
                    &rsaquo;
                </button>
                <button
                    v-if="effectiveAllMaps.length > 1"
                    type="button"
                    data-testid="kiosk-playlist-btn"
                    class="wm-btn"
                    :class="{ 'wm-btn-active': playlistOpen }"
                    @click="playlistOpen ? (playlistOpen = false) : openPlaylistDrawer()"
                >
                    Playlist
                </button>
                <button type="button" class="wm-btn" @click="toggleFullscreen">Fullscreen</button>
                <a class="wm-btn" href="/weathermap">Exit</a>
            </div>

            <div v-if="activeMaps.length > 1" class="wm-kiosk-bar">
                <div class="wm-kiosk-bar-fill" :style="{ width: `${progressPct}%` }" />
            </div>
        </template>

        <!-- Inline Kiosk Playlist Drawer -->
        <div v-if="playlistOpen" data-testid="kiosk-playlist-drawer" class="wm-kiosk-drawer" role="dialog" aria-label="Kiosk playlist">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px">
                <strong style="font-size: 14px">Kiosk Playlist</strong>
                <button type="button" class="wm-btn" style="padding: 2px 8px; min-height: 26px" aria-label="Close playlist" @click="playlistOpen = false">
                    &times;
                </button>
            </div>
            <div class="wm-kiosk-drawer-list">
                <div v-for="(item, idx) in draftPlaylist" :key="item.id" class="wm-kiosk-drawer-row">
                    <label style="display: flex; align-items: center; gap: 8px; flex: 1; font-size: 13px; cursor: pointer">
                        <input v-model="item.selected" type="checkbox" />
                        <span>{{ item.name }}</span>
                    </label>
                    <button
                        type="button"
                        class="wm-btn"
                        style="padding: 2px 6px; min-height: 24px; font-size: 11px"
                        :disabled="idx === 0"
                        @click="moveDraftItem(idx, -1)"
                    >
                        &uarr;
                    </button>
                    <button
                        type="button"
                        class="wm-btn"
                        style="padding: 2px 6px; min-height: 24px; font-size: 11px"
                        :disabled="idx === draftPlaylist.length - 1"
                        @click="moveDraftItem(idx, 1)"
                    >
                        &darr;
                    </button>
                </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; margin: 10px 0">
                <label for="wm-kiosk-rotate-input" style="font-size: 12px; color: var(--wm-muted)">Rotate (sec):</label>
                <input
                    id="wm-kiosk-rotate-input"
                    v-model.number="draftRotate"
                    type="number"
                    min="5"
                    max="600"
                    class="wm-input wm-tabular"
                    style="width: 84px"
                />
            </div>
            <div style="display: flex; justify-content: flex-end; gap: 8px">
                <button type="button" class="wm-btn" @click="playlistOpen = false">Cancel</button>
                <button
                    type="button"
                    data-testid="kiosk-playlist-apply"
                    class="wm-btn wm-btn-primary"
                    :disabled="draftSelectedCount === 0"
                    @click="applyPlaylist"
                >
                    Apply ({{ draftSelectedCount }})
                </button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.wm-kiosk {
    position: fixed;
    inset: 0;
    background: #020617;
    display: flex;
    flex-direction: column;
    overflow: hidden;
}
.wm-kiosk-stage {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 8px;
    min-height: 0;
}
.wm-kiosk-svg {
    width: 100%;
    height: 100%;
    max-width: 100%;
    max-height: 100%;
}
.wm-kiosk-banner {
    position: fixed;
    top: 14px;
    right: 16px;
    z-index: 40;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 12px;
    border-radius: 8px;
    background: rgba(120, 53, 15, 0.92);
    border: 1px solid #f59e0b;
    color: #fef3c7;
    font-size: 12px;
    font-weight: 600;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.wm-kiosk-reconnect {
    padding: 24px 28px;
    border-radius: 12px;
    border: 1px solid #f59e0b;
    background: rgba(15, 23, 42, 0.94);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;
    max-width: 420px;
}
.wm-kiosk-hud {
    position: fixed;
    right: 16px;
    bottom: 16px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.86);
    border: 1px solid var(--wm-border);
    opacity: 0.28;
    transition: opacity 180ms ease-out;
}
.wm-kiosk-hud:hover,
.wm-kiosk-hud:focus-within {
    opacity: 1;
}
.wm-kiosk-drawer {
    position: fixed;
    right: 16px;
    bottom: 72px;
    z-index: 50;
    width: 340px;
    max-width: calc(100vw - 32px);
    padding: 14px;
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.96);
    border: 1px solid var(--wm-border);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.6);
}
.wm-kiosk-drawer-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 220px;
    overflow-y: auto;
}
.wm-kiosk-drawer-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    border-radius: 6px;
    border: 1px solid #334155;
    background: #0f172a;
}
.wm-kiosk-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: 3px;
    background: rgba(255, 255, 255, 0.08);
}
.wm-kiosk-bar-fill {
    height: 100%;
    background: var(--wm-primary);
    transition: width 300ms linear;
}
.wm-kiosk-empty {
    margin: auto;
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: center;
}
</style>
