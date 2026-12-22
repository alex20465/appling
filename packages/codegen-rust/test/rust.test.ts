import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { plan } from '@appling/codegen';
import { buildGraph } from '@appling/model';
import { buildWorkspace, constructs, errors, examples } from '../../lang/test/workspace.js';
import rust from '../src/index.js';
import { applied } from './loco.js';

test('examples generate a Rust crate for the domain and behavior layers', async () => {
    const { documents, services } = await buildWorkspace(examples());
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'shop');
    const files = applied(result);
    expect(Object.fromEntries(files)).toMatchSnapshot();
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    // The scenarios that call PlaceOrder replace its guessed test.
    expect(entries['sales.PlaceOrder'].status).toBe('generated');
    expect(entries['sales.EmptyOrderIsRefused'].status).toBe('generated');
    expect(entries['sales.OpenOrders'].status).toBe('generated');
    expect(entries['sales.Order.total'].status).toBe('generated');
});

const INVARIANTS = `module v {
  enum State {
    open
    closed
  }
  value Place {
    city: String
    floor: Int
  }
  entity Owner {
    name: String
  }
  entity Ticket {
    title: String
    owner: Owner
    place: Place
    state: State default open
    points: Int default 0
    note: Text?
    opened: DateTime default now
    invariant "points in range" { points >= 0 && points <= 100 }
    invariant "noted when closed" { state != closed || note != null }
    invariant "title given" { title != "" }
  }
}`;

test('invariant tests check a valid record and a violation the simulator proves', async () => {
    const { documents, services } = await buildWorkspace({ 'v.appling': INVARIANTS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const tests = files.get('src/models/v/ticket.rs')!.split('#[cfg(test)]')[1];
    expect(tests.match(/use super::\*;/g)).toHaveLength(1);
    expect(tests.match(/fn valid_ticket\(\)/g)).toHaveLength(1);
    expect(tests).toContain('Ticket::new("title-1".to_string(), Box::new(Owner::new("name-1".to_string())), Place { city: "city-1".to_string(), floor: 1 })');
    expect(tests).toContain('        x.points = -1;\n');
    expect(tests).toContain('        x.state = State::Closed;\n');
    expect(tests).toContain('        x.title = String::new();\n');
    expect(tests).toContain('assert!(errors.contains(&"noted when closed"), "x.state = State::Closed; breaks noted when closed: {errors:?}");');
    expect(tests).not.toContain('#[ignore');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['v.Ticket.invariant["points in range"]'].status).toBe('generated');
});

const TRANSITIONS = `module t {
  enum Phase {
    draft
    review
    done
    archived
  }
  entity Doc {
    title: String
    pages: Int default 1
    phase: Phase state default draft
  }
  entity Note {
    text: String
  }
  event Archived {
    doc: Doc
  }
  action Submit on Doc {
    input {
      reviewer: String
      remark: String?
    }
    requires { pages > 0 }
    effect {
      create Note { text = reviewer }
    }
  }
  action Finish on Doc {
    input {
      due: Date
    }
  }
  action Rework on Doc {
    requires { pages > 5 }
  }
  machine DocFlow on Doc.phase {
    transition draft -> review via Submit
    transition review -> done via Finish
    transition review -> draft via Rework
    transition done -> archived on Archived
  }
}`;

test('transition tests run the action from a proven state and expect the invalid transition error elsewhere', async () => {
    const { documents, services } = await buildWorkspace({ 't.appling': TRANSITIONS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const tests = files.get('src/models/t/doc.rs')!.split('#[cfg(test)]')[1];
    expect(tests.match(/fn valid_doc\(\)/g)).toHaveLength(1);
    expect(tests).toContain([
        '    fn doc_flow_transition_draft_review() {',
        '        let mut x = valid_doc();',
        '        x.phase = Phase::Draft;',
        '        submit(&mut x, "reviewer-1".to_string(), None, &mut |_: Note| Ok(())).expect("submit from draft");',
        '        assert_eq!(x.phase, Phase::Review, "submit from draft goes to review");',
        '        let mut x = valid_doc();',
        '        x.phase = Phase::Review;',
        '        assert!(matches!(submit(&mut x, "reviewer-1".to_string(), None, &mut |_: Note| Ok(())), Err(Error::InvalidTransition { .. })), "submit refuses review");',
        '    }'
    ].join('\n'));
    // A date input has no value the simulator knows, the precondition of Rework fails on the valid record, and Archived is an event.
    for (const name of ['review_done', 'review_draft', 'done_archived']) expect(tests).toContain(`#[ignore = "registry task: t.DocFlow.transition[${name.replace('_', '->')}]"]`);
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['t.DocFlow.transition[draft->review]'].status).toBe('generated');
    expect(entries['t.DocFlow.transition[review->done]'].missing.map(m => m.what)).toEqual(['write the test doc_flow_transition_review_done']);
});

const ACCESS = `module m {
  role Clerk { actor.active && tenant != null }
  role Customer
  enum Level {
    gold
    plain
  }
  actor human Member is User roles Customer {
    account: Account
    level: Level
  }
  actor system Clock
  entity User {
    name: String
    active: Bool default true
  }
  entity Account {
    name: String
    policy read { actor.is(Clerk) || (actor.is(Customer) && actor.account == this) }
  }
  tenant Company on Account
  entity Order {
    account: Account
    note: String?
    policy read, update { actor.is(Clerk) || (actor.is(Customer) && account == actor.account) }
    policy read fields note { actor.is(Clerk) }
    policy delete { actor.level == gold }
  }
  action Close on Order {
    policy { actor.is(Clerk) && account == tenant }
  }
}`;

test('roles, actors, the tenant and policies become the access module and pure checks', async () => {
    const { documents, services } = await buildWorkspace({ 'm.appling': ACCESS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    expect(files.get('src/models/mod.rs')).toContain('pub mod access;');
    const access = files.get('src/models/access.rs')!;
    expect(access).toContain('pub fn is_clerk(actor: &Actor) -> bool {\n    actor.has(Role::Clerk) && (actor.active.clone().unwrap_or_default() && actor.tenant.is_some())\n}');
    expect(access).toContain('pub account: Option<i64>,');
    expect(access).not.toContain('pub level');
    expect(files.get('src/models/m/account.rs')).toContain('crate::models::access::is_clerk(actor) || (crate::models::access::is_customer(actor) && (actor.account == Some(account.id)))');
    const module = files.get('src/models/m/order.rs')!;
    expect(module).toContain('crate::models::access::in_tenant(actor, order) && order_policy_read_update(actor, order)');
    expect(module).toContain('pub fn can_read_order_note(actor: &crate::models::access::Actor, order: &Order) -> bool {\n    can_read_order(actor, order) && order_policy_read_fields_note(actor, order)');
    expect(module).toContain('pub fn can_create_order(_actor: &crate::models::access::Actor, _order: &Order) -> bool {\n    false');
    expect(module).toContain('crate::models::access::is_clerk(actor) && (actor.tenant == Some(order.account.id))');
    expect(module).toContain('if !can_close(actor, order) {\n        return Err(Error::Forbidden { action: "Close" });');
    expect(module).toContain('impl crate::models::access::Tenanted for Order {');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    for (const qn of ['m.Clerk', 'm.Customer', 'm.Clock', 'm.Company', 'm.Member.account']) expect(entries[qn].status).toBe('generated');
    expect(entries['m.Member.level'].status).toBe('todo');
    expect(entries['m.Order.policy[delete]'].missing.map(m => m.what)).toContain('implement the policy m.Order.policy[delete] in order_policy_delete: actor.level == gold');
});

const DENY = `module n {
  role Clerk
  actor human Staff roles Clerk
  entity Item {
    name: String
    note: String?
    label: String default "new"
    wait: Duration?
    policy read, update { actor.is(Clerk) }
  }
  entity Log {
    text: String
    tags: String[]
  }
  event Noted {
    item: Item
    note: String?
    count: Int
  }
  action Annotate on Item {
    input {
      remark: String?
    }
    effect {
      set note = remark
      emit Noted { item = this, count = 1 }
    }
  }
  action Touch on Log {
    effect {
      set text = "touched"
    }
  }
  action Ping {
    effect {
      emit Noted
    }
  }
  action Record {
    input {
      text: String
    }
    effect {
      create Log { text = text, tags = [] }
    }
  }
}`;

test('once the model has a policy, what no policy covers is denied, and effects assign what their fields hold', async () => {
    const { documents, services } = await buildWorkspace({ 'n.appling': DENY });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    // What belongs to an entity is in its file; the actions without an entity stay in the module's.
    const module = ['n', 'n/item', 'n/log'].map(file => files.get(`src/models/${file}.rs`)!).join('\n');
    expect(files.get('src/models/n.rs')).toContain('pub mod item;\npub use item::*;\npub mod log;\npub use log::*;\n\n/// The errors');
    expect(files.get('src/models/n/log.rs')).toContain('//! The entity n.Log of the model and what belongs to it.\n\n#[allow(unused_imports)]\nuse super::*;\n');
    expect(files.get('src/models/n/log.rs')).toContain('pub fn touch(');
    expect(files.get('src/models/n.rs')).toContain('pub fn ping(');
    expect(module).toContain('pub fn can_update_log(_actor: &crate::models::access::Actor, _log: &Log) -> bool {\n    false');
    expect(module).toContain('pub fn can_touch(actor: &crate::models::access::Actor, log: &Log) -> bool {\n    can_update_log(actor, log)');
    expect(module).toContain('pub fn can_ping(_actor: &crate::models::access::Actor) -> bool {\n    false');
    expect(module).toContain('if !can_ping(actor) {');
    expect(module).toContain('    item.note = remark.clone();\n');
    expect(module).toContain('    log.text = "touched".to_string();\n');
    expect(module).toContain('            label: "new".to_string(),\n');
    expect(module).toContain('events.push(Event::Noted(Noted { item: Box::new((*item).clone()), note: None, count: 1 }));');
    expect(module).toContain('pub fn record(\n    actor: &crate::models::access::Actor,\n    text: String,\n    create_log: &mut dyn FnMut(Log) -> Result<(), Error>,\n) -> Result<Vec<Event>, Error> {');
    expect(module).toContain('        let mut created = Log::new(text.clone());\n        created.tags = Vec::new();\n        if !can_create_log(actor, &created) {');
    expect(module).toContain('        create_log(created)?;\n');
    expect(module).toContain('    #[serde(default, with = "crate::serde_duration::option")]\n    pub wait: Option<chrono::TimeDelta>,');
    const lib = files.get('src/lib.rs')!;
    expect(lib).toContain('pub mod serde_duration {');
    expect(files.get('src/models/mod.rs')).toContain('pub mod n;');
    expect(lib.match(/pub mod serde_duration/g)).toHaveLength(1);
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['n.Ping'].missing.map(m => m.what)).toContain('emit Noted with its fields item, count, which the model does not give or Rust cannot say');
    expect(entries['n.Record'].missing.map(m => m.what)).toEqual(['write the test n_record']);
});

const CHECKOUT = `module shop {
  entity Product { stock: Int }
  entity Order { total: Int default 0 }
  entity Item { product: Product  quantity: Int }
  entity Line { order: Order?  product: Product  quantity: Int }
  entity Cart {
    items: Item[]
    order: Order?
  }
  action Checkout on Cart {
    effect {
      for item in items {
        update item.product {
          set stock = stock - item.quantity
        }
        create Line as line { order = order, product = item.product, quantity = item.quantity }
        delete item
      }
      update order { set total = total + 1 }
      delete self
    }
  }
}`;

const SCENARIOS = `module s {
  export Customer, Item, Basket, Place, Placed, Phase
  enum Phase {
    draft
    placed
  }
  entity Customer {
    name: String
  }
  entity Item {
    sku: String
    price: Money
  }
  entity Basket {
    owner: Customer
    items: Item[]
    phase: Phase state default draft
    note: String?
    count: Int default 0
    total: Money = sum(items.map(i, i.price))
  }
  event Placed {
    basket: Basket
    note: String?
    count: Int
  }
  action Place on Basket {
    input {
      remark: String
      extra: Int?
    }
    requires { items.size() > 0 } else Empty
    effect {
      set note = remark
      set count = items.size()
      emit Placed { basket = this, note = remark, count = items.size() }
    }
    errors Empty
  }
  machine Flow on Basket.phase {
    transition draft -> placed via Place
  }
  scenario PlaceBasket describe "A basket with an item is placed" {
    given {
      ada = create Customer { name = "Ada" }
      ink = create Item { sku = "ink", price = 2.5 }
      basket = create Basket { owner = ada, items = [ink] }
      create Item { sku = "pen", price = 1 }
    }
    when Place(basket, "now")
    then {
      basket.phase == placed
      basket.total == 2.5
      basket.note == "now"
      basket.owner.name == "Ada"
      emitted Placed { basket = basket, note = "now", count = 1 }
      emitted Placed
    }
  }
  scenario EmptyBasket {
    given {
      ada = create Customer { name = "Ada" }
      basket = create Basket { owner = ada }
    }
    when Place(basket, "x")
    then fails Empty
  }
  scenario PlacedTwice {
    given {
      ada = create Customer { name = "Ada" }
      ink = create Item { sku = "ink", price = 2 }
      basket = create Basket { owner = ada, items = [ink], phase = placed }
    }
    when Place(basket, "x")
    then fails
  }
  scenario SameOwner {
    given {
      ada = create Customer { name = "Ada" }
      ink = create Item { sku = "ink", price = 2 }
      basket = create Basket { owner = ada, items = [ink] }
    }
    when Place(basket, "x")
    then {
      basket.owner == ada
    }
  }
}

module t {
  scenario FromOutside {
    given {
      ada = create s.Customer { name = "Ada" }
      ink = create s.Item { sku = "ink", price = 2 }
      basket = create s.Basket { owner = ada, items = [ink] }
    }
    when s.Place(basket, "x", 3)
    then {
      basket.count == 1
      emitted s.Placed { basket = basket }
    }
  }
}`;

test('loops, updates and deletes of related records and created rows by name hand the records to store functions', async () => {
    const { documents, services } = await buildWorkspace({ 'shop.appling': CHECKOUT });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'shop');
    const files = applied(result);
    expect(files.get('src/models/shop/cart.rs')).toContain([
        'pub fn checkout(',
        '    cart: &mut Cart,',
        '    create_line: &mut dyn FnMut(Line) -> Result<(), Error>,',
        '    update_product: &mut dyn FnMut(&Product) -> Result<(), Error>,',
        '    update_order: &mut dyn FnMut(&Order) -> Result<(), Error>,',
        '    delete_item: &mut dyn FnMut(&Item) -> Result<(), Error>,',
        '    delete_cart: &mut dyn FnMut(&Cart) -> Result<(), Error>,',
        ') -> Result<Vec<Event>, Error> {',
        '    let events = Vec::new();',
        '    for item in cart.items.iter_mut() {',
        '        item.product.stock = item.product.stock - item.quantity;',
        '        update_product(&*item.product)?;',
        '        let mut line = Line::new(Box::new((*item.product).clone()), item.quantity.clone());',
        '        line.order = cart.order.clone();',
        '        create_line(line.clone())?;',
        '        delete_item(&*item)?;',
        '    }',
        '    if let Some(record) = cart.order.as_deref_mut() {',
        '        record.total = record.total + 1;',
        '        update_order(&*record)?;',
        '    }',
        '    delete_cart(&*cart)?;'
    ].join('\n'));
    expect(result.entries.find(e => e.qn === 'shop.Checkout')?.missing.map(m => m.what)).toEqual(['write the test shop_checkout']);
});

test('scenarios become tests with the given rows, the call and the then, and replace the guessed tests of what they call', async () => {
    const { documents, services } = await buildWorkspace({ 's.appling': SCENARIOS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const tests = files.get('src/models/s/basket.rs')!.split('#[cfg(test)]')[1];
    expect(tests).toContain([
        '    fn scenario_place_basket() {',
        '        let mut ada = Customer::new("Ada".to_string());',
        '        ada.id = 1;',
        '        let mut ink = Item::new("ink".to_string(), rust_decimal::Decimal::from_str_exact("2.5").unwrap());',
        '        ink.id = 2;',
        '        let mut basket = Basket::new(Box::new(ada.clone()));',
        '        basket.id = 3;',
        '        basket.items = vec![ink.clone()];',
        '        let mut _given_4 = Item::new("pen".to_string(), rust_decimal::Decimal::from(1));',
        '        _given_4.id = 4;',
        '        let outcome = place(&mut basket, "now".to_string(), None);',
        '        let events = outcome.expect("place runs");',
        '        assert!(basket.phase == Phase::Placed, "basket.phase == placed");',
        '        assert!(basket.total() == rust_decimal::Decimal::from_str_exact("2.5").unwrap(), "basket.total == 2.5");',
        '        assert!(basket.note.clone().unwrap() == "now", "basket.note == \\"now\\"");'
    ].join('\n'));
    expect(tests).toContain('assert!(events.iter().any(|emitted| matches!(emitted, Event::Placed(fired) if fired.basket.id == basket.id && fired.note == Some("now".to_string()) && fired.count == 1)), "place emits Placed {{ basket = basket, note = \\"now\\", count = 1 }}: {events:?}");');
    expect(tests).toContain('assert!(matches!(outcome, Err(Error::Empty)), "place fails with Empty: {outcome:?}");');
    expect(tests).toContain('assert!(matches!(outcome, Err(ref error) if !matches!(error, Error::Forbidden { .. })), "place fails: {outcome:?}");');
    // A scenario calling another module's action names everything by its crate path, without `use super::*;`.
    const outside = files.get('src/models/t.rs')!.split('#[cfg(test)]')[1];
    expect(outside).not.toContain('use super::*;');
    expect(outside).toContain('let outcome = crate::models::s::place(&mut basket, "x".to_string(), Some(3));');
    expect(outside).toContain('matches!(emitted, crate::models::s::Event::Placed(fired) if fired.basket.id == basket.id)');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    for (const qn of ['s.EmptyBasket', 's.PlacedTwice', 't.FromOutside']) expect(entries[qn].status).toBe('generated');
    expect(entries['s.SameOwner'].missing.map(m => m.what)).toEqual(['write the test scenario_same_owner: a check compares records, which Rust holds as clones']);
    // The scenarios replace the guessed tests of the action they call and of its transition.
    expect(tests).not.toContain('fn s_place()');
    expect(entries['s.Place'].missing).toEqual([]);
    expect(entries['s.Flow.transition[draft->placed]'].status).toBe('generated');
});

test('a scenario Rust cannot run as the simulator does stays an ignored test with the reason as its task', async () => {
    const { documents, services } = await buildWorkspace(constructs());
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'shop');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.PlaceFullOrder'].missing.map(m => m.what)).toContain('write the test scenario_place_full_order: place_order always checks an actor, and the simulator passes the scenario as no declared actor');
    expect(entries['shop.EmptyCheckout'].missing.map(m => m.what)).toEqual(['write the test scenario_empty_checkout: the use case Checkout has no generated function to call']);
    expect(entries['shop.ShopperCannotCancel'].status).toBe('generated');
});

const JOURNEY = `module j {
  role Clerk
  actor human Staff roles Clerk
  actor human Visitor
  entity Ticket {
    title: String
    open: Bool default true
    note: String?
    avatar: File?
    policy update { actor.is(Clerk) || actor.is(Visitor) }
  }
  action Close on Ticket {
    input {
      reason: String
    }
    requires { open } else AlreadyClosed
    effect {
      set open = false
      set note = reason
    }
    errors AlreadyClosed
    policy { actor.is(Clerk) }
  }
  action Picture on Ticket {
    input {
      image: File
    }
    effect {
      set avatar = image
    }
    policy { actor.is(Visitor) }
  }
  scenario CloseTwice {
    given {
      ticket = create Ticket { title = "Printer" }
    }
    as Staff
    when Close(ticket, "fixed")
    then {
      !ticket.open
    }
    as Visitor
    when Close(ticket, "again")
    then refused
    when Picture(ticket, file("printer.png"))
    then {
      ticket.avatar == file("printer.png")
    }
    as Staff
    when Close(ticket, "again")
    then fails AlreadyClosed
  }
}`;

test('a scenario of several steps becomes one test that runs each step as the actor in effect', async () => {
    const { documents, services } = await buildWorkspace({ 'j.appling': JOURNEY });
    expect(errors(documents)).toEqual([]);
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    expect(result.entries.find(e => e.qn === 'j.CloseTwice')?.missing).toEqual([]);
    const tests = applied(result).get('src/models/j/ticket.rs')!.split('#[cfg(test)]')[1];
    expect(tests).toContain([
        '    fn scenario_close_twice() {',
        '        let mut ticket = Ticket::new("Printer".to_string());',
        '        ticket.id = 1;',
        '        // Step 1: as Staff, when Close(ticket, "fixed")',
        '        let actor = crate::models::access::Actor::staff();',
        '        let outcome = close(&actor, &mut ticket, "fixed".to_string());',
        '        outcome.expect("close runs");',
        '        assert!(!ticket.open, "!ticket.open");',
        '        // Step 2: as Visitor, when Close(ticket, "again")',
        '        let actor = crate::models::access::Actor::visitor();',
        '        let outcome = close(&actor, &mut ticket, "again".to_string());',
        '        assert!(matches!(outcome, Err(Error::Forbidden { .. })), "close refuses the actor: {outcome:?}");',
        // A step without `as` keeps the actor; file("printer.png") is the file name the String field holds.
        '        // Step 3: when Picture(ticket, file("printer.png"))',
        '        let outcome = picture(&actor, &mut ticket, "printer.png".to_string());',
        '        outcome.expect("picture runs");',
        '        assert!(ticket.avatar.clone().unwrap() == "printer.png", "ticket.avatar == file(\\"printer.png\\")");',
        '        // Step 4: as Staff, when Close(ticket, "again")',
        '        let actor = crate::models::access::Actor::staff();',
        '        let outcome = close(&actor, &mut ticket, "again".to_string());',
        '        assert!(matches!(outcome, Err(Error::AlreadyClosed)), "close fails with AlreadyClosed: {outcome:?}");',
        '    }'
    ].join('\n'));
    expect(result.entries.find(e => e.qn === 'j.CloseTwice')?.missing).toEqual([]);
});

const SPLIT = `module k {
  entity Owner {
    name: String
  }
  entity Pet {
    name: String
    owner: Owner
  }
  action Rename on Owner {
    input {
      to: String
    }
    effect {
      set name = to
    }
  }
  action Adopt on Pet {
    effect {
      set name = owner.name
    }
  }
  scenario RenameThenAdopt {
    given {
      ann = create Owner { name = "Ann" }
      rex = create Pet { name = "Rex", owner = ann }
    }
    when Rename(ann, "Bea")
    then {
      ann.name == "Bea"
    }
    when Adopt(rex)
    then {
      rex.name == "Bea"
    }
  }
}`;

test('a step that reads a clone of a row an earlier step changed leaves the journey to a task named by the step', async () => {
    const { documents, services } = await buildWorkspace({ 'k.appling': SPLIT });
    expect(errors(documents)).toEqual([]);
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    expect(result.entries.find(e => e.qn === 'k.RenameThenAdopt')?.missing.map(m => m.what)).toEqual(['write the test scenario_rename_then_adopt: step 2: rex holds a clone of ann from before an earlier step changed it']);
});

const POLICIES = `module p {
  role Clerk
  actor human Staff roles Clerk
  actor human Visitor
  entity Item {
    name: String
    policy read, update { actor.is(Clerk) }
    policy delete { actor.is(Staff) && name != "" }
    policy create { actor.is(Visitor) || actor.is(Staff) }
  }
  entity Note {
    text: String
    policy { actor.name == "x" }
  }
}`;

test('policies on a whole entity get tests over can_<op>_<entity> with the actors the simulator proves', async () => {
    const { documents, services } = await buildWorkspace({ 'p.appling': POLICIES });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const module = files.get('src/models/p/item.rs')!;
    expect(module).toContain('    #[test]\n    fn item_policy_read_update_allows_permitted_actors() {\n        let actor = crate::models::access::Actor::staff();\n        let item = valid_item();\n        assert!(can_read_item(&actor, &item), "can_read_item: want true for p.Staff");\n        assert!(can_update_item(&actor, &item), "can_update_item: want true for p.Staff");\n    }');
    expect(module).toContain('    fn item_policy_read_update_denies_other_actors() {\n        let actor = crate::models::access::Actor::visitor();\n        let item = valid_item();\n        assert!(!can_read_item(&actor, &item), "can_read_item: want false for p.Visitor");');
    expect(module).toContain('    #[ignore = "registry task: p.Item.policy[create]"]\n    fn item_policy_create_denies_other_actors() {}');
    expect(module.match(/fn valid_item\(\)/g)).toHaveLength(1);
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['p.Item.policy[read,update]'].missing).toEqual([]);
    // Every declared actor passes the create policy, so nobody is denied.
    expect(entries['p.Item.policy[create]'].missing.map(m => m.what)).toEqual(['write the test item_policy_create_denies_other_actors']);
    // actor.name is an actor field Actor::<actor>() leaves empty: the test stays ignored.
    expect(entries['p.Note.policy[]'].missing.map(m => m.what)).toContain('write the test note_policy');
});

const ABOUT = `module d {
  enum Tier holds "Mirrors the ERP tiers" {
    basic
  }
  value Place describe "Where a ticket is" {
    city: String
  }
  entity Ticket describe """
    A support request.
        Indented in the model.

    Kept apart.
  """ holds "Matched by @Ticket.title" {
    title: String
    closed: Bool default false
  }
  event Closed does "Tells the ERP" {
    ticket: Ticket
  }
  action Close on Ticket does "Notifies the owner" {
    effect {
      set closed = true
    }
  }
  query Open from Ticket handles "Reads the replica" {
    where { !closed }
  }
}`;

test('describe texts and annotations become doc comments after the summary line', async () => {
    const { documents, services } = await buildWorkspace({ 'd.appling': ABOUT });
    expect(errors(documents)).toEqual([]);
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const code = `${files.get('src/models/d.rs')!}\n${files.get('src/models/d/ticket.rs')!}`;
    expect(code).toContain('/// The enum d.Tier.\n///\n/// Mirrors the ERP tiers\n#[derive(');
    expect(code).toContain('/// The value type d.Place.\n///\n/// Where a ticket is\n#[derive(');
    expect(code).toContain('/// The entity d.Ticket.\n///\n/// A support request.\n/// Indented in the model.\n///\n/// Kept apart.\n///\n/// Matched by @Ticket.title\n#[derive(');
    expect(code).toContain('/// The event d.Closed.\n///\n/// Tells the ERP\n#[derive(');
    expect(code).toMatch(/\/\/\/ The action d\.Close\.[^\n]*\n\/\/\/\n\/\/\/ Notifies the owner\npub fn close\(/);
    expect(code).toContain('/// Whether a record is among the results of the query d.Open.\n///\n/// Reads the replica\npub fn in_open(');
});

const SHOP = `module s {
  enum Status {
    open
    closed
  }
  role Clerk
  actor human Staff roles Clerk
  entity Customer {
    name: String unique
  }
  entity Order {
    reference: String
    status: Status state default open
    total: Money
    customer: Customer
    lines: Customer[]
    policy read { actor.is(Clerk) }
    policy read fields total { actor.is(Clerk) && status == open }
    policy update { actor.is(Clerk) }
  }
  query OpenOrders from Order {
    input {
      of: Customer
    }
    where { status == open && customer == of }
    sort reference asc
    paginate 20
  }
  projection Row from Order {
    reference
    total
    who = customer.name
  }
  action Close on Order {
    input {
      note: String?
    }
  }
  machine Flow on Order.status {
    transition open -> closed via Close
  }
  interface rest Api {
    GET "/customers/{of}/orders" -> OpenOrders as Row { reference, total }
    POST "/orders/{id}/close" -> Close
  }
  page Orders route "/customers/{of}/orders" {
    list OpenOrders as Row actions Close
  }
  page OrderPage route "/orders/{id}" {
    detail Row
    form Close
  }
  messages en {
    Row.who = "Customer"
  }
}`;

test('entities become Loco migrations, SeaORM entities and model files that load and save the domain records', async () => {
    const { documents, services } = await buildWorkspace({ 's.appling': SHOP });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const migration = [...files.keys()].find(f => /^migration\/src\/m\d+_\d+_s_orders\.rs$/.test(f))!;
    expect(files.get(migration)).toContain('.col(string(Alias::new("reference")))');
    expect(files.get(migration)).toContain('.col(big_integer(Alias::new("customer_id")))');
    expect(files.get(migration)).toContain('Alias::new("s_orders_lines")');
    // The customers table comes first, since orders reference it.
    const order = [...files.get('migration/src/lib.rs')!.matchAll(/Box::new\((m\w+)::Migration\)/g)].map(m => m[1]);
    expect(order.findIndex(m => m.endsWith('_s_customers'))).toBeLessThan(order.findIndex(m => m.endsWith('_s_orders')));
    expect(files.get('src/models/_entities/s_customers.rs')).toContain('#[sea_orm(unique)]');
    expect(files.get('src/models/s_orders.rs')).toContain('    pub async fn open_orders<C: ConnectionTrait + Sync>(\n        db: &C,\n        actor: &crate::models::access::Actor,\n        of: &crate::models::s::Customer,\n        page: usize,\n    ) -> Result<Vec<Self>, DbErr> {');
    expect(files.get('src/models/s_orders.rs')).toContain('records.sort_by(|a, b| a.reference.cmp(&b.reference));');
    expect(files.get('src/models/mod.rs')).toContain('pub mod s_orders;');
});

test('REST interfaces and pages become Loco controllers and Tera views that hide the fields a policy narrows', async () => {
    const { documents, services } = await buildWorkspace({ 's.appling': SHOP });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const files = applied(result);
    const api = files.get('src/controllers/s/api.rs')!;
    expect(api).toContain('.add("/api/customers/{of}/orders", get(get_customers_of_orders))');
    expect(api).toContain('let of = crate::models::stored::found(crate::models::s::Customer::find_by_id(&ctx.db, of).await)?;');
    expect(api).toContain('if !crate::models::s::can_read_order_total(&actor, record) {');
    expect(api).toContain('crate::models::s::close(&actor, &mut order, input.note)?;');
    // The controller of the module merges the routes of its files, and the app takes them from it.
    expect(files.get('src/controllers/s.rs')).toContain('pub mod api;\npub mod orders;\n\nuse loco_rs::prelude::*;\n\npub fn routes() -> Routes {\n    Routes::new()\n        .merge(api::routes())\n        .merge(orders::routes())\n}\n');
    expect(files.get('src/controllers/mod.rs')).toContain('pub mod s;');
    expect(files.get('src/app.rs')).toContain('.add_route(controllers::s::routes())');
    // Both pages and the runner of Close belong to Order, so they share its controller.
    const list = files.get('src/controllers/s/orders.rs')!;
    expect(list).toContain('//! The pages and forms of s.Order.\n#![allow(clippy::unused_async)]\n\nuse loco_rs::prelude::*;\n\nuse crate::views::appling::cell;\n');
    expect(list).toContain('        .add("/customers/{of}/orders", get(orders))\n        .add("/s/close/{id}", post(run_close))\n        .add("/orders/{id}", get(order_page))\n}\n');
    // A page names no template: its function in the views does.
    expect(list).toContain('crate::views::s::orders(&v, uri.path(), input.notice, components)');
    expect(list).not.toContain('.html');
    expect(files.get('src/views/s.rs')).toContain('pub fn order_page(\n    v: &impl ViewRenderer,');
    expect(files.get('src/views/s.rs')).toContain('"s/order_page.html",');
    expect(files.get('src/views/mod.rs')).toContain('pub mod s;');
    expect(files.get('src/dtos/s.rs')).toContain('impl From<&crate::models::s::Order> for Row {');
    expect(files.get('src/dtos/mod.rs')).toContain('pub mod s;');
    expect(list).toContain('let shown = crate::dtos::s::Row::from(record);');
    expect(list).toContain('Path(of): Path<i64>');
    expect(list).toContain('if crate::models::s::can_read_order_total(&actor, record) { cell(&shown.total) } else { String::new() }');
    expect(list).toContain('"columns": ["Reference", "Total", "Customer"]');
    expect(list).toContain('"url": "/s/close/"');
    expect(list).toContain('if !crate::models::s::can_read_order(&actor, &record) {');
    expect(list).toContain('return format::redirect(&crate::views::appling::back(next.as_deref(), &error.to_string()));');
    expect(files.get('assets/views/s/orders.html')).toContain('{% extends "appling/base.html" %}');
    expect(files.get('assets/views/appling/base.html')).toContain('<nav class="shell-header">');
    // development.yaml already names the cookie in a comment
    for (const config of ['development', 'test', 'production']) expect(files.get(`config/${config}.yaml`)).toContain('    location:\n      - from: Bearer\n      - from: Cookie\n        name: auth_token\n');
    expect(files.get('src/controllers/session.rs')).toContain('.add("/sign-in", post(sign_in))');
    expect(files.get('src/controllers/session.rs')).toContain('crate::views::session::sign_in(&v, input.notice)');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['s.Api'].status).toBe('generated');
    expect(entries['s.Orders'].status).toBe('generated');
    expect(entries['s.en'].status).toBe('generated');
});

test('a page whose route the generated code answers as well gets a task to move it', async () => {
    const taken = SHOP.replace('route "/orders/{id}"', 'route "/s/close/{id}"').replace('messages en {', 'page Entry route "/sign-in" {\n    list OpenOrders as Row\n  }\n  messages en {');
    const { documents, services } = await buildWorkspace({ 's.appling': taken });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'app');
    const tasks = result.entries.find(e => e.qn === 's.Orders')!.missing.map(t => t.what);
    expect(tasks).toContain('move the route of the page OrderPage: the generated code answers /s/close/{id} as well');
    expect(tasks).toContain('move the route of the page Entry: the generated code answers /sign-in as well');
    expect(result.entries.find(e => e.qn === 's.Api')!.missing).toEqual([]);
});

test('a sensitive field is encrypted on the way to its column and the app needs the key to boot', async () => {
    const { documents, services } = await buildWorkspace({ 'clinic.appling': `module clinic { role Doctor entity Patient { name: String ssn: String sensitive history: Text? sensitive policy { actor.is(Doctor) } policy read fields ssn, history { actor.is(Doctor) } } }` });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), rust, 'shop');
    const files = applied(result);
    expect(files.get('src/models/clinic_patients.rs')).toContain('ssn: ActiveValue::Set(stored::encrypt(&self.ssn)?),');
    expect(files.get('src/models/clinic_patients.rs')).toContain('history: row.history.as_deref().map(stored::decrypt).transpose()?,');
    expect(files.get('src/models/stored.rs')).toContain('pub fn encrypt(text: &str) -> Result<String, DbErr> {');
    expect(files.get('src/app.rs')).toContain('crate::models::stored::field_key()');
    expect(files.get('.env.example')).toContain('FIELD_ENCRYPTION_KEY=');
    expect(result.steps.some(s => s.step.kind === 'command' && s.step.run.includes('aes-gcm@0.10'))).toBe(true);
});
