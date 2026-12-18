import type { MapContext, Step } from '@appling/codegen';
import type { GraphNode, TypeData } from '@appling/model';
import { lastOf } from './elixir.js';
import { app, children, leftToCode, moduleName, pascal, snake } from './naming.js';

/** The environment variable of an external's key: `<EXTERNAL>_<KEY>` in SCREAMING_SNAKE (`CLERK_SECRET_KEY`). */
export function envName(key: GraphNode): string {
    return `${snake(externalOf(key))}_${snake(lastOf(key.qn))}`.toUpperCase();
}

function externalOf(key: GraphNode): string {
    return lastOf(key.qn.slice(0, key.qn.lastIndexOf('.')));
}

/**
 * A setting or secret is read from the environment in `config/runtime.exs`, under the external's
 * module (`Application.get_env(:shop, Shop.Sales.Clerk)[:secret_key]`), and listed in `.env.example`.
 * A missing setting is `nil` (`false` for a `Bool`); a missing secret stops the app at startup (`System.fetch_env!`).
 */
export function externalKeySteps(key: GraphNode, context: MapContext): Step[] {
    const name = envName(key);
    const type = (key.data.type as TypeData).primitive;
    const line = context.render('config/runtime-key.exs.njk', { app: app(context), module: `${moduleName(key.module, context)}.${externalOf(key)}`, key: lastOf(key.qn), env: name, type, secret: key.data.kind === 'secret' });
    return envSteps(name, line, { kind: key.data.kind, external: externalOf(key), describe: key.data.describe ? String(key.data.describe).replace(/\s+/g, ' ').trim() : '' }, context);
}

/** The key the sensitive fields are encrypted with: a secret like those of the vendors. */
export const FIELD_KEY = 'FIELD_ENCRYPTION_KEY';

export function isSensitive(field: GraphNode): boolean {
    return ((field.data.modifiers ?? []) as string[]).includes('sensitive');
}

export function hasSensitive(context: MapContext): boolean {
    return context.graph.nodes.some(n => n.kind === 'Field' && isSensitive(n));
}

/** The module that hands the keys of the sensitive fields to Ash's `:encrypted` type, `<App>.Keys`. */
export function keysModule(context: MapContext): string {
    return `${pascal(app(context))}.Keys`;
}

/**
 * What the sensitive fields need: the keys module of Ash's `:encrypted` type and the key, read from the
 * environment in `config/runtime.exs`, so the app stops at startup without it. Empty for a model without sensitive fields.
 */
export function encryptionSetup(context: MapContext): Step[] {
    if (!hasSensitive(context)) return [];
    const data = { app: app(context), module: keysModule(context), env: FIELD_KEY };
    return [
        { kind: 'template', file: `lib/${app(context)}/keys.ex`, write: () => `${context.render('resources/keys.ex.njk', data)}\n` },
        ...envSteps(FIELD_KEY, context.render('config/runtime-field-key.exs.njk', data), { kind: 'secret', external: 'the sensitive fields', describe: '32 random bytes as Base64 (openssl rand -base64 32); losing it loses their data' }, context)
    ];
}

function envSteps(name: string, line: string, entry: { kind: unknown, external: string, describe: string }, context: MapContext): Step[] {
    return [
        {
            kind: 'template', phase: 2, file: 'config/runtime.exs', write: existing => {
                const text = existing ?? `${context.render('config/runtime.exs.njk', {})}\n`;
                return text.includes(line) ? text : `${text.trimEnd()}\n\n${line}\n`;
            }
        },
        {
            kind: 'template', phase: 2, file: '.env.example', write: existing => {
                if (existing?.split('\n').includes(`${name}=`)) return existing;
                const head = existing ?? context.render('config/env.example.njk', {});
                const about = context.render('config/env-key.njk', { ...entry, env: name });
                return `${head.trimEnd()}\n\n${about}\n`;
            }
        }
    ];
}

/**
 * Placeholder values for every secret, for the generator's own commands that load the settings
 * (which stop without them). Empty when the model has no secrets.
 */
export function secretPlaceholders(context: MapContext): { env?: Record<string, string> } {
    const secrets = context.graph.nodes.filter(n => n.kind === 'ExternalKey' && n.data.kind === 'secret');
    const fieldKey = hasSensitive(context) ? [[FIELD_KEY, Buffer.alloc(32).toString('base64')]] : [];
    if (!secrets.length && !fieldKey.length) return {};
    return { env: Object.fromEntries([...secrets.map(key => [envName(key), (key.data.type as TypeData).primitive === 'Int' ? '0' : 'placeholder']), ...fieldKey]) };
}

/** The vendor side of an interface: the webhook endpoints to register, the tokens to issue for `auth ... from`. */
export function vendorTasks(api: GraphNode, context: MapContext): Step[] {
    const tasks: Step[] = [];
    const name = lastOf(api.qn);
    if (api.data.protocol === 'webhook') {
        const vendor = api.data.source ? lastOf(api.data.source as string) : 'the vendor';
        for (const endpoint of children(api, context, 'Endpoint')) {
            const target = lastOf(endpoint.data.target as string);
            tasks.push(leftToCode(`register ${endpoint.data.verb} ${endpoint.data.path} as a webhook at ${vendor} for the events ${target} handles`));
            tasks.push(leftToCode(`receive ${endpoint.data.verb} ${endpoint.data.path} from ${vendor} for ${name}: verify the signature, then call ${target}`));
        }
    }
    if (api.data.authBy) {
        const roles = context.graph.nodes.filter(n => n.kind === 'Role').map(r => lastOf(r.qn));
        tasks.push(leftToCode(`set up ${lastOf(api.data.authBy as string)} to issue ${api.data.auth} tokens for ${name}${roles.length ? ` with a role claim naming ${roles.join(', ')}` : ''}`));
    }
    return tasks;
}
