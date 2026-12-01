import { layoutAnnotation } from './layout';
import type {
    AlignMode,
    AnnotationDef,
    BuiltinIconName,
    BulkLinkPatch,
    BundleStyle,
    ClipboardSelection,
    DistributeAxis,
    LinkDef,
    MapDocument,
    NodeDef,
    Point,
    ScaleDef,
    SceneBundleMarker,
} from './types';

export const BUILTIN_ICONS: ReadonlyArray<{ slug: BuiltinIconName; label: string }> = [
    { slug: 'router', label: 'Router' },
    { slug: 'switch-l2', label: 'Switch L2' },
    { slug: 'switch-l3', label: 'Switch L3' },
    { slug: 'firewall', label: 'Firewall' },
    { slug: 'server', label: 'Server' },
    { slug: 'cloud', label: 'Cloud / WAN' },
    { slug: 'wireless-ap', label: 'Wireless AP' },
    { slug: 'olt', label: 'OLT / Optical' },
];

export function approxNodeLabelWidth(text: string, fontSize: number, bold = true): number {
    if (!text) return 0;
    const factor = bold ? 0.64 : 0.6;
    return Math.max(8, Math.ceil(Array.from(text).length * fontSize * factor));
}

export function isIconNode(node: { iconType?: string }): boolean {
    return node.iconType === 'builtin' || node.iconType === 'asset' || node.iconType === 'device-os';
}

export function effectiveNodeDimensions(node: {
    iconWidth: number;
    iconHeight: number;
    iconType?: string;
    autoWidth?: boolean;
    label?: string;
    labelFontSize?: number;
    labelOffset?: string;
}): { width: number; height: number } {
    const trimmedOffset = (node.labelOffset ?? 'C').trim().toUpperCase();
    const isCentered = trimmedOffset === '' || trimmedOffset === 'C';
    const autoW = node.autoWidth !== false;
    const label = node.label ?? '';

    if (!isIconNode(node) && autoW && label !== '' && isCentered) {
        const needed = approxNodeLabelWidth(label, node.labelFontSize ?? 11, true) + 20;
        return {
            width: Math.min(512, Math.max(node.iconWidth, needed)),
            height: node.iconHeight,
        };
    }

    return {
        width: node.iconWidth,
        height: node.iconHeight,
    };
}

export function shouldRenderNodeLabelPill(node: {
    label?: string;
    labelBgColor?: string | null;
    iconType?: string;
    labelOffset?: string;
}): boolean {
    const label = node.label ?? '';
    const bgColor = node.labelBgColor === undefined ? '#0f172a' : node.labelBgColor;
    if (label === '' || bgColor === null || bgColor === '') {
        return false;
    }
    if (isIconNode(node)) {
        return true;
    }
    const trimmedOffset = (node.labelOffset ?? 'C').trim().toUpperCase();
    return trimmedOffset !== '' && trimmedOffset !== 'C';
}

export function nodeLabelPillDimensions(label: string, fontSize: number): { width: number; height: number } {
    return {
        width: Math.max(24, approxNodeLabelWidth(label, fontSize, true) + 22),
        height: fontSize + 8,
    };
}

export interface Vector {
    dx: number;
    dy: number;
}

export const COLOR_STALE = '#64748b';
export const COLOR_DOWN = '#991b1b';

function round3(v: number): number {
    return Math.round(v * 1000) / 1000;
}

export function distance(a: Point, b: Point): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerp(a: Point, b: Point, t: number): Point {
    return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
    };
}

export function vectorTo(a: Point, b: Point): Vector {
    return { dx: b.x - a.x, dy: b.y - a.y };
}

export function vectorLength(v: Vector): number {
    return Math.hypot(v.dx, v.dy);
}

export function normalise(v: Vector): Vector {
    const len = vectorLength(v);
    if (len < 1e-9) {
        return { dx: 0, dy: 0 };
    }
    return { dx: v.dx / len, dy: v.dy / len };
}

export function normalOf(v: Vector): Vector {
    const u = normalise(v);
    return { dx: -u.dy, dy: u.dx };
}

export function dot(a: Vector, b: Vector): number {
    return a.dx * b.dx + a.dy * b.dy;
}

export function cross(a: Vector, b: Vector): number {
    return a.dx * b.dy - a.dy * b.dx;
}

export function addVector(p: Point, v: Vector, scale = 1): Point {
    return { x: p.x + v.dx * scale, y: p.y + v.dy * scale };
}

export function resolveEndpointOffset(
    node: Pick<NodeDef, 'x' | 'y' | 'iconWidth' | 'iconHeight'> & Partial<NodeDef>,
    offset: string,
): Point {
    const trimmed = offset.trim();
    if (trimmed === '' || trimmed.toUpperCase() === 'C') {
        return { x: node.x, y: node.y };
    }

    const xyMatch = /^([+-]?\d+(?:\.\d+)?):([+-]?\d+(?:\.\d+)?)$/.exec(trimmed);
    if (xyMatch) {
        return {
            x: node.x + Number(xyMatch[1]),
            y: node.y + Number(xyMatch[2]),
        };
    }

    const compassMatch = /^(NE|NW|SE|SW|N|S|E|W)(\d{1,3})?$/i.exec(trimmed);
    if (compassMatch) {
        const dir = (compassMatch[1] ?? '').toUpperCase();
        const pct = compassMatch[2] ? Number(compassMatch[2]) / 100 : 1;
        const dims = effectiveNodeDimensions(node);
        const hw = (dims.width / 2) * pct;
        const hh = (dims.height / 2) * pct;

        const dx = dir === 'E' || dir === 'NE' || dir === 'SE' ? hw : dir === 'W' || dir === 'NW' || dir === 'SW' ? -hw : 0;
        const dy = dir === 'S' || dir === 'SE' || dir === 'SW' ? hh : dir === 'N' || dir === 'NE' || dir === 'NW' ? -hh : 0;

        return { x: node.x + dx, y: node.y + dy };
    }

    return { x: node.x, y: node.y };
}

export function sampleCatmullRom(controlPoints: Point[], samplesPerSegment = 16): Point[] {
    const count = controlPoints.length;
    if (count <= 2) {
        return [...controlPoints];
    }

    const steps = Math.max(2, samplesPerSegment);
    const first = controlPoints[0]!;
    const last = controlPoints[count - 1]!;
    const pts: Point[] = [first, ...controlPoints, last];
    const result: Point[] = [];

    for (let i = 1; i < pts.length - 2; i++) {
        const p0 = pts[i - 1]!;
        const p1 = pts[i]!;
        const p2 = pts[i + 1]!;
        const p3 = pts[i + 2]!;

        for (let step = 0; step < steps; step++) {
            const t = step / steps;
            const t2 = t * t;
            const t3 = t2 * t;

            const x =
                0.5 *
                (2 * p1.x +
                    (-p0.x + p2.x) * t +
                    (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
                    (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
            const y =
                0.5 *
                (2 * p1.y +
                    (-p0.y + p2.y) * t +
                    (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
                    (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

            result.push({ x, y });
        }
    }

    result.push(last);
    return result;
}

export function polylineLength(points: Point[]): number {
    let total = 0;
    for (let i = 1; i < points.length; i++) {
        total += distance(points[i - 1]!, points[i]!);
    }
    return total;
}

export function pointAtFraction(points: Point[], fraction: number): Point {
    const n = points.length;
    if (n === 0) return { x: 0, y: 0 };
    if (n === 1) return points[0]!;

    const clamped = Math.max(0, Math.min(1, fraction));
    const total = polylineLength(points);
    if (total < 1e-9) return points[0]!;

    const target = total * clamped;
    let walked = 0;

    for (let i = 1; i < n; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const segLen = distance(a, b);
        if (walked + segLen >= target && segLen > 1e-9) {
            return lerp(a, b, (target - walked) / segLen);
        }
        walked += segLen;
    }

    return points[n - 1]!;
}

export function splitPolyline(points: Point[], fraction = 0.5): [Point[], Point[]] {
    const n = points.length;
    if (n < 2) {
        return [[...points], [...points].reverse()];
    }

    const clamped = Math.max(0.05, Math.min(0.95, fraction));
    const total = polylineLength(points);
    if (total < 1e-9) {
        return [
            [points[0]!, points[n - 1]!],
            [points[n - 1]!, points[0]!],
        ];
    }

    const target = total * clamped;
    let walked = 0;
    const first: Point[] = [points[0]!];
    const second: Point[] = [];
    let splitFound = false;

    for (let i = 1; i < n; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const segLen = distance(a, b);

        if (!splitFound && walked + segLen >= target && segLen > 1e-9) {
            const mid = lerp(a, b, (target - walked) / segLen);
            if (distance(first[first.length - 1]!, mid) > 1e-6) {
                first.push(mid);
            }
            second.push(mid);
            if (distance(mid, b) > 1e-6) {
                second.push(b);
            }
            splitFound = true;
        } else if (!splitFound) {
            first.push(b);
        } else {
            second.push(b);
        }

        walked += segLen;
    }

    if (!splitFound) {
        second.push(points[n - 1]!);
    }

    return [first, second.reverse()];
}

export function trimEnd(points: Point[], trimDistance: number): { spine: Point[]; tip: Point; direction: Vector } {
    const n = points.length;
    const tip = points[n - 1]!;
    const total = polylineLength(points);

    if (n < 2 || total < 1e-9) {
        return { spine: [...points], tip, direction: { dx: 1, dy: 0 } };
    }

    const keepLength = Math.max(0, total - trimDistance);
    let walked = 0;
    const trimmed: Point[] = [points[0]!];

    for (let i = 1; i < n; i++) {
        const a = points[i - 1]!;
        const b = points[i]!;
        const segLen = distance(a, b);

        if (walked + segLen >= keepLength && segLen > 1e-9) {
            const localT = Math.max(0, Math.min(1, (keepLength - walked) / segLen));
            const endPt = lerp(a, b, localT);
            if (distance(trimmed[trimmed.length - 1]!, endPt) > 1e-6) {
                trimmed.push(endPt);
            }
            let dir = normalise(vectorTo(endPt, tip));
            if (vectorLength(dir) < 1e-6) {
                dir = normalise(vectorTo(a, b));
            }
            return { spine: trimmed, tip, direction: dir };
        }

        trimmed.push(b);
        walked += segLen;
    }

    return {
        spine: trimmed,
        tip,
        direction: normalise(vectorTo(points[n - 2]!, tip)),
    };
}

export function buildLinkPaths(
    link: LinkDef,
    nodeA: NodeDef,
    nodeB: NodeDef,
    parallelIndex = 0,
    parallelCount = 1,
): { centerline: Point[]; outSpine: Point[]; inSpine: Point[] } {
    const start = resolveEndpointOffset(nodeA, link.a.offset);
    const end = resolveEndpointOffset(nodeB, link.b.offset);

    let controlPoints: Point[] = [];

    if (link.via.length > 0) {
        controlPoints = [start, ...link.via.map((v) => ({ x: v.x, y: v.y })), end];
    } else if (
        parallelCount > 1 &&
        link.a.offset.trim().toUpperCase() === 'C' &&
        link.b.offset.trim().toUpperCase() === 'C'
    ) {
        const canonicalDir = nodeA.id <= nodeB.id ? vectorTo(start, end) : vectorTo(end, start);
        const norm = normalOf(canonicalDir);
        const forward = normalise(vectorTo(start, end));
        const totalDist = distance(start, end);

        const slot = parallelIndex - (parallelCount - 1) / 2;
        const spacing = Math.max(34, link.width * 4.5);
        const laneOffset = slot * spacing;

        const dimsA = effectiveNodeDimensions(nodeA);
        const dimsB = effectiveNodeDimensions(nodeB);
        const hwA = Math.max(0, dimsA.width / 2 - 4);
        const hhA = Math.max(0, dimsA.height / 2 - 4);
        const hwB = Math.max(0, dimsB.width / 2 - 4);
        const hhB = Math.max(0, dimsB.height / 2 - 4);

        const maxAttachA = Math.abs(norm.dx) * hwA + Math.abs(norm.dy) * hhA;
        const maxAttachB = Math.abs(norm.dx) * hwB + Math.abs(norm.dy) * hhB;

        if (link.viaStyle === 'angled') {
            if (Math.abs(laneOffset) <= Math.min(maxAttachA, maxAttachB) || totalDist < 60) {
                const attachA = Math.max(-maxAttachA, Math.min(maxAttachA, laneOffset));
                const attachB = Math.max(-maxAttachB, Math.min(maxAttachB, laneOffset));
                controlPoints = [addVector(start, norm, attachA), addVector(end, norm, attachB)];
            } else {
                const attachA = Math.max(-maxAttachA, Math.min(maxAttachA, laneOffset));
                const attachB = Math.max(-maxAttachB, Math.min(maxAttachB, laneOffset));
                const kneeStep = Math.min(22, totalDist * 0.25);
                controlPoints = [
                    addVector(start, norm, attachA),
                    addVector(addVector(start, forward, kneeStep), norm, laneOffset),
                    addVector(addVector(end, forward, -kneeStep), norm, laneOffset),
                    addVector(end, norm, attachB),
                ];
            }
        } else {
            const attachA = Math.max(-maxAttachA, Math.min(maxAttachA, laneOffset * 0.35));
            const attachB = Math.max(-maxAttachB, Math.min(maxAttachB, laneOffset * 0.35));
            const mid = addVector(lerp(start, end, 0.5), norm, laneOffset);
            controlPoints = [addVector(start, norm, attachA), mid, addVector(end, norm, attachB)];
        }
    } else {
        controlPoints = [start, end];
    }

    const centerline =
        link.viaStyle === 'curved' && controlPoints.length > 2
            ? sampleCatmullRom(controlPoints, 16)
            : controlPoints;

    const [outSpine, inSpine] = splitPolyline(centerline, link.splitPos);
    return { centerline, outSpine, inSpine };
}

const MITER_LIMIT = 2.5;

function deduplicatePoints(points: Point[]): Point[] {
    const clean: Point[] = [];
    for (const pt of points) {
        if (clean.length === 0 || distance(clean[clean.length - 1]!, pt) > 1e-4) {
            clean.push(pt);
        }
    }
    return clean;
}

function appendCornerOffsets(
    body: Point[],
    index: number,
    halfBody: number,
    fallbackDir: Vector,
    leftEdge: Point[],
    rightEdge: Point[],
): void {
    const n = body.length;
    const curr = body[index]!;

    if (n < 2) {
        const norm = normalOf(fallbackDir);
        leftEdge.push(addVector(curr, norm, halfBody));
        rightEdge.push(addVector(curr, norm, -halfBody));
        return;
    }

    if (index === 0) {
        const v = vectorTo(body[0]!, body[1]!);
        const norm = vectorLength(v) > 1e-6 ? normalOf(v) : normalOf(fallbackDir);
        leftEdge.push(addVector(curr, norm, halfBody));
        rightEdge.push(addVector(curr, norm, -halfBody));
        return;
    }

    if (index === n - 1) {
        const v = vectorTo(body[n - 2]!, body[n - 1]!);
        const norm = vectorLength(v) > 1e-6 ? normalOf(v) : normalOf(fallbackDir);
        leftEdge.push(addVector(curr, norm, halfBody));
        rightEdge.push(addVector(curr, norm, -halfBody));
        return;
    }

    const prev = body[index - 1]!;
    const next = body[index + 1]!;

    const v1 = vectorTo(prev, curr);
    const v2 = vectorTo(curr, next);
    const len1 = vectorLength(v1);
    const len2 = vectorLength(v2);
    const u1 = normalise(v1);
    const u2 = normalise(v2);
    const n1 = normalOf(u1);
    const n2 = normalOf(u2);

    const sum: Vector = { dx: n1.dx + n2.dx, dy: n1.dy + n2.dy };
    const sumLen = vectorLength(sum);

    if (sumLen < 1e-6) {
        leftEdge.push(addVector(curr, n1, halfBody));
        leftEdge.push(addVector(curr, n2, halfBody));
        rightEdge.push(addVector(curr, n1, -halfBody));
        rightEdge.push(addVector(curr, n2, -halfBody));
        return;
    }

    const miter = normalise(sum);
    const denom = dot(miter, n1);
    const turn = cross(u1, u2);

    if (Math.abs(turn) < 1e-5 && dot(u1, u2) > 0) {
        leftEdge.push(addVector(curr, miter, halfBody));
        rightEdge.push(addVector(curr, miter, -halfBody));
        return;
    }

    const minDenom = 1 / MITER_LIMIT;
    const miterLen = denom > 1e-6 ? halfBody / denom : halfBody * MITER_LIMIT;
    const maxInner = Math.max(halfBody, Math.min(len1, len2) * 0.95);
    const clampedInner = Math.min(miterLen, maxInner, halfBody * MITER_LIMIT);

    if (denom >= minDenom) {
        if (turn > 0) {
            leftEdge.push(addVector(curr, miter, clampedInner));
            rightEdge.push(addVector(curr, miter, -miterLen));
        } else {
            leftEdge.push(addVector(curr, miter, miterLen));
            rightEdge.push(addVector(curr, miter, -clampedInner));
        }
        return;
    }

    if (turn > 0) {
        leftEdge.push(addVector(curr, miter, clampedInner));
        rightEdge.push(addVector(curr, n1, -halfBody));
        rightEdge.push(addVector(curr, n2, -halfBody));
    } else {
        leftEdge.push(addVector(curr, n1, halfBody));
        leftEdge.push(addVector(curr, n2, halfBody));
        rightEdge.push(addVector(curr, miter, -clampedInner));
    }
}

export function buildArrowPolygon(spine: Point[], width: number, arrowStyle: 'classic' | 'compact' = 'classic'): Point[] {
    const cleanSpine = deduplicatePoints(spine);
    const n = cleanSpine.length;
    if (n < 2) return [];
    const totalLen = polylineLength(cleanSpine);
    if (totalLen < 2) return [];

    const halfBody = Math.max(1, width / 2);
    let headHalfWidth = arrowStyle === 'compact' ? width * 0.9 : width * 1.25;
    let headLength = arrowStyle === 'compact' ? width * 1.8 : width * 2.5;

    if (headLength > totalLen * 0.65) {
        const scale = (totalLen * 0.65) / headLength;
        headLength *= scale;
        headHalfWidth = Math.max(halfBody * 1.2, headHalfWidth * scale);
    }

    if (n >= 3) {
        const prevDir = normalise(vectorTo(cleanSpine[n - 3]!, cleanSpine[n - 2]!));
        const lastDir = normalise(vectorTo(cleanSpine[n - 2]!, cleanSpine[n - 1]!));
        const lastSegLen = distance(cleanSpine[n - 2]!, cleanSpine[n - 1]!);
        const isSharpCorner = dot(prevDir, lastDir) < 0.906;

        if (isSharpCorner && lastSegLen < headLength && lastSegLen >= width * 1.1) {
            const clampedLen = lastSegLen * 0.92;
            const ratio = clampedLen / headLength;
            headLength = clampedLen;
            headHalfWidth = Math.max(halfBody * 1.25, headHalfWidth * Math.max(0.75, ratio));
        }
    }

    const { spine: trimmedSpine, tip, direction: tipDir } = trimEnd(cleanSpine, headLength);
    const body = deduplicatePoints(trimmedSpine);
    const bodyCount = body.length;
    if (bodyCount === 0) return [];

    const leftEdge: Point[] = [];
    const rightEdge: Point[] = [];

    for (let i = 0; i < bodyCount; i++) {
        appendCornerOffsets(body, i, halfBody, tipDir, leftEdge, rightEdge);
    }

    const shoulderCenter = body[bodyCount - 1]!;
    const headNormal = normalOf(tipDir);
    const leftShoulder = addVector(shoulderCenter, headNormal, headHalfWidth);
    const rightShoulder = addVector(shoulderCenter, headNormal, -headHalfWidth);

    const polygon: Point[] = [...leftEdge, leftShoulder, tip, rightShoulder];
    for (let i = rightEdge.length - 1; i >= 0; i--) {
        polygon.push(rightEdge[i]!);
    }

    return polygon.map((p) => ({ x: round3(p.x), y: round3(p.y) }));
}

export interface AlignGuide {
    axis: 'x' | 'y';
    value: number;
}

/**
 * Find the index of the polyline segment [controlPoints[i], controlPoints[i+1]] closest to clickPt.
 * Inserting a new VIA point at this index keeps multi-VIA link ordering clean without zig-zagging.
 */
export function findNearestSegmentIndex(controlPoints: Point[], clickPt: Point): number {
    if (controlPoints.length < 2) return 0;

    let bestIdx = 0;
    let bestDistSq = Number.POSITIVE_INFINITY;

    for (let i = 0; i < controlPoints.length - 1; i++) {
        const a = controlPoints[i]!;
        const b = controlPoints[i + 1]!;
        const abx = b.x - a.x;
        const aby = b.y - a.y;
        const abLenSq = abx * abx + aby * aby;

        let t = 0;
        if (abLenSq > 1e-9) {
            t = Math.max(0, Math.min(1, ((clickPt.x - a.x) * abx + (clickPt.y - a.y) * aby) / abLenSq));
        }
        const projX = a.x + abx * t;
        const projY = a.y + aby * t;
        const dx = clickPt.x - projX;
        const dy = clickPt.y - projY;
        const distSq = dx * dx + dy * dy;

        if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestIdx = i;
        }
    }

    return bestIdx;
}

/**
 * Snap a point to align horizontally or vertically with neighboring waypoints/endpoints.
 * When forceAxisFrom is set (e.g. holding Shift), forces strict 90-degree alignment from that anchor.
 */
export function snapOrthogonal(
    pt: Point,
    neighbors: Point[],
    threshold = 14,
    forceAxisFrom: Point | null = null,
): { point: Point; guides: AlignGuide[] } {
    if (forceAxisFrom) {
        const dx = Math.abs(pt.x - forceAxisFrom.x);
        const dy = Math.abs(pt.y - forceAxisFrom.y);
        if (dx >= dy) {
            return {
                point: { x: pt.x, y: forceAxisFrom.y },
                guides: [{ axis: 'y', value: forceAxisFrom.y }],
            };
        }
        return {
            point: { x: forceAxisFrom.x, y: pt.y },
            guides: [{ axis: 'x', value: forceAxisFrom.x }],
        };
    }

    let snappedX = pt.x;
    let snappedY = pt.y;
    let bestDx = threshold + 1;
    let bestDy = threshold + 1;
    const guides: AlignGuide[] = [];

    for (const nb of neighbors) {
        const dx = Math.abs(pt.x - nb.x);
        if (dx <= threshold && dx < bestDx) {
            bestDx = dx;
            snappedX = nb.x;
        }
        const dy = Math.abs(pt.y - nb.y);
        if (dy <= threshold && dy < bestDy) {
            bestDy = dy;
            snappedY = nb.y;
        }
    }

    if (bestDx <= threshold) guides.push({ axis: 'x', value: snappedX });
    if (bestDy <= threshold) guides.push({ axis: 'y', value: snappedY });

    return { point: { x: snappedX, y: snappedY }, guides };
}

/**
 * Generate clean 1-bend (L) or 2-bend (Z) orthogonal VIA points between start and end.
 */
export function buildOrthogonalRoute(start: Point, end: Point, mode: 'L-h' | 'L-v' | 'Z-h' | 'Z-v'): Point[] {
    if (mode === 'L-h') {
        return [{ x: Math.round(end.x), y: Math.round(start.y) }];
    }
    if (mode === 'L-v') {
        return [{ x: Math.round(start.x), y: Math.round(end.y) }];
    }
    if (mode === 'Z-h') {
        const midX = Math.round((start.x + end.x) / 2);
        return [
            { x: midX, y: Math.round(start.y) },
            { x: midX, y: Math.round(end.y) },
        ];
    }
    const midY = Math.round((start.y + end.y) / 2);
    return [
        { x: Math.round(start.x), y: midY },
        { x: Math.round(end.x), y: midY },
    ];
}

export function placeLabelOnCenterline(centerline: Point[], fraction: number): Point {
    const pt = pointAtFraction(centerline, Math.max(0.05, Math.min(0.95, fraction)));
    return { x: round3(pt.x), y: round3(pt.y) };
}

export function placeNodeLabel(
    node: Pick<NodeDef, 'x' | 'y' | 'iconWidth' | 'iconHeight' | 'labelOffset'> & Partial<NodeDef>,
): Point {
    const offset = node.labelOffset.trim();
    if (offset === '' || offset.toUpperCase() === 'C') {
        return { x: round3(node.x), y: round3(node.y) };
    }

    const xyMatch = /^([+-]?\d+(?:\.\d+)?):([+-]?\d+(?:\.\d+)?)$/.exec(offset);
    if (xyMatch) {
        return {
            x: round3(node.x + Number(xyMatch[1])),
            y: round3(node.y + Number(xyMatch[2])),
        };
    }

    const dims = effectiveNodeDimensions(node);
    const padX = dims.width / 2 + 12;
    const padY = dims.height / 2 + 12;
    const dir = offset.toUpperCase();
    const dx = dir === 'E' || dir === 'NE' || dir === 'SE' ? padX : dir === 'W' || dir === 'NW' || dir === 'SW' ? -padX : 0;
    const dy = dir === 'S' || dir === 'SE' || dir === 'SW' ? padY : dir === 'N' || dir === 'NE' || dir === 'NW' ? -padY : 0;

    return { x: round3(node.x + dx), y: round3(node.y + dy) };
}

export function resolveParallelLabelFractions(
    inLabelPos: number,
    outLabelPos: number,
    parallelIndex: number,
    parallelCount: number,
): { inLabelPos: number; outLabelPos: number } {
    if (parallelCount > 1 && Math.abs(outLabelPos - 0.25) < 0.001 && Math.abs(inLabelPos - 0.75) < 0.001) {
        if (parallelIndex % 2 === 0) {
            return { inLabelPos: 0.78, outLabelPos: 0.22 };
        }
        return { inLabelPos: 0.69, outLabelPos: 0.31 };
    }
    return { inLabelPos, outLabelPos };
}

export function clampLabelFractionOutsideNodes(
    centerline: Point[],
    fraction: number,
    nodeA: Pick<NodeDef, 'x' | 'y' | 'iconWidth' | 'iconHeight'> & Partial<NodeDef>,
    nodeB: Pick<NodeDef, 'x' | 'y' | 'iconWidth' | 'iconHeight'> & Partial<NodeDef>,
    splitPos = 0.5,
): number {
    if (centerline.length < 2) {
        return fraction;
    }

    const dimsA = effectiveNodeDimensions(nodeA);
    const dimsB = effectiveNodeDimensions(nodeB);
    const padX = 22;
    const padY = 12;

    if (fraction < splitPos) {
        const maxF = Math.max(fraction, splitPos - 0.07);
        let f = fraction;
        while (f < maxF) {
            const pt = placeLabelOnCenterline(centerline, f);
            const insideA =
                Math.abs(pt.x - nodeA.x) < dimsA.width / 2 + padX && Math.abs(pt.y - nodeA.y) < dimsA.height / 2 + padY;
            if (!insideA) break;
            f = Math.min(maxF, f + 0.02);
        }
        return round3(f);
    }

    if (fraction > splitPos) {
        const minF = Math.min(fraction, splitPos + 0.07);
        let f = fraction;
        while (f > minF) {
            const pt = placeLabelOnCenterline(centerline, f);
            const insideB =
                Math.abs(pt.x - nodeB.x) < dimsB.width / 2 + padX && Math.abs(pt.y - nodeB.y) < dimsB.height / 2 + padY;
            if (!insideB) break;
            f = Math.max(minF, f - 0.02);
        }
        return round3(f);
    }

    return fraction;
}

export function buildBundleMarker(
    link: {
        bundleStyle?: BundleStyle;
        bundleMembers?: number | null;
        splitPos: number;
        width: number;
        arrowStyle: 'classic' | 'compact';
        target: { terms: unknown[] };
    },
    centerline: Point[],
    outSpine: Point[],
    inSpine: Point[],
): SceneBundleMarker | null {
    const style = link.bundleStyle ?? 'none';
    if (style === 'none' || centerline.length < 2) {
        return null;
    }

    const splitPos = Math.max(0.1, Math.min(0.9, link.splitPos));
    const center = pointAtFraction(centerline, splitPos);
    const before = pointAtFraction(centerline, Math.max(0, splitPos - 0.02));
    const after = pointAtFraction(centerline, Math.min(1, splitPos + 0.02));
    let tangent = normalise(vectorTo(before, after));
    if (vectorLength(tangent) < 1e-6) {
        tangent = { dx: 1, dy: 0 };
    }
    const normal = normalOf(tangent);

    const rMinor = Math.max(6, link.width * 0.85);
    const rMajor = Math.max(12, link.width * 1.85);

    const termCount = link.target?.terms?.length ?? 0;
    const effectiveMembers = link.bundleMembers ?? (termCount >= 2 ? Math.min(32, termCount) : null);

    const ringPolygon: Point[] = [];
    const slashes: Array<{ a: Point; b: Point }> = [];
    const seams: Point[][] = [];

    if (style === 'ring') {
        const steps = 24;
        for (let k = 0; k < steps; k++) {
            const theta = (2 * Math.PI * k) / steps;
            const pt = addVector(
                addVector(center, tangent, rMinor * Math.cos(theta)),
                normal,
                rMajor * Math.sin(theta),
            );
            ringPolygon.push({ x: round3(pt.x), y: round3(pt.y) });
        }
    } else if (style === 'slash') {
        const tickCount = Math.max(2, Math.min(4, effectiveMembers ?? 2));
        const halfLen = Math.max(8.5, link.width * 1.35);
        const spacing = 5.5;
        for (let i = 0; i < tickCount; i++) {
            const slot = i - (tickCount - 1) / 2;
            const tickCenter = addVector(center, tangent, slot * spacing);
            const a = addVector(addVector(tickCenter, tangent, -halfLen * 0.45), normal, -halfLen);
            const b = addVector(addVector(tickCenter, tangent, halfLen * 0.45), normal, halfLen);
            slashes.push({
                a: { x: round3(a.x), y: round3(a.y) },
                b: { x: round3(b.x), y: round3(b.y) },
            });
        }
    } else if (style === 'double') {
        const headLength = link.arrowStyle === 'compact' ? link.width * 1.8 : link.width * 2.5;
        for (const spine of [outSpine, inSpine]) {
            if (spine.length >= 2 && polylineLength(spine) > headLength + 1) {
                const trimmed = trimEnd(spine, headLength).spine;
                if (trimmed.length >= 2) {
                    seams.push(trimmed.map((p) => ({ x: round3(p.x), y: round3(p.y) })));
                }
            }
        }
    }

    const memberText = effectiveMembers !== null ? `×${effectiveMembers}` : null;
    const memberPt = effectiveMembers !== null ? addVector(center, normal, rMajor + 9) : null;

    return {
        style,
        center: { x: round3(center.x), y: round3(center.y) },
        ringPolygon,
        slashes,
        seams,
        memberText,
        memberPos: memberPt ? { x: round3(memberPt.x), y: round3(memberPt.y) } : null,
    };
}

export function cloneParallelRoutedLink(
    source: LinkDef,
    nodeA: NodeDef,
    nodeB: NodeDef,
    existingSiblingIndex: number,
    newId: string,
): LinkDef {
    const cloned: LinkDef = JSON.parse(JSON.stringify(source)) as LinkDef;
    cloned.id = newId;

    if (source.via.length === 0) {
        cloned.via = [];
        return cloned;
    }

    const stepIndex = Math.max(1, existingSiblingIndex);
    const sign = stepIndex % 2 === 1 ? 1 : -1;
    const offsetPx = sign * Math.ceil(stepIndex / 2) * 24;

    const startPt = resolveEndpointOffset(nodeA, source.a.offset);
    const endPt = resolveEndpointOffset(nodeB, source.b.offset);
    const pts: Point[] = [startPt, ...source.via.map((v) => ({ x: v.x, y: v.y })), endPt];
    const m = pts.length;

    const shiftedVia: Point[] = [];
    for (let k = 1; k <= m - 2; k++) {
        const u1 = normalise(vectorTo(pts[k - 1]!, pts[k]!));
        const u2 = normalise(vectorTo(pts[k]!, pts[k + 1]!));
        const n1 = normalOf(u1);
        const n2 = normalOf(u2);
        const sumN = { dx: n1.dx + n2.dx, dy: n1.dy + n2.dy };
        const denom = Math.max(0.35, 1 + dot(n1, n2));
        const scale = offsetPx / denom;
        shiftedVia.push({
            x: Math.round(pts[k]!.x + sumN.dx * scale),
            y: Math.round(pts[k]!.y + sumN.dy * scale),
        });
    }

    const fmtOffset = (dx: number, dy: number): string => {
        if (dx === 0 && dy === 0) return 'C';
        return `${dx >= 0 ? '+' : ''}${dx}:${dy >= 0 ? '+' : ''}${dy}`;
    };

    // Align start endpoint & optional 90° step-out
    const uStart = normalise(vectorTo(pts[0]!, pts[1]!));
    const nStart = normalOf(uStart);
    const idealStart = addVector(pts[0]!, nStart, offsetPx);
    const relStartX = Math.round(idealStart.x - nodeA.x);
    const relStartY = Math.round(idealStart.y - nodeA.y);
    const dimsA = effectiveNodeDimensions(nodeA);
    const maxDxA = Math.max(0, Math.floor(dimsA.width / 2) - 4);
    const maxDyA = Math.max(0, Math.floor(dimsA.height / 2) - 4);
    const clampedDxA = Math.max(-maxDxA, Math.min(maxDxA, relStartX));
    const clampedDyA = Math.max(-maxDyA, Math.min(maxDyA, relStartY));
    cloned.a = { nodeId: source.a.nodeId, offset: fmtOffset(clampedDxA, clampedDyA) };

    const prefixVias: Point[] = [];
    if (clampedDxA !== relStartX || clampedDyA !== relStartY) {
        const attachA = { x: nodeA.x + clampedDxA, y: nodeA.y + clampedDyA };
        prefixVias.push(
            { x: Math.round(attachA.x + uStart.dx * 20), y: Math.round(attachA.y + uStart.dy * 20) },
            { x: Math.round(idealStart.x + uStart.dx * 20), y: Math.round(idealStart.y + uStart.dy * 20) },
        );
    }

    // Align end endpoint & optional 90° step-in
    const uEnd = normalise(vectorTo(pts[m - 2]!, pts[m - 1]!));
    const nEnd = normalOf(uEnd);
    const idealEnd = addVector(pts[m - 1]!, nEnd, offsetPx);
    const relEndX = Math.round(idealEnd.x - nodeB.x);
    const relEndY = Math.round(idealEnd.y - nodeB.y);
    const dimsB = effectiveNodeDimensions(nodeB);
    const maxDxB = Math.max(0, Math.floor(dimsB.width / 2) - 4);
    const maxDyB = Math.max(0, Math.floor(dimsB.height / 2) - 4);
    const clampedDxB = Math.max(-maxDxB, Math.min(maxDxB, relEndX));
    const clampedDyB = Math.max(-maxDyB, Math.min(maxDyB, relEndY));
    cloned.b = { nodeId: source.b.nodeId, offset: fmtOffset(clampedDxB, clampedDyB) };

    const suffixVias: Point[] = [];
    if (clampedDxB !== relEndX || clampedDyB !== relEndY) {
        const attachB = { x: nodeB.x + clampedDxB, y: nodeB.y + clampedDyB };
        suffixVias.push(
            { x: Math.round(idealEnd.x - uEnd.dx * 20), y: Math.round(idealEnd.y - uEnd.dy * 20) },
            { x: Math.round(attachB.x - uEnd.dx * 20), y: Math.round(attachB.y - uEnd.dy * 20) },
        );
    }

    cloned.via = [...prefixVias, ...shiftedVia, ...suffixVias];
    return cloned;
}

export function rgbToHex(rgb: [number, number, number]): string {
    const clamp = (c: number) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0');
    return `#${clamp(rgb[0])}${clamp(rgb[1])}${clamp(rgb[2])}`;
}

export function hexToRgb(hex: string): [number, number, number] {
    let clean = hex.trim().replace(/^#/, '');
    if (clean.length === 3) {
        clean = clean[0]! + clean[0]! + clean[1]! + clean[1]! + clean[2]! + clean[2]!;
    }
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
        return [100, 116, 139];
    }
    return [
        parseInt(clean.slice(0, 2), 16),
        parseInt(clean.slice(2, 4), 16),
        parseInt(clean.slice(4, 6), 16),
    ];
}

export function resolveScaleColor(scale: ScaleDef, percent: number | null, isDown = false, isStale = false): string {
    if (isDown) return COLOR_DOWN;
    if (isStale || percent === null || Number.isNaN(percent)) return COLOR_STALE;

    const pct = Math.max(0, Math.min(100, percent));
    for (const stop of scale.stops) {
        if (stop.min === stop.max) {
            if (pct === stop.min) {
                return rgbToHex(stop.rgb1);
            }
            continue;
        }
        if (pct >= stop.min && pct <= stop.max) {
            if (!stop.rgb2) {
                return rgbToHex(stop.rgb1);
            }
            const ratio = (pct - stop.min) / (stop.max - stop.min);
            const r = Math.round(stop.rgb1[0] + (stop.rgb2[0] - stop.rgb1[0]) * ratio);
            const g = Math.round(stop.rgb1[1] + (stop.rgb2[1] - stop.rgb1[1]) * ratio);
            const b = Math.round(stop.rgb1[2] + (stop.rgb2[2] - stop.rgb1[2]) * ratio);
            return rgbToHex([r, g, b]);
        }
    }

    const last = scale.stops[scale.stops.length - 1];
    return last ? rgbToHex(last.rgb2 ?? last.rgb1) : COLOR_STALE;
}

export function contrastText(bgHex: string): string {
    const [r, g, b] = hexToRgb(bgHex);
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return lum > 0.52 ? '#0f172a' : '#f8fafc';
}

export function polygonToSvgPoints(pts: Point[]): string {
    return pts.map((p) => `${round3(p.x)},${round3(p.y)}`).join(' ');
}

export function classicDefaultScale(): ScaleDef {
    return {
        name: 'DEFAULT',
        stops: [
            { min: 0, max: 0, rgb1: [192, 192, 192], rgb2: null, label: null },
            { min: 0, max: 1, rgb1: [255, 255, 255], rgb2: null, label: null },
            { min: 1, max: 10, rgb1: [140, 0, 255], rgb2: null, label: null },
            { min: 10, max: 25, rgb1: [32, 32, 255], rgb2: null, label: null },
            { min: 25, max: 40, rgb1: [0, 192, 255], rgb2: null, label: null },
            { min: 40, max: 55, rgb1: [0, 240, 0], rgb2: null, label: null },
            { min: 55, max: 70, rgb1: [240, 240, 0], rgb2: null, label: null },
            { min: 70, max: 85, rgb1: [255, 192, 0], rgb2: null, label: null },
            { min: 85, max: 100, rgb1: [255, 0, 0], rgb2: null, label: null },
        ],
    };
}

export function formatBits(bps: number): string {
    const abs = Math.abs(bps);
    const sign = bps < 0 ? '-' : '';
    const trim = (val: number) => {
        const s = val >= 100 ? val.toFixed(0) : val.toFixed(1);
        return s.endsWith('.0') ? s.slice(0, -2) : s;
    };
    if (abs >= 1e12) return `${sign}${trim(abs / 1e12)}T`;
    if (abs >= 1e9) return `${sign}${trim(abs / 1e9)}G`;
    if (abs >= 1e6) return `${sign}${trim(abs / 1e6)}M`;
    if (abs >= 1e3) return `${sign}${trim(abs / 1e3)}K`;
    return `${sign}${Math.round(abs)}`;
}

export interface GroupDragSnapshot {
    anchorInitial: Point;
    nodes: Record<string, Point>;
    annotations: Record<string, Point>;
    linkVias: Record<string, Point[]>;
}

export function computeGroupMoveDelta(
    anchorOrigin: Point,
    rawDx: number,
    rawDy: number,
    snapToGrid: boolean,
    gridSize: number,
): Point {
    if (!snapToGrid) {
        return {
            x: Math.round(rawDx),
            y: Math.round(rawDy),
        };
    }
    const step = gridSize > 0 ? gridSize : 20;
    const snappedX = Math.round((anchorOrigin.x + rawDx) / step) * step;
    const snappedY = Math.round((anchorOrigin.y + rawDy) / step) * step;
    return {
        x: snappedX - anchorOrigin.x,
        y: snappedY - anchorOrigin.y,
    };
}

export function captureGroupDragSnapshot(
    nodes: NodeDef[],
    links: LinkDef[],
    annotations: AnnotationDef[],
    selectedNodeIds: ReadonlyArray<string>,
    selectedAnnotationIds: ReadonlyArray<string>,
    anchorInitial: Point,
): GroupDragSnapshot {
    const nodeSet = new Set(selectedNodeIds);
    const annSet = new Set(selectedAnnotationIds);

    const nodePositions: Record<string, Point> = {};
    for (const node of nodes) {
        if (nodeSet.has(node.id)) {
            nodePositions[node.id] = { x: node.x, y: node.y };
        }
    }

    const annotationPositions: Record<string, Point> = {};
    for (const ann of annotations) {
        if (annSet.has(ann.id)) {
            annotationPositions[ann.id] = { x: ann.x, y: ann.y };
        }
    }

    const linkVias: Record<string, Point[]> = {};
    for (const link of links) {
        if (link.via.length > 0 && nodeSet.has(link.a.nodeId) && nodeSet.has(link.b.nodeId)) {
            linkVias[link.id] = link.via.map((vp) => ({ x: vp.x, y: vp.y }));
        }
    }

    return {
        anchorInitial: { x: anchorInitial.x, y: anchorInitial.y },
        nodes: nodePositions,
        annotations: annotationPositions,
        linkVias,
    };
}

export function applyGroupTranslation(
    nodes: NodeDef[],
    links: LinkDef[],
    annotations: AnnotationDef[],
    snapshot: GroupDragSnapshot,
    delta: Point,
): void {
    for (const node of nodes) {
        const orig = snapshot.nodes[node.id];
        if (orig) {
            node.x = Math.round(orig.x + delta.x);
            node.y = Math.round(orig.y + delta.y);
        }
    }

    for (const link of links) {
        const origVias = snapshot.linkVias[link.id];
        if (origVias && origVias.length === link.via.length) {
            for (let i = 0; i < origVias.length; i++) {
                link.via[i]!.x = Math.round(origVias[i]!.x + delta.x);
                link.via[i]!.y = Math.round(origVias[i]!.y + delta.y);
            }
        }
    }

    for (const ann of annotations) {
        const orig = snapshot.annotations[ann.id];
        if (orig) {
            ann.x = Math.round(orig.x + delta.x);
            ann.y = Math.round(orig.y + delta.y);
        }
    }
}

export function selectItemsInMarquee(
    nodes: NodeDef[],
    annotations: AnnotationDef[],
    bounds: { minX: number; maxX: number; minY: number; maxY: number },
): { nodeIds: string[]; annotationIds: string[] } {
    const nodeIds = nodes
        .filter((n) => n.x >= bounds.minX && n.x <= bounds.maxX && n.y >= bounds.minY && n.y <= bounds.maxY)
        .map((n) => n.id);
    const annotationIds = annotations
        .filter((a) => a.x >= bounds.minX && a.x <= bounds.maxX && a.y >= bounds.minY && a.y <= bounds.maxY)
        .map((a) => a.id);
    return { nodeIds, annotationIds };
}

interface SelectionBoundsItem {
    kind: 'node' | 'annotation';
    id: string;
    order: number;
    width: number;
    height: number;
    left: number;
    centerX: number;
    right: number;
    top: number;
    middleY: number;
    bottom: number;
    setX: (x: number) => boolean;
    setY: (y: number) => boolean;
    minAnchorX: number;
    maxAnchorX: number;
    minAnchorY: number;
    maxAnchorY: number;
}

function snapCoord(value: number, snapToGrid: boolean, gridSize: number): number {
    if (!snapToGrid) {
        return Math.round(value);
    }
    const step = gridSize > 0 ? gridSize : 20;
    return Math.round(value / step) * step;
}

function clampCoord(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

function collectSelectionBounds(
    nodes: NodeDef[],
    annotations: AnnotationDef[],
    nodeIds: ReadonlyArray<string>,
    annotationIds: ReadonlyArray<string>,
    canvasBounds?: { width: number; height: number },
): SelectionBoundsItem[] {
    const nodeSet = new Set(nodeIds);
    const annSet = new Set(annotationIds);
    const items: SelectionBoundsItem[] = [];
    let order = 0;

    for (const node of nodes) {
        if (!nodeSet.has(node.id)) continue;
        const dims = effectiveNodeDimensions(node);
        const hw = dims.width / 2;
        const hh = dims.height / 2;
        const minX = Math.ceil(hw);
        const minY = Math.ceil(hh);
        const maxX = canvasBounds ? Math.max(minX, Math.floor(canvasBounds.width - hw)) : Number.POSITIVE_INFINITY;
        const maxY = canvasBounds ? Math.max(minY, Math.floor(canvasBounds.height - hh)) : Number.POSITIVE_INFINITY;

        items.push({
            kind: 'node',
            id: node.id,
            order: order++,
            width: dims.width,
            height: dims.height,
            left: node.x - hw,
            centerX: node.x,
            right: node.x + hw,
            top: node.y - hh,
            middleY: node.y,
            bottom: node.y + hh,
            minAnchorX: minX,
            maxAnchorX: maxX,
            minAnchorY: minY,
            maxAnchorY: maxY,
            setX: (x: number) => {
                if (node.x === x) return false;
                node.x = x;
                return true;
            },
            setY: (y: number) => {
                if (node.y === y) return false;
                node.y = y;
                return true;
            },
        });
    }

    for (const ann of annotations) {
        if (!annSet.has(ann.id)) continue;
        const lines = (ann.text ?? '').replace(/\r\n|\r/g, '\n').split('\n');
        const layout = layoutAnnotation({
            lines,
            style: ann.style ?? 'card',
            align: ann.align ?? 'left',
            fontSize: ann.fontSize ?? 12,
            hasIcon: ann.iconAssetId !== null && ann.iconAssetId !== undefined,
            iconPosition: ann.iconPosition ?? 'left',
            iconSize: ann.iconSize ?? 18,
        });
        const maxX = canvasBounds ? Math.max(0, Math.floor(canvasBounds.width - layout.boxW)) : Number.POSITIVE_INFINITY;
        const maxY = canvasBounds ? Math.max(0, Math.floor(canvasBounds.height - layout.boxH)) : Number.POSITIVE_INFINITY;

        items.push({
            kind: 'annotation',
            id: ann.id,
            order: order++,
            width: layout.boxW,
            height: layout.boxH,
            left: ann.x,
            centerX: ann.x + layout.boxW / 2,
            right: ann.x + layout.boxW,
            top: ann.y,
            middleY: ann.y + layout.boxH / 2,
            bottom: ann.y + layout.boxH,
            minAnchorX: 0,
            maxAnchorX: maxX,
            minAnchorY: 0,
            maxAnchorY: maxY,
            setX: (x: number) => {
                if (ann.x === x) return false;
                ann.x = x;
                return true;
            },
            setY: (y: number) => {
                if (ann.y === y) return false;
                ann.y = y;
                return true;
            },
        });
    }

    return items;
}

export function alignSelection(
    nodes: NodeDef[],
    annotations: AnnotationDef[],
    nodeIds: ReadonlyArray<string>,
    annotationIds: ReadonlyArray<string>,
    mode: AlignMode,
    snapToGrid: boolean,
    gridSize: number,
    canvasBounds?: { width: number; height: number },
): boolean {
    const items = collectSelectionBounds(nodes, annotations, nodeIds, annotationIds, canvasBounds);
    if (items.length < 2) {
        return false;
    }

    let changed = false;

    if (mode === 'left') {
        const target = Math.max(0, Math.min(...items.map((it) => it.left)));
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target + it.width / 2 : target;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorX, it.maxAnchorX);
            if (it.setX(next)) changed = true;
        }
    } else if (mode === 'right') {
        const target = Math.max(...items.map((it) => it.right));
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target - it.width / 2 : target - it.width;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorX, it.maxAnchorX);
            if (it.setX(next)) changed = true;
        }
    } else if (mode === 'center-x') {
        const target = items.reduce((acc, it) => acc + it.centerX, 0) / items.length;
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target : target - it.width / 2;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorX, it.maxAnchorX);
            if (it.setX(next)) changed = true;
        }
    } else if (mode === 'top') {
        const target = Math.max(0, Math.min(...items.map((it) => it.top)));
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target + it.height / 2 : target;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorY, it.maxAnchorY);
            if (it.setY(next)) changed = true;
        }
    } else if (mode === 'bottom') {
        const target = Math.max(...items.map((it) => it.bottom));
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target - it.height / 2 : target - it.height;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorY, it.maxAnchorY);
            if (it.setY(next)) changed = true;
        }
    } else if (mode === 'middle-y') {
        const target = items.reduce((acc, it) => acc + it.middleY, 0) / items.length;
        for (const it of items) {
            const rawAnchor = it.kind === 'node' ? target : target - it.height / 2;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorY, it.maxAnchorY);
            if (it.setY(next)) changed = true;
        }
    }

    return changed;
}

export function distributeSelection(
    nodes: NodeDef[],
    annotations: AnnotationDef[],
    nodeIds: ReadonlyArray<string>,
    annotationIds: ReadonlyArray<string>,
    axis: DistributeAxis,
    snapToGrid: boolean,
    gridSize: number,
    canvasBounds?: { width: number; height: number },
): boolean {
    const items = collectSelectionBounds(nodes, annotations, nodeIds, annotationIds, canvasBounds);
    if (items.length < 3) {
        return false;
    }

    const sorted = [...items].sort((a, b) => {
        const diff = axis === 'horizontal' ? a.centerX - b.centerX : a.middleY - b.middleY;
        return Math.abs(diff) > 1e-6 ? diff : a.order - b.order;
    });

    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const minCenter = axis === 'horizontal' ? first.centerX : first.middleY;
    const maxCenter = axis === 'horizontal' ? last.centerX : last.middleY;
    const span = maxCenter - minCenter;
    let changed = false;

    for (let i = 1; i < sorted.length - 1; i++) {
        const it = sorted[i]!;
        const targetCenter = minCenter + (span * i) / (sorted.length - 1);
        if (axis === 'horizontal') {
            const rawAnchor = it.kind === 'node' ? targetCenter : targetCenter - it.width / 2;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorX, it.maxAnchorX);
            if (it.setX(next)) changed = true;
        } else {
            const rawAnchor = it.kind === 'node' ? targetCenter : targetCenter - it.height / 2;
            const next = clampCoord(snapCoord(rawAnchor, snapToGrid, gridSize), it.minAnchorY, it.maxAnchorY);
            if (it.setY(next)) changed = true;
        }
    }

    return changed;
}

function nextCopyId(sourceId: string, existingIds: Set<string>): string {
    const base = sourceId.replace(/_copy\d*$/, '') || sourceId;
    let candidate = `${base}_copy`;
    let suffix = 2;
    while (existingIds.has(candidate)) {
        candidate = `${base}_copy${suffix}`;
        suffix++;
    }
    existingIds.add(candidate);
    return candidate;
}

export function copySelection(
    doc: MapDocument,
    nodeIds: ReadonlyArray<string>,
    annotationIds: ReadonlyArray<string>,
): ClipboardSelection | null {
    const nodeSet = new Set(nodeIds);
    const annSet = new Set(annotationIds);

    const nodes = doc.nodes
        .filter((n) => nodeSet.has(n.id))
        .map((n) => JSON.parse(JSON.stringify(n)) as NodeDef);
    const annotations = doc.annotations
        .filter((a) => annSet.has(a.id))
        .map((a) => JSON.parse(JSON.stringify(a)) as AnnotationDef);

    if (nodes.length === 0 && annotations.length === 0) {
        return null;
    }

    const links = doc.links
        .filter((l) => nodeSet.has(l.a.nodeId) && nodeSet.has(l.b.nodeId))
        .map((l) => JSON.parse(JSON.stringify(l)) as LinkDef);

    return { nodes, annotations, links };
}

export function pasteSelection(
    doc: MapDocument,
    clipboard: ClipboardSelection,
    offsetX: number,
    offsetY: number,
    snapToGrid = false,
    gridSize = 20,
): { nodeIds: string[]; annotationIds: string[]; linkIds: string[] } {
    const existingNodeIds = new Set(doc.nodes.map((n) => n.id));
    const existingAnnIds = new Set(doc.annotations.map((a) => a.id));
    const existingLinkIds = new Set(doc.links.map((l) => l.id));

    const maxX = Math.max(20, (doc.canvas?.width ?? 1200) - 20);
    const maxY = Math.max(20, (doc.canvas?.height ?? 800) - 20);
    const clampCanvas = (val: number, max: number) => Math.max(20, Math.min(max, val));

    const nodeIdMap = new Map<string, string>();
    const pastedNodeIds: string[] = [];
    for (const src of clipboard.nodes) {
        const cloned = JSON.parse(JSON.stringify(src)) as NodeDef;
        const newId = nextCopyId(src.id, existingNodeIds);
        cloned.id = newId;
        cloned.x = clampCanvas(snapCoord(src.x + offsetX, snapToGrid, gridSize), maxX);
        cloned.y = clampCanvas(snapCoord(src.y + offsetY, snapToGrid, gridSize), maxY);
        nodeIdMap.set(src.id, newId);
        doc.nodes.push(cloned);
        pastedNodeIds.push(newId);
    }

    const pastedAnnIds: string[] = [];
    for (const src of clipboard.annotations) {
        const cloned = JSON.parse(JSON.stringify(src)) as AnnotationDef;
        const newId = nextCopyId(src.id, existingAnnIds);
        cloned.id = newId;
        cloned.x = clampCanvas(snapCoord(src.x + offsetX, snapToGrid, gridSize), maxX);
        cloned.y = clampCanvas(snapCoord(src.y + offsetY, snapToGrid, gridSize), maxY);
        doc.annotations.push(cloned);
        pastedAnnIds.push(newId);
    }

    const pastedLinkIds: string[] = [];
    for (const src of clipboard.links) {
        const newA = nodeIdMap.get(src.a.nodeId);
        const newB = nodeIdMap.get(src.b.nodeId);
        if (!newA || !newB) continue;

        const cloned = JSON.parse(JSON.stringify(src)) as LinkDef;
        const newId = nextCopyId(src.id, existingLinkIds);
        cloned.id = newId;
        cloned.a = { ...cloned.a, nodeId: newA };
        cloned.b = { ...cloned.b, nodeId: newB };
        cloned.via = (cloned.via ?? []).map((vp) => ({
            x: clampCanvas(snapCoord(vp.x + offsetX, snapToGrid, gridSize), maxX),
            y: clampCanvas(snapCoord(vp.y + offsetY, snapToGrid, gridSize), maxY),
        }));
        doc.links.push(cloned);
        pastedLinkIds.push(newId);
    }

    return {
        nodeIds: pastedNodeIds,
        annotationIds: pastedAnnIds,
        linkIds: pastedLinkIds,
    };
}

export function applyBulkLinkPatch(
    links: LinkDef[],
    linkIds: ReadonlyArray<string>,
    patch: BulkLinkPatch,
): number {
    const targetSet = new Set(linkIds);
    let updated = 0;

    for (const link of links) {
        if (!targetSet.has(link.id)) continue;
        let linkChanged = false;

        if (patch.width !== undefined && Number.isFinite(patch.width)) {
            const clampedWidth = Math.max(1, Math.min(40, Math.round(patch.width)));
            if (link.width !== clampedWidth) {
                link.width = clampedWidth;
                linkChanged = true;
            }
        }
        if (patch.bwLabel !== undefined && link.bwLabel !== patch.bwLabel) {
            link.bwLabel = patch.bwLabel;
            linkChanged = true;
        }
        if (patch.viaStyle !== undefined && link.viaStyle !== patch.viaStyle) {
            link.viaStyle = patch.viaStyle;
            linkChanged = true;
        }
        if (patch.arrowStyle !== undefined && link.arrowStyle !== patch.arrowStyle) {
            link.arrowStyle = patch.arrowStyle;
            linkChanged = true;
        }
        if (patch.bundleStyle !== undefined && (link.bundleStyle ?? 'none') !== patch.bundleStyle) {
            link.bundleStyle = patch.bundleStyle;
            linkChanged = true;
        }
        if (patch.outlineColor !== undefined && patch.outlineColor !== '' && link.outlineColor !== patch.outlineColor) {
            link.outlineColor = patch.outlineColor;
            linkChanged = true;
        }
        if (patch.scaleName !== undefined && patch.scaleName !== '' && link.scaleName !== patch.scaleName) {
            link.scaleName = patch.scaleName;
            linkChanged = true;
        }

        if (linkChanged) {
            updated++;
        }
    }

    return updated;
}
