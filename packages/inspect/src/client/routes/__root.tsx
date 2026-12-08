import { createRootRoute, Outlet } from '@tanstack/react-router';
import { Shell } from '../app/Shell.js';

/** What the address keeps beside the page: the selected element, the elements whose drawers led to it, and the places in that chain with an open diagram. */
export interface PageSearch {
    select?: string;
    trail?: string[];
    diagrams?: number[];
}

const list = <T,>(value: unknown, type: string): T[] | undefined => Array.isArray(value) && value.length ? value.filter(item => typeof item === type) : undefined;

export const Route = createRootRoute({
    validateSearch: (search: Record<string, unknown>): PageSearch => ({
        select: typeof search.select === 'string' ? search.select : undefined,
        trail: list<string>(search.trail, 'string'),
        diagrams: list<number>(search.diagrams, 'number')
    }),
    component: () => <Shell><Outlet /></Shell>
});
