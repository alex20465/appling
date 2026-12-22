import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { plan } from '@appling/codegen';
import { buildGraph } from '@appling/model';
import { buildWorkspace, errors, examples } from '../../lang/test/workspace.js';
import rust from '../src/index.js';
import { applied } from './loco.js';

async function generated(sources: Record<string, string>, options: Record<string, unknown> = {}): Promise<Map<string, string>> {
    const { documents, services } = await buildWorkspace(sources);
    expect(errors(documents)).toEqual([]);
    return applied(plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app', options));
}

/** The files of the module `s`, without the ones Loco owns per table (`src/models/s_<table>.rs`). */
function placed(files: Map<string, string>): string[] {
    return [...files.keys()].filter(file => /^(src\/(models|controllers|dtos|views)|assets\/views)\/s(\.rs$|\/|_)/.test(file) && !file.startsWith('src/models/s_')).sort();
}

const MODEL = `module s {
  enum Status {
    open
    closed
  }
  event Closed {
    reference: String
  }
  entity Order {
    reference: String
    status: Status state default open
    invariant "named" { reference != "" }
    policy read { true }
  }
  entity Type {
    name: String
  }
  entity Stock {
    name: String
  }
  query OpenOrders from Order {
    where { status == open }
  }
  projection Row from Order {
    reference
  }
  action Close on Order {
    effect {
      emit Closed { reference = reference }
    }
  }
  action Ping {
    input {
      text: String
    }
  }
  machine Flow on Order.status {
    transition open -> closed via Close
  }
  interface rest Api {
    GET "/orders" -> OpenOrders as Row
  }
  page Orders route "/orders" {
    list OpenOrders as Row actions Close
  }
  page Pinging route "/ping" {
    form Ping
  }
  scenario ClosingAnOrder {
    given {
      order = create Order { reference = "A" }
    }
    when Close(order)
    then {
      order.status == closed
    }
  }
  module stock {
    entity Item {
      name: String
    }
  }
}`;

test('by default an entity, a REST interface and the pages of an entity each have a file that never moves', async () => {
    const files = await generated({ 's.appling': MODEL });
    expect(placed(files)).toEqual([
        'assets/views/s/orders.html',
        'assets/views/s/pinging.html',
        'src/controllers/s.rs',
        'src/controllers/s/api.rs',
        'src/controllers/s/orders.rs',
        'src/controllers/s/ping.rs',
        'src/controllers/s/pinging.rs',
        'src/dtos/s.rs',
        'src/models/s.rs',
        'src/models/s/order.rs',
        'src/models/s/stock.rs',
        'src/models/s/stock/item.rs',
        'src/views/s.rs'
    ]);
    // What belongs to the entity is in its file: its record, the action on it, its query, its machine, its policy and their tests.
    const order = files.get('src/models/s/order.rs')!;
    for (const code of ['pub struct Order {', 'pub fn close(', 'pub fn in_open_orders(', 'pub fn can_read_order(', 'fn scenario_closing_an_order()']) expect(order).toContain(code);
    // What the module shares stays in its file, with the entities whose name no file can have: `type` is a Rust
    // keyword, and `stock` is the nested module.
    const module = files.get('src/models/s.rs')!;
    for (const code of ['pub enum Error {', 'pub enum Event {', 'pub enum Status {', 'pub struct Closed {', 'pub fn ping(', 'pub struct Type {', 'pub struct Stock {']) expect(module).toContain(code);
    expect(module).not.toContain('pub struct Order {');
    expect(module).toContain('//! The module s of the model.\n\npub mod stock;\npub mod order;\npub use order::*;\n\n');
    // The test module is the end of the file, so the tests of what the module holds are added to it.
    expect(module.endsWith('    fn s_ping() {}\n}\n')).toBe(true);
    expect(files.get('src/models/s/stock.rs')).toContain('pub mod item;\npub use item::*;\n');
    // A page and the runner of an action belong to the entity they are about, else they have a file of their name.
    const orders = files.get('src/controllers/s/orders.rs')!;
    expect(orders).toContain('.add("/orders", get(orders))');
    expect(orders).toContain('.add("/_actions/s/close/{id}", post(run_close))');
    expect(files.get('src/controllers/s/pinging.rs')).toContain('.add("/ping", get(pinging))');
    expect(files.get('src/controllers/s/ping.rs')).toContain('.add("/_actions/s/ping", post(run_ping))');
    expect(files.get('src/controllers/mod.rs')).toContain('pub mod s;');
});

test('the flat structure keeps one file per module and one controller per interface, page and form', async () => {
    const files = await generated({ 's.appling': MODEL }, { structure: 'flat' });
    expect(placed(files)).toEqual([
        'assets/views/s/orders.html',
        'assets/views/s/pinging.html',
        'src/controllers/s_api.rs',
        'src/controllers/s_close_form.rs',
        'src/controllers/s_orders_page.rs',
        'src/controllers/s_ping_form.rs',
        'src/controllers/s_pinging_page.rs',
        'src/dtos/s.rs',
        'src/models/s.rs',
        'src/models/s/stock.rs',
        'src/views/s.rs'
    ]);
    const module = files.get('src/models/s.rs')!;
    expect(module).toContain('//! The module s of the model.\n\npub mod stock;\n\n');
    expect(module).not.toContain('pub use');
    for (const code of ['pub struct Order {', 'pub fn close(', 'pub fn in_open_orders(', 'fn scenario_closing_an_order()']) expect(module).toContain(code);
    expect(files.get('src/app.rs')).toContain('.add_route(controllers::s_orders_page::routes())');
});

test('the flat structure writes the paths of the projects generated before the structure per entity', async () => {
    const before: string[] = JSON.parse(readFileSync(new URL('./fixtures/flat-paths.json', import.meta.url), 'utf8'));
    const files = await generated(examples(), { structure: 'flat' });
    // The response types and the view functions are new in both structures.
    const added = [...files.keys()].filter(file => !before.includes(file)).sort();
    expect(added).toEqual(['src/dtos/crm.rs', 'src/dtos/mod.rs', 'src/dtos/sales.rs', 'src/views/crm.rs', 'src/views/sales.rs', 'src/views/session.rs']);
    expect(before.filter(file => !files.has(file))).toEqual([]);
});

test('both structures write the same code, apart from where a file is declared and mounted', async () => {
    const blocks = (files: Map<string, string>, folder: string) => [...files].filter(([file]) => file.startsWith(folder))
        .flatMap(([, text]) => text.split('\n')).map(line => line.trim())
        .filter(line => line && !/^(\/\/!|pub mod |pub use |use |#!?\[|\.merge\(|\.add\(|\}$|mod tests \{|pub fn routes\(\)|Routes::new\(\))/.test(line)).sort();
    const nested = await generated(examples());
    const flat = await generated(examples(), { structure: 'flat' });
    for (const folder of ['src/models/', 'src/controllers/', 'src/dtos/', 'src/views/']) expect(blocks(nested, folder)).toEqual(blocks(flat, folder));
});
