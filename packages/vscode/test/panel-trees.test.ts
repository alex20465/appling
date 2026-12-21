import { cpSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startInspectProcess, type InspectProcess } from '@appling/inspect/process';
import type { PanelState } from '@appling/inspect/panels';
import { GraphIndex } from '@appling/viz/views';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { changesTree, filterTree, projectTree } from '../src/panel-trees.js';

// the trees of a real snapshot: the inspect server's on the examples
let ide: InspectProcess;
let base: PanelState;
let index: GraphIndex;

beforeAll(async () => {
    const root = mkdtempSync(join(tmpdir(), 'appling-panels-'));
    cpSync(join(import.meta.dirname, '../../../examples'), root, { recursive: true });
    ide = await startInspectProcess(root, { main: join(import.meta.dirname, '../../inspect/out/server/main.js') });
    const snapshot = await (await fetch(`${ide.url}/api/snapshot`)).json();
    base = { snapshot, sessions: [], view: { lens: 'domain', tier: 'core', hidden: ['Enum'] }, modelView: 'levels', review: { on: false, rev: 'HEAD', marked: true, revisions: [] } };
    index = new GraphIndex(snapshot.graph);
}, 60000);
afterAll(() => ide?.close());

test('changes list every changed file with its elements and its diff', () => {
    const file = { path: 'sales.appling', status: 'modified' as const, before: 'a', after: 'b', elements: ['sales.Order'], sessions: ['s1'], at: new Date().toISOString() };
    const change = { qn: 'sales.Order', kind: 'Entity', status: 'changed' as const, props: ['doc'], edges: { added: [], removed: [] } };
    const state: PanelState = {
        ...base,
        sessions: [{ id: 's1', name: 'Claude Code', label: 'orders', color: '#fff' } as PanelState['sessions'][number]],
        live: { files: [file], diff: { added: [], changed: ['sales.Order'], removed: [], changes: [change] } as never, ghosts: { nodes: [], edges: [] } }
    };
    const tree = changesTree(state, index);
    expect(tree.map(n => n.label)).toEqual(['sales.appling']);
    expect(tree[0]).toMatchObject({ run: { type: 'liveDiff', path: 'sales.appling' } });
    expect(tree[0].description).toContain('orders');
    expect(tree[0].children![0]).toMatchObject({ label: 'sales.Order', status: 'changed', run: { type: 'action', action: { type: 'select', qn: 'sales.Order' } } });
    expect(changesTree(base, index)).toEqual([]);
});

test('a project lists its views, then its modules split by level down to the members', () => {
    const tree = projectTree('/p', index);
    expect(tree.slice(0, 4).map(n => [n.label, n.run])).toEqual([
        ['Levels', { type: 'action', action: { type: 'show', view: 'levels' } }],
        ['Use cases', { type: 'action', action: { type: 'show', view: 'usecases' } }],
        ['Screens', { type: 'action', action: { type: 'show', view: 'screens' } }],
        ['Layout', { type: 'action', action: { type: 'show', view: 'layout' } }]
    ]);
    const sales = tree.find(n => n.label === 'sales')!;
    expect(sales.run).toEqual({ type: 'action', action: { type: 'reveal', qn: 'sales' } });
    expect(sales.children!.map(n => n.label.slice(0, 2))).toEqual(expect.arrayContaining(['L1', 'L2', 'L3']));
    const domain = sales.children!.find(n => n.label === 'L1 Domain')!;
    expect(domain.run).toBeUndefined();
    const order = domain.children!.find(n => n.label === 'Order')!;
    expect(order).toMatchObject({ description: 'entity', run: { type: 'action', action: { type: 'reveal', qn: 'sales.Order' } } });
    const status = order.children!.find(n => n.tooltip === 'sales.Order.status')!;
    expect(status.label).toMatch(/^status: /);
    expect(status.run).toEqual({ type: 'action', action: { type: 'reveal', qn: 'sales.Order.status' } });
    // every declaration of the module stands in exactly one group
    const listed = sales.children!.flatMap(group => group.children!.map(n => n.tooltip));
    expect(listed.sort()).toEqual(index.children('sales').filter(n => n.kind !== 'Module').map(n => n.qn).sort());
    expect(projectTree('/p', undefined)).toHaveLength(4);
    // a project without layout support has no Layout view
    expect(projectTree('/p', undefined, false).map(n => n.label)).toEqual(['Levels', 'Use cases', 'Screens']);
});

test('the filters list every property with its values, ticked as the view settings say', () => {
    const tree = filterTree(base, index);
    expect(tree.map(n => n.label)).toEqual(['Tier', 'L1 Domain', 'L2 Behavior', 'L3 Application', 'L4 Interfaces', 'L5 Access', 'Modules']);
    expect(tree[0].children!.filter(n => n.checked).map(n => n.label)).toEqual(['Core']);
    expect(tree[0].children![1].run).toEqual({ type: 'action', action: { type: 'filter', tier: 'supporting' } });
    const kinds = tree[1].children!;
    expect(kinds.map(n => [n.label, n.checked])).toEqual([['entity', true], ['value', true], ['enum', false]]);
    expect(kinds[0].run).toEqual({ type: 'action', action: { type: 'filter', hidden: ['Enum', 'Entity'] } });
    expect(kinds[2].run).toEqual({ type: 'action', action: { type: 'filter', hidden: [] } });
    const modules = filterTree({ ...base, view: { ...base.view, hiddenModules: ['crm'] } }, index)[6].children!;
    expect(modules.find(n => n.label === 'crm')).toMatchObject({ checked: false, run: { type: 'action', action: { type: 'filter', hiddenModules: [] } } });
    expect(modules.find(n => n.label === 'sales')).toMatchObject({ checked: true, run: { type: 'action', action: { type: 'filter', hiddenModules: ['crm', 'sales'] } } });
});
