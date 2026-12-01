import { createApp, h, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import KioskApp from '../../resources/js/kiosk/KioskApp.vue';
import { computeBackoffSeconds } from '../../resources/js/shared/utils';
import type { KioskMapItem, Scene } from '../../resources/js/shared/types';

function makeScene(title: string, refreshSeconds = 60): Scene {
    return {
        generatedAt: 1_760_000_000,
        timestampText: 'Updated: 2026-12-01 18:00:00 WIB',
        refreshSeconds,
        canvas: {
            width: 1000,
            height: 600,
            bgColor: '#0f172a',
            backgroundAssetId: null,
            backgroundAssetUrl: null,
            title,
            titleX: 20,
            titleY: 28,
            titleFontSize: 18,
            titleColor: '#f8fafc',
            showTimestamp: true,
            timestampX: 20,
            timestampY: 50,
            timestampFontSize: 10,
            timestampColor: '#94a3b8',
        },
        nodes: [],
        links: [],
        annotations: [],
        legend: null,
    };
}

function makeJsonResponse(payload: unknown, status = 200): Response {
    const body = JSON.stringify(payload);
    return {
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
    } as unknown as Response;
}

async function flushPromises(): Promise<void> {
    for (let i = 0; i < 8; i++) {
        await Promise.resolve();
    }
    await nextTick();
    await nextTick();
}

describe('KioskApp anti-blank resilience and selective playlist', () => {
    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('retries single-map initial failure with capped exponential backoff and recovers immediately on online event', async () => {
        expect(computeBackoffSeconds(1)).toBe(5);
        expect(computeBackoffSeconds(2)).toBe(10);
        expect(computeBackoffSeconds(3)).toBe(20);
        expect(computeBackoffSeconds(4)).toBe(30);
        expect(computeBackoffSeconds(9)).toBe(30);

        vi.useFakeTimers();
        let attempt = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                attempt += 1;
                if (attempt <= 2) {
                    return makeJsonResponse({ message: 'Upstream 503' }, 503);
                }
                return makeJsonResponse({ scene: makeScene('Recovered Core Map') }, 200);
            }),
        );

        const maps: KioskMapItem[] = [{ id: 1, name: 'Core Jakarta', slug: 'core-jakarta' }];
        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({ render: () => h(KioskApp, { maps, allMaps: maps, rotateSeconds: 30 }) });
        app.mount(container);
        await flushPromises();

        expect(attempt).toBe(1);
        expect(container.textContent).toContain('Retrying in 5s');

        // Advance 5s -> triggers 2nd attempt (fails -> backoff increases to 10s)
        await vi.advanceTimersByTimeAsync(5000);
        await flushPromises();
        expect(attempt).toBe(2);
        expect(container.textContent).toContain('Retrying in 10s');

        // Browser comes back online -> immediate retry succeeds and renders SVG
        window.dispatchEvent(new Event('online'));
        await flushPromises();
        expect(attempt).toBe(3);
        expect(container.querySelector('svg')).not.toBeNull();
        expect(container.textContent).toContain('Recovered Core Map');
        expect(container.querySelector('[data-testid="kiosk-status-banner"]')).toBeNull();

        app.unmount();
        container.remove();
    });

    it('holds last-good SVG without HUD title mismatch on failure and skips past dead 404 map in multi-map rotation', async () => {
        vi.useFakeTimers();
        const maps: KioskMapItem[] = [
            { id: 1, name: 'Core Jakarta', slug: 'core-jakarta' },
            { id: 2, name: 'POP Bandung', slug: 'pop-bandung' },
            { id: 3, name: 'DC Surabaya', slug: 'dc-surabaya' },
        ];

        let map2Status = 500;
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                if (url.includes('/maps/1/scene')) {
                    return makeJsonResponse({ scene: makeScene('SVG Map 1') }, 200);
                }
                if (url.includes('/maps/2/scene')) {
                    return makeJsonResponse({ message: 'Map error' }, map2Status);
                }
                return makeJsonResponse({ scene: makeScene('SVG Map 3') }, 200);
            }),
        );

        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({ render: () => h(KioskApp, { maps, allMaps: maps, rotateSeconds: 30 }) });
        app.mount(container);
        await flushPromises();

        expect(container.querySelector('svg')?.textContent).toContain('SVG Map 1');

        // Step to Map #2 (returns 500) -> holds SVG Map 1 (NOT blank), HUD matches Core Jakarta, banner warns cleanly
        container.querySelector<HTMLButtonElement>('button[aria-label="Next map"]')!.click();
        await flushPromises();
        expect(container.querySelector('svg')?.textContent).toContain('SVG Map 1');
        expect(container.querySelector('[data-testid="kiosk-hud-title"]')?.textContent?.trim()).toBe('Core Jakarta');
        const bannerText = container.querySelector('[data-testid="kiosk-status-banner"]')?.textContent ?? '';
        expect(bannerText).toContain('POP Bandung');
        expect(bannerText).toContain('Core Jakarta');

        // On retry (now 404), Kiosk skips dead Map #2 and loads healthy Map #3 automatically!
        map2Status = 404;
        await vi.advanceTimersByTimeAsync(5000);
        await flushPromises();
        expect(container.querySelector('svg')?.textContent).toContain('SVG Map 3');
        expect(container.querySelector('[data-testid="kiosk-hud-title"]')?.textContent?.trim()).toBe('DC Surabaya');
        expect(container.querySelector('[data-testid="kiosk-status-banner"]')).toBeNull();

        app.unmount();
        container.remove();
    });

    it('prevents stale out-of-order scene responses from overwriting a newer selected map', async () => {
        const maps: KioskMapItem[] = [
            { id: 1, name: 'Slow Map 1', slug: 'slow-1' },
            { id: 2, name: 'Fast Map 2', slug: 'fast-2' },
        ];

        const deferred: { resolveMap1?: (res: Response) => void } = {};
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url.includes('/maps/1/scene')) {
                    return new Promise<Response>((resolve) => {
                        deferred.resolveMap1 = resolve;
                    });
                }
                return Promise.resolve(makeJsonResponse({ scene: makeScene('Fast Scene 2') }, 200));
            }),
        );

        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({ render: () => h(KioskApp, { maps, allMaps: maps, rotateSeconds: 30 }) });
        app.mount(container);
        await flushPromises();

        // User advances to Map #2 before Map #1 finishes
        container.querySelector<HTMLButtonElement>('button[aria-label="Next map"]')!.click();
        await flushPromises();
        expect(container.querySelector('svg')?.textContent).toContain('Fast Scene 2');

        // Stale Map #1 resolves late -> MUST NOT overwrite Map #2!
        deferred.resolveMap1?.(makeJsonResponse({ scene: makeScene('Stale Scene 1') }, 200));
        await flushPromises();
        expect(container.querySelector('svg')?.textContent).toContain('Fast Scene 2');
        expect(container.querySelector('[data-testid="kiosk-hud-title"]')?.textContent?.trim()).toBe('Fast Map 2');

        app.unmount();
        container.remove();
    });

    it('protects hotkeys inside inline Playlist Drawer, applies selective playlist with URL sync, and recovers empty explicit playlist', async () => {
        const allMaps: KioskMapItem[] = [
            { id: 1, name: 'Map One', slug: 'map-one' },
            { id: 2, name: 'Map Two', slug: 'map-two' },
        ];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string) => {
                const title = url.includes('/maps/2/') ? 'Scene Two' : 'Scene One';
                return makeJsonResponse({ scene: makeScene(title) }, 200);
            }),
        );
        const replaceSpy = vi.spyOn(window.history, 'replaceState').mockImplementation(() => undefined);

        // 1. Mount with empty active playlist (simulating ?maps=999) + visible allMaps -> Show All Maps recovers
        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({ render: () => h(KioskApp, { maps: [], allMaps, rotateSeconds: 30 }) });
        app.mount(container);
        await flushPromises();

        const showAllBtn = container.querySelector<HTMLButtonElement>('[data-testid="kiosk-show-all-btn"]');
        expect(showAllBtn).not.toBeNull();
        showAllBtn!.click();
        await flushPromises();
        expect(container.querySelector('svg')?.textContent).toContain('Scene One');

        // Pause rotation first, then open Playlist Drawer
        container.querySelector<HTMLButtonElement>('button[aria-label="Pause rotation"]')!.click();
        await nextTick();
        expect(container.querySelector('button[aria-label="Resume rotation"]')).not.toBeNull();

        container.querySelector<HTMLButtonElement>('[data-testid="kiosk-playlist-btn"]')!.click();
        await nextTick();
        expect(container.querySelector('[data-testid="kiosk-playlist-drawer"]')).not.toBeNull();

        // Hotkeys (ArrowRight / Space) must NOT fire while Playlist Drawer is open
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        await flushPromises();
        expect(container.querySelector('[data-testid="kiosk-hud-title"]')?.textContent?.trim()).toBe('Map One');

        // Uncheck Map Two, set rotate = 45, click Apply -> URL synced to ?maps=1&rotate=45, single-map unpaused!
        const checkboxes = container.querySelectorAll<HTMLInputElement>('[data-testid="kiosk-playlist-drawer"] input[type="checkbox"]');
        expect(checkboxes.length).toBe(2);
        checkboxes[1]!.checked = false;
        checkboxes[1]!.dispatchEvent(new Event('change'));
        const rotateInput = container.querySelector<HTMLInputElement>('#wm-kiosk-rotate-input')!;
        rotateInput.value = '45';
        rotateInput.dispatchEvent(new Event('input'));
        await nextTick();

        container.querySelector<HTMLButtonElement>('[data-testid="kiosk-playlist-apply"]')!.click();
        await flushPromises();

        expect(replaceSpy).toHaveBeenCalledWith(null, '', expect.stringContaining('maps=1&rotate=45'));
        expect(container.querySelector('[data-testid="kiosk-playlist-drawer"]')).toBeNull();
        // Single-map mode hides Pause/Resume (and never stays locked paused)
        expect(container.querySelector('button[aria-label="Resume rotation"]')).toBeNull();

        app.unmount();
        container.remove();
    });

    it('holds last-good SVG and retries when a proxy/SSO returns HTTP 200 HTML instead of valid scene JSON', async () => {
        vi.useFakeTimers();
        const maps: KioskMapItem[] = [{ id: 1, name: 'Core Jakarta', slug: 'core-jakarta' }];
        let callCount = 0;

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => {
                callCount += 1;
                if (callCount === 1) {
                    return makeJsonResponse({ scene: makeScene('Healthy Core SVG', 10) }, 200);
                }
                if (callCount === 2) {
                    // Simulate SSO gateway / reverse proxy returning HTTP 200 HTML login page
                    return {
                        ok: true,
                        status: 200,
                        text: async () => '<!DOCTYPE html><html><body>Login Required</body></html>',
                    } as unknown as Response;
                }
                // Simulate HTTP 200 valid JSON missing `scene`
                return makeJsonResponse({ status: 'maintenance' }, 200);
            }),
        );

        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({ render: () => h(KioskApp, { maps, allMaps: maps, rotateSeconds: 30 }) });
        app.mount(container);
        await flushPromises();

        expect(container.querySelector('svg')?.textContent).toContain('Healthy Core SVG');

        // Advance 10s -> refresh receives HTTP 200 HTML -> MUST NOT blank SVG or clear error banner!
        await vi.advanceTimersByTimeAsync(10_000);
        await flushPromises();
        expect(callCount).toBe(2);
        expect(container.querySelector('svg')?.textContent).toContain('Healthy Core SVG');
        expect(container.querySelector('[data-testid="kiosk-status-banner"]')?.textContent).toContain('Retrying in 5s');

        // Advance 5s -> retry receives HTTP 200 JSON without scene -> MUST STILL hold last-good SVG and escalate backoff!
        await vi.advanceTimersByTimeAsync(5000);
        await flushPromises();
        expect(callCount).toBe(3);
        expect(container.querySelector('svg')?.textContent).toContain('Healthy Core SVG');
        expect(container.querySelector('[data-testid="kiosk-status-banner"]')?.textContent).toContain('Retrying in 10s');

        app.unmount();
        container.remove();
    });
});
