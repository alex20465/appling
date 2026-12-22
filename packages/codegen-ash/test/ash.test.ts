import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { plan } from '@appling/codegen';
import { buildGraph } from '@appling/model';
import { buildWorkspace, examples } from '../../lang/test/workspace.js';
import ash from '../src/index.js';

async function planFor(sources: Record<string, string>, options: Record<string, unknown> = {}) {
    const { documents, services } = await buildWorkspace(sources);
    return plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), ash, 'shop', options);
}

/** A domain as `ash.gen.domain` and `ash.gen.resource` leave it. */
function domain(name: string, resources: string[]): string {
    return `defmodule Shop.${name} do\n  use Ash.Domain,\n    otp_app: :shop\n\n  resources do\n${resources.map(r => `    resource Shop.${name}.${r}\n`).join('')}  end\nend\n`;
}

/** The `DataCase` as the Phoenix and the AshPostgres installers write its imports. */
const DATA_CASE = 'defmodule Shop.DataCase do\n  use ExUnit.CaseTemplate\n\n  using do\n    quote do\n      import Ecto.Query\n      import Shop.DataCase\n    end\n  end\nend\n';

test('examples plan domains, enums, embedded resources, resources and relationships', async () => {
    const result = await planFor(examples());
    expect(result.steps.map(({ node, step }) => `${node}: ${step.kind === 'command' ? step.run.join(' ') : step.kind === 'template' ? step.file : ''}`)).toMatchSnapshot();
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    // total has no calculation, so its field policy has nothing to name yet; the field's task carries the policy.
    expect(entries['sales.Order.total'].missing[0].what).toBe('add the calculation total = sum(lines.map(l, l.amount)), public?: true, and add it to the field policy of sales.Order.policy[read fields total]: actor.is(crm.Clerk) || (actor.is(Customer) && status != draft)');
    expect(entries['sales.Order.policy[read fields total]'].files).not.toContain('lib/shop/sales/order.ex');
    expect(entries['sales.Order.customer'].status).toBe('generated');
});

test('resources get defaults, identities, calculations and validations', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            enum Status { open done }
            entity Item {
                code: String unique
                status: Status default open
                quantity: Int
                due: DateTime default now
                note: Text?
                big: Bool = quantity > 10 && status != done
                invariant "positive" { quantity > 0 && status in [open, done] }
                invariant "noted when done" { status != done || has(note) }
            }
        }`
    });
    const generated = 'defmodule Shop.Shop.Item do\n  attributes do\n    attribute :status, Shop.Shop.Status do\n      allow_nil? false\n    end\n\n    attribute :due, :utc_datetime_usec do\n      allow_nil? false\n    end\n  end\nend\n';
    const template = result.steps.find(s => s.step.kind === 'template' && s.step.file === 'lib/shop/shop/item.ex')!.step;
    expect(template.kind === 'template' && template.write(generated)).toBe([
        'defmodule Shop.Shop.Item do',
        '  attributes do',
        '    attribute :status, Shop.Shop.Status do',
        '      default :open',
        '      allow_nil? false',
        '    end',
        '',
        '    attribute :due, :utc_datetime_usec do',
        '      default &DateTime.utc_now/0',
        '      allow_nil? false',
        '    end',
        '  end',
        '',
        '  identities do',
        '    identity :unique_code, [:code]',
        '  end',
        '',
        '  calculations do',
        '    calculate :big, :boolean, expr((quantity > 10) and (status != :done))',
        '  end',
        '',
        '  validations do',
        '    validate all([compare(:quantity, greater_than: 0), attribute_in(:status, [:open, :done])]), message: "positive"',
        '    validate any([attribute_does_not_equal(:status, :done), present(:note)]), message: "noted when done"',
        '  end',
        'end',
        ''
    ].join('\n'));
});

test('translated invariants get changeset tests the simulator proves', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            enum Status { open done }
            entity Item {
                code: String unique
                status: Status default open
                quantity: Int
                note: Text?
                invariant "positive" { quantity > 0 && status in [open, done] }
                invariant "noted when done" { status != done || has(note) }
                invariant "small" { quantity * 2 < 100 }
            }
            entity Line {
                item: Item
                count: Int
                invariant "counted" { count > 0 }
            }
        }`
    });
    const file = 'test/shop/shop/item_test.exs';
    const text = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, undefined);
    const create = (attributes: string) => `    changeset = Shop.Shop.changeset_to_create_item(%{${attributes}}, authorize?: false)`;
    expect(text).toBe([
        'defmodule Shop.Shop.ItemTest do', '  use Shop.DataCase, async: true', '',
        '  test "invariant positive holds for valid records" do', create('code: "code-1", quantity: 1'), '    assert changeset.valid?', '  end', '',
        '  test "invariant positive rejects violations" do', create('code: "code-1", quantity: -1'), '    refute changeset.valid?', '  end', '',
        '  test "invariant noted when done holds for valid records" do', create('code: "code-1", quantity: 1'), '    assert changeset.valid?', '  end', '',
        '  test "invariant noted when done rejects violations" do', create('code: "code-1", quantity: 1, status: :done'), '    refute changeset.valid?', '  end', '',
        '  @tag skip: "registry task: shop.Item.invariant[\\"small\\"]"', '  test "invariant small holds for valid records"', '',
        '  @tag skip: "registry task: shop.Item.invariant[\\"small\\"]"', '  test "invariant small rejects violations"',
        'end', ''
    ].join('\n'));
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.Item.invariant["positive"]'].missing).toEqual([]);
    expect(entries['shop.Item.invariant["small"]'].missing.map(m => m.what)).toContain(`write the tests "invariant small" in ${file}`);
    // A required relationship leaves the input to a person.
    expect(entries['shop.Line.invariant["counted"]'].missing.map(m => m.what)).toEqual(['write the tests "invariant counted" in test/shop/shop/line_test.exs']);
    // The tests call the create action through the domain, which gets the function only for a resource with such tests.
    const written = result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === 'lib/shop/shop.ex' ? step.write(current) : current, domain('Shop', ['Item', 'Line']));
    expect(written).toContain('  resources do\n    resource Shop.Shop.Item do\n      define :create_item, action: :create\n    end\n    resource Shop.Shop.Line\n  end\n');
});

test('transitions get changeset tests on a generated row the simulator proves', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            enum Status { draft placed paid cancelled }
            entity Order {
                code: String
                status: Status state default draft
                total: Int default 0
                note: Text?
                invariant "paid has a total" { status != paid || total > 0 }
            }
            event Paid { order: Order }
            action Place on Order {
                input { by: String }
            }
            action Cancel on Order {
                requires { has(note) }
            }
            action Retry on Order {
                input { order: Order }
            }
            machine Flow on Order.status {
                transition draft -> placed via Place
                transition placed -> paid on Paid
                transition draft, placed -> cancelled via Cancel
                transition cancelled -> draft via Retry
            }
        }`
    });
    const file = 'test/shop/shop/order_test.exs';
    const text = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, undefined);
    const update = (status: string, action: string, args = '') => [
        `    record = generate(order(status: :${status}))`,
        `    changeset = Shop.Shop.changeset_to_${action}(record, ${args && `%{${args}}, `}authorize?: false)`
    ];
    const refused = ['    refute changeset.valid?', '    assert Enum.any?(changeset.errors, &match?(%AshStateMachine.Errors.NoMatchingTransition{}, &1))'];
    const skipped = (qn: string, name: string) => [`  @tag skip: ${JSON.stringify(`registry task: ${qn}`)}`, `  test "${name}"`];
    // The generated row in the first state Cancel leaves has no note, so its precondition fails with its message.
    expect(text!.slice(text!.indexOf('  test "action cancel'), text!.indexOf('  test "transition'))).toBe([
        '  test "action cancel precondition 1 is enforced" do', ...update('draft', 'cancel'),
        '    refute changeset.valid?', '    assert Enum.any?(changeset.errors, &(Map.get(&1, :message) == "requires { has(note) }"))', '  end', '', ''
    ].join('\n'));
    // The invariant and precondition tests come first.
    expect(text!.slice(text!.indexOf('  test "transition'))).toBe([
        '  test "transition draft -> placed moves from allowed states" do', ...update('draft', 'place', 'by: "by-1"'), '    assert changeset.valid?', '  end', '',
        '  test "transition draft -> placed refuses other states" do', ...update('placed', 'place', 'by: "by-1"'), ...refused, '  end', '',
        // The invariant needs a total above 0 once paid, which the sample record does not have.
        ...skipped('shop.Flow.transition[placed->paid]', 'transition placed -> paid moves from allowed states'), '',
        '  test "transition placed -> paid refuses other states" do', ...update('draft', 'paid'), ...refused, '  end', '',
        // The sample record has no note, so the precondition does not hold.
        ...skipped('shop.Flow.transition[draft,placed->cancelled]', 'transition draft, placed -> cancelled moves from allowed states'), '',
        '  test "transition draft, placed -> cancelled refuses other states" do', ...update('paid', 'cancel'), ...refused, '  end', '',
        // A required record argument has no sample value.
        ...skipped('shop.Flow.transition[cancelled->draft]', 'transition cancelled -> draft moves from allowed states'), '',
        ...skipped('shop.Flow.transition[cancelled->draft]', 'transition cancelled -> draft refuses other states'),
        'end', ''
    ].join('\n'));
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.Flow.transition[draft->placed]'].missing).toEqual([]);
    expect(entries['shop.Flow.transition[placed->paid]'].missing.map(m => m.what)).toEqual([`write the tests "transition placed -> paid" in ${file} ("transition placed -> paid moves from allowed states")`]);
    // Every action of the model, also the one of an event's transitions, is a function of the domain, next to the create action the invariant tests call.
    const written = result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === 'lib/shop/shop.ex' ? step.write(current) : current, domain('Shop', ['Order']));
    expect(written).toContain('    resource Shop.Shop.Order do\n      define :create_order, action: :create\n      define :place\n      define :cancel\n      define :retry\n      define :paid\n    end\n');
});

test('behavior, queries and the JSON:API are patched into the generated modules', async () => {
    const result = await planFor(examples());
    const files = new Map<string, string>([
        ['lib/shop/sales/order.ex', 'defmodule Shop.Sales.Order do\n  use Ash.Resource, otp_app: :shop, domain: Shop.Sales, data_layer: AshPostgres.DataLayer\n\n  actions do\n    defaults [:read, :destroy]\n  end\n\n  attributes do\n    attribute :status, Shop.Sales.OrderStatus do\n      allow_nil? false\n    end\n  end\nend\n'],
        ['lib/shop/sales.ex', domain('Sales', ['Order', 'Line', 'Shopper'])],
        ['lib/shop/crm.ex', domain('Crm', ['Account', 'Lead', 'Employee'])],
        ['test/support/data_case.ex', DATA_CASE],
        ['lib/shop/crm/account.ex', 'defmodule Shop.Crm.Account do\n  use Ash.Resource, otp_app: :shop, domain: Shop.Crm\nend\n'],
        ['lib/shop/crm/lead.ex', 'defmodule Shop.Crm.Lead do\n  use Ash.Resource, otp_app: :shop, domain: Shop.Crm, data_layer: AshPostgres.DataLayer\n\n  actions do\n    defaults [:read, :destroy]\n  end\n\n  attributes do\n    attribute :status, Shop.Crm.LeadStatus do\n      allow_nil? false\n    end\n  end\nend\n'],
        ['lib/shop/sales/shopper.ex', 'defmodule Shop.Sales.Shopper do\n  use Ash.Resource, otp_app: :shop, domain: Shop.Sales, data_layer: AshPostgres.DataLayer\n\n  attributes do\n    attribute :roles, {:array, :atom} do\n      public? false\n    end\n  end\nend\n'],
        ['lib/shop/crm/employee.ex', 'defmodule Shop.Crm.Employee do\n  use Ash.Resource, otp_app: :shop, domain: Shop.Crm, data_layer: AshPostgres.DataLayer\n\n  attributes do\n    attribute :roles, {:array, :atom} do\n      public? false\n    end\n  end\nend\n'],
        ['config/config.exs', 'import Config\n\nconfig :shop, Oban,\n  engine: Oban.Engines.Basic,\n  queues: [default: 10],\n  repo: Shop.Repo\n'],
        ['lib/shop_web/router.ex', 'defmodule ShopWeb.Router do\n  use ShopWeb, :router\n\n  scope "/", ShopWeb do\n    pipe_through :browser\n\n    get "/", PageController, :home\n  end\nend\n'],
        ['lib/shop_web/ash_json_api_router.ex', 'defmodule ShopWeb.AshJsonApiRouter do\n  use AshJsonApi.Router,\n    domains: [],\n    open_api: "/open_api"\nend\n'],
        ['lib/shop/application.ex', 'defmodule Shop.Application do\n  def start(_type, _args) do\n    children = [\n      Shop.Repo\n    ]\n  end\nend\n']
    ]);
    for (const { step } of result.steps) {
        if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    }
    expect(Object.fromEntries([...files].filter(([file]) => !file.endsWith('line.ex')))).toMatchSnapshot();
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['sales.PlaceOrder'].missing.map(m => m.what)).toEqual([
        'check the precondition requires { lines.size() > 0 } else EmptyOrder in PlaceOrder',
        // The scenarios that run PlaceOrder replace its guessed precondition tests.
        'apply the effect effect[emit OrderPlaced] in PlaceOrder, for example with an Ash notifier or a change'
    ]);
});

test('roles become policy checks on the actor resource, and policies that only name roles authorize with them', async () => {
    const result = await planFor({
        'ops.appling': `module ops {
            entity User {
                disabled: Bool default false
                active: Bool = !disabled
            }
            role Operator { actor.active }
            role Viewer
            actor human Employee is User roles Operator, Viewer
            entity Order {
                note: String?
                policy read { actor.is(Operator) || actor.is(Viewer) }
                policy update { actor.is(Operator) && note != "" }
            }
            action Cancel on Order {
                policy { actor.is(Operator) }
            }
        }`
    });
    const write = (file: string, text: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    expect(write('lib/shop/ops/checks/operator.ex', '')).toBe([
        'defmodule Shop.Ops.Checks.Operator do', '  use Ash.Policy.SimpleCheck', '', '  @impl true', '  def describe(_opts), do: "actor is Operator"', '',
        '  @impl true', '  def match?(%Shop.Ops.User{} = actor, context, _opts) do', '    actor = Ash.load!(actor, :operator?, authorize?: false, tenant: context.subject.tenant)',
        '    :operator in (actor.roles || []) and actor.operator?', '  end', '', '  def match?(_actor, _context, _opts), do: false', 'end', ''
    ].join('\n'));
    expect(write('lib/shop/ops/checks/viewer.ex', '')).toContain('    :viewer in (actor.roles || [])\n  end');
    expect(result.steps.some(({ step }) => step.kind === 'command' && step.run.includes('Shop.Ops.User') && step.run.join(' ').includes('roles:atom:array'))).toBe(true);
    expect(write('lib/shop/ops/user.ex', 'defmodule Shop.Ops.User do\n  use Ash.Resource\nend\n')).toContain('    calculate :active, :boolean, expr(not disabled)\n    calculate :operator?, :boolean, expr(active)\n');
    const order = write('lib/shop/ops/order.ex', 'defmodule Shop.Ops.Order do\n  use Ash.Resource,\n    domain: Shop.Ops\nend\n');
    expect(order).toContain('  use Ash.Resource,\n    domain: Shop.Ops,\n    authorizers: [Ash.Policy.Authorizer]\n');
    expect(order).toContain([
        '  policies do',
        '    policy action_type(:read) do', '      authorize_if Shop.Ops.Checks.Operator', '      authorize_if Shop.Ops.Checks.Viewer', '    end', '',
        '    policy action_type(:update) do', '      forbid_unless Shop.Ops.Checks.Operator', '      authorize_if expr(note != "")', '    end', '',
        '    policy action(:cancel) do', '      authorize_if Shop.Ops.Checks.Operator', '    end',
        '  end', ''
    ].join('\n'));
});

test('actors without is become resources or structs, and actor.is of an actor becomes a check', async () => {
    const result = await planFor({
        'desk.appling': `module desk {
            role Agent
            role Lead { actor.is(Agent) && actor.level > 2 }
            actor human Operator roles Agent, Lead {
                level: Int default 1
                team: Team
            }
            actor thirdparty Mailer roles Agent
            entity Team {
                name: String
                policy read { actor.is(Operator) || actor.is(Mailer) }
            }
        }`
    });
    const write = (file: string, text = '') => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    const commands = result.steps.flatMap(({ step }) => step.kind === 'command' ? [step.run.join(' ')] : []);
    expect(commands).toContain('mix ash.gen.resource Shop.Desk.Operator --domain Shop.Desk --default-actions read,create,update,destroy --uuid-primary-key id --attribute level:integer:required:public,roles:atom:array --extend postgres --timestamps --yes');
    expect(commands).toContain('mix ash.gen.resource Shop.Desk.Operator --relationship belongs_to:team:Shop.Desk.Team:required --yes');
    const operator = write('lib/shop/desk/operator.ex', 'defmodule Shop.Desk.Operator do\n  use Ash.Resource\n\n  attributes do\n    attribute :level, :integer do\n      allow_nil? false\n    end\n\n    attribute :roles, {:array, :atom} do\n      public? false\n    end\n  end\nend\n');
    expect(operator).toContain('    attribute :level, :integer do\n      default 1\n');
    expect(operator).toContain('    attribute :roles, {:array, :atom} do\n      default []\n      constraints items: [one_of: [:agent, :lead]]\n');
    expect(operator).toContain('    calculate :lead?, :boolean, expr(level > 2)\n');
    expect(write('lib/shop/desk/mailer.ex')).toBe('defmodule Shop.Desk.Mailer do\n  @moduledoc "The thirdparty actor Mailer. Pass %Shop.Desk.Mailer{} as the actor."\n  defstruct [roles: [:agent]]\nend\n');
    expect(write('lib/shop/desk/checks/lead.ex')).toContain([
        '  def match?(%Shop.Desk.Operator{} = actor, context, _opts) do',
        '    actor = Ash.load!(actor, :lead?, authorize?: false, tenant: context.subject.tenant)',
        '    :lead in (actor.roles || []) and Shop.Desk.Checks.Agent.match?(actor, context, []) and actor.lead?',
        '  end', '', '  def match?(_actor, _context, _opts), do: false'
    ].join('\n'));
    expect(write('lib/shop/desk/checks/agent.ex')).toContain('  def match?(%Shop.Desk.Mailer{} = actor, _context, _opts) do\n    :agent in (actor.roles || [])\n  end\n');
    expect(write('lib/shop/desk/checks/mailer.ex')).toContain('  def match?(%Shop.Desk.Mailer{}, _context, _opts), do: true\n');
    expect(write('lib/shop/desk/team.ex', 'defmodule Shop.Desk.Team do\n  use Ash.Resource\nend\n')).toContain('    policy action_type(:read) do\n      authorize_if Shop.Desk.Checks.Operator\n      authorize_if Shop.Desk.Checks.Mailer\n    end\n');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    for (const qn of ['desk.Operator', 'desk.Mailer', 'desk.Operator.team', 'desk.Operator.level', 'desk.Lead', 'desk.Agent']) expect(entries[qn].status).toBe('generated');
});

test('tenants partition resources, and policies compare records by id, read the tenant and guard fields', async () => {
    const result = await planFor({
        'org.appling': `module org {
            role Member
            actor human Person roles Member {
                company: Company
            }
            entity Company {
                name: String
            }
            tenant Workspace on Company
            entity Project {
                company: Company
                owner: Company?
                budget: Money
                policy read fields budget { actor.is(Member) && company == actor.company }
            }
            entity Task {
                project: Project
                note: String?
                policy { actor.is(Member) && project.company == tenant }
                policy read fields note { actor.is(Member) && project.company == tenant }
            }
            query Mine from Task {
                where { project.company == actor.company }
                policy { actor.is(Member) }
            }
        }`
    });
    const write = (file: string, text: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    const resource = (name: string) => `defmodule Shop.Org.${name} do\n  use Ash.Resource\nend\n`;
    expect(write('lib/shop/org/person.ex', resource('Person'))).toContain('  multitenancy do\n    strategy :attribute\n    attribute :company_id\n    global? true\n  end\n');
    const task = write('lib/shop/org/task.ex', resource('Task'));
    expect(task).not.toContain('multitenancy');
    expect(task).toContain('    policy always() do\n      forbid_unless Shop.Org.Checks.Member\n      authorize_if expr(project.company_id == ^tenant())\n    end\n');
    expect(task).toContain('    policy action(:mine) do\n      authorize_if Shop.Org.Checks.Member\n    end\n');
    expect(task).toContain('    read :mine do\n      filter expr(project.company_id == ^actor(:company_id))\n');
    expect(write('lib/shop/org/project.ex', resource('Project'))).toContain([
        '  field_policies do',
        '    field_policy :budget do', '      forbid_unless Shop.Org.Checks.Member', '      authorize_if expr(company_id == ^actor(:company_id))', '    end', '',
        '    field_policy :* do', '      authorize_if always()', '    end',
        '  end'
    ].join('\n'));
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['org.Workspace'].missing.map(m => m.what)).toEqual([
        'pick the tenant attribute of Project for Workspace',
        'partition Task by Workspace, which they reach only through relationships, for example with a tenant attribute set from the relationship'
    ]);
    // Field policies cannot follow relationships.
    expect(entries['org.Task.policy[read fields note]'].missing[0].what).toBe('add an Ash policy to org.Task for read: actor.is(Member) && project.company == tenant');
});

test('field policies name only fields on the resource, and calculations they name are public', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            role Manager
            actor human Staff roles Manager
            entity Order {
                discount: Int
                big: Bool = discount > 10
                total: Int = sum(lines.map(l, l.amount))
                lines: Line[]
                policy read fields discount, big, total { actor.is(Manager) }
            }
            value Line {
                amount: Int
            }
        }`
    });
    const write = (file: string, text: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    const order = write('lib/shop/shop/order.ex', 'defmodule Shop.Shop.Order do\n  use Ash.Resource\nend\n');
    // Ash rejects a field policy that names a private calculation or a field the resource does not have.
    expect(order).toContain('    calculate :big, :boolean, expr(discount > 10), public?: true\n');
    expect(order).toContain('    field_policy [:discount, :big] do\n      authorize_if Shop.Shop.Checks.Manager\n    end\n');
    expect(order).not.toContain(':total');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.Order.total'].missing[0].what).toBe('add the calculation total = sum(lines.map(l, l.amount)), public?: true, and add it to the field policy of shop.Order.policy[read fields discount,big,total]: actor.is(Manager)');
    // Checks match the actor resources' structs, so they are written once every resource exists.
    expect(result.steps.find(({ step }) => step.kind === 'template' && step.file === 'lib/shop/shop/checks/manager.ex')?.step).toMatchObject({ phase: 2 });
});

test('a query filter that does not translate reads nothing, so its JSON:API route compiles', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            entity Order {
                reference: String
            }
            query Odd from Order {
                where { ["x", "y"] [0] != reference }
            }
            projection OddView from Order {
                reference
            }
            interface rest Api {
                GET "/odd" -> Odd as OddView { reference }
            }
        }`
    });
    const write = (file: string, text: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    expect(write('lib/shop/shop/order.ex', 'defmodule Shop.Shop.Order do\n  use Ash.Resource\nend\n')).toContain('    read :odd do\n      filter expr(false)\n    end\n');
    expect(write('lib/shop/shop.ex', 'defmodule Shop.Shop do\n  use Ash.Domain\nend\n')).toContain('index :odd, route: "/odd"');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.Odd'].missing.map(m => m.what)).toEqual(['filter the read action odd by ["x", "y"] [0] != reference; it reads nothing until then']);
    // Without policies the project needs no SAT solver (the examples, with policies, install simple_sat).
    expect(result.steps[0].step.kind === 'command' && result.steps[0].step.run.join(' ')).not.toContain('simple_sat');
});

test('once the model has a policy, every resource denies what no policy covers, and jobs bypass the policies', async () => {
    const source = (policies: boolean) => ({
        'ops.appling': `module ops {
            role Clerk
            enum Status { open done }
            entity Tag { name: String }
            entity Ticket {
                status: Status default open
                note: String?
                ${policies ? `policy read { actor.is(Clerk) }
                policy update { actor.is(Clerk) && note.size() > 1 }
                policy read, update fields note { actor.is(Clerk) }` : ''}
            }
            action Close on Ticket { effect { set status = done } }
            job Sweep every "0 * * * *" run Close where { status == open }
            actor human Agent roles Clerk { level: Int }
        }`
    });
    const resource = (name: string) => `defmodule Shop.Ops.${name} do\n  use Ash.Resource,\n    domain: Shop.Ops\nend\n`;
    const run = async (policies: boolean) => {
        const result = await planFor(source(policies));
        const write = (name: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === `lib/shop/ops/${snake(name)}.ex` ? step.write(current) : current, resource(name));
        return { write, entries: Object.fromEntries(result.entries.map(e => [e.qn, e])) };
    };
    const snake = (name: string) => name.toLowerCase();
    const deny = '  policies do\n    policy always() do\n      forbid_if always()\n    end\n  end\n';

    const open = await run(false);
    for (const name of ['Tag', 'Ticket', 'Agent']) expect(open.write(name)).not.toContain('Ash.Policy.Authorizer');

    const { write, entries } = await run(true);
    // A resource that no policy covers keeps its default actions, all forbidden; so does an actor's own resource.
    for (const name of ['Tag', 'Agent']) {
        expect(write(name)).toContain('    domain: Shop.Ops,\n    authorizers: [Ash.Policy.Authorizer]\n');
        expect(write(name)).toContain(deny);
    }
    const ticket = write('Ticket');
    expect(ticket).toContain('authorizers: [Ash.Policy.Authorizer]');
    expect(ticket).not.toContain('policy always() do');
    // The bypass comes first, so the AshOban scheduler and worker run as the system.
    expect(ticket).toContain('  policies do\n    bypass AshOban.Checks.AshObanInteraction do\n      authorize_if always()\n    end\n\n    policy action_type(:read) do\n');
    // A condition that does not translate forbids until the task is done.
    expect(ticket).toContain('    policy action_type(:update) do\n      forbid_if always()\n    end\n');
    expect(entries['ops.Ticket.policy[update]'].missing.map(m => m.what)).toContain('add an Ash policy to ops.Ticket for update: actor.is(Clerk) && note.size() > 1');
    // Field policies guard reads; their writes are a task.
    expect(ticket).toContain('    field_policy :note do\n      authorize_if Shop.Ops.Checks.Clerk\n    end\n');
    expect(Object.values(entries).find(e => e.qn.startsWith('ops.Ticket.policy[') && e.qn.includes('fields'))!.missing.map(m => m.what)).toContain('guard writes of note on ops.Ticket for update, which Ash field policies do not cover: actor.is(Clerk)');
});

test('describe texts become the moduledoc and attribute descriptions, without a registry task', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            entity Item describe "Something to sell, #{not} interpolated" { code: String describe "Shelf code" }
            value Address describe """
                Where it ships.
                Second line.
            """ { street: String }
        }`
    });
    const template = (file: string) => result.steps.find(s => s.step.kind === 'template' && s.step.file === file)!.step;
    const item = template('lib/shop/shop/item.ex');
    const generated = 'defmodule Shop.Shop.Item do\n  attributes do\n    attribute :code, :string do\n      allow_nil? false\n    end\n  end\nend\n';
    expect(item.kind === 'template' && item.write(generated)).toBe([
        'defmodule Shop.Shop.Item do',
        '  @moduledoc "Something to sell, \\#{not} interpolated"',
        '',
        '  attributes do',
        '    attribute :code, :string do',
        '      description "Shelf code"',
        '      allow_nil? false',
        '    end',
        '  end',
        'end',
        ''
    ].join('\n'));
    const address = template('lib/shop/shop/address.ex');
    expect(address.kind === 'template' && address.write(undefined)).toContain('defmodule Shop.Shop.Address do\n  @moduledoc """\n  Where it ships.\n  Second line.\n  """\n\n  use Ash.Resource');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.Item'].missing.map(m => m.what)).toEqual([]);
});

test('annotations land in the generated code next to their registry task', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            enum Status holds "Mirrors the ERP states" { open done }
            entity Item holds "Synced from the ERP" { code: String  status: Status }
            action Close on Item { set status = done }
            query OpenItems from Item describe "Items still on sale" handles "Reads the ERP replica" { where { status == open } }
            interface rest Api serves "A CSV export" { GET "/items" -> OpenItems  PATCH "/items/{id}/close" -> Close }
            page Items route "/items" shows "Highlights old items" { list OpenItems as ItemView }
            projection ItemView from Item { code }
        }`
    });
    // Every template step of the file in plan order, starting from what the commands created.
    const write = (file: string, created?: string) => result.steps
        .flatMap(({ step }) => step.kind === 'template' && step.file === file ? [step] : [])
        .reduce<string | undefined>((text, step) => step.write(text), created);
    expect(write('lib/shop/shop/status.ex', 'defmodule Shop.Shop.Status do\n  use Ash.Type.Enum, values: [:open, :done]\nend\n'))
        .toBe('defmodule Shop.Shop.Status do\n  @moduledoc "Mirrors the ERP states"\n\n  use Ash.Type.Enum, values: [:open, :done]\nend\n');
    const item = write('lib/shop/shop/item.ex', 'defmodule Shop.Shop.Item do\n  actions do\n  end\nend\n');
    expect(item).toContain('  @moduledoc "Synced from the ERP"\n');
    expect(item).toContain('    read :open_items do\n      description "Items still on sale\\n\\nReads the ERP replica"\n');
    expect(write('lib/shop/shop.ex', 'defmodule Shop.Shop do\n  use Ash.Domain\nend\n'))
        .toContain('index :open_items, route: "/items", description: "A CSV export"\n        patch :close, route: "/items/:id/close", description: "A CSV export"\n');
    expect(write('lib/shop_web/live/shop/items_live.ex')).toContain('defmodule ShopWeb.Shop.ItemsLive do\n  @moduledoc "Highlights old items"\n\n  use ShopWeb, :live_view\n');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.OpenItems'].missing.map(m => m.what)).toContain('implement what OpenItems handles: Reads the ERP replica');
});

test('entity policies get Ash.can? tests for actors that their actor.is checks decide', async () => {
    const result = await planFor({
        'ops.appling': `module ops {
            role Operator
            role Auditor { actor.level > 1 }
            actor human Employee roles Operator, Auditor { level: Int }
            actor human Guest
            entity Company { name: String }
            tenant Org on Company
            entity Ticket {
                note: String?
                policy read { actor.is(Operator) || actor.is(Guest) }
                policy update { actor.is(Operator) && note != "" }
                policy create, delete { actor.is(Operator) }
                policy read fields note { actor.is(Operator) }
            }
            entity Report {
                policy { actor.is(Auditor) }
            }
            entity Invoice {
                company: Company
                policy read { actor.is(Operator) }
            }
        }`
    });
    const files = new Map<string, string>();
    for (const { step } of result.steps) if (step.kind === 'template' && step.file.endsWith('_test.exs')) files.set(step.file, step.write(files.get(step.file)));
    const ticket = files.get('test/shop/ops/ticket_test.exs')!;
    const can = (assertion: string, action: string) => `    ${assertion} Ash.can?({Shop.Ops.Ticket, :${action}}, actor, maybe_is: false)`;
    const employee = '    actor = %Shop.Ops.Employee{roles: [:operator, :auditor]}';
    const guest = '    actor = %Shop.Ops.Guest{roles: []}';
    // Ash allows every read and filters it, so Ash.can? without records cannot tell; read policies stay tasks.
    expect(ticket).toContain('  @tag skip: "registry task: ops.Ticket.policy[read]"\n  test "policy[read] allows permitted actors"\n');
    expect(ticket).toContain('  @tag skip: "registry task: ops.Ticket.policy[read]"\n  test "policy[read] denies other actors"\n');
    expect(ticket).not.toContain(':read}');
    expect(ticket).toContain(['  test "policy[create,delete] allows permitted actors" do', employee, can('assert', 'create'), can('assert', 'destroy'), '  end'].join('\n'));
    expect(ticket).toContain(['  test "policy[create,delete] denies other actors" do', guest, can('refute', 'create'), can('refute', 'destroy'), '  end'].join('\n'));
    // forbid_unless Operator keeps Guest out before the expr check; Employee reaches it, so that case stays a task.
    expect(ticket).toContain('  @tag skip: "registry task: ops.Ticket.policy[update]"\n  test "policy[update] allows permitted actors"\n');
    expect(ticket).toContain(['  test "policy[update] denies other actors" do', guest, can('refute', 'update'), '  end'].join('\n'));
    // Field policies, roles with a condition and resources partitioned by a tenant stay registry tasks.
    expect(ticket).toContain('  @tag skip: "registry task: ops.Ticket.policy[read fields note]"\n');
    expect(files.get('test/shop/ops/report_test.exs')).not.toContain('Ash.can?');
    expect(files.get('test/shop/ops/invoice_test.exs')).not.toContain('Ash.can?');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['ops.Ticket.policy[create,delete]'].missing).toEqual([]);
    expect(entries['ops.Ticket.policy[update]'].missing.map(m => m.what)).toContain('write the tests "policy[update]" in test/shop/ops/ticket_test.exs ("policy[update] allows permitted actors")');
});

test('query inputs become read action arguments, taken from the route and the page parameters', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            entity Customer { name: String }
            entity Order {
                customer: Customer
                placed: Date?
            }
            query OrdersOf from Order {
                input {
                    of: Customer
                    since: Date?
                }
                where { customer == of && (since == null || placed >= since) }
            }
            projection OrderView from Order { placed }
            interface rest Api { GET "/customers/{of}/orders" -> OrdersOf as OrderView }
            page Orders route "/orders" { list OrdersOf as OrderView }
        }`
    });
    const write = (file: string, text?: string) => result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    expect(write('lib/shop/shop/order.ex', 'defmodule Shop.Shop.Order do\n  use Ash.Resource\nend\n')).toContain([
        '    read :orders_of do',
        '      argument :of, :uuid, allow_nil?: false',
        '      argument :since, :date, allow_nil?: true',
        '      filter expr((customer_id == ^arg(:of)) and (is_nil(^arg(:since)) or (placed >= ^arg(:since))))',
        '    end'
    ].join('\n'));
    expect(write('lib/shop/shop.ex', 'defmodule Shop.Shop do\n  use Ash.Domain\nend\n')).toContain('index :orders_of, route: "/customers/:of/orders"');
    const live = write('lib/shop_web/live/shop/orders_live.ex')!;
    expect(live).toContain('  def mount(params, _session, socket) do\n    {:ok, socket |> assign(:page_title, "Orders") |> assign(:params, params) |> load()}');
    expect(live).toContain('|> assign(:list_1, Shop.Shop.orders_of!(Map.take(socket.assigns.params, ["of", "since"])))');
    expect(Object.fromEntries(result.entries.map(e => [e.qn, e]))['shop.OrdersOf'].missing).toEqual([]);
});

test('action inputs that name an entity take its id, and set on a relationship writes its id attribute', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            entity TaskList { name: String }
            entity Task {
                list: TaskList?
                title: String
                watched: TaskList[]
            }
            action MoveTask on Task {
                input {
                    to: TaskList?
                    owner: TaskList
                    others: TaskList[]
                }
                effect { set list = to }
            }
            action Detach on Task {
                effect { set list = null }
            }
            action Watch on Task {
                input { lists: TaskList[] }
                effect { set watched = lists }
            }
            scenario Moves {
                given {
                    inbox = create TaskList { name = "Inbox" }
                    done = create TaskList { name = "Done" }
                    task = create Task { list = inbox, title = "a" }
                }
                when MoveTask(task, done, inbox, [inbox, done])
                then { task.list == done }
            }
        }`
    });
    const scenarios = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === 'test/shop/shop/scenarios_test.exs' ? step.write(current) : current, undefined);
    const text = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === 'lib/shop/shop/task.ex' ? step.write(current) : current, 'defmodule Shop.Shop.Task do\n  use Ash.Resource\nend\n')!;
    expect(text).toContain([
        '      argument :to, :uuid, allow_nil?: true',
        '      argument :owner, :uuid, allow_nil?: false',
        '      argument :others, {:array, :uuid}, allow_nil?: false'
    ].join('\n'));
    expect(text).toContain('change atomic_update(:list_id, expr(^arg(:to)))');
    expect(text).toContain('change set_attribute(:list_id, nil)');
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.MoveTask'].missing).toEqual([]);
    expect(entries['shop.Detach'].missing).toEqual([]);
    // A list of records is a many to many relationship, which neither the field nor the set generates yet.
    expect(text).not.toContain(':watched');
    expect(entries['shop.Watch'].missing.map(m => m.what)).toEqual(['apply the effect effect[set watched] in Watch, for example with an Ash notifier or a change']);
    // A scenario passes the given rows' ids to the arguments.
    expect(scenarios).toContain('    Shop.Shop.move_task!(task, %{to: done.id, owner: inbox.id, others: [inbox.id, done.id]}, authorize?: false)\n    task = Ash.reload!(task, authorize?: false)\n    assert task.list_id == done.id\n');
    expect(entries['shop.Moves'].status).toBe('generated');
});

test('scenarios become ExUnit tests that seed the given rows, run the action as the actor and assert the outcome', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            role Clerk
            actor human Staff roles Clerk
            actor system Robot roles Clerk
            actor human Guest
            enum Status { open done }
            value Address { street: String zip: String? }
            entity Customer { name: String unique }
            tenant Org on Customer
            entity Item {
                code: String unique
                customer: Customer
                status: Status state default open
                price: Money
                count: Int
                note: Text?
                address: Address
                policy update { actor.is(Clerk) }
            }
            action Close on Item {
                input { reason: String? }
                requires { count > 0 } else Empty
                effect { set note = "closed" }
                errors Empty
            }
            machine Flow on Item.status {
                transition open -> done via Close
            }
            usecase Batch (item: Item) by Staff { step Close(item, "batch") }

            scenario Closes describe "A clerk closes an item" {
                given {
                    acme = create Customer { name = "Acme" }
                    item = create Item { code = "a", customer = acme, price = 2, count = 1 }
                    create Customer { name = "Other" }
                }
                as Clerk
                when Close(item, "done")
                then {
                    item.status == done
                    item.price >= 2
                    item.customer == acme
                    has(item.note) && item.count != 0
                }
            }
            scenario EmptyFails {
                given {
                    acme = create Customer { name = "Acme" }
                    item = create Item { code = "b", customer = acme, price = 2, count = 0 }
                }
                as Robot
                when Close(item)
                then fails Empty
            }
            scenario ClosedFails {
                given {
                    acme = create Customer { name = "Acme" }
                    item = create Item { code = "c", customer = acme, price = 2, count = 1, status = done }
                }
                when Close(item)
                then fails
            }
            scenario GuestRefused {
                given {
                    acme = create Customer { name = "Acme" }
                    item = create Item { code = "d", customer = acme, price = 2, count = 1 }
                }
                as Guest
                when Close(item)
                then refused
            }
            scenario Batched {
                given {
                    acme = create Customer { name = "Acme" }
                    item = create Item { code = "e", customer = acme, price = 2, count = 1 }
                }
                when Batch(item)
                then { item.status == done }
            }
        }`
    });
    const file = 'test/shop/shop/scenarios_test.exs';
    const text = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, undefined);
    expect(text).toMatchSnapshot();
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    for (const name of ['EmptyFails', 'ClosedFails', 'GuestRefused']) expect(entries[`shop.${name}`].status).toBe('generated');
    expect(entries['shop.Batched'].missing.map(m => m.what)).toEqual([`write the test "scenario Batched" in ${file}: the use case Batch is not generated yet (its own registry task)`]);
    // The scenarios replace the guessed tests of the action and of the transition it triggers.
    expect(entries['shop.Close'].missing).toEqual([]);
    expect(entries['shop.Flow.transition[open->done]'].steps).toEqual([]);
});

test('a layout becomes a function component that its LiveViews render around their content', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            entity Order { note: String }
            query Open from Order { }
            projection OrderView from Order { note }
            page Orders route "/orders" { list Open as OrderView }
            page Help route "/help" { }
            navigation Main { "Orders" icon "package" -> Orders }
            layout Shell for Orders {
                area top as banner
                area menu as navigation icons { navigation Main }
                area page as main grid 6
                place Orders { list span 4 }
                when narrow { area menu as drawer area page grid 1 }
            }
        }`
    });
    const write = (file: string) => result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, undefined);
    const shell = write('lib/shop_web/components/shell_layout.ex')!;
    expect(shell).toContain('defmodule ShopWeb.ShellLayout do\n  use ShopWeb, :html\n');
    expect(shell).toContain('      .shell { grid-template-areas: "header header" "sider main"; grid-template-columns: 3.5rem minmax(0, 1fr); grid-template-rows: auto 1fr; }');
    expect(shell).toContain('<nav class="shell-sider"><.link class="shell-link" navigate="/orders" title="Orders"><svg');
    expect(shell).toContain('        <Layouts.flash_group flash={@flash} />');
    const orders = write('lib/shop_web/live/shop/orders_live.ex')!;
    expect(orders).toContain('    <ShopWeb.ShellLayout.shell flash={@flash}>\n      <.header>Orders</.header>\n      <div class="span-4">\n      <.table');
    expect(orders).toContain('      </div>\n    </ShopWeb.ShellLayout.shell>');
    // a page without a layout keeps the application layout and the links of its module's navigation
    expect(write('lib/shop_web/live/shop/help_live.ex')).toContain('    <Layouts.app flash={@flash}>\n      <nav class="flex gap-4 mb-6">');
    expect(Object.fromEntries(result.entries.map(e => [e.qn, e]))['shop.Shell'].status).toBe('generated');
});

test('a scenario of several steps becomes one ExUnit test that runs its steps in order, each as the actor in effect', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            role Clerk
            actor human Staff roles Clerk
            actor human Guest
            enum Status { open done }
            entity Item {
                code: String unique
                status: Status state default open
                count: Int
                picture: File?
                policy update { actor.is(Clerk) }
            }
            action Close on Item {
                requires { count > 0 } else Empty
                errors Empty
            }
            action Fill on Item {
                input { amount: Int }
                effect { set count = amount }
            }
            action Picture on Item {
                input { image: File }
                effect { set picture = image }
            }
            machine Flow on Item.status {
                transition open -> done via Close
            }

            scenario CloseAfterFilling {
                given {
                    item = create Item { code = "a", count = 0 }
                }
                as Staff
                when Close(item)
                then fails Empty
                when Fill(item, 2)
                then { }
                when Picture(item, file("item.png"))
                then { item.picture == file("item.png") }
                as Guest
                when Close(item)
                then refused
                as Staff
                when Close(item)
                then { item.status == done }
            }
            scenario FillTwice {
                given {
                    item = create Item { code = "b", count = 0 }
                }
                when Fill(item, 1)
                then { }
                when Fill(item, 2)
                then { item.count + 1 == 3 }
            }
        }`
    });
    const file = 'test/shop/shop/scenarios_test.exs';
    const text = result.steps.reduce<string | undefined>((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, undefined);
    expect(text).toContain([
        '  test "scenario CloseAfterFilling" do',
        '    item = generate(item(code: "a", count: 0))',
        '    actor = generate(staff(roles: [:clerk]))',
        '    assert {:error, error} = Shop.Shop.close(item, actor: actor)',
        '    assert Exception.message(error) =~ "Empty"',
        '    Shop.Shop.fill!(item, %{amount: 2}, actor: actor)',
        // A row a passed call changed is read again before the next call, which Ash validates against it.
        '    item = Ash.reload!(item, authorize?: false)',
        '    Shop.Shop.picture!(item, %{image: "item.png"}, actor: actor)',
        '    item = Ash.reload!(item, authorize?: false)',
        '    assert item.picture == "item.png"',
        // A step that names an actor switches to it; the next ones keep it.
        '    actor = generate(guest(roles: []))',
        // A refused step only asks whether the actor may call the action.
        '    refute Shop.Shop.can_close?(actor, item)',
        '    actor = generate(staff(roles: [:clerk]))',
        '    Shop.Shop.close!(item, actor: actor)',
        '    item = Ash.reload!(item, authorize?: false)',
        '    assert item.status == :done',
        '  end'
    ].join('\n'));
    const entries = Object.fromEntries(result.entries.map(e => [e.qn, e]));
    expect(entries['shop.CloseAfterFilling'].missing).toEqual([]);
    // Why a test cannot be written names the step.
    expect(entries['shop.FillTwice'].missing.map(m => m.what)).toEqual([`write the test "scenario FillTwice" in ${file}: step 2: the check item.count + 1 == 3 does not translate`]);
});

test('a sensitive field becomes an attribute of the builtin encrypted type, keyed by a secret from the environment', async () => {
    const result = await planFor({ 'clinic.appling': `module clinic { role Doctor entity Patient { name: String ssn: String sensitive history: Text? sensitive policy { actor.is(Doctor) } policy read fields ssn, history { actor.is(Doctor) } } }` });
    const generated = 'defmodule Shop.Clinic.Patient do\n  attributes do\n    attribute :ssn, :string do\n      allow_nil? false\n      public? true\n    end\n  end\nend\n';
    const template = result.steps.find(s => s.step.kind === 'template' && s.step.file === 'lib/shop/clinic/patient.ex')!.step;
    expect(template.kind === 'template' && template.write(generated)).toContain([
        '    attribute :ssn, :encrypted do',
        '      constraints keys: {Shop.Keys, :encryption_keys, []}',
        '      sensitive? true',
        '      filterable? false',
        '      sortable? false',
        '      allow_nil? false'
    ].join('\n'));
    const written = (file: string) => result.steps.flatMap(s => s.step.kind === 'template' && s.step.file === file ? [s.step.write(undefined)] : []).join('\n');
    expect(written('lib/shop/keys.ex')).toContain('def encryption_keys, do: Application.fetch_env!(:shop, __MODULE__)[:encryption_keys]');
    expect(written('config/runtime.exs')).toContain('key: Base.decode64!(System.fetch_env!("FIELD_ENCRYPTION_KEY"))');
});

/** What the examples wrote before the LiveViews were grouped by module. */
const EARLIER = [
    'AGENTS.md', 'config/config.exs', 'lib/', 'lib/shop/crm/account.ex', 'lib/shop/crm/checks/clerk.ex', 'lib/shop/crm/employee.ex', 'lib/shop/crm/lead.ex',
    'lib/shop/sales.ex', 'lib/shop/sales/checks/customer.ex', 'lib/shop/sales/line.ex', 'lib/shop/sales/order.ex', 'lib/shop/sales/shopper.ex',
    'lib/shop_web/ash_json_api_router.ex', 'lib/shop_web/components/order_panel_layout.ex', 'lib/shop_web/components/shell_layout.ex',
    'lib/shop_web/live/lead_detail_live.ex', 'lib/shop_web/live/leads_live.ex', 'lib/shop_web/live/order_detail_live.ex', 'lib/shop_web/live/orders_live.ex',
    'lib/shop_web/router.ex', 'mix.exs', 'test/shop/crm/account_test.exs', 'test/shop/crm/lead_test.exs', 'test/shop/sales/order_test.exs', 'test/shop/sales/scenarios_test.exs'
];

test('LiveViews are grouped by module, and the flat structure keeps the paths of a project generated earlier', async () => {
    // The code interface and the test support are the same in both structures.
    const added = ['lib/shop/crm.ex', 'test/support/data_case.ex', 'test/support/generator.ex'];
    const written = async (options: Record<string, unknown>) => {
        const result = await planFor(examples(), options);
        const paths = [...new Set(result.steps.flatMap(({ step }) => step.kind === 'template' ? [step.file] : step.kind === 'command' ? step.creates ?? [] : []))].sort();
        const write = (file: string, text?: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
        return { paths, write, router: write('lib/shop_web/router.ex', 'defmodule ShopWeb.Router do\n  scope "/", ShopWeb do\n    get "/", PageController, :home\n  end\nend\n') };
    };
    const flat = await written({ structure: 'flat' });
    expect(flat.paths).toEqual([...EARLIER, ...added].sort());
    expect(flat.write('lib/shop_web/live/orders_live.ex')).toContain('defmodule ShopWeb.OrdersLive do\n');
    expect(flat.router).toContain('    live "/orders", OrdersLive\n');

    const grouped = await written({});
    expect(grouped.paths).toEqual([...EARLIER.map(path => path.replace(/live\/(lead|order)/, (_, name) => `live/${name === 'lead' ? 'crm' : 'sales'}/${name}`)), ...added].sort());
    expect(grouped.write('lib/shop_web/live/sales/orders_live.ex')).toContain('defmodule ShopWeb.Sales.OrdersLive do\n');
    expect(grouped.router).toContain('    live "/orders", Sales.OrdersLive\n');
    // The notes for coding agents name the folder of the structure.
    expect(flat.write('AGENTS.md')).toContain('- `lib/<app>_web/live/<page>_live.ex`: one LiveView per page');
    expect(grouped.write('AGENTS.md')).toContain('- `lib/<app>_web/live/<module>/<page>_live.ex`: one LiveView per page');
    // Only the module name differs between the two.
    expect(grouped.write('lib/shop_web/live/sales/orders_live.ex')).toBe(flat.write('lib/shop_web/live/orders_live.ex')!.replace('ShopWeb.OrdersLive', 'ShopWeb.Sales.OrdersLive'));

    // A page of a nested module lies as deep as its module.
    const nested = await planFor({ 'shop.appling': 'module shop { module admin { page Help route "/help" { } } }' });
    expect(nested.steps.flatMap(({ step }) => step.kind === 'template' && step.file.includes('/live/') ? [step.file, step.write(undefined).split('\n')[0]] : []))
        .toEqual(['lib/shop_web/live/shop/admin/help_live.ex', 'defmodule ShopWeb.Shop.Admin.HelpLive do']);
});

test('pages, and callers of every kind, call the functions of the domain, which its resources section defines', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            export Item, Invoice
            enum Status { open done }
            entity Item {
                code: String
                status: Status state default open
            }
            entity Invoice { number: String }
            action Close on Item { }
            action Drop on Item { effect { delete self } }
            action Archive on Item { }
            action CreateInvoice on Item { }
            event Expired { item: Item }
            machine Flow on Item.status {
                transition open -> done via Close
                transition open -> done on Expired
            }
            query Open from Item { input { code: String? } paginate 20 }
            projection ItemView from Item { code }
            page Items route "/items" { list Open as ItemView actions Close, Drop }
            page ItemDetail route "/items/{id}" { detail ItemView form Close }
        }`,
        'stock.appling': `module stock {
            action Archive on shop.Invoice { }
        }`
    });
    const write = (file: string, text?: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    // An action of an entity lands on the entity's domain, wherever it is declared; a name two resources of a domain
    // take, or the function of another resource's default action, gets the resource's name.
    expect(write('lib/shop/shop.ex', domain('Shop', ['Item', 'Invoice']))).toContain([
        '  resources do',
        '    resource Shop.Shop.Item do',
        '      define :close',
        '      define :drop',
        '      define :archive_item, action: :archive',
        '      define :create_invoice_item, action: :create_invoice',
        '      define :expired',
        '      define :open',
        '      define :get_item_by_id, action: :read, get_by: [:id]',
        '    end',
        '    resource Shop.Shop.Invoice do',
        '      define :archive_invoice, action: :archive',
        '    end',
        '  end', ''
    ].join('\n'));
    const items = write('lib/shop_web/live/shop/items_live.ex')!;
    expect(items).toContain('|> assign(:list_1, Shop.Shop.open!(Map.take(socket.assigns.params, ["code"]), page: [limit: 20]).results)');
    expect(items).toContain('    case Shop.Shop.close(Shop.Shop.get_item_by_id!(id)) do\n      {:ok, _} ->');
    // A destroy action answers without the record.
    expect(items).toContain('    case Shop.Shop.drop(Shop.Shop.get_item_by_id!(id)) do\n      :ok ->');
    const detail = write('lib/shop_web/live/shop/item_detail_live.ex')!;
    expect(detail).toContain('|> assign(:record_1, Shop.Shop.get_item_by_id!(socket.assigns.id))');
    expect(detail).toContain('|> assign(:form_2, AshPhoenix.Form.for_update(Shop.Shop.get_item_by_id!(socket.assigns.id), :close) |> to_form())');
    for (const live of [items, detail]) expect(live).not.toMatch(/Ash\.(get|read|update|destroy)/);
});

test('every resource gets a generator of test data, which the DataCase imports into the tests', async () => {
    const result = await planFor({
        'shop.appling': `module shop {
            enum Status { open done }
            value Address { street: String zip: String? }
            entity Customer { name: String unique }
            tenant Org on Customer
            entity Item {
                code: String unique
                number: Int unique
                customer: Customer
                status: Status default open
                kind: Status
                price: Money
                note: Text?
                tags: String[]
                address: Address
                picture: File
                total: Money = price * 2
            }
            entity Quote { title: String }
            actor human Staff { level: Int }
            actor system Robot
        }`,
        'crm.appling': 'module crm { entity Customer { name: String } }'
    });
    const write = (file: string, text?: string) => result.steps.reduce((current, { step }) => step.kind === 'template' && step.file === file ? step.write(current) : current, text);
    const generator = write('test/support/generator.ex')!;
    expect(generator).toContain('defmodule Shop.Generator do\n  @moduledoc "Test data: `generate(order(status: :placed))` seeds a row with sample values, changed by the given ones."\n\n  use Ash.Generator\n');
    // A sample for every required attribute Ash does not set: unique ones differ on every row, also beside other tests;
    // a relationship and a file are left to the test, and a partitioned row takes its tenant from its relationship.
    expect(generator).toContain([
        '  def item(opts \\\\ []) do',
        '    seed_generator(',
        '      %Shop.Shop.Item{',
        '        code: StreamData.repeatedly(fn -> "code-#{System.unique_integer([:positive])}" end),',
        '        number: StreamData.repeatedly(fn -> System.unique_integer([:positive]) end),',
        '        kind: :open,',
        '        price: Decimal.new("1"),',
        '        tags: [],',
        '        address: %{street: "street-1"}',
        '      },',
        '      overrides: opts,',
        '      tenant: opts[:customer_id]',
        '    )',
        '  end'
    ].join('\n'));
    // Resources of the same name carry their module, and a name Elixir or the test's imports take gets a suffix.
    expect(generator).toContain('  def shop_customer(opts \\\\ []) do\n');
    expect(generator).toContain('  def crm_customer(opts \\\\ []) do\n    seed_generator(\n      %Shop.Crm.Customer{\n        name: "name-1"\n      },\n      overrides: opts\n    )\n  end\n');
    expect(generator).toContain('  def quote_row(opts \\\\ []) do\n');
    // A human actor without `is` is a resource too, a system actor a struct.
    expect(generator).toContain('  def staff(opts \\\\ []) do\n    seed_generator(\n      %Shop.Shop.Staff{\n        level: 1\n      },\n');
    expect(generator).not.toContain('robot');
    // The generator names the resources' structs, so it is written once they all exist.
    expect(result.steps.filter(({ step }) => step.kind === 'template' && step.file.startsWith('test/support/')).every(({ step }) => step.kind === 'template' && step.phase === 2)).toBe(true);
    expect(write('test/support/data_case.ex', DATA_CASE)).toContain('      import Shop.DataCase\n      import Shop.Generator\n    end\n');
    // A model without resources has nothing to generate, so its DataCase stays as it is.
    const empty = await planFor({ 'shop.appling': 'module shop { enum Status { open done } }' });
    expect(empty.steps.some(({ step }) => step.kind === 'template' && step.file.startsWith('test/support/'))).toBe(false);
});
