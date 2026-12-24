import type { Graph, GraphNode } from './graph.js';

export type ScreenSize = 'narrow' | 'medium' | 'wide';

/** A named part of the screen, with the areas that stand in it. */
export interface LayoutArea {
    name: string;
    /** Its WAI-ARIA landmark role. */
    role?: 'banner' | 'navigation' | 'main' | 'complementary' | 'contentinfo' | 'search';
    /** A drawer or a modal floats above the other areas; tabs show its navigations or its areas one at a time. */
    shown?: 'drawer' | 'modal' | 'tabs';
    /** The edge a drawer slides in from. */
    edge?: 'left' | 'right' | 'top' | 'bottom';
    /** It shows only the icons of its entries. */
    icons?: boolean;
    /** The columns of its grid, where it names one. */
    columns?: number;
    /** The navigations it holds. */
    menus: string[];
    areas: LayoutArea[];
    /** Where the areas in it stand: rows of area names, `.` for an empty cell. */
    rows?: string[][];
}

/** What stands inside the page body: a sider beside the page's components or tabs above them. */
export interface BodyPart {
    kind: 'sider' | 'tabs';
    menus: string[];
}

/** An area of the classic frame: a bar above, a column beside, the page and a bar below. */
export interface LayoutRegion {
    kind: 'header' | 'sider' | 'main' | 'footer';
    /** A sider that slides in over the page. */
    drawer?: boolean;
    /** A sider that shows only the icons of its entries. */
    icons?: boolean;
    /** The columns of main. */
    columns?: number;
    /** The navigations it holds, for a bar or a column also those of the areas in it. */
    menus: string[];
    /** The body parts of main. */
    parts: BodyPart[];
}

interface Arranged {
    areas: LayoutArea[];
    /** Where the areas of the layout stand. */
    rows?: string[][];
    /** The classic frame among the areas: the first banner, navigation and contentinfo of the layout and its main area. */
    regions: LayoutRegion[];
}

/** A layout: its areas as declared and on each screen size it changes, its pages, where they open and where their components stand. */
export interface ModelLayout extends Arranged {
    qn: string;
    sizes: (Arranged & { size: ScreenSize })[];
    pages: string[];
    /** Per page that opens in another area than main, that area. */
    shows: Record<string, string>;
    /** Per placed page its components in their order: the columns one spans or the area it stands in. */
    parts: Record<string, { span?: number, area?: string }[]>;
    /** Per placed page the columns of its components, in their order. */
    spans: Record<string, number[]>;
}

/** The columns of a main area that names no grid, as in `@appling/lang`. */
const GRID = 12;

interface Holder {
    areas?: AreaData[];
    arrangements?: { rows: { cells: string }[] }[];
}

interface AreaData extends Holder {
    name: string;
    role?: LayoutArea['role'];
    shown?: LayoutArea['shown'];
    edge?: LayoutArea['edge'];
    icons?: boolean;
    columns?: number;
    items?: { navigation: string }[];
}

/** The regions of a layout on one screen size. */
export function regionsOf<L extends Pick<ModelLayout, 'regions' | 'sizes'>>(layout: L, size?: ScreenSize): LayoutRegion[] {
    return layout.sizes.find(s => s.size === size)?.regions ?? layout.regions;
}

const rowsOf = (holder: Holder) => holder.arrangements?.[0]?.rows.map(row => row.cells.split(/\s+/).filter(Boolean));
const all = (areas: LayoutArea[]): LayoutArea[] => areas.flatMap(area => [area, ...all(area.areas)]);

/**
 * Areas with some of them restated by their name, wherever they stand: a restated area keeps its role, its grid, its
 * navigations, its areas and their arrangement unless it gives its own, while `shown`, the edge and `icons` hold only
 * where they are written. An area of a new name is added.
 */
function restate(base: LayoutArea[], stated: AreaData[] = []): LayoutArea[] {
    const tree = structuredClone(base);
    const put = (level: LayoutArea[], data: AreaData) => {
        let area = all(tree).find(a => a.name === data.name);
        if (!area) level.push(area = { name: data.name, menus: [], areas: [] });
        Object.assign(area, {
            role: data.role ?? area.role, shown: data.shown, edge: data.edge, icons: data.icons || undefined, columns: data.columns ?? area.columns,
            menus: data.items?.length ? data.items.map(i => i.navigation) : area.menus, rows: rowsOf(data) ?? area.rows
        });
        for (const inner of data.areas ?? []) put(area.areas, inner);
    };
    for (const data of stated) put(tree, data);
    return tree;
}

function arranged(areas: LayoutArea[], rows?: string[][]): Arranged {
    const kinds: Partial<Record<NonNullable<LayoutArea['role']>, LayoutRegion['kind']>> = { banner: 'header', navigation: 'sider', main: 'main', contentinfo: 'footer' };
    const main = all(areas).find(a => a.role === 'main');
    const regions = [...areas.filter(a => a !== main), ...(main ? [main] : [])].flatMap((area): LayoutRegion[] => {
        const kind = area.role && kinds[area.role];
        return kind ? [{
            kind, drawer: area.shown === 'drawer' || undefined, icons: area.icons, columns: kind === 'main' ? area.columns ?? GRID : undefined,
            menus: kind === 'main' ? area.menus : all([area]).flatMap(a => a.menus),
            parts: kind === 'main' ? area.areas.filter(a => a.role === 'navigation').map(a => ({ kind: a.shown === 'tabs' ? 'tabs' as const : 'sider' as const, menus: a.menus })) : []
        }] : [];
    });
    return { areas, rows, regions: regions.filter((r, i) => regions.findIndex(o => o.kind === r.kind) === i) };
}

/**
 * Every layout of the graph. A layout without `for` arranges the pages of its module that no other layout names. A
 * layout `in` another starts from that layout's areas, arrangement and sizes and restates what differs, and so does a size.
 */
export function layoutsOf(graph: Graph): ModelLayout[] {
    const layouts = graph.nodes.filter(n => n.kind === 'Layout');
    const named = new Set(layouts.flatMap(l => (l.data.pages ?? []) as string[]));
    /** A layout after the layouts it is in, the outermost first. */
    const chain = (layout: GraphNode, seen: GraphNode[] = []): GraphNode[] => {
        const parent = layouts.find(l => l.qn === layout.data.parent);
        return [...(parent && !seen.includes(parent) ? chain(parent, [...seen, layout]) : []), layout];
    };
    return layouts.map(layout => {
        const line = chain(layout).map(l => l.data as Holder & { variants?: (Holder & { size: ScreenSize })[] });
        const areas = line.reduce((base, l) => restate(base, l.areas), [] as LayoutArea[]);
        const rows = line.map(rowsOf).findLast(Boolean);
        const variants = line.flatMap(l => l.variants ?? []);
        const own = (layout.data.pages ?? []) as string[];
        const main = arranged(areas).regions.find(r => r.kind === 'main')?.columns ?? GRID;
        const parts = Object.fromEntries(((layout.data.placements ?? []) as { page: string, parts: { span?: number, area?: string }[] }[])
            .map(p => [p.page, p.parts.map(({ span, area }) => ({ span, area }))]));
        return {
            qn: layout.qn, ...arranged(areas, rows),
            sizes: [...new Set(variants.map(v => v.size))].map(size => {
                const of = variants.filter(v => v.size === size);
                return { size, ...arranged(of.reduce((base, v) => restate(base, v.areas), areas), of.map(rowsOf).findLast(Boolean) ?? rows) };
            }),
            pages: own.length ? own : graph.nodes.filter(n => n.kind === 'Page' && n.module === layout.module && !named.has(n.qn)).map(n => n.qn),
            shows: Object.fromEntries(((layout.data.shows ?? []) as { pages: string[], area: string }[]).flatMap(s => s.pages.map(page => [page, s.area]))),
            parts,
            spans: Object.fromEntries(Object.entries(parts).map(([page, placed]) => [page, placed.map(p => p.span ?? main)]))
        };
    });
}
