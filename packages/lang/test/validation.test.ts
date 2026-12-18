import { expect, test } from 'vitest';
import { build, errors } from './workspace.js';

async function check(text: string): Promise<string[]> {
    return errors(await build({ 'test.appling': text }));
}

const ORDER = `
  enum Status { open done }
  entity Order {
    status: Status state
    kind: Status
    note: String
  }
  action Close on Order { }`;

test('export names an existing member', async () => {
    expect(await check('module m { export Missing }')).toContain("Could not resolve reference to Member named 'Missing'.");
    expect(await check('module m { module inner { export Outer } role Outer }')).toContain("Could not resolve reference to Member named 'Outer'.");
});

test('a field without a type after a syntax error does not crash the typer', async () => {
    const found = await check('module m { entity User { hash: String does "no" invariant "i" { hash.size() > 0 } } }');
    expect(found.some(e => e.includes("Expecting token of type ':'"))).toBe(true);
    expect(found.some(e => e.includes('An error occurred during validation'))).toBe(false);
});

test('machine governs a state field with an enum type', async () => {
    expect(await check(`module m { ${ORDER} machine Flow on Order.kind { } }`))
        .toContain('A machine must govern an entity field marked "state" with an enum type.');
});

test('state field has one machine', async () => {
    expect(await check(`module m { ${ORDER} machine A on Order.status { } machine B on Order.status { } }`))
        .toContain('State field status is already owned by another machine.');
});

test('state field ownership is reported on every machine and not for a single one', async () => {
    const owned = 'State field status is already owned by another machine.';
    const both = await check(`module m { ${ORDER} machine A on Order.status { } machine B on Order.status { } }`);
    expect(both.filter(e => e.includes(owned))).toHaveLength(2);
    expect(await check(`module m { ${ORDER} machine A on Order.status { } }`)).not.toContain(owned);
});

test('transition states are enum values', async () => {
    expect(await check(`module m { ${ORDER} machine Flow on Order.status { transition open -> closed via Close } }`))
        .toContain('"closed" is not a value of Status.');
});

test('set effect does not change a state field', async () => {
    expect(await check(`module m { ${ORDER} action Reopen on Order { effect { set status = open } } }`))
        .toContain('A state field changes only through a machine transition.');
});

test('operations narrow entity policies only', async () => {
    expect(await check(`module m { ${ORDER} action Edit on Order { policy read { true } } }`))
        .toContain('Operations and fields narrow entity policies only.');
});

test('projection fields exist on the source entity', async () => {
    expect(await check(`module m { ${ORDER} projection Summary from Order { missing } }`))
        .toContain('Order has no field "missing". Use "missing = <expression>" for a computed field.');
});

test('query endpoint goes through a projection', async () => {
    expect(await check(`module m { ${ORDER} query All from Order { } interface rest Api { GET "/orders" -> All } }`))
        .toContain('An endpoint exposes query results only through a projection: add "as <Projection>".');
});

test('query input does not hide a field of the entity', async () => {
    expect(await check(`module m { ${ORDER} query Q from Order { input { note: String } } }`))
        .toContain('Input note of query Q hides the field note of Order; rename the input.');
});

test('path parameter of a query endpoint names an input', async () => {
    const api = (path: string) => `module m { ${ORDER} query Q from Order { input { kind_of: Status } where { kind == kind_of } } projection P from Order { note } interface rest Api { GET "${path}" -> Q as P } }`;
    expect(await check(api('/orders/{kind_of}'))).toEqual([]);
    expect(await check(api('/orders/{id}'))).toContain('Path parameter {id} is not an input of query Q.');
});

test('query endpoint inputs fit into a URL', async () => {
    expect(await check(`module m { ${ORDER} value Range { low: Int } query Q from Order { input { range: Range } } projection P from Order { note } interface rest Api { GET "/orders" -> Q as P } }`))
        .toContain('Input range of query Q has the type Range, which a URL cannot carry.');
    expect(await check(`module m { ${ORDER} query Q from Order { input { scan: File } } projection P from Order { note } interface rest Api { GET "/orders" -> Q as P } }`))
        .toContain('Input scan of query Q has the type File, which a URL cannot carry.');
});

test('migration renames an existing element', async () => {
    expect(await check(`module m { ${ORDER} migration One { rename Order.missing -> other } }`))
        .toContain('Module m has no element Order.other.');
});

test('migration removes an element that is gone', async () => {
    expect(await check(`module m { ${ORDER} migration One { remove Order.note } }`))
        .toContain('Removed element Order.note still exists.');
});

test('a policy grants by role', async () => {
    const warnings = async (condition: string) => (await build({ 'test.appling': `module m { role Clerk ${ORDER} action Edit on Order { policy { ${condition} } } }` }))
        .flatMap(d => d.diagnostics ?? []).filter(d => d.severity === 2).map(d => d.message);
    const message = 'A policy grants by role: every "||" branch needs actor.is(Role), or write { false }.';
    expect(await warnings('true')).toContain(message);
    expect(await warnings('!actor.is(Clerk) || note == ""')).toContain(message);
    expect(await warnings('actor.is(Clerk) || note == ""')).toContain(message);
    expect(await warnings('actor.is(Clerk) && note == ""')).toEqual([]);
    expect(await warnings('false')).toEqual([]);
});

test('does names visible elements', async () => {
    expect(await check(`module m { ${ORDER} action Edit on Order does "Edits @Order.note, not @Missing" { } }`))
        .toEqual(['Unknown element "@Missing" in does.']);
    expect(await check(`module m { ${ORDER} action Edit on Order does "Mails ops@shop.example about @Order and @Status.open." { } }`))
        .toEqual([]);
    expect(await check(`module a { export X entity X { } } module b { action Use does "Reads @a.X, not @a.Y" { } }`))
        .toEqual(['Unknown element "@a.Y" in does.']);
    expect(await check(`module m { ${ORDER} entity Note describe "Kept with @Order, not @Missing" { } }`))
        .toEqual(['Unknown element "@Missing" in describe.']);
});

test('does is only for L2 declarations', async () => {
    expect(await check(`module m { ${ORDER} action Edit on Order describe "A correction" does "Mails the owner" { } }`)).toEqual([]);
    expect(await check(`module m { entity Note does "Mails the owner" { } }`)).not.toEqual([]);
});

test('each annotation is only for the declarations of its level', async () => {
    const ok = `${ORDER} query Q from Order handles "h" { } interface rest Api serves "s" { } page P route "/p" shows "s" { }`;
    expect(await check(`module m { entity Note holds "h" { } ${ok} }`)).toEqual([]);
    for (const wrong of ['entity Note handles "h" { }', 'action Edit on Order holds "h" { }', 'query Q2 from Order serves "s" { }',
        'interface rest Api2 shows "s" { }', 'page P2 route "/q" does "d" { }', 'entity Note serves "s" { }']) {
        expect(await check(`module m { ${ORDER} ${wrong} }`), wrong).not.toEqual([]);
    }
});

test('annotation names resolve and follow the layer rules', async () => {
    expect(await check(`module m { ${ORDER} query Q from Order handles "Reads @Order.note, not @Missing" { } }`))
        .toEqual(['Unknown element "@Missing" in handles.']);
    expect(await check(`module m { ${ORDER} query Q from Order { } page P route "/p" shows "Lists @Q" { } }`)).toEqual([]);
    expect(await check(`module m { ${ORDER} query Q from Order { } entity Note holds "Read by @Q" { } }`))
        .toContain('domain element Entity may not reference application element Query "@Q".');
});

test('does names follow the layer rules', async () => {
    expect(await check(`module m { external Mail { op Send () } ${ORDER} action Edit on Order does "Calls @Mail.Send" { } }`))
        .toContain('behavior element Action may not reference application element External "@Mail.Send".');
    expect(await check(`module m { external Mail { op Send () } actor human A usecase Notify by A describe "Calls @Mail.Send" { } }`)).toEqual([]);
});

test('a role condition reads only actor, tenant and now', async () => {
    expect(await check(`module m { ${ORDER} role Clerk { status == open } }`))
        .toContain('A role condition reads only actor, tenant and now, not "status".');
});

test('a union of actor field types rejects what none of them fits', async () => {
    const actors = `
      role Buyer
      role Seller
      entity Customer { name: String }
      entity Vendor { name: String }
      actor human Shopper roles Buyer { account: Customer }
      actor human Merchant roles Seller { account: Vendor }`;
    const result = await check(`module shop { ${actors}
      entity Offer {
        label: String
        policy read { label == actor.account }
        policy update { actor.account.missing == label }
      }
    }`);
    expect(result).toContain('Operator "==" does not apply to String and Customer | Vendor.');
    expect(result).toContain('Customer | Vendor has no field "missing".');
});

async function warningsOf(text: string): Promise<string[]> {
    const documents = await build({ 'test.appling': text });
    return documents.flatMap(d => d.diagnostics ?? []).filter(d => d.severity === 2).map(d => d.message);
}

test('a setting or secret has a primitive type', async () => {
    expect(await check('module m { enum Region { eu us } external Mail { secret key: String[] setting region: Region op Send () } actor human A usecase U by A { step Mail.Send() } }'))
        .toEqual(['A secret has a primitive type, not String[].', 'A setting has a primitive type, not Region.']);
    expect(await check('module m { external Mail { secret key: String setting timeout: Duration? op Send () } actor human A usecase U by A { step Mail.Send() } }')).toEqual([]);
});

test('auth and interfaces name an external', async () => {
    expect(await check('module m { interface rest Api { auth bearer from Missing } }'))
        .toContain("Could not resolve reference to External named 'Missing'.");
    expect(await check('module m { query Q from Missing { } interface rest Api from Q { } }'))
        .toContain("Could not resolve reference to External named 'Q'.");
});

test('a webhook interface names its vendor and has endpoints', async () => {
    expect(await check('module m { action A { } interface webhook Events { POST "/hooks" -> A } }'))
        .toEqual(['A webhook interface names its vendor: "interface webhook Events from <External>".']);
    expect(await warningsOf('module m { external Mail { secret key: String } interface webhook Events from Mail { } }'))
        .toContain('Webhook interface Events has no endpoints.');
});

test('an external with settings or secrets is used', async () => {
    const message = 'External Mail declares settings or secrets, but nothing calls or names it.';
    expect(await warningsOf('module m { external Mail { secret key: String op Send () } }')).toContain(message);
    expect(await warningsOf('module m { external Mail { secret key: String op Send () } actor human A usecase U by A { step Mail.Send() } }')).not.toContain(message);
    expect(await warningsOf('module m { external Mail { secret key: String } interface rest Api { auth bearer from Mail } }')).not.toContain(message);
});

test('tenant needs exactly one tenant in the workspace', async () => {
    expect(await check(`module m { role Clerk { tenant != null } }`))
        .toContain('"tenant" needs exactly one tenant in the workspace, which declares no tenant.');
    expect(await check(`module m { entity A { } entity B { } tenant TA on A tenant TB on B ${ORDER} action Edit on Order { policy { tenant != null } } }`))
        .toContain('"tenant" needs exactly one tenant in the workspace, which declares 2 tenants.');
});

const CART = `
  entity Product { stock: Int }
  entity Item { product: Product  quantity: Int }
  entity Cart {
    items: Item[]
    tags: String[]
    owner: Product?
  }`;

test('effects loop over items, update related records, delete and name created rows', async () => {
    expect(await check(`module m { ${CART} action Checkout on Cart { effect {
        for item in items {
            create Item as copy { product = item.product, quantity = item.quantity }
            update copy.product { set stock = stock - item.quantity }
            delete item
        }
        update owner { set stock = 0 }
        delete self
    } } }`)).toEqual([]);
});

test('for iterates a collection relationship of the entity', async () => {
    expect(await check(`module m { ${CART} action A on Cart { effect { for tag in tags { } } } }`))
        .toContain('"for" iterates a collection relationship of Cart, and tags is no list of records.');
    expect(await check(`module m { ${CART} action A on Cart { effect { for item in missing { } } } }`))
        .toContain("Could not resolve reference to Field named 'missing'.");
});

test('a loop variable is visible inside its loop only', async () => {
    expect(await check(`module m { ${CART} action A on Cart { effect { for item in items { } delete item } } }`))
        .toContain('Unknown name "item".');
});

test('an as name is visible after its create only', async () => {
    expect(await check(`module m { ${CART} action A on Cart { effect { delete copy create Item as copy { quantity = 1 } } } }`))
        .toContain('Unknown name "copy".');
});

test('a loop variable or as name does not hide another name', async () => {
    const message = '"items" is already a name here; pick another one.';
    expect(await check(`module m { ${CART} action A on Cart { effect { for items in items { } } } }`)).toContain(message);
    expect(await check(`module m { ${CART} action A on Cart { effect { create Item as items { quantity = 1 } } } }`)).toContain(message);
    expect(await check(`module m { ${CART} action A on Cart { effect { for item in items { for item in items { } } } } }`))
        .toContain('"item" is already a name here; pick another one.');
});

test('update and delete take a relationship path to one record', async () => {
    const message = (keyword: string, hint = '') => `"${keyword}" takes a relationship path to one record, such as item.product${hint}.`;
    expect(await check(`module m { ${CART} action A on Cart { effect { update items { set stock = 0 } } } }`))
        .toContain(message('update', '; for every record of a collection, use "for"'));
    expect(await check(`module m { ${CART} action A on Cart { effect { delete this } } }`)).toContain(message('delete'));
    expect(await check(`module m { ${CART} action A on Cart { input { p: Product } effect { delete p } } }`)).toContain(message('delete'));
    expect(await check(`module m { ${CART} action A on Cart { effect { delete tags } } }`)).toContain(message('delete', '; for every record of a collection, use "for"'));
});

test('a set inside update names a field of the updated record', async () => {
    expect(await check(`module m { ${CART} action A on Cart { effect { update owner { set items = [] } } } }`))
        .toContain("Could not resolve reference to Field named 'items'.");
    expect(await check(`module m { ${CART} action A on Cart { effect { update owner { set stock = "x" } } } }`))
        .toContain('String is not assignable to Int.');
});

test('delete self needs an action on an entity', async () => {
    expect(await check(`module m { ${CART} action A { effect { delete self } } }`))
        .toContain('"delete self" needs an action on an entity.');
});

const SCENARIO = `
  role Clerk
  ${ORDER}
  action Note on Order { input { text: String } errors Blank }
  query Open from Order { }
  interface rest Api { POST "/orders/{id}/close" -> Close  GET "/orders" -> Open as View }
  projection View from Order { note }`;

test('a scenario binds each given name once', async () => {
    expect(await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } a = create Order { } } when Close(a) then { a.status == done } } }`))
        .toContain('"a" is already given in this scenario.');
});

test('a scenario names an actor or a role some actor holds', async () => {
    expect(await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } } as Clerk when Close(a) then refused } }`))
        .toContain('No actor holds the role Clerk: declare one with "roles Clerk" or name an actor.');
});

test('a scenario gives actor fields only to an actor', async () => {
    expect(await check(`module m { ${SCENARIO} actor human Staff roles Clerk scenario S { given { a = create Order { } } as Clerk { name = "x" } when Close(a) then refused } }`))
        .toContain('Role Clerk has no fields: name an actor after "as" to give "name".');
    expect(await check(`module m { ${SCENARIO} actor human Staff roles Clerk scenario S { given { a = create Order { } } as Staff { name = "x" } when Close(a) then refused } }`))
        .toContain('Actor Staff has no field "name".');
});

test('a scenario calls an action or a use case', async () => {
    expect(await check(`module m { ${SCENARIO} scenario S { when Open() then { true } } }`))
        .toContain("A scenario's when calls an action or a use case, not query Open.");
});

test('scenario rows, calls and checks are typed', async () => {
    const result = await check(`module m { ${SCENARIO} scenario S { given { a = create Order { status = 1, missing = 2, note = b } b = create Order { } } when Note(a, 3) then { a.note } } }`);
    expect(result).toContain('Int is not assignable to Status.');
    expect(result).toContain('Order has no field "missing".');
    expect(result).toContain('Unknown name "b".');
    expect(result).toContain('Int is not assignable to String.');
    expect(result).toContain('A condition must be Bool, not String.');
});

test('a scenario fails with an error of what it calls', async () => {
    expect(await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } } when Close(a) then fails Blank } }`))
        .toContain("Could not resolve reference to ErrorDecl named 'Blank'.");
    expect(await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } } when Note(a, "x") then fails Blank } }`)).toEqual([]);
});

test('every step of a journey is checked as the first one', async () => {
    const result = await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } } when Close(a) then { a.status == done } as Clerk when Open() then fails Blank } }`);
    expect(result).toContain('No actor holds the role Clerk: declare one with "roles Clerk" or name an actor.');
    expect(result).toContain("A scenario's when calls an action or a use case, not query Open.");
    expect(result).toContain("Could not resolve reference to ErrorDecl named 'Blank'.");
    expect(await check(`module m { ${SCENARIO} scenario S { given { a = create Order { } } when Close(a) then { a.status == done } when Note(a, "x") then fails Blank } }`)).toEqual([]);
});

test('a scenario without when is a story the model does not cover yet', async () => {
    expect(await warningsOf(`module m { ${SCENARIO} actor human Staff roles Clerk scenario Wish describe "As a clerk, I want to reopen an order." { as Clerk } }`))
        .toContain('Scenario Wish is a story the model does not cover yet: add "when" and "then" once it does.');
});

test('a use case names who starts it', async () => {
    expect(await check('module m { usecase U { } }')).toContain('Use case "U" must name who starts it: by <actor>.');
    expect(await check('module m { role Clerk actor human A actor thirdparty Bank usecase U by A, Bank, Clerk { step "count the stock" } }')).toEqual([]);
});

test('two declarations of a module never share a name', async () => {
    expect(await check('module m { role Admin layout Admin { area page as main } }'))
        .toContain('"Admin" already names the role of module m; rename one.');
    expect(await check('module m { role Admin layout AdminShell { area page as main } }')).toEqual([]);
});

test('the application acts as one system actor', async () => {
    expect(await check('module m { actor system System actor system Worker }'))
        .toContain('The application acts on its own as one system actor; "System" is already declared.');
    expect(await check('module m { actor system System }')).toEqual([]);
});

const PAGES = `
  entity Order { note: String }
  query Open from Order { }
  projection Row from Order { note }
  action Close on Order { }
  page Orders route "/orders" { list Open as Row detail Row }
  page Help route "/help" { }
  navigation Main { "Orders" -> Orders }`;

const M = 'area page as main';

test('a layout names each area once and has one main area', async () => {
    expect(await check(`module m { ${PAGES} layout Shell { area top as banner area top ${M} } }`)).toContain('Layout "Shell" already has an area "top".');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} area side { area page } } }`)).toContain('Layout "Shell" already has an area "page".');
    expect(await check(`module m { ${PAGES} layout Shell { area top as banner { navigation Main } } }`)).toContain('Layout "Shell" needs a main area, where its pages stand.');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} area body as main } }`)).toContain('Layout "Shell" already has a main area, "body".');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} grid 0 } }`)).toContain('A grid has one or more whole columns.');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} area cart grid 2.5 } }`)).toContain('A grid has one or more whole columns.');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} area left as navigation area right as navigation area help as complementary area find as search area legal as contentinfo } }`)).toEqual([]);
});

test('a layout changes each size once, and only areas it has', async () => {
    expect(await check(`module m { ${PAGES} layout Shell { ${M} when narrow { area page grid 1 } when narrow { area page grid 2 } } }`))
        .toContain('Layout "Shell" already says what changes when narrow.');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} when narrow { area menu as drawer } } }`))
        .toContain('Layout "Shell" has no area "menu" to change when narrow.');
    expect(await check(`module m { ${PAGES} layout Shell { ${M} when wide { area page area page } } }`)).toContain('"when wide" already has an area "page".');
});

test('an arrangement names the areas beside it in rows of equal length, each area a rectangle', async () => {
    const shell = (rest: string) => check(`module m { ${PAGES} layout Shell { area top as banner area menu as navigation ${M} ${rest} } }`);
    expect(await shell('arrange { "top top" "menu page" }')).toEqual([]);
    expect(await shell('arrange { ". top" "menu page" }')).toEqual([]);
    expect(await shell('arrange { "top top" "menu page" } arrange { "page" }')).toContain('The areas here are already arranged.');
    expect(await shell('arrange { "top top" "menu" }')).toContain('Every row of an arrangement has as many cells: this one has 1, the first 2.');
    expect(await shell('arrange { "top side" "menu page" }')).toContain('No area "side" here: an arrangement names the areas beside it, or "." for an empty cell.');
    expect(await shell('arrange { "top menu" "menu page" }')).toContain('Area "menu" is not a rectangle in this arrangement.');
    expect(await shell('arrange { "top" "menu" }')).toContain('The arrangement leaves out "page", the main area.');
    // the areas in an area are arranged inside it, never beside it
    expect(await shell('area body { area one area two arrange { "one two" } } arrange { "top top" "menu page" "body body" }')).toEqual([]);
    expect(await shell('area body { area one arrange { "one top" } }')).toContain('No area "top" here: an arrangement names the areas beside it, or "." for an empty cell.');
    expect(await shell('area body { area one } arrange { "top one" "menu page" }')).toContain('No area "one" here: an arrangement names the areas beside it, or "." for an empty cell.');
});

test('a drawer or a modal floats and stands in no arrangement', async () => {
    const shell = (rest: string) => check(`module m { ${PAGES} layout Shell { area menu as navigation ${M} ${rest} } }`);
    expect(await shell('area panel as drawer right { area sure as modal } area find as search drawer top arrange { "menu page" }')).toEqual([]);
    expect(await shell('area panel as drawer arrange { "menu page" "panel panel" }')).toContain('Area "panel" floats as a drawer and stands in no arrangement.');
    expect(await shell('arrange { "menu page" } when narrow { area menu as drawer }'))
        .toContain('Area "menu" is a drawer here and still stands in the arrangement: restate "arrange" without it.');
    expect(await shell('arrange { "menu page" } when narrow { area menu as modal arrange { "page" } }')).toEqual([]);
    expect(await shell('arrange { "menu page" } when narrow { arrange { "menu" } }')).toContain('The arrangement leaves out "page", the main area.');
    // an edge belongs to a drawer
    expect((await check(`module m { ${PAGES} layout Shell { ${M} area sure as modal left } }`)).length).toBeGreaterThan(0);
});

test('a page is arranged by one layout', async () => {
    expect(await check(`module m { ${PAGES} layout A { ${M} } layout B { ${M} } }`))
        .toContain('Layout "A" already arranges every page of this module: name the pages of "B" after "for".');
    expect(await check(`module m { ${PAGES} layout A for Help { ${M} } layout B for Help { ${M} } }`))
        .toContain('Page Help is already arranged by layout "A".');
    expect(await check(`module m { ${PAGES} layout A { ${M} } layout B for Help { ${M} } }`)).toEqual([]);
});

test('a layout places the components of its pages on the grid of their area, or in an area', async () => {
    expect(await check(`module m { ${PAGES} layout A for Help { ${M} place Orders { list span 8 } } }`))
        .toContain('Layout "A" does not arrange page Orders: name it after "for".');
    expect(await check(`module m { ${PAGES} layout A { ${M} place Help { } } layout B for Help { ${M} } }`))
        .toContain('Layout "A" does not arrange page Help: name it after "for".');
    expect(await check(`module m { ${PAGES} layout A { ${M} place Orders { list span 8 } place Orders { list span 8 } } }`))
        .toContain('Page Orders is already placed in this layout.');
    expect(await check(`module m { ${PAGES} layout A { ${M} place Orders { list span 8 form span 4 } } }`))
        .toContain('Component 2 of page Orders is a detail, not a form.');
    expect(await check(`module m { ${PAGES} layout A { ${M} place Orders { list span 8 detail span 4 form span 1 } } }`))
        .toContain('Page Orders has 2 components, not 3.');
    expect(await check(`module m { ${PAGES} layout A { ${M} grid 6 place Orders { list span 8 } } }`))
        .toContain('A part spans 1 to 6 columns, the grid of area "page".');
    expect(await check(`module m { ${PAGES} layout A { ${M} place Orders { list span 8 detail in panel } } }`)).toContain('Layout "A" has no area "panel".');
    expect(await check(`module m { ${PAGES} layout A { area top as banner { navigation Main } area menu as navigation drawer ${M} grid 12 area panel as drawer right area legal as contentinfo place Orders { list span 12 detail in panel } when narrow { area page grid 1 } } }`))
        .toEqual([]);
});

test('a layout shows pages in an area, each once, on the grid of that area', async () => {
    expect(await check(`module m { ${PAGES} layout A { ${M} show Help in dialog } }`)).toContain('Layout "A" has no area "dialog".');
    expect(await check(`module m { ${PAGES} layout A for Orders { ${M} area dialog as modal show Help in dialog } }`))
        .toContain('Layout "A" does not arrange page Help: name it after "for".');
    expect(await check(`module m { ${PAGES} layout A { ${M} area dialog as modal area panel as drawer show Help in dialog show Orders, Help in panel } }`))
        .toContain('Page Help is already shown in area "dialog".');
    expect(await check(`module m { ${PAGES} layout A { ${M} area dialog as modal grid 4 show Orders in dialog place Orders { list span 6 } } }`))
        .toContain('A part spans 1 to 4 columns, the grid of area "dialog".');
    expect(await check(`module m { ${PAGES} layout A { ${M} area dialog as modal grid 4 show Orders, Help in dialog place Orders { list span 4 detail span 4 } } }`)).toEqual([]);
});

test('a layout is for pages', async () => {
    expect(await check(`module m { ${PAGES} layout A for Open { ${M} } }`)).toContain("Could not resolve reference to Page named 'Open'.");
});

test('a layout in another has its areas, and never itself', async () => {
    expect(await check(`module m { ${PAGES} layout A for Help in B { } layout B for Orders in A { } }`)).toContain('Layout "A" is in itself.');
    expect(await check(`module m { ${PAGES} layout A for Help in B { } layout B for Orders { area top as banner } }`)).toContain('Layout "A" needs a main area, where its pages stand.');
    expect(await check(`module m { ${PAGES} layout A for Orders in B { place Orders { list span 8 } when narrow { area menu as drawer } } layout B for Help { area menu as navigation ${M} grid 6 } }`))
        .toEqual(['A part spans 1 to 6 columns, the grid of area "page".']);
    // it restates an area by its name, keeps the arrangement and may add areas
    expect(await check(`module m { ${PAGES} layout A for Orders in B { area menu icons area page { area sections as navigation tabs { navigation Main } } } layout B for Help { area menu as navigation ${M} arrange { "menu page" } } }`))
        .toEqual([]);
    expect(await check(`module m { ${PAGES} layout A for Orders in B { area menu as drawer } layout B for Help { area menu as navigation ${M} arrange { "menu page" } } }`))
        .toContain('Area "menu" is a drawer here and still stands in the arrangement: restate "arrange" without it.');
});

test('an area of icons needs an icon on every item, and an icon is one of Lucide', async () => {
    expect(await check(`module m { ${PAGES} layout A { area menu as navigation icons { navigation Main } ${M} } }`))
        .toContain('"Orders" of navigation Main needs an icon: area "menu" shows only icons.');
    expect(await check(`module m { ${PAGES} layout A { area menu as navigation { navigation Main } ${M} when narrow { area menu icons } } }`))
        .toContain('"Orders" of navigation Main needs an icon: area "menu" shows only icons.');
    expect(await check(`module m { ${PAGES} navigation Rail { "Orders" icon "pakage" -> Orders } }`))
        .toContain('No Lucide icon "pakage". Names are those of lucide.dev, in lower case with hyphens.');
    expect(await check(`module m { ${PAGES} navigation Rail { "Orders" icon "shopping-cart" -> Orders } layout A { area menu as navigation icons { navigation Rail } ${M} } }`)).toEqual([]);
});

const PATIENT = (body: string, rest = '') => `module m {
  role Doctor
  entity Patient {
    name: String
    ${body}
    policy read { actor.is(Doctor) }
  }
  ${rest}
}`;

test('a sensitive field is a stored String or Text field of an entity', async () => {
    const message = '"sensitive" marks a stored String or Text field of an entity, without "unique" or "state".';
    expect(await check(PATIENT('ssn: String sensitive policy read fields ssn { actor.is(Doctor) }'))).toEqual([]);
    expect(await check(PATIENT('ssn: String unique sensitive policy read fields ssn { actor.is(Doctor) }'))).toContain(message);
    expect(await check(PATIENT('age: Int sensitive policy read fields age { actor.is(Doctor) }'))).toContain(message);
    expect(await check(PATIENT('tag: String sensitive = name policy read fields tag { actor.is(Doctor) }'))).toContain(message);
    expect(await check('module m { event Seen { ssn: String sensitive } }')).toContain(message);
});

test('a sensitive field needs a read policy of its own', async () => {
    const message = 'Sensitive field ssn needs "policy read fields ssn".';
    expect(await check(PATIENT('ssn: String sensitive'))).toContain(message);
    expect(await check(PATIENT('ssn: String sensitive policy update fields ssn { actor.is(Doctor) }'))).toContain(message);
    expect(await check(PATIENT('ssn: String sensitive policy fields ssn { actor.is(Doctor) }'))).toEqual([]);
});

test('no expression or sort reads a sensitive field', async () => {
    const field = 'ssn: String sensitive policy read fields ssn { actor.is(Doctor) }';
    const message = 'ssn is sensitive and stored encrypted: no expression or sort reads it.';
    expect(await check(PATIENT(field, 'query BySsn from Patient { where { ssn == "1" } policy { actor.is(Doctor) } }'))).toContain(message);
    expect(await check(PATIENT(field, 'query Sorted from Patient { sort ssn policy { actor.is(Doctor) } }'))).toContain(message);
    expect(await check(PATIENT(`${field} invariant "set" { ssn != "" }`))).toContain(message);
    expect(await check(PATIENT(field, 'projection Card from Patient { masked = ssn }'))).toContain(message);
    expect(await check(PATIENT(field, 'projection Card from Patient { name ssn } action Enter on Patient { input { value: String } effect { set ssn = value } policy { actor.is(Doctor) } }'))).toEqual([]);
});
