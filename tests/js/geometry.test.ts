import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    alignSelection,
    applyBulkLinkPatch,
    applyGroupTranslation,
    approxNodeLabelWidth,
    buildArrowPolygon,
    buildBundleMarker,
    buildLinkPaths,
    buildOrthogonalRoute,
    captureGroupDragSnapshot,
    clampLabelFractionOutsideNodes,
    classicDefaultScale,
    cloneParallelRoutedLink,
    computeGroupMoveDelta,
    contrastText,
    copySelection,
    distributeSelection,
    effectiveNodeDimensions,
    findNearestSegmentIndex,
    nodeLabelPillDimensions,
    pasteSelection,
    placeLabelOnCenterline,
    resolveEndpointOffset,
    resolveParallelLabelFractions,
    resolveScaleColor,
    selectItemsInMarquee,
    shouldRenderNodeLabelPill,
    snapOrthogonal,
} from '../../resources/js/shared/geometry';
import { layoutAnnotation } from '../../resources/js/shared/layout';
import type { AnnotationDef, LinkDef, MapDocument, NodeDef, ScaleDef } from '../../resources/js/shared/types';

interface FixtureData {
    endpointOffsets: Array<{
        node: Partial<NodeDef> & Pick<NodeDef, 'x' | 'y' | 'iconWidth' | 'iconHeight'>;
        offset: string;
        expected: { x: number; y: number };
    }>;
    links: Array<{
        name: string;
        nodeA: NodeDef;
        nodeB: NodeDef;
        link: LinkDef;
        parallelIndex: number;
        parallelCount: number;
        expected: {
            centerlineCount: number;
            outTip: { x: number; y: number };
            inTip?: { x: number; y: number };
            outLabelPos?: { x: number; y: number };
            inLabelPos?: { x: number; y: number };
            outPolygonCount?: number;
            miterCorners?: Array<{ x: number; y: number }>;
            maxCoordX?: number;
        };
    }>;
    scales: Array<{ percent: number; expected: string }>;
}

const fixtures: FixtureData = JSON.parse(
    readFileSync(resolve(__dirname, '../fixtures/geometry/cases.json'), 'utf8'),
);

describe('TypeScript geometry parity with PHP engine', () => {
    it('resolves endpoint compass and xy offsets identically', () => {
        for (const item of fixtures.endpointOffsets) {
            const pt = resolveEndpointOffset(item.node, item.offset);
            expect(pt.x).toBeCloseTo(item.expected.x, 2);
            expect(pt.y).toBeCloseTo(item.expected.y, 2);
        }
    });

    it('builds link paths, splines, parallel offsets, and arrow polygons identically', () => {
        for (const item of fixtures.links) {
            const paths = buildLinkPaths(item.link, item.nodeA, item.nodeB, item.parallelIndex, item.parallelCount);
            const outPoly = buildArrowPolygon(paths.outSpine, item.link.width, item.link.arrowStyle);
            const inPoly = buildArrowPolygon(paths.inSpine, item.link.width, item.link.arrowStyle);

            expect(paths.centerline).toHaveLength(item.expected.centerlineCount);

            const outTip = paths.outSpine[paths.outSpine.length - 1]!;
            expect(outTip.x).toBeCloseTo(item.expected.outTip.x, 1);
            expect(outTip.y).toBeCloseTo(item.expected.outTip.y, 1);

            if (item.expected.inTip) {
                const inTip = paths.inSpine[paths.inSpine.length - 1]!;
                expect(inTip.x).toBeCloseTo(item.expected.inTip.x, 1);
                expect(inTip.y).toBeCloseTo(item.expected.inTip.y, 1);
            }

            if (item.expected.outLabelPos) {
                const lbl = placeLabelOnCenterline(paths.centerline, item.link.outLabelPos);
                expect(lbl.x).toBeCloseTo(item.expected.outLabelPos.x, 1);
                expect(lbl.y).toBeCloseTo(item.expected.outLabelPos.y, 1);
            }

            if (item.expected.inLabelPos) {
                const lbl = placeLabelOnCenterline(paths.centerline, item.link.inLabelPos);
                expect(lbl.x).toBeCloseTo(item.expected.inLabelPos.x, 1);
                expect(lbl.y).toBeCloseTo(item.expected.inLabelPos.y, 1);
            }

            if (item.expected.outPolygonCount) {
                expect(outPoly).toHaveLength(item.expected.outPolygonCount);
            }

            if (item.expected.miterCorners) {
                for (const corner of item.expected.miterCorners) {
                    const matched = outPoly.some(
                        (pt) => Math.abs(pt.x - corner.x) < 0.05 && Math.abs(pt.y - corner.y) < 0.05,
                    );
                    expect(matched, `Missing miter corner (${corner.x}, ${corner.y}) in ${item.name}`).toBe(true);
                }
            }

            if (item.expected.maxCoordX !== undefined) {
                for (const pt of outPoly) {
                    expect(pt.x).toBeLessThanOrEqual(item.expected.maxCoordX);
                }
            }

            expect(outPoly.length).toBeGreaterThanOrEqual(7);
            expect(inPoly.length).toBeGreaterThanOrEqual(7);
        }
    });

    it('supports segment-aware VIA insertion, orthogonal snap, and L/Z route builders', () => {
        const pts = [
            { x: 100, y: 100 },
            { x: 300, y: 100 },
            { x: 300, y: 300 },
            { x: 500, y: 300 },
        ];
        // Clicking near first horizontal segment inserts at index 0 (before first VIA)
        expect(findNearestSegmentIndex(pts, { x: 180, y: 105 })).toBe(0);
        // Clicking near middle vertical segment inserts at index 1
        expect(findNearestSegmentIndex(pts, { x: 295, y: 210 })).toBe(1);
        // Clicking near final horizontal segment inserts at index 2
        expect(findNearestSegmentIndex(pts, { x: 420, y: 296 })).toBe(2);

        // Soft orthogonal snap pulls within threshold & emits guides
        const snapped = snapOrthogonal({ x: 306, y: 195 }, [{ x: 300, y: 100 }, { x: 500, y: 200 }], 14);
        expect(snapped.point).toEqual({ x: 300, y: 200 });
        expect(snapped.guides).toHaveLength(2);

        // Forced axis snap (Shift held)
        const forced = snapOrthogonal({ x: 350, y: 130 }, [], 14, { x: 100, y: 100 });
        expect(forced.point).toEqual({ x: 350, y: 100 });

        // Auto L & Z orthogonal route builders
        expect(buildOrthogonalRoute({ x: 100, y: 100 }, { x: 500, y: 300 }, 'L-h')).toEqual([{ x: 500, y: 100 }]);
        expect(buildOrthogonalRoute({ x: 100, y: 100 }, { x: 500, y: 300 }, 'Z-h')).toEqual([
            { x: 300, y: 100 },
            { x: 300, y: 300 },
        ]);
    });

    it('resolves classic scale colors and gradient interpolation identically', () => {
        const classic = classicDefaultScale();
        for (const item of fixtures.scales) {
            expect(resolveScaleColor(classic, item.percent)).toBe(item.expected);
        }

        const grad: ScaleDef = {
            name: 'GRAD',
            stops: [{ min: 0, max: 100, rgb1: [0, 0, 0], rgb2: [100, 200, 50], label: null }],
        };
        expect(resolveScaleColor(grad, 50)).toBe('#326419');
        expect(contrastText('#ffffff')).toBe('#0f172a');
        expect(contrastText('#0f172a')).toBe('#f8fafc');
    });

    it('translates selected nodes, both-endpoint link VIAs, and annotations with one shared snapped delta', () => {
        const nodes = [
            { id: 'n1', x: 105, y: 113 },
            { id: 'n2', x: 305, y: 113 },
            { id: 'n3', x: 500, y: 300 },
        ] as NodeDef[];
        const links = [
            {
                id: 'l-both',
                a: { nodeId: 'n1', offset: 'C' },
                b: { nodeId: 'n2', offset: 'C' },
                via: [
                    { x: 205, y: 113 },
                    { x: 205, y: 213 },
                ],
            },
            {
                id: 'l-partial',
                a: { nodeId: 'n2', offset: 'C' },
                b: { nodeId: 'n3', offset: 'C' },
                via: [{ x: 400, y: 200 }],
            },
        ] as LinkDef[];
        const annotations = [
            { id: 'a1', x: 150, y: 60 },
            { id: 'a2', x: 600, y: 400 },
        ] as AnnotationDef[];

        const snapshot = captureGroupDragSnapshot(nodes, links, annotations, ['n1', 'n2'], ['a1'], { x: 105, y: 113 });
        expect(Object.keys(snapshot.linkVias)).toEqual(['l-both']);

        const delta = computeGroupMoveDelta(snapshot.anchorInitial, 33, 24, true, 20);
        expect(delta).toEqual({ x: 35, y: 27 });

        const unsnappedDelta = computeGroupMoveDelta(snapshot.anchorInitial, 33.4, 24.6, false, 20);
        expect(unsnappedDelta).toEqual({ x: 33, y: 25 });

        applyGroupTranslation(nodes, links, annotations, snapshot, delta);

        expect(nodes[0]).toMatchObject({ x: 140, y: 140 });
        expect(nodes[1]).toMatchObject({ x: 340, y: 140 });
        expect(nodes[2]).toMatchObject({ x: 500, y: 300 });
        expect(links[0]!.via).toEqual([
            { x: 240, y: 140 },
            { x: 240, y: 240 },
        ]);
        // Exact 90-degree orthogonal alignment preserved relative to endpoints
        expect(links[0]!.via[0]!.y - nodes[0]!.y).toBe(0);
        // Partial link's VIA remains untouched
        expect(links[1]!.via).toEqual([{ x: 400, y: 200 }]);
        // Selected annotation moves identically; unselected stays put
        expect(annotations[0]).toMatchObject({ x: 185, y: 87 });
        expect(annotations[1]).toMatchObject({ x: 600, y: 400 });
    });

    it('selects both nodes and annotations inside marquee bounds', () => {
        const nodes = [
            { id: 'n1', x: 100, y: 100 },
            { id: 'n2', x: 500, y: 500 },
        ] as NodeDef[];
        const annotations = [
            { id: 'a1', x: 120, y: 140 },
            { id: 'a2', x: 480, y: 480 },
        ] as AnnotationDef[];

        expect(selectItemsInMarquee(nodes, annotations, { minX: 50, maxX: 250, minY: 50, maxY: 250 })).toEqual({
            nodeIds: ['n1'],
            annotationIds: ['a1'],
        });
    });

    it('mirrors node autoWidth, label pill rules, parallel stagger, LACP markers, and 90-degree orthogonal parallel VIA cloning', () => {
        expect(
            effectiveNodeDimensions({
                iconType: 'shape:box',
                iconWidth: 64,
                iconHeight: 36,
                label: 'RTR-CORE-JAKARTA-01',
                labelFontSize: 11,
                labelOffset: 'C',
                autoWidth: true,
            }),
        ).toEqual({ width: 154, height: 36 });

        expect(
            shouldRenderNodeLabelPill({
                iconType: 'builtin',
                label: 'RTR-1',
                labelOffset: 'S',
                labelBgColor: '#0f172a',
            }),
        ).toBe(true);
        expect(
            shouldRenderNodeLabelPill({
                iconType: 'shape:box',
                label: 'RTR-1',
                labelOffset: 'C',
                labelBgColor: '#0f172a',
            }),
        ).toBe(false);

        expect(resolveParallelLabelFractions(0.75, 0.25, 0, 2)).toEqual({ inLabelPos: 0.78, outLabelPos: 0.22 });
        expect(resolveParallelLabelFractions(0.75, 0.25, 1, 2)).toEqual({ inLabelPos: 0.69, outLabelPos: 0.31 });
        expect(nodeLabelPillDimensions('FW-CLUSTER-DMZ', 11).width).toBeGreaterThanOrEqual(
            approxNodeLabelWidth('FW-CLUSTER-DMZ', 11, true) + 20,
        );

        const wideA = {
            id: 'wa',
            label: 'RTR-CORE-JAKARTA-DC1-01',
            x: 190,
            y: 130,
            iconType: 'shape:box',
            iconWidth: 84,
            iconHeight: 38,
            labelOffset: 'C',
            labelFontSize: 11,
            autoWidth: true,
        } as NodeDef;
        const peerB = {
            id: 'pb',
            label: 'RTR-EDGE',
            x: 560,
            y: 130,
            iconType: 'builtin',
            iconWidth: 52,
            iconHeight: 52,
            labelOffset: 'S',
            labelFontSize: 11,
            autoWidth: true,
        } as NodeDef;
        const wideLine = [
            { x: 190, y: 113 },
            { x: 560, y: 113 },
        ];
        const safeFrac = clampLabelFractionOutsideNodes(wideLine, 0.22, wideA, peerB, 0.5);
        const safePt = placeLabelOnCenterline(wideLine, safeFrac);
        expect(safePt.x).toBeGreaterThan(190 + effectiveNodeDimensions(wideA).width / 2 + 16);

        const ringMarker = buildBundleMarker(
            {
                bundleStyle: 'ring',
                bundleMembers: null,
                splitPos: 0.5,
                width: 6,
                arrowStyle: 'classic',
                target: { terms: [{ source: 'port', portId: 1 } as never, { source: 'port', portId: 2 } as never] },
            },
            [
                { x: 100, y: 200 },
                { x: 500, y: 200 },
            ],
            [
                { x: 100, y: 200 },
                { x: 300, y: 200 },
            ],
            [
                { x: 500, y: 200 },
                { x: 300, y: 200 },
            ],
        );
        expect(ringMarker?.ringPolygon).toHaveLength(24);
        expect(ringMarker?.memberText).toBe('×2');

        // Short-spine double seam safety
        const shortDouble = buildBundleMarker(
            {
                bundleStyle: 'double',
                bundleMembers: null,
                splitPos: 0.5,
                width: 6,
                arrowStyle: 'classic',
                target: { terms: [] },
            },
            [
                { x: 100, y: 200 },
                { x: 120, y: 200 },
            ],
            [
                { x: 100, y: 200 },
                { x: 110, y: 200 },
            ],
            [
                { x: 120, y: 200 },
                { x: 110, y: 200 },
            ],
        );
        expect(shortDouble?.seams).toEqual([]);

        // Cloning an L-Bend link preserves 100% 90-degree orthogonality on EVERY segment from node face to node face
        const nodeA = {
            id: 'a',
            label: 'Core-A',
            x: 100,
            y: 100,
            iconType: 'shape:box',
            iconWidth: 84,
            iconHeight: 44,
            labelOffset: 'C',
            labelFontSize: 11,
            autoWidth: true,
        } as NodeDef;
        const nodeB = {
            id: 'b',
            label: 'Core-B',
            x: 400,
            y: 300,
            iconType: 'shape:box',
            iconWidth: 84,
            iconHeight: 44,
            labelOffset: 'C',
            labelFontSize: 11,
            autoWidth: true,
        } as NodeDef;
        const lBend: LinkDef = {
            id: 'l-orig',
            a: { nodeId: 'a', offset: 'C' },
            b: { nodeId: 'b', offset: 'C' },
            via: [{ x: 400, y: 100 }],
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
        };

        const cloned = cloneParallelRoutedLink(lBend, nodeA, nodeB, 1, 'l-clone');
        const resolvedPts = [
            resolveEndpointOffset(nodeA, cloned.a.offset),
            ...cloned.via,
            resolveEndpointOffset(nodeB, cloned.b.offset),
        ];
        expect(resolvedPts.length).toBeGreaterThanOrEqual(3);
        // Every segment must be strictly horizontal (dy == 0) or vertical (dx == 0) and distinct from original y=100 / x=400!
        for (let i = 1; i < resolvedPts.length; i++) {
            const p1 = resolvedPts[i - 1]!;
            const p2 = resolvedPts[i]!;
            const isOrtho = Math.abs(p1.x - p2.x) < 1e-3 || Math.abs(p1.y - p2.y) < 1e-3;
            expect(isOrtho, `Segment ${i - 1}->${i} (${p1.x},${p1.y})->(${p2.x},${p2.y}) must be 90° orthogonal`).toBe(true);
        }
        expect(cloned.via[0]!.y).not.toBe(100);
    });

    it('aligns visual edges and centers across mixed autoWidth boxes, icon nodes, and top-left annotations without negative coords', () => {
        const makeMixed = () => {
            const boxNode = {
                id: 'n-box',
                label: 'RTR-CORE-JAKARTA-01',
                x: 120,
                y: 100,
                iconType: 'shape:box',
                iconWidth: 64,
                iconHeight: 36,
                labelOffset: 'C',
                labelFontSize: 11,
                autoWidth: true,
            } as NodeDef; // effectiveWidth = 154 -> left = 43, right = 197, top = 82, bottom = 118

            const iconNode = {
                id: 'n-icon',
                label: 'SW-1',
                x: 340,
                y: 220,
                iconType: 'builtin',
                iconWidth: 48,
                iconHeight: 48,
                labelOffset: 'S',
                labelFontSize: 11,
                autoWidth: true,
            } as NodeDef; // width = 48 -> left = 316, right = 364, top = 196, bottom = 244

            const ann: AnnotationDef = {
                id: 'a1',
                text: 'DC-1 Rack',
                x: 200,
                y: 160,
                style: 'card',
                align: 'left',
                fontSize: 12,
                textColor: '#f1f5f9',
                bgColor: '#1e293b',
                borderColor: '#475569',
                iconAssetId: null,
                iconPosition: 'left',
                iconSize: 18,
                infoUrl: null,
                zOrder: 500,
            };
            const annLayout = layoutAnnotation({
                lines: ['DC-1 Rack'],
                style: ann.style,
                align: ann.align,
                fontSize: ann.fontSize,
                hasIcon: false,
                iconPosition: ann.iconPosition,
                iconSize: ann.iconSize,
            });
            return { nodes: [boxNode, iconNode], annotations: [ann], annLayout };
        };

        // Align Left
        {
            const { nodes, annotations } = makeMixed();
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'left', false, 20, { width: 1200, height: 800 })).toBe(true);
            const leftBox = nodes[0]!.x - effectiveNodeDimensions(nodes[0]!).width / 2;
            const leftIcon = nodes[1]!.x - effectiveNodeDimensions(nodes[1]!).width / 2;
            const leftAnn = annotations[0]!.x;
            expect(leftBox).toBe(43);
            expect(leftIcon).toBe(43);
            expect(leftAnn).toBe(43);
        }

        // Align Right
        {
            const { nodes, annotations, annLayout } = makeMixed();
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'right', false, 20, { width: 1200, height: 800 })).toBe(true);
            expect(nodes[0]!.x + effectiveNodeDimensions(nodes[0]!).width / 2).toBe(364);
            expect(nodes[1]!.x + effectiveNodeDimensions(nodes[1]!).width / 2).toBe(364);
            expect(annotations[0]!.x + annLayout.boxW).toBe(364);
        }

        // Align Center X
        {
            const { nodes, annotations, annLayout } = makeMixed();
            const expectedAvg = (120 + 340 + (200 + annLayout.boxW / 2)) / 3;
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'center-x', false, 20)).toBe(true);
            expect(nodes[0]!.x).toBe(Math.round(expectedAvg));
            expect(nodes[1]!.x).toBe(Math.round(expectedAvg));
            expect(annotations[0]!.x).toBe(Math.round(expectedAvg - annLayout.boxW / 2));
        }

        // Align Top & Bottom & Middle Y
        {
            const { nodes, annotations } = makeMixed();
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'top', false, 20)).toBe(true);
            expect(nodes[0]!.y - 18).toBe(82);
            expect(nodes[1]!.y - 24).toBe(82);
            expect(annotations[0]!.y).toBe(82);
        }
        {
            const { nodes, annotations, annLayout } = makeMixed();
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'bottom', false, 20)).toBe(true);
            expect(nodes[0]!.y + 18).toBe(244);
            expect(nodes[1]!.y + 24).toBe(244);
            expect(annotations[0]!.y + annLayout.boxH).toBe(244);
        }
        {
            const { nodes, annotations, annLayout } = makeMixed();
            const expectedMid = (100 + 220 + (160 + annLayout.boxH / 2)) / 3;
            expect(alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'middle-y', false, 20)).toBe(true);
            expect(nodes[0]!.y).toBe(Math.round(expectedMid));
            expect(nodes[1]!.y).toBe(Math.round(expectedMid));
            expect(annotations[0]!.y).toBe(Math.round(expectedMid - annLayout.boxH / 2));
        }

        // Clamps non-negatively when leftmost item overflows left edge
        {
            const { nodes, annotations } = makeMixed();
            nodes[0]!.x = 10; // left = 10 - 77 = -67
            alignSelection(nodes, annotations, ['n-box', 'n-icon'], ['a1'], 'left', false, 20, { width: 1200, height: 800 });
            expect(nodes[0]!.x - effectiveNodeDimensions(nodes[0]!).width / 2).toBeGreaterThanOrEqual(0);
            expect(nodes[1]!.x - effectiveNodeDimensions(nodes[1]!).width / 2).toBeGreaterThanOrEqual(0);
            expect(annotations[0]!.x).toBeGreaterThanOrEqual(0);
        }
    });

    it('distributes 3+ items evenly along horizontal and vertical axes and ignores fewer than 3', () => {
        const nodes = [
            { id: 'n1', label: 'A', x: 100, y: 100, iconType: 'shape:box', iconWidth: 60, iconHeight: 36, autoWidth: false },
            { id: 'n2', label: 'B', x: 180, y: 140, iconType: 'shape:box', iconWidth: 60, iconHeight: 36, autoWidth: false },
            { id: 'n3', label: 'C', x: 500, y: 400, iconType: 'shape:box', iconWidth: 60, iconHeight: 36, autoWidth: false },
        ] as NodeDef[];

        expect(distributeSelection(nodes, [], ['n1', 'n2'], [], 'horizontal', false, 20)).toBe(false);
        expect(distributeSelection(nodes, [], ['n1', 'n2', 'n3'], [], 'horizontal', false, 20)).toBe(true);
        expect(nodes.map((n) => n.x)).toEqual([100, 300, 500]);

        expect(distributeSelection(nodes, [], ['n1', 'n2', 'n3'], [], 'vertical', false, 20)).toBe(true);
        expect(nodes.map((n) => n.y)).toEqual([100, 250, 400]);
    });

    it('copies and pastes nodes, annotations, and internal links with shifted VIA points and clean _copy IDs', () => {
        const doc = {
            schemaVersion: 1,
            canvas: { width: 1200, height: 800 },
            nodes: [
                { id: 'n1', label: 'R1', x: 100, y: 100 },
                { id: 'n2', label: 'R2', x: 300, y: 100 },
                { id: 'n3', label: 'R3', x: 500, y: 100 },
            ],
            annotations: [
                { id: 'a1', text: 'Site A', x: 120, y: 40 },
            ],
            links: [
                {
                    id: 'l-internal',
                    a: { nodeId: 'n1', offset: 'C' },
                    b: { nodeId: 'n2', offset: 'C' },
                    via: [{ x: 200, y: 180 }],
                    width: 6,
                },
                {
                    id: 'l-partial',
                    a: { nodeId: 'n2', offset: 'C' },
                    b: { nodeId: 'n3', offset: 'C' },
                    via: [{ x: 400, y: 180 }],
                    width: 6,
                },
            ],
            scales: [],
            legend: {},
            settings: {},
        } as unknown as MapDocument;

        expect(copySelection(doc, [], [])).toBeNull();

        const clip = copySelection(doc, ['n1', 'n2'], ['a1']);
        expect(clip).not.toBeNull();
        expect(clip!.links.map((l) => l.id)).toEqual(['l-internal']);

        const firstPaste = pasteSelection(doc, clip!, 40, 40);
        expect(firstPaste.nodeIds).toEqual(['n1_copy', 'n2_copy']);
        expect(firstPaste.annotationIds).toEqual(['a1_copy']);
        expect(firstPaste.linkIds).toEqual(['l-internal_copy']);

        const pastedLink = doc.links.find((l) => l.id === 'l-internal_copy')!;
        expect(pastedLink.a.nodeId).toBe('n1_copy');
        expect(pastedLink.b.nodeId).toBe('n2_copy');
        expect(pastedLink.via).toEqual([{ x: 240, y: 220 }]);
        expect(doc.links.some((l) => l.id.startsWith('l-partial_copy'))).toBe(false);

        // Copying the copy strips trailing _copy suffix cleanly -> _copy2 (NOT _copy_copy)
        const clip2 = copySelection(doc, firstPaste.nodeIds, firstPaste.annotationIds)!;
        const secondPaste = pasteSelection(doc, clip2, 40, 40);
        expect(secondPaste.nodeIds).toEqual(['n1_copy2', 'n2_copy2']);
        expect(secondPaste.annotationIds).toEqual(['a1_copy2']);
        expect(secondPaste.linkIds).toEqual(['l-internal_copy2']);
    });

    it('applies partial BulkLinkPatch updates without overwriting omitted fields or untargeted links', () => {
        const links = [
            {
                id: 'l1',
                width: 5,
                bwLabel: 'bits',
                viaStyle: 'angled',
                arrowStyle: 'classic',
                bundleStyle: 'none',
                outlineColor: '#0f172a',
                scaleName: 'DEFAULT',
            },
            {
                id: 'l2',
                width: 7,
                bwLabel: 'bits',
                viaStyle: 'curved',
                arrowStyle: 'compact',
                bundleStyle: 'none',
                outlineColor: '#0f172a',
                scaleName: 'DEFAULT',
            },
            {
                id: 'l3',
                width: 4,
                bwLabel: 'none',
                viaStyle: 'angled',
                arrowStyle: 'classic',
                bundleStyle: 'none',
                outlineColor: '#0f172a',
                scaleName: 'DEFAULT',
            },
        ] as LinkDef[];

        const updated = applyBulkLinkPatch(links, ['l1', 'l2'], { bwLabel: 'percent', bundleStyle: 'ring' });
        expect(updated).toBe(2);
        expect(links[0]).toMatchObject({ width: 5, bwLabel: 'percent', viaStyle: 'angled', bundleStyle: 'ring' });
        expect(links[1]).toMatchObject({ width: 7, bwLabel: 'percent', viaStyle: 'curved', bundleStyle: 'ring' });
        expect(links[2]).toMatchObject({ width: 4, bwLabel: 'none', bundleStyle: 'none' });
    });
});
