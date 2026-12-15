import type { Graph, GraphNode } from './graph.js';

export type ScreenSize = 'narrow' | 'medium' | 'wide';

/** What stands inside the page body: a sider beside the page's components or tabs above them. */
export interface BodyPart {
    kind: 'sider' | 'tabs';
    menus: string[];
}

export interface LayoutRegion {
    kind: 'header' | 'sider' | 'main' | 'footer';
    /** A sider that slides in over the page. */
    drawer?: boolean;
    /** A sider that shows only the icons of its entries. */
    icons?: boolean;
    /** The columns of main. */
    columns?: number;
    /** The navigations it holds. */
    menus: string[];
    /** The body parts of main. */
    parts: BodyPart[];
}

/** A layout: its regions as declared and on each screen size it changes, its pages and the columns their components span. */
export interface ModelLayout {
    qn: string;
    regions: LayoutRegion[];
    sizes: { size: ScreenSize, regions: LayoutRegion[] }[];
    pages: string[];
    /** Per placed page the columns of its components, in their order. */
    spans: Record<string, number[]>;
}

/** The columns of a main region when neither the layout nor a layout it is in names a grid, as in `@appling/lang`. */
const GRID = 12;

interface ItemsData {
    items?: { navigation: string }[];
}

interface RegionData extends ItemsData {
    kind: LayoutRegion['kind'];
    drawer?: boolean;
    icons?: boolean;
    columns?: number;
    parts?: (ItemsData & { kind: BodyPart['kind'] })[];
}

interface VariantData {
    size: ScreenSize;
    regions: RegionData[];
}

/** The regions of a layout on one screen size. */
export function regionsOf<L extends Pick<ModelLayout, 'regions' | 'sizes'>>(layout: L, size?: ScreenSize): LayoutRegion[] {
    return layout.sizes.find(s => s.size === size)?.regions ?? layout.regions;
}

const menus = (data: ItemsData, base?: { menus: string[] }) => data.items?.map(i => i.navigation) ?? base?.menus ?? [];

/**
 * Regions with some of them restated: a restated region keeps its grid, its navigations and its body parts unless it
 * gives its own, while `icons` and `as drawer` hold only where they are written.
 */
function restate(base: LayoutRegion[], restated: RegionData[]): LayoutRegion[] {
    const region = (r: RegionData, old?: LayoutRegion): LayoutRegion => ({
        kind: r.kind, drawer: r.drawer, icons: r.icons, columns: r.kind === 'main' ? r.columns ?? old?.columns ?? GRID : undefined, menus: menus(r, old),
        parts: r.parts?.map(part => ({ kind: part.kind, menus: menus(part, old?.parts.find(p => p.kind === part.kind)) })) ?? old?.parts ?? []
    });
    return [
        ...base.map(old => { const r = restated.find(r => r.kind === old.kind); return r ? region(r, old) : old; }),
        ...restated.filter(r => !base.some(old => old.kind === r.kind)).map(r => region(r))
    ];
}

/**
 * Every layout of the graph. A layout without `for` arranges the pages of its module that no other layout names. A
 * layout `in` another starts from that layout's regions and sizes and restates what differs, and so does a size.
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
        const line = chain(layout);
        const regions = line.reduce((base, l) => restate(base, (l.data.regions ?? []) as RegionData[]), [] as LayoutRegion[]);
        const variants = line.flatMap(l => (l.data.variants ?? []) as VariantData[]);
        const own = (layout.data.pages ?? []) as string[];
        return {
            qn: layout.qn, regions,
            sizes: [...new Set(variants.map(v => v.size))].map(size => ({
                size, regions: variants.filter(v => v.size === size).reduce((base, v) => restate(base, v.regions), regions)
            })),
            pages: own.length ? own : graph.nodes.filter(n => n.kind === 'Page' && n.module === layout.module && !named.has(n.qn)).map(n => n.qn),
            spans: Object.fromEntries(((layout.data.placements ?? []) as { page: string, parts: { span: number }[] }[]).map(p => [p.page, p.parts.map(part => part.span)]))
        };
    });
}
