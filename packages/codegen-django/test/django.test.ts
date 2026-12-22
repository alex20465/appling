import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import type { Model } from '@appling/lang';
import { plan } from '@appling/codegen';
import { buildGraph } from '@appling/model';
import { buildWorkspace, constructs, examples } from '../../lang/test/workspace.js';
import django from '../src/index.js';

/** Applies the template steps to the files `startproject` and `startapp` would create, without running commands. */
async function generate(sources: Record<string, string>, root?: string, options: Record<string, unknown> = {}) {
    const { documents, services } = await buildWorkspace(sources);
    const result = plan(buildGraph(documents.map(d => d.parseResult.value as Model), services), django, 'shop', options, root);
    const files = new Map<string, string>([
        ['config/settings.py', "INSTALLED_APPS = [\n    'django.contrib.admin',\n]\n\nMIDDLEWARE = [\n    'django.contrib.auth.middleware.AuthenticationMiddleware',\n]\n"],
        ['config/urls.py', "from django.contrib import admin\nfrom django.urls import path\n\nurlpatterns = [\n    path('admin/', admin.site.urls),\n]\n"]
    ]);
    for (const { step } of result.steps) {
        if (step.kind === 'command' && step.run.includes('startapp')) {
            const app = step.run.at(-1)!;
            files.set(`${app}/models.py`, 'from django.db import models\n\n# Create your models here.\n');
            files.set(`${app}/apps.py`, `from django.apps import AppConfig\n\n\nclass ${app[0].toUpperCase()}${app.slice(1)}Config(AppConfig):\n    name = '${app}'\n`);
        }
        if (step.kind === 'template') files.set(step.file, step.write(files.get(step.file)));
    }
    return { files: Object.fromEntries(files), entries: Object.fromEntries(result.entries.map(e => [e.qn, e])) };
}

/** The code of one kind of an app, such as `shop/actions`: the modules of its package in one text. */
function code(files: Record<string, string>, kind: string): string {
    return Object.keys(files).filter(f => f.startsWith(`${kind}/`) && !f.endsWith('__init__.py')).sort().map(f => files[f]).join('\n');
}

test('examples generate apps, enums, value types and models', async () => {
    const { files, entries } = await generate(examples());
    expect(files).toMatchSnapshot();
    expect(entries['sales.Order.invariant["total never negative"]'].missing[0].what).toBe('enforce the invariant "total never negative": total >= 0');
    expect(entries['sales.Order.total'].status).toBe('generated');
    expect(entries['sales.PlaceOrder'].status).toBe('generated');
    expect(entries['sales.PlaceOrder'].missing).toEqual([]);
    // Scenarios run PlaceOrder and Cancel: their tests replace the guessed transition and precondition tests.
    expect(entries['sales.OrderFlow.transition[draft->placed]'].status).toBe('generated');
    expect(code(files, 'sales/tests')).not.toContain('class PlaceOrderPreconditionsTest');
    expect(code(files, 'sales/tests')).not.toContain('class OrderFlowDraftToPlacedTest');
    expect(entries['sales.EmptyOrderIsRefused'].status).toBe('generated');
    expect(entries['sales.OrderFlow.transition[placed->paid]'].status).toBe('generated');
    expect(entries['sales.Checkout'].missing.map(m => m.what)).toEqual(['continue Checkout when PaymentReceived happens, or after 24h with the timeout call; the steps from here on are not generated']);
    expect(entries['sales.ExpireDrafts'].missing.map(m => m.what)).toEqual(['schedule "python manage.py expire_drafts" with cron "0 3 * * *"']);
});

test('each kind of an app is a package with one module per entity, imported by its __init__', async () => {
    const { files } = await generate(examples());
    const sales = Object.keys(files).filter(f => /^sales\/[^/]+(\/[^/]+)?\.py$/.test(f)).sort();
    expect(sales).toEqual([
        'sales/__init__.py', 'sales/actions/__init__.py', 'sales/actions/order.py', 'sales/actors.py', 'sales/api/__init__.py', 'sales/api/public_api.py',
        'sales/api_urls.py', 'sales/apps.py', 'sales/enums.py', 'sales/errors.py', 'sales/events.py', 'sales/externals.py', 'sales/groups.py', 'sales/handlers.py',
        'sales/helpers.py', 'sales/management/__init__.py', 'sales/messages.py', 'sales/migrations/__init__.py', 'sales/models/__init__.py', 'sales/models/order.py',
        'sales/models/user.py', 'sales/policies/__init__.py', 'sales/policies/order.py', 'sales/queries/__init__.py', 'sales/queries/order.py', 'sales/roles.py',
        'sales/serializers/__init__.py', 'sales/serializers/order.py', 'sales/tasks.py', 'sales/tests/__init__.py', 'sales/tests/factories.py',
        'sales/tests/test_cancel_order.py', 'sales/tests/test_checkout.py', 'sales/tests/test_clerk_cancels_draft.py', 'sales/tests/test_empty_order_is_refused.py',
        'sales/tests/test_only_own_orders.py', 'sales/tests/test_order.py', 'sales/urls.py', 'sales/usecases/__init__.py', 'sales/usecases/cancel_order.py',
        'sales/usecases/checkout.py', 'sales/values.py', 'sales/views/__init__.py', 'sales/views/order.py', 'sales/views/order_detail.py', 'sales/views/orders.py'
    ]);
    expect(files['sales/models/__init__.py']).toBe('from sales.models.order import Order\nfrom sales.models.user import User\n');
    expect(files['sales/actions/__init__.py']).toBe('from sales.actions.order import cancel, order_flow_on_payment_received, place_order\n');
    expect(files['sales/tests/__init__.py']).toBe('');
    expect(files['sales/apps.py']).toContain("from django.apps import AppConfig\n\n\nclass SalesConfig(AppConfig):\n    name = 'sales'\n");
    // The package's names are imported from the package, so a caller does not follow where the code lives.
    expect(files['sales/usecases/cancel_order.py']).toContain('from sales.actions import cancel');
    expect(files['sales/views/orders.py']).toContain('from sales.helpers import label, value');
    expect(files['sales/urls.py']).toContain('from sales import views');
    expect(files['sales/management/commands/expire_drafts.py']).toContain('from sales.tasks import expire_drafts');
});

test('the flat structure keeps one file per kind, at the paths of projects generated before', async () => {
    const { files } = await generate(examples(), undefined, { structure: 'flat' });
    expect(Object.keys(files).filter(f => /^sales\/[^/]+(\/[^/]+)?\.py$/.test(f)).sort()).toEqual([
        'sales/actions.py', 'sales/actors.py', 'sales/api.py', 'sales/api_urls.py', 'sales/apps.py', 'sales/enums.py', 'sales/errors.py', 'sales/events.py',
        'sales/externals.py', 'sales/factories.py', 'sales/groups.py', 'sales/handlers.py', 'sales/jobs.py', 'sales/management/__init__.py', 'sales/messages.py',
        'sales/models.py', 'sales/pages.py', 'sales/policies.py', 'sales/queries.py', 'sales/roles.py', 'sales/serializers.py', 'sales/tests.py', 'sales/urls.py',
        'sales/usecases.py', 'sales/values.py'
    ]);
    expect(files['sales/urls.py']).toContain('from sales import pages');
    expect(files['sales/management/commands/expire_drafts.py']).toContain('from sales.jobs import expire_drafts');
});

test('invariants over stored fields become check constraints, defaults and derived fields become Python', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            enum Status { open done }
            entity Item {
                code: String
                status: Status default open
                quantity: Int default 1
                due: DateTime default now
                tags: String[]
                note: Text?
                big: Bool = quantity > 10 && code.startsWith("B")
                labels: Int = tags.filter(t, t.size() > 2).size()
                invariant "positive" { quantity > 0 && status in [open, done] }
                invariant "noted when done" { status != done || has(note) }
                invariant "not derived" { big || quantity < 5 }
            }
        }`
    });
    expect(code(files, 'shop/models')).toContain([
        '    code = models.CharField(max_length=255)',
        '    status = models.CharField(max_length=32, choices=Status.choices, default=Status.OPEN)',
        '    quantity = models.IntegerField(default=1)',
        '    due = models.DateTimeField(default=timezone.now)',
        '    tags = models.JSONField(encoder=DjangoJSONEncoder, default=list)',
        '    note = models.TextField(null=True, blank=True)',
        '',
        '    @property',
        '    def big(self):',
        '        return (self.quantity > 10) and self.code.startswith("B")',
        '',
        '    @property',
        '    def labels(self):',
        '        return len([t for t in self.tags if len(t) > 2])',
        '',
        '    class Meta:',
        '        constraints = [',
        '            models.CheckConstraint(condition=(models.Q(quantity__gt=0)) & (models.Q(status__in=["open", "done"])), name="shop_item_positive"),',
        '            models.CheckConstraint(condition=(~models.Q(status="done")) | (models.Q(note__isnull=False)), name="shop_item_noted_when_done"),',
        '        ]'
    ].join('\n'));
    expect(entries['shop.Item.invariant["not derived"]'].missing.map(m => m.what)).toEqual([
        'enforce the invariant "not derived": big || quantity < 5',
        'write the test bodies of ItemNotDerivedTest in shop/tests/test_item.py'
    ]);
    // An enforced invariant gets active tests: the factory row is stored, a proven violation raises.
    expect(entries['shop.Item.invariant["positive"]'].missing).toEqual([]);
    expect(entries['shop.Item.invariant["noted when done"]'].missing).toEqual([]);
    const tests = code(files, 'shop/tests');
    expect(tests).toContain('from django.db import IntegrityError, transaction');
    expect(tests).toContain([
        '    def test_holds_for_valid_rows(self):',
        '        item = make_item()',
        '        self.assertTrue(Item.objects.filter(pk=item.pk).exists())',
        '',
        '    def test_rejects_violations(self):',
        '        with self.assertRaises(IntegrityError), transaction.atomic():',
        '            make_item(quantity=-1)'
    ].join('\n'));
    // A field only tested by has() may stay null: SQL treats IS NOT NULL as false, not unknown.
    expect(tests).toContain('            make_item(status=Status.DONE)');
    expect(files['shop/tests/factories.py']).toContain('def make_item(**fields):');
});

test('an invariant without a proven violation keeps its rejects case as a task', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Item {
                quantity: Int default 1
                invariant "any" { quantity < 10 || quantity >= 10 }
            }
        }`
    });
    expect(code(files, 'shop/tests')).toContain('self.assertTrue(Item.objects.filter(pk=item.pk).exists())');
    expect(entries['shop.Item.invariant["any"]'].missing.map(m => m.what))
        .toEqual(['write the test bodies of ItemAnyTest in shop/tests/test_item.py (test_rejects_violations)']);
});

test('an invariant the sample row cannot be proven to meet keeps both cases as a task', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Item {
                label: String
                invariant "named" { label != "" }
            }
        }`
    });
    expect(code(files, 'shop/tests')).not.toContain('make_item');
    expect(entries['shop.Item.invariant["named"]'].missing.map(m => m.what))
        .toEqual(['write the test bodies of ItemNamedTest in shop/tests/test_item.py']);
});

test('roles become django-rules predicates, and the entity actors are bound to becomes the user model', async () => {
    const { files, entries } = await generate({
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
            }
            action Cancel on Order {
                requires { actor.is(Operator) }
            }
        }`
    });
    expect(files['ops/roles.py']).toBe([
        'import rules', '', '', '@rules.predicate', 'def is_operator(user):', '    return user is not None and getattr(user, "active", None)',
        '', '', '@rules.predicate', 'def is_viewer(user):', '    return user is not None and user.groups.filter(name__in=["Viewer", "Employee"]).exists()', ''
    ].join('\n'));
    expect(code(files, 'ops/models')).toContain('from django.contrib.auth.models import AbstractUser');
    expect(code(files, 'ops/models')).toContain('class User(AbstractUser):');
    expect(files['config/settings.py']).toContain('AUTH_USER_MODEL = "ops.User"');
    expect(code(files, 'ops/actions')).toContain('from ops.roles import is_operator');
    expect(code(files, 'ops/actions')).toContain('is_operator(actor)');
    // the condition alone decides Operator, carried only by an actor bound to the user model: no group of its own
    expect(files['ops/groups.py']).toContain('GROUPS = [\n    "Viewer",\n    "Employee",\n]');
    expect(files['ops/apps.py']).toContain('    def ready(self):\n        from . import groups  # noqa: F401\n');
    expect(entries['ops.Operator'].status).toBe('generated');
    expect(entries['ops.Employee'].status).toBe('generated');
});

const ACCESS = `module shop {
    role Clerk
    role Customer
    actor human Shopper roles Customer {
        account: Account
        nickname: String
    }
    actor human Employee roles Clerk
    tenant Company on Account
    entity Account {
        name: String unique
        policy read { actor.is(Clerk) || (actor.is(Customer) && actor.account == this) }
    }
    enum Status { draft placed }
    entity Order {
        account: Account
        status: Status default draft
        total: Money
        policy read { actor.is(Clerk) || (actor.is(Customer) && account == actor.account) }
        policy create, update, delete { actor.is(Clerk) && account == tenant }
        policy read fields total { actor.is(Clerk) || (actor.is(Customer) && status != draft) }
    }
    entity Note {
        text: String
    }
    action Place on Order {
        policy { actor.is(Customer) && account == actor.account }
    }
    action Jot {
        input { text: String }
        effect { create Note { text = text } }
    }
    query Mine from Order {
        where { status == placed }
        policy { actor.is(Customer) && account == actor.account }
    }
    projection OrderView from Order {
        status
        total
    }
    usecase Close (order: Order) by Employee {
        step Place(order)
    }
}`;

test('actors, tenants and policies are generated and enforced', async () => {
    const { files, entries } = await generate({ 'shop.appling': ACCESS });
    expect(code(files, 'shop/models')).toContain([
        'class User(AbstractUser):',
        '    account = models.ForeignKey("shop.Account", on_delete=models.PROTECT, null=True, blank=True)',
        '    nickname = models.CharField(max_length=255, null=True, blank=True)'
    ].join('\n'));
    expect(files['config/settings.py']).toContain('AUTH_USER_MODEL = "shop.User"');
    expect(files['shop/actors.py']).toContain('def is_shopper(user):\n    return user is not None and user.groups.filter(name="Shopper").exists()');
    expect(files['shop/roles.py']).toContain('user.groups.filter(name__in=["Customer", "Shopper"]).exists()');
    expect(files['shop/tenants.py']).toContain('token = _company.set(getattr(request.user, "account", None))');
    expect(files['config/settings.py']).toContain("MIDDLEWARE = [\n    'django.contrib.auth.middleware.AuthenticationMiddleware',\n    \"shop.tenants.CompanyMiddleware\",\n]");
    expect(code(files, 'shop/policies')).toContain([
        'def can_update_order(actor, order) -> bool:',
        '    return is_clerk(actor) and (order.account == current_company())'
    ].join('\n'));
    expect(code(files, 'shop/policies')).toContain('def can_read_order_total(actor, order) -> bool:\n    return can_read_order(actor, order) and (is_clerk(actor) or (is_customer(actor) and (order.status != Status.DRAFT)))');
    expect(code(files, 'shop/policies')).toContain('return rows.filter(((models.Q(pk__isnull=False) if is_clerk(actor) else models.Q(pk__in=[]))) | (((models.Q(pk__isnull=False) if is_customer(actor) else models.Q(pk__in=[]))) & (models.Q(pk=getattr(getattr(actor, "account", None), "pk", None)))))');
    expect(code(files, 'shop/policies')).toContain('def can_read_note(actor, note) -> bool:\n    return False  # no policy grants read');
    expect(code(files, 'shop/actions')).toContain([
        'def place(order: Order, *, actor=None) -> None:',
        '    if actor is not None and not (can_update_order(actor, order) and (is_customer(actor) and (order.account == getattr(actor, "account", None)))):',
        '        raise PermissionDenied("Place")'
    ].join('\n'));
    expect(code(files, 'shop/actions')).toContain([
        '    created = Note(text=text)',
        '    if actor is not None and not can_create_note(actor, created):',
        '        raise PermissionDenied("Jot")',
        '    created.save()'
    ].join('\n'));
    expect(code(files, 'shop/queries')).toContain([
        'def mine(actor=None):',
        '    rows = Order.objects.filter(models.Q(status="placed"))',
        '    if actor is None:',
        '        return rows',
        '    rows = readable_order_rows(actor, rows)',
        '    rows = rows.filter(((models.Q(pk__isnull=False) if is_customer(actor) else models.Q(pk__in=[]))) & (models.Q(account=getattr(actor, "account", None))))',
        '    return rows'
    ].join('\n'));
    expect(code(files, 'shop/serializers')).toContain('        if "total" in data and not can_read_order_total(actor, instance):\n            data["total"] = None');
    expect(code(files, 'shop/usecases')).toContain('    if actor is not None and not is_employee(actor):\n        raise PermissionDenied("Close")\n    place(order, actor=actor)');
    for (const qn of ['shop.Shopper', 'shop.Shopper.account', 'shop.Employee', 'shop.Company', 'shop.Clerk']) expect(entries[qn].status, qn).toBe('generated');
    for (const policy of Object.values(entries).filter(e => e.kind === 'Policy')) {
        expect(policy.missing.map(m => m.what), policy.qn).toEqual([expect.stringMatching(/^write the test bodies of /)]);
    }
});

test('an entity policy over actor kinds gets active tests for an allowed and a denied actor', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            role Clerk
            actor human Employee roles Clerk
            actor human Guest
            entity Order {
                total: Money
                policy read { actor.is(Clerk) }
                policy update, delete { actor.is(Employee) && total > 0 }
                policy create { actor.is(Clerk) && total < 0 }
            }
        }`
    });
    const tests = code(files, 'shop/tests');
    expect(tests).toContain('from django.contrib.auth import get_user_model');
    expect(tests).toContain('from django.contrib.auth.models import Group');
    expect(tests).toContain('from shop.policies import can_create_order, can_delete_order, can_read_order, can_update_order');
    expect(tests).toContain([
        'class OrderReadPolicyTest(TestCase):',
        '    """shop.Order.policy[read]: actor.is(Clerk)"""',
        '',
        '    def test_allows_permitted_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Employee")[0])',
        '        order = make_order()',
        '        self.assertTrue(can_read_order(user, order))',
        '',
        '    def test_denies_other_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Guest")[0])',
        '        order = make_order()',
        '        self.assertFalse(can_read_order(user, order))'
    ].join('\n'));
    expect(tests).toContain('        self.assertTrue(can_update_order(user, order))\n        self.assertTrue(can_delete_order(user, order))');
    const policies = Object.values(entries).filter(e => e.kind === 'Policy');
    expect(policies.map(p => p.missing.map(m => m.what))).toEqual([
        [],
        [],
        ['write the test bodies of OrderCreatePolicyTest in shop/tests/test_order.py (test_allows_permitted_actors)']
    ]);
});

test('action and query policies over actor kinds get active tests', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            role Clerk
            actor human Employee roles Clerk
            actor human Guest
            entity Order {
                total: Money
                note: String?
                policy read { actor.is(Clerk) }
                policy update { actor.is(Employee) }
            }
            action Touch on Order {
                effect { set note = "seen" }
                policy { actor.is(Clerk) }
            }
            action Jot on Order {
                effect { create Order { total = total } }
                policy { actor.is(Employee) }
            }
            query All from Order {
                policy { actor.is(Employee) }
            }
            query Unseen from Order {
                where { note != null }
                policy { actor.is(Clerk) }
            }
        }`
    });
    const tests = code(files, 'shop/tests');
    expect(tests).toContain('from django.core.exceptions import PermissionDenied');
    expect(tests).toContain('from shop.queries import all, unseen');
    expect(tests).toContain([
        'class TouchAnyPolicyTest(TestCase):',
        '    """shop.Touch.policy[]: actor.is(Clerk)"""',
        '',
        '    def test_allows_permitted_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Employee")[0])',
        '        order = make_order()',
        '        touch(order, actor=user)',
        '',
        '    def test_denies_other_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Guest")[0])',
        '        order = make_order()',
        '        with self.assertRaises(PermissionDenied):',
        '            touch(order, actor=user)'
    ].join('\n'));
    expect(tests).toContain([
        '    def test_allows_permitted_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Employee")[0])',
        '        order = make_order()',
        '        self.assertIn(order, list(all(actor=user)))',
        '',
        '    def test_denies_other_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Guest")[0])',
        '        order = make_order()',
        '        self.assertNotIn(order, list(all(actor=user)))'
    ].join('\n'));
    const missing = (owner: string) => Object.values(entries).filter(e => e.kind === 'Policy' && e.qn.startsWith(`shop.${owner}.`)).flatMap(e => e.missing.map(m => m.what));
    expect(missing('Touch')).toEqual([]);
    expect(missing('All')).toEqual([]);
    expect(missing('Jot')).toEqual([expect.stringMatching(/\(test_allows_permitted_actors\)$/)]);
    expect(missing('Unseen')).toEqual([expect.stringMatching(/\(test_allows_permitted_actors\)$/)]);
});

test('a use case policy over actor kinds gets an active denied test', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            role Clerk
            actor human Employee roles Clerk
            actor human Guest
            entity Order {
                total: Money
            }
            external Payments {
                op Refund (amount: Money)
            }
            usecase Settle (order: Order, note: String) by Clerk {
                step Payments.Refund(order.total)
            }
            usecase Audit (order: Order) by Employee {
                policy { actor.account == order }
            }
        }`
    });
    const tests = code(files, 'shop/tests');
    expect(files['shop/tests/test_settle.py']).toContain('from shop.usecases import settle');
    expect(files['shop/tests/test_audit.py']).toContain('from shop.usecases import audit');
    expect(tests).toContain([
        'class SettleAnyPolicyTest(TestCase):',
        '    """shop.Settle.policy[by]: actor.is(Clerk)"""',
        '',
        '    def test_allows_permitted_actors(self):',
        '        self.skipTest("registry task: shop.Settle.policy[by]")',
        '',
        '    def test_denies_other_actors(self):',
        '        user = get_user_model().objects.create(username="tester")',
        '        user.groups.add(Group.objects.get_or_create(name="Guest")[0])',
        '        with self.assertRaises(PermissionDenied):',
        '            settle(order=make_order(), note="note", actor=user, payments=None)'
    ].join('\n'));
    const missing = (owner: string) => Object.values(entries).filter(e => e.kind === 'Policy' && e.qn.startsWith(`shop.${owner}.`)).flatMap(e => e.missing.map(m => m.what));
    expect(missing('Settle')).toEqual([expect.stringMatching(/\(test_allows_permitted_actors\)$/)]);
    expect(missing('Audit')).toContain('write the test bodies of AuditAnyPolicyTest in shop/tests/test_audit.py');
});

test('a visitor beside signed in users is anyone, a role over a bound actor is its condition, and pages type their inputs', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            value Rule {
                interval: Int
            }
            entity User {
                email: String
                blocked: Bool default false
            }
            role Member { actor.blocked == false }
            actor human Account is User roles Member
            actor human Visitor
            entity Board {
                owner: User
                title: String
            }
            entity Card {
                board: Board
                title: String
                starred: Bool default false
                due: DateTime?
                repeat: Rule?
            }
            action LogIn does "Checks the password" {
                input {
                    email: String
                    password: String
                }
                errors Refused
                policy { actor.is(Visitor) }
            }
            action Unstar on Card {
                requires { starred } else NotStarred
                effect { set starred = false }
                errors NotStarred
                policy { actor.is(Member) }
            }
            action Plan on Card {
                input {
                    due: DateTime
                    rule: Rule
                    onto: Board
                    sticky: Bool
                }
                requires { starred } else NotStarred
                effect { set due = due }
                errors NotStarred
                policy { actor.is(Member) }
            }
            query Mine from Card {
                where { board.owner == actor && starred }
                policy { actor.is(Member) }
            }
            query OnBoard from Card {
                input {
                    of: Board
                }
                where { board == of }
                policy { actor.is(Member) }
            }
            projection CardRow from Card {
                title
            }
            page BoardPage route "/boards/{id}" {
                list OnBoard as CardRow
                form Plan
            }
            page Admin route "/admin" {
                list Mine as CardRow
            }
        }`
    });
    // false stays False in defaults and effects; an optional value is null
    expect(code(files, 'shop/models')).toContain('blocked = models.BooleanField(default=False)');
    expect(code(files, 'shop/models')).toContain('repeat = models.JSONField(encoder=DjangoJSONEncoder, null=True, blank=True)\n');
    expect(code(files, 'shop/actions')).toContain('card.starred = False');
    expect(files['shop/actors.py']).toContain('def is_visitor(user):\n    return True');
    expect(files['shop/groups.py']).not.toContain('"Visitor"');
    expect(files['shop/roles.py']).toContain('def is_member(user):\n    return user is not None and (getattr(user, "blocked", None) == False)');
    // the action that names an error two actions declare imports one class
    expect(files['shop/errors.py'].match(/class NotStarred\(/g)).toHaveLength(1);
    expect(code(files, 'shop/queries')).toContain('Card.objects.filter((models.Q(board__owner=getattr(actor, "pk", None))) & (models.Q(starred=True)))');
    expect(code(files, 'shop/views')).toContain('def board_page(request, id):');
    expect(code(files, 'shop/views')).toContain('params.update({"of": id})');
    expect(code(files, 'shop/views')).toContain('{"name": "due", "label": "Due", "widget": "datetime-local"}');
    expect(code(files, 'shop/views')).toContain('{"name": "onto", "label": "Onto", "widget": "select", "choices": [(row.pk, str(row)) for row in Board.objects.all()]}');
    expect(code(files, 'shop/views')).toContain('plan(card, due=posted(request, "due", "datetime"), rule=posted(request, "rule", "json"), onto=posted(request, "onto", "record", Board), sticky=posted(request, "sticky", "bool"), actor=request.user)');
    expect(files['config/urls.py']).toContain("path('django-admin/', admin.site.urls)");
    // what LogIn does is left to the code, so a call with made up credentials proves nothing
    expect(code(files, 'shop/tests')).toContain('    def test_allows_permitted_actors(self):\n        self.skipTest("registry task: shop.LogIn.policy[]")');
});

test('a model without policies keeps open queries and actions', async () => {
    const { files } = await generate({ 'shop.appling': 'module shop {\n role Clerk\n entity Order {\n note: String?\n }\n action Touch on Order {\n effect { set note = "seen" }\n }\n query All from Order {\n }\n}' });
    expect(code(files, 'shop/policies')).toBe('');
    expect(code(files, 'shop/queries')).toContain('def all():\n    return Order.objects.all()');
    expect(code(files, 'shop/actions')).not.toContain('PermissionDenied');
});

test('describe and does texts become docstrings and help texts, and each does a registry task', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Account describe """
                Someone who buys.
                  Pays by "card".
            """ {
                email: String describe "Login address"
            }
            action Close on Account does "Closes the @Account" { }
            external Clerk { op Ban (id: String) describe "Bans the user" }
        }`
    });
    expect(code(files, 'shop/models')).toContain('class Account(models.Model):\n    """Someone who buys.\n      Pays by "card".\n    """\n    email = models.CharField(max_length=255, help_text="Login address")');
    expect(code(files, 'shop/actions')).toContain('def close(account: Account, *, actor=None) -> None:\n    """Closes the @Account"""\n    pass');
    expect(files['shop/externals.py']).toContain('    def ban(self, id: str) -> None:\n        """Bans the user"""\n        ...');
    expect(entries['shop.Account'].missing.map(m => m.what)).toEqual([]);
    expect(entries['shop.Account.email'].status).toBe('generated');
    expect(entries['shop.Close'].missing.map(m => m.what)).toContain('implement what Close does: Closes the @Account');
});

test('the annotation of each level lands in the generated code and adds one registry task', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Order holds "Mirrors the ERP order" { note: String }
            query Open from Order handles "Reads the ERP replica" { }
            projection OrderView from Order { note }
            interface rest Api serves "Also a CSV export" { GET "/orders" -> Open as OrderView }
            page Orders route "/orders" shows "Highlights old orders" { list Open as OrderView }
            navigation Main shows "Pinned to the top" { "Orders" -> Orders }
            messages en shows "Reviewed by the shop team" { OrderView.note = "Note" }
        }`
    });
    expect(code(files, 'shop/models')).toContain('class Order(models.Model):\n    """Mirrors the ERP order"""');
    expect(code(files, 'shop/queries')).toContain('    """Reads the ERP replica"""');
    expect(code(files, 'shop/api')).toContain('# Also a CSV export\nclass ApiOpen(');
    expect(code(files, 'shop/views')).toContain('def orders(request):\n    """Highlights old orders"""');
    expect(files['shop/templates/shop/base.html']).toContain('{# Pinned to the top #}');
    expect(files['shop/messages.py']).toContain('# Reviewed by the shop team\nLABELS["en"]');
    for (const [qn, keyword, text] of [['shop.Order', 'holds', 'Mirrors the ERP order'], ['shop.Open', 'handles', 'Reads the ERP replica'],
        ['shop.Api', 'serves', 'Also a CSV export'], ['shop.Orders', 'shows', 'Highlights old orders']]) {
        expect(entries[qn].missing.filter(m => m.leftToCode).map(m => m.what)).toEqual([`implement what ${qn.split('.').pop()} ${keyword}: ${text}`]);
    }
});

test('transition and precondition tests get bodies where the simulator proves the fixture, and stay tasks elsewhere', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            enum Status { open held closed }
            entity Customer {
                name: String unique
            }
            entity Ticket {
                customer: Customer
                status: Status state default open
                priority: Int
                due: Duration
                closed_at: DateTime?
                note: String?
                invariant "priority positive" { priority > 0 }
            }
            entity Scan {
                image: File
                status: Status state default open
            }
            error TooLow
            action Close on Ticket {
                requires { priority > 5 } else TooLow
                effect { set closed_at = now }
                errors TooLow
            }
            action Hold on Ticket {
                input { reason: String }
            }
            action Archive on Scan
            machine TicketFlow on Ticket.status {
                transition open, held -> closed via Close
                transition open -> held via Hold when { has(note) }
            }
            machine ScanFlow on Scan.status {
                transition open -> closed via Archive
            }
        }`
    });
    expect(files['shop/tests/factories.py']).toContain([
        'def make_ticket(**fields):',
        '    """A Ticket with a value for every required field; the fields given replace them."""',
        '    values = {"customer": make_customer(), "priority": 1, "due": timedelta(hours=1)}'
    ].join('\n'));
    expect(files['shop/tests/factories.py']).toContain('    values = {"name": f"name-{next(_sequence)}"}');
    expect(files['shop/tests/factories.py']).not.toContain('make_scan');
    // The fixture's priority 1 fails Close's precondition: that case runs, the transitions of Close cannot.
    expect(code(files, 'shop/tests')).toContain([
        '    def test_precondition_1_is_enforced(self):',
        '        ticket = make_ticket()',
        '        with self.assertRaises(TooLow):',
        '            close(ticket)'
    ].join('\n'));
    expect(entries['shop.Close'].missing.map(m => m.what)).toEqual([]);
    expect(entries['shop.TicketFlow.transition[open,held->closed]'].missing.map(m => m.what)).toEqual(['write the test bodies of TicketFlowOpenHeldToClosedTest in shop/tests/test_ticket.py']);
    // Hold's guard needs a note the fixture lacks; refusing the other states needs none.
    expect(code(files, 'shop/tests')).toContain([
        '    def test_refuses_other_states(self):',
        '        for state in (Status.HELD, Status.CLOSED):',
        '            with self.subTest(state=state):',
        '                ticket = make_ticket(status=state)',
        '                with self.assertRaises(InvalidTransition):',
        '                    hold(ticket, reason="reason")'
    ].join('\n'));
    expect(entries['shop.TicketFlow.transition[open->held]'].missing.map(m => m.what)).toEqual(['write the test bodies of TicketFlowOpenToHeldTest in shop/tests/test_ticket.py (test_moves_from_allowed_states)']);
    // A required file has no sample, so Scan has no factory.
    expect(entries['shop.ScanFlow.transition[open->closed]'].missing.map(m => m.what)).toEqual(['write the test bodies of ScanFlowOpenToClosedTest in shop/tests/test_scan.py']);
});

const QUERY_INPUTS = `module shop {
    enum Status { open done }
    entity Customer { name: String }
    entity Order {
        customer: Customer
        status: Status
        placed: Date?
    }
    query OrdersOf from Order {
        input {
            since: Date?
            of: Customer
            states: Status[]?
        }
        where { customer == of && (since == null || placed >= since) }
    }
    projection OrderView from Order { status }
    actor human Staff
    usecase Show (c: Customer) by Staff { step OrdersOf(null, c) }
    interface rest Api { GET "/customers/{of}/orders" -> OrdersOf as OrderView }
    page Orders route "/orders" { list OrdersOf as OrderView }
}`;

test('query inputs become parameters, read from the path and the query string by a serializer', async () => {
    const { files, entries } = await generate({ 'shop.appling': QUERY_INPUTS });
    expect(entries['shop.OrdersOf'].missing).toEqual([]);
    // Required inputs come first so optional ones can default to None; the null case decides before the lookup is built.
    expect(code(files, 'shop/queries')).toContain([
        'def orders_of(of: Customer, since: date | None = None, states: list[Status] | None = None, actor=None):',
        '    rows = Order.objects.filter((models.Q(customer=of)) & (models.Q(pk__isnull=False) if since is None else models.Q(placed__gte=since)))'
    ].join('\n'));
    expect(code(files, 'shop/serializers')).toContain([
        'class OrdersOfInput(serializers.Serializer):',
        '    """The inputs of OrdersOf, read from URL parameters."""',
        '    since = serializers.DateField(required=False, allow_null=True)',
        '    of = serializers.PrimaryKeyRelatedField(queryset=Customer.objects.all())',
        '    states = serializers.ListField(child=serializers.ChoiceField(choices=Status.choices), required=False, allow_null=True)'
    ].join('\n'));
    expect(code(files, 'shop/api')).toContain([
        '    def get_queryset(self):',
        '        params = self.request.query_params.copy()',
        '        params.update(self.kwargs)',
        '        inputs = OrdersOfInput(data=params)',
        '        inputs.is_valid(raise_exception=True)',
        '        return orders_of(**inputs.validated_data, actor=self.request.user)'
    ].join('\n'));
    expect(files['shop/api_urls.py']).toContain('path("customers/<str:of>/orders", api.ApiOrdersOf.as_view())');
    // Calls pass every input by name, in the declared order of the arguments.
    expect(code(files, 'shop/usecases')).toContain('    orders_of(since=None, of=c, actor=actor)');
    expect(code(files, 'shop/views')).toContain([
        '    inputs = OrdersOfInput(data=request.GET)',
        '    if not inputs.is_valid():',
        '        raise BadRequest(inputs.errors)',
        '    rows = orders_of(**inputs.validated_data, actor=request.user)'
    ].join('\n'));
});

const CHECKOUT = `module shop {
  entity Product { stock: Int }
  entity Order { total: Int default 0 }
  entity Item { product: Product  quantity: Int }
  entity Line { order: Order?  product: Product  quantity: Int }
  entity Cart {
    items: Item[]
    order: Order?
    count: Int default 0
  }
  event CheckedOut { count: Int }
  action Checkout on Cart {
    effect {
      for item in items {
        create Line as line { order = order, product = item.product, quantity = item.quantity }
        update line.product {
          set stock = stock - line.quantity
        }
        set count = count + 1
        delete item
      }
      update order { set total = total + count }
      emit CheckedOut { count = count }
      delete self
    }
  }
}`;

test('loops, updates of related records, deletes and created rows by name become ORM calls', async () => {
    const { files, entries } = await generate({ 'shop.appling': CHECKOUT });
    expect(code(files, 'shop/actions')).toContain([
        '@transaction.atomic',
        'def checkout(cart: Cart, *, actor=None) -> None:',
        '    for item in cart.items.all():',
        '        line = Line.objects.create(order=cart.order, product=item.product, quantity=item.quantity)',
        '        line.product.stock = line.product.stock - line.quantity',
        '        line.product.save()',
        '        cart.count = cart.count + 1',
        '        item.delete()',
        '    if cart.order is not None:',
        '        cart.order.total = cart.order.total + cart.count',
        '        cart.order.save()',
        '    transaction.on_commit(lambda: checked_out.send(sender=None, count=cart.count))',
        '    cart.delete()'
    ].join('\n'));
    expect(entries['shop.Checkout'].status).toBe('generated');
});

test('scenarios become tests with their rows, actor, call and checks, replacing the guessed tests of what they run', async () => {
    const { files, entries } = await generate(constructs());
    const tests = code(files, 'shop/tests');
    expect(tests).toContain([
        '    def test_place_full_order(self):',
        '        acme = Company.objects.create(name="Acme")',
        '        ada = Person.objects.create(username="ada", name="Ada", company=acme)',
        '        pen = Product.objects.create(sku="pen", title="Pen", price=Decimal("2"), weight=Decimal("0.1"), token=uuid4(), tags=[])',
        '        line = Line.objects.create(product=pen, quantity=3)',
        '        order = Order.objects.create(reference="A-1", buyer=ada)',
        '        order.lines.set([line])'
    ].join('\n'));
    expect(tests).toContain([
        '        with self.captureOnCommitCallbacks(execute=True):',
        '            place_order(order, when_at=timezone.now())',
        '        order.refresh_from_db()',
        '        self.assertEqual(order.status, Status.PLACED)',
        '        self.assertEqual(order.total, 6)',
        '        self.assertTrue(any(fields.get("order") == order for fields in order_placed_sent), "OrderPlaced was not emitted with order as given")',
        '        self.assertTrue(order_placed_sent, "OrderPlaced was not emitted")'
    ].join('\n'));
    // No REST view exposes a use case, so the endpoint's target is called directly, with a mock per external.
    expect(tests).toContain('            checkout(order, payments=Mock(spec=Payments))');
    expect(tests).toContain([
        '        actor = Person.objects.create(username="actor", name="name-4", company=acme, nickname="ada")',
        '        actor.groups.add(Group.objects.get_or_create(name="Shopper")[0])',
        '        with self.assertRaises(PermissionDenied):',
        '            cancel(order, reason="changed", actor=actor)'
    ].join('\n'));
    // A list of entities is a many to many relation, read through `.all()`.
    expect(code(files, 'shop/models')).toContain('        return sum([l.amount for l in self.lines.all()])');
    expect(entries['shop.EmptyCheckout'].missing).toEqual([]);
    expect(entries['shop.ShopperCannotCancel'].missing).toEqual([]);
    expect(entries['shop.OrderFlow.transition[draft->placed]'].missing).toEqual([]);
    expect(entries['shop.OrderFlow.transition[placed->paid]'].missing.length).toBe(1);
});

test('a scenario of several steps becomes one test that switches the actor where a step names one', async () => {
    const { files, entries } = await generate({
        'desk.appling': `module desk {
          actor human Agent
          actor human Customer
        
          enum State { open closed }
        
          entity Ticket {
            title: String
            state: State default open
            attachment: File?
            policy update { actor.is(Agent) || actor.is(Customer) }
          }
        
          action Close on Ticket {
            requires { state == open } else AlreadyClosed
            effect {
              set state = closed
            }
            errors AlreadyClosed
            policy { actor.is(Agent) }
          }
        
          action Attach on Ticket {
            input {
              upload: File
            }
            effect {
              set attachment = upload
            }
            policy { actor.is(Agent) || actor.is(Customer) }
          }
        
          scenario CloseTwice {
            given {
              ticket = create Ticket { title = "Printer" }
            }
            as Customer
            when Attach(ticket, file("photo.png"))
            then {
              ticket.attachment == file("photo.png")
            }
            when Close(ticket)
            then refused
            as Agent
            when Close(ticket)
            then {
              ticket.state == closed
            }
            when Close(ticket)
            then fails AlreadyClosed
          }
        }`
    });
    // Given rows once, then each step with its call and outcome; a later step reloads the rows its call reads.
    expect(code(files, 'desk/tests')).toContain([
        '    def test_close_twice(self):',
        '        ticket = Ticket.objects.create(title="Printer")',
        '        actor = get_user_model().objects.create(username="actor")',
        '        actor.groups.add(Group.objects.get_or_create(name="Customer")[0])',
        '        attach(ticket, upload="photo.png", actor=actor)',
        '        ticket.refresh_from_db()',
        '        self.assertEqual(ticket.attachment, "photo.png")',
        '',
        '        ticket.refresh_from_db()',
        '        with self.assertRaises(PermissionDenied):',
        '            close(ticket, actor=actor)',
        '',
        '        actor = get_user_model().objects.create(username="actor-2")',
        '        actor.groups.add(Group.objects.get_or_create(name="Agent")[0])',
        '        ticket.refresh_from_db()',
        '        close(ticket, actor=actor)',
        '        ticket.refresh_from_db()',
        '        self.assertEqual(ticket.state, State.CLOSED)',
        '',
        '        ticket.refresh_from_db()',
        '        with self.assertRaises(AlreadyClosed):',
        '            close(ticket, actor=actor)'
    ].join('\n'));
    expect(entries['desk.CloseTwice'].missing).toEqual([]);
});

test('a scenario the generated code cannot reproduce stays a skipped test with a task saying why', async () => {
    const { files, entries } = await generate({
        'docs.appling': `module docs {
            entity Doc {
                title: String
                scan: File
            }
            action Archive on Doc {
                effect { set title = "archived" }
            }
            scenario ArchiveDoc {
                given {
                    doc = create Doc { title = "a" }
                }
                when Archive(doc)
                then {
                    doc.title == "archived"
                }
            }
        }`
    });
    expect(code(files, 'docs/tests')).toContain('        self.skipTest("registry task: docs.ArchiveDoc")');
    expect(entries['docs.ArchiveDoc'].missing.map(m => m.what)).toEqual(['write the test bodies of ArchiveDocScenarioTest in docs/tests/test_archive_doc.py: there is no sample value for Doc.scan']);
});

test('a project template extends the original and replaces one block', async () => {
    const root = mkdtempSync(join(tmpdir(), 'appling-django-'));
    mkdirSync(join(root, '.appling/templates/django/models'), { recursive: true });
    writeFileSync(join(root, '.appling/templates/django/models/entity.py.njk'), '{% extends "original:models/entity.py.njk" %}\n{% block meta %}\n\n    class Meta:\n        ordering = ["pk"]\n{% endblock %}\n');
    const { files } = await generate({ 'shop.appling': 'module shop {\n  enum Status { open done }\n  entity Item { code: String }\n}' }, root);
    expect(code(files, 'shop/models')).toContain('class Item(models.Model):\n    code = models.CharField(max_length=255)\n\n    class Meta:\n        ordering = ["pk"]\n');
    expect(files['shop/enums.py']).toContain('class Status(models.TextChoices):');
});

test('a page whose route the runner of an action answers as well gets a task to move it', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Order {
                open: Bool default true
            }
            action Close on Order {
                set open = false
            }
            query Orders from Order {
            }
            projection Row from Order {
                open
            }
            page List route "/orders" {
                list Orders as Row actions Close
            }
            page Taken route "/shop/{what}/{id}" {
                detail Row
            }
        }`
    });
    expect(files['shop/urls.py']).toContain('path("shop/close/<int:id>/", views.run_close),');
    expect(code(files, 'shop/views')).toContain('"url": "/shop/close/"');
    expect(entries['shop.List'].missing.map(t => t.what)).toEqual(['move the route of the page Taken: the runner of Close answers /shop/close/ as well']);
});

test('a layout becomes the base template of its pages, with its regions, its sizes and the spans of their components', async () => {
    const { files, entries } = await generate({
        'shop.appling': `module shop {
            entity Order { note: String }
            query Open from Order { }
            projection OrderView from Order { note }
            page Orders route "/orders" { list Open as OrderView }
            page Help route "/help" { }
            navigation Main { "Orders" icon "package" -> Orders }
            layout Shell for Orders {
                area menu as navigation icons { navigation Main }
                area page as main grid 6 { area sections as navigation tabs { navigation Main } }
                place Orders { list span 4 }
                when narrow { area menu as drawer area page grid 1 }
            }
        }`
    });
    const shell = files['shop/templates/shop/layouts/shell.html'];
    expect(shell).toContain('.shell { grid-template-areas: "sider main"; grid-template-columns: 3.5rem minmax(0, 1fr); grid-template-rows: 1fr; }');
    expect(shell).toContain('@media (max-width: 640px) {\n        .shell { grid-template-areas: "main";');
    expect(shell).toContain('        .span-4 { grid-column: span 1; }');
    expect(shell).toContain('<nav class="shell-sider"><a class="shell-link" href="/orders" title="Orders"><svg');
    expect(shell).toContain('<nav class="shell-tabs"><a class="shell-link" href="/orders"');
    // without a header the menu button of the drawer stands in main
    expect(shell).toContain('<main class="shell-main">\n        <label class="shell-burger" for="shell-toggle"');
    expect(code(files, 'shop/views')).toContain('    "span": 4,\n');
    expect(code(files, 'shop/views')).toContain('{"title": "Orders", "components": components, "layout": "shop/layouts/shell.html"})');
    // a page without a layout keeps the app's base template
    expect(code(files, 'shop/views')).toContain('{"title": "Help", "components": components})');
    expect(files['shop/templates/shop/page.html']).toContain('{% extends layout|default:"shop/base.html" %}');
    expect(entries['shop.Shell'].status).toBe('generated');
});

test('a machine in a module without declared errors still gets InvalidTransition in errors.py', async () => {
    const { files } = await generate({
        'crm.appling': `module crm {
            enum Status { open won }
            entity Lead { status: Status state default open }
            action Win on Lead { }
            machine LeadFlow on Lead.status { transition open -> won via Win }
        }`
    });
    expect(code(files, 'crm/actions')).toContain('from crm.errors import InvalidTransition');
    expect(files['crm/errors.py']).toContain('class InvalidTransition(');
});

test('a sensitive field is an encrypted field of django-fernet-encrypted-fields, keyed by a secret from the environment', async () => {
    const { files, entries } = await generate({ 'clinic.appling': `module clinic { role Doctor entity Patient { name: String ssn: String sensitive history: Text? sensitive policy { actor.is(Doctor) } policy read fields ssn, history { actor.is(Doctor) } } }` });
    expect(code(files, 'clinic/models')).toContain('from encrypted_fields.fields import EncryptedTextField');
    expect(code(files, 'clinic/models')).toContain('    ssn = EncryptedTextField()\n    history = EncryptedTextField(null=True, blank=True)');
    expect(files['config/settings.py']).toContain('SALT_KEY = required_env("SALT_KEY")');
    expect(files['.env.example']).toContain('# secret of the sensitive fields');
    expect(code(files, 'clinic/tests')).toContain('class PatientSsnEncryptionTest(TestCase):');
    expect(code(files, 'clinic/tests')).toContain('field = Patient._meta.get_field("ssn")');
    expect(entries['clinic.Patient.ssn'].status).toBe('generated');
});
