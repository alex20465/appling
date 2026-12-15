import { isPage, type Layout, type LayoutRegion, type Module, type Page } from './generated/ast.js';

/** The columns of a main region when neither the layout nor a layout it is in names a grid. */
export const DEFAULT_COLUMNS = 12;

/** The pages a layout arranges: the ones after `for`, without it every page of its module. */
export function layoutPages(layout: Layout): Page[] {
    if (layout.pages.length) return layout.pages.map(p => p.ref).filter(p => p !== undefined);
    return (layout.$container as Module).members.filter(isPage);
}

/** A layout and the layouts it is `in`, the nearest first; a layout that is in itself ends the chain. */
export function layoutChain(layout: Layout): Layout[] {
    const chain: Layout[] = [];
    for (let at: Layout | undefined = layout; at && !chain.includes(at); at = at.parent?.ref) chain.push(at);
    return chain;
}

/** The regions of a layout with the ones of the layouts it is in, its own first. */
export function layoutRegions(layout: Layout): LayoutRegion[] {
    return layoutChain(layout).flatMap(l => l.regions);
}

/** The columns of the main grid: the nearest `grid` among the regions, which stand nearest first. */
export function mainColumns(regions: LayoutRegion[]): number {
    return regions.find(r => r.kind === 'main' && r.columns !== undefined)?.columns ?? DEFAULT_COLUMNS;
}
