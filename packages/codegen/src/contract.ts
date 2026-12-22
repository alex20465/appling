import type { Graph, GraphEdge, GraphNode } from '@appling/model';
import type { MigrationChange, ProjectFiles } from './migrate.js';
import type { Render } from './templates.js';

interface StepOrder {
    /** Steps run by phase, then in plan order. Use a later phase for work that needs every element of an earlier one, such as relationships. */
    phase?: number;
}

/** Runs the target framework's own command line tool, with cwd relative to the output folder. */
export interface CommandStep extends StepOrder {
    kind: 'command';
    run: string[];
    cwd?: string;
    creates?: string[];
    /** Text fed to the command's standard input. */
    input?: string;
    /** Variables added to the inherited environment, such as placeholders for secrets the generated settings require. */
    env?: Record<string, string>;
}

/** Writes or patches one file, relative to the output folder. `write` gets the current content when the file exists; returning `undefined` removes the file. */
export interface TemplateStep extends StepOrder {
    kind: 'template';
    file: string;
    write: (existing: string | undefined) => string | undefined;
}

/** Records work the generator cannot do, for the AI or a human. */
export interface TaskStep {
    kind: 'task';
    what: string;
    /** Work the model leaves to the code by design (`docs/concept.md` section 8), such as an external system's client; it does not lower the coverage. */
    leftToCode?: boolean;
}

export type Step = CommandStep | TemplateStep | TaskStep;

export interface Prerequisite {
    name: string;
    command: string[];
    expect?: RegExp;
    hint: string;
    /** Whether this model needs the tool; by default every model does. */
    needed?: (graph: Graph) => boolean;
}

export interface MapContext {
    graph: Graph;
    /** The project name: the `name` option, or the output folder's name. */
    name: string;
    options: Record<string, unknown>;
    node(qn: string): GraphNode | undefined;
    children(qn: string): GraphNode[];
    outgoing(qn: string, kind?: string): GraphEdge[];
    incoming(qn: string, kind?: string): GraphEdge[];
    /** Renders one of the extension's Nunjucks templates; a template at the same path in the project's override folder wins. */
    render: Render;
}

/**
 * Whether the target keeps the file paths of the flat structure, one file per kind (`"structure": "flat"` in its
 * options), so that sync still finds the files of a project generated before the structure per entity.
 */
export function flatStructure(context: MapContext): boolean {
    return context.options.structure === 'flat';
}

/**
 * A code generation extension is a map from graph nodes to steps. Returning `undefined` means the
 * extension does not handle the node kind; an empty list means a parent's steps already cover it.
 */
export interface CodegenExtension {
    name: string;
    /** The folder of the extension's Nunjucks templates, by convention `templates/` in its package. */
    templates?: string;
    prerequisites?: Prerequisite[];
    /** The command that runs the generated project's tests, from its root. */
    test?: string[];
    /** Paths sync never reads or writes, such as migration history, dependencies and build output (`**` and `*` globs). */
    syncExclude?: string[];
    /** Steps that run once, before any element, such as creating the project. */
    setup?(context: MapContext): Step[];
    steps(node: GraphNode, context: MapContext): Step[] | undefined;
    /** Steps that carry one Appling migration step into an already generated project. */
    migrate?(change: MigrationChange, context: MapContext, files: ProjectFiles): Step[];
}
