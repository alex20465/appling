import type { GraphNode } from '@appling/model';
import { layoutsOf, regionsOf, type LayoutRegion, type ModelLayout, type ScreenSize } from '@appling/model/layout';
import { icons } from 'lucide';
import type { MapContext } from './contract.js';

/** The widest screen that still counts as narrow and as medium, in px. */
export const SCREEN_WIDTHS = { narrow: 640, medium: 1024 };

const MEDIA: Record<ScreenSize, string> = {
    narrow: `(max-width: ${SCREEN_WIDTHS.narrow}px)`,
    medium: `(min-width: ${SCREEN_WIDTHS.narrow + 1}px) and (max-width: ${SCREEN_WIDTHS.medium}px)`,
    wide: `(min-width: ${SCREEN_WIDTHS.medium + 1}px)`
};

export interface ShellLink {
    label: string;
    route: string;
    /** The entry's Lucide icon as inline SVG, empty without one. */
    icon: string;
}

/** The regions of a layout on one screen size as CSS grid values. */
export interface ShellFrame {
    /** The media query of the size; none for the layout as declared. */
    media?: string;
    /** The sider slides in over the page. */
    drawer: boolean;
    /** The sider beside the page shows only icons. */
    icons: boolean;
    columns: number;
    /** `grid-template-areas`, `grid-template-columns` and `grid-template-rows` of the shell. */
    areas: string;
    tracks: string;
    rows: string;
    /** The columns each declared span takes on this size: never more than the grid has. */
    spans: { span: number, columns: number }[];
}

/**
 * A layout as a target writes it: the links of its regions and of the tabs and the sider inside its main region, each
 * absent without that part, and its frames. The links are those of the layout as declared; a size changes the grid,
 * the drawer and the icons.
 */
export interface Shell {
    header?: ShellLink[];
    sider?: ShellLink[];
    footer?: ShellLink[];
    tabs?: ShellLink[];
    bodySider?: ShellLink[];
    /** Some size shows the sider as a drawer, so the shell needs its toggle. */
    drawer: boolean;
    frames: ShellFrame[];
}

const cache = new WeakMap<object, ModelLayout[]>();

function layouts(context: MapContext): ModelLayout[] {
    if (!cache.has(context.graph)) cache.set(context.graph, layoutsOf(context.graph));
    return cache.get(context.graph)!;
}

/** The layout that arranges a page and the columns its components span, in their order. */
export function pageLayout(page: GraphNode, context: MapContext): { layout: GraphNode, spans: number[] } | undefined {
    const layout = layouts(context).find(l => l.pages.includes(page.qn));
    return layout && { layout: context.node(layout.qn)!, spans: layout.spans[page.qn] ?? [] };
}

/** The pages whose route answers a path the generated code serves as well: `{id}` stands for a number, every other parameter for any segment. */
export function pagesAt(path: string, context: MapContext): GraphNode[] {
    const segments = (route: string) => route.split('/').filter(Boolean);
    const meets = (a: string, b: string) => a === b || (a.startsWith('{') ? b.startsWith('{') || a !== '{id}' || /^\d+$/.test(b) : b.startsWith('{') && (b !== '{id}' || /^\d+$/.test(a)));
    const served = segments(path);
    return context.graph.nodes.filter(n => {
        const route = segments(String(n.data.route ?? ''));
        return n.kind === 'Page' && route.length === served.length && route.every((segment, at) => meets(segment, served[at]));
    });
}

/** The items of a navigation that lead to a page without parameters in its route. */
export function navigationLinks(navigation: string, context: MapContext): ShellLink[] {
    return ((context.node(navigation)?.data.items ?? []) as { label: string, icon?: string, page: string }[])
        .map(item => ({ label: item.label, route: String(context.node(item.page)?.data.route ?? ''), icon: item.icon ? iconSvg(item.icon) : '' }))
        .filter(link => link.route && !link.route.includes('{'));
}

/** A Lucide icon as an inline SVG element that takes the text colour and size. */
function iconSvg(name: string): string {
    const shapes = (icons as Record<string, [string, Record<string, string | number>][]>)[name.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')] ?? [];
    const body = shapes.map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([key, value]) => `${key}="${value}"`).join(' ')}/>`).join('');
    return `<svg width="1.25em" height="1.25em" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function shellOf(node: GraphNode, context: MapContext): Shell {
    const layout = layouts(context).find(l => l.qn === node.qn)!;
    const region = (regions: LayoutRegion[], kind: LayoutRegion['kind']) => regions.find(r => r.kind === kind);
    const linksOf = (holder?: { menus: string[] }) => holder?.menus.flatMap(menu => navigationLinks(menu, context));
    const links = (kind: LayoutRegion['kind']) => linksOf(region(layout.regions, kind));
    const part = (kind: 'sider' | 'tabs') => linksOf(region(layout.regions, 'main')?.parts.find(p => p.kind === kind));
    const declared = region(layout.regions, 'main')?.columns ?? 1;
    const frame = (regions: LayoutRegion[], media?: string): ShellFrame => {
        const sider = region(regions, 'sider');
        const beside = !!sider && !sider.drawer;
        const columns = region(regions, 'main')?.columns ?? 1;
        const row = (area: string) => `"${beside ? `${area} ${area}` : area}"`;
        return {
            media, drawer: !!sider?.drawer, icons: beside && !!sider.icons, columns,
            areas: [region(regions, 'header') && row('header'), beside ? '"sider main"' : '"main"', region(regions, 'footer') && row('footer')].filter(Boolean).join(' '),
            rows: [region(regions, 'header') && 'auto', '1fr', region(regions, 'footer') && 'auto'].filter(Boolean).join(' '),
            tracks: beside ? `${sider.icons ? '3.5rem' : '14rem'} minmax(0, 1fr)` : 'minmax(0, 1fr)',
            spans: Array.from({ length: declared }, (_, i) => ({ span: i + 1, columns: Math.min(i + 1, columns) }))
        };
    };
    const frames = [frame(layout.regions), ...layout.sizes.map(s => frame(regionsOf(layout, s.size), MEDIA[s.size]))];
    return { header: links('header'), sider: links('sider'), footer: links('footer'), tabs: part('tabs'), bodySider: part('sider'), drawer: frames.some(f => f.drawer), frames };
}

/**
 * The structure of a shell as CSS, the same for every HTML target: where the regions stand, the drawer, the main grid
 * and the spans, per screen size. The classes: `shell` around `shell-header`, `shell-sider`, `shell-main` and
 * `shell-footer`, `shell-toggle` (a checkbox before the shell) and `shell-burger` (its label) for the drawer,
 * `shell-label` for the text of a sider link, `shell-inner` around `shell-body-sider` and `shell-parts`, whose
 * children take `span-<n>`. Colours, type and spacing are the target's.
 */
export function shellCss(shell: Shell): string {
    const frame = (f: ShellFrame) => [
        `.shell { grid-template-areas: ${f.areas}; grid-template-columns: ${f.tracks}; grid-template-rows: ${f.rows}; }`,
        f.drawer
            ? '.shell-sider { position: fixed; z-index: 10; inset: 0 auto 0 0; width: 16rem; transform: translateX(-100%); transition: transform 200ms; }\n.shell-toggle:checked ~ .shell .shell-sider { transform: none; }\n.shell-burger { display: inline-flex; }'
            : '.shell-sider { position: static; width: auto; transform: none; }\n.shell-burger { display: none; }',
        `.shell-sider .shell-label { display: ${f.icons ? 'none' : 'inline'}; }`,
        `.shell-parts { grid-template-columns: repeat(${f.columns}, minmax(0, 1fr)); }`,
        ...f.spans.map(s => `.span-${s.span} { grid-column: span ${s.columns}; }`)
    ].join('\n');
    return [
        '.shell { display: grid; min-height: 100vh; }',
        '.shell-header { grid-area: header; }\n.shell-sider { grid-area: sider; }\n.shell-main { grid-area: main; min-width: 0; }\n.shell-footer { grid-area: footer; }',
        '.shell-inner { display: flex; gap: 1rem; }\n.shell-parts { display: grid; gap: 1rem; align-content: start; flex: 1; min-width: 0; }\n.shell-parts > * { grid-column: 1 / -1; }',
        ...shell.frames.map(f => f.media ? `@media ${f.media} {\n${frame(f).replace(/^/gm, '  ')}\n}` : frame(f))
    ].join('\n');
}
