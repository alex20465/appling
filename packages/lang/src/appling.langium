grammar Appling

entry Model:
    modules+=Module*;

// Cross cutting

Module:
    'module' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? '{'
        (exports+=Export | members+=Member)*
    '}';

Export:
    'export' names+=[Member:Ident] (',' names+=[Member:Ident])*;

Member:
    Module | Role | Actor | Tenant
    | Enum | ValueType | Entity
    | Event | Action | Machine | Job
    | Query | Projection | External | UseCase
    | Interface
    | Page | Navigation | Flow | Messages
    | Migration | Scenario | Layout;

// The condition says when an actor counts as the role; it reads only actor, tenant and now.
Role:
    'role' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('{' condition=Expr '}')?;

// `is` binds the actor to the entity that stores it, such as the user.
Actor:
    'actor' kind=('human' | 'system' | 'thirdparty') name=Ident ('is' entity=[Entity:QualifiedName])?
    ('roles' roles+=[Role:QualifiedName] (',' roles+=[Role:QualifiedName])*)? relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?
    ('{' fields+=Field* '}')?;

Tenant:
    'tenant' name=Ident 'on' entity=[Entity:QualifiedName] relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

// `('title' title=STRING)?` names an element for people, such as "Integrations" for a page; `('describe' describe=
// (TEXT_BLOCK | STRING))?` says in plain text what it is and is for; the top
// level declarations also take the annotation of their level, the work their code has to do: `holds` (L1), `does`
// (L2), `handles` (L3), `serves` (L4), `shows` (L5). `@Name` inside names an element (appling-does.ts). Both follow
// the head (name, signature, relevance) and come before the body, at the end without one. Kept inline in every
// rule so `set` finds its keyword.

// How much a declaration matters to what the application does; a module's level applies to its members.
Relevance returns string:
    'core' | 'supporting' | 'peripheral' | 'internal';

// L1 Domain

Enum:
    'enum' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('holds' holds=(TEXT_BLOCK | STRING))? '{' literals+=EnumLiteral* '}';

EnumLiteral:
    name=Ident ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

ValueType:
    'value' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('holds' holds=(TEXT_BLOCK | STRING))? '{' fields+=Field* '}';

Entity:
    'entity' link?='link'? name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('holds' holds=(TEXT_BLOCK | STRING))? '{'
        (fields+=Field | invariants+=Invariant | policies+=Policy)*
    '}';

Field:
    name=Ident ':' type=TypeRef modifiers+=FieldModifier* relevance=Relevance?
    ('default' default=Expr)? ('=' derived=Expr)? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

FieldModifier returns string:
    'unique' | 'state' | 'owned' | 'sensitive';

TypeRef:
    (primitive=PrimitiveType | decl=[TypeDecl:QualifiedName]) (many?='[' ']')? (optional?='?')?;

PrimitiveType returns string:
    'String' | 'Text' | 'Int' | 'Decimal' | 'Bool' | 'Date' | 'DateTime' | 'Duration' | 'Money' | 'File' | 'Uuid';

type TypeDecl = Enum | ValueType | Entity;

Invariant:
    'invariant' label=STRING '{' condition=Expr '}';

Policy:
    'policy' (operations+=Operation (',' operations+=Operation)*)?
    ('fields' fields+=[Field:Ident] (',' fields+=[Field:Ident])*)?
    '{' condition=Expr '}';

Operation returns string:
    'read' | 'create' | 'update' | 'delete';

// L2 Behavior

Event:
    'event' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('does' does=(TEXT_BLOCK | STRING))? '{' fields+=Field* '}';

Action:
    'action' name=Ident ('on' entity=[Entity:QualifiedName])? relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('does' does=(TEXT_BLOCK | STRING))? '{'
        ('input' '{' inputs+=Param* '}')?
        preconditions+=Precondition*
        ('effect' '{' effects+=Effect* '}')?
        ('errors' errors+=ErrorDecl (',' errors+=ErrorDecl)*)?
        ('consistency' consistency=('atomic' | 'eventual'))?
        policies+=Policy*
    '}';

Param:
    name=Ident ':' type=TypeRef ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

ErrorDecl:
    name=Ident ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

Precondition:
    'requires' '{' condition=Expr '}' ('else' error=[ErrorDecl:Ident])?;

Effect:
    SetEffect | CreateEffect | EmitEffect | ForEffect | UpdateEffect | DeleteEffect;

SetEffect:
    'set' field=[Field:Ident] '=' value=Expr;

// `as` names the new row for the effects after it.
CreateEffect:
    'create' entity=[Entity:QualifiedName] ('as' variable=Ident)? '{' (assignments+=Assignment (',' assignments+=Assignment)*)? '}';

EmitEffect:
    'emit' event=[Event:QualifiedName] ('{' (assignments+=Assignment (',' assignments+=Assignment)*)? '}')?;

Assignment:
    name=Ident '=' value=Expr;

// Runs its effects once per row of a collection relationship of the entity, with the row bound to the variable.
ForEffect:
    'for' variable=Ident 'in' collection=[Field:Ident] '{' effects+=Effect* '}';

// Changes the related record a relationship path leads to, such as `item.product`.
UpdateEffect:
    'update' target=Expr '{' sets+=SetEffect+ '}';

// Deletes the record itself or the related record a relationship path leads to.
DeleteEffect:
    'delete' (self?='self' | target=Expr);

Machine:
    'machine' name=Ident 'on' field=[Field:QualifiedName] relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('does' does=(TEXT_BLOCK | STRING))? '{' transitions+=Transition* '}';

Transition:
    'transition' from+=Ident (',' from+=Ident)* '->' to=Ident
    ('via' action=[Action:QualifiedName] | 'on' event=[Event:QualifiedName])
    ('when' '{' guard=Expr '}')?
    ('effect' '{' effects+=Effect* '}')?;

Job:
    'job' name=Ident ('every' schedule=STRING | 'on' event=[Event:QualifiedName])
    'run' action=[Action:QualifiedName] ('where' '{' filter=Expr '}')? relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('does' does=(TEXT_BLOCK | STRING))?;

// L3 Application

Query:
    'query' name=Ident 'from' entity=[Entity:QualifiedName] relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('handles' handles=(TEXT_BLOCK | STRING))? '{'
        ('input' '{' inputs+=Param* '}')?
        ('where' '{' filter=Expr '}')?
        ('sort' sorts+=Sort (',' sorts+=Sort)*)?
        ('paginate' pageSize=NUMBER)?
        policies+=Policy*
    '}';

Sort:
    field=[Field:Ident] direction=('asc' | 'desc')?;

Projection:
    'projection' name=Ident 'from' source=[ProjectionSource:QualifiedName] relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('handles' handles=(TEXT_BLOCK | STRING))? '{'
        fields+=ProjectionField*
    '}';

type ProjectionSource = Entity | Query;

ProjectionField:
    name=Ident ('=' value=Expr)? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

External:
    'external' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('handles' handles=(TEXT_BLOCK | STRING))? '{' (operations+=ExternalOperation | keys+=ExternalKey)* '}';

// What the vendor behind an external needs: a typed setting or secret, never its value.
ExternalKey:
    kind=('setting' | 'secret') name=Ident ':' type=TypeRef ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

ExternalOperation:
    'op' name=Ident '(' (params+=Param (',' params+=Param)*)? ')'
    ('returns' returns=TypeRef)?
    ('errors' errors+=ErrorDecl (',' errors+=ErrorDecl)*)?
    ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))?;

// `by` names who starts the use case: actors, or roles where one actor holds different permissions.
UseCase:
    'usecase' name=Ident ('(' (params+=Param (',' params+=Param)*)? ')')?
    ('by' by+=[Principal:QualifiedName] (',' by+=[Principal:QualifiedName])*)? relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('handles' handles=(TEXT_BLOCK | STRING))? '{'
        (steps+=Step | policies+=Policy)*
    '}';

type Principal = Actor | Role;

Step:
    CallStep | AwaitStep | TextStep;

// A step in the words of a domain expert; it calls nothing.
TextStep:
    'step' text=STRING;

CallStep:
    'step' call=Call handlers+=Handler*;

Handler:
    'on' error=[ErrorDecl:Ident] 'do' call=Call;

AwaitStep:
    'await' event=[Event:QualifiedName] ('timeout' timeout=STRING 'do' call=Call)?;

Call:
    target=[Callable:QualifiedName] '(' (args+=Expr (',' args+=Expr)*)? ')';

type Callable = Action | Query | UseCase | ExternalOperation;

// L4 Interfaces

Interface:
    'interface' protocol=Ident name=Ident ('from' source=[External:QualifiedName])? relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('serves' serves=(TEXT_BLOCK | STRING))? '{'
        ('auth' auth=Ident ('from' authBy=[External:QualifiedName])?)?
        ('limit' rateLimit=NUMBER 'per' rateUnit=('second' | 'minute' | 'hour'))?
        ('cors' origins+=STRING (',' origins+=STRING)*)?
        endpoints+=Endpoint*
    '}';

Endpoint:
    verb=Ident path=STRING '->' target=[Exposable:QualifiedName]
    ('as' projection=[Projection:QualifiedName] ('{' picks+=[ProjectionField:Ident] (',' picks+=[ProjectionField:Ident])* '}')?)?;

type Exposable = Query | Action | UseCase;

// L5 Experience

Page:
    'page' name=Ident 'route' route=STRING relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('shows' shows=(TEXT_BLOCK | STRING))? '{' components+=Component* '}';

Component:
    ListView | DetailView | FormView;

ListView:
    'list' query=[Query:QualifiedName]
    'as' projection=[Projection:QualifiedName] ('{' picks+=[ProjectionField:Ident] (',' picks+=[ProjectionField:Ident])* '}')?
    ('actions' actions+=[Action:QualifiedName] (',' actions+=[Action:QualifiedName])*)?;

DetailView:
    'detail' projection=[Projection:QualifiedName]
    ('{' picks+=[ProjectionField:Ident] (',' picks+=[ProjectionField:Ident])* '}')?
    ('actions' actions+=[Action:QualifiedName] (',' actions+=[Action:QualifiedName])*)?;

FormView:
    'form' submits=[Submittable:QualifiedName];

type Submittable = Action | UseCase;

Navigation:
    'navigation' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('shows' shows=(TEXT_BLOCK | STRING))? '{' items+=NavItem* '}';

NavItem:
    label=STRING ('icon' icon=STRING)? '->' page=[Page:QualifiedName] ('{' children+=NavItem* '}')?;

Flow:
    'flow' name=Ident 'for' usecase=[UseCase:QualifiedName] relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('shows' shows=(TEXT_BLOCK | STRING))?
    '{' pages+=[Page:QualifiedName] ('->' pages+=[Page:QualifiedName])* '}';

Messages:
    'messages' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? ('shows' shows=(TEXT_BLOCK | STRING))? '{' entries+=Message* '}';

Message:
    key=QualifiedName '=' text=STRING;

// Layout, outside the five layers: how pages are arranged for people. It names pages and navigations; only a layout
// `in` it names it, so a model stays valid without its layouts. Without `for` it arranges every page of its module.
// A layout `in` another has that layout's areas, arrangement and sizes and restates what differs.

Layout:
    'layout' name=Ident ('for' pages+=[Page:QualifiedName] (',' pages+=[Page:QualifiedName])*)? ('in' parent=[Layout:QualifiedName])? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? '{'
        (areas+=Area | arrangements+=Arrangement | placements+=Placement | shows+=Show | variants+=LayoutVariant)*
    '}';

// A named part of the screen. Its role is a WAI-ARIA landmark; a drawer or a modal floats above the others, tabs show
// its navigations or the areas in it one at a time. An area in it stands inside it, an overlay in an overlay above it.
// An area named like one of the layout, in a size or in a layout `in` another, restates that area.
Area:
    'area' name=Ident ('as' (role=AreaRole Shown? | Shown))? ('grid' columns=NUMBER)? icons?='icons'?
    ('{' (items+=LayoutItem | areas+=Area | arrangements+=Arrangement)* '}')?;

AreaRole returns string:
    'banner' | 'navigation' | 'main' | 'complementary' | 'contentinfo' | 'search';

// A drawer names the edge it slides in from, left without one.
fragment Shown:
    shown=('modal' | 'tabs') | shown='drawer' edge=('left' | 'right' | 'top' | 'bottom')?;

LayoutItem:
    'navigation' navigation=[Navigation:QualifiedName];

// Where the areas stand: one row per line, each a string of area names, `.` for an empty cell. An area named in
// several cells spans them.
Arrangement:
    'arrange' '{' rows+=ArrangedRow* '}';

ArrangedRow:
    cells=STRING;

// The parts follow the page's components in their order; each spans that many columns of the grid or stands in an area.
Placement:
    'place' page=[Page:QualifiedName] '{' parts+=PlacedPart* '}';

PlacedPart:
    kind=('list' | 'detail' | 'form') ('span' span=NUMBER | 'in' area=Ident);

// The pages that open in that area and not in main.
Show:
    'show' pages+=[Page:QualifiedName] (',' pages+=[Page:QualifiedName])* 'in' area=Ident;

// The layout on a screen of that size: each area restates the layout's area of that name.
LayoutVariant:
    'when' size=('narrow' | 'medium' | 'wide') '{' (areas+=Area | arrangements+=Arrangement)* '}';

// Evolution

Migration:
    'migration' name=Ident ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? '{' steps+=MigrationStep* '}';

// Targets are paths inside the migration's module, as they were before the step.
MigrationStep:
    {infer RenameStep} 'rename' target=QualifiedName '->' newName=Ident
    | {infer RetypeStep} 'retype' target=QualifiedName ':' oldType=TypeRef '->' newType=TypeRef
    | {infer RemoveStep} 'remove' target=QualifiedName;

// Scenarios, outside the five layers: an example of behavior that `appling check` runs in the simulator
// and every target generates as a test. Given rows, as an actor, when a call, then what holds; further steps
// follow in order on the same rows, each as the actor before it unless it names one. A scenario without `when` is a
// story the model does not cover yet.

Scenario:
    'scenario' name=Ident relevance=Relevance? ('title' title=STRING)? ('describe' describe=(TEXT_BLOCK | STRING))? '{'
        ('given' '{' fixtures+=Fixture* '}')?
        actor=ScenarioActor?
        ('when' call=Call ScenarioThen steps+=ScenarioStep*)?
    '}';

ScenarioStep:
    actor=ScenarioActor? 'when' call=Call ScenarioThen;

fragment ScenarioThen:
    'then' (fails?='fails' error=[ErrorDecl:Ident]? | refused?='refused' | '{' checks+=Check* '}');

// A row the scenario starts with; the name binds it for later rows, the call and the checks.
Fixture:
    (name=Ident '=')? 'create' entity=[Entity:QualifiedName] '{' (assignments+=Assignment (',' assignments+=Assignment)*)? '}';

// The actor the call runs as, a declared actor or a role one of them holds, with values for its fields.
ScenarioActor:
    'as' persona=[Persona:QualifiedName] ('{' (assignments+=Assignment (',' assignments+=Assignment)*)? '}')?;

type Persona = Actor | Role;

Check:
    Expectation | Emitted;

Expectation:
    condition=Expr;

Emitted:
    'emitted' event=[Event:QualifiedName] ('{' (assignments+=Assignment (',' assignments+=Assignment)*)? '}')?;

// Expressions: a CEL subset

Expr:
    OrExpr;

OrExpr infers Expr:
    AndExpr ({infer BinaryExpr.left=current} op='||' right=AndExpr)*;

AndExpr infers Expr:
    RelExpr ({infer BinaryExpr.left=current} op='&&' right=RelExpr)*;

RelExpr infers Expr:
    AddExpr ({infer BinaryExpr.left=current} op=('==' | '!=' | '<=' | '>=' | '<' | '>' | 'in') right=AddExpr)?;

AddExpr infers Expr:
    MulExpr ({infer BinaryExpr.left=current} op=('+' | '-') right=MulExpr)*;

MulExpr infers Expr:
    PrefixExpr ({infer BinaryExpr.left=current} op=('*' | '/' | '%') right=PrefixExpr)*;

PrefixExpr infers Expr:
    {infer UnaryExpr} op=('!' | '-') operand=PrefixExpr
    | PostfixExpr;

PostfixExpr infers Expr:
    PrimaryExpr (
        {infer MemberExpr.receiver=current} '.' member=Ident (call?='(' (args+=Expr (',' args+=Expr)*)? ')')?
        | {infer IndexExpr.receiver=current} '[' index=Expr ']'
    )*;

PrimaryExpr infers Expr:
    '(' Expr ')'
    | {infer ListExpr} '[' (items+=Expr (',' items+=Expr)*)? ']'
    | {infer StringExpr} value=STRING
    | {infer NumberExpr} value=NUMBER
    | {infer BoolExpr} value=('true' | 'false')
    | {infer NullExpr} 'null'
    | {infer NameExpr} name=Ident (call?='(' (args+=Expr (',' args+=Expr)*)? ')')?;

// Names

QualifiedName returns string:
    Ident ('.' Ident)*;

// Keywords that are also valid names, so fields like `state` or `order` stay legal.
Ident returns string:
    ID | 'state' | 'input' | 'value' | 'from' | 'to' | 'on' | 'for' | 'step' | 'list' | 'detail'
    | 'form' | 'route' | 'run' | 'actions' | 'fields' | 'role' | 'event' | 'action' | 'query'
    | 'page' | 'timeout' | 'sort' | 'when' | 'create' | 'read' | 'update' | 'delete' | 'per'
    | 'flow' | 'actor' | 'tenant' | 'set' | 'op' | 'human' | 'system' | 'thirdparty' | 'by' | 'asc'
    | 'desc' | 'remove' | 'rename' | 'retype' | 'roles' | 'second' | 'minute' | 'hour' | 'link'
    | 'core' | 'supporting' | 'peripheral' | 'internal' | 'default' | 'limit' | 'messages' | 'migration' | 'is' | 'does' | 'title' | 'describe' | 'holds' | 'handles' | 'serves' | 'shows' | 'auth'
    | 'setting' | 'secret' | 'sensitive' | 'scenario' | 'given' | 'then' | 'fails' | 'refused'
    | 'layout' | 'area' | 'arrange' | 'show' | 'banner' | 'complementary' | 'contentinfo' | 'search' | 'drawer' | 'modal' | 'main' | 'grid' | 'place' | 'span'
    | 'narrow' | 'medium' | 'wide' | 'icons' | 'icon' | 'tabs' | 'left' | 'right' | 'top' | 'bottom';

hidden terminal WS: /\s+/;
terminal ID: /[_a-zA-Z][\w]*/;
terminal NUMBER returns number: /[0-9]+(\.[0-9]+)?/;
// A text block: raw lines between triple quotes, common indentation stripped. Listed before STRING so `"""` is not read as `""`.
terminal TEXT_BLOCK: /"""[\s\S]*?"""/;
terminal STRING: /"(\\.|[^"\\])*"/;

hidden terminal ML_COMMENT: /\/\*[\s\S]*?\*\//;
hidden terminal SL_COMMENT: /\/\/[^\n\r]*/;
