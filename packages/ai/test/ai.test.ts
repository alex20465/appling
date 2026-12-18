import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { expect, test } from 'vitest';
import { writeRegistry } from '@appling/codegen';
import type { Bubble, Show, Status } from '@appling/viz';
import { createMcpServer, MAX_ATTEMPTS, Project, type VisualHost } from '../src/index.js';
import { LIBRARY_TOOLS, diskContext } from '../src/tools.js';
import { serveLibrary } from '../../codegen/test/library-registry.js';

function workspace(): string {
    const root = mkdtempSync(join(tmpdir(), 'appling-ai-'));
    cpSync(join(import.meta.dirname, '../../../examples'), root, { recursive: true, filter: source => !source.endsWith('/layouts') });
    return root;
}

test('the MCP server exposes model and registry tools and the registry prompt', { timeout: 20000 }, async () => {
    const root = workspace();
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root).connect(serverTransport), client.connect(clientTransport)]);
    expect((await client.listTools()).tools.map(t => t.name).sort()).toEqual(['check', 'code_references', 'edit', 'graph_query', 'implementation_status', 'language_reference', 'library_add', 'library_read', 'library_search', 'read_source', 'record_code_references', 'registry_next', 'registry_update', 'run_tests', 'set_icons', 'simulate', 'write_model_file']);
    const text = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
    expect((await text('language_reference', {})).pages).toContainEqual({ page: 'overview', title: 'Language overview', description: expect.any(String) });
    expect((await text('language_reference', { page: 'domain' })).markdown).toContain('entity');
    expect((await text('language_reference', { page: 'nope' })).error).toContain('No page nope');
    expect(await text('check', {})).toEqual({ errors: [] });
    expect((await text('graph_query', { qn: 'sales.Order' })).contains).toContain('sales.Order.status');
    expect((await text('read_source', { qn: 'crm.Clerk' })).source).toBe('crm.appling:\nrole Clerk');
    expect(await text('edit', { operation: { op: 'rename', target: 'crm.Account.email', name: 'mail' } })).toEqual({ ok: true, changed: ['crm.appling'] });
    expect(readFileSync(join(root, 'crm.appling'), 'utf8')).toContain('mail: String');
    writeFileSync(join(root, 'models.py'), 'class Order(models.Model):\n    pass\n');
    const marked = { file: 'models.py', start: 2, end: 3, line: 1, fingerprint: expect.stringMatching(/^[0-9a-f]{8}$/) };
    expect(await text('record_code_references', { qn: 'sales.Order', places: [{ file: 'models.py', line: 1 }] })).toEqual([marked]);
    expect(readFileSync(join(root, 'models.py'), 'utf8')).toMatch(/^# @appling sales\.Order [0-9a-f]{8}\nclass Order/);
    expect((await text('record_code_references', { qn: 'sales.Nope', places: [] })).error).toBe('No element or sub-anchor sales.Nope.');
    expect((await text('code_references', { qn: 'sales.Order' })).references).toEqual([{ qn: 'sales.Order', ...marked, status: 'current' }]);
    expect(await text('code_references', {})).toEqual({ references: [] });
    // a use case step is no element, but its line carries code references by its sub-anchor address (#20)
    expect(await text('record_code_references', { qn: 'sales.Checkout#step[2]', places: [{ file: 'models.py', line: 3 }] })).toMatchObject([{ file: 'models.py', start: 4, end: 4, line: 3 }]);
    expect((await text('code_references', { qn: 'sales.Checkout' })).references).toMatchObject([{ qn: 'sales.Checkout#step[2]', status: 'current' }]);
    expect((await text('record_code_references', { qn: 'sales.Checkout#step[9]', places: [] })).error).toBe('No element or sub-anchor sales.Checkout#step[9].');
    await text('record_code_references', { qn: 'sales.Checkout#step[2]', places: [] });
    expect(readFileSync(join(root, 'models.py'), 'utf8')).not.toContain('step[2]');
    const prompt = await client.getPrompt({ name: 'implement_next_task' });
    expect((prompt.messages[0].content as { text: string }).text).toContain('registry_next');
});

test('library tools search, read and add modules, which the project then owns', async () => {
    const registry = await serveLibrary();
    process.env.APPLING_LIBRARY = registry.url;
    try {
        const root = mkdtempSync(join(tmpdir(), 'appling-ai-'));
        const context = diskContext(new Project(root));
        expect(await LIBRARY_TOOLS.library_search.run(context, { query: 'cr' })).toMatchObject({ modules: [{ name: 'crm', latest: '0.2.0' }] });
        expect(await LIBRARY_TOOLS.library_read.run(context, { name: 'todo', version: '0.1' })).toMatchObject({ version: '0.1.0', files: [{ path: 'todo.appling' }] });
        const todo = await LIBRARY_TOOLS.library_add.run(context, { name: 'todo' }) as { changed: string[], errors: string[] };
        expect(todo.changed).toEqual([join('models', 'todo.appling')]);
        expect(todo.errors.join('\n')).toContain("named 'auth.User'");
        expect(await LIBRARY_TOOLS.library_add.run(context, { name: 'auth' })).toEqual({ ok: true, changed: [join('models', 'auth.appling')], errors: [] });
        expect(await LIBRARY_TOOLS.library_add.run(context, { name: 'auth' })).toEqual({ error: `${join('models', 'auth.appling')} exists already; auth is not added.` });
    } finally {
        delete process.env.APPLING_LIBRARY;
        registry.server.close();
    }
});

test('registry tasks come in order, record attempts and stop after the limit', async () => {
    const root = workspace();
    writeFileSync(join(root, 'appling.config.json'), JSON.stringify({ generate: [{ extension: 'x', out: 'build/app' }] }));
    const entry = (qn: string, status: 'generated' | 'partial' | 'todo') => ({ qn, kind: 'Entity', layer: 'domain', status, steps: [], files: [], missing: status === 'generated' ? [] : [{ what: `finish ${qn}`, context: { props: {}, related: [] } }] });
    writeRegistry(join(root, 'build/app'), { extension: 'x', test: ['node', '-e', 'process.exit(0)'], entries: { a: entry('a', 'generated'), b: entry('b', 'partial'), c: entry('c', 'todo') } });
    const project = new Project(root);
    expect(project.nextTask()?.entry.qn).toBe('b');
    expect(project.updateTask('b', 'done')?.missing).toEqual([]);
    expect(project.nextTask()?.entry.qn).toBe('c');
    for (let i = 0; i < MAX_ATTEMPTS; i++) project.updateTask('c', 'partial', `try ${i}`);
    expect(project.nextTask()).toBeUndefined();
    expect(project.targets()[0].registry.entries.c.notes).toEqual(['try 0', 'try 1', 'try 2', 'stopped after 3 attempts']);
    expect(project.runTests()?.passed).toBe(true);
});

test('the simulate tool answers behavior questions and reports unknown elements as errors', async () => {
    const root = workspace();
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root).connect(serverTransport), client.connect(clientTransport)]);
    const ask = async (args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name: 'simulate', arguments: args })).content as { text: string }[])[0].text);
    expect((await ask({ question: 'reach', machine: 'sales.OrderFlow', state: 'cancelled' })).path.map((p: { trigger: string }) => p.trigger)).toEqual(['Cancel']);
    expect(await ask({ question: 'actors', action: 'sales.Cancel' })).toEqual([{ actor: 'crm.Employee', verdict: 'yes' }, { actor: 'sales.Shopper', verdict: 'no' }]);
    expect(await ask({ question: 'run', action: 'sales.Cancel', record: { status: 'draft' }, actor: 'sales.Shopper' })).toMatchObject({ allowed: 'no', outcome: 'refused' });
    expect(await ask({ question: 'risks', action: 'sales.Nope' })).toEqual({ error: 'No element sales.Nope.' });
});

test('write_model_file writes only files that keep the workspace valid, inside the workspace', async () => {
    const root = workspace();
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root).connect(serverTransport), client.connect(clientTransport)]);
    const write = async (path: string, source: string) => JSON.parse(((await client.callTool({ name: 'write_model_file', arguments: { path, source } })).content as { text: string }[])[0].text);
    expect(await write('billing/billing.appling', 'module billing {\n  entity Invoice {\n    number: String unique\n  }\n}\n')).toEqual({ ok: true, written: 'billing/billing.appling' });
    expect(readFileSync(join(root, 'billing/billing.appling'), 'utf8')).toContain('entity Invoice');
    expect((await write('broken.appling', 'module broken {\n  entity A {\n    b: Missing\n  }\n}\n')).ok).toBe(false);
    expect(await write('../outside.appling', 'module x {\n}\n')).toEqual({ ok: false, errors: ['The path must be a .appling file inside the project root.'] });
    const prompt = await client.getPrompt({ name: 'derive_model' });
    expect((prompt.messages[0].content as { text: string }).text).toContain('write_model_file');
});

function fakeCanvas() {
    const shown: Show[] = [];
    const bubbles: Bubble[] = [];
    const steps: Status[] = [];
    const host: VisualHost = {
        show: async (show, playbook) => { shown.push(show); if (playbook) bubbles.splice(0, bubbles.length, ...playbook); },
        bubble: bubble => { bubbles.push(bubble); return true; },
        selection: () => ({ open: true, qn: 'sales.OrderStatus.placed', view: shown.at(-1) }),
        reply: () => true,
        status: async status => { steps.push(status); }
    };
    return { host, shown, bubbles, steps };
}

test('set_icons keeps the icons of the canvas in the view settings, on every server, and checks targets and names', async () => {
    const root = workspace();
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root).connect(serverTransport), client.connect(clientTransport)]);
    const set = async (icons: Record<string, string>) => JSON.parse(((await client.callTool({ name: 'set_icons', arguments: { icons } })).content as { text: string }[])[0].text);
    expect(await set({ Entity: 'database', 'sales.Order': 'shopping-cart', '~': 'cpu' })).toEqual({ icons: { Entity: 'database', 'sales.Order': 'shopping-cart', '~': 'cpu' } });
    expect(await set({ '~': '' })).toEqual({ icons: { Entity: 'database', 'sales.Order': 'shopping-cart' } });
    expect(JSON.parse(readFileSync(join(root, '.appling/view.json'), 'utf8'))).toEqual({ icons: { Entity: 'database', 'sales.Order': 'shopping-cart' } });
    expect((await set({ 'sales.Nope': 'database' })).error).toContain('No module, declaration or kind sales.Nope.');
    expect((await set({ Entity: 'no-such-icon' })).error).toContain('No Lucide icon no-such-icon.');
});

async function visualClient(root: string, host: VisualHost) {
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root, { visualizer: host }).connect(serverTransport), client.connect(clientTransport)]);
    const text = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
    return { client, text };
}

test('with a visualizer the MCP server shows views and bubbles on the canvas', async () => {
    const window = fakeCanvas();
    const { client, text } = await visualClient(workspace(), window.host);
    expect(client.getServerCapabilities()?.experimental).toBeUndefined();
    expect(client.getInstructions()).toContain('The model is the source of truth for business logic.');
    expect(client.getInstructions()).toContain('visual_bubble');
    expect((await client.listTools()).tools.map(t => t.name)).toEqual(expect.arrayContaining(['visualize', 'visual_selection', 'visual_reply']));
    expect((await text('visualize', { view: 'machine', focus: ['sales.Order', 'sales.Nope'] })).error).toBe('The machine view draws Machine elements; not: sales.Order (Entity), sales.Nope (no such element).');
    expect(await text('visualize', { view: 'machine', focus: ['sales.OrderFlow'], title: 'Order lifecycle' })).toEqual({ shown: true });
    expect(window.shown).toEqual([{ view: 'machine', focus: ['sales.OrderFlow'], title: 'Order lifecycle' }]);
    expect(await text('visualize', { view: 'node', focus: ['sales.Order', 'crm'] })).toEqual({ shown: true });
    expect(await text('visual_bubble', { target: 'sales.Order.status', text: 'Moves through OrderFlow' })).toEqual({ placed: true });
    expect(await text('visual_bubble', { target: 'sales.Order', text: 'Stored here', code: 'class Order:', file: 'sales.appling', line: 3 })).toEqual({ placed: true });
    expect(window.bubbles.map(b => b.target)).toEqual(['sales.Order.status', 'sales.Order']);
    expect(await text('visual_bubble', { target: 'sales.Nope', text: 'x' })).toEqual({ placed: false, reason: 'No element sales.Nope.' });
    expect(await text('visual_bubble', { target: 'sales.Order', text: 'x', file: 'missing.py', line: 1 })).toEqual({ placed: false, reason: 'No file missing.py relative to the model folder.' });
    expect(await text('visual_playbook', { title: 'Orders', steps: [{ title: 'Nothing', description: 'x', target: 'sales.Nope' }] })).toEqual({ error: 'No element sales.Nope.' });
    expect(await text('visual_playbook', { title: 'Orders', steps: [{ title: 'The order', description: 'Stored here', target: 'sales.Order' }, { title: 'Its lifecycle', description: 'Moves it', target: 'sales.OrderFlow' }] })).toEqual({ shown: true, steps: 2 });
    expect(window.shown.at(-1)).toEqual({ view: 'node', focus: ['sales.Order', 'sales.OrderFlow'], title: 'Orders' });
    expect(window.bubbles).toEqual([{ target: 'sales.Order', title: 'The order', text: 'Stored here' }, { target: 'sales.OrderFlow', title: 'Its lifecycle', text: 'Moves it' }]);
    expect(await text('visual_selection', {})).toMatchObject({ open: true, qn: 'sales.OrderStatus.placed' });
    expect(await text('visual_status', { text: 'Implementing registry tasks', done: 2, total: 5 })).toEqual({ shown: true });
    expect(window.steps).toEqual([{ text: 'Implementing registry tasks', done: 2, total: 5 }]);
});

test('the MCP server without a visualizer has no visual tools', async () => {
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(workspace()).connect(serverTransport), client.connect(clientTransport)]);
    expect(client.getServerCapabilities()?.experimental).toBeUndefined();
    expect(client.getInstructions()).toContain('The model is the source of truth for business logic.');
    expect(client.getInstructions()).not.toContain('visual_bubble');
    expect((await client.listTools()).tools.map(t => t.name)).not.toContain('visualize');
});

test('a project that disables layouts offers no layout page and refuses a model that adds a layout', async () => {
    const root = workspace();
    writeFileSync(join(root, 'appling.config.json'), JSON.stringify({ layout: { enabled: false } }));
    const client = new Client({ name: 'test', version: '1' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([createMcpServer(root).connect(serverTransport), client.connect(clientTransport)]);
    const text = async (name: string, args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name, arguments: args })).content as { text: string }[])[0].text);
    expect(client.getInstructions()).toContain('Layouts are disabled in this project');
    expect((await text('language_reference', {})).pages.map((p: { page: string }) => p.page)).not.toContain('layout');
    expect((await text('language_reference', { page: 'layout' })).error).toContain('No page layout');
    const disabled = { ok: false, errors: ['Layouts are disabled: "layout": { "enabled": false } in appling.config.json. Leave the layout declarations out.'] };
    const frame = 'module frame {\n  page Home route "/home" {\n  }\n  layout Shell {\n    area page as main\n  }\n}\n';
    expect(await text('write_model_file', { path: 'frame.appling', source: frame })).toEqual(disabled);
    expect(existsSync(join(root, 'frame.appling'))).toBe(false);
    // the layouts the model already has stay, and so does every other change
    expect(await text('write_model_file', { path: 'frame.appling', source: frame.replace(/  layout[\s\S]*?\n  }\n/, '') })).toEqual({ ok: true, written: 'frame.appling' });
    expect(await text('edit', { operation: { op: 'add', parent: 'frame', source: 'layout Shell {\n  area page as main\n}' } })).toEqual(disabled);
    expect(readFileSync(join(root, 'frame.appling'), 'utf8')).not.toContain('layout');
    expect(await text('edit', { operation: { op: 'rename', target: 'crm.Account.email', name: 'mail' } })).toMatchObject({ ok: true });
    // with layouts the same server offers the page
    const [otherClient, otherServer] = InMemoryTransport.createLinkedPair();
    const enabled = new Client({ name: 'test', version: '1' });
    await Promise.all([createMcpServer(workspace()).connect(otherServer), enabled.connect(otherClient)]);
    expect(JSON.parse(((await enabled.callTool({ name: 'language_reference', arguments: {} })).content as { text: string }[])[0].text).pages.map((p: { page: string }) => p.page)).toContain('layout');
    expect(enabled.getInstructions()).not.toContain('Layouts are disabled');
});
