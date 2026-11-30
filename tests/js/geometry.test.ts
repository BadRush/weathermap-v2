import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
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
    effectiveNodeDimensions,
    findNearestSegmentIndex,
    nodeLabelPillDimensions,
    placeLabelOnCenterline,
    resolveEndpointOffset,
    resolveParallelLabelFractions,
    resolveScaleColor,
    selectItemsInMarquee,
    shouldRenderNodeLabelPill,
    snapOrthogonal,
} from '../../resources/js/shared/geometry';
import type { AnnotationDef, LinkDef, NodeDef, ScaleDef } from '../../resources/js/shared/types';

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
});
