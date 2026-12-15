import { aboutOf, pageLayout, shellCss, shellOf, type MapContext, type Step } from '@appling/codegen';
import type { GraphNode } from '@appling/model';
import { template } from './files.js';
import { appOf, lastOf, snake } from './python.js';

/** The Django template of a layout, which its pages extend. */
export function layoutTemplate(layout: GraphNode): string {
    return `${appOf(layout.module)}/layouts/${snake(lastOf(layout.qn))}.html`;
}

/** The layout template of a page and the columns its components span; undefined without a layout. */
export function layoutOfPage(page: GraphNode, context: MapContext): { template: string, spans: number[] } | undefined {
    const found = pageLayout(page, context);
    return found && { template: layoutTemplate(found.layout), spans: found.spans };
}

/** A layout becomes the base template of its pages: its regions with their links, the drawer, the main grid and the screen sizes as CSS. */
export function layoutSteps(layout: GraphNode, context: MapContext): Step[] {
    const shell = shellOf(layout, context);
    const html = context.render('pages/layout.html.njk', { shell, structure: shellCss(shell), about: aboutOf(layout)?.split('\n') ?? [] });
    return [template(`${appOf(layout.module)}/templates/${layoutTemplate(layout)}`, () => `${html}\n`)];
}
