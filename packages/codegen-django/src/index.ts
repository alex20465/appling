import { fileURLToPath } from 'node:url';
import type { CodegenExtension, MapContext, Step } from '@appling/codegen';
import { interfaceSteps } from './api.js';
import { migrationSteps } from './migrations.js';
import { messagesSteps, navigationSteps, pageSteps } from './pages.js';
import { layoutSteps } from './layout.js';
import { externalSteps, projectionFieldSteps, projectionSteps, querySteps, useCaseSteps } from './application.js';
import { actionSteps, errorSteps, eventSteps, jobSteps, machineSteps, transitionSteps } from './behavior.js';
import { hasKind, task } from './files.js';
import { scenarioSteps } from './scenario-tests.js';
import { actorSteps, entityPolicySteps, policySteps, roleSteps, tenantSteps } from './access.js';
import { externalKeySteps, fieldKeySteps, hasSensitive, secretPlaceholders } from './vendors.js';
import { entitySteps, enumSteps, fieldSteps, installApp, invariantSteps, moduleSteps, valueSteps } from './models.js';

const DJANGO = 'django~=6.1.0';
const REST_FRAMEWORK = 'djangorestframework~=3.16';
const RULES = 'rules~=3.5';
const ENCRYPTED_FIELDS = 'django-fernet-encrypted-fields~=0.4.0';

const extension: CodegenExtension = {
    name: '@appling/codegen-django',
    templates: fileURLToPath(new URL('../templates', import.meta.url)),
    test: ['uv', 'run', 'python', 'manage.py', 'test'],
    syncExclude: ['*/migrations/**', '.venv/**', '**/__pycache__/**', 'db.sqlite3', 'uv.lock'],
    prerequisites: [{ name: 'uv', command: ['uv', '--version'], expect: /^uv \d+\.\d+/, hint: 'install uv (https://docs.astral.sh/uv/) to manage the Python project' }],
    setup,
    migrate: migrationSteps,

    steps(node, context) {
        switch (node.kind) {
            case 'Module': return moduleSteps(node, context);
            case 'Enum': return enumSteps(node, context);
            case 'ValueType': return valueSteps(node, context);
            case 'Entity': return [...entitySteps(node, context), ...entityPolicySteps(node, context)];
            case 'Field': return fieldSteps(node, context);
            case 'Invariant': return invariantSteps(node, context);
            case 'Policy': return policySteps(node, context);
            case 'Event': return eventSteps(node, context);
            case 'Action': return actionSteps(node, context);
            case 'ErrorDecl': return errorSteps(node, context);
            case 'Machine': return machineSteps(node, context);
            case 'Transition': return transitionSteps(node, context);
            case 'Job': return jobSteps(node, context);
            case 'Query': return querySteps(node, context);
            case 'Projection': return projectionSteps(node, context);
            case 'ProjectionField': return projectionFieldSteps(node, context);
            case 'External': return externalSteps(node, context);
            case 'ExternalKey': return externalKeySteps(node, context);
            case 'UseCase': return useCaseSteps(node, context);
            case 'Interface': return interfaceSteps(node, context);
            case 'Page': return pageSteps(node, context);
            case 'Navigation': return navigationSteps(node, context);
            case 'Layout': return layoutSteps(node, context);
            case 'Messages': return messagesSteps(node, context);
            case 'Flow': return [task(`guide people through ${((node.data.pages ?? []) as string[]).map(p => p.split('.').pop()).join(', ')} for the use case ${String(node.data.usecase).split('.').pop()}, for example with links between the pages`)];
            case 'EnumLiteral':
            case 'Param':
            case 'SetEffect':
            case 'CreateEffect':
            case 'EmitEffect':
            case 'ForEffect':
            case 'UpdateEffect':
            case 'DeleteEffect':
            case 'ExternalOperation':
            case 'Endpoint':
                return [];
            case 'Role': return roleSteps(node, context);
            case 'Actor': return actorSteps(node, context);
            case 'Tenant': return tenantSteps(node, context);
            case 'Scenario': return node.data.call ? scenarioSteps(node, context) : [];
            default: return undefined;
        }
    }
};

export default extension;

function setup(context: MapContext): Step[] {
    const api = hasKind(context, 'Projection', 'Interface');
    const sensitive = hasSensitive(context);
    return [
        { kind: 'command', run: ['uv', 'init', '--bare', '--name', context.name], creates: ['pyproject.toml'] },
        { kind: 'command', run: ['uv', 'add', DJANGO, ...(api ? [REST_FRAMEWORK] : []), ...(hasKind(context, 'Role', 'Actor') ? [RULES] : []), ...(sensitive ? [ENCRYPTED_FIELDS] : [])], creates: ['uv.lock'] },
        { kind: 'command', run: ['uv', 'run', 'django-admin', 'startproject', 'config', '.'], creates: ['manage.py', 'config/'] },
        ...(api ? [installApp('rest_framework')] : []),
        ...(sensitive ? fieldKeySteps(context) : []),
        { kind: 'command', run: ['uv', 'run', 'python', 'manage.py', 'makemigrations'], phase: 3, ...secretPlaceholders(context) }
    ];
}
