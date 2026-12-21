import type { ElementChange, GraphDiff } from '@appling/model/diff';
import type { PanelAction, PanelState } from '@appling/inspect/panels';
import type { GraphNode } from '@appling/model/graph';
import { hiddenModules, kindLabel, LENSES, levelOf, memberText, modulesOf, type GraphIndex, type ModelView } from '@appling/viz/views';

/**
 * The trees of the Appling sidebar in VS Code, VS Code free and read only: a project's views and model for the Projects
 * view, and the Changes and Filter panels from the state the inspector client sends (`@appling/inspect/panels`). A
 * node's `run` is what a click does.
 */

export interface PanelNode {
    /** Unique in its tree and stable across updates, so folded and unfolded nodes stay so. */
    id: string;
    label: string;
    description?: string;
    tooltip?: string;
    /** A codicon. */
    icon?: string;
    /** How the element or file changed: VS Code decorates its label as Source Control does (a letter and a colour). */
    status?: ChangeStatus;
    /** A file relative to the project: its file icon. */
    file?: string;
    run?: Run;
    /** A checkbox and whether it is ticked; a click on it runs `run`. */
    checked?: boolean;
    children?: PanelNode[];
    expanded?: boolean;
}

export type Run =
    | { type: 'action', action: PanelAction }
    | { type: 'liveDiff', path: string };

const ICONS: Record<string, string> = {
    Module: 'symbol-namespace', Role: 'organization', Actor: 'person', Tenant: 'home', Entity: 'symbol-class', Field: 'symbol-field',
    Policy: 'shield', Invariant: 'law', Enum: 'symbol-enum', EnumLiteral: 'symbol-enum-member', ValueType: 'symbol-structure',
    Event: 'symbol-event', Action: 'symbol-method', SetEffect: 'edit', EmitEffect: 'broadcast', ErrorDecl: 'error', Param: 'symbol-parameter',
    Machine: 'symbol-constructor', Transition: 'arrow-right', Job: 'clock', Query: 'search', Projection: 'eye', ProjectionField: 'symbol-field',
    External: 'plug', ExternalOperation: 'symbol-function', UseCase: 'list-ordered', Interface: 'symbol-interface', Endpoint: 'globe',
    Page: 'window', Navigation: 'compass', Flow: 'type-hierarchy-sub', Messages: 'comment', Scenario: 'beaker', Migration: 'history', Layout: 'layout'
};

export type ChangeStatus = 'added' | 'changed' | 'removed' | 'modified' | 'deleted' | 'renamed' | 'untracked';

function sessionName(state: PanelState, id: string): string {
    const session = state.sessions.find(s => s.id === id);
    return session ? session.label ?? session.name : 'ended session';
}

/** A changed element: its name, how it changed, and a click selects it on the canvas. */
function changeNode(prefix: string, index: GraphIndex, change: ElementChange): PanelNode {
    const node = index.nodes.get(change.qn);
    return {
        id: `${prefix}/${change.status}/${change.qn}`, label: change.qn, tooltip: change.qn, status: change.status,
        description: `${change.status} ${kindLabel(change.kind)}${change.status === 'changed' && change.props.length ? ` · ${change.props.join(', ')}` : ''}`,
        icon: ICONS[node?.kind ?? ''] ?? 'symbol-misc',
        run: { type: 'action', action: { type: 'select', qn: change.qn } }
    };
}

/** Every changed model file since the baseline with its changed elements; a click on a file opens its diff. */
export function changesTree(state: PanelState, index: GraphIndex): PanelNode[] {
    const live = state.live;
    const changes = new Map((live?.diff.changes ?? []).map(c => [c.qn, c]));
    return (live?.files ?? []).map((f): PanelNode => ({
        id: `file/${f.path}`, label: f.path, file: f.path, status: f.status,
        description: `${f.sessions.length ? f.sessions.map(id => sessionName(state, id)).join(', ') : 'written to disk'} · ${new Date(f.at).toLocaleTimeString()}`,
        tooltip: `${f.path}\n${new Date(f.at).toLocaleString()}`,
        run: { type: 'liveDiff', path: f.path },
        children: f.elements.map(qn => changes.get(qn)).filter((c): c is ElementChange => !!c).map(c => changeNode(`file/${f.path}`, index, c)),
        expanded: true
    }));
}

/** "2 added · 1 changed · 0 removed" */
export function diffSummary(diff: GraphDiff): string {
    return `${diff.added.length} added · ${diff.changed.length} changed · ${diff.removed.length} removed`;
}

const VIEWS: { id: ModelView, label: string, question: string, icon: string }[] = [
    { id: 'levels', label: 'Levels', question: 'What rests on what?', icon: 'layers' },
    { id: 'usecases', label: 'Use cases', question: 'Who does what?', icon: 'person' },
    { id: 'screens', label: 'Screens', question: 'What does it look like?', icon: 'window' },
    { id: 'layout', label: 'Layout', question: 'How is it arranged?', icon: 'layout' }
];

const LEVELS = Object.values(LENSES).map((lens, i) => ({ ...lens, level: i + 1 }));

const reveal = (qn: string): Run => ({ type: 'action', action: { type: 'reveal', qn } });

/** An element with everything it contains under it; a click shows it on the canvas. */
function elementNode(prefix: string, index: GraphIndex, node: GraphNode, member: boolean): PanelNode {
    const children = index.children(node.qn).map(child => elementNode(prefix, index, child, true));
    return {
        id: `${prefix}/${node.qn}`, label: member ? memberText(node, index) : node.qn.slice(node.module.length + 1) || node.qn, description: kindLabel(node.kind), tooltip: node.qn,
        icon: ICONS[node.kind] ?? 'symbol-misc', run: reveal(node.qn), children: children.length ? children : undefined
    };
}

/**
 * A project in the Projects view: the views of the model, then every module with its declarations split by level (L1
 * Domain to L5 Access, then what stands outside the levels) and their members under them. A click on a view shows it,
 * one on a module, a declaration or a member shows that element on the canvas.
 */
export function projectTree(prefix: string, index: GraphIndex | undefined, layouts = true): PanelNode[] {
    const views = VIEWS.filter(v => layouts || v.id !== 'layout').map((v): PanelNode => ({ id: `${prefix}/view/${v.id}`, label: v.label, description: v.question, icon: v.icon, run: { type: 'action', action: { type: 'show', view: v.id } } }));
    if (!index) return views;
    const modules = index.graph.nodes.filter(n => n.kind === 'Module').sort((a, b) => a.qn.localeCompare(b.qn)).map((module): PanelNode => {
        const declarations = index.children(module.qn).filter(n => n.kind !== 'Module').sort((a, b) => a.qn.localeCompare(b.qn));
        const group = (id: string, label: string, description: string, nodes: GraphNode[]): PanelNode[] => nodes.length ? [{
            id: `${prefix}/${module.qn}/${id}`, label, description: `${description} · ${nodes.length}`, icon: 'layers',
            children: nodes.map(n => elementNode(prefix, index, n, false))
        }] : [];
        return {
            id: `${prefix}/${module.qn}`, label: module.qn, description: `${declarations.length} declarations`, icon: ICONS.Module, run: reveal(module.qn),
            children: [
                // in the order of the level's kinds, as on the canvas
                ...LEVELS.flatMap(l => group(`L${l.level}`, `L${l.level} ${l.label}`, l.about, l.kinds.flatMap(kind => declarations.filter(n => n.kind === kind)))),
                ...group('other', 'Outside the levels', 'scenarios and migrations', declarations.filter(n => !levelOf(n.kind)))
            ]
        };
    });
    return [...views, ...modules];
}

const TIER_CHOICES = [['core', 'Core', 'what the business runs on'], ['supporting', 'Supporting', 'and what it needs'], ['peripheral', 'Peripheral', 'and housekeeping'], ['internal', 'Everything', 'and internals']] as const;

/**
 * The filters of the views, each property with its values under it: the tier the views draw down to (one of
 * four), per level the kinds the level canvas draws and, in a model of several modules, the modules it draws. A tick
 * sets the filter in the inspector.
 */
export function filterTree(state: PanelState, index: GraphIndex): PanelNode[] {
    const tier = state.view.tier ?? 'internal';
    const hidden = state.view.hidden ?? [];
    const modules = modulesOf(index);
    const out = hiddenModules(index, state.view);
    const filter = (action: { tier?: typeof tier, hidden?: string[], hiddenModules?: string[] }): Run => ({ type: 'action', action: { type: 'filter', ...action } });
    const count = (kind: string) => index.graph.nodes.filter(n => n.kind === kind && index.declaration(n.qn) === n.qn).length;
    return [
        {
            id: 'filter/tier', label: 'Tier', description: TIER_CHOICES.find(([level]) => level === tier)![1], icon: 'star', expanded: true,
            children: TIER_CHOICES.map(([level, label, hint]): PanelNode => ({ id: `filter/tier/${level}`, label, description: hint, checked: level === tier, run: filter({ tier: level }) }))
        },
        ...LEVELS.map((l): PanelNode => ({
            id: `filter/L${l.level}`, label: `L${l.level} ${l.label}`, description: l.kinds.filter(kind => !hidden.includes(kind)).map(kindLabel).join(', ') || 'nothing', icon: 'layers', expanded: true,
            children: l.kinds.map((kind): PanelNode => ({
                id: `filter/kind/${kind}`, label: kindLabel(kind), description: String(count(kind)), icon: ICONS[kind], checked: !hidden.includes(kind),
                run: filter({ hidden: hidden.includes(kind) ? hidden.filter(k => k !== kind) : [...hidden, kind] })
            }))
        })),
        ...modules.length > 1 ? [{
            id: 'filter/modules', label: 'Modules', description: modules.filter(module => !out.includes(module)).join(', ') || 'nothing', icon: ICONS.Module, expanded: true,
            children: modules.map((module): PanelNode => ({
                id: `filter/module/${module}`, label: module, icon: ICONS.Module, checked: !out.includes(module),
                run: filter({ hiddenModules: out.includes(module) ? out.filter(m => m !== module) : [...out, module] })
            }))
        }] : []
    ];
}
