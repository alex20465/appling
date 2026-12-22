import { layoutsOf, regionsOf, type LayoutRegion } from '@appling/model/layout';
import { flatStructure, type CodegenExtension, type MapContext, type Step } from './contract.js';
import { SCREEN_WIDTHS } from './layout.js';
import { aboutOf } from './plan.js';

/** The phase of the AGENTS.md step: after every other step, so no command that writes its own AGENTS.md comes later. */
const LAST = Number.MAX_SAFE_INTEGER;
const START = '<!-- appling:agents -->';
const END = '<!-- /appling:agents -->';

/**
 * `AGENTS.md` at the root of the generated project: how to keep its UI consistent with the model's layouts and the
 * target's stack, from `agents/AGENTS.md.njk` (core `agents/base.md.njk` with the extension's `stack` block). The
 * text stands between two markers, so an AGENTS.md that the framework's own generator wrote keeps the rest.
 */
export function agentsStep(context: MapContext, extension: CodegenExtension): Step {
    const text = context.render('agents/AGENTS.md.njk', agentsData(context, extension));
    const section = `${START}\n${text}\n${END}`;
    return {
        kind: 'template', file: 'AGENTS.md', phase: LAST,
        write: existing => {
            if (!existing) return `${section}\n`;
            const at = existing.indexOf(START);
            const end = existing.indexOf(END);
            if (at < 0 || end < at) return `${existing.trimEnd()}\n\n${section}\n`;
            return `${existing.slice(0, at)}${section}${existing.slice(end + END.length)}`;
        }
    };
}

function agentsData(context: MapContext, extension: CodegenExtension) {
    const route = (qn: string) => String(context.node(qn)?.data.route ?? qn);
    const layouts = layoutsOf(context.graph).map(layout => ({
        qn: layout.qn,
        about: aboutOf(context.node(layout.qn)!)?.split('\n') ?? [],
        regions: layout.regions.map(regionText),
        sizes: layout.sizes.map(s => ({ size: s.size, regions: regionsOf(layout, s.size).map(regionText) })),
        pages: layout.pages.map(route)
    }));
    const arranged = new Set(layouts.flatMap(l => l.pages));
    const pages = context.graph.nodes.filter(n => n.kind === 'Page').map(p => route(p.qn));
    return {
        name: context.name,
        target: extension.name,
        test: extension.test?.join(' ') ?? '',
        screens: SCREEN_WIDTHS,
        layouts,
        loose: pages.filter(p => !arranged.has(p)),
        pages: pages.length > 0,
        flat: flatStructure(context)
    };
}

/** A region as one line: `sider (drawer, icons): Main`. */
function regionText(region: LayoutRegion): string {
    const traits = [region.drawer && 'drawer', region.icons && 'icons only', region.columns && `${region.columns} ${region.columns === 1 ? 'column' : 'columns'}`].filter(Boolean);
    const holds = [...region.menus, ...region.parts.map(p => `${p.kind} of ${p.menus.join(', ')}`)];
    return `${region.kind}${traits.length ? ` (${traits.join(', ')})` : ''}${holds.length ? `: ${holds.join('; ')}` : ''}`;
}
