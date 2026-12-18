import { z } from 'zod';
import { iconOf } from '@appling/viz/icons';
import { Simulator, UNKNOWN, type EditOperation } from '@appling/model';
import { readLibraryModule, searchLibrary, writeLibraryModule } from '@appling/codegen';
import { Project, queryGraph, type Sources } from './project.js';
import { languageReference } from './prompts.js';

export const operationSchema = z.discriminatedUnion('op', [
    z.object({ op: z.literal('add'), parent: z.string().describe('Qualified name of the element to add to, such as sales.Order'), source: z.string().describe('Appling source of the new member, such as "note: Text?"') }),
    z.object({ op: z.literal('rename'), target: z.string(), name: z.string() }),
    z.object({ op: z.literal('retype'), target: z.string().describe('A field or parameter'), type: z.string().describe('Appling type, such as Money or crm.Account[]') }),
    z.object({ op: z.literal('remove'), target: z.string() }),
    z.object({ op: z.literal('set'), target: z.string(), property: z.string().describe('Property name as shown by graph_query, such as default, condition or modifiers'), value: z.string().describe('Appling source of the value; empty removes the property') })
]);

/** Where tools read and write: the files on disk. */
export interface ToolContext {
    project: Project;
    sources(): Sources;
    /** Applies an edit; returns why it was rejected, or the changed files. */
    edit(operation: EditOperation, dryRun: boolean): Promise<{ ok: boolean, errors?: string[], changed?: string[] }>;
    /** The agent session the tools run for, if any. */
    session?: string;
}

export function diskContext(project: Project): ToolContext {
    return {
        project,
        sources: () => project.sources(),
        async edit(operation, dryRun) {
            const result = await project.edit(operation);
            if (!result.ok) return { ok: false, errors: result.errors };
            const changed = [...new Set(result.edits.map(e => e.uri))];
            return { ok: true, changed: dryRun ? changed : project.write(result.sources) };
        }
    };
}

interface ToolDefinition<SHAPE extends z.ZodRawShape> {
    description: string;
    input: SHAPE;
    run(context: ToolContext, input: z.infer<z.ZodObject<SHAPE>>): Promise<unknown>;
}

export function define<SHAPE extends z.ZodRawShape>(definition: ToolDefinition<SHAPE>): ToolDefinition<SHAPE> {
    return definition;
}

/** Tools for working on the model. */
export const MODEL_TOOLS = {
    check: define({
        description: 'Validate the Appling model and list its errors as file:line:column message. An empty list means the model is valid.',
        input: {},
        run: async context => ({ errors: await context.project.check(context.sources()) })
    }),
    graph_query: define({
        description: 'Query the semantic graph of the Appling model, the source of truth for business logic: use it before searching application code for rules, states, actions, permissions or flows. With qn: that element with its properties, members and references in both directions. Without qn: elements filtered by kind (Entity, Field, Action, Query...), module or a search text in the qualified name.',
        input: { qn: z.string().optional(), kind: z.string().optional(), module: z.string().optional(), search: z.string().optional() },
        run: async (context, input) => queryGraph(await context.project.graph(context.sources()), input)
    }),
    read_source: define({
        description: 'Read the Appling source text of one element by its qualified name.',
        input: { qn: z.string() },
        run: async (context, input) => ({ source: await context.project.source(input.qn, context.sources()) ?? `No element ${input.qn}.` })
    }),
    simulate: define({
        description: 'Ask the simulator about behavior instead of guessing. reach: the shortest path of transitions from the initial state of a machine to a state. actors: for every actor whether it may trigger an action (yes, no, or depends on the data). risks: the invariants an action may violate through the fields it changes. run: run an action on a sample record as an actor, with inputs, and see policies, preconditions, the transition, effects, events, the records it creates, updates or deletes (writes) and violated invariants.',
        input: {
            question: z.enum(['reach', 'actors', 'risks', 'run']),
            machine: z.string().optional().describe('reach: qualified name of the machine'),
            state: z.string().optional().describe('reach: the target state'),
            action: z.string().optional().describe('actors, risks, run: qualified name of the action'),
            record: z.record(z.string(), z.unknown()).optional().describe('run: field values of the record, such as {"status": "draft", "lines": []}'),
            actor: z.string().optional().describe('run: qualified name of the actor'),
            actorFields: z.record(z.string(), z.unknown()).optional(),
            inputs: z.record(z.string(), z.unknown()).optional()
        },
        run: async (context, input) => {
            const simulator = new Simulator(await context.project.graph(context.sources()));
            try {
                const answer = input.question === 'reach' ? simulator.reach(input.machine ?? '', input.state ?? '') ?? { reachable: false }
                    : input.question === 'actors' ? simulator.actors(input.action ?? '')
                    : input.question === 'risks' ? simulator.risks(input.action ?? '')
                    : simulator.run(input.action ?? '', input.record as never ?? {}, { actor: input.actor ?? '', fields: input.actorFields as never }, input.inputs as never);
                return JSON.parse(JSON.stringify(answer, (_, value) => (value === UNKNOWN ? 'unknown' : value)));
            } catch (error) {
                return { error: (error as Error).message };
            }
        }
    }),
    edit: define({
        description: 'Change the model with one edit operation. The edit is validated: it is rejected with the errors when it does not parse or introduces errors. Renames follow every reference. With dryRun, only checks it.',
        input: { operation: operationSchema, dryRun: z.boolean().optional() },
        run: (context, input) => context.edit(input.operation as EditOperation, input.dryRun ?? false)
    })
};

/** Tools for writing a model from scratch, such as when deriving it from an existing application. */
export const AUTHORING_TOOLS = {
    language_reference: define({
        description: 'The complete Appling language documentation: syntax, every keyword of the five layers, expressions, access, modules, migrations and the validation rules, with examples. Without page: the list of pages with their titles and descriptions. With page: that page as Markdown. Read overview first, then the pages for what you write, before writing or editing Appling source.',
        input: { page: z.string().optional().describe('Page name from the list, such as overview, domain or expressions') },
        run: async (context, input) => languageReference(input.page, context.project.layouts)
    }),
    write_model_file: define({
        description: 'Create or replace one .appling file of the workspace, such as a new module. The file is written only when the whole workspace still validates with it; otherwise the errors come back. Paths are relative to the workspace folder.',
        input: { path: z.string().describe('Relative path ending in .appling, such as sales/sales.appling'), source: z.string().describe('The complete Appling source of the file') },
        run: async (context, input) => context.project.writeModelFile(input.path, input.source)
    })
};

/** Tools for working through the task registry of a generated project. */
export const REGISTRY_TOOLS = {
    registry_next: define({
        description: 'The next open task of a generated project in dependency order: the element, what is missing and its model context (properties and related elements), plus the files that produced it. Returns nothing when every task is done or out of attempts.',
        input: { target: z.string().optional().describe('Output folder of a generate target; default: the first one') },
        run: async (context, input) => context.project.nextTask(input.target) ?? { done: 'No open tasks.' }
    }),
    registry_update: define({
        description: 'Record the outcome of working on a registry entry: done when the work is implemented and the related tests pass, partial with a note otherwise.',
        input: { qn: z.string(), status: z.enum(['done', 'partial', 'todo']), note: z.string().optional(), target: z.string().optional() },
        run: async (context, input) => context.project.updateTask(input.qn, input.status, input.note, input.target) ?? { error: `No registry entry ${input.qn}.` }
    }),
    run_tests: define({
        description: "Run the generated project's tests and return whether they passed with the end of the output.",
        input: { target: z.string().optional() },
        run: async (context, input) => context.project.runTests(input.target) ?? { error: 'No generated project with a test command.' }
    })
};

/** Tools for the code references: where each element is implemented. */
export const REFERENCE_TOOLS = {
    code_references: define({
        description: 'Where an element and its members are implemented in the application code: each `@appling <qn> <fingerprint>` marker in the code with the declaration it marks (file, start, end, the marker line) and its status: current, stale (the element changed since the code was written, or a migration step renamed it: `marked` is the name in the marker) or orphaned (no such element). Without qn: every reference that is not current, the code to check and record again.',
        input: { qn: z.string().optional() },
        run: async (context, input) => ({ references: await context.project.references(input.qn) })
    }),
    record_code_references: define({
        description: 'Record where an element is implemented: writes the comment `@appling <qn> <fingerprint>` above the declaration (class, function, block) that starts on each given line, renews the fingerprint of a marker it has there and removes its markers elsewhere. The declaration the marker belongs to is its range, so lines may shift freely afterwards. qn may also be the sub-anchor of a declaring line that is no element: `<usecase>#step[<n>]`, `<usecase>#step[<n>].on[<Error>]`, `<action>#requires[<n>]`, `<page>#component[<n>]`, `<navigation>#item[<label>/<label>]`, `<messages>#message[<key>]` (n from 1). An empty list removes every marker of the element. Files must lie in the git work tree of the workspace or a generated target.',
        input: {
            qn: z.string(),
            places: z.array(z.object({
                file: z.string().describe('Absolute, or relative to the workspace folder'),
                line: z.number().int().describe('The line the declaration starts on, 1 based')
            }))
        },
        run: async (context, input) => context.project.recordReferences(input.qn, input.places)
    }),
    implementation_status: define({
        description: 'How far the model is implemented: per element implemented (a current code reference, or generated code it has not changed since), partial (an open registry task, or a stale code marker: the element changed since its code was written), unimplemented (no code). Returns the counts and every element that is not implemented or changed since the last generation, optionally within one module or element.',
        input: { module: z.string().optional().describe('Qualified name of a module or element to narrow to') },
        run: async (context, input) => context.project.implementation(input.module)
    })
};

/** Tools for how the inspector's canvas draws the model. They never change the model. */
export const VIEW_TOOLS = {
    set_icons: define({
        description: 'Set the icons of the nodes on the canvas of the Appling inspector, from the Lucide catalog (lucide.dev, names such as "database", "shopping-cart", "user-round"). They are kept in the project\'s .appling/view.json, not in the model, and an open canvas shows them at once. A target is the qualified name of a module or a declaration, a kind such as "Entity" (its group and every declaration of that kind without an icon of its own) or "~" for the seed. An empty name removes the icon.',
        input: {
            icons: z.record(z.string(), z.string()).describe('Target to Lucide icon name, such as { "Entity": "database", "sales.Order": "shopping-cart", "~": "cpu" }')
        },
        run: async (context, input) => {
            const graph = await context.project.graph(context.sources());
            const targets = new Set(['~', ...graph.nodes.flatMap(n => [n.qn, n.kind])]);
            const unknown = Object.keys(input.icons).filter(target => !targets.has(target));
            if (unknown.length) return { error: `No module, declaration or kind ${unknown.join(', ')}. The kinds: ${[...new Set(graph.nodes.map(n => n.kind))].sort().join(', ')}.` };
            const missing = Object.values(input.icons).filter(name => name && !iconOf(name));
            if (missing.length) return { error: `No Lucide icon ${missing.join(', ')}. Names are those of lucide.dev, in lower case with hyphens.` };
            return { icons: context.project.setIcons(input.icons) };
        }
    })
};

/** Tools for the Appling library: prebuilt modules to start an area of the model from. */
export const LIBRARY_TOOLS = {
    library_search: define({
        description: 'Search the Appling library of prebuilt, open source modules (such as auth for users and log in, crm, shop, todo), the most used first: name, description, latest version. Search it before modeling a common area from scratch.',
        input: { query: z.string().optional().describe('Text in the name or description, such as "invoice"; empty lists every module') },
        run: async (_context, input) => attempt(async () => ({ modules: await searchLibrary(input.query) }))
    }),
    library_read: define({
        description: 'Read a library module before adding it: its version, description and Appling source. A name is a library module such as crm, or a file of a GitHub repository such as github:owner/repo/path/crm.appling.',
        input: { name: z.string(), version: z.string().optional().describe('A version such as 1.2 (the newest 1.2.x), or a git tag for a GitHub file; default: the latest') },
        run: async (_context, input) => attempt(() => readLibraryModule(input.name, input.version))
    }),
    library_add: define({
        description: 'Add a library module to the workspace: its files are copied into the models folder and owned by the project from then on. Adds nothing over an existing file. Returns the written files and the errors of the workspace with them, such as a module it imports that is missing (add that one too) or a clash with a declaration of the project; resolve them with the person.',
        input: { name: z.string(), version: z.string().optional() },
        run: async (context, input) => attempt(async () => {
            const changed = writeLibraryModule(context.project.root, await readLibraryModule(input.name, input.version));
            return { ok: true, changed, errors: await context.project.check() };
        })
    })
};

async function attempt<T>(run: () => Promise<T>): Promise<T | { error: string }> {
    try {
        return await run();
    } catch (error) {
        return { error: (error as Error).message };
    }
}

export type Tools = Record<string, ToolDefinition<z.ZodRawShape>>;
