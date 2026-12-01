import { createApp, h, nextTick, reactive } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EditorApp from '../../resources/js/editor/EditorApp.vue';
import ImportModal from '../../resources/js/editor/ImportModal.vue';
import PropertyPanel from '../../resources/js/editor/PropertyPanel.vue';
import type { MapDocument } from '../../resources/js/shared/types';

function makeSampleDocument(): MapDocument {
    return {
        schemaVersion: 1,
        canvas: {
            width: 1000,
            height: 640,
            bgColor: '#0f172a',
            backgroundAssetId: null,
            backgroundAssetUrl: null,
            title: 'Core NOC Map',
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
        scales: [],
        legend: {
            visible: true,
            scaleName: 'DEFAULT',
            x: 20,
            y: 420,
            style: 'classic',
            title: 'Traffic Load',
            bgColor: '#1e293b',
            outlineColor: '#475569',
            textColor: '#f8fafc',
            fontSize: 10,
        },
        settings: {
            rrdPeriodSeconds: 600,
            stalenessSeconds: 900,
            refreshSeconds: 60,
            snapToGrid: true,
            gridSize: 20,
        },
        nodes: [],
        links: [],
        annotations: [],
    };
}

describe('PropertyPanel canvas title, timestamp, and multi-select inspector', () => {
    it('edits map title fields and clears title when selectedCanvasItem is title', async () => {
        const doc = reactive(makeSampleDocument());
        let commitCount = 0;
        const container = document.createElement('div');
        document.body.appendChild(container);

        const app = createApp({
            render: () =>
                h(PropertyPanel, {
                    doc,
                    selectedNode: null,
                    selectedLink: null,
                    selectedAnnotation: null,
                    selectedCanvasItem: 'title',
                    selectedViaIndex: null,
                    multiCount: 0,
                    multiNodeCount: 0,
                    multiAnnotationCount: 0,
                    pngEnabled: true,
                    onCommit: () => {
                        commitCount += 1;
                    },
                }),
        });
        app.mount(container);
        await nextTick();

        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Map Title');

        const titleInput = container.querySelector<HTMLInputElement>('#wm-t-text');
        const xInput = container.querySelector<HTMLInputElement>('#wm-t-x');
        const yInput = container.querySelector<HTMLInputElement>('#wm-t-y');
        const sizeInput = container.querySelector<HTMLInputElement>('#wm-t-size');
        const colorInput = container.querySelector<HTMLInputElement>('#wm-t-color');

        expect(titleInput).not.toBeNull();
        expect(xInput).not.toBeNull();
        expect(yInput).not.toBeNull();
        expect(sizeInput).not.toBeNull();
        expect(colorInput).not.toBeNull();

        titleInput!.value = 'Backbone Jakarta';
        titleInput!.dispatchEvent(new Event('input'));
        titleInput!.dispatchEvent(new Event('change'));
        await nextTick();

        expect(doc.canvas.title).toBe('Backbone Jakarta');
        expect(commitCount).toBe(1);

        const clearBtn = Array.from(container.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Clear Title'),
        );
        expect(clearBtn).toBeDefined();
        clearBtn!.click();
        await nextTick();

        expect(doc.canvas.title).toBe('');
        expect(commitCount).toBe(2);

        app.unmount();
        container.remove();
    });

    it('edits timestamp controls when selectedCanvasItem is timestamp', async () => {
        const doc = reactive(makeSampleDocument());
        let commitCount = 0;
        const container = document.createElement('div');
        document.body.appendChild(container);

        const app = createApp({
            render: () =>
                h(PropertyPanel, {
                    doc,
                    selectedNode: null,
                    selectedLink: null,
                    selectedAnnotation: null,
                    selectedCanvasItem: 'timestamp',
                    selectedViaIndex: null,
                    multiCount: 0,
                    multiNodeCount: 0,
                    multiAnnotationCount: 0,
                    pngEnabled: true,
                    onCommit: () => {
                        commitCount += 1;
                    },
                }),
        });
        app.mount(container);
        await nextTick();

        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Timestamp');
        const toggle = container.querySelector<HTMLInputElement>('#wm-ts-show');
        const xInput = container.querySelector<HTMLInputElement>('#wm-ts-x');
        const yInput = container.querySelector<HTMLInputElement>('#wm-ts-y');
        const sizeInput = container.querySelector<HTMLInputElement>('#wm-ts-size');
        const colorInput = container.querySelector<HTMLInputElement>('#wm-ts-color');

        expect(toggle?.checked).toBe(true);
        expect(xInput).not.toBeNull();
        expect(yInput).not.toBeNull();
        expect(sizeInput).not.toBeNull();
        expect(colorInput).not.toBeNull();

        toggle!.checked = false;
        toggle!.dispatchEvent(new Event('change'));
        await nextTick();

        expect(doc.canvas.showTimestamp).toBe(false);
        expect(commitCount).toBe(1);

        app.unmount();
        container.remove();
    });

    it('keeps title and timestamp restorable from Canvas Properties when cleared or hidden', async () => {
        const doc = reactive(makeSampleDocument());
        doc.canvas.title = '';
        doc.canvas.showTimestamp = false;
        const container = document.createElement('div');
        document.body.appendChild(container);

        const app = createApp({
            render: () =>
                h(PropertyPanel, {
                    doc,
                    selectedNode: null,
                    selectedLink: null,
                    selectedAnnotation: null,
                    selectedCanvasItem: null,
                    selectedViaIndex: null,
                    multiCount: 0,
                    multiNodeCount: 0,
                    multiAnnotationCount: 0,
                    pngEnabled: true,
                }),
        });
        app.mount(container);
        await nextTick();

        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Canvas Properties');
        expect(container.querySelector('#wm-c-title')).not.toBeNull();
        expect(container.querySelector('#wm-c-title-x')).not.toBeNull();
        expect(container.querySelector('#wm-c-title-y')).not.toBeNull();
        expect(container.querySelector('#wm-c-title-size')).not.toBeNull();
        expect(container.querySelector('#wm-c-title-color')).not.toBeNull();
        expect(container.querySelector('#wm-c-ts-show')).not.toBeNull();
        expect(container.querySelector('#wm-c-ts-x')).not.toBeNull();
        expect(container.querySelector('#wm-c-ts-y')).not.toBeNull();

        app.unmount();
        container.remove();
    });

    it('shows combined node and label counts in multi-select summary', async () => {
        const doc = reactive(makeSampleDocument());
        const container = document.createElement('div');
        document.body.appendChild(container);

        const app = createApp({
            render: () =>
                h(PropertyPanel, {
                    doc,
                    selectedNode: null,
                    selectedLink: null,
                    selectedAnnotation: null,
                    selectedCanvasItem: null,
                    selectedViaIndex: null,
                    multiCount: 3,
                    multiNodeCount: 2,
                    multiAnnotationCount: 1,
                    pngEnabled: true,
                }),
        });
        app.mount(container);
        await nextTick();

        const text = container.textContent ?? '';
        expect(text).toContain('2 Nodes');
        expect(text).toContain('1 Label');
        expect(text).toContain('VIA');

        app.unmount();
        container.remove();
    });
});

function makeRichDocument(): MapDocument {
    const base = makeSampleDocument();
    base.nodes = [
        {
            id: 'n1',
            label: 'Core-1',
            x: 100,
            y: 100,
            iconType: 'shape:box',
            iconAssetId: null,
            deviceOsIcon: null,
            iconWidth: 84,
            iconHeight: 38,
            deviceId: null,
            labelOffset: 'C',
            labelFontSize: 11,
            labelColor: '#f8fafc',
            bgColor: '#1e293b',
            outlineColor: '#38bdf8',
            zOrder: 600,
            infoUrl: null,
            scaleName: null,
            target: null,
            maxValue: 100,
        },
        {
            id: 'n2',
            label: 'Core-2',
            x: 400,
            y: 100,
            iconType: 'shape:box',
            iconAssetId: null,
            deviceOsIcon: null,
            iconWidth: 84,
            iconHeight: 38,
            deviceId: null,
            labelOffset: 'C',
            labelFontSize: 11,
            labelColor: '#f8fafc',
            bgColor: '#1e293b',
            outlineColor: '#38bdf8',
            zOrder: 600,
            infoUrl: null,
            scaleName: null,
            target: null,
            maxValue: 100,
        },
        {
            id: 'n3',
            label: 'Edge-3',
            x: 600,
            y: 300,
            iconType: 'shape:box',
            iconAssetId: null,
            deviceOsIcon: null,
            iconWidth: 84,
            iconHeight: 38,
            deviceId: null,
            labelOffset: 'C',
            labelFontSize: 11,
            labelColor: '#f8fafc',
            bgColor: '#1e293b',
            outlineColor: '#38bdf8',
            zOrder: 600,
            infoUrl: null,
            scaleName: null,
            target: null,
            maxValue: 100,
        },
    ];
    base.links = [
        {
            id: 'l1',
            a: { nodeId: 'n1', offset: 'C' },
            b: { nodeId: 'n2', offset: 'C' },
            via: [
                { x: 240, y: 100 },
                { x: 240, y: 200 },
            ],
            viaStyle: 'angled',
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
        },
        {
            id: 'l2',
            a: { nodeId: 'n2', offset: 'C' },
            b: { nodeId: 'n3', offset: 'C' },
            via: [{ x: 500, y: 200 }],
            viaStyle: 'angled',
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
        },
    ];
    base.annotations = [
        {
            id: 'a1',
            text: 'ISP Zone',
            x: 120,
            y: 240,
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
        },
    ];
    return base;
}

async function mountEditor(
    doc: MapDocument,
    neighborsHandler?: (url: string) => unknown[],
): Promise<{
    container: HTMLDivElement;
    svg: SVGSVGElement;
    savedPayloads: Array<{ document: MapDocument }>;
    unmount: () => void;
}> {
    const savedPayloads: Array<{ document: MapDocument }> = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            if (typeof url === 'string' && url.includes('/weathermap/api/lookup/neighbors')) {
                return new Response(
                    JSON.stringify({ neighbors: neighborsHandler ? neighborsHandler(url) : [] }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            if (typeof url === 'string' && url === '/weathermap/api/maps' && (!init?.method || init.method === 'GET')) {
                return new Response(
                    JSON.stringify({
                        maps: [
                            { id: 1, name: 'Test Map', slug: 'test-map' },
                            { id: 2, name: 'POP Surabaya', slug: 'pop-surabaya' },
                            { id: 3, name: 'DC Jakarta', slug: 'dc-jakarta' },
                        ],
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            if (init?.method === 'PUT' && typeof init.body === 'string') {
                const body = JSON.parse(init.body) as { document: MapDocument };
                savedPayloads.push(body);
                return new Response(
                    JSON.stringify({
                        map: {
                            id: 1,
                            name: 'Test Map',
                            revision: 2,
                            png_enabled: true,
                            accessRules: [],
                            document: body.document,
                        },
                    }),
                    { status: 200, headers: { 'Content-Type': 'application/json' } },
                );
            }
            return new Response(
                JSON.stringify({
                    map: {
                        id: 1,
                        name: 'Test Map',
                        revision: 1,
                        png_enabled: true,
                        accessRules: [],
                        document: doc,
                    },
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            );
        }),
    );

    const container = document.createElement('div');
    document.body.appendChild(container);
    const app = createApp({ render: () => h(EditorApp, { mapId: 1 }) });
    app.mount(container);

    // Wait for async loadMap() fetch + reactive render
    await new Promise((r) => setTimeout(r, 0));
    await nextTick();
    await nextTick();

    const svg = container.querySelector<SVGSVGElement>('svg.wm-editor-svg');
    expect(svg).not.toBeNull();
    vi.spyOn(svg!, 'getBoundingClientRect').mockReturnValue({
        left: 0,
        top: 0,
        right: 1000,
        bottom: 640,
        width: 1000,
        height: 640,
        x: 0,
        y: 0,
        toJSON: () => ({}),
    });

    return {
        container,
        svg: svg!,
        savedPayloads,
        unmount: () => {
            app.unmount();
            container.remove();
        },
    };
}

describe('EditorApp link defaults, Ctrl+A group move, and interactive title/timestamp', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('creates new links with width 5 and auto-scale bits preview (350M / 500M)', async () => {
        const { container, savedPayloads, unmount } = await mountEditor(makeRichDocument());

        const addLinkBtn = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === '+ Link',
        );
        expect(addLinkBtn).toBeDefined();
        addLinkBtn!.click();
        await nextTick();

        const nodeGroups = container.querySelectorAll<SVGGElement>('g[data-node-id]');
        expect(nodeGroups.length).toBe(3);

        // Click n1 then n3 to create a new link
        nodeGroups[0]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await nextTick();
        nodeGroups[2]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await nextTick();

        // Newly created link should be selected in PropertyPanel with width=5 and bwLabel='bits'
        const widthInput = container.querySelector<HTMLInputElement>('#wm-l-width');
        const bwSelect = container.querySelector<HTMLSelectElement>('#wm-l-bwlabel');
        expect(widthInput?.value).toBe('5');
        expect(bwSelect?.value).toBe('bits');

        // Preview pills should display 350M / 500M for bits mode
        const svgText = container.querySelector('svg.wm-editor-svg')?.textContent ?? '';
        expect(svgText).toContain('350M');
        expect(svgText).toContain('500M');

        // Confirm saved document carries exact defaults
        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save');
        saveBtn!.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(savedPayloads).toHaveLength(1);
        const createdLink = savedPayloads[0]!.document.links[2]!;
        expect(createdLink.width).toBe(5);
        expect(createdLink.bwLabel).toBe('bits');

        unmount();
    });

    it('selects all nodes and labels on Ctrl+A and moves nodes, link VIAs, and annotations together when dragging an annotation', async () => {
        const { container, svg, savedPayloads, unmount } = await mountEditor(makeRichDocument());

        // Ctrl+A inside an input must NOT hijack canvas selection
        const mapNameInput = container.querySelector<HTMLInputElement>('input[aria-label="Map name"]');
        expect(mapNameInput).not.toBeNull();
        mapNameInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Canvas Properties');

        // Ctrl+A on window selects all 3 nodes + 1 annotation
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('3 Nodes, 1 Label Selected');

        // Drag starting from the selected annotation (+40, +20)
        const annGroup = container.querySelector<SVGGElement>('g[data-annotation-id="a1"]');
        expect(annGroup).not.toBeNull();
        annGroup!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 120, clientY: 240 }));
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 160, clientY: 260 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 160, clientY: 260 }));
        await nextTick();

        // Save to inspect translated document coordinates
        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save');
        saveBtn!.click();
        await new Promise((r) => setTimeout(r, 0));

        const movedDoc = savedPayloads[0]!.document;
        expect(movedDoc.nodes.find((n) => n.id === 'n1')).toMatchObject({ x: 140, y: 120 });
        expect(movedDoc.nodes.find((n) => n.id === 'n2')).toMatchObject({ x: 440, y: 120 });
        expect(movedDoc.nodes.find((n) => n.id === 'n3')).toMatchObject({ x: 640, y: 320 });
        expect(movedDoc.links[0]!.via).toEqual([
            { x: 280, y: 120 },
            { x: 280, y: 220 },
        ]);
        expect(movedDoc.annotations[0]).toMatchObject({ x: 160, y: 260 });

        unmount();
    });

    it('lets user click, edit, and drag Map Title and Timestamp directly on the canvas', async () => {
        const { container, svg, savedPayloads, unmount } = await mountEditor(makeRichDocument());

        // Click & drag Map Title by (+60, +40): (20, 28) -> (80, 68)
        const titleGroup = container.querySelector<SVGGElement>('g[data-testid="canvas-title"]');
        expect(titleGroup).not.toBeNull();
        titleGroup!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 30, clientY: 20 }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Map Title');

        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 90, clientY: 60 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 90, clientY: 60 }));
        await nextTick();

        // Click & drag Timestamp by (+40, +20): (20, 50) -> (60, 70)
        const tsGroup = container.querySelector<SVGGElement>('g[data-testid="canvas-timestamp"]');
        expect(tsGroup).not.toBeNull();
        tsGroup!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 30, clientY: 50 }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('Timestamp');

        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 70, clientY: 70 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 70, clientY: 70 }));
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save');
        saveBtn!.click();
        await new Promise((r) => setTimeout(r, 0));

        const updatedCanvas = savedPayloads[0]!.document.canvas;
        // Grid size 20: titleX 20+60=80, titleY 28+40=68 -> snap(68)=60; timestampX 20+40=60, timestampY 50+20=70 -> snap(70)=80
        expect(updatedCanvas.titleX).toBe(80);
        expect(updatedCanvas.titleY).toBe(60);
        expect(updatedCanvas.timestampX).toBe(60);
        expect(updatedCanvas.timestampY).toBe(80);

        unmount();
    });

    it('keeps partial 1-endpoint link VIA fixed during marquee drag, prevents drag on Shift-deselect, prunes selection on Undo, resets tool on Cmd+A, and clamps Title/Timestamp drag inside canvas', async () => {
        const doc = makeRichDocument();
        // Put n2 slightly off-grid so Shift-deselect jitter would visibly snap/teleport n1 if drag wrongly started
        doc.nodes[1]!.x = 405;
        doc.nodes[1]!.y = 113;
        const { container, svg, savedPayloads, unmount } = await mountEditor(doc);

        // 1. Marquee select n1 (100,100) + n2 (405,113) only (n3 at 600,300 excluded)
        svg.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 50, clientY: 50 }));
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 450, clientY: 160 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 450, clientY: 160 }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('2 Nodes Selected');

        // Drag n1 by (+20, +20): l1 (both ends selected) VIA moves, l2 (n2->n3, only n2 selected) VIA stays fixed!
        const n1Group = container.querySelector<SVGGElement>('g[data-node-id="n1"]')!;
        n1Group.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 120, clientY: 120 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 120, clientY: 120 }));
        await nextTick();

        // 2. Shift+Click n2 to deselect it + tiny mouse jitter must NOT start group drag or move n1
        const n2Group = container.querySelector<SVGGElement>('g[data-node-id="n2"]')!;
        n2Group.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true, clientX: 425, clientY: 133 }),
        );
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: 427, clientY: 135 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 427, clientY: 135 }));
        await nextTick();

        // 3. Add a node, Cmd+A while in + Link tool must reset tool to select, then Undo must prune stale node ID
        const addNodeBtn = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === '+ Node',
        )!;
        addNodeBtn.click();
        await nextTick();
        svg.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 300, clientY: 300 }));
        await nextTick();

        const addLinkBtn = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === '+ Link',
        )!;
        addLinkBtn.click();
        await nextTick();

        // Cmd+A while in + Link tool selects all 4 nodes + 1 label AND exits + Link mode
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true }));
        await nextTick();
        expect(addLinkBtn.classList.contains('wm-btn-active')).toBe(false);
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('4 Nodes, 1 Label Selected');
        // Clicking n1 in select mode must NOT start link creation; instead Undo removes the 4th node and prunes selection
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('3 Nodes, 1 Label Selected');

        // 4. Dragging Map Title & Timestamp past top-left boundary clamps inside visible canvas
        const titleGroup = container.querySelector<SVGGElement>('g[data-testid="canvas-title"]')!;
        titleGroup.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 30, clientY: 20 }));
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: -100, clientY: -100 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: -100, clientY: -100 }));
        await nextTick();

        const tsGroup = container.querySelector<SVGGElement>('g[data-testid="canvas-timestamp"]')!;
        tsGroup.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 30, clientY: 50 }));
        svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, button: 0, clientX: -100, clientY: -100 }));
        svg.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: -100, clientY: -100 }));
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const finalDoc = savedPayloads[0]!.document;
        // n1 stayed at (120, 120) after marquee move (not teleported by Shift-deselect jitter!)
        expect(finalDoc.nodes.find((n) => n.id === 'n1')).toMatchObject({ x: 120, y: 120 });
        // l1 VIA moved by (+20, +20), l2 VIA stayed untouched at (500, 200)
        expect(finalDoc.links.find((l) => l.id === 'l1')!.via).toEqual([
            { x: 260, y: 120 },
            { x: 260, y: 220 },
        ]);
        expect(finalDoc.links.find((l) => l.id === 'l2')!.via).toEqual([{ x: 500, y: 200 }]);
        // Title & Timestamp clamped inside visible canvas
        expect(finalDoc.canvas.titleX).toBeGreaterThanOrEqual(0);
        expect(finalDoc.canvas.titleY).toBeGreaterThanOrEqual(finalDoc.canvas.titleFontSize);
        expect(finalDoc.canvas.timestampX).toBeGreaterThanOrEqual(0);
        expect(finalDoc.canvas.timestampY).toBeGreaterThanOrEqual(finalDoc.canvas.timestampFontSize);

        unmount();
    });

    it('supports Node auto-width, switching to Built-in Topology Icon with bottom pill, LACP ring preview, and 90-degree Clone Parallel Link', async () => {
        const doc = makeRichDocument();
        doc.nodes[0]!.label = 'RTR-BACKBONE-JAKARTA-CORE-01';
        doc.nodes[0]!.autoWidth = true;
        // Make l1 a crisp 90-degree L-Bend from n1(100,100) -> via(400,100) -> n2(400,260)
        doc.nodes[1]!.x = 400;
        doc.nodes[1]!.y = 260;
        doc.links[0]!.via = [{ x: 400, y: 100 }];

        const { container, savedPayloads, unmount } = await mountEditor(doc);

        // 1. Node n1 box auto-expands beyond default 84px width to fit 28-char label
        const n1Rect = container.querySelector<SVGRectElement>('g[data-node-id="n1"] rect');
        expect(n1Rect).not.toBeNull();
        expect(Number(n1Rect!.getAttribute('width'))).toBeGreaterThan(180);

        // 2. Select n1 and switch Icon Style to 'builtin' -> auto-sets labelOffset='S', 48x48, router.png + bottom pill
        const n1Group = container.querySelector<SVGGElement>('g[data-node-id="n1"]')!;
        n1Group.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
        n1Group.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 100, clientY: 100 }));
        await nextTick();

        const iconSelect = container.querySelector<HTMLSelectElement>('#wm-n-icon')!;
        iconSelect.value = 'builtin';
        iconSelect.dispatchEvent(new Event('change'));
        await nextTick();

        expect(container.querySelector<HTMLInputElement>('#wm-n-loff')?.value).toBe('S');
        expect(container.querySelector('g[data-node-id="n1"] image[href="/weathermap/assets/icons/router.png"]')).not.toBeNull();
        expect(container.querySelector('g[data-node-id="n1"] [data-testid="editor-node-pill"]')).not.toBeNull();

        // 3. Select link l1, enable LACP Ring marker, and click Clone Parallel Link
        const linkPoly = container.querySelector<SVGPolygonElement>('g[data-link-id="l1"] polygon')!;
        linkPoly.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextTick();

        const bundleSelect = container.querySelector<HTMLSelectElement>('#wm-l-bundle');
        expect(bundleSelect).not.toBeNull();
        bundleSelect!.value = 'ring';
        bundleSelect!.dispatchEvent(new Event('change'));
        await nextTick();

        expect(container.querySelector('[data-testid="editor-bundle-marker"]')).not.toBeNull();

        const cloneBtn = Array.from(container.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Clone Parallel Link'),
        );
        expect(cloneBtn).toBeDefined();
        cloneBtn!.click();
        await nextTick();

        // Click Clone Parallel Link a SECOND time consecutively -> must fan out to a 3rd distinct lane, never overlapping l1!
        const cloneBtn2 = Array.from(container.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Clone Parallel Link'),
        )!;
        cloneBtn2.click();
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const savedDoc = savedPayloads[0]!.document;
        expect(savedDoc.nodes[0]!.iconType).toBe('builtin');
        expect(savedDoc.nodes[0]!.builtinIcon).toBe('router');
        expect(savedDoc.nodes[0]!.labelOffset).toBe('S');
        expect(savedDoc.links[0]!.bundleStyle).toBe('ring');
        expect(savedDoc.links.length).toBe(4); // l1 + l2 + 2 consecutive parallel clones of l1
        expect(savedDoc.links[2]!.id).toBe('l1_p2');
        expect(savedDoc.links[3]!.id).toBe('l1_p3');
        // L-Bend corners of l1 (400,100), l1_p2 (376,124), and l1_p3 (424,76) must occupy 3 distinct X & Y lanes spaced by 24px!
        const bendCorners = [savedDoc.links[0]!, savedDoc.links[2]!, savedDoc.links[3]!].map(
            (l) => l.via[l.via.length - 1]!,
        );
        expect(new Set(bendCorners.map((p) => p.x)).size).toBe(3);
        expect(new Set(bendCorners.map((p) => p.y)).size).toBe(3);
        expect(Math.abs(bendCorners[1]!.x - 400)).toBe(24);
        expect(Math.abs(bendCorners[2]!.x - 400)).toBe(24);
        expect(Math.abs(bendCorners[1]!.y - 100)).toBe(24);
        expect(Math.abs(bendCorners[2]!.y - 100)).toBe(24);

        unmount();
    });

    it('auto-binds a single LLDP neighbor on + Link and offers 1-click Bind All as LACP in PropertyPanel for multi-link neighbors', async () => {
        const doc = makeRichDocument();
        doc.nodes[0]!.deviceId = 1;
        doc.nodes[1]!.deviceId = 2;
        doc.nodes[2]!.deviceId = 3;
        doc.links = [];

        const { container, savedPayloads, unmount } = await mountEditor(doc, (url) => {
            if (url.includes('device_a=1') && url.includes('device_b=2')) {
                return [
                    {
                        port_a_id: 101,
                        port_a_name: 'Te0/0/1',
                        port_a_alias: 'To-SW-1',
                        port_b_id: 201,
                        port_b_name: 'Eth1/1',
                        protocol: 'lldp',
                        if_speed: 10_000_000_000,
                        is_oper_up: true,
                    },
                ];
            }
            if (url.includes('device_a=2') && url.includes('device_b=3')) {
                return [
                    {
                        port_a_id: 205,
                        port_a_name: 'Te1/0/1',
                        port_a_alias: 'LAG-1',
                        port_b_id: 305,
                        port_b_name: 'Eth2/1',
                        protocol: 'lldp',
                        if_speed: 10_000_000_000,
                        is_oper_up: true,
                    },
                    {
                        port_a_id: 206,
                        port_a_name: 'Te1/0/2',
                        port_a_alias: 'LAG-2',
                        port_b_id: 306,
                        port_b_name: 'Eth2/2',
                        protocol: 'lldp',
                        if_speed: 10_000_000_000,
                        is_oper_up: true,
                    },
                ];
            }
            return [];
        });

        // 1. Draw link between n1 (dev 1) and n2 (dev 2) -> 1 LLDP neighbor auto-binds port 101!
        const addLinkBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === '+ Link')!;
        addLinkBtn.click();
        await nextTick();
        container.querySelector<SVGGElement>('g[data-node-id="n1"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        container.querySelector<SVGGElement>('g[data-node-id="n2"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        // 2. Draw link between n2 (dev 2) and n3 (dev 3) -> 2 LLDP neighbors shown in Inspector; click Bind All as LACP!
        addLinkBtn.click();
        await nextTick();
        container.querySelector<SVGGElement>('g[data-node-id="n2"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        container.querySelector<SVGGElement>('g[data-node-id="n3"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        const neighborCard = container.querySelector('[data-testid="neighbor-links-card"]');
        expect(neighborCard).not.toBeNull();
        expect(neighborCard?.textContent).toContain('Te1/0/1');
        expect(neighborCard?.textContent).toContain('Te1/0/2');

        const bindLacpBtn = Array.from(neighborCard!.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Bind All as LACP'),
        );
        expect(bindLacpBtn).toBeDefined();
        bindLacpBtn!.click();
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const savedDoc = savedPayloads[0]!.document;
        expect(savedDoc.links).toHaveLength(2);
        expect(savedDoc.links[0]!.target.terms).toHaveLength(1);
        expect(savedDoc.links[0]!.target.terms[0]!.portId).toBe(101);
        expect(savedDoc.links[1]!.target.terms.map((t) => t.portId)).toEqual([205, 206]);
        expect(savedDoc.links[1]!.bundleStyle).toBe('ring');

        unmount();
    });

    it('clears stale detected neighbor links immediately while switching to another link with a pending fetch', async () => {
        const doc = reactive(makeRichDocument());
        doc.nodes[0]!.deviceId = 1;
        doc.nodes[1]!.deviceId = 2;
        doc.nodes[2]!.deviceId = 3;

        const pending: { resolve?: (res: Response) => void } = {};
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string) => {
                if (url.includes('device_a=1') && url.includes('device_b=2')) {
                    return Promise.resolve(
                        new Response(
                            JSON.stringify({
                                neighbors: [
                                    {
                                        port_a_id: 101,
                                        port_a_name: 'Te0/0/1-Link1',
                                        port_a_alias: '',
                                        port_b_id: 201,
                                        port_b_name: 'Eth1/1',
                                        protocol: 'lldp',
                                        if_speed: 10_000_000_000,
                                        is_oper_up: true,
                                    },
                                ],
                            }),
                            { status: 200, headers: { 'Content-Type': 'application/json' } },
                        ),
                    );
                }
                return new Promise<Response>((resolve) => {
                    pending.resolve = resolve;
                });
            }),
        );

        const state = reactive({ link: doc.links[0]! });
        const container = document.createElement('div');
        document.body.appendChild(container);
        const app = createApp({
            render: () =>
                h(PropertyPanel, {
                    doc,
                    selectedNode: null,
                    selectedLink: state.link,
                    selectedAnnotation: null,
                    selectedViaIndex: null,
                    multiCount: 0,
                    pngEnabled: true,
                }),
        });
        app.mount(container);
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        await nextTick();

        expect(container.querySelector('[data-testid="neighbor-links-card"]')?.textContent).toContain('Te0/0/1-Link1');

        // Switch immediately to link 2 (n2 <-> n3) while its neighbor fetch is still pending
        state.link = doc.links[1]!;
        await nextTick();
        await nextTick();

        expect(container.querySelector('[data-testid="neighbor-links-card"]')).toBeNull();

        // Resolve link 2's fetch -> card reappears with link 2's port
        pending.resolve?.(
            new Response(
                JSON.stringify({
                    neighbors: [
                        {
                            port_a_id: 205,
                            port_a_name: 'Te1/0/5-Link2',
                            port_a_alias: '',
                            port_b_id: 305,
                            port_b_name: 'Eth2/5',
                            protocol: 'lldp',
                            if_speed: 10_000_000_000,
                            is_oper_up: true,
                        },
                    ],
                }),
                { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
        );
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();
        expect(container.querySelector('[data-testid="neighbor-links-card"]')?.textContent).toContain('Te1/0/5-Link2');

        app.unmount();
        container.remove();
    });

    it('aligns, distributes, and bulk-edits connected links in 1 undoable step after Ctrl+A', async () => {
        const doc = makeRichDocument();
        doc.settings.snapToGrid = false;
        doc.nodes[0]!.x = 100;
        doc.nodes[0]!.y = 100;
        doc.nodes[1]!.x = 220;
        doc.nodes[1]!.y = 180;
        doc.nodes[2]!.x = 500;
        doc.nodes[2]!.y = 260;
        doc.annotations = [];

        const { container, savedPayloads, unmount } = await mountEditor(doc);

        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('3 Nodes Selected');

        // Align Top -> all 3 nodes align to y = 100
        const alignTopBtn = container.querySelector<HTMLButtonElement>('button[data-align="top"]');
        expect(alignTopBtn).not.toBeNull();
        alignTopBtn!.click();
        await nextTick();

        // Distribute Horizontal -> x becomes [100, 300, 500]
        const distHBtn = container.querySelector<HTMLButtonElement>('button[data-distribute="horizontal"]');
        expect(distHBtn).not.toBeNull();
        distHBtn!.click();
        await nextTick();

        // Bulk Edit Connected Links card updates BOTH l1 & l2 with width=8 and bundleStyle='ring' in 1 undoable action
        const bulkCard = container.querySelector('[data-testid="connected-links-bulk-card"]');
        expect(bulkCard).not.toBeNull();
        const widthInput = bulkCard!.querySelector<HTMLInputElement>('#wm-bl-width')!;
        const bundleSelect = bulkCard!.querySelector<HTMLSelectElement>('#wm-bl-bundle')!;
        widthInput.value = '8';
        widthInput.dispatchEvent(new Event('input'));
        bundleSelect.value = 'ring';
        bundleSelect.dispatchEvent(new Event('change'));
        await nextTick();

        const applyBtn = bulkCard!.querySelector<HTMLButtonElement>('[data-testid="bulk-links-apply"]')!;
        applyBtn.click();
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const savedDoc = savedPayloads[0]!.document;
        expect(savedDoc.nodes.map((n) => n.y)).toEqual([100, 100, 100]);
        expect(savedDoc.nodes.map((n) => n.x)).toEqual([100, 300, 500]);
        expect(savedDoc.links[0]).toMatchObject({ width: 8, bundleStyle: 'ring' });
        expect(savedDoc.links[1]).toMatchObject({ width: 8, bundleStyle: 'ring' });

        // Single Ctrl+Z reverts BOTH links' bulk edit atomically
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
        await nextTick();
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(savedPayloads[1]!.document.links[0]).toMatchObject({ width: 5, bundleStyle: 'none' });
        expect(savedPayloads[1]!.document.links[1]).toMatchObject({ width: 5, bundleStyle: 'none' });

        unmount();
    });

    it('supports Shift+Click multi-link bulk editing, atomic multi-link Delete, and Undo restore', async () => {
        const doc = makeRichDocument();
        doc.links[0]!.width = 5;
        doc.links[1]!.width = 9;
        const { container, savedPayloads, unmount } = await mountEditor(doc);

        const l1Poly = container.querySelector<SVGPolygonElement>('g[data-link-id="l1"] polygon')!;
        const l2Poly = container.querySelector<SVGPolygonElement>('g[data-link-id="l2"] polygon')!;
        // Simulate real browser mousedown -> mouseup -> click sequence so bubbling mousedown cannot wipe selection
        l1Poly.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
        l1Poly.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
        l1Poly.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await nextTick();
        l2Poly.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true }));
        l2Poly.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, shiftKey: true }));
        l2Poly.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
        await nextTick();

        expect(container.querySelector('.wm-panel-title')?.textContent?.trim()).toBe('2 Links Selected');

        const bwSelect = container.querySelector<HTMLSelectElement>('#wm-bl-bwlabel')!;
        bwSelect.value = 'percent';
        bwSelect.dispatchEvent(new Event('change'));
        await nextTick();

        container.querySelector<HTMLButtonElement>('[data-testid="bulk-links-apply"]')!.click();
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(savedPayloads[0]!.document.links[0]).toMatchObject({ width: 5, bwLabel: 'percent' });
        expect(savedPayloads[0]!.document.links[1]).toMatchObject({ width: 9, bwLabel: 'percent' });

        // Delete removes BOTH selected links in 1 undoable step
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
        await nextTick();
        expect(container.querySelectorAll('g[data-link-id]').length).toBe(0);

        // Ctrl+Z restores both links cleanly
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelectorAll('g[data-link-id]').length).toBe(2);

        unmount();
    });

    it('duplicates selected nodes and internal links with shifted VIA on Ctrl+D / Ctrl+C+V without hijacking input clipboard', async () => {
        const doc = makeRichDocument();
        const { container, savedPayloads, unmount } = await mountEditor(doc);

        // Select n1 + n2 only (n3 unselected -> l1 is internal, l2 is partial)
        container.querySelector<SVGGElement>('g[data-node-id="n1"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }),
        );
        container.querySelector<SVGGElement>('g[data-node-id="n2"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, shiftKey: true, clientX: 400, clientY: 100 }),
        );
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await nextTick();

        // Ctrl+D inside an <input> must NOT duplicate canvas nodes
        const mapNameInput = container.querySelector<HTMLInputElement>('input[aria-label="Map name"]')!;
        mapNameInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelectorAll('g[data-node-id]').length).toBe(3);

        // Ctrl+D on window duplicates n1, n2, and internal link l1 (shifting VIA by +20,+20) but NOT l2
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true, bubbles: true }));
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        const savedDoc = savedPayloads[0]!.document;
        expect(savedDoc.nodes.map((n) => n.id)).toEqual(['n1', 'n2', 'n3', 'n1_copy', 'n2_copy']);
        expect(savedDoc.links.map((l) => l.id)).toEqual(['l1', 'l2', 'l1_copy']);
        const copiedLink = savedDoc.links.find((l) => l.id === 'l1_copy')!;
        expect(copiedLink.a.nodeId).toBe('n1_copy');
        expect(copiedLink.b.nodeId).toBe('n2_copy');
        expect(copiedLink.via).toEqual([
            { x: 260, y: 120 },
            { x: 260, y: 220 },
        ]);

        // Ctrl+C + Ctrl+V cascades clean _copy2 IDs
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }));
        await nextTick();
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(savedPayloads[1]!.document.nodes.map((n) => n.id)).toContain('n1_copy2');
        expect(savedPayloads[1]!.document.links.map((l) => l.id)).toContain('l1_copy2');

        unmount();
    });

    it('renders Export JSON and Duplicate actions in Editor toolbar and posts JSON backups in dual-tab ImportModal', async () => {
        const duplicateCalls: string[] = [];
        const { container, unmount } = await mountEditor(makeRichDocument());

        const exportLink = container.querySelector<HTMLAnchorElement>('a[href="/weathermap/api/maps/1/export"]');
        expect(exportLink).not.toBeNull();
        expect(exportLink?.textContent).toContain('Export JSON');

        const dupBtn = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Duplicate',
        );
        expect(dupBtn).toBeDefined();

        // Intercept POST /duplicate and prevent real jsdom navigation error
        const assignSpy = vi.fn();
        vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
            if (typeof url === 'string' && url.endsWith('/duplicate') && init?.method === 'POST') {
                duplicateCalls.push(url);
                return new Response(JSON.stringify({ map: { id: 99 }, editUrl: '/weathermap/maps/99/edit' }), {
                    status: 201,
                    headers: { 'Content-Type': 'application/json' },
                });
            }
            if (typeof url === 'string' && url.endsWith('/import-json') && init?.method === 'POST') {
                return new Response(
                    JSON.stringify({
                        map: { id: 55, name: 'Backup East', slug: 'backup-east', editUrl: '/weathermap/maps/55/edit' },
                        summary: { nodesImported: 4, linksImported: 3, annotationsImported: 1, scalesImported: 1 },
                        warnings: ['Node n-missing icon asset #999 not found on this server; fell back to built-in router icon.'],
                    }),
                    { status: 201, headers: { 'Content-Type': 'application/json' } },
                );
            }
            return new Response('{}', { status: 200 });
        }));
        Object.defineProperty(window, 'location', {
            configurable: true,
            value: { ...window.location, assign: assignSpy },
        });

        dupBtn!.click();
        await new Promise((r) => setTimeout(r, 0));
        expect(duplicateCalls).toEqual(['/weathermap/api/maps/1/duplicate']);
        expect(assignSpy).toHaveBeenCalledWith('/weathermap/maps/99/edit');
        unmount();

        // Mount ImportModal in dual-tab mode and submit a JSON backup
        const modalHost = document.createElement('div');
        document.body.appendChild(modalHost);
        const modalApp = createApp({
            render: () => h(ImportModal, { open: true }),
        });
        modalApp.mount(modalHost);
        await nextTick();

        const jsonTab = modalHost.querySelector<HTMLButtonElement>('[data-testid="import-tab-json"]');
        expect(jsonTab).not.toBeNull();
        jsonTab!.click();
        await nextTick();

        const textarea = modalHost.querySelector<HTMLTextAreaElement>('#wm-imp-text')!;
        textarea.value = '{"format":"weathermap-v2-export","document":{}}';
        textarea.dispatchEvent(new Event('input'));
        await nextTick();

        const submitBtn = Array.from(modalHost.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Import'),
        )!;
        submitBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();

        expect(modalHost.textContent).toContain('Backup East');
        expect(modalHost.textContent).toContain('4 nodes, 3 links');
        expect(modalHost.textContent).toContain('icon asset #999 not found');
        expect(modalHost.querySelector<HTMLAnchorElement>('a[href="/weathermap/maps/55/edit"]')).not.toBeNull();

        modalApp.unmount();
        modalHost.remove();
    });

    it('blocks canvas keyboard shortcuts while a modal is open and clears stale ImportModal file state on tab switch or reopen', async () => {
        const { container, unmount } = await mountEditor(makeRichDocument());

        // Select all 3 nodes on canvas, then open the Import modal
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelectorAll('g[data-node-id]').length).toBe(3);

        const importBtn = Array.from(container.querySelectorAll('button')).find(
            (b) => b.textContent?.trim() === 'Import',
        )!;
        importBtn.click();
        await nextTick();

        // Pressing Delete or Ctrl+C while ImportModal is open must NOT delete nodes or trigger canvas copy toast
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', ctrlKey: true, bubbles: true }));
        await nextTick();
        expect(container.querySelectorAll('g[data-node-id]').length).toBe(3);
        expect(container.textContent).not.toContain('Copied ');
        unmount();

        // ImportModal clears stale selectedFile when switching tabs and resets state on close/reopen
        const submittedEntries: Array<{ url: string; hasFile: boolean; content: FormDataEntryValue | null }> = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init?: RequestInit) => {
                const fd = init?.body as FormData;
                submittedEntries.push({
                    url: String(url),
                    hasFile: fd.has('file'),
                    content: fd.get('content'),
                });
                return new Response(
                    JSON.stringify({
                        map: { id: 77, name: 'Clean Import', slug: 'clean-import', editUrl: '/weathermap/maps/77/edit' },
                        summary: { nodesImported: 1, linksImported: 0, annotationsImported: 0, scalesImported: 1 },
                        warnings: [],
                    }),
                    { status: 201, headers: { 'Content-Type': 'application/json' } },
                );
            }),
        );

        const state = reactive({ open: true });
        const modalHost = document.createElement('div');
        document.body.appendChild(modalHost);
        const modalApp = createApp({
            render: () => h(ImportModal, { open: state.open, onClose: () => (state.open = false) }),
        });
        modalApp.mount(modalHost);
        await nextTick();

        // Simulate picking a .conf file, then switching to Backup .json tab and pasting JSON content
        const fileInput = modalHost.querySelector<HTMLInputElement>('#wm-imp-file')!;
        const fakeFile = new File(['WIDTH 1000'], 'legacy.conf', { type: 'text/plain' });
        Object.defineProperty(fileInput, 'files', { configurable: true, value: [fakeFile] });
        fileInput.dispatchEvent(new Event('change'));
        await nextTick();

        modalHost.querySelector<HTMLButtonElement>('[data-testid="import-tab-json"]')!.click();
        await nextTick();

        const textarea = modalHost.querySelector<HTMLTextAreaElement>('#wm-imp-text')!;
        textarea.value = '{"canvas":{"width":1000,"height":640},"nodes":[],"links":[]}';
        textarea.dispatchEvent(new Event('input'));
        await nextTick();

        const submitBtn = Array.from(modalHost.querySelectorAll('button')).find((b) =>
            b.textContent?.includes('Import JSON'),
        )!;
        submitBtn.click();
        await new Promise((r) => setTimeout(r, 0));
        await nextTick();

        expect(submittedEntries).toHaveLength(1);
        expect(submittedEntries[0]!.url).toBe('/weathermap/api/maps/import-json');
        expect(submittedEntries[0]!.hasFile).toBe(false);
        expect(String(submittedEntries[0]!.content)).toContain('"width":1000');

        // Close & reopen modal -> must reset back to Classic .conf tab with cleared rawContent
        state.open = false;
        await nextTick();
        state.open = true;
        await nextTick();
        expect(modalHost.querySelector<HTMLButtonElement>('[data-testid="import-tab-conf"]')?.classList.contains('wm-btn-active')).toBe(true);
        expect(modalHost.querySelector<HTMLTextAreaElement>('#wm-imp-text')?.value).toBe('');

        modalApp.unmount();
        modalHost.remove();
    });

    it('provides Submap Drill-Down pickers on nodes and annotations with synthetic fallback for unavailable map IDs', async () => {
        const doc = makeRichDocument();
        doc.nodes[1]!.infoUrl = '/weathermap/maps/999';
        const { container, savedPayloads, unmount } = await mountEditor(doc);

        // Select n1 -> #wm-n-submap excludes current map #1, lists POP Surabaya (#2)
        container.querySelector<SVGGElement>('g[data-node-id="n1"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 100, clientY: 100 }),
        );
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await nextTick();

        const nodeSubmap = container.querySelector<HTMLSelectElement>('#wm-n-submap');
        expect(nodeSubmap).not.toBeNull();
        const optionVals = Array.from(nodeSubmap!.options).map((o) => o.value);
        expect(optionVals).toContain('2');
        expect(optionVals).not.toContain('1');

        nodeSubmap!.value = '2';
        nodeSubmap!.dispatchEvent(new Event('change'));
        await nextTick();
        expect(container.querySelector<HTMLInputElement>('#wm-n-url')?.value).toBe('/weathermap/maps/2');

        // Select n2 (infoUrl = '/weathermap/maps/999') -> synthetic fallback option keeps value visible
        container.querySelector<SVGGElement>('g[data-node-id="n2"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 400, clientY: 100 }),
        );
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await nextTick();
        const n2Submap = container.querySelector<HTMLSelectElement>('#wm-n-submap')!;
        expect(n2Submap.value).toBe('999');
        expect(n2Submap.selectedOptions[0]?.textContent).toContain('#999');

        // Select annotation a1 -> #wm-a-submap sets infoUrl = '/weathermap/maps/3'
        container.querySelector<SVGGElement>('g[data-annotation-id="a1"]')!.dispatchEvent(
            new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 120, clientY: 240 }),
        );
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        await nextTick();
        const annSubmap = container.querySelector<HTMLSelectElement>('#wm-a-submap');
        expect(annSubmap).not.toBeNull();
        annSubmap!.value = '3';
        annSubmap!.dispatchEvent(new Event('change'));
        await nextTick();

        const saveBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')!;
        saveBtn.click();
        await new Promise((r) => setTimeout(r, 0));

        expect(savedPayloads[0]!.document.nodes[0]!.infoUrl).toBe('/weathermap/maps/2');
        expect(savedPayloads[0]!.document.annotations[0]!.infoUrl).toBe('/weathermap/maps/3');

        unmount();
    });
});
