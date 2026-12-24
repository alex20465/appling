import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { buildWorkspace, errors } from '../../lang/test/workspace.js';
import { buildGraph } from '../src/graph.js';
import { layoutsOf, regionsOf, type LayoutArea } from '../src/layout.js';
import type { Model } from '@appling/lang';

const FOLDER = join(import.meta.dirname, '../../../examples/layouts');

async function layouts() {
    const { documents, services } = await buildWorkspace(Object.fromEntries(readdirSync(FOLDER).map(f => [f, readFileSync(join(FOLDER, f), 'utf8')])));
    expect(errors(documents)).toEqual([]);
    const all = layoutsOf(buildGraph(documents.map(d => d.parseResult.value as Model), services));
    return (qn: string) => all.find(l => l.qn === qn)!;
}

const names = (areas: LayoutArea[]): unknown[] => areas.map(a => a.areas.length ? [a.name, names(a.areas)] : a.name);

test('the layout examples are valid, and a layout has its areas, their arrangement, what floats and what opens where', async () => {
    const of = await layouts();
    const board = of('board.Workspace');
    expect(names(board.areas)).toEqual(['top', 'page', ['card', ['thread']], 'dialog']);
    expect(board.rows).toEqual([['top'], ['page']]);
    expect(board.areas.map(a => [a.role, a.shown, a.edge, a.columns])).toEqual([
        ['banner', undefined, undefined, undefined], ['main', undefined, undefined, 4], [undefined, 'drawer', 'right', 6], [undefined, 'modal', undefined, undefined]
    ]);
    expect(board.shows).toEqual({ 'board.CardPage': 'card', 'board.NewCard': 'dialog' });
    expect(board.parts['board.CardPage']).toEqual([{ span: 6, area: undefined }, { span: undefined, area: 'thread' }, { span: undefined, area: 'thread' }]);
    // a size restates an area by its name and keeps what it does not say, here the drawer above the card
    const narrow = board.sizes.find(s => s.size === 'narrow')!;
    expect(narrow.areas.map(a => [a.name, a.edge, a.columns, a.areas.length])).toEqual([['top', undefined, undefined, 0], ['page', undefined, 1, 0], ['card', 'bottom', 6, 1], ['dialog', undefined, undefined, 0]]);
    expect(narrow.rows).toBe(board.rows);
});

test('a size restates the arrangement, also the one inside an area, and a layout in another adds areas', async () => {
    const of = await layouts();
    const mail = of('mail.Client');
    expect(mail.rows).toEqual([['folders', 'page', 'reader']]);
    expect(mail.sizes.map(s => [s.size, s.rows, s.areas.filter(a => a.shown === 'drawer').map(a => a.name)])).toEqual([
        ['medium', [['page', 'reader']], ['folders']], ['narrow', [['page']], ['folders', 'reader']]
    ]);
    const frame = of('preferences.Frame');
    expect(frame.areas[1].rows).toEqual([['sections', 'body']]);
    const narrow = frame.sizes[0].areas[1];
    expect([narrow.columns, narrow.rows, narrow.areas[0].shown, narrow.areas[0].menus]).toEqual([1, [['sections'], ['body']], 'tabs', ['preferences.Sections']]);
    const danger = of('preferences.DangerZone');
    expect(names(danger.areas)).toEqual(['top', ['page', ['sections', 'body']], 'sure']);
    expect([danger.rows, danger.pages, danger.sizes.length]).toEqual([frame.rows, ['preferences.Danger'], 1]);
});

test('the classic frame of a layout is its first banner, navigation and contentinfo and its main area', async () => {
    const of = await layouts();
    const console = of('backoffice.Console');
    expect(console.regions.map(r => [r.kind, r.icons ?? false, r.columns, r.menus])).toEqual([
        ['header', false, undefined, []], ['sider', true, undefined, ['backoffice.Sections']], ['footer', false, undefined, ['backoffice.Legal']], ['main', false, 12, []]
    ]);
    expect(regionsOf(console, 'narrow').map(r => [r.kind, r.drawer ?? false, r.columns])).toEqual([['header', false, undefined], ['sider', true, undefined], ['footer', false, undefined], ['main', false, 1]]);
    expect(of('preferences.Frame').regions.at(-1)!.parts).toEqual([{ kind: 'sider', menus: ['preferences.Sections'] }]);
    // a component that stands in an area has no span of its own: it takes the columns of main
    expect(of('till.Counter').spans).toEqual({ 'till.Register': [4, 4, 4, 4] });
});

test('a bar holds the navigations of the areas in it, also in a layout in another', async () => {
    const { documents, services } = await buildWorkspace({ 'app.appling': `module app {
  page Home route "/" { }
  navigation Main { "Home" -> Home }
  navigation Services { "Home" -> Home }
  layout Shell {
    area top as banner {
      area services as navigation drawer left { navigation Services }
      area find as search
    }
    area menu as navigation
    area page as main
    when narrow { area menu as drawer left }
  }
  layout Frame for Home in Shell { area menu { navigation Main } }
}
` });
    expect(errors(documents)).toEqual([]);
    const frame = layoutsOf(buildGraph(documents.map(d => d.parseResult.value as Model), services)).find(l => l.qn === 'app.Frame')!;
    for (const size of [undefined, 'narrow'] as const) {
        expect(regionsOf(frame, size).map(r => [r.kind, r.menus])).toEqual([['header', ['app.Services']], ['sider', ['app.Main']], ['main', []]]);
    }
});
