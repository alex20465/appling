import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { tierOf } from '@appling/model/tier';
import { buildGraph, diffGraphs, Simulator, withRemoved } from '@appling/model';
import { buildWorkspace, examples } from '../../lang/test/workspace.js';
import { bandsOf, columnsOf, layoutFlow, layoutProcess, layoutStates, layoutTree, layoutUseCases, port, relate } from '../src/layout.js';
import { joins, loads, sproutDelays, traces } from '../src/canvas/plant.js';
import {
    abilities, actionSummary, anchorOf, cardView, changeMarks, elementAt, implementationMarks, sessionMarks, entityActions, flowView, GraphIndex, growTree, lensOf, levelId, linked, modelPulse, layoutViews, peers, policyText, processView, reachedBy, regionsOf, relations, frameOf, barMenus, menuPath, modalsOf, pageParts, revealPath, revealSettings, screenFlow, search, sideId, trailOf, updatedDeclarations, useCaseDiagram,
    type Card, type Flow, type MenuItem, type ScreenDialog, type TreeNode
} from '../src/views.js';

const OFFERED = ['crm.Contact', 'crm.Lose', 'crm.Win', 'sales.Cancel'];

const DOMAIN = { lens: 'domain' as const };

async function indexOf(sources: Record<string, string>) {
    const { documents, services } = await buildWorkspace(sources);
    return new GraphIndex(buildGraph(documents.map(d => d.parseResult.value as Model), services));
}

const CATALOG = `module catalog {
  enum Kind { book }
  entity Product {
    kind: Kind
    tags: ProductTag[]
  }
  entity Tag {
    label: String
  }
  entity link ProductTag {
    product: Product
    tag: Tag?
  }
}
`;

/** Each node as its level, label and what it unfolds upwards and downwards, with its children indented below it. */
const outline = (node: TreeNode, depth = 0): string[] => [
    `${'  '.repeat(depth)}${node.type === 'element' ? `L${node.level} ${node.label} ${node.up}↑ ${node.down}↓${node.links ? ` also ${node.links.join(', ')}` : ''}` : `${node.label} (${node.count})`}`,
    ...(node.children ?? []).flatMap(c => outline(c, depth + 1))
];

test('the pyramid starts folded at the seed and unfolds modules, then the declarations of the entry level, then each side of a declaration', async () => {
    const index = await indexOf(examples());
    expect(outline(growTree(index, DOMAIN, new Set(), 'shop'))).toEqual(['shop (2)']);
    const open = new Set(['~', '~/sales', sideId('~/sales/sales.Order', 'up'), sideId('~/sales/sales.Order/sales.Cancel', 'up')]);
    expect(outline(growTree(index, DOMAIN, open))).toEqual([
        'model (2)',
        '  sales (3)',
        '    L1 Order 14↑ 0↓',
        '      L2 Cancel 5↑ 0↓ also sales.Checkout, sales.CancelOrder, crm.Clerk',
        '        L4 Orders 4↑ 0↓',
        '        L4 OrderDetail 4↑ 0↓',
        '      L2 PlaceOrder 5↑ 0↓',
        '      L2 PaymentReceived 1↑ 0↓',
        '      L2 OrderPlaced 0↑ 0↓',
        '      L2 OrderFlow 0↑ 0↓',
        '      L2 ExpireDrafts 0↑ 0↓',
        '      L3 Checkout 2↑ 0↓',
        '      L3 CancelOrder 1↑ 0↓',
        '      L3 OpenOrders 2↑ 0↓',
        '      L3 OrdersOf 1↑ 0↓',
        '      L3 OrderSummary 3↑ 0↓',
        '      L5 crm.Clerk 0↑ 0↓',
        '      L5 Customer 0↑ 0↓',
        '      L5 Shopper 0↑ 0↓',
        '    L1 Line 0↑ 0↓',
        '    L1 OrderStatus 2↑ 0↓',
        '  crm (3)'
    ]);
    expect(growTree(index, DOMAIN, open).children!.find(m => m.label === 'sales')!.fact).toBe('3 declarations');
});

test('an element with an annotation carries it as its note', async () => {
    const index = await indexOf({ 'm.appling': 'module m { entity A holds "Mirrors the ERP" { } entity B { } }' });
    const elements = growTree(index, DOMAIN, new Set(['~', '~/m'])).children![0].children!;
    expect(elements.map(e => [e.label, e.note])).toEqual([['A', { keyword: 'holds', text: 'Mirrors the ERP' }], ['B', undefined]]);
});

test('a module and an element with a title show it instead of their name', async () => {
    const index = await indexOf({ 'm.appling': 'module m title "Shop" { entity A title "Order" { } entity B { } }' });
    const module = growTree(index, DOMAIN, new Set(['~', '~/m'])).children![0];
    expect([module.label, ...module.children!.map(e => e.label)]).toEqual(['Shop', 'Order', 'B']);
});

test('a level in between unfolds both ways, and away from it a branch keeps its direction', async () => {
    const index = await indexOf(examples());
    const open = new Set(['~', '~/sales', sideId('~/sales/sales.OpenOrders', 'up'), sideId('~/sales/sales.OpenOrders', 'down'), sideId('~/sales/sales.OpenOrders/sales.Orders', 'up')]);
    const query = growTree(index, { ...DOMAIN, lens: 'application' }, open).children!.find(m => m.label === 'sales')!.children!.find(n => n.qn === 'sales.OpenOrders')!;
    expect(outline(query)).toEqual([
        'L3 OpenOrders 2↑ 2↓',
        '  L4 PublicApi 5↑ 0↓',
        '  L4 Orders 4↑ 0↓',
        '    L5 crm.Clerk 0↑ 0↓',
        '    L5 Customer 0↑ 0↓',
        '    L5 Shopper 0↑ 0↓',
        '    L5 crm.Employee 0↑ 0↓',
        '  L1 Order 0↑ 0↓',
        '  L1 OrderStatus 0↑ 0↓'
    ]);
    expect(query.children!.map(n => n.side)).toEqual(['up', 'up', 'down', 'down']);
});

test('the top level leads through the pages and interfaces that expose what its policies name', async () => {
    const index = await indexOf(examples());
    const names = (qn: string, side: 'up' | 'down') => linked(index, qn, side).map(n => n.qn).sort();
    // what a page of the role already exposes shows under the page, the entities its policies name stay direct
    expect(names('crm.Clerk', 'down')).toEqual([
        'crm.Account', 'crm.ConvertFlow', 'crm.FollowUp', 'crm.Lead', 'crm.LeadDetail', 'crm.Leads', 'sales.CancelOrder', 'sales.Order', 'sales.OrderDetail', 'sales.Orders', 'sales.PublicApi'
    ]);
    expect(names('crm.Employee', 'down')).toEqual(['crm.ConvertFlow', 'crm.LeadDetail', 'crm.Leads', 'sales.OrderDetail', 'sales.Orders', 'sales.PublicApi']);
    expect(names('sales.Orders', 'up')).toEqual(['crm.Clerk', 'crm.Employee', 'sales.Customer', 'sales.Shopper']);
    expect(names('sales.Orders', 'down')).toEqual(['sales.Cancel', 'sales.OpenOrders', 'sales.OrderSummary']);
    expect(peers(index, 'sales.Order.customer').sort()).toEqual(['crm.Account', 'sales.Line', 'sales.OrderStatus']);
    expect(peers(index, 'crm.Clerk')).toEqual(['crm.Employee']);
});

test('a side that leads to several levels unfolds one of them when asked to, an actor also into the actions its pages offer it', async () => {
    const index = await indexOf(examples());
    const ACCESS = { ...DOMAIN, lens: 'access' as const };
    const declaration = (settings: typeof DOMAIN | typeof ACCESS, qn: string, open: string[] = []) => growTree(index, settings, new Set(['~', '~/crm', '~/sales', ...open])).children!.flatMap(m => m.children!).find(n => n.qn === qn)!;
    const actor = (open: string[] = []) => declaration(ACCESS, 'crm.Employee', open);
    const id = actor().id;
    expect(actor().choices).toEqual({ down: [{ level: 4, label: 'Interfaces', count: 6 }, { level: 2, label: 'Actions', count: OFFERED.length }] });
    expect(actor([sideId(id, 'down')]).children!.every(n => n.level === 4)).toBe(true);
    // the actions of its pages, without those the actor is refused
    expect(actor([sideId(id, 'down'), levelId(id, 'down', 2)]).children!.map(n => n.qn).sort()).toEqual(OFFERED);
    // any declaration: an entity leads up to three levels
    const order = declaration(DOMAIN, 'sales.Order');
    expect(order.choices!.up!.map(c => c.level)).toEqual([5, 3, 2]);
    expect(order.choices!.up!.reduce((sum, c) => sum + c.count, 0)).toBe(order.up);
    const picked = declaration(DOMAIN, 'sales.Order', [sideId(order.id, 'up'), levelId(order.id, 'up', 3)]);
    expect(picked.children!.map(n => n.level)).toEqual(order.choices!.up!.filter(c => c.level === 3).flatMap(c => Array(c.count).fill(3)));
    // two levels of one side open at once, each marked
    const both = declaration(DOMAIN, 'sales.Order', [sideId(order.id, 'up'), levelId(order.id, 'up', 3), levelId(order.id, 'up', 5)]);
    expect(both.choices!.up!.map(c => !!c.open)).toEqual([true, true, false]);
    expect([...new Set(both.children!.map(n => n.level))]).toEqual([3, 5]);
    // an open side without a level shows everything
    expect(declaration(DOMAIN, 'sales.Order', [sideId(order.id, 'up')]).choices!.up!.every(c => c.open)).toBe(true);
});

test('an empty module shows on every level', async () => {
    const index = await indexOf({ ...examples(), 'billing.appling': 'module billing {\n}\n', 'tags.appling': 'module tags {\n  entity Tag {\n    label: String\n  }\n}\n' });
    const open = new Set(['~', '~/billing']);
    const behavior = growTree(index, { ...DOMAIN, lens: 'behavior' }, open);
    expect(behavior.children!.find(m => m.label === 'billing')).toMatchObject({ fact: 'empty', count: 0 });
    // a module with declarations, none of them on this level, is left out
    expect(behavior.children!.map(m => m.label)).not.toContain('tags');
});

test('a trail draws only the elements shown one after another, each unfolded where the pyramid already has it', async () => {
    const index = await indexOf(examples());
    const { unfolded, trail, ids } = trailOf(index, DOMAIN, ['sales.Order', 'sales.Cancel', 'crm.Account', 'sales.Main']);
    expect(ids).toEqual(['~/sales/sales.Order', '~/sales/sales.Order/sales.Cancel', '~/crm/crm.Account', undefined]);
    const tree = growTree(index, DOMAIN, unfolded, 'shop', trail);
    expect(tree.children!.map(m => [m.label, m.children!.map(n => n.label)])).toEqual([['sales', ['Order']], ['crm', ['Account']]]);
    const cancel = tree.children![0].children![0].children!.find(n => n.qn === 'sales.Cancel')!;
    // what Order already drew is joined, not drawn again
    expect(cancel.children!.map(n => n.label)).toEqual(['Orders', 'OrderDetail']);
    expect(cancel.links).toEqual(['sales.Checkout', 'sales.CancelOrder', 'crm.Clerk']);
    expect(trailOf(index, { ...DOMAIN, lens: 'behavior' }, ['sales.OrderFlow']).ids).toEqual(['~/sales/sales.OrderFlow']);
    expect([lensOf('Machine'), lensOf('Field')]).toEqual(['behavior', undefined]);
});

test('a folded trail draws each element in its module without what unfolds from it', async () => {
    const index = await indexOf(examples());
    const { unfolded, trail, ids } = trailOf(index, DOMAIN, ['sales.Order', 'sales.OrderStatus', 'sales.Main'], true);
    expect(ids).toEqual(['~/sales/sales.Order', '~/sales/sales.OrderStatus', undefined]);
    const drawn: string[] = [];
    const walk = (node: { id: string, children?: unknown[] }) => { drawn.push(node.id); (node.children as typeof node[] | undefined)?.forEach(walk); };
    walk(growTree(index, DOMAIN, unfolded, undefined, trail));
    expect(drawn).toEqual(['~', '~/sales', '~/sales/sales.Order', '~/sales/sales.OrderStatus']);
});

test('facts say what a declaration is about, and a selection reveals its declaration in the lens that has it', async () => {
    const index = await indexOf(examples());
    const fact = (qn: string) => {
        const node = index.nodes.get(qn)!;
        const modules = growTree(index, { lens: lensOf(node.kind)! }, new Set(['~', `~/${node.module}`])).children!;
        return modules.flatMap(m => m.children ?? []).find(n => n.qn === qn)!.fact;
    };
    expect(fact('sales.Order')).toBe('');
    expect(fact('sales.Cancel')).toBe('on Order');
    expect(fact('sales.OrderFlow')).toBe('on Order.status');
    expect(fact('sales.ExpireDrafts')).toBe('runs Cancel');
    expect(fact('sales.OpenOrders')).toBe('from Order');
    expect(revealPath(index, { ...DOMAIN, lens: 'behavior' }, 'sales.PlaceOrder.EmptyOrder')).toEqual(['~', '~/sales']);
    expect(revealPath(index, DOMAIN, 'sales.PlaceOrder')).toEqual([]);
});

test('the search finds every element by its name, and its settings draw what it found', async () => {
    const index = await indexOf(examples());
    const found = (text: string) => search(index, text).map(n => n.qn);
    expect(found(' ')).toEqual([]);
    expect(found('order')[0]).toBe('sales.Order');
    expect(found('placeo')[0]).toBe('sales.PlaceOrder');
    expect(found('placed_at')).toContain('sales.Order.placed_at');
    expect(found('sales.order.')).toContain('sales.Order.placed_at');
    expect(search(index, 'a', 5)).toHaveLength(5);
    // every term matches the name, the qualified name or the kind, in any order
    expect(found('action order')[0]).toBe('sales.PlaceOrder');
    expect(found('order action')).toEqual(found('action order'));
    expect(search(index, 'action order').every(n => n.kind === 'Action')).toBe(true);
    expect(found('entity order')[0]).toBe('sales.Order');
    expect(search(index, 'usecase', 50).map(n => n.kind)).toContain('UseCase');
    expect(found('action nothingnamedso')).toEqual([]);
    // declaring lines that are no elements are found by their sub-anchor address
    expect(index.graph.anchors!.length).toBeGreaterThan(0);
    const anchor = index.graph.anchors![0];
    expect(search(index, anchor.address, 50).map(n => n.qn)).toContain(anchor.address);
    expect(found('step[1]')[0]).toMatch(/#step\[1\]$/);
    const settings = revealSettings(index, DOMAIN, 'sales.PlaceOrder.EmptyOrder');
    expect(settings.lens).toBe('behavior');
    expect(revealPath(index, settings, 'sales.PlaceOrder.EmptyOrder')).toEqual(['~', '~/sales']);
    const drawn = (qn: string) => JSON.stringify(growTree(index, revealSettings(index, DOMAIN, qn), new Set(revealPath(index, revealSettings(index, DOMAIN, qn), qn)))).includes(`"qn":"${index.declaration(qn)}"`);
    for (const node of index.graph.nodes.filter(n => lensOf(index.nodes.get(index.declaration(n.qn))!.kind))) expect(drawn(node.qn), node.qn).toBe(true);
    expect(revealSettings(index, DOMAIN, 'sales')).toEqual(DOMAIN);
    const hidden = { ...DOMAIN, hidden: ['Enum', 'Role'] };
    const kinds = (settings: typeof hidden) => JSON.stringify(growTree(index, settings, new Set(['~', '~/sales'])));
    expect(kinds({ ...hidden, hidden: [] })).toContain('"kind":"Enum"');
    expect(kinds(hidden)).not.toContain('"kind":"Enum"');
    expect(kinds(hidden)).toContain('"kind":"Entity"');
    expect(revealSettings(index, hidden, 'sales.OrderStatus').hidden).toEqual(['Role']);
});

test('an entity lists its actions with the transitions they drive, and who creates it', async () => {
    const index = await indexOf(examples());
    expect(entityActions(index, 'sales.Order')).toEqual([
        { qn: 'sales.PlaceOrder', transitions: ['draft -> placed'], creates: false },
        { qn: 'sales.Cancel', transitions: ['draft, placed -> cancelled'], creates: false }
    ]);
    const catalog = await indexOf({ 'c.appling': 'module c {\n  entity Tag {\n    label: String\n  }\n  action AddTag {\n    input {\n      label: String\n    }\n    effect {\n      create Tag { label = label }\n    }\n  }\n}\n' });
    expect(entityActions(catalog, 'c.Tag')).toEqual([{ qn: 'c.AddTag', transitions: [], creates: true }]);
});

test('an action summary says what it takes, requires and changes', async () => {
    const index = await indexOf(examples());
    expect(actionSummary(index, 'sales.PlaceOrder')).toEqual({
        on: 'sales.Order',
        inputs: [],
        requires: ['requires { lines.size() > 0 } else EmptyOrder'],
        changes: ['set placed_at = now', 'OrderFlow: draft -> placed', '  emit OrderPlaced { order = this }'],
        errors: ['EmptyOrder'],
        consistency: undefined
    });
    expect(actionSummary(index, 'sales.Cancel').inputs).toEqual(['reason: String?']);
});

test('relations lift members to declarations and group them by layer', async () => {
    const index = await indexOf(examples());
    const grouped = (qn: string, direction: 'uses' | 'usedBy') => Object.fromEntries([...relations(index, qn, direction)].map(([l, r]) => [l, r.map(x => x.qn)]));
    const via = (qn: string, direction: 'uses' | 'usedBy') => Object.fromEntries([...relations(index, qn, direction).values()].flat().map(r => [r.qn, r.via]));
    expect(grouped('sales.Order', 'usedBy')).toEqual({
        behavior: ['sales.OrderPlaced', 'sales.PaymentReceived', 'sales.PlaceOrder', 'sales.Cancel', 'sales.OrderFlow', 'sales.ExpireDrafts'],
        application: ['sales.OpenOrders', 'sales.OrdersOf', 'sales.OrderSummary', 'sales.Checkout', 'sales.CancelOrder'],
        cross: ['sales.ClerkCancelsDraft', 'sales.EmptyOrderIsRefused', 'sales.OnlyOwnOrders']
    });
    expect(grouped('sales.Order', 'uses')).toEqual({ domain: ['crm.Account', 'sales.Line', 'sales.OrderStatus'], cross: ['crm.Clerk', 'sales.Customer', 'sales.Shopper'] });
    expect(via('sales.Order.placed_at', 'usedBy')).toEqual({ 'sales.PlaceOrder': ['effect[set placed_at]'], 'sales.OpenOrders': [], 'sales.OrdersOf': [] });
    expect(via('sales.Order', 'uses')['crm.Account']).toEqual(['customer']);
    expect(via('sales.PlaceOrder', 'usedBy')).toMatchObject({ 'sales.OrderFlow': ['transition[draft->placed]'], 'sales.PublicApi': ['endpoint[POST /orders/{id}/place]'] });
    expect(grouped('sales.PlaceOrder', 'usedBy')).toEqual({
        behavior: ['sales.OrderFlow'], application: ['sales.Checkout'], interface: ['sales.PublicApi'], experience: ['sales.OrderDetail'],
        cross: ['sales.EmptyOrderIsRefused', 'sales.OnlyOwnOrders']
    });
});

test('change marks lift members to their declaration and skip removed elements', async () => {
    const index = await indexOf(examples());
    const marks = changeMarks(index, { added: ['sales.OrderFlow', 'sales.Order.placed_at', 'sales.Gone'], changed: ['crm.Account', 'sales.OrderFlow'] });
    expect(Object.fromEntries(marks)).toEqual({ 'sales.OrderFlow': 'added', 'sales.Order': 'changed', 'crm.Account': 'changed' });
});

test('session marks lift members to their declaration; the first session wins', async () => {
    const index = await indexOf(examples());
    const marks = sessionMarks(index, [
        { element: 'sales.Order.status', color: 'green', label: 'Totals', session: 'a' },
        { element: 'sales.Order', color: 'blue', label: 'Status', session: 'b' },
        { element: 'sales.Gone', color: 'blue', label: 'Status', session: 'b' }
    ]);
    expect([...marks].map(([qn, m]) => [qn, m.session])).toEqual([['sales.Order', 'a']]);
});

test('implementation marks roll members up into their declaration and declarations into their module', async () => {
    const index = await indexOf(examples());
    const states = Object.fromEntries(index.graph.nodes.map(n => [n.qn, { state: 'implemented' as const }]));
    states['sales.Order.status'] = { state: 'unimplemented' as const };
    states['crm.Account'] = { state: 'unimplemented' as const };
    const marks = implementationMarks(index, states);
    expect(marks.get('sales.Order')).toBe('partial');
    expect(marks.get('sales.OrderStatus')).toBe('implemented');
    expect(marks.get('sales')).toBe('partial');
    expect(marks.get('crm')).toBe('partial');
    expect(marks.has('sales.Order.status')).toBe(false);
});

test('removed elements put back into the graph are marked removed, their members lift as changed', async () => {
    const graphOf = async (source: string) => {
        const { documents, services } = await buildWorkspace({ 'm.appling': source });
        return buildGraph(documents.map(d => d.parseResult.value as Model), services);
    };
    const before = await graphOf('module m {\n  entity A {\n    x: String\n    y: String\n  }\n  entity B {\n    z: String\n  }\n}');
    const after = await graphOf('module m {\n  entity A {\n    x: String\n  }\n}');
    const diff = diffGraphs(before, after);
    const index = new GraphIndex(withRemoved(before, after, diff));
    expect(Object.fromEntries(changeMarks(index, diff))).toEqual({ 'm.A': 'changed', 'm.B': 'removed' });
    expect(Object.fromEntries(changeMarks(index, diff, true))).toEqual({ 'm.A': 'changed', 'm.B': 'removed', m: 'changed' });
    const drawn = (node: TreeNode): string[] => [...(node.type === 'element' ? [node.qn!] : []), ...(node.children ?? []).flatMap(drawn)];
    expect(drawn(growTree(index, DOMAIN, new Set(['~', '~/m'])))).toEqual(['m.A', 'm.B']);
});

test('the element at an offset is the innermost one', () => {
    const locations = { m: { uri: 'u', start: 0, end: 100 }, 'm.E': { uri: 'u', start: 10, end: 50 }, 'm.E.f': { uri: 'u', start: 20, end: 30 } };
    expect([5, 15, 25, 60].map(o => elementAt(locations, 'u', o))).toEqual(['m', 'm.E', 'm.E.f', 'm']);
});

test('abilities group what an actor may do, pages with the actions they offer', async () => {
    const index = await indexOf(examples());
    const groups = abilities(index, new Simulator(index.graph).access('sales.Shopper'));
    expect([...groups.keys()]).toEqual(['Actions', 'Pages', 'Use cases', 'Queries', 'Data']);
    expect(groups.get('Pages')!.map(p => [p.target, p.verdict, p.offers!.map(o => `${o.target} ${o.verdict}`)])).toEqual([
        ['crm.Leads', 'no', ['crm.Contact no', 'crm.Lose no']],
        ['crm.LeadDetail', 'no', ['crm.Win no', 'crm.Lose no']],
        ['sales.Orders', 'depends', ['sales.Cancel no']],
        ['sales.OrderDetail', 'depends', ['sales.PlaceOrder depends', 'sales.Cancel no']]
    ]);
    expect(policyText(index, 'sales.Order.policy[read]')).toBe('Order policy[read]: actor.is(crm.Clerk) || (actor.is(Customer) && customer == actor.account)');
    expect(policyText(index, 'sales.PlaceOrder.policy[]')).toBe('PlaceOrder policy: actor.is(Customer) && customer == actor.account');
});

const text = (cards: Card[]) => cards.map(card => ({
    title: `${card.title}${card.tag ? ` (${card.tag})` : ''}`,
    sections: card.sections.map(s => `${s.title ?? ''}: ${s.rows.map(r => `${r.text}${r.note ? ` [${r.note}]` : ''}`).join('; ')}`)
}));

/** Nodes as `label (tag)`, edges as `from -label-> to [note]`, by label. */
const chart = (flow: Flow) => {
    const label = new Map(flow.nodes.map(n => [n.id, n.label]));
    return {
        nodes: flow.nodes.map(n => `${n.label}${n.tag ? ` (${n.tag})` : ''}${n.note ? ` [${n.note}]` : ''}`),
        edges: flow.edges.map(e => `${label.get(e.from)} -${e.label ?? ''}-> ${label.get(e.to)}${e.note ? ` [${e.note}]` : ''}`)
    };
};

test('a machine view is a flowchart of the states with one edge per transition and state it leaves', async () => {
    const index = await indexOf(examples());
    const flow = flowView(index, 'machine', ['sales.OrderFlow']);
    expect(chart(flow)).toEqual({
        nodes: ['draft (initial)', 'placed', 'paid (final)', 'cancelled (final)'],
        edges: ['draft -PlaceOrder-> placed', 'placed -on PaymentReceived-> paid', 'draft -Cancel-> cancelled [when !has(paid_at) · job ExpireDrafts]', 'placed -Cancel-> cancelled [when !has(paid_at)]']
    });
    expect(flow.edges.map(e => e.qn)).toEqual(['sales.PlaceOrder', 'sales.PaymentReceived', 'sales.Cancel', 'sales.Cancel']);
    const placed = layoutFlow(flow);
    const y = new Map(placed.nodes.map(n => [n.node.label, n.y]));
    expect(y.get('draft')).toBeLessThan(y.get('placed')!);
    expect(y.get('placed')).toBeLessThan(y.get('paid')!);
    expect(placed.nodes.every(n => n.x - n.width / 2 >= 0 && n.x + n.width / 2 <= placed.width)).toBe(true);
    const corners = placed.edges.map(e => e.path.slice(2).split(' L ').map(p => p.split(' ').map(Number)));
    expect(corners.every(points => points.slice(1).every(([x, y], i) => x === points[i][0] || y === points[i][1]))).toBe(true);
});

test('one action of several targets is one edge per target', async () => {
    const index = await indexOf({ 'm.appling': `module m {
  enum S { a b c }
  entity E {
    s: S state default a
  }
  action Go on E {
  }
  machine F on E.s {
    transition a -> b via Go
    transition a -> c via Go
  }
}
` });
    expect(chart(flowView(index, 'machine', ['m.F'])).edges).toEqual(['a -Go-> b', 'a -Go-> c']);
});

test('an action card says between which states it moves, who may run it and what it requires and changes', async () => {
    const cards = cardView(await indexOf(examples()), 'action', ['sales.PlaceOrder']);
    expect(text(cards)).toEqual([{
        title: 'PlaceOrder (on Order)',
        sections: [
            'States: draft → placed', 'Who: Employee: no; Shopper: depends', 'Requires: requires { lines.size() > 0 } else EmptyOrder',
            'Changes: set placed_at = now; emit OrderPlaced { order = this }', 'Errors: EmptyOrder',
            'Used by: Checkout [usecase]; PublicApi [interface]; OrderDetail [page]; EmptyOrderIsRefused [scenario]; OnlyOwnOrders [scenario]'
        ]
    }]);
});

test('a use case is a flowchart of its steps with its error handlers and timeouts branching off, and event cards list emitters and consumers', async () => {
    const index = await indexOf(examples());
    expect(chart(flowView(index, 'usecase', ['sales.Checkout']))).toEqual({
        nodes: ['Checkout (usecase) [order: Order]', 'PlaceOrder', 'Payments.Charge', 'Cancel', 'await PaymentReceived', 'Cancel'],
        edges: ['Checkout --> PlaceOrder', 'PlaceOrder --> Payments.Charge', 'Payments.Charge -Declined-> Cancel', 'Payments.Charge --> await PaymentReceived', 'await PaymentReceived -timeout 24h-> Cancel']
    });
    expect(text(cardView(index, 'event', ['sales.OrderPlaced', 'sales.PaymentReceived']))).toEqual([
        { title: 'OrderPlaced (event)', sections: ['Fields: order: Order', 'Emitted by: PlaceOrder'] },
        { title: 'PaymentReceived (event)', sections: ['Fields: order: Order', 'Triggers: OrderFlow: placed → paid', 'Resumes: Checkout'] }
    ]);
    expect(anchorOf(index, 'sales.Order.status', new Set(['sales', 'sales.Order']))).toBe('sales.Order');
});

test('a new model pulses the elements it added or changed inside', async () => {
    const before = await indexOf({ 'm.appling': 'module m {\n  entity A {\n    x: String\n  }\n  entity B {\n    y: String\n  }\n}' });
    const after = await indexOf({ 'm.appling': 'module m {\n  entity A {\n    renamed: String\n  }\n  entity B {\n    y: String\n  }\n  entity C {\n    z: String\n  }\n}' });
    expect(Object.fromEntries(modelPulse(before, after, ['m', 'm.A', 'm.B', 'm.C', 'm.A']))).toEqual({ m: 'changed', 'm.A': 'changed', 'm.C': 'added' });
    expect(modelPulse(after, after, ['m', 'm.A']).size).toBe(0);
    // Following updates visits the changed and added declarations in model order, never the module or a member.
    expect(updatedDeclarations(before, after)).toEqual(['m.A', 'm.C']);
});

test('new nodes sprout generation by generation, siblings one after another', async () => {
    const index = await indexOf(examples());
    const first = layoutTree(growTree(index, DOMAIN, new Set(['~'])), 1);
    const seedOnly = sproutDelays(first, new Map());
    expect(seedOnly.get('~')).toBe(0);
    expect(first.filter(p => p.parent).map(p => seedOnly.get(p.node.id))).toEqual(expect.arrayContaining([240, 285]));
    const module = first.find(p => p.node.type === 'module')!.node.id;
    const next = layoutTree(growTree(index, DOMAIN, new Set(['~', module])), 1);
    const delays = sproutDelays(next, seedOnly);
    expect(delays.get(module)).toBe(seedOnly.get(module));
    const shoots = next.filter(p => p.parent?.node.id === module);
    expect(Math.min(...shoots.map(p => delays.get(p.node.id)!))).toBe(0);
    expect(loads(next).get(module)).toBe(shoots.length);
});

test('unfolding a declaration moves none of its level past another: each keeps its row and its place in it', async () => {
    const index = await indexOf(examples());
    const open = new Set(['~', '~/sales', sideId('~/sales/sales.Order', 'up')]);
    const level = (unfolded: Set<string>) => layoutTree(growTree(index, DOMAIN, unfolded), 1).filter(p => p.node.level === 2);
    const order = (chips: ReturnType<typeof level>) => [...chips].sort((a, b) => a.y - b.y || a.x - b.x).map(p => p.node.label);
    const rowOf = (chips: ReturnType<typeof level>) => Object.fromEntries(chips.map(p => [p.node.label, new Set(chips.filter(c => c.y < p.y).map(c => c.y)).size]));
    const before = level(open);
    expect(before.length).toBe(6);
    for (const { node } of before.filter(p => p.node.up)) {
        const after = level(new Set([...open, sideId(node.id, 'up')]));
        expect(order(after), node.label).toEqual(order(before));
        expect(rowOf(after), node.label).toEqual(rowOf(before));
    }
});

test('the declarations of a module stand in a grid per tier, and folded modules share the rows between unfolded ones', async () => {
    const entities = (tier: string, count: number) => Array.from({ length: count }, (_, i) => `  entity ${tier === 'core' ? 'Main' : 'Extra'}${i} ${tier} {\n    label: String\n  }\n`).join('');
    const index = await indexOf({ 'm.appling': `module m {\n${entities('core', 5)}${entities('peripheral', 2)}}\n`, 'n.appling': `module n {\n${entities('core', 1)}}\n`, 'o.appling': `module o {\n${entities('core', 1)}}\n` });
    const placed = (open: string[]) => layoutTree(growTree(index, DOMAIN, new Set(['~', ...open])), 1);
    const shape = (chips: ReturnType<typeof placed>) => [...Map.groupBy(chips, p => p.y).values()].map(row => row.length);
    const open = placed(['~/m']);
    const of = (tier: string) => open.filter(p => p.node.type === 'element' && tierOf(p.node.score) === tier);
    expect(shape(of('core'))).toEqual([3, 2]);
    expect(shape(of('peripheral'))).toEqual([2]);
    const folded = placed([]).filter(p => p.node.type === 'module');
    expect(shape(folded)).toEqual([2, 1]);
});

test('however far the pyramid unfolds, every level keeps its band, no nodes overlap and no trace runs through a node', async () => {
    const index = await indexOf(examples());
    const lenses = ['domain', 'behavior', 'application', 'interfaces', 'access'] as const;
    for (const lens of lenses) {
        const settings = { lens };
        const entry = lenses.indexOf(lens) + 1;
        const open = new Set(['~']);
        let after = layoutTree(growTree(index, settings, open), entry);
        for (let step = 0; step < 5; step++) {
            for (const { node } of after) open.add(node.id).add(sideId(node.id, 'up')).add(sideId(node.id, 'down'));
            after = layoutTree(growTree(index, settings, open), entry);
        }
        const chips = after.filter(p => p.node.type === 'element');
        // every declaration is drawn once, and every join leads to a drawn one on another level
        expect(new Set(chips.map(p => p.node.qn)).size).toBe(chips.length);
        const joined = joins(after);
        expect(joined.length).toBe(after.reduce((all, p) => all + (p.node.links?.length ?? 0), 0));
        // a join runs in straight stretches and through no chip but the two it joins
        for (const { id, from, to, points } of joined) for (const [i, [x2, y2]] of points.slice(1).entries()) {
            const [x1, y1] = points[i];
            for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const chip of chips) if (chip.node.id !== from && chip.node.id !== to) {
                expect(Math.abs(x1 + (x2 - x1) * t - chip.x) < 116 && Math.abs(y1 + (y2 - y1) * t - chip.y) < 26, `${id} through ${chip.node.id}`).toBe(false);
            }
        }
        const columns = columnsOf(after);
        expect(columns.map(c => c.tier)).toEqual(['peripheral', 'core', 'supporting', 'internal']);
        for (const p of chips) {
            const column = columns.find(c => c.tier === tierOf(p.node.score))!;
            expect(p.x - 116 > column.left && p.x + 116 < column.right, p.node.id).toBe(true);
        }
        // the frame of a module holds its declarations and no other chip
        for (const frame of after.filter(p => p.node.type === 'module' && p.node.children)) for (const p of chips) {
            expect(Math.abs(p.x - frame.x) + 116 < frame.width / 2 && Math.abs(p.y - frame.y) + 26 < frame.height / 2, `${p.node.id} in ${frame.node.id}`).toBe(p.parent === frame);
        }
        const bands = bandsOf(after);
        for (const [i, band] of bands.entries()) if (i) expect(band.bottom, `L${band.level}`).toBe(bands[i - 1].top);
        for (const p of chips) {
            const band = bands.find(b => b.level === p.node.level)!;
            expect(p.y - 26 > band.top && p.y + 26 < band.bottom, p.node.id).toBe(true);
        }
        for (const a of chips) for (const b of chips) if (a !== b && Math.abs(a.y - b.y) < 60 && a.x <= b.x) expect(b.x - a.x, `${a.node.id} and ${b.node.id}`).toBeGreaterThanOrEqual(240);
        const routed = [...traces(after)].map(([id, points]) => ({ id, net: id.slice(0, id.lastIndexOf('/')), parts: points.slice(1).map((to, i) => [points[i], to]).filter(([from, to]) => from[0] !== to[0] || from[1] !== to[1]) }));
        expect(routed.length).toBe(chips.filter(p => p.node.side).length);
        for (const { id, net, parts } of routed) {
            const samples = parts.flatMap(([[x1, y1], [x2, y2]]) => [0.25, 0.5, 0.75].map(t => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]));
            for (const p of chips) if (p.node.id !== id && p.node.id !== net) for (const [x, y] of samples) expect(Math.abs(x - p.x) < 116 && Math.abs(y - p.y) < 26, `${id} through ${p.node.id}`).toBe(false);
        }
        // all that leads to one level starts from the button of that level
        const at = new Map(after.map(p => [p.node.id, p]));
        const starts = [...after.filter(p => p.route).map(p => ({ from: p.parent!, to: p, start: p.route![0] })), ...after.flatMap(p => (p.joins ?? []).map(j => ({ from: p, to: at.get(j.to)!, start: j.points[0] })))];
        for (const { from, to, start } of starts) {
            const button = port(from.node.level!, to.node.level!);
            expect(start, `${from.node.id} to ${to.node.id}`).toEqual([from.x + button.x, from.y + button.y]);
        }
        // two traces run along the same stretch only as one net: from the same node to the same level
        const runs = [...routed.map(r => ({ net: `${r.net} L${at.get(r.id)!.node.level}`, parts: r.parts })), ...joined.map(j => ({ net: `${j.from} L${at.get(j.to)!.node.level}`, parts: j.points.slice(1).map((to, i) => [j.points[i], to]) }))]
            .flatMap(r => r.parts.filter(([a, b]) => a[0] === b[0] || a[1] === b[1]).map(([a, b]) => ({ net: r.net, upright: a[0] === b[0], at: a[0] === b[0] ? a[0] : a[1], lo: Math.min(a[0] === b[0] ? a[1] : a[0], a[0] === b[0] ? b[1] : b[0]), hi: Math.max(a[0] === b[0] ? a[1] : a[0], a[0] === b[0] ? b[1] : b[0]) })));
        for (const a of runs) for (const b of runs) if (a.net < b.net && a.upright === b.upright && Math.abs(a.at - b.at) < 3) expect(Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo), `${a.net} along ${b.net}`).toBeLessThanOrEqual(0);
        if (lens === 'domain') expect(after.length).toBeGreaterThan(20);
    }
}, 30_000);

test('the buttons of the other four levels stand on the four corners, the lower two below', () => {
    for (const own of [1, 2, 3, 4, 5]) {
        const corners = [1, 2, 3, 4, 5].filter(level => level !== own).map(level => port(own, level));
        expect(corners.map(({ x, y }) => [Math.sign(x), Math.sign(y)])).toEqual([[-1, 1], [1, 1], [-1, -1], [1, -1]]);
    }
});

test('the relations of a declaration run to those of its own level, through no chip and along no trace', async () => {
    const index = await indexOf(examples());
    let related = 0;
    for (const [lens, entry] of [['domain', 1], ['behavior', 2], ['access', 5]] as const) {
        const settings = { lens };
        const open = new Set(['~', ...growTree(index, settings, new Set(['~'])).children!.map(m => m.id)]);
        for (const { node } of layoutTree(growTree(index, settings, open), entry)) if (node.type === 'element') open.add(sideId(node.id, 'up')).add(sideId(node.id, 'down'));
        const placed = layoutTree(growTree(index, settings, open), entry);
        const chips = placed.filter(p => p.node.type === 'element');
        const upright = placed.flatMap(p => [p.route ?? [], ...(p.joins ?? []).map(j => j.points)]).flatMap(points => points.slice(1).map((to, i) => [points[i], to] as const)).filter(([a, b]) => a[0] === b[0] && a[1] !== b[1]);
        for (const from of chips) {
            const to = peers(index, from.node.qn!).flatMap(qn => chips.find(c => c.node.qn === qn) ?? []);
            const lines = relate(placed, from, to);
            expect(lines.map(l => l.to)).toEqual(to.map(p => p.node.id));
            related += lines.length;
            for (const [i, { points }] of lines.entries()) {
                const end = points.at(-1)!;
                expect([Math.abs(end[1] - to[i].y), Math.abs(end[0] - to[i].x) < 116]).toEqual([26, true]);
                for (const [k, [x2, y2]] of points.slice(1).entries()) {
                    const [x1, y1] = points[k];
                    expect(x1 === x2 || y1 === y2).toBe(true);
                    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const c of chips) expect(Math.abs(x1 + (x2 - x1) * t - c.x) < 116 && Math.abs(y1 + (y2 - y1) * t - c.y) < 26, `${from.node.id} to ${to[i].node.id} through ${c.node.id}`).toBe(false);
                    // it leaves its own chip where its traces do, everything after that is its own
                    if (k && x1 === x2) for (const [a, b] of upright) if (Math.abs(a[0] - x1) < 3) expect(Math.min(Math.max(a[1], b[1]), Math.max(y1, y2)) - Math.max(Math.min(a[1], b[1]), Math.min(y1, y2)), `${from.node.id} to ${to[i].node.id}`).toBeLessThanOrEqual(0);
                }
            }
        }
    }
    expect(related).toBeGreaterThan(10);
}, 30_000);

test('nodes of equal score stand in the order of their names, whatever the order of the source', async () => {
    const module = (members: string[]) => `module m {\n${members.map(name => `  entity ${name} {\n    label: String\n  }\n`).join('')}}\n`;
    const labels = async (members: string[]) => growTree(await indexOf({ 'm.appling': module(members) }), DOMAIN, new Set(['~', '~/m'])).children![0].children!.map(c => c.label);
    expect(await labels(['Cherry', 'Apple', 'Banana'])).toEqual(['Apple', 'Banana', 'Cherry']);
    expect(await labels(['Banana', 'Cherry', 'Apple'])).toEqual(['Apple', 'Banana', 'Cherry']);
});

const SHOP = `module shop {
  role Buyer
  role Staff
  actor human Customer roles Buyer
  actor human Clerk roles Staff
  actor system Robot

  entity Cart {
    owner: String
    policy read { actor.is(Buyer) || actor.is(Staff) }
    policy update { actor.is(Buyer) || actor.is(Staff) }
  }
  entity Invoice {
    total: Int
    policy read { actor.is(Staff) }
  }

  action Pay on Cart {
    input {
      card: String
    }
    policy { actor.is(Buyer) }
  }
  action Refund on Cart {
    policy { actor.is(Staff) }
  }

  query Carts from Cart {
    where { owner != "" }
  }
  query Invoices from Invoice {
    where { total > 0 }
  }
  projection CartRow from Cart {
    owner
  }
  projection InvoiceRow from Invoice {
    total
  }

  usecase Checkout (cart: Cart) by Buyer {
    step Pay(cart)
    step Notify(cart)
  }
  usecase Notify (cart: Cart) by Robot {
    step Refund(cart)
  }
  usecase Audit by Clerk {
    step Invoices()
  }

  page CartList route "/carts" {
    list Carts as CartRow { owner } actions Pay, Refund
  }
  page PayPage route "/pay" {
    detail CartRow
    form Pay
  }
  page Books route "/books" {
    list Invoices as InvoiceRow
  }
  page Hidden route "/hidden" {
    list Invoices as InvoiceRow
  }

  navigation Main {
    "Carts" -> CartList {
      "Books" -> Books
    }
  }

  flow Buying for Checkout { CartList -> PayPage }
}
`;

test('the use case diagram draws who starts which use case and runs which action, «include» of what the steps call and what a flow offers', async () => {
    const diagram = useCaseDiagram(await indexOf({ 'shop.appling': SHOP }));
    expect(diagram.actors.map(a => a.label).sort()).toEqual(['Clerk', 'Customer', 'Robot']);
    // the actions follow the use cases; a query a step calls is no use case
    expect(diagram.useCases.map(u => `${u.label}${u.subfunction ? ' (subfunction)' : ''}`).sort()).toEqual(['Audit', 'Checkout', 'Notify', 'Pay (subfunction)', 'Refund (subfunction)']);
    // a role after `by` associates the actors that hold it, an actor only itself; an actor also runs the actions its pages offer it
    expect(diagram.associations).toEqual(expect.arrayContaining([
        { actor: 'shop.Customer', useCase: 'shop.Checkout' }, { actor: 'shop.Clerk', useCase: 'shop.Audit' }, { actor: 'shop.Robot', useCase: 'shop.Notify' },
        { actor: 'shop.Customer', useCase: 'shop.Pay' }, { actor: 'shop.Clerk', useCase: 'shop.Refund' }
    ]));
    expect(diagram.associations).toHaveLength(5);
    expect(diagram.includes).toEqual(expect.arrayContaining([
        { from: 'shop.Checkout', to: 'shop.Pay' }, { from: 'shop.Checkout', to: 'shop.Notify' }, { from: 'shop.Notify', to: 'shop.Refund' }
    ]));
    expect(diagram.includes).toHaveLength(3);
    // the pages of the flow offer Pay, which a step calls already, and Refund, which the customer who starts Checkout may not run
    expect(diagram.offers).toEqual([]);

    const placed = layoutUseCases(diagram);
    const at = (qn: string) => placed.useCases.find(u => u.qn === qn)!;
    // what a use case includes stands below it in the same column, since an actor reaches it too
    expect(at('shop.Pay').y - at('shop.Checkout').y).toBe(100);
    expect(at('shop.Notify').y).toBeGreaterThan(at('shop.Pay').y);
    expect(new Set(placed.useCases.map(u => u.x)).size).toBe(1);
    for (const u of placed.useCases) {
        expect(u.x - u.w).toBeGreaterThan(placed.boundary.x);
        expect(u.x + u.w).toBeLessThan(placed.boundary.x + placed.boundary.width);
        expect(u.y + u.h).toBeLessThan(placed.boundary.y + placed.boundary.height);
    }
    for (const a of placed.actors) expect(a.x + a.w).toBeLessThan(placed.boundary.x);
    // the actors are a list from the top, in their order, and their curves run through no chip
    expect(placed.actors.map(a => a.y - placed.actors[0].y)).toEqual([0, 64, 128]);
    expect(placed.actors[0].y).toBe(at('shop.Checkout').y);
    for (const line of placed.associations) for (const u of placed.useCases.filter(u => u.qn !== line.useCase)) {
        const [[x1, y1], [x2, y2]] = [line.from, line.to];
        for (const t of [0.25, 0.5, 0.75, 0.95]) {
            // the curve leaves and enters horizontally, its control points halfway between the ends
            const mx = (x1 + x2) / 2;
            const x = (1 - t) ** 3 * x1 + 3 * (1 - t) ** 2 * t * mx + 3 * (1 - t) * t * t * mx + t ** 3 * x2;
            const y = y1 + (y2 - y1) * (3 * t * t - 2 * t * t * t);
            expect(Math.abs(x - u.x) < u.w && Math.abs(y - u.y) < u.h, `${line.actor} to ${line.useCase} through ${u.qn}`).toBe(false);
        }
    }
});

test('a flow offers the actions of its pages with its use case, an actor that reaches nothing is left out, and no two labels meet', async () => {
    const diagram = useCaseDiagram(await indexOf({ ...examples(), 'idle.appling': 'module idle {\n  actor human Bystander\n}\n' }));
    expect(diagram.actors.map(a => a.qn).sort()).toEqual(['crm.Employee', 'sales.Shopper']);
    // Convert calls Win itself; its flow leads over pages that also offer Contact and Lose to the employee who starts it
    expect(diagram.offers.map(o => `${o.from} ${o.flow.label} ${o.to}`).sort()).toEqual(['crm.Convert ConvertFlow crm.Contact', 'crm.Convert ConvertFlow crm.Lose']);
    expect(diagram.associations).toContainEqual({ actor: 'crm.Employee', useCase: 'crm.Lose' });
    expect(diagram.associations).not.toContainEqual({ actor: 'sales.Shopper', useCase: 'sales.Cancel' });

    // of one actor only what it starts or runs and what that includes or offers is left, beside every actor
    const shopper = reachedBy(diagram, 'sales.Shopper');
    expect(shopper.actors).toEqual(diagram.actors);
    expect(shopper.useCases.map(u => u.qn).sort()).toEqual(['sales.Checkout', 'sales.PlaceOrder']);
    expect(shopper.associations.every(a => a.actor === 'sales.Shopper')).toBe(true);
    expect(shopper.includes).toEqual([{ from: 'sales.Checkout', to: 'sales.PlaceOrder' }]);
    expect(reachedBy(diagram, 'crm.Employee').offers).toEqual(diagram.offers);
    expect(reachedBy(diagram, '').useCases).toEqual([]);

    const placed = layoutUseCases(diagram);
    const labels = [...placed.includes, ...placed.offers];
    expect(labels.map(l => l.text)).toEqual(expect.arrayContaining(['include', 'ConvertFlow']));
    // Contact is included by FollowUp and offered by the flow of Convert: its two labels stand side by side
    for (const a of labels) for (const b of labels) if (a !== b && a.label[1] === b.label[1]) expect(Math.abs(a.label[0] - b.label[0])).toBeGreaterThanOrEqual(a.half + b.half);
    for (const l of labels) for (const u of placed.useCases) expect(Math.abs(l.label[0] - u.x) < u.w + l.half && Math.abs(l.label[1] - u.y) < u.h, `${l.text} of ${l.to} on ${u.qn}`).toBe(false);
});

test('a state diagram stands the initial state on top under its pseudostate and keeps the states apart', async () => {
    const index = await indexOf(examples());
    const placed = layoutStates(flowView(index, 'machine', ['sales.OrderFlow']));
    const at = (name: string) => placed.nodes.find(n => n.node.label === name)!;
    expect(placed.initial!.x).toBe(at('draft').x);
    expect(placed.initial!.y).toBeLessThan(at('draft').y);
    for (const a of placed.nodes) for (const b of placed.nodes) if (a !== b) {
        expect(Math.abs(a.x - b.x) >= (a.width + b.width) / 2 + 100 || Math.abs(a.y - b.y) >= 140, `${a.node.label} and ${b.node.label}`).toBe(true);
    }
    // the two transitions into cancelled and the one into paid get labels of their own
    const labels = placed.edges.map(e => [e.x, e.y]);
    for (const [i, [x1, y1]] of labels.entries()) for (const [x2, y2] of labels.slice(i + 1)) expect(Math.hypot(x1 - x2, y1 - y2)).toBeGreaterThan(40);
});

test('the screen flow of an actor holds the pages it may use, with only its actions, the menu cut to them and the steps of a flow', async () => {
    const index = await indexOf({ 'shop.appling': SHOP });
    const customer = screenFlow(index, 'shop.Customer');
    expect(customer.screens.map(s => s.label)).toEqual(['CartList', 'PayPage']);
    // a row of the cart list opens the page that details carts
    expect(customer.screens[0].parts).toEqual([{ kind: 'list', query: 'shop.Carts', projection: 'shop.CartRow', submits: undefined, fields: ['owner'], actions: ['shop.Pay'], notes: [], opens: 'shop.PayPage' }]);
    expect(customer.screens[1].parts.map(p => [p.kind, p.fields])).toEqual([['detail', ['owner']], ['form', ['card']]]);
    expect(customer.screens.map(s => s.flows)).toEqual([
        [{ flow: 'shop.Buying', label: 'Checkout', step: 1, of: 2, next: 'shop.PayPage' }],
        [{ flow: 'shop.Buying', label: 'Checkout', step: 2, of: 2, next: undefined }]
    ]);
    // PayPage is reached through the flow and the rows, so it needs no menu of its own
    expect(customer.menus).toEqual([{ qn: 'shop.Main', label: 'Main', items: [{ label: 'Carts', page: 'shop.CartList', children: [] }], notes: [] }]);

    const clerk = screenFlow(index, 'shop.Clerk');
    expect(clerk.screens.map(s => s.label)).toEqual(['CartList', 'PayPage', 'Books', 'Hidden']);
    expect(clerk.screens[0].parts[0].actions).toEqual(['shop.Refund']);
    // a form the actor may not submit is left out, and so is the flow of a use case it does not start
    expect(clerk.screens[1].parts.map(p => p.kind)).toEqual(['detail']);
    expect(clerk.screens[0].flows).toEqual([]);
    expect(clerk.menus[0].items[0].children).toEqual([{ label: 'Books', page: 'shop.Books', children: [] }]);
    // a page that nothing leads to stands under More
    expect(clerk.menus.at(-1)).toEqual({ label: 'More', items: [{ label: 'Hidden', page: 'shop.Hidden', children: [] }] });

    expect(screenFlow(index, 'shop.Robot').screens).toEqual([]);
});

test('a state diagram of a machine with many transitions runs top down, with rollbacks and hubs as bundles', async () => {
    const index = await indexOf({ 'quotes.appling': readFileSync(new URL('./fixtures/quotes.appling', import.meta.url), 'utf8') });
    const placed = layoutStates(flowView(index, 'machine', ['quotes.QuoteLifecycle']));
    const y = (state: string) => placed.nodes.find(n => n.node.label === state)!.y;
    // the initial state on top, the states nothing leaves at the bottom
    expect(y('new')).toBe(Math.min(...placed.nodes.map(n => n.y)));
    expect([y('archived'), y('confirmed')]).toEqual(Array(2).fill(Math.max(...placed.nodes.map(n => n.y))));
    // the order of the business: prepared, sent, opened, accepted
    expect(['new', 'draft', 'sent', 'opened', 'accepted'].map(y)).toEqual(['new', 'draft', 'sent', 'opened', 'accepted'].map(y).sort((a, b) => a - b));
    // a state that most others lead to stands below them, not in the middle
    expect(y('cancelled')).toBeGreaterThan(y('accepted'));
    // Cancel from nine states is one arrow, and so is the rollback into each state
    const bundles = placed.edges.filter(e => e.bundle);
    expect(bundles.map(e => e.edge.label)).toContain('Cancel · from 9 states');
    expect(bundles.find(e => e.edge.label === 'Cancel · from 9 states')!.edge.title).toBe('new, draft, waiting, pending, sent, opened, accepted, unavailable, rejected');
    const curves = placed.edges.filter(e => !e.bundle);
    expect(curves.some(e => e.edge.label?.includes('FailTransition'))).toBe(false);
    expect(curves.length).toBeLessThan(25);
    // no two states overlap
    for (const a of placed.nodes) for (const b of placed.nodes) if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual((a.width + b.width) / 2);
});

const ADMIN = `module app {
  actor human Admin
  entity User core { name: String  policy read, update { actor.is(Admin) } }
  entity Token internal { hash: String  policy read { actor.is(Admin) } }
  action Rename on User { input { name: String } effect { set name = name } policy { actor.is(Admin) } }
  action Block on User { policy { actor.is(Admin) } }
  action Unblock on User { policy { actor.is(Admin) } }
  action Promote on User { policy { actor.is(Admin) } }
  action Demote on User { policy { actor.is(Admin) } }
  query Users from User { }
  query Tokens from Token { }
  projection UserRow from User { name }
  projection TokenRow from Token { hash }
  usecase Onboard (user: User) by Admin core { step "welcome the user" step Rename(user, "new") }
  usecase Rotate (token: Token) by Admin internal { step "replace the token" }
  page Home route "/" core { list Users as UserRow }
  page Admin route "/admin" core { list Users as UserRow }
  page AdminUsers route "/admin/users" core { list Users as UserRow }
  page AdminUser route "/admin/users/{id}/roles" core { detail UserRow actions Rename, Block, Unblock, Promote, Demote }
  page AdminAudit route "/admin/users/audit" core { list Users as UserRow }
  page AdminTokens route "/admin/tokens" internal { list Tokens as TokenRow }
  navigation Main { "Home" -> Home "Admin" -> Admin }
}`;

test('a page nothing leads to stands below the page its route lies under', async () => {
    const flow = screenFlow(await indexOf({ 'app.appling': ADMIN }), 'app.Admin');
    const admin = flow.menus[0].items[1];
    expect(admin.children.map(c => c.label)).toEqual(['AdminUsers', 'AdminTokens']);
    // a third level; the page a row opens needs no item of its own
    expect(admin.children[0].children).toEqual([{ label: 'AdminAudit', page: 'app.AdminAudit', children: [] }]);
    expect(flow.menus).toHaveLength(1);
});

test('a use case is a process of its steps in one row, its error handlers and timeouts in the row below', async () => {
    const index = await indexOf(examples());
    const process = processView(index, 'sales.Checkout');
    expect(process.by).toEqual(['Customer']);
    expect(process.steps.map(s => `${s.type} ${s.label}${s.branches.map(b => ` | ${b.type} ${b.label} -> ${b.task.label}`).join('')}`)).toEqual([
        'service PlaceOrder', 'service Payments.Charge | error Declined -> Cancel', 'message PaymentReceived | timer 24h -> Cancel'
    ]);
    expect(processView(index, 'crm.Convert').steps.map(s => s.type)).toEqual(['call', 'service']);
    expect(processView(index, 'crm.FollowUp').steps[0]).toMatchObject({ type: 'manual', label: 'call or mail the lead' });
    const placed = layoutProcess(process);
    const row = (y: number) => placed.shapes.filter(s => s.y === y).map(s => s.type);
    expect(row(0)).toEqual(['start', 'service', 'service', 'gateway', 'message', 'end']);
    expect(placed.shapes.filter(s => s.y > 32).map(s => s.type)).toEqual(['service', 'timer', 'service']);
    // no two shapes of a row overlap, and all stand inside the pool
    const boxes = placed.shapes.filter(s => s.type !== 'error');
    for (const a of boxes) for (const b of boxes) if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual((a.width + b.width) / 2);
    expect(boxes.every(s => s.x - s.width / 2 > placed.pool.x && s.x + s.width / 2 < placed.pool.x + placed.pool.width && s.y + s.height / 2 < placed.pool.y + placed.pool.height)).toBe(true);
    expect(placed.flows.filter(f => f.label).map(f => f.label)).toEqual(['Declined']);
});

const FRAMED = `module shop {
  entity Cart { owner: String }
  query Carts from Cart { }
  projection CartRow from Cart { owner }
  actor human Customer
  role Buyer { true }
  page CartList route "/carts" { list Carts as CartRow detail CartRow }
  page Help route "/help" { }
  page Login route "/login" { }
  page Profile route "/profile" { }
  navigation Main { "Carts" icon "shopping-cart" -> CartList }
  layout Settings for Profile in Shell {
    area menu icons
    area page { area sections as navigation tabs { navigation Main } }
  }
  layout Shell {
    area top as banner
    area menu as navigation { navigation Main }
    area page as main grid 12
    place CartList { list span 8 detail span 4 }
    when narrow { area menu as drawer area page grid 1 }
  }
  layout Bare for Login { area page as main }
}
`;

test('a layout arranges the pages no other layout names, places their components and restates regions per screen size', async () => {
    const index = await indexOf({ 'shop.appling': FRAMED });
    const [settings, shell, bare] = layoutViews(index);
    // a layout in another has its regions and sizes and restates what differs
    expect(regionsOf(settings).map(r => [r.kind, r.icons ?? false, r.columns, r.menus, r.parts])).toEqual([
        ['header', false, undefined, [], []], ['sider', true, undefined, ['shop.Main'], []], ['main', false, 12, [], [{ kind: 'tabs', menus: ['shop.Main'] }]]
    ]);
    expect(regionsOf(settings, 'narrow').map(r => [r.kind, r.drawer ?? false, r.columns, r.parts.length])).toEqual([['header', false, undefined, 0], ['sider', true, undefined, 0], ['main', false, 1, 1]]);
    expect(shell.pages).toEqual([
        { qn: 'shop.CartList', label: 'CartList', parts: [{ kind: 'list', span: 8 }, { kind: 'detail', span: 4 }] },
        { qn: 'shop.Help', label: 'Help', parts: [] }
    ]);
    expect(bare.pages.map(p => p.qn)).toEqual(['shop.Login']);
    expect(bare.regions).toEqual([{ kind: 'main', drawer: undefined, icons: undefined, columns: 12, menus: [], parts: [] }]);
    expect(regionsOf(shell).map(r => [r.kind, r.drawer ?? false, r.columns, r.menus])).toEqual([
        ['header', false, undefined, []], ['sider', false, undefined, ['shop.Main']], ['main', false, 12, []]
    ]);
    // a size keeps the regions it does not restate, and the navigations of the ones it does
    expect(regionsOf(shell, 'narrow').map(r => [r.kind, r.drawer ?? false, r.columns, r.menus])).toEqual([
        ['header', false, undefined, []], ['sider', true, undefined, ['shop.Main']], ['main', false, 1, []]
    ]);
    expect(regionsOf(shell, 'wide')).toBe(shell.regions);
    // the screens stand in their layouts, and in none for a project without layout support
    const framed = (on?: boolean) => screenFlow(index, 'shop.Customer', on);
    expect(framed().layouts.length).toBe(3);
    expect(framed(false).layouts).toEqual([]);
    expect(framed(false).screens.every(s => s.layout === undefined && s.parts.every(p => p.span === undefined))).toBe(true);
});

test('a page stands in the regions of its own layout, a page without one between those of all layouts', async () => {
    const index = await indexOf({
        'shop.appling': FRAMED,
        'staff.appling': `module staff {
  page Team route "/team" { }
  page Rota route "/rota" { }
  navigation People { "Team" -> Team }
  layout Desk for Rota {
    area menu as navigation icons { navigation People }
    area page as main
    area legal as contentinfo { navigation People }
  }
}
`
    });
    const layouts = layoutViews(index);
    const of = (qn?: string, size?: 'narrow') => frameOf(layouts, layouts.find(l => l.qn === qn), size).map(r => [r.kind, r.drawer ?? false, r.icons ?? false, r.menus]);
    // staff.Team has no layout: the first sider and footer of the layouts, with the navigations of all of them
    expect(of()).toEqual([['sider', false, true, ['shop.Main', 'staff.People']], ['footer', false, false, ['staff.People']]]);
    expect(of('shop.Shell')).toEqual([['header', false, false, []], ['sider', false, false, ['shop.Main']], ['main', false, false, []]]);
    expect(of('shop.Shell', 'narrow')[1]).toEqual(['sider', true, false, ['shop.Main']]);
    expect(of('staff.Desk')).toEqual([['sider', false, true, ['staff.People']], ['footer', false, false, ['staff.People']], ['main', false, false, []]]);
    // a layout without a sider gets none
    expect(of('shop.Bare')).toEqual([['main', false, false, []]]);
});

const SHELLED = `module app {
  role Seller
  role Boss
  actor human Clerk roles Seller
  entity Cart { owner: String policy read { actor.is(Seller) } }
  entity Log { text: String policy read { actor.is(Boss) } }
  query Carts from Cart { }
  query Logs from Log { }
  projection CartRow from Cart { owner }
  projection LogRow from Log { text }
  page Home route "/" { list Carts as CartRow }
  page Sales route "/sales" { list Carts as CartRow }
  page Rules route "/rules" { list Carts as CartRow }
  page Rule route "/rules/{id}" { list Carts as CartRow }
  page Tax route "/rules/{id}/tax" { list Carts as CartRow }
  page Audit route "/audit" { list Logs as LogRow }
  page Team route "/team" { list Carts as CartRow }
  navigation Services { "Home" -> Home "Sales" -> Sales "Checks" -> Audit { "Team" -> Team } }
  navigation Main { "Sales" -> Sales { "Overview" -> Sales "Rules" -> Rules } }
  navigation RuleTabs { "Rule" -> Rule "Tax" -> Tax }
  navigation People { "Team" -> Team }
  layout Shell for Home {
    area top as banner { navigation Services }
    area menu as navigation
    area page as main
  }
  layout SalesFrame for Sales, Rules in Shell { area menu { navigation Main } }
  layout RuleView for Rule, Tax in SalesFrame { area page { area sections as navigation tabs { navigation RuleTabs } } }
  layout TeamFrame for Team in Shell { area menu { navigation People } }
}
`;

const shape = (items: MenuItem[]): unknown[] => items.map(i => i.children.length ? [i.label, i.page, shape(i.children)] : [i.label, i.page]);

test('the menus of other layouts stay out of a page, and a page only they name stands below its parent route', async () => {
    const flow = screenFlow(await indexOf({ 'app.appling': SHELLED }), 'app.Clerk');
    const menu = (qn: string) => flow.menus.find(m => m.qn === qn)!.items;
    const bar = (layout: string) => barMenus(flow, frameOf(flow.layouts, flow.layouts.find(l => l.qn === layout))).map(m => m.qn);
    expect(['app.Shell', 'app.SalesFrame', 'app.RuleView', 'app.TeamFrame'].map(bar)).toEqual(Array(4).fill(['app.Services']));
    // only the tabs on its own page name Rule, so it stands below Rules; Tax is in reach through them
    expect(shape(menu('app.Main'))).toEqual([['Sales', 'app.Sales', [['Overview', 'app.Sales'], ['Rules', 'app.Rules', [['Rule', 'app.Rule']]]]]]);
    expect(flow.menus.every(m => m.qn)).toBe(true);
    // an entry whose own page the actor does not reach opens the first one nested in it
    expect(shape(menu('app.Services')).at(-1)).toEqual(['Checks', 'app.Team', [['Team', 'app.Team']]]);
});

test('the open page leads down the nested entries of a menu, or to the entry its route lies under', () => {
    const page = (qn: string, route: string) => ({ qn, label: qn, route, parts: [], flows: [] });
    const screens = [page('Carts', '/shop'), page('Rules', '/shop/rules'), page('Rule', '/shop/rules/{id}'), page('Team', '/staff')];
    const entry = (label: string, page: string, children: MenuItem[] = []): MenuItem => ({ label, page, children });
    const menu = [entry('Sales', 'Carts', [entry('Overview', 'Carts'), entry('Rules', 'Rules')])];
    const labels = (qn?: string) => menuPath(menu, screens, qn).map(i => i.label);
    // the nested entry, not the section that opens the same page
    expect(labels('Carts')).toEqual(['Sales', 'Overview']);
    // the closest route wins over the shorter one
    expect(labels('Rule')).toEqual(['Sales', 'Rules']);
    expect(labels('Team')).toEqual([]);
    expect(labels()).toEqual([]);
});

test('what a layout places in a modal area opens in a dialog: every form its own, a modal in another from its dialogs', async () => {
    const flow = screenFlow(await indexOf({ 'till.appling': `module till {
  role Seller
  actor human Clerk roles Seller
  entity Ticket { number: String policy read, create, update { actor.is(Seller) } }
  query Tickets from Ticket handles "Newest first" { }
  navigation Main shows "Folds" { "Till" -> Register }
  projection TicketRow from Ticket { number }
  action Pay on Ticket describe "Takes cash" does "Prints a slip" { policy { actor.is(Seller) } }
  action Refund on Ticket { policy { actor.is(Seller) } }
  action Note on Ticket { policy { actor.is(Seller) } }
  page Register route "/till" describe "The counter" shows "Beeps" { list Tickets as TicketRow actions Refund detail TicketRow form Pay form Refund form Note list Tickets as TicketRow }
  page Settings route "/settings" { list Tickets as TicketRow }
  layout Counter {
    area page as main grid 4
    area pay as modal { area lines area receipt as modal area help as drawer right }
    show Settings in pay
    place Register { list span 4 detail in lines form in pay form in pay form in help list in receipt }
    when narrow { area pay }
  }
}
` }), 'till.Clerk');
    const [layout] = flow.layouts;
    const register = flow.screens.find(s => s.qn === 'till.Register')!;
    const outline = (d: Pick<ScreenDialog, 'parts' | 'dialogs'>): unknown => [d.parts.map(p => p.submits ?? p.kind), Object.fromEntries(d.dialogs.map(i => [i.opens, outline(i)]))];
    // the detail of an area in the modal stands in the dialog of it, the receipt opens above, a drawer is no dialog
    expect(outline(pageParts(register, layout))).toEqual([['list', 'till.Note'], {
        'till.Pay': [['detail', 'till.Pay'], { receipt: [['list'], {}] }],
        'till.Refund': [['detail', 'till.Refund'], { receipt: [['list'], {}] }]
    }]);
    expect(modalsOf(layout, layout.shows['till.Settings']).map(a => a.name)).toEqual(['pay']);
    // on a size that shows the area beside the others its parts stand on the page, but the receipt is still a modal
    expect(outline(pageParts(register, layout, 'narrow'))).toEqual([['list', 'detail', 'till.Pay', 'till.Refund', 'till.Note'], { receipt: [['list'], {}] }]);
    // a block says what the elements it shows or submits say about themselves, a page what it is
    const newest = { kind: 'Query', layer: 'application', label: 'Tickets', texts: ['Newest first'] };
    expect(register.parts.map(p => p.notes)).toEqual([[newest], [], [{ kind: 'Action', layer: 'behavior', label: 'Pay', texts: ['Takes cash', 'Prints a slip'] }], [], [], [newest]]);
    expect([register.notes, register.shows, flow.menus.find(m => m.qn)?.notes]).toEqual([[{ kind: 'Page', layer: 'experience', label: 'Register', texts: ['The counter'] }], 'Beeps', [{ kind: 'Navigation', layer: 'experience', label: 'Main', texts: ['Folds'] }]]);
    // without a layout everything stands on the page
    expect(pageParts(register).dialogs).toEqual([]);
});
