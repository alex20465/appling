---
title: Django target
description: What @appling/codegen-django generates from a model, how the generated Django project is laid out, and how to run it.
---

`@appling/codegen-django` turns a model into a draft [Django](https://www.djangoproject.com) 6.1 project managed by [uv](https://docs.astral.sh/uv/). Every module becomes a Django app; domain elements become models, behavior becomes plain functions and signals, and REST interfaces become [Django REST framework](https://www.django-rest-framework.org) views.

## Requirements

| Tool | Notes |
|---|---|
| `uv` | Must be on the `PATH`. `appling generate` checks it with `uv --version` before it runs. |
| Python 3.12 or later | Required by Django 6. uv installs Python into the project, but this is not checked: if uv picks an older interpreter, `uv add django` fails. |
| Network | uv downloads Django, REST framework and the `rules` package. |

## Configuration

```json
{
  "generate": [
    { "extension": "@appling/codegen-django", "out": "build/shop", "options": { "name": "shop" } }
  ]
}
```

| Option | Meaning |
|---|---|
| `name` | The Python project name passed to `uv init`. Default: the name of the output folder. |
| `structure` | `"flat"` keeps one file per kind in each app, the paths of projects generated before the structure per entity (see [the flat structure](#the-flat-structure)). Default: one module per entity (see [project structure](#project-structure)). |

The Django settings package is always `config`.

The code comes from the Nunjucks templates in `templates/` of `@appling/codegen-django`; to change it for your project, see [templates](templates.md).

## Project setup

The extension creates the project with uv and Django's own commands, then patches the files they create:

| Step | Command |
|---|---|
| Python project | `uv init --bare --name <name>` |
| Dependencies | `uv add django~=6.1.0`, plus `djangorestframework~=3.16` when the model has projections or interfaces, and [`rules~=3.5`](https://github.com/dfunckt/django-rules) when it has roles or actors |
| Django project | `uv run django-admin startproject config .`, and `rest_framework` in `INSTALLED_APPS` when REST framework is installed |
| Apps | per module `<app>/__init__.py`, `apps.py` and `migrations/__init__.py` as `startapp` writes them, added to `INSTALLED_APPS`. The extension writes them itself, because the `models.py`, `tests.py` and `views.py` of `startapp` would stand in the way of the packages of those names; the flat structure runs `uv run python manage.py startapp <app>` |
| Migrations | `uv run python manage.py makemigrations`, as the very last step |

Because the project ends with `makemigrations`, its migration history starts with the generated models. [`appling generate --migrate`](migrations.md#django) continues that history later.

## Project structure

Each kind of code of an app is a package with one module per entity, so no file grows with the model and the code of one entity is found by its name. For a model with the modules `crm` and `sales`:

```text
build/shop/
  pyproject.toml, uv.lock, manage.py, AGENTS.md
  config/
    settings.py                INSTALLED_APPS with rest_framework and every app
    urls.py                    includes the page and API urls of the apps
  sales/
    apps.py                    ready() connects handlers.py and groups.py
    enums.py, values.py        enums and value types
    errors.py                  InvalidTransition and declared errors
    events.py                  signals
    externals.py               protocols for external systems
    roles.py, actors.py        role and actor predicates
    groups.py                  creates the groups of roles and actors after migrate
    tenants.py                 the current tenant and its middleware
    messages.py                labels per language
    models/order.py            the entity Order
    actions/order.py           the actions on Order
    queries/order.py           the queries from Order
    policies/order.py          the policies of Order
    serializers/order.py       the projections of Order
    usecases/checkout.py       the use case Checkout
    handlers.py                receivers for event transitions and event jobs
    tasks.py                   scheduled jobs
    management/commands/<job>.py
    api/public_api.py          the REST interface PublicApi
    api_urls.py                its routes
    views/orders.py            the page Orders
    views/order.py             the runners of the actions on Order that pages post to
    helpers.py                 what the page views share
    urls.py                    the routes of the pages and runners
    templates/sales/           base.html with the navigation, page.html
    tests/test_order.py        tests of Order's rules, skipped where the model does not say enough
    tests/test_checkout.py     tests of the use case and of the scenario of that name
    tests/factories.py         a make_<entity>() per entity the tests create
    migrations/
  crm/
    ...
  .appling/
    tasks.json                 the task registry
```

An app only gets the files its module needs. Every package has an `__init__.py`.

| Package | One module per | Holds |
|---|---|---|
| `models/` | entity | the model class of the entity |
| `actions/` | entity | the actions `on` the entity and the transitions its machine runs on events; an action without an entity has a module of its own name |
| `queries/` | entity | the queries `from` the entity |
| `policies/` | entity | the checks of the entity's policies |
| `serializers/` | entity | the projections of the entity and of its queries, and the input serializers of those queries |
| `usecases/` | use case | the function of the use case |
| `api/` | interface | the views of a REST interface |
| `views/` | page | the view of a page; the `run_<action>` views that pages post to are in the module of the action's entity |
| `tests/` | entity, use case, scenario | `test_<entity>.py` with the tests of the entity's invariants, policies, transitions and actions, `test_<use case>.py`, `test_<scenario>.py`, and `factories.py` |

The module is named after the entity in snake case, in the app that declares the code: an action of `sales` on `crm.Account` is in `sales/actions/account.py`. A module never moves when the model grows; it moves only when its entity is renamed. [`--migrate`](migrations.md#django) then moves the model's module. The entity's other modules follow with the next [`--sync`](sync.md), which writes them under the new name and removes the old ones you did not change; an old module you changed stays, so carry your changes over and delete it.

The `__init__.py` of a package imports what its modules define, so code imports from the package and does not follow where a function lives:

```python
# sales/actions/__init__.py
from sales.actions.order import cancel, order_flow_on_payment_received, place_order
```

```python
from sales.actions import place_order
```

When you add a function to a module, add its name to the package's `__init__.py`. `tests/__init__.py` stays empty.

Kinds that hold one short declaration per element stay one module: enums, value types, errors, events, externals, roles, actors, groups, tenants, messages, the signal receivers in `handlers.py` and the tasks in `tasks.py`.

The structure follows what Django and its community practice:

| Practice | Source |
|---|---|
| A `models` package whose `__init__.py` imports every model | [Django: organizing models in a package](https://docs.djangoproject.com/en/6.1/topics/db/models/#organizing-models-in-a-package) |
| A `tests` package of `test_*.py` modules once the suite grows | [Django: writing and running tests](https://docs.djangoproject.com/en/6.1/topics/testing/overview/) |
| Writes and reads as plain functions outside models and views, the actions and queries here, split into a package when they grow | [HackSoft Django styleguide](https://github.com/HackSoftware/Django-Styleguide), [Zulip's `actions`](https://zulip.readthedocs.io/en/latest/overview/directory-structure.html) |
| Tasks in `tasks.py` | [Django: tasks](https://docs.djangoproject.com/en/6.1/topics/tasks/) |
| No logic in signal receivers: a receiver calls a function | [Django: signals](https://docs.djangoproject.com/en/6.1/topics/signals/), the styleguide above |

### The flat structure

Projects generated before the structure per entity have one file per kind in each app. [`appling generate --sync`](sync.md) merges per file path, so such a project keeps its paths with the option `structure`:

```json
{ "extension": "@appling/codegen-django", "out": "build/shop", "options": { "structure": "flat" } }
```

The code is the same in both structures; only the files differ:

| Flat | Default |
|---|---|
| `<app>/models.py` | `<app>/models/<entity>.py` |
| `<app>/actions.py` | `<app>/actions/<entity>.py` |
| `<app>/queries.py` | `<app>/queries/<entity>.py` |
| `<app>/policies.py` | `<app>/policies/<entity>.py` |
| `<app>/serializers.py` | `<app>/serializers/<entity>.py` |
| `<app>/usecases.py` | `<app>/usecases/<use case>.py` |
| `<app>/api.py` | `<app>/api/<interface>.py` |
| `<app>/pages.py`, with the helpers at its head | `<app>/views/<page>.py` and `<app>/helpers.py` |
| `<app>/tests.py` | `<app>/tests/test_<entity>.py` |
| `<app>/factories.py` | `<app>/tests/factories.py` |
| `<app>/jobs.py` | `<app>/tasks.py` |

To move a project to the default structure, generate it again without the option into a new folder and carry your changes over; sync cannot move code between files.

## Model to Django

The paths below are those of the default structure. The app of a module is its qualified name with dots replaced by underscores: the nested module `a.b` becomes the app `a_b`. Names of functions and signals are the snake case form of the element name, such as `place_order` for `PlaceOrder`.

| Model | Django |
|---|---|
| `module` | an app, in `INSTALLED_APPS` |
| `enum` | a `models.TextChoices` class in `<app>/enums.py`; each value becomes an upper case member, such as `DRAFT = "draft"` |
| `value` | a `TypedDict` in `<app>/values.py` |
| `entity` | a `models.Model` in `<app>/models/<entity>.py`; the entity that actors are bound to with `is` (exactly one) extends `AbstractUser` instead, and `AUTH_USER_MODEL` in `config/settings.py` points at it (see [actors](#actors)) |
| stored field | a model field (see the next table) |
| derived field | a `@property` that returns the expression translated to Python |
| `invariant` | a `CheckConstraint` in `Meta.constraints`, named `<app>_<entity>_<label>`, when the condition compares stored fields of the row with constants or other stored fields (a check constraint cannot follow references); a test class |
| `policy` | functions in `<app>/policies/<entity>.py` that actions, queries, use cases, serializers and pages call (see [access](#access)); a test class |
| `role` | a django-rules predicate `is_<role>(user)` in `<app>/roles.py` and a Django group (see [roles](#roles)) |
| `actor` | a Django group, a predicate `is_<actor>(user)` in `<app>/actors.py`, and its fields on the user model (see [actors](#actors)) |
| `tenant` | a context variable and a middleware in `<app>/tenants.py` (see [tenants](#tenants)) |
| `event` | a `Signal` in `<app>/events.py` |
| `errors` | exception classes in `<app>/errors.py`, which also defines `InvalidTransition`; errors of the same name in several actions share one class |
| `action` | a function in `<app>/actions/<entity>.py` (see [actions](#actions)) |
| `machine` | transitions of actions become part of the action function; transitions on an event become a function `<machine>_on_<event>(record)` beside the entity's actions, which a signal receiver in `<app>/handlers.py` calls; the receivers are connected in `AppConfig.ready` |
| `transition` | a test class |
| scheduled `job` | a `django.tasks` task in `<app>/tasks.py` and a management command named after the job |
| `job` on an event | a signal receiver in `<app>/handlers.py` |
| `query` | a function in `<app>/queries/<entity>.py` returning a queryset with filter and ordering, plus a `<QUERY>_PAGE_SIZE` constant for `paginate`; the filter follows references (`list.owner == actor` becomes `models.Q(list__owner=getattr(actor, "pk", None))`, the actor compared by its key) and a `Bool` field alone holds when it is true; its inputs are parameters, required ones first and optional ones defaulting to `None`, and callers pass them by name. A query with inputs also gets `<Query>Input` in `<app>/serializers/<entity>.py`, a REST framework serializer that parses the inputs from URL parameters (entities by primary key, enums by value, lists from repeated parameters) |
| `projection` | a REST framework `ModelSerializer` in `<app>/serializers/<entity>.py`; derived fields and computed fields that follow references, such as `customer.name`, become read only fields |
| `external` | a `typing.Protocol` in `<app>/externals.py` |
| `setting`, `secret` of an external | a constant in `config/settings.py` read from the environment and a line in `.env.example` (see [settings and secrets](#settings-and-secrets)) |
| `interface webhook` | tasks: register each endpoint at the vendor, receive it and verify its signature |
| `usecase` | a function in `<app>/usecases/<use case>.py` that calls its steps in order |
| `interface rest` | views in `<app>/api/<interface>.py` and routes in `<app>/api_urls.py`, included under `api/` in `config/urls.py`, so `GET "/orders"` answers at `/api/orders` |
| `page` | a view in `<app>/views/<page>.py` and a route in `<app>/urls.py`, included at the site root (see [pages](#pages)) |
| `navigation` | the menu of `<app>/templates/<app>/base.html` |
| `messages` | labels in `<app>/messages.py`, used for the columns and fields of pages |
| `flow` | not generated; a `todo` entry in the [registry](registry.md) |
| `scenario` | a test class in `<app>/tests/test_<scenario>.py` (see [scenarios](#scenarios)) |

### Fields

| Appling type | Django field |
|---|---|
| `String` | `CharField(max_length=255)` |
| `Text` | `TextField()` |
| `Int` | `IntegerField()` |
| `Decimal` | `DecimalField(max_digits=19, decimal_places=4)` |
| `Money` | `DecimalField(max_digits=19, decimal_places=2)` |
| `Bool` | `BooleanField()` |
| `Date` | `DateField()` |
| `DateTime` | `DateTimeField()` |
| `Duration` | `DurationField()` |
| `File` | `FileField(upload_to="<app>/<entity>/")` |
| `Uuid` | `UUIDField()` |
| an enum | `CharField(max_length=..., choices=<Enum>.choices)` |
| an entity | `ForeignKey("<app>.<Entity>", on_delete=...)`: `CASCADE` when the field is `owned`, otherwise `PROTECT`, so deleting a referenced row fails until the code deletes or reassigns what points to it; deleting children with their parent, as a `does` text may say, is the task of that annotation |
| a list of entities | `ManyToManyField("<app>.<Entity>")`; expressions read it as `<field>.all()` |
| a value type or any other list | `JSONField(encoder=DjangoJSONEncoder)` with `default=dict` or `default=list`; an optional value type is `null=True` with no default |

| Modifier | Django |
|---|---|
| `?` | `null=True, blank=True` |
| `unique` | `unique=True` |
| `sensitive` | an `EncryptedTextField` of [django-fernet-encrypted-fields](https://github.com/jazzband/django-fernet-encrypted-fields), which the project then depends on. It encrypts with `SECRET_KEY` and the setting `SALT_KEY`, a secret read from the environment variable `SALT_KEY` and listed in `.env.example`; without it the app stops at startup. A test per field in `<app>/tests.py` checks that the value goes to the database as ciphertext and reads back as written |
| `default` | `default=`; `now` becomes `timezone.now` |

For the `Order` entity of the [example](../../examples/sales.appling), this gives:

```python
class Order(models.Model):
    """The reference is ORD, the year and a running number, assigned when the order is created"""
    reference = models.CharField(max_length=255, unique=True)
    customer = models.ForeignKey("crm.Account", on_delete=models.PROTECT)
    lines = models.JSONField(encoder=DjangoJSONEncoder, default=list)
    status = models.CharField(max_length=32, choices=OrderStatus.choices, default=OrderStatus.DRAFT)
    created_at = models.DateTimeField()
    placed_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    @property
    def total(self):
        return sum([Decimal(l["amount"]) for l in self.lines])
```

### Actions

An action becomes a function that takes the entity instance first, its inputs as keyword arguments and an optional `actor`. It runs in one transaction (`@transaction.atomic`) unless the action has `consistency eventual`. In order, it:

1. Once the model has a policy, checks the actor (see [access](#access)) and raises `PermissionDenied` when the check fails; a call with `actor=None` is not checked.
2. Checks each precondition and raises the declared error, or `ValueError` without one.
3. Applies the transition of the state machine: the current state and the guard pick the branch, and any other state raises `InvalidTransition`.
4. Applies the effects: `set` assigns a field, `create` calls `objects.create` (`line = Line.objects.create(...)` with `as line`), `emit` sends the event's signal after the transaction commits, `for item in items` loops over `order.items.all()`, `update item.product { ... }` assigns the fields of `item.product` and saves it (inside `if ... is not None:` for an optional path), `delete item` calls `item.delete()`, and `delete self` deletes the instance last instead of saving it.
5. Saves the instance when it changed.

```python
@transaction.atomic
def place_order(order: Order, *, actor=None) -> None:
    if actor is not None and not (can_update_order(actor, order) and (is_customer(actor) and (order.customer == getattr(actor, "account", None)))):
        raise PermissionDenied("PlaceOrder")
    if not (len(order.lines) > 0):
        raise EmptyOrder()
    if order.status in (OrderStatus.DRAFT,):
        transaction.on_commit(lambda: order_placed.send(sender=None, order=order))
        order.status = OrderStatus.PLACED
    else:
        raise InvalidTransition("place_order", order.status)
    order.placed_at = timezone.now()
    order.save()
```

A use case calls its actions with `actor=actor`. Each external system it calls becomes a keyword parameter typed with its protocol, such as `payments: Payments`, so you pass the client in. Error handlers become `try`/`except` blocks.

### REST layer

Each endpoint of a REST interface becomes a view:

| Endpoint | View |
|---|---|
| `GET` a query, with a projection | a `generics.ListAPIView` over the query function, using the projection's serializer; `picks` creates a serializer subclass with only those fields; `paginate` adds a `PageNumberPagination`. The query's inputs come from the path and the query string through `<Query>Input`; parameters that do not parse answer `400` |
| `POST`, `PUT`, `PATCH` or `DELETE` an action | an `APIView` that loads the instance by `{id}`, calls the action with the request data and `actor=request.user`, and answers `204`; declared errors and `InvalidTransition` answer `400` with `{"error": "<name>"}` |

Path parameters become Django converters: `{id}` becomes `<int:id>`, others `<str:name>`. A `limit` on the interface becomes a `UserRateThrottle` on every view. An action on an entity needs `{id}` in its path; endpoints that do not fit these patterns become tasks.

### Settings and secrets

Each `setting` and `secret` of an external becomes a constant in `config/settings.py`, named `<EXTERNAL>_<KEY>` in upper snake case and read from the environment variable of the same name (`import os` is added once):

| Type | Python |
|---|---|
| `Int` | `CLERK_MAX_SESSIONS = int(os.environ["CLERK_MAX_SESSIONS"]) if "CLERK_MAX_SESSIONS" in os.environ else None` |
| `Bool` | `CLERK_TEST_MODE = os.environ.get("CLERK_TEST_MODE", "").lower() in ("1", "true", "yes")` |
| any other | `CLERK_REGION = os.environ.get("CLERK_REGION")` |

A missing setting is `None` (`False` for a `Bool`). A `secret` is required: it is read through `required_env`, which `settings.py` defines once before the first secret, so the app stops at startup with `ImproperlyConfigured: Set the environment variable CLERK_SECRET_KEY (see .env.example)` when it is not set:

```python
CLERK_SECRET_KEY = required_env("CLERK_SECRET_KEY")
CLERK_INSTANCE = int(required_env("CLERK_INSTANCE"))   # a secret of type Int
```

Every management command loads the settings, so tests, `migrate` and `runserver` need the secrets too: fill `.env` from `.env.example` and load it into the environment. While generating, Appling runs its own `makemigrations` with a placeholder for each secret.

`.env.example` lists every key with an empty value, under a comment with its kind, its external and its `describe` text:

```sh
# secret of Clerk: API keys page of the Clerk dashboard
CLERK_SECRET_KEY=
```

The setup on the vendor's side becomes [registry](registry.md) tasks: for every endpoint of an `interface webhook ... from <External>` one to register it at the vendor and one to receive it and verify its signature, and for `auth <scheme> from <External>` one to let the vendor issue the tokens, naming the model's roles for the role claim.

### Jobs

A scheduled job becomes a task of the [`django.tasks`](https://docs.djangoproject.com/en/6.1/topics/tasks/) framework that runs the action for every row matching the filter, plus a management command that enqueues it:

```python
@task
def expire_drafts() -> None:
    for order in Order.objects.filter((models.Q(status="draft")) & (models.Q(created_at__lt=timezone.now() - timedelta(hours=720)))):
        cancel(order)
```

Calling it on the cron schedule is a registry task, for example `schedule "python manage.py expire_drafts" with cron "0 3 * * *"`. Without a `TASKS` setting, Django uses its immediate backend and runs the task inline when the command enqueues it.

A job needs an action on an entity without required inputs; otherwise it becomes a task. A job on an event becomes a signal receiver when the event has a field of the entity's type.

### Tests

Invariants, policies, transitions and actions with preconditions get a `TestCase` class in the `tests/test_<entity>.py` of their entity (a policy of a use case in `test_<use case>.py`), with one method per case. A case the model says everything about gets a body and runs; every other case is skipped, its skip reason names the registry entry, and writing the missing bodies is a task of that entry (the task lists the methods when only some are skipped). See [test skeletons](registry.md#test-skeletons).

| Rule | Test methods | Body |
|---|---|---|
| invariant | `test_holds_for_valid_rows`, `test_rejects_violations` | for an invariant enforced as a `CheckConstraint`: stores the factory's row; then sets one field the condition compares to a value (`-1`, `0` or `1000000` for numbers, either boolean, each enum literal) that breaks this invariant and no other, and asserts `IntegrityError` |
| policy | `test_allows_permitted_actors`, `test_denies_other_actors` | for a policy on a whole entity whose condition reads the actor only through `actor.is(...)` (of actors or of roles without a condition): signs in a user who is only in the group of one declared actor, takes the factory's row and asserts `can_<operation>_<entity>` for each operation the policy covers; true for an actor the policy and every other policy of that operation let through, false for an actor the policy keeps out. A policy on an action calls the action with `actor=user`: it runs through for an actor that `can_update_<entity>` and every policy of the action let through, and raises `PermissionDenied` for an actor the policy keeps out. A policy on a query calls the query with `actor=user`: the factory's row is in the result for an actor that the entity's read policies and every policy of the query let through, and not in it for an actor the policy keeps out. A policy on a use case calls the use case with `actor=user` (and `None` for each external it takes) and expects `PermissionDenied` for an actor the policy keeps out, raised before the first step; its allowed case runs the steps and stays skipped. Every policy checked on the way must read the actor only through `actor.is(...)`. Field policies, conditions that read actor fields or the tenant, policies that name an actor that is anyone (see [actors](#actors)), and the allowed case of an action with an annotation, whose code may refuse the call (a log in checks a password), stay skipped |
| transition | `test_moves_from_allowed_states`, `test_refuses_other_states` | creates the entity in each allowed state, runs the action (or the function of the event's transitions) and asserts the target state; in every state no transition of that action or event leaves, asserts `InvalidTransition` |
| action with preconditions | `test_precondition_<n>_is_enforced` | creates a row for which the precondition fails and asserts its error (`ValueError` without one) |

Test bodies create rows through factories in `<app>/tests/factories.py`, one `make_<entity>(**fields)` per entity: every required stored field without a default gets a sample value (`"<field>-<n>"` for strings, `1` for numbers, `False`, the current date or time, one hour, a new UUID, the first enum literal), and a required reference gets a row from the referenced entity's factory. An entity with a required file, a value type or a cycle of required references has no factory.

A case only gets a body when the Appling simulator proves, on the factory's row, that the invariants hold (for an invariant test, also that the changed row breaks it; a field read only by `has()` may stay null, any other field the condition compares must not be null, because a database check passes on null), that the preconditions and the guard hold (or, for a precondition test, that the earlier preconditions hold and this one fails), and that the effects do not create, update or delete other rows or depend on the actor. Otherwise it stays skipped. In the examples, `PlaceOrder` requires order lines that the factory does not add, so its precondition test runs, while the tests of `draft -> placed` stay tasks. The actions run without an actor, which skips their policy checks, except in the tests of action policies. The allowed case of an action policy also needs an action that only sets fields: one that moves a state, creates, updates or deletes rows or emits an event keeps that case skipped. The allowed case of a query policy needs the query's filter to hold for the factory's row. A use case policy only gets its denied case, which the use case's guard decides before any step runs; the allowed case stays a task.

An action or use case that a [scenario](../language/scenarios.md) runs gets no precondition tests, and the transitions that action triggers get no transition tests: the scenario test replaces these guessed tests, so their registry entries gain no tasks for them. Policy tests stay, as they check every declared actor.

### Scenarios

Each scenario becomes a `<Scenario>ScenarioTest` class in `tests/test_<scenario>.py` of its module, with one method `test_<scenario>` that reproduces what the simulator runs in `appling check`:

| Scenario | Test |
|---|---|
| `given` row | `<Entity>.objects.create(...)` with the given values, bound to a local variable of the binding's name; a list of entities (`lines = [line]`) is set on the `ManyToManyField` after the create. Required fields the scenario does not give get samples (`"<field>-<n>"` for strings, `n` for unique numbers, else the [factory](#tests) samples), required references a row from the referenced entity's factory; defaults, lists, value types and optional fields keep the model's default. A row of the user model gets a `username` (the binding name) |
| `as` | a user named `actor` in the group of the declared actor (for a role, the first actor holding it, as in the simulator), with the given actor fields; a row of the bound entity when actors are bound with `is`, otherwise `get_user_model()` |
| `when` an action or use case | the function from `actions.py` or `usecases.py`, the row first, inputs as keywords, `actor=actor` when there is an `as`; a use case gets a `Mock(spec=<External>)` for each external system it calls |
| `then { ... }` | each binding the checks read is reloaded with `refresh_from_db()`; an `==` or `!=` check becomes `assertEqual` or `assertNotEqual`, any other check `assertTrue`, with the expression translated to Python and the bindings as local variables. `emitted E { ... }` records the event's signal with a receiver, runs the call inside `captureOnCommitCallbacks(execute=True)` (actions send their events on commit) and asserts a sent event with the given field values. Through the route, it first asserts status 204 |
| `then fails E` | `assertRaises(E)` |
| `then fails` | `assertRaises(Exception)`, and that it is not `PermissionDenied` when policies are enforced |
| `then refused` | `assertRaises(PermissionDenied)` |

A `file("name")` value becomes the name string, which a `FileField` stores and compares equal to. A scenario of several steps becomes one method: the given rows once, then each step in order, parted by a blank line. A step with `as` creates a new user (`actor`, then `actor-2` and so on) and later steps keep it; a later step first reloads the rows its call reads, then makes its call and asserts its own `then` as above. A story without `when` writes no test.

For `ClerkCancelsDraft` of the examples, this gives:

```python
class ClerkCancelsDraftScenarioTest(TestCase):
    """sales.ClerkCancelsDraft: when Cancel(order, \"changed mind\") then order.status == cancelled"""

    def test_clerk_cancels_draft(self):
        acme = Account.objects.create(name="Acme", email="email-1")
        order = Order.objects.create(reference="A-1", customer=acme, created_at=timezone.now())
        actor = get_user_model().objects.create(username="actor")
        actor.groups.add(Group.objects.get_or_create(name="Employee")[0])
        cancel(order, reason="changed mind", actor=actor)
        order.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.CANCELLED)
```

A scenario test is only written when it can pass: the scenario passes in the simulator, the action or use case it calls (and every action that use case calls) has no registry task other than eventual consistency, an `await` or its guessed tests, every policy on the way has a Python condition, and every given value, argument and check translates to Python. Otherwise the method is skipped, and the task of the scenario's entry says why, such as `write the test bodies of ArchiveDocScenarioTest in docs/tests.py: there is no sample value for Doc.scan`.

### Pages

A page is rendered on the server. Its view collects the page's components for the shared template `<app>/templates/<app>/page.html`, which extends the app's `base.html`:

| Component | Renders |
|---|---|
| `list <query> as <projection> { picks }` | a table of the query's rows with the picked projection fields, paginated by the query's `paginate`, and a button per row for each action; the query's inputs come from the route (a route parameter feeds the input of its name, `{id}` otherwise the query's only input of an entity) and then from the page's query string, and parameters that do not parse answer `400` |
| `detail <projection> { picks }` | the record with the route's `{id}`, its picked projection fields (all fields without `picks`), and a button for each action |
| `form <action>` | a field for each input of the action and a submit button; a `form` that submits a use case is a task |

Each input gets a field of its type: a checkbox for `Bool`, a number field for `Int`, `Decimal` and `Money`, a date or a date and time field for `Date` and `DateTime`, a text area for `Text` and value types (as JSON), a select of the values of an enum or of the rows of an entity, a password or email field for a `String` input whose name says so, and a text field otherwise. The runner reads each posted value as the type the action takes through `posted()` in `pages.py`: an unchecked box is `False`, an empty field `None`, an entity is looked up by its key (`404` when it does not exist).

Buttons and forms post to `/<app>/<action>/<id>/`, a runner view that calls the action as the signed in user, shows `<Action> done.` or `<Action> failed: <error>` through Django's messages, and returns to the page. A page whose route answers the path of a runner as well gets a task to move its route. Projection fields that follow references, such as `customer_name = customer.name`, are shown by following the path. Column and field labels come from the module's `messages` (`OrderSummary.total = "Total"`), in the active language, and default to the field name. A navigation item becomes a link in the menu of `base.html`. When a page's route is `/admin` or lies under it, Django's admin site moves from `admin/` to `django-admin/` in `config/urls.py`, so it does not catch the page.

## Roles

A role becomes one predicate, and `actor.is(Role)` calls it wherever an expression is translated, such as in a precondition: `is_operator(actor)`. A user carries the role when they are in the Django group of the role or in the group of an actor that carries it, and the role's condition holds. A role with a condition that only actors bound to the user model with `is` carry needs no group: the condition alone decides, so a flag such as `is_admin` makes someone an admin. The condition reads the actor's fields as fields of the user model, through `getattr`, so a user who is not signed in has none of them and does not carry the role:

```appling
module ops {
  entity User {
    disabled: Bool default false
    active: Bool = !disabled
  }
  role Operator { actor.active }
  actor human Employee is User roles Operator
}
```

```python
# ops/roles.py
import rules


@rules.predicate
def is_operator(user):
    return user is not None and getattr(user, "active", None)
```

`User` extends `AbstractUser` and keeps the derived `active` as a property. The predicates are plain functions, so they also combine with django-rules (`is_operator | is_admin`); `rules.add_perm` is not generated.

The groups of a module's roles and actors that need one are listed in `<app>/groups.py`, whose `post_migrate` receiver creates them with `get_or_create`, so `migrate` sets them up. Assigning users to groups stays with you, for example in the admin.

## Actors

An actor becomes a Django group and a predicate in `<app>/actors.py`, which `actor.is(Employee)` calls:

```python
@rules.predicate
def is_employee(user):
    return user is not None and user.groups.filter(name="Employee").exists()
```

A human actor with neither `is` nor fields, declared next to actors bound with `is`, such as a visitor next to the signed in users, is anyone, signed in or not: its predicate returns `True` and it has no group, so a visitor can sign up and log in. Without actors bound with `is`, such an actor is a group like any other.

The current actor is the Django user, `AnonymousUser` for a request that is not signed in. Fields declared on actors become fields of the user model, all optional (`null=True, blank=True`), since not every actor declares them; `actor.account` reads `user.account`. The user model is the entity the actors are bound to with `is` when there is exactly one. When no actor is bound and some declare fields, the module of the first such actor gets a `User(AbstractUser)` model (`ActorUser` when the module already has a `User`) and `AUTH_USER_MODEL` points at it. With actors bound to several entities, actor fields are tasks.

## Tenants

A tenant becomes `<app>/tenants.py`. `tenant` in an expression translates to `current_<tenant>()`, which reads a context variable; a middleware, appended to `MIDDLEWARE`, sets it for each request from the user model's field of the tenant's entity type, or to the user when the user model is that entity:

```python
class CompanyMiddleware:
    """Sets the current tenant for each request: the account of the signed in user."""

    def __call__(self, request):
        token = _company.set(getattr(request.user, "account", None))
        ...
```

Outside a request, such as in a job, the tenant is `None`. Without such a field, setting the tenant is a task. Rows are not filtered by tenant automatically; policies such as `account == tenant` do that.

## Access

Once the model has a policy, the generated code enforces every policy along the reference path, as [narrowing](../language/access.md#narrowing) describes, and nothing is open by default. A model without any policy generates no checks.

Each entity gets functions in `<app>/policies.py`:

| Function | True when |
|---|---|
| `can_<operation>_<entity>(actor, record)` | every whole record policy that covers the operation holds; `False` when none covers it |
| `can_read_<entity>_<field>(actor, record)` | the entity can be read and every read policy with `fields` that names the field holds |
| `readable_<entity>_rows(actor, rows)` | returns the queryset narrowed to the rows `can_read_<entity>` allows, as a `models.Q` when the read policies translate to lookups (`account == actor.account` becomes `models.Q(account=getattr(actor, "account", None))`, `actor.is(Clerk)` a Q that matches every row or none), otherwise by testing each row |

```python
def can_update_order(actor, order) -> bool:
    return is_clerk(actor) or ((is_customer(actor) and (order.customer == getattr(actor, "account", None))) and (order.status == OrderStatus.DRAFT))
```

They are called where the model uses the element:

| Element | Check |
|---|---|
| action | first, `can_update_<entity>` of its entity and its own policies; a `create` effect builds the record, checks `can_create_<entity>` and then saves it; `update` and `delete` effects check `can_update_<entity>` or `can_delete_<entity>` of the record they change first; a failed check raises `PermissionDenied` |
| query | the query function takes `actor=None`, narrows the rows with `readable_<entity>_rows` and filters by its own policies |
| use case | its own policies first; the steps check theirs |
| projection | the serializer sets a field the actor may not read to `None` in `to_representation` |
| page | a detail raises `PermissionDenied` when the record cannot be read; lists pass the user to the query; guarded fields show `None` |

```python
@transaction.atomic
def cancel(order: Order, *, reason: str | None = None, actor=None) -> None:
    if actor is not None and not (can_update_order(actor, order) and is_clerk(actor)):
        raise PermissionDenied("Cancel")
```

Views pass `request.user`, and REST framework and Django answer `PermissionDenied` with `403`. A user who is not signed in passes only what an actor that is anyone may do: the groups of `AnonymousUser` are empty and its actor fields read as `None`. Code that calls with `actor=None`, such as jobs and event receivers, runs as the system and is not checked. Policy conditions without a Python translation deny (`return False`) and stay tasks; field policies that also cover writes are enforced on reads only, the rest is a task. Delete policies become `can_delete_<entity>`, which no generated code calls, since nothing in the model deletes; Django's `has_perm` and the admin do not use the functions.

## Descriptions

A [`describe`](../language/descriptions.md) text goes into the generated code as documentation, followed by the annotation of the declaration's level (`holds`, `does`, `handles`, `serves`, `shows`):

| Element | Becomes |
|---|---|
| Entity, enum, value type, error | The class docstring |
| Action, query, use case, role | The function docstring (for a role, of its predicate) |
| Projection, external | The serializer or `Protocol` class docstring |
| External operation | The docstring of its `Protocol` method |
| Entity field | `help_text` of the model field |
| REST interface | Comment lines above its views in `<app>/api.py` |
| Page | The docstring of its view |
| Navigation | A template comment in the menu of the base template |
| Messages | Comment lines above its labels in `<app>/messages.py` |

An annotation is also a [registry task](registry.md#status); a `describe` text is not.

## What becomes a task

Whatever cannot be translated is listed in the [registry](registry.md):

- invariants over derived fields, lists or other entities, and derived fields or defaults that use `actor` or other context
- policy and role conditions without a Python translation, and field policies on writes
- preconditions, guards and effects without a Python translation
- actions without any generated code, and actions with `consistency eventual`
- the client of an external system
- the cron schedule of jobs, and jobs that do not fit the patterns above
- use cases from their first `await` on, or from the first call that cannot be translated
- authentication and CORS of interfaces, and endpoints that do not fit the view patterns
- computed projection fields that are not a path over entity fields
- row actions that need inputs, details and forms on pages without `{id}` in the route, forms that submit a use case, navigation items to such pages, and flows
- scenarios that call incomplete code or give values without a Python translation or a sample (see [scenarios](#scenarios))
- signing up, logging in, hashing passwords and starting a session: the model states them in a `does` text, so they are the task of that annotation, and until it is done a password input is stored as typed
- the tenant of a request when the user model has no field of the tenant's entity, actor fields when actors are bound to several entities, and interfaces with a protocol other than `rest`

## Run the generated project

```sh
cd build/shop
uv run python manage.py migrate
uv run python manage.py runserver
uv run python manage.py test
```

`migrate` creates the database (SQLite, as configured by `startproject`). `test` is also the command the registry stores, so the AI tools run it after each task. A scheduled job runs with its management command, for example `uv run python manage.py expire_drafts`.
