import { tierOf, type Tier } from '@appling/model/tier';
import type { DiagramElement, Flow, FlowEdge, FlowNode, Process, ProcessBranch, ProcessStep, ProcessTask, TreeNode, UseCaseDiagram } from './views.js';

export type Point = [number, number];

/** A node of the pyramid at its place: the band of the entry level at 0, every higher level above it. */
export interface Placed {
    node: TreeNode;
    x: number;
    y: number;
    /** How wide and high it is: the whole plane wide and all its rows high for the frame of an unfolded module. */
    width: number;
    height: number;
    parent?: Placed;
    /** The corners of the trace from the declaration it unfolded from. */
    route?: Point[];
    /** The traces to what its unfolded sides also lead to and is drawn elsewhere already (`TreeNode.links`), by the id of that node. */
    joins?: { to: string, points: Point[] }[];
    /** On the seed: the five bands and the columns across them. */
    bands?: Band[];
    columns?: Column[];
}

/** The width each node takes in its band, with the chip the canvas draws around its middle. */
const SLOT = 264;
/** A band of one row, with half a channel above and below. */
export const ROW = 120;
/** What a column leaves free around its chips, half on each side. */
const GUTTER = 48;
/** How far a module's frame reaches above its first and below its last row of chips. */
const FRAME = 18;
/** A chip as the canvas draws it around the place of an element: half its width and half its height. */
const WIDE = 116;
const HALF = 26;
/** How far inside the corners of a chip its level buttons stand, and how far beside it a trace passes that has to go around it. */
const INSET = 8;
const ASIDE = 12;

/**
 * Where the button of a level stands on a chip, from its middle: the other four levels on the corners, the lower two
 * below. A level keeps its corner whatever the others lead to, and all traces to that level start from it.
 */
export function port(own: number, level: number): { x: number, y: number } {
    const corner = level - (level > own ? 2 : 1);
    return { x: (corner % 2 ? 1 : -1) * (WIDE - INSET), y: corner < 2 ? HALF : -HALF };
}
/** Between two traces that run side by side, and between two that end on the same edge of a chip. */
const TRACK = 8;
const PIN = 10;
/** From a row of chips to the first trace along it, and the least between two rows of one shelf. */
const PAD = 20;
/** From a row of chips to a relation along it (`relate`), nearer than any trace. */
const BESIDE = 10;
const WITHIN = 28;
/** From so many rows on every trace is routed once: each one passes so many rows that a second look takes seconds. */
const MANY = 60;
/** How far out of its way a trace goes to cross one less. */
const CROSSING = 200;

/** One band of the pyramid: the middle of its first row, the one nearest to the entry level, and how far it reaches. */
export interface Band {
    level: number;
    y: number;
    top: number;
    bottom: number;
}

/** The columns of the pyramid from left to right, one per tier. */
const COLUMNS: Tier[] = ['peripheral', 'core', 'supporting', 'internal'];

/** One column of the pyramid, across all bands. */
export interface Column {
    tier: Tier;
    left: number;
    right: number;
}

/** The bands of a placed pyramid, for what the canvas draws behind and beside it. */
export function bandsOf(placed: Placed[]): Band[] {
    return placed.find(p => p.bands)!.bands!;
}

/** The columns of a placed pyramid, for what the canvas draws behind and above it. */
export function columnsOf(placed: Placed[]): Column[] {
    return placed.find(p => p.columns)!.columns!;
}

/** The row of a chip within the band of its level, 0 the one nearest to the entry level, and the shelf of the band it is part of. */
interface Row { level: number, row: number, shelf: number }

/** What unfolds from one node into one cell: a grid of its own, beside those of other nodes in the same cell. */
interface Grid { tier: Tier, cell: string, chips: Placed[], columns: number }

/**
 * Places the pyramid as a table: a band per level, the higher level above, and a column per tier. Every declaration
 * stands in the cell of its level and its tier. What unfolds from one node into a cell is a grid, one or two side by
 * side, more in about as many columns as rows, and the grids of a cell stand side by side in the order of the tree. So
 * a declaration keeps its row and its place in its grid whatever unfolds, and grids move aside, never past one another.
 * The band of the entry level is a stack of shelves: an unfolded module frames one of its own across all columns, the
 * folded ones between two of those share one. The traces are routed last (`route`); the rows stand as far apart as
 * their traces need.
 */
export function layoutTree(root: TreeNode, entry: number): Placed[] {
    const placed: Placed[] = [];
    const rows = new Map<Placed, Row>();
    const grids: Grid[] = [];
    const put = (node: TreeNode, parent?: Placed): Placed => {
        const here: Placed = { node, x: 0, y: 0, width: SLOT, height: 2 * HALF, parent };
        placed.push(here);
        return here;
    };
    /** Stands these chips in the cells of their tiers, a grid in each, from a row of the band on, and gives how many rows that takes. */
    const stand = (chips: Placed[], level: number, shelf = 0, from = 0): number => {
        let depth = 0;
        for (const [tier, own] of Map.groupBy(chips, p => tierOf(p.node.score))) {
            const columns = own.length <= 2 ? own.length : Math.ceil(Math.sqrt(own.length));
            grids.push({ tier, cell: `${tier} ${level} ${shelf}`, chips: own, columns });
            own.forEach((chip, i) => rows.set(chip, { level, shelf, row: from + Math.floor(i / columns) }));
            depth = Math.max(depth, Math.ceil(own.length / columns));
        }
        return depth;
    };
    const unfold = (here: Placed) => {
        const next = (here.node.children ?? []).map(child => put(child, here));
        for (const [level, own] of Map.groupBy(next, p => p.node.level!)) stand(own, level);
        next.forEach(unfold);
    };

    const seed = put(root);
    const shelves: Placed[][] = [];
    for (const module of (root.children ?? []).map(child => put(child, seed))) {
        const last = shelves.at(-1);
        if (last && !module.node.children && !last[0].node.children) last.push(module);
        else shelves.push([module]);
    }
    const frames: { module: Placed, chips: Placed[] }[] = [];
    let row = 0;
    shelves.forEach((own, shelf) => {
        const [module] = own;
        if (!module.node.children) {
            row += stand(own, entry, shelf, row);
            return;
        }
        const chips = module.node.children.map(child => put(child, module));
        row += stand(chips, entry, shelf, row);
        chips.forEach(unfold);
        frames.push({ module, chips });
    });

    const cells = Map.groupBy(grids, grid => grid.cell);
    const widthOf = (cell: Grid[]) => cell.reduce((all, grid) => all + grid.columns * SLOT, 0);
    const widths = new Map(COLUMNS.map(tier => [tier, SLOT]));
    for (const cell of cells.values()) widths.set(cell[0].tier, Math.max(widths.get(cell[0].tier)!, widthOf(cell)));
    const whole = COLUMNS.reduce((all, tier) => all + widths.get(tier)! + GUTTER, 0);
    let edge = -whole / 2;
    seed.columns = COLUMNS.map(tier => {
        const left = edge;
        edge += widths.get(tier)! + GUTTER;
        return { tier, left, right: edge };
    });
    for (const cell of cells.values()) {
        const { left, right } = seed.columns.find(column => column.tier === cell[0].tier)!;
        let at = (left + right - widthOf(cell)) / 2;
        for (const { chips, columns } of cell) {
            chips.forEach((chip, i) => { chip.x = at + (i % columns + 0.5) * SLOT; });
            at += columns * SLOT;
        }
    }

    seed.bands = route(rows, entry);
    for (const { module, chips } of frames) {
        const ys = chips.map(chip => chip.y);
        const [top, bottom] = [Math.min(...ys) - HALF - FRAME, Math.max(...ys) + HALF + FRAME];
        Object.assign(module, { y: (top + bottom) / 2, width: whole - GUTTER / 2, height: bottom - top });
    }
    return placed;
}

interface Edge { from: Placed, to: Placed, join: boolean }
/** The stretches of the nets beside the one being routed, by channel, and where they pass each row, from left to right. */
interface Others { channels: Stretch[][], risers: number[][] }

/** Where a place stands in a sorted list, or would stand. */
function placeOf(sorted: number[], x: number): number {
    let [first, last] = [0, sorted.length];
    while (first < last) {
        const middle = (first + last) >> 1;
        if (sorted[middle] < x) first = middle + 1;
        else last = middle;
    }
    return first;
}

/** One net in one channel: where it comes in on the side of its start (`near`), where it leaves on the other side, to chips and through their row (`riser`). */
interface Stretch { row: number, channel: number, near: number, riser?: number, lo: number, hi: number, tops: number[], bottoms: number[], y: number }

/**
 * Routes the traces of a pyramid like those of a circuit board and gives every row its height. All that a
 * declaration leads to on one level is one net: it leaves the button of that level (`port`), beside the chip when the
 * button stands on the edge away from that level, and in the channel
 * before each row with one of its ends it runs along a track of its own, from which it ends in the chips of that row,
 * each end at a place of its own on the chip's edge, and passes the row through a gap between two chips. So no two
 * nets ever share a stretch; they cross at right angles only, and the tracks of a channel are ordered so that as few
 * cross as its ends allow. A channel is as high as its tracks need.
 */
function route(rows: Map<Placed, Row>, entry: number): Band[] {
    const chips = [...rows.keys()];
    const lines: { level: number, shelf: number, chips: Placed[] }[] = [];
    for (const level of [5, 4, 3, 2, 1]) {
        const own = [...Map.groupBy(chips.filter(p => rows.get(p)!.level === level), p => rows.get(p)!.row)].sort(([a], [b]) => level > entry ? b - a : a - b);
        if (!own.length) lines.push({ level, shelf: 0, chips: [] });
        for (const [, line] of own) lines.push({ level, shelf: rows.get(line[0])!.shelf, chips: line.sort((a, b) => a.x - b.x) });
    }
    const at = new Map(lines.flatMap((line, row) => line.chips.map(chip => [chip, row] as const)));
    const spans = lines.map(line => gaps(line.chips));
    const drawn = new Map(chips.map(p => [p.node.qn!, p]));
    const edges: Edge[] = [
        ...chips.filter(p => p.parent?.node.type === 'element').map(p => ({ from: p.parent!, to: p, join: false })),
        ...chips.flatMap(p => (p.node.links ?? []).flatMap(qn => drawn.has(qn) ? [{ from: p, to: drawn.get(qn)!, join: true }] : []))
    ].filter(e => at.get(e.from) !== at.get(e.to));
    const towards = (e: Edge) => Math.sign(at.get(e.to)! - at.get(e.from)!);
    const pins = new Map<Edge, number>();
    for (const into of Map.groupBy(edges, e => `${e.to.node.id} ${towards(e)}`).values()) {
        const pitch = Math.min(PIN, (2 * WIDE - 40) / into.length);
        into.sort((a, b) => a.from.x - b.from.x).forEach((e, i) => pins.set(e, e.to.x + (i - (into.length - 1) / 2) * pitch));
    }
    const start = (e: Edge) => port(e.from.node.level!, e.to.node.level!);
    /** Whether the button of a net stands on the edge away from where it leads, so that it passes its own chip. */
    const around = (e: Edge) => start(e).y !== towards(e) * HALF;
    /** Where a net comes to its first channel. */
    const leave = (e: Edge) => e.from.x + start(e).x + (around(e) ? Math.sign(start(e).x) * (INSET + ASIDE) : 0);
    /** Where nets pass beside their own chips, by row: no other net passes the row there. */
    const besides = lines.map((): number[] => []);
    for (const [row, own] of Map.groupBy(edges.filter(around), e => at.get(e.from)!)) besides[row] = [...new Set(own.map(leave))].sort((a, b) => a - b);
    /** One net through its channels, past each row where it is nearest to `want`, or else on the shortest way. Channel `i` lies above row `i`. */
    const run = (net: Edge[], others: Others, want?: number): Stretch[] => {
        const d = towards(net[0]);
        const ends = net.map(e => at.get(e.to)!);
        const last = d < 0 ? Math.min(...ends) : Math.max(...ends);
        let x = leave(net[0]);
        const stretches: Stretch[] = [];
        for (let row = at.get(net[0].from)! + d; row !== last + d; row += d) {
            const here = net.filter(e => at.get(e.to) === row).map(e => pins.get(e)!);
            const further = net.filter(e => (at.get(e.to)! - row) * d > 0).map(e => pins.get(e)!);
                        const riser = further.length ? gap(spans[row], others.risers[row], want ?? x, want ?? Math.max(Math.min(...further), Math.min(x, Math.max(...further)))) : undefined;
            const far = riser === undefined ? here : [...here, riser];
            stretches.push({ row, channel: Math.max(row, row - d), near: x, riser, lo: Math.min(x, ...far), hi: Math.max(x, ...far), tops: d < 0 ? far : [x], bottoms: d < 0 ? [x] : far, y: 0 });
            x = riser ?? x;
        }
        return stretches;
    };
    /** What a net costs beside the others: the crossings no order of the tracks avoids, then its length; once past `most` it is out of the race and not weighed further. */
    const weigh = (stretches: Stretch[], others: Others, most: number) => {
        let all = 0;
        for (const s of stretches) {
            all += s.hi - s.lo;
            for (const o of others.channels[s.channel]) {
                if (all >= most) return all;
                all += CROSSING * Math.min(cost(s, o), cost(o, s));
            }
        }
        return all;
    };
    const nets = [...Map.groupBy(edges, e => `${e.from.node.id} ${e.to.node.level}`).values()].sort((a, b) => b.length - a.length).map(net => ({ net, d: towards(net[0]), stretches: [] as Stretch[] }));
    // every net in turn on the way that costs the least beside the others, twice over so the first ones meet the last, unless there are too many rows for that
    const turns = lines.length > MANY ? 1 : 3;
    const others: Others = { channels: lines.map(() => []), risers: besides };
    for (let turn = 0; turn < turns; turn++) for (const one of nets) {
        for (const s of one.stretches) {
            others.channels[s.channel].splice(others.channels[s.channel].indexOf(s), 1);
            if (s.riser !== undefined) others.risers[s.row].splice(placeOf(others.risers[s.row], s.riser), 1);
        }
        const passed = new Set(run(one.net, others).map(s => s.row));
        // the gaps beside the chips of the rows it passes near its ends, as far out as one crossing less is worth
        const xs = [leave(one.net[0]), ...one.net.map(e => pins.get(e)!)];
        const near = (x: number) => xs.some(end => Math.abs(x - end) <= CROSSING + WIDE);
        const beside = lines.flatMap((line, row) => passed.has(row) ? line.chips.flatMap(c => [c.x - WIDE - TRACK, c.x + WIDE + TRACK]) : []).filter(near);
        let [best, least] = [one.stretches, Infinity];
        for (const want of new Set([undefined, ...xs, ...beside])) {
            const way = run(one.net, others, want);
            const weight = weigh(way, others, least);
            if (weight < least) [best, least] = [way, weight];
        }
        one.stretches = best;
        for (const s of best) {
            others.channels[s.channel].push(s);
            if (s.riser !== undefined) others.risers[s.row].splice(placeOf(others.risers[s.row], s.riser), 0, s.riser);
        }
    }
    const channels: Stretch[][] = lines.map((_, i) => nets.flatMap(n => n.stretches.filter(s => s.channel === i)));

    // the tracks of every channel, and with them how far its two rows stand apart
    const ys = [0];
    for (let row = 1; row < lines.length; row++) {
        const tracks = ordered(channels[row].filter(s => s.hi > s.lo));
        const together = lines[row].level === lines[row - 1].level && lines[row].shelf === lines[row - 1].shelf;
        const height = Math.max(together ? WITHIN : ROW - 2 * HALF, 2 * PAD + (tracks.length - 1) * TRACK);
        const top = ys[row - 1] + HALF;
        tracks.forEach((track, i) => track.forEach(s => s.y = top + (height - (tracks.length - 1) * TRACK) / 2 + i * TRACK));
        for (const s of channels[row]) if (s.hi === s.lo) s.y = top + height / 2;
        ys.push(top + height + HALF);
    }
    const zero = ys[lines.findIndex(line => line.level === entry)];
    for (const [chip, row] of at) chip.y = ys[row] - zero;
    for (const s of channels.flat()) s.y -= zero;

    for (const chip of chips) [chip.route, chip.joins] = [undefined, undefined];
    for (const { net, d, stretches } of nets) {
        for (const e of net) {
            const points: Point[] = [[e.from.x + start(e).x, e.from.y + start(e).y]];
            if (around(e)) points.push([leave(e), e.from.y + start(e).y]);
            for (const s of stretches) {
                const ends = s.row === at.get(e.to);
                points.push([s.near, s.y], [ends ? pins.get(e)! : s.riser!, s.y]);
                if (ends) break;
            }
            points.push([pins.get(e)!, e.to.y - d * HALF]);
            if (e.join) (e.from.joins ??= []).push({ to: e.to.node.id, points });
            else e.to.route = points;
        }
    }

    return [1, 2, 3, 4, 5].map(level => {
        const [first, last] = [lines.findIndex(line => line.level === level), lines.findLastIndex(line => line.level === level)];
        const between = (row: number) => (ys[row - 1] + ys[row]) / 2 - zero;
        return { level, y: ys[level > entry ? last : first] - zero, top: first ? between(first) : ys[0] - zero - ROW / 2, bottom: last < lines.length - 1 ? between(last + 1) : ys[last] - zero + ROW / 2 };
    });
}

/**
 * The relations of one declaration to others of its band, drawn over a placed pyramid without moving anything: one net
 * that leaves the lower edge of its chip, or the upper one towards rows above, runs right beside the rows, nearer to
 * them than any trace, and passes a row through a gap between its chips. A chip of its own row is reached from below.
 */
export function relate(placed: Placed[], from: Placed, to: Placed[]): { to: string, points: Point[] }[] {
    const chips = placed.filter(p => p.node.type === 'element' || (p.node.type === 'module' && !p.node.children));
    const rows = [...Map.groupBy(chips, p => p.y)].sort(([a], [b]) => a - b).map(([y, own]) => ({ y, spans: gaps(own.sort((a, b) => a.x - b.x)) }));
    const uprights = placed.flatMap(p => [p.route ?? [], ...(p.joins ?? []).map(join => join.points)])
        .flatMap(points => points.slice(1).flatMap(([x, y], i) => x === points[i][0] ? [{ x, top: Math.min(y, points[i][1]), bottom: Math.max(y, points[i][1]) }] : []));
    const taken = (a: number, b: number) => uprights.filter(u => u.top < Math.max(a, b) && u.bottom > Math.min(a, b)).map(u => u.x).sort((a, b) => a - b);
    const rowOf = (p: Placed) => rows.findIndex(row => row.y === p.y);
    const start = rowOf(from);
    return to.map(end => {
        const goal = rowOf(end);
        const d = goal < start ? -1 : 1;
        let [x, y] = [from.x, from.y + d * (HALF + BESIDE)];
        const points: Point[] = [[x, from.y + d * HALF], [x, y]];
        for (let row = start + d; (goal - row) * d > 0; row += d) {
            const next = rows[row].y + d * (HALF + BESIDE);
            const riser = gap(rows[row].spans, taken(y, next), x, end.x);
            points.push([riser, y], [riser, next]);
            [x, y] = [riser, next];
        }
        const edge = end.y + (goal === start ? HALF : -d * HALF);
        const pin = gap([{ lo: end.x - WIDE + 20, hi: end.x + WIDE - 20 }], taken(y, edge), end.x, end.x);
        points.push([pin, y], [pin, edge]);
        return { to: end.node.id, points };
    });
}

/** The free spans of a row, left to right: before, between and after its chips, a track away from them. */
function gaps(chips: Placed[]): Span[] {
    const edges = [-Infinity, ...chips.flatMap(c => [c.x - WIDE - TRACK, c.x + WIDE + TRACK]), Infinity];
    return Array.from({ length: edges.length / 2 }, (_, i) => ({ lo: edges[2 * i], hi: edges[2 * i + 1] }));
}

interface Span { lo: number, hi: number }

/**
 * Where a net passes a row: in a gap between two of its chips or beside them, at the free place that takes it the
 * least out of its way from `x` towards `goal`, apart from the nets that pass there already (`taken`, sorted). The gaps between `x`
 * and `goal` are searched first, then outwards until a gap lies farther away than the best place found.
 */
function gap(spans: Span[], taken: number[], x: number, goal: number): number {
    const free = (at: number) => {
        const next = placeOf(taken, at);
        return !(taken[next] - at < TRACK) && !(at - taken[next - 1] < TRACK);
    };
    const away = (at: number) => Math.abs(at - x) + Math.abs(at - goal);
    const outside = (want: number, { lo, hi }: Span) => Math.max(0, lo - want, want - hi);
    const far = (span: Span) => outside(x, span) + outside(goal, span) > away(best);
    let best = NaN;
    const search = ({ lo, hi }: Span) => {
        for (const want of [x, goal, lo, hi].filter(Number.isFinite)) {
            const start = Math.max(lo, Math.min(hi, want));
            for (let k = 0; start + k * TRACK <= hi || start - k * TRACK >= lo; k++) {
                const at = [start + k * TRACK, start - k * TRACK].find(c => c >= lo && c <= hi && free(c));
                if (at === undefined) continue;
                if (!(away(at) >= away(best))) best = at;
                break;
            }
        }
    };
    const [a, b] = [Math.min(x, goal), Math.max(x, goal)];
    let [first, last] = [0, spans.length];
    while (first < last) {
        const middle = (first + last) >> 1;
        if (spans[middle].hi < a) first = middle + 1;
        else last = middle;
    }
    let next = first;
    for (; next < spans.length && spans[next].lo <= b; next++) search(spans[next]);
    for (let i = first - 1; i >= 0 && !far(spans[i]); i--) search(spans[i]);
    for (let i = next; i < spans.length && !far(spans[i]); i++) search(spans[i]);
    return best;
}

/**
 * What one stretch above another in a channel costs: every end it has below within the other's reach and every end
 * the other has above within its own cross, and far more when such two ends would run into each other.
 */
function cost(above: Stretch, below: Stretch): number {
    // stretches apart have no ends within the other's reach
    if (above.hi + TRACK < below.lo || below.hi + TRACK < above.lo) return 0;
    let [sum, clash] = [0, false];
    for (const x of above.bottoms) {
        if (x > below.lo && x < below.hi) sum++;
        for (const y of below.tops) clash ||= Math.abs(x - y) < TRACK - 2;
    }
    for (const x of below.tops) if (x > above.lo && x < above.hi) sum++;
    return clash ? sum + 1000 : sum;
}

/** The stretches of one channel on their tracks from top to bottom, ordered so that as few as possible cross. Stretches that stay apart share a track. */
function ordered(stretches: Stretch[]): Stretch[][] {
    let order = [...stretches].sort((a, b) => a.lo - b.lo || a.hi - b.hi);
    // each one moved to where it costs the least beside the rest, until none moves
    for (let turn = 0, moved = true; moved && turn < 8; turn++) {
        moved = false;
        for (const s of [...order]) {
            const now = order.indexOf(s);
            const rest = order.filter(o => o !== s);
            // what s costs at place i: with the rest before it above, the rest from i on below
            const costs = [rest.reduce((sum, o) => sum + cost(s, o), 0)];
            rest.forEach((o, i) => costs.push(costs[i] + cost(o, s) - cost(s, o)));
            const least = Math.min(...costs);
            if (least >= costs[now]) continue;
            const best = costs.indexOf(least);
            moved = true;
            order = [...rest.slice(0, best), s, ...rest.slice(best)];
        }
    }
    const tracks: Stretch[][] = [];
    for (const s of order) {
        if (tracks.at(-1)?.every(t => s.lo > t.hi + 2 * TRACK || t.lo > s.hi + 2 * TRACK)) tracks.at(-1)!.push(s);
        else tracks.push([s]);
    }
    return tracks;
}

export interface PlacedFlow {
    width: number;
    height: number;
    /** Centered on `x`, `y`. */
    nodes: { node: FlowNode, x: number, y: number, width: number, height: number }[];
    /** The label at `x`, `y`: centered, or beside its edge starting or ending there. */
    edges: { edge: FlowEdge, path: string, x: number, y: number, anchor?: 'start' | 'end', back?: boolean, bundle?: boolean }[];
    /** The initial pseudostate of a state diagram, and where its arrow ends. */
    initial?: { x: number, y: number, to: Point };
}

/** The width of one character of the flowchart's 12px monospace labels. */
const CHAR = 7.3;
/** Between two nodes of a rank, and from one rank to the next. */
const GAP = 56;
const RANK = 110;
const MARGIN = 24;

/**
 * Places a flowchart top down: each node one rank below the first node that leads to it, the starts on top. Edges run
 * in straight segments with right angle corners: one downwards leaves the bottom of its node and turns in the gap below
 * it; one back up, within its rank or to its own node leaves and enters on the right, beyond both nodes.
 */
export function layoutFlow(flow: Flow): PlacedFlow {
    const rank = new Map<string, number>();
    const rows: string[][] = [];
    const visit = (id: string, at: number) => {
        if (rank.has(id)) return;
        rank.set(id, at);
        (rows[at] ??= []).push(id);
        for (const edge of flow.edges.filter(e => e.from === id)) visit(edge.to, at + 1);
    };
    const leads = (id: string) => flow.edges.some(e => e.to === id && e.from !== id);
    [...flow.nodes.filter(n => !leads(n.id)), ...flow.nodes].forEach(n => visit(n.id, 0));
    const x = new Map<string, number>();
    const size = new Map(flow.nodes.map(n => [n.id, { width: textWidth(n, 32), height: n.note ? 46 : 32 }]));
    rows.forEach((row, r) => {
        const below = (id: string) => flow.edges.filter(e => e.to === id && rank.get(e.from)! < r).map(e => x.get(e.from)!);
        const order = r ? [...row].sort((a, b) => mean(below(a)) - mean(below(b))) : row;
        let left = -(order.reduce((sum, id) => sum + size.get(id)!.width, 0) + GAP * (order.length - 1)) / 2;
        for (const id of order) {
            x.set(id, left + size.get(id)!.width / 2);
            left += size.get(id)!.width + GAP;
        }
    });
    const nodes = flow.nodes.map(node => ({ node, x: x.get(node.id)!, y: rank.get(node.id)! * RANK, ...size.get(node.id)! }));
    const at = new Map(nodes.map(n => [n.node.id, n]));
    const parallel = new Map<string, number>();
    const edges = flow.edges.map(edge => {
        const [from, to] = [at.get(edge.from)!, at.get(edge.to)!];
        const key = `${edge.from} ${edge.to}`;
        const k = parallel.get(key) ?? 0;
        parallel.set(key, k + 1);
        const points: [number, number][] = to.y > from.y
            ? [[from.x, from.y + from.height / 2], [from.x, from.y + RANK / 2], [to.x, from.y + RANK / 2], [to.x, to.y - to.height / 2]]
            : aside(from, to, k);
        // On the segment no other edge shares: into the target downwards, the outer one aside.
        const [[x1, y1], [x2, y2]] = to.y > from.y ? points.slice(2) : points.slice(1, 3);
        return { edge, points, x: (x1 + x2) / 2, y: (y1 + y2) / 2 + k * 16 };
    });
    const xs = [
        ...nodes.flatMap(n => [n.x - n.width / 2, n.x + n.width / 2]),
        ...edges.flatMap(e => [e.x - textWidth(e.edge, 12) / 2, e.x + textWidth(e.edge, 12) / 2, ...e.points.map(([px]) => px)])
    ];
    const [left, right] = [Math.min(...xs) - MARGIN, Math.max(...xs) + MARGIN];
    const [top, bottom] = [-RANK / 2, (rows.length - 1) * RANK + RANK / 2];
    return {
        width: right - left, height: bottom - top,
        nodes: nodes.map(n => ({ ...n, x: n.x - left, y: n.y - top })),
        edges: edges.map(({ edge, points, x, y }) => {
            return { edge, path: `M ${points.map(([px, py]) => `${px - left} ${py - top}`).join(' L ')}`, x: x - left, y: y - top };
        })
    };
}

export type Box = { x: number, y: number, width: number, height: number };

/** From the right side of one node to the right side of another, out beyond both; a loop to its own node enters below where it leaves. */
function aside(from: Box, to: Box, k: number): [number, number][] {
    const [start, end] = [from.x + from.width / 2, to.x + to.width / 2];
    const out = Math.max(start, end) + (from === to ? 28 : 56) + k * 24;
    const [y1, y2] = from === to ? [from.y - 6, from.y + 6] : [from.y, to.y];
    return [[start, y1], [out, y1], [out, y2], [end, y2]];
}

function mean(values: number[]): number {
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

function textWidth({ label = '', note = '' }: { label?: string, note?: string }, padding: number): number {
    return Math.max(label.length, note.length * 0.9) * CHAR + padding;
}

/** A shape of a process, centered on `x`, `y`: an event, a gateway or a task with its label in `lines`. */
export interface ProcessShape {
    id: string;
    type: 'start' | 'end' | 'gateway' | ProcessStep['type'] | ProcessBranch['type'];
    x: number;
    y: number;
    width: number;
    height: number;
    label?: string;
    lines?: string[];
    note?: string;
    qn?: string;
}

export interface PlacedProcess {
    /** The view box of the drawing and the pool in it; the main row of the process stands at y 0. */
    box: Box;
    pool: Box;
    shapes: ProcessShape[];
    /** The sequence flows, with the name of the special case one stands for where its label starts. */
    flows: { from: string, path: string, label?: string, x?: number, y?: number, qn?: string }[];
}

const TASK = { width: 150, height: 64 };
/** The radius of an event, and of one on the border of a task. */
const EVENT = 18;
const BOUNDARY = 11;
const STEP_GAP = 44;
/** From the main row down to the row of the special cases. */
const BRANCH = 130;
/** The band at the left of the pool that names it. */
export const POOL_HEADER = 30;

/**
 * Places a use case as a BPMN process from left to right in one pool: the start event, the steps in one row, the end
 * event. An error handler leaves a boundary event on the bottom of its task and a timeout leaves the event based
 * gateway before the awaited event; both lead to their task in the row below, which no flow leaves.
 */
export function layoutProcess(process: Process): PlacedProcess {
    const shapes: ProcessShape[] = [];
    const flows: PlacedProcess['flows'] = [];
    const put = (shape: ProcessShape) => { shapes.push(shape); return shape; };
    const task = (of: ProcessTask, x: number, y: number) => put({ ...of, x, y, ...TASK, lines: wrap(of.label, 17) });
    const event = (id: string, type: ProcessShape['type'], x: number, y: number, label?: string, qn?: string) => put({ id, type, x, y, width: 2 * EVENT, height: 2 * EVENT, label, qn });
    const span = (label: string) => Math.max(2 * EVENT, textWidth({ label }, 0));
    const flow = (from: string, points: Point[], label?: Partial<PlacedProcess['flows'][number]>) => flows.push({ from, path: `M ${points.map(p => p.join(' ')).join(' L ')}`, ...label });
    const starts = process.by.length ? `by ${process.by.join(', ')}` : '';
    let last = event(`${process.qn}#start`, 'start', span(starts) / 2, 0, starts);
    let left = span(starts) + STEP_GAP;
    const follow = (shape: ProcessShape) => {
        flow(last.id, [[last.x + last.width / 2, 0], [shape.x - shape.width / 2, 0]]);
        last = shape;
    };
    for (const step of process.steps) {
        let right = left;
        if (step.type === 'message') {
            const [timeout] = step.branches;
            if (timeout) {
                const gateway = put({ id: `${step.id}.gateway`, type: 'gateway', x: left + 20, y: 0, width: 40, height: 40 });
                follow(gateway);
                const timer = event(timeout.id, 'timer', gateway.x, BRANCH, timeout.label);
                const then = task(timeout.task, timer.x + EVENT + STEP_GAP + TASK.width / 2, BRANCH);
                flow(gateway.id, [[gateway.x, 20], [gateway.x, BRANCH - EVENT]]);
                flow(timer.id, [[timer.x + EVENT, BRANCH], [then.x - TASK.width / 2, BRANCH]]);
                left = gateway.x + 20 + STEP_GAP;
                right = then.x + TASK.width / 2;
            }
            follow(event(step.id, 'message', left + span(step.label) / 2, 0, step.label, step.qn));
            right = Math.max(right, left + span(step.label));
        } else {
            const main = task(step, left + TASK.width / 2, 0);
            follow(main);
            step.branches.forEach((branch, i) => {
                const error = put({ id: branch.id, type: 'error', x: left + 28 + i * 30, y: TASK.height / 2, width: 2 * BOUNDARY, height: 2 * BOUNDARY, qn: branch.qn });
                const then = task(branch.task, main.x + i * (TASK.width + STEP_GAP), BRANCH);
                const top = BRANCH - TASK.height / 2;
                // each on a track of its own, the one that runs farthest on top, so none crosses another
                const track = top - 22 - i * 8;
                flow(error.id, [[error.x, error.y + BOUNDARY], [error.x, track], [then.x, track], [then.x, top]], { label: branch.label, x: then.x + 6, y: top - 6, qn: branch.qn });
            });
            right = left + Math.max(1, step.branches.length) * (TASK.width + STEP_GAP) - STEP_GAP;
        }
        left = right + STEP_GAP;
    }
    follow(event(`${process.qn}#end`, 'end', left + EVENT, 0));
    const branched = shapes.some(s => s.y === BRANCH);
    const right = Math.max(...shapes.map(s => s.x + Math.max(s.width, s.label ? span(s.label) : 0) / 2), ...flows.map(f => f.label ? f.x! + textWidth(f, 0) : 0));
    const [top, bottom] = [-TASK.height / 2 - MARGIN, (branched ? BRANCH + TASK.height / 2 : EVENT + 20) + MARGIN];
    const pool = { x: -MARGIN - POOL_HEADER, y: top, width: right + 2 * MARGIN + POOL_HEADER, height: bottom - top };
    return { pool, box: { x: pool.x - MARGIN, y: pool.y - MARGIN, width: pool.width + 2 * MARGIN, height: pool.height + 2 * MARGIN }, shapes, flows };
}

/** A text in lines of about `chars` characters, broken between words; what does not fit in three lines is cut. */
function wrap(text: string, chars: number): string[] {
    const lines: string[] = [];
    for (const word of text.split(' ').map(w => w.length > chars ? `${w.slice(0, chars - 1)}…` : w)) {
        if (lines.length && `${lines.at(-1)} ${word}`.length <= chars) lines[lines.length - 1] += ` ${word}`;
        else lines.push(word);
    }
    return lines.length > 3 ? [...lines.slice(0, 2), `${lines[2].slice(0, chars - 1)}…`] : lines;
}

/** A chip of the use case diagram: its centre and half its width and height, as the chips of the level canvas. */
export interface UseCaseChip extends DiagramElement {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** A line from a use case to what it includes or its flow offers: the arrow as an SVG path and its label, which stands before the arrow head. */
export interface UseCaseJoin {
    from: string;
    to: string;
    /** The flow whose pages offer the action; an include has none. */
    flow?: DiagramElement;
    path: string;
    text: string;
    label: Point;
    /** Half the width of the label. */
    half: number;
}

export interface PlacedUseCases {
    width: number;
    height: number;
    /** The system boundary around the use cases. */
    boundary: Box;
    actors: UseCaseChip[];
    useCases: (UseCaseChip & { subfunction?: boolean })[];
    /** A curve from the right edge of the actor to the left edge of the use case or action. */
    associations: { actor: string, useCase: string, from: Point, to: Point, path: string }[];
    includes: UseCaseJoin[];
    offers: UseCaseJoin[];
}

const GOAL_ROW = 100;
const ACTOR_ROW = 64;
const SUB_ROW = 72;
const CHIP_HALF = 26;
/** Room around the name. */
const CHIP_PAD = 40;
/** Between the trunks of two use cases that run down beside the same rows. */
const LANE = 14;
/** Between a label and the chip its arrow ends at, and between a label and the nearest trunk. */
const HEAD = 16;
const LABEL_GAP = 6;

/** Half the width of a chip that fits the longest of the labels. */
function chipHalf(labels: string[], least: number): number {
    return Math.max(least, ...labels.map(l => (l.length * 7.6 + CHIP_PAD) / 2));
}

/** A curve that leaves and enters horizontally. */
function sCurve([x1, y1]: Point, [x2, y2]: Point): string {
    const mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
}

/**
 * Places a use case diagram inside the system boundary. What an actor reaches stands in one column: a use case, right
 * below it what it includes or its flow offers, then the actions actors run on their own. An action only a use case
 * leads to stands in a column to the right, beside that use case. The actors are a list left of the boundary, in their
 * order, so no association runs through a chip. A line to a chip of the same column runs down a trunk beside it,
 * every use case on a trunk of its own, and each label stands before its arrow head, so no two labels meet.
 */
export function layoutUseCases(diagram: UseCaseDiagram): PlacedUseCases {
    const joins = [...diagram.includes.map(i => ({ ...i, text: 'include' })), ...diagram.offers.map(o => ({ ...o, text: o.flow.label }))]
        .map(j => ({ ...j, half: j.text.length * 3.4 + 10 }));
    const reached = new Set(diagram.associations.map(a => a.useCase));
    const front = diagram.useCases.filter(u => !u.subfunction || reached.has(u.qn));
    const back = diagram.useCases.filter(u => !front.includes(u));
    const order: typeof front = [];
    const visit = (u: typeof front[number]) => {
        if (order.includes(u)) return;
        order.push(u);
        joins.filter(j => j.from === u.qn).forEach(j => { const to = front.find(f => f.qn === j.to); if (to) visit(to); });
    };
    [...front.filter(f => !f.subfunction && !joins.some(j => j.to === f.qn)), ...front].forEach(visit);
    /** The first in the column that leads to an action of the right column, which stands beside it. */
    const beside = (u: typeof front[number]) => back.filter(b => order.find(o => joins.some(j => j.from === o.qn && j.to === b.qn)) === u);

    const [actorW, frontW, backW] = [chipHalf(diagram.actors.map(a => a.label), 90), chipHalf(front.map(f => f.label), 110), chipHalf(back.map(u => u.label), 90)];
    const actorX = MARGIN + actorW;
    // the more an actor reaches, the more room its fan of curves gets
    const left = actorX + actorW + 80 + Math.min(200, 6 * front.length);
    const frontX = left + 40 + frontW;
    const top = MARGIN + 24 + 40 + CHIP_HALF;
    const useCases: PlacedUseCases['useCases'] = [];
    let y = top;
    for (const u of order) {
        const subs = beside(u);
        useCases.push({ ...u, x: frontX, y, w: frontW, h: CHIP_HALF });
        subs.forEach((b, i) => useCases.push({ ...b, x: 0, y: y + i * SUB_ROW, w: backW, h: CHIP_HALF }));
        y += Math.max(u.subfunction ? SUB_ROW : GOAL_ROW, subs.length * SUB_ROW);
    }
    const at = new Map(useCases.map(u => [u.qn, u]));

    // a trunk per use case that leads to chips of its own column, in the first lane that is free beside its rows
    const edge = frontX + frontW;
    const within = joins.filter(j => at.get(j.to)!.x === frontX);
    const lanes: number[] = [];
    const laneOf = new Map<string, number>();
    for (const u of order.filter(o => within.some(j => j.from === o.qn))) {
        const ys = [at.get(u.qn)!.y, ...within.filter(j => j.from === u.qn).map(j => at.get(j.to)!.y)];
        const lane = [...lanes, -Infinity].findIndex(end => end < Math.min(...ys));
        lanes[lane] = Math.max(...ys);
        laneOf.set(u.qn, lane);
    }
    /** The room the labels of the lines into one chip need side by side, for the chip with the most. */
    const room = (lines: typeof joins) => Math.max(0, ...lines.map(l => lines.filter(o => o.to === l.to).reduce((sum, o) => sum + 2 * o.half + LABEL_GAP, 0)));
    const stub = HEAD + room(within) + HEAD;
    const trunks = edge + stub + lanes.length * LANE;
    const reach = HEAD + room(joins.filter(j => !within.includes(j))) + HEAD;
    const backX = trunks + 60 + reach + backW;
    for (const u of useCases) if (u.x === 0) u.x = backX;

    const taken = new Map<string, number>();
    const placedJoins: UseCaseJoin[] = joins.map(j => {
        const [from, to] = [at.get(j.from)!, at.get(j.to)!];
        // a second label of the same chip stands beside the first
        const before = HEAD + (taken.get(j.to) ?? 0) + j.half;
        taken.set(j.to, before + j.half + LABEL_GAP - HEAD);
        if (to.x === backX) {
            const end = to.x - to.w;
            return { ...j, path: `${sCurve([edge, from.y], [end - reach, to.y])} H ${end}`, label: [end - before, to.y] };
        }
        const trunk = edge + stub + laneOf.get(j.from)! * LANE;
        const turn = Math.sign(to.y - from.y) * 8;
        return { ...j, path: `M ${edge} ${from.y} H ${trunk - 8} Q ${trunk} ${from.y}, ${trunk} ${from.y + turn} V ${to.y - turn} Q ${trunk} ${to.y}, ${trunk - 8} ${to.y} H ${edge}`, label: [edge + before, to.y] };
    });

    const bottom = Math.max(top, ...useCases.map(u => u.y + u.h)) + 40;
    const right = (back.length ? backX + backW : trunks) + 40;
    const boundary = { x: left, y: MARGIN + 24, width: right - left, height: bottom - MARGIN - 24 };
    const actors = diagram.actors.map((a, row) => ({ ...a, x: actorX, y: top + row * ACTOR_ROW, w: actorW, h: CHIP_HALF }));
    return {
        width: right + MARGIN,
        height: Math.max(bottom, ...actors.map(a => a.y + a.h)) + MARGIN, boundary, actors, useCases,
        associations: diagram.associations.map(a => {
            const [actor, useCase] = [actors.find(x => x.qn === a.actor)!, at.get(a.useCase)!];
            const [from, to]: Point[] = [[actor.x + actor.w, actor.y], [useCase.x - useCase.w, useCase.y]];
            return { ...a, from, to, path: sCurve(from, to) };
        }),
        includes: placedJoins.filter(j => !j.flow),
        offers: placedJoins.filter(j => j.flow)
    };
}

const STATE_RANK = 190;
const STATE_GAP = 200;
const STATE_HEIGHT = 48;

/** From how many states on one trigger into one state a transition is drawn once, as a bundle beside its target. */
const BUNDLE = 4;
/** Into how many states a trigger leads before it says nothing about their order, such as a rollback. */
const SPREAD = 3;

/**
 * Places a state diagram top down: the initial state on top with the initial pseudostate above it, every state below
 * all states that lead to it (a transition that closes a cycle does not count), the final states at the bottom.
 * Transitions between the same two states are one curve with all their triggers. A trigger that leads into one state
 * from `BUNDLE` states or more, or into `SPREAD` states or more, is one short arrow beside its target, which names
 * where it comes from, and does not rank. A transition is a curve from border to border: straight to the next rank,
 * on a lane of its own on the left when it passes other ranks, on the right when it leads back up.
 */
export function layoutStates(flow: Flow): PlacedFlow {
    const initial = flow.nodes.find(n => n.tag === 'initial');
    const spread = new Map([...Map.groupBy(flow.edges.filter(e => e.from !== e.to), e => e.label)].map(([trigger, group]) => [trigger, new Set(group.map(e => e.to)).size]));
    const into = Map.groupBy(flow.edges.filter(e => e.from !== e.to || spread.get(e.label)! >= SPREAD), e => `${e.label} ${e.to}`);
    const bundles = [...into.values()].filter(group => spread.get(group[0].label)! >= SPREAD || new Set(group.map(e => e.from)).size >= BUNDLE);
    const bundled = new Set(bundles.flat());
    const label = new Map(flow.nodes.map(n => [n.id, n.label]));
    // transitions between the same two states are one edge
    const drawn = [...Map.groupBy(flow.edges.filter(e => !bundled.has(e)), e => `${e.from} ${e.to}`).values()].map((group): FlowEdge => ({
        ...group[0], label: [...new Set(group.map(e => e.label).filter(Boolean))].join(', ') || undefined,
        note: [...new Set(group.map(e => e.note).filter(Boolean))].join(' · ') || undefined
    }));
    const sources = (group: FlowEdge[]) => [...new Set(group.map(e => label.get(e.from) ?? e.from))];
    const stubText = (group: FlowEdge[]) => `${group[0].label ?? ''} · from ${sources(group).length > 2 ? `${sources(group).length} states` : sources(group).join(', ')}`;
    // a bundle of a trigger with one outcome still says that its target comes later
    const ranking = [...drawn, ...bundles.filter(group => spread.get(group[0].label)! < SPREAD).flat().filter(e => e.from !== e.to)];
    // a depth first walk in the order of the declarations finds the transitions that lead back
    const back = new Set<FlowEdge>();
    const state = new Map<string, 'open' | 'done'>();
    const sorted: string[] = [];
    const walk = (id: string) => {
        state.set(id, 'open');
        for (const e of ranking.filter(e => e.from === id && e.to !== id)) {
            if (state.get(e.to) === 'open') back.add(e);
            else if (!state.has(e.to)) walk(e.to);
        }
        state.set(id, 'done');
        sorted.unshift(id);
    };
    for (const node of [...(initial ? [initial] : []), ...flow.nodes]) if (!state.has(node.id)) walk(node.id);
    const rank = new Map<string, number>(sorted.map(id => [id, 0]));
    for (const id of sorted) for (const e of ranking.filter(e => e.from === id && e.to !== id && !back.has(e))) rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1));
    const leaves = (id: string) => ranking.filter(e => e.from === id && e.to !== id);
    // a state nothing leads to stands right above where it leads
    for (const id of [...sorted].reverse()) {
        if (id === initial?.id || ranking.some(e => e.to === id && e.from !== id && !back.has(e)) || !leaves(id).length) continue;
        rank.set(id, Math.max(0, Math.min(...leaves(id).map(e => rank.get(e.to)!)) - 1));
    }
    const last = Math.max(0, ...rank.values());
    const finals = flow.nodes.filter(n => !leaves(n.id).length && rank.get(n.id)! > 0);
    const bottom = finals.length && finals.some(n => rank.get(n.id)! < last) ? last + 1 : last;
    for (const node of finals) rank.set(node.id, bottom);
    const rows: string[][] = [];
    for (const id of sorted) (rows[rank.get(id)!] ??= []).push(id);
    for (let r = 0; r < rows.length; r++) rows[r] ??= [];
    const size = new Map(flow.nodes.map(n => [n.id, { width: Math.max(120, n.label.length * 9 + 48), height: STATE_HEIGHT }]));
    const x = new Map<string, number>();
    rows.forEach((row, r) => {
        const above = (id: string) => drawn.filter(e => e.to === id && (rank.get(e.from) ?? r) < r).map(e => x.get(e.from)!);
        const ordered = r ? [...row].sort((a, b) => mean(above(a)) - mean(above(b))) : row;
        // a state keeps room for its own loop on the left and its bundles on the right
        const left = (id: string) => size.get(id)!.width / 2 + (drawn.some(e => e.from === id && e.to === id) ? 80 + textWidth(drawn.find(e => e.from === id && e.to === id)!, 0) : 0);
        const right = (id: string) => size.get(id)!.width / 2 + Math.max(0, ...bundles.filter(g => g[0].to === id).map(g => 48 + textWidth({ label: stubText(g) }, 0) * 1.15));
        let at = -(ordered.reduce((sum, id) => sum + left(id) + right(id), 0) + STATE_GAP * (ordered.length - 1)) / 2;
        for (const id of ordered) { x.set(id, at + left(id)); at += left(id) + right(id) + STATE_GAP; }
    });
    const nodes = flow.nodes.map(node => ({ node, x: x.get(node.id)!, y: rank.get(node.id)! * STATE_RANK, ...size.get(node.id)! }));
    const at = new Map(nodes.map(n => [n.node.id, n]));
    const border = (box: Box, toward: Point): Point => {
        const [dx, dy] = [toward[0] - box.x, toward[1] - box.y];
        const t = Math.min(Math.abs((box.width / 2 + 4) / (dx || 1e-9)), Math.abs((box.height / 2 + 4) / (dy || 1e-9)));
        return [box.x + dx * t, box.y + dy * t];
    };
    const crosses = (from: Box, to: Box, bend: number) => nodes.some(n => n !== from && n !== to && [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9].some(t => {
        const [px, py] = curvePoint(from, to, bend, t);
        return Math.abs(px - n.x) < n.width / 2 + 10 && Math.abs(py - n.y) < n.height / 2 + 10;
    }));
    const reverse = (edge: FlowEdge) => drawn.some(e => e.from === edge.to && e.to === edge.from);
    // the shorter a curve, the nearer its lane
    const span = (edge: FlowEdge) => Math.abs(rank.get(edge.to)! - rank.get(edge.from)!);
    const lanes = { down: 0, up: 0 };
    const bends = new Map<FlowEdge, number>();
    for (const edge of [...drawn].filter(e => e.from !== e.to).sort((a, b) => span(a) - span(b))) {
        const [from, to] = [at.get(edge.from)!, at.get(edge.to)!];
        const up = to.y < from.y;
        // positive bends a falling curve to the left and a rising one to the right
        if (!crosses(from, to, 0)) bends.set(edge, reverse(edge) ? 30 : 0);
        else bends.set(edge, 50 + 34 * lanes[up ? 'up' : 'down']++);
    }
    const taken: Box[] = [];
    const stubEdges: PlacedFlow['edges'] = [];
    // a bundle is a short arrow into its state from the right, one below the other
    const stubs = new Map<string, number>();
    for (const group of bundles) {
        const to = at.get(group[0].to)!;
        const k = stubs.get(to.node.id) ?? 0;
        stubs.set(to.node.id, k + 1);
        const [ex, ey] = [to.x + to.width / 2 + 4, to.y - 8 + k * 18];
        const text = stubText(group);
        taken.push({ x: ex + 40 + textWidth({ label: text }, 0) * 0.6, y: ey, width: textWidth({ label: text }, 0) * 1.2, height: 18 });
        stubEdges.push({
            edge: { ...group[0], from: group[0].to, label: text, note: undefined, title: sources(group).join(', ') },
            path: `M ${ex + 34} ${ey} L ${ex} ${ey}`, x: ex + 40, y: ey, anchor: 'start', bundle: true
        });
    }
    /** The labels placed so far, as boxes; a label moves along its curve until it covers none of them and no state. */
    const free = (box: Box) => ![...taken, ...nodes].some(b => Math.abs(b.x - box.x) < (b.width + box.width) / 2 && Math.abs(b.y - box.y) < (b.height + box.height) / 2);
    /** Points along every curve, so a label can keep off the curves of other transitions. */
    const curves = drawn.filter(e => e.from !== e.to).map(e => ({ e, points: Array.from({ length: 21 }, (_, i) => curvePoint(at.get(e.from)!, at.get(e.to)!, bends.get(e)!, 0.1 + i * 0.04)) }));
    const clear = (box: Box, own: FlowEdge) => curves.every(({ e, points }) => e === own || !points.some(([px, py]) => Math.abs(px - box.x) < box.width / 2 + 8 && Math.abs(py - box.y) < box.height / 2 + 4));
    const edges: PlacedFlow['edges'] = drawn.map(edge => {
        const [from, to] = [at.get(edge.from)!, at.get(edge.to)!];
        if (from === to) {
            const [sx, sy] = [from.x - from.width / 2, from.y - 10];
            const path = `M ${sx} ${sy} C ${sx - 70} ${sy - 50}, ${sx - 70} ${sy + 70}, ${sx} ${sy + 20}`;
            return { edge, path, x: sx - 58, y: from.y, anchor: 'end' as const };
        }
        const bend = bends.get(edge)!;
        const control = curvePoint(from, to, bend, 0.5, true);
        const [start, end] = [border(from, control), border(to, control)];
        const box = (t: number): Box => { const [px, py] = curvePoint(from, to, bend, t); return { x: px, y: py, width: textWidth(edge, 16) * 1.15, height: edge.note ? 34 : 20 }; };
        // on the curve, else beside it: a label never covers a state or another label, and keeps off other curves where it can
        const along = [0.5, 0.4, 0.6, 0.3, 0.7, 0.22, 0.78].map(box);
        const beside = [20, 40, 60, 80, 100, 130, 160, 200, 240, 300].flatMap(d => [-d, d]).flatMap(dx => along.map(b => ({ ...b, x: b.x + dx })));
        const spots = [...along, ...beside];
        const spot = spots.find(b => free(b) && clear(b, edge)) ?? spots.find(free) ?? along[0];
        taken.push(spot);
        const [lx, ly] = [spot.x, spot.y];
        const path = `M ${start[0]} ${start[1]} Q ${control[0]} ${control[1]}, ${end[0]} ${end[1]}`;
        const up = to.y < from.y;
        // beside a rising or falling edge on the side it bends to, above a level one
        if (Math.abs(to.y - from.y) < STATE_HEIGHT) return { edge, path, x: lx, y: ly - (edge.note ? 26 : 14), back: up };
        return { edge, path, x: lx, y: ly, back: up };
    });
    edges.push(...stubEdges);
    const start = initial && at.get(initial.id)!;
    const xs = [...nodes.flatMap(n => [n.x - n.width / 2, n.x + n.width / 2]), ...edges.flatMap(e => {
        const width = textWidth(e.edge, 16) * 1.15;
        return e.anchor === 'start' ? [e.x, e.x + width] : e.anchor === 'end' ? [e.x - width, e.x] : [e.x - width / 2, e.x + width / 2];
    })];
    const [left, right] = [Math.min(...xs) - MARGIN * 2, Math.max(...xs) + MARGIN * 2];
    const top = -STATE_HEIGHT / 2 - (start ? 90 : MARGIN);
    const floor = (rows.length - 1) * STATE_RANK + STATE_HEIGHT / 2 + MARGIN * 2;
    const shift = (p: string) => p.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, px: string, py: string) => `${Number(px) - left} ${Number(py) - top}`);
    return {
        width: right - left, height: floor - top,
        nodes: nodes.map(n => ({ ...n, x: n.x - left, y: n.y - top })),
        edges: edges.map(e => ({ ...e, path: shift(e.path), x: e.x - left, y: e.y - top })),
        initial: start && { x: start.x - left, y: start.y - top - 80, to: [start.x - left, start.y - top - STATE_HEIGHT / 2 - 4] }
    };
}

/**
 * A point on the curve between two boxes bent by `bend` at its middle: the control point when `control` is set,
 * else the point at `t` of the quadratic curve from centre to centre.
 */
function curvePoint(from: Box, to: Box, bend: number, t: number, control = false): Point {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy) || 1;
    const c: Point = [(from.x + to.x) / 2 - dy / length * bend * 2, (from.y + to.y) / 2 + dx / length * bend * 2];
    if (control) return c;
    const u = 1 - t;
    return [u * u * from.x + 2 * u * t * c[0] + t * t * to.x, u * u * from.y + 2 * u * t * c[1] + t * t * to.y];
}
