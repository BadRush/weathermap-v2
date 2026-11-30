import { createApp, h, nextTick, reactive } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EditorApp from '../../resources/js/editor/EditorApp.vue';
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
});
