import { createApp, h, nextTick } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SceneSvg from '../../resources/js/components/SceneSvg.vue';
import ViewerApp from '../../resources/js/viewer/ViewerApp.vue';
import { computeFitZoom, layoutAnnotation, layoutStaticBadge } from '../../resources/js/shared/layout';
import type { Scene } from '../../resources/js/shared/types';

function makeSampleScene(): Scene {
    return {
        generatedAt: 1_760_000_000,
        timestampText: 'Updated: 2025-10-09 15:53:20 WIB',
        refreshSeconds: 60,
        canvas: {
            width: 1200,
            height: 800,
            bgColor: '#0f172a',
            backgroundAssetId: null,
            backgroundAssetUrl: null,
            title: 'Test Topology',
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
        links: [
            {
                id: 'link-1',
                nodeA: 'r1',
                nodeB: 'r2',
                zOrder: 300,
                width: 8,
                outlineColor: '#0f172a',
                centerline: [
                    { x: 100, y: 200 },
                    { x: 500, y: 200 },
                ],
                outArrow: {
                    polygon: [
                        { x: 100, y: 196 },
                        { x: 300, y: 196 },
                        { x: 300, y: 204 },
                    ],
                    color: '#22c55e',
                    bps: 100_000_000,
                    bpsFormatted: '100Mbps',
                    percent: 10,
                    capacityBps: 1_000_000_000,
                    capacityFormatted: '1Gbps',
                    label: '10%',
                    labelPos: { x: 200, y: 200 },
                    labelTextColor: '#0f172a',
                },
                inArrow: {
                    polygon: [
                        { x: 500, y: 196 },
                        { x: 300, y: 196 },
                        { x: 300, y: 204 },
                    ],
                    color: '#38bdf8',
                    bps: 200_000_000,
                    bpsFormatted: '200Mbps',
                    percent: 20,
                    capacityBps: 1_000_000_000,
                    capacityFormatted: '1Gbps',
                    label: '20%',
                    labelPos: { x: 400, y: 200 },
                    labelTextColor: '#0f172a',
                },
                bwFontSize: 9,
                inComment: 'RX Backup',
                outComment: 'TX Primary',
                inCommentPos: { x: 400, y: 218 },
                outCommentPos: { x: 200, y: 218 },
                staticBadge: {
                    text: 'Telkom Astinet 10G',
                    pos: { x: 300, y: 175 },
                    fontSize: 10,
                    bgColor: '#0f172a',
                    textColor: '#e2e8f0',
                    borderColor: '#334155',
                    iconAssetId: 7,
                    iconAssetUrl: '/weathermap/api/assets/7',
                    iconSize: 16,
                },
                isDown: false,
                isStale: false,
                dataTimestamp: 1_760_000_000,
                primaryPortId: 1,
                primaryDeviceId: 1,
                portLabel: 'core-01 Gi0/1',
                infoUrl: null,
                graphUrl: null,
                error: null,
            },
        ],
        annotations: [
            {
                id: 'ann-1',
                text: 'ISP Upstream\nCID: 998877',
                lines: ['ISP Upstream', 'CID: 998877'],
                x: 80,
                y: 80,
                style: 'card',
                align: 'left',
                fontSize: 12,
                textColor: '#f8fafc',
                bgColor: '#1e293b',
                borderColor: '#475569',
                iconAssetId: 7,
                iconAssetUrl: '/weathermap/api/assets/7',
                iconPosition: 'left',
                iconSize: 24,
                infoUrl: 'https://example.com/isp',
                zOrder: 700,
            },
        ],
        legend: null,
    };
}

describe('Viewer Fit Zoom & Layout Helpers', () => {
    it('scales oversized maps to fit both width and height, and caps small maps at 1.0', () => {
        // 1600x900 map in 836x636 stage -> avail 800x600 -> min(0.5, 0.666, 1) = 0.5
        expect(computeFitZoom(1600, 900, 836, 636, 36)).toBe(0.5);
        // 800x1200 tall map in 1236x636 stage -> avail 1200x600 -> min(1.5, 0.5, 1) = 0.5
        expect(computeFitZoom(800, 1200, 1236, 636, 36)).toBe(0.5);
        // Small 600x400 map in 1920x1080 stage -> capped at 1.0 (never stretched blurry)
        expect(computeFitZoom(600, 400, 1920, 1080, 36)).toBe(1);
        // Zero stage dimensions -> undefined (allows CSS intrinsic fallback)
        expect(computeFitZoom(1200, 800, 0, 0, 36)).toBeUndefined();
    });

    it('computes non-zero bounding boxes for static badges and multi-line annotations', () => {
        const badge = layoutStaticBadge(300, 180, 'Telkom Astinet', 10, true, 16);
        expect(badge.boxW).toBeGreaterThan(80);
        expect(badge.boxH).toBeGreaterThanOrEqual(24);
        expect(badge.hasIcon).toBe(true);
        expect(badge.hasText).toBe(true);

        const annLeft = layoutAnnotation({
            lines: ['Line 1', 'Line 2 longer'],
            style: 'card',
            align: 'left',
            fontSize: 12,
            hasIcon: true,
            iconPosition: 'left',
            iconSize: 24,
        });
        expect(annLeft.boxW).toBeGreaterThan(80);
        expect(annLeft.boxH).toBeGreaterThan(40);

        const annTop = layoutAnnotation({
            lines: ['Centered'],
            style: 'plain',
            align: 'center',
            fontSize: 14,
            hasIcon: true,
            iconPosition: 'top',
            iconSize: 32,
        });
        expect(annTop.textAnchor).toBe('middle');
        expect(annTop.boxH).toBeGreaterThan(50);
    });
});

describe('SceneSvg Sizing & Static Label Rendering', () => {
    it('always sets intrinsic width/height and non-zero styles when zoom is undefined (Fit/initial load)', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const scene = makeSampleScene();

        const app = createApp({
            render: () => h(SceneSvg, { scene }),
        });
        app.mount(container);
        await nextTick();

        const svg = container.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute('width')).toBe('1200');
        expect(svg?.getAttribute('height')).toBe('800');
        expect(svg?.style.width).toBe('1200px');
        expect(svg?.style.maxWidth).toBe('100%');

        // Verify static badge and multi-line annotation rendered inside SVG
        expect(container.textContent).toContain('Telkom Astinet 10G');
        expect(container.textContent).toContain('ISP Upstream');
        expect(container.textContent).toContain('CID: 998877');
        expect(container.textContent).toContain('TX Primary');
        expect(container.querySelectorAll('image[href="/weathermap/api/assets/7"]').length).toBe(2);

        app.unmount();
        container.remove();
    });

    it('applies scaled dimensions with maxWidth none on explicit zoom and 100% in kiosk mode', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const scene = makeSampleScene();

        const zoomApp = createApp({
            render: () => h(SceneSvg, { scene, zoom: 1.5 }),
        });
        zoomApp.mount(container);
        await nextTick();

        const zoomedSvg = container.querySelector('svg');
        expect(zoomedSvg?.style.width).toBe('1800px');
        expect(zoomedSvg?.style.height).toBe('1200px');
        expect(zoomedSvg?.style.maxWidth).toBe('none');
        zoomApp.unmount();

        const kioskApp = createApp({
            render: () => h(SceneSvg, { scene, fitMode: 'kiosk' }),
        });
        kioskApp.mount(container);
        await nextTick();

        const kioskSvg = container.querySelector('svg');
        expect(kioskSvg?.style.width).toBe('100%');
        expect(kioskSvg?.style.height).toBe('100%');
        kioskApp.unmount();
        container.remove();
    });

    it('renders built-in topology node icons with bottom label pills and LACP bundle ring markers', async () => {
        const container = document.createElement('div');
        document.body.appendChild(container);
        const scene = makeSampleScene();
        scene.nodes.push({
            id: 'rtr-1',
            label: 'RTR-BORDER-01',
            x: 160,
            y: 200,
            iconType: 'builtin',
            iconAssetId: null,
            iconAssetUrl: '/weathermap/assets/icons/router.png',
            builtinIcon: 'router',
            deviceOsIcon: null,
            iconWidth: 48,
            iconHeight: 48,
            autoWidth: true,
            deviceId: null,
            labelPos: { x: 160, y: 236 },
            labelFontSize: 11,
            labelColor: '#f8fafc',
            showLabelPill: true,
            labelBgColor: '#0f172a',
            labelBorderColor: '#38bdf8',
            bgColor: '#1e293b',
            outlineColor: '#64748b',
            zOrder: 600,
            infoUrl: null,
            value: null,
            percent: null,
            isDown: false,
            isStale: false,
        });
        scene.links[0]!.bundleMarker = {
            style: 'ring',
            center: { x: 300, y: 200 },
            ringPolygon: [
                { x: 306, y: 200 },
                { x: 300, y: 214 },
                { x: 294, y: 200 },
                { x: 300, y: 186 },
            ],
            slashes: [],
            seams: [],
            memberText: '×2',
            memberPos: { x: 300, y: 223 },
        };

        const app = createApp({
            render: () => h(SceneSvg, { scene }),
        });
        app.mount(container);
        await nextTick();

        expect(container.querySelector('image[href="/weathermap/assets/icons/router.png"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="node-label-pill"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="link-bundle-marker"]')).not.toBeNull();
        expect(container.textContent).toContain('×2');

        app.unmount();
        container.remove();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('renders live device health dot/halo/badges, degraded LAG 1/2 UP pill, and rich ViewerApp hover tooltips', async () => {
        const scene = makeSampleScene();
        scene.nodes.push(
            {
                id: 'rtr-up',
                label: 'RTR-CORE-01',
                x: 160,
                y: 200,
                iconType: 'builtin',
                iconAssetId: null,
                iconAssetUrl: '/weathermap/assets/icons/router.png',
                builtinIcon: 'router',
                deviceOsIcon: null,
                iconWidth: 48,
                iconHeight: 48,
                autoWidth: true,
                deviceId: 1,
                labelPos: { x: 160, y: 236 },
                labelFontSize: 11,
                labelColor: '#f8fafc',
                showLabelPill: true,
                labelBgColor: '#0f172a',
                labelBorderColor: '#38bdf8',
                bgColor: '#1e293b',
                outlineColor: '#64748b',
                zOrder: 600,
                infoUrl: '/device/device=1/',
                value: null,
                percent: null,
                isDown: false,
                isStale: false,
                deviceHealth: {
                    state: 'up',
                    hostname: 'rtr-core-01.isp.id',
                    sysName: 'rtr-core-01',
                    ip: '10.255.0.1',
                    os: 'iosxr',
                    statusReason: '',
                    uptimeSeconds: 12_301_140,
                    uptimeFormatted: '142d 8h 59m',
                },
                statusDot: 'up',
                statusHalo: null,
                statusBadge: null,
            },
            {
                id: 'fw-down',
                label: 'FW-EDGE-01',
                x: 420,
                y: 200,
                iconType: 'builtin',
                iconAssetId: null,
                iconAssetUrl: '/weathermap/assets/icons/firewall.png',
                builtinIcon: 'firewall',
                deviceOsIcon: null,
                iconWidth: 48,
                iconHeight: 48,
                autoWidth: true,
                deviceId: 2,
                labelPos: { x: 420, y: 236 },
                labelFontSize: 11,
                labelColor: '#f8fafc',
                showLabelPill: true,
                labelBgColor: '#0f172a',
                labelBorderColor: '#ef4444',
                bgColor: '#1e293b',
                outlineColor: '#ef4444',
                zOrder: 600,
                infoUrl: '/device/device=2/',
                value: null,
                percent: null,
                isDown: true,
                isStale: false,
                deviceHealth: {
                    state: 'down',
                    hostname: 'fw-edge-01.isp.id',
                    sysName: 'fw-edge-01',
                    ip: '10.255.8.254',
                    os: 'fortios',
                    statusReason: 'icmp',
                    uptimeSeconds: 0,
                    uptimeFormatted: null,
                },
                statusDot: null,
                statusHalo: 'down',
                statusBadge: 'DOWN',
            },
            {
                id: 'sw-disabled',
                label: 'SW-MAINT-01',
                x: 680,
                y: 200,
                iconType: 'shape:box',
                iconAssetId: null,
                iconAssetUrl: null,
                builtinIcon: null,
                deviceOsIcon: null,
                iconWidth: 110,
                iconHeight: 38,
                autoWidth: true,
                deviceId: 3,
                labelPos: { x: 680, y: 200 },
                labelFontSize: 11,
                labelColor: '#f8fafc',
                showLabelPill: false,
                labelBgColor: '#0f172a',
                labelBorderColor: '#334155',
                bgColor: '#1e293b',
                outlineColor: '#475569',
                zOrder: 600,
                infoUrl: '/device/device=3/',
                value: null,
                percent: null,
                isDown: false,
                isStale: false,
                deviceHealth: {
                    state: 'disabled',
                    hostname: 'sw-maint-01',
                    sysName: 'sw-maint-01',
                    ip: '10.255.99.10',
                    os: 'nxos',
                    statusReason: '',
                    uptimeSeconds: null,
                    uptimeFormatted: null,
                },
                statusDot: null,
                statusHalo: null,
                statusBadge: 'DISABLED',
            },
        );

        Object.assign(scene.links[0]!, {
            isPartialDown: true,
            memberUp: 1,
            memberTotal: 2,
            configuredCapacityFormatted: '20Gbps',
            degradedBadge: {
                text: '1/2 UP',
                pos: { x: 300, y: 174 },
            },
            members: [
                { label: 'rtr-core-01 - Te0/0/1', isDown: false, isStale: false, capacityFormatted: '10Gbps' },
                { label: 'rtr-core-01 - Te0/0/2', isDown: true, isStale: false, capacityFormatted: '10Gbps' },
            ],
        });

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(JSON.stringify({ scene }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
        );

        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({
            render: () => h(ViewerApp, { mapId: 1, mapName: 'Core Live', canEdit: false }),
        });
        app.mount(container);
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        // 1. SVG badges rendered
        expect(container.querySelector('[data-testid="node-status-dot"]')).not.toBeNull();
        expect(container.querySelector('[data-testid="node-status-halo"]')).not.toBeNull();
        const nodeBadges = Array.from(container.querySelectorAll('[data-testid="node-status-badge"]')).map((el) =>
            el.textContent?.trim(),
        );
        expect(nodeBadges).toEqual(['DOWN', 'DISABLED']);
        expect(container.querySelector('[data-testid="link-degraded-badge"]')?.textContent?.trim()).toBe('1/2 UP');

        // 2. Hover DOWN node -> rich tooltip shows DOWN (icmp), IP, OS
        const nodeGroups = container.querySelectorAll<SVGGElement>('g[data-scene-node-id]');
        const fwGroup = Array.from(nodeGroups).find((g) => g.getAttribute('data-scene-node-id') === 'fw-down')!;
        fwGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: 200, clientY: 200 }));
        await nextTick();
        expect(container.querySelector('.wm-tooltip')?.textContent).toContain('DOWN (icmp)');
        expect(container.querySelector('.wm-tooltip')?.textContent).toContain('10.255.8.254');
        expect(container.querySelector('.wm-tooltip')?.textContent).toContain('fortios');

        // 3. Hover UP node -> rich tooltip shows uptime
        const upGroup = Array.from(nodeGroups).find((g) => g.getAttribute('data-scene-node-id') === 'rtr-up')!;
        upGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: 150, clientY: 150 }));
        await nextTick();
        expect(container.querySelector('.wm-tooltip')?.textContent).toContain('142d 8h 59m');

        // 4. Hover degraded LAG link -> tooltip shows DEGRADED LAG (1/2 UP) + member list
        const linkGroup = container.querySelector<SVGGElement>('g[data-scene-link-id="link-1"]')!;
        linkGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: 250, clientY: 200 }));
        await nextTick();
        const linkTooltip = container.querySelector('.wm-tooltip')?.textContent ?? '';
        expect(linkTooltip).toContain('DEGRADED LAG');
        expect(linkTooltip).toContain('1/2 UP');
        expect(linkTooltip).toContain('Te0/0/1');
        expect(linkTooltip).toContain('Te0/0/2');

        // 5. Dynamic tooltip clamping + 8-row member cap prevents off-screen overflow near bottom-right viewport
        Object.defineProperty(window, 'innerWidth', { value: 900, configurable: true });
        Object.defineProperty(window, 'innerHeight', { value: 600, configurable: true });
        scene.links[0]!.members = Array.from({ length: 12 }, (_, idx) => ({
            label: `rtr-core-01 - Te0/0/${idx + 1}`,
            isDown: idx >= 10,
            isStale: false,
            capacityFormatted: '10Gbps',
        }));
        scene.links[0]!.graphUrl = '/graph.php?id=1';

        const refreshBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Refresh')!;
        refreshBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        const refreshedLinkGroup = container.querySelector<SVGGElement>('g[data-scene-link-id="link-1"]')!;
        refreshedLinkGroup.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 880, clientY: 580 }));
        await nextTick();
        const clampedLinkEl = container.querySelector<HTMLElement>('.wm-tooltip')!;
        expect(Number.parseInt(clampedLinkEl.style.left, 10)).toBeGreaterThanOrEqual(8);
        expect(Number.parseInt(clampedLinkEl.style.left, 10)).toBeLessThanOrEqual(520);
        expect(Number.parseInt(clampedLinkEl.style.top, 10)).toBeGreaterThanOrEqual(8);
        expect(Number.parseInt(clampedLinkEl.style.top, 10)).toBeLessThanOrEqual(240);
        expect(clampedLinkEl.textContent).toContain('+4 more');

        const refreshedFwGroup = Array.from(container.querySelectorAll<SVGGElement>('g[data-scene-node-id]')).find(
            (g) => g.getAttribute('data-scene-node-id') === 'fw-down',
        )!;
        refreshedFwGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: 880, clientY: 580 }));
        await nextTick();
        const clampedNodeEl = container.querySelector<HTMLElement>('.wm-tooltip')!;
        expect(Number.parseInt(clampedNodeEl.style.top, 10)).toBeGreaterThanOrEqual(8);
        expect(Number.parseInt(clampedNodeEl.style.top, 10)).toBeLessThanOrEqual(380);

        app.unmount();
        container.remove();
    });

    it('shows submap drill-down tooltip hint, blocks protocol-relative // URLs, and offers 1-click Dashboard External Images embed modal', async () => {
        const scene = makeSampleScene();
        scene.nodes.push(
            {
                id: 'pop-sby',
                label: 'POP Surabaya',
                x: 200,
                y: 200,
                iconType: 'builtin',
                iconAssetId: null,
                iconAssetUrl: '/weathermap/assets/icons/cloud.png',
                builtinIcon: 'cloud',
                deviceOsIcon: null,
                iconWidth: 48,
                iconHeight: 48,
                autoWidth: true,
                deviceId: null,
                labelPos: { x: 200, y: 236 },
                labelFontSize: 11,
                labelColor: '#f8fafc',
                showLabelPill: true,
                labelBgColor: '#0f172a',
                labelBorderColor: '#38bdf8',
                bgColor: '#1e293b',
                outlineColor: '#64748b',
                zOrder: 600,
                infoUrl: '/weathermap/maps/7',
                value: null,
                percent: null,
                isDown: false,
                isStale: false,
            },
            {
                id: 'evil-node',
                label: 'Evil Node',
                x: 400,
                y: 200,
                iconType: 'shape:box',
                iconAssetId: null,
                iconAssetUrl: null,
                builtinIcon: null,
                deviceOsIcon: null,
                iconWidth: 80,
                iconHeight: 36,
                autoWidth: true,
                deviceId: null,
                labelPos: { x: 400, y: 200 },
                labelFontSize: 11,
                labelColor: '#f8fafc',
                showLabelPill: false,
                bgColor: '#1e293b',
                outlineColor: '#64748b',
                zOrder: 600,
                infoUrl: '//evil.example/phish',
                value: null,
                percent: null,
                isDown: false,
                isStale: false,
            },
        );

        const assignSpy = vi.fn();
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...window.location, origin: 'https://nms.local', assign: assignSpy },
        });
        const writeTextSpy = vi.fn(async () => undefined);
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: writeTextSpy },
        });

        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(JSON.stringify({ scene }), { status: 200, headers: { 'Content-Type': 'application/json' } })),
        );

        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({
            render: () => h(ViewerApp, { mapId: 4, mapName: 'National Backbone', canEdit: false }),
        });
        app.mount(container);
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        // 1. Submap node tooltip displays drill-down prompt
        const popGroup = container.querySelector<SVGGElement>('g[data-scene-node-id="pop-sby"]')!;
        popGroup.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true, clientX: 200, clientY: 200 }));
        await nextTick();
        expect(container.querySelector('.wm-tooltip')?.textContent).toContain('Click to open submap');

        // 2. Clicking protocol-relative //evil.example/phish must NOT navigate
        const evilGroup = container.querySelector<SVGGElement>('g[data-scene-node-id="evil-node"]')!;
        evilGroup.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        expect(assignSpy).not.toHaveBeenCalled();

        // 3. Clicking Embed button clears active tooltip, opens External Images widget modal, and copies Image URL
        const embedBtn = container.querySelector<HTMLButtonElement>('[data-testid="viewer-embed-btn"]');
        expect(embedBtn).not.toBeNull();
        embedBtn!.click();
        await nextTick();
        expect(container.querySelector('.wm-tooltip')).toBeNull();

        const imgUrlInput = container.querySelector<HTMLInputElement>('#wm-embed-image-url');
        const targetUrlInput = container.querySelector<HTMLInputElement>('#wm-embed-target-url');
        expect(imgUrlInput?.value).toBe('https://nms.local/weathermap/maps/4.png');
        expect(targetUrlInput?.value).toBe('https://nms.local/weathermap/maps/4');

        const copyImgBtn = container.querySelector<HTMLButtonElement>('[data-testid="embed-copy-image"]')!;
        copyImgBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        expect(writeTextSpy).toHaveBeenCalledWith('https://nms.local/weathermap/maps/4.png');
        expect(copyImgBtn.textContent).toContain('Copied');

        app.unmount();
        container.remove();
    });
});
