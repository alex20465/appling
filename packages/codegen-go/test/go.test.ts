import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { plan } from '@appling/codegen';
import { buildGraph } from '@appling/model';
import { buildWorkspace, examples } from '../../lang/test/workspace.js';
import go from '../src/index.js';

test('examples generate Go packages for the domain and behavior layers', async () => {
    const { documents, services } = await buildWorkspace(examples());
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'shop');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    expect(Object.fromEntries(files)).toMatchSnapshot();
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['sales.PlaceOrder'].status).toBe('generated');
    expect(entries['sales.OpenOrders'].status).toBe('partial');
    expect(entries['sales.Order.total'].status).toBe('generated');
});

const INVARIANTS = `module v {
  enum State {
    open
    closed
  }
  entity Ticket {
    title: String
    state: State default open
    points: Int default 0
    note: Text?
    invariant "points in range" { points >= 0 && points <= 100 }
    invariant "noted when closed" { state != closed || note != null }
    invariant "title given" { title != "" }
  }
}`;

test('invariant tests check a valid record and a violation the simulator proves', async () => {
    const { documents, services } = await buildWorkspace({ 'v.appling': INVARIANTS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const tests = files.get('internal/v/v_test.go')!;
    expect(tests.match(/func validTicket\(\)/g)).toHaveLength(1);
    expect(tests).toContain('\tx := NewTicket()\n\tx.Title = "title-1"\n\treturn x');
    expect(tests).toContain('\t\tx.Points = -1\n');
    expect(tests).toContain('\t\tx.State = StateClosed\n');
    expect(tests).toContain('\t\tx.Title = ""\n');
    expect(tests).toContain('!strings.Contains(err.Error(), "noted when closed")');
    expect(tests).not.toContain('t.Skip');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['v.Ticket.invariant["points in range"]'].status).toBe('generated');
});

test('a default the valid record leaves to New<Entity> adds no import to the test file', async () => {
    const source = `module d {
  entity Slot {
    placed: DateTime default now
    size: Int default 1
    invariant "positive" { size > 0 }
  }
}`;
    const { documents, services } = await buildWorkspace({ 'd.appling': source });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const tests = files.get('internal/d/d_test.go')!;
    expect(tests).toContain('x.Size = -1');
    expect(tests).not.toContain('"time"');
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

test('roles, actors, the tenant and policies become the access package and pure checks', async () => {
    const { documents, services } = await buildWorkspace({ 'm.appling': ACCESS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const access = files.get('internal/access/access.go')!;
    expect(access).toContain('func IsClerk(actor Actor) bool {\n\treturn actor.Has(RoleClerk) && (Value(actor.Active) && (actor.Tenant != nil))\n}');
    expect(access).toContain('Account *int64 `json:"account"`');
    expect(access).not.toContain('Level ');
    expect(access).toContain('return Actor{Type: ActorMember, Roles: []Role{RoleCustomer}}');
    const policies = files.get('internal/m/policies.go')!;
    expect(policies).toContain('return access.IsClerk(actor) || (access.IsCustomer(actor) && access.Same(actor.Account, account.ID))');
    expect(policies).toContain('return access.InTenant(actor, order) && orderPolicyReadUpdate(actor, order)');
    expect(policies).toContain('func CanReadOrderNote(actor access.Actor, order *Order) bool {\n\treturn CanReadOrder(actor, order) && orderPolicyReadFieldsNote(actor, order)');
    expect(policies).toContain('func CanCreateOrder(actor access.Actor, order *Order) bool {\n\treturn false');
    expect(policies).toContain('return access.IsClerk(actor) && access.Same(actor.Tenant, order.Account.ID)');
    expect(files.get('internal/m/actions.go')).toContain('if !actor.IsSystem() && !CanClose(actor, order) {\n\t\treturn nil, fmt.Errorf("%w: Close", access.ErrForbidden)');
    expect(files.get('internal/m/types.go')).toContain('func (o *Order) TenantID() (int64, bool) {\n\tif o.Account == nil {');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    for (const qn of ['m.Clerk', 'm.Customer', 'm.Clock', 'm.Company', 'm.Member.account']) expect(entries[qn].status).toBe('generated');
    expect(entries['m.Member.level'].status).toBe('todo');
    expect(entries['m.Order.policy[delete]'].missing.map(m => m.what)).toContain('implement the policy m.Order.policy[delete] in orderPolicyDelete: actor.level == gold');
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
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const policies = files.get('internal/n/policies.go')!;
    expect(policies).toContain('func CanUpdateLog(actor access.Actor, log *Log) bool {\n\treturn false');
    expect(policies).toContain('func CanTouch(actor access.Actor, log *Log) bool {\n\treturn CanUpdateLog(actor, log)');
    expect(policies).toContain('func CanPing(actor access.Actor) bool {\n\treturn false');
    const actions = files.get('internal/n/actions.go')!;
    expect(actions).toContain('if !actor.IsSystem() && !CanPing(actor) {');
    expect(actions).toContain('\titem.Note = remark\n');
    expect(actions).toContain('events = append(events, Noted{Item: item, Count: 1})');
    expect(actions).toContain('func Record(actor access.Actor, text string, createLog func(*Log) error) ([]any, error) {');
    expect(actions).toContain('\t\tcreated := NewLog()\n\t\tcreated.Text = text\n\t\tcreated.Tags = []string{}\n\t\tif !actor.IsSystem() && !CanCreateLog(actor, created) {');
    expect(actions).toContain('\t\tif err := createLog(created); err != nil {');
    expect(actions).not.toContain('Noted{}');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['n.Ping'].missing.map(m => m.what)).toContain('emit Noted with its fields item, count, which the model does not give or Go cannot say');
    expect(entries['n.Record'].missing.map(m => m.what)).toEqual(['write the test TestNRecord']);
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
        create Line as line { order = order, product = item.product, quantity = item.quantity }
        update line.product {
          set stock = stock - line.quantity
        }
        delete item
      }
      update order { set total = total + 1 }
      delete self
    }
  }
}`;

const SCENARIOS = `module s {
  role Clerk
  actor human Agent roles Clerk {
    level: Int
  }
  enum State {
    open
    closed
  }
  entity Ticket {
    title: String
    state: State default open
    points: Int?
    tags: String[]
    policy { actor.is(Clerk) }
  }
  event Closed {
    ticket: Ticket
    points: Int
  }
  action Close on Ticket {
    input {
      score: Int
    }
    requires { score >= 0 } else Negative
    effect {
      set points = score
      emit Closed { ticket = this, points = score }
    }
    errors Negative
  }
  machine Flow on Ticket.state {
    transition open -> closed via Close
  }
  usecase Triage (ticket: Ticket) by Agent {
    step Close(ticket, 1)
  }
  scenario Closes {
    given {
      t = create Ticket { title = "a", tags = ["x"] }
      create Ticket { title = "b" }
    }
    as Agent { level = 2 }
    when Close(t, 3)
    then {
      t.state == closed
      t.points == 3
      emitted Closed { ticket = t, points = 3 }
    }
  }
  scenario RefusesNegative {
    given {
      t = create Ticket { title = "c" }
    }
    when Close(t, -1)
    then fails Negative
  }
  scenario Triages {
    given {
      t = create Ticket { title = "d" }
    }
    when Triage(t)
    then {
      t.state == closed
    }
  }
}`;

test('loops, updates and deletes of related records and created rows by name hand the records to store functions', async () => {
    const { documents, services } = await buildWorkspace({ 'shop.appling': CHECKOUT });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'shop');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    expect(files.get('internal/shop/actions.go')).toContain([
        'func Checkout(cart *Cart, createLine func(*Line) error, updateProduct func(*Product) error, updateOrder func(*Order) error, deleteItem func(*Item) error, deleteCart func(*Cart) error) ([]any, error) {',
        '\tvar events []any',
        '\tfor _, item := range cart.Items {',
        '\t\tline := NewLine()',
        '\t\tline.Order = cart.Order',
        '\t\tline.Product = item.Product',
        '\t\tline.Quantity = item.Quantity',
        '\t\tif err := createLine(line); err != nil {',
        '\t\t\treturn nil, err',
        '\t\t}',
        '\t\tline.Product.Stock = line.Product.Stock - line.Quantity',
        '\t\tif err := updateProduct(line.Product); err != nil {',
        '\t\t\treturn nil, err',
        '\t\t}',
        '\t\tif err := deleteItem(item); err != nil {',
        '\t\t\treturn nil, err',
        '\t\t}',
        '\t}',
        '\tif cart.Order != nil {',
        '\t\tcart.Order.Total = (*cart.Order).Total + 1',
        '\t\tif err := updateOrder(cart.Order); err != nil {',
        '\t\t\treturn nil, err',
        '\t\t}',
        '\t}',
        '\tif err := deleteCart(cart); err != nil {'
    ].join('\n'));
    expect(result.entries.find(e => e.qn === 'shop.Checkout')?.missing.map(m => m.what)).toEqual(['write the test TestShopCheckout']);
});

test('scenarios become tests of the generated action, which replace the guessed tests of what they cover', async () => {
    const { documents, services } = await buildWorkspace({ 's.appling': SCENARIOS });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const tests = files.get('internal/s/scenarios_test.go')!;
    expect(tests).toMatch(/^package s_test\n/);
    expect(tests.match(/func ptr\[/g)).toHaveLength(1);
    expect(tests).toContain('\ttRow := s.NewTicket()\n\ttRow.ID = 1\n\ttRow.Title = "a"\n\ttRow.Tags = []string{"x"}\n');
    expect(tests).toContain('\trow2 := s.NewTicket()\n\trow2.ID = 2\n\trow2.Title = "b"\n');
    expect(tests).toContain('\tactor := access.NewAgent()\n\tactor.Level = ptr[int64](2)\n\tevents, err := s.Close(actor, tRow, 3)\n');
    expect(tests).toContain('if !(tRow.State == s.StateClosed) {');
    expect(tests).toContain('if !((*tRow.Points) == 3) {');
    expect(tests).toContain('\t\tgot, ok := event.(s.Closed)\n\t\treturn ok && (got.Ticket == tRow) && (got.Points == 3)\n');
    expect(tests).toContain('_, err := s.Close(access.System(), tRow, -1)\n\tif !errors.Is(err, s.ErrNegative) {');
    expect(tests).toContain('func TestScenarioTriages(t *testing.T) {\n\tt.Skip("registry task: s.Triages")');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['s.Closes'].status).toBe('generated');
    expect(entries['s.RefusesNegative'].status).toBe('generated');
    expect(entries['s.Triages'].missing.map(m => m.what)).toEqual(['write the test TestScenarioTriages: Triage is a use case, which the Go extension leaves to you']);
    expect(entries['s.Close'].missing).toEqual([]);
    expect(entries['s.Flow.transition[open->closed]'].status).toBe('generated');
    expect(files.get('internal/s/s_test.go') ?? '').not.toContain('TestFlowTransition');
});

const JOURNEY = `module j {
  role Clerk
  role Viewer
  actor human Agent roles Clerk
  actor human Guest roles Viewer
  entity Ticket {
    title: String
    points: Int default 0
    image: File?
    policy { actor.is(Clerk) }
  }
  event Closed {
    ticket: Ticket
  }
  action Close on Ticket {
    input {
      score: Int
    }
    requires { score >= 0 } else Negative
    effect {
      set points = score
      emit Closed { ticket = this }
    }
    errors Negative
  }
  action Attach on Ticket {
    input {
      file: File
    }
    effect {
      set image = file
    }
  }
  scenario CloseLater {
    given {
      t = create Ticket { title = "a" }
    }
    as Agent
    when Close(t, -1)
    then fails Negative
    when Attach(t, file("a.png"))
    then {
      t.image == file("a.png")
    }
    as Guest
    when Close(t, 2)
    then refused
    as Agent
    when Close(t, 2)
    then {
      t.points == 2
      emitted Closed { ticket = t }
    }
  }
  scenario Later describe "As an agent, I want to reopen a ticket." {
    as Agent
  }
}`;

test('a scenario of several steps becomes one test that runs them in order, switching the actor where a step names one', async () => {
    const { documents, services } = await buildWorkspace({ 'j.appling': JOURNEY });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    expect(files.get('internal/j/scenarios_test.go')).toContain([
        '\tactor := access.NewAgent()',
        '\t_, err := j.Close(actor, tRow, -1)',
        '\tif !errors.Is(err, j.ErrNegative) {',
        '\t\tt.Fatalf("Step 1: Close: want j.ErrNegative, got %v", err)',
        '\t}',
        '\t_, err = j.Attach(actor, tRow, "a.png")',
        '\tif err != nil {',
        '\t\tt.Fatalf("Step 2: Attach: %v", err)',
        '\t}',
        '\tif !((*tRow.Image) == "a.png") {',
        '\t\tt.Error("Step 2: t.image == file(\\"a.png\\") is false")',
        '\t}',
        '\tactor = access.NewGuest()',
        '\t_, err = j.Close(actor, tRow, 2)',
        '\tif !errors.Is(err, access.ErrForbidden) {',
        '\t\tt.Fatalf("Step 3: Close: want access.ErrForbidden, got %v", err)',
        '\t}',
        '\tactor = access.NewAgent()',
        '\tevents, err := j.Close(actor, tRow, 2)',
        '\tif err != nil {',
        '\t\tt.Fatalf("Step 4: Close: %v", err)',
        '\t}',
        '\tif !(tRow.Points == 2) {',
        '\t\tt.Error("Step 4: t.points == 2 is false")',
        '\t}'
    ].join('\n'));
    expect(files.get('internal/j/scenarios_test.go')).not.toContain('TestScenarioLater');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['j.CloseLater'].status).toBe('generated');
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

test('policies on a whole entity get test bodies over Can<Op><Entity> with the actors the simulator proves', async () => {
    const { documents, services } = await buildWorkspace({ 'p.appling': POLICIES });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const tests = files.get('internal/p/p_test.go')!;
    expect(tests).toContain('func TestItemPolicyReadUpdate(t *testing.T) {\n\tt.Run("allows permitted actors", func(t *testing.T) {\n\t\tactor := access.NewStaff()\n\t\titem := validItem()\n\t\tif !CanReadItem(actor, item) {\n\t\t\tt.Error("CanReadItem: want true for p.Staff")\n\t\t}\n\t\tif !CanUpdateItem(actor, item) {');
    expect(tests).toContain('\tt.Run("denies other actors", func(t *testing.T) {\n\t\tactor := access.NewVisitor()\n\t\titem := validItem()\n\t\tif CanReadItem(actor, item) {');
    expect(tests).toContain('func validItem() *Item {');
    expect(tests).toContain('"app/internal/access"');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['p.Item.policy[read,update]'].missing).toEqual([]);
    // Every declared actor passes the create policy, so nobody is denied.
    expect(entries['p.Item.policy[create]'].missing.map(m => m.what)).toEqual(['write the denies other actors case of the test TestItemPolicyCreate']);
    // actor.name is an actor field New<Actor> leaves nil: the test stays skipped.
    expect(entries['p.Note.policy[]'].missing.map(m => m.what)).toContain('write the test TestNotePolicy');
});

test('describe texts and annotations become the doc comments of the generated types and functions', async () => {
    const source = `module d {
  enum Status describe "Where a ticket stands" holds "Mirrors the tracker's states" {
    open
    closed
  }
  value Range holds """
    A span of points.

    Never empty.
  """ {
    low: Int
  }
  entity Ticket describe "A request for help" holds "Synced from the tracker" {
    status: Status default open
  }
  event Closed does "Tells the tracker" {
    ticket: Ticket
  }
  action Close on Ticket does "Closes the @Ticket in the tracker too" {
    effect {
      set status = closed
    }
  }
  machine Flow on Ticket.status does "Follows the tracker" {
    transition open -> closed on Closed
  }
  query Open from Ticket handles "Reads the tracker's replica" {
    where { status == open }
  }
}`;
    const { documents, services } = await buildWorkspace({ 'd.appling': source });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'app');
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    const types = files.get('internal/d/types.go')!;
    expect(types).toContain('// Status is the enum d.Status.\n//\n// Where a ticket stands\n//\n// Mirrors the tracker\'s states\ntype Status string');
    expect(types).toContain('// Range is the value type d.Range.\n//\n// A span of points.\n//\n// Never empty.\ntype Range struct');
    expect(types).toContain('// Ticket is the entity d.Ticket.\n//\n// A request for help\n//\n// Synced from the tracker\ntype Ticket struct');
    expect(files.get('internal/d/events.go')).toContain('//\n// Tells the tracker\ntype Closed struct');
    expect(files.get('internal/d/actions.go')).toContain('//\n// Closes the @Ticket in the tracker too\nfunc Close(');
    expect(files.get('internal/d/machines.go')).toContain('//\n// Follows the tracker\nfunc FlowOnClosed(');
    expect(files.get('internal/d/queries.go')).toContain('//\n// Reads the tracker\'s replica\nfunc InOpen(');
});

test('a sensitive field leaves its encryption to the store the project adds', async () => {
    const { documents, services } = await buildWorkspace({ 'clinic.appling': `module clinic { role Doctor entity Patient { name: String ssn: String sensitive history: Text? sensitive policy { actor.is(Doctor) } policy read fields ssn, history { actor.is(Doctor) } } }` });
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), go, 'shop');
    const entry = result.entries.find(e => e.qn === 'clinic.Patient.ssn')!;
    expect(entry.missing.map(m => m.what)).toEqual(['encrypt the sensitive field ssn of Patient in the store before it is written, with a key from the environment']);
});
