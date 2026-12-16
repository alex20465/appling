import { isPage, type Area, type Arrangement, type Layout, type LayoutVariant, type Module, type Page } from './generated/ast.js';

/** The columns of an area when no statement of it names a grid. */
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

/** Areas with the areas inside them. */
export function areasIn(areas: Area[]): Area[] {
    return areas.flatMap(area => [area, ...areasIn(area.areas)]);
}

/**
 * How a layout reads its areas: every statement of an area, the ones of a size before the layout's own and those
 * before the ones of the layouts it is in. The nearest statement that says something decides it, while `shown`
 * and `icons` hold only where they are written.
 */
export class LayoutAreas {
    readonly statements: Area[];

    constructor(readonly layout: Layout, readonly variant?: LayoutVariant) {
        this.statements = [...areasIn(variant?.areas ?? []), ...layoutChain(layout).flatMap(l => areasIn(l.areas))];
    }

    get names(): string[] {
        return [...new Set(this.statements.map(a => a.name))];
    }

    of(name: string): Area[] {
        return this.statements.filter(a => a.name === name);
    }

    has(name: string): boolean {
        return this.statements.some(a => a.name === name);
    }

    role(name: string): string | undefined {
        return this.of(name).find(a => a.role)?.role;
    }

    /** `drawer`, `modal` or `tabs`, as the nearest statement says. */
    shown(name: string): string | undefined {
        return this.of(name)[0]?.shown;
    }

    floats(name: string): boolean {
        return this.shown(name) === 'drawer' || this.shown(name) === 'modal';
    }

    columns(name: string | undefined): number {
        return this.statements.find(a => a.name === name && a.columns !== undefined)?.columns ?? DEFAULT_COLUMNS;
    }

    /** The area its pages stand in. */
    get main(): string | undefined {
        return this.names.find(name => this.role(name) === 'main');
    }

    /** The area an area stands in, as its first declaration says; none for an area of the layout itself. */
    parent(name: string): string | undefined {
        const container = this.of(name).at(-1)?.$container;
        return container?.$type === 'Area' ? container.name : undefined;
    }

    /** The arrangement of the areas in an area, or without a name of the layout's own: the nearest one. */
    arrangement(name?: string): Arrangement | undefined {
        if (name !== undefined) return this.of(name).find(a => a.arrangements.length)?.arrangements[0];
        return [...(this.variant ? [this.variant] : []), ...layoutChain(this.layout)].find(h => h.arrangements.length)?.arrangements[0];
    }
}

/** The cells of an arrangement, row by row. */
export function cellsOf(arrangement: Arrangement): string[][] {
    return arrangement.rows.map(row => row.cells.split(/\s+/).filter(Boolean));
}
