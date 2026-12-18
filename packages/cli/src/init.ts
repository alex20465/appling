import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { cancel, confirm, intro, isCancel, log, multiselect, outro, select, text } from '@clack/prompts';
import { addTarget, CONFIG, ignore, projectRoot, searchLibrary, STACKS, type Stack } from '@appling/codegen';
import { findApplingFiles } from '@appling/model';
import { fetchModules, placeModules, type Check } from './add.js';

/** Referenced from node_modules, never copied, so updating @appling/ai updates what every agent reads. */
const RULES = 'node_modules/@appling/ai/rules/appling.md';
const SKILLS = 'node_modules/@appling/ai/skills';
const SERVER = { command: 'npx', args: ['appling-mcp', '.'] };
const READ_RULES = `This application is modeled in Appling. Read ${RULES} and follow it before any work.`;

export const AGENTS = {
    claude: {
        label: 'Claude Code', skills: '.claude/skills', setup(dir: string) {
            updateJson(join(dir, '.mcp.json'), c => { c.mcpServers = { ...c.mcpServers, appling: SERVER }; });
            updateJson(join(dir, '.claude/settings.json'), c => { c.enabledMcpjsonServers = union(c.enabledMcpjsonServers, 'appling'); });
            appendOnce(join(dir, 'CLAUDE.md'), `@${RULES}`);
        }
    },
    codex: {
        label: 'Codex', skills: '.agents/skills', setup(dir: string) {
            appendOnce(join(dir, '.codex/config.toml'), '[mcp_servers.appling]\ncommand = "npx"\nargs = ["appling-mcp", "."]');
            appendOnce(join(dir, 'AGENTS.md'), READ_RULES);
        }
    },
    opencode: {
        label: 'OpenCode', skills: '.agents/skills', setup(dir: string) {
            updateJson(join(dir, 'opencode.json'), c => {
                c.$schema ??= 'https://opencode.ai/config.json';
                c.mcp = { ...c.mcp, appling: { type: 'local', command: [SERVER.command, ...SERVER.args], enabled: true } };
                c.instructions = union(c.instructions, RULES);
            });
        }
    },
    gemini: {
        label: 'Gemini CLI', skills: '.agents/skills', setup(dir: string) {
            updateJson(join(dir, '.gemini/settings.json'), c => { c.mcpServers = { ...c.mcpServers, appling: SERVER }; });
            appendOnce(join(dir, 'GEMINI.md'), `@./${RULES}`);
        }
    },
    antigravity: {
        label: 'Antigravity CLI', skills: '.agents/skills', setup(dir: string) {
            updateJson(join(dir, '.agents/mcp_config.json'), c => { c.mcpServers = { ...c.mcpServers, appling: SERVER }; });
            appendOnce(join(dir, 'AGENTS.md'), READ_RULES);
        }
    }
};

export { STACKS, type Stack };

export type Agent = keyof typeof AGENTS;
/** `codegen: false` disables code generation in `appling.config.json`; a stack is then ignored. */
export interface InitOptions { name: string; agents: Agent[]; stack?: Stack; codegen?: boolean; /** Library modules to start with, such as crm or crm@1.2. */ modules?: string[] }

const NAME = /^[a-z][a-z0-9_-]*$/;
const NAME_HINT = 'lower case letters, digits, "-" and "_", starting with a letter';

/** appling init [folder] [--name <name>] [--agents <a,b>] [--stack <stack|none> | --no-codegen] [--with <a,b>]: asks for what the flags leave open. */
export async function init(args: string[], check: Check): Promise<number> {
    let flags;
    try {
        flags = parseArgs({ args, allowPositionals: true, allowNegative: true, options: { name: { type: 'string' }, agents: { type: 'string' }, stack: { type: 'string' }, codegen: { type: 'boolean' }, with: { type: 'string' } } });
    } catch (error) {
        console.error((error as Error).message);
        return 2;
    }
    const dir = resolve(flags.positionals[0] ?? '.');
    const given = {
        name: flags.values.name,
        agents: flags.values.agents?.split(',').map(a => a.trim()),
        stack: flags.values.stack,
        codegen: flags.values.codegen,
        modules: flags.values.with?.split(',').map(m => m.trim()).filter(Boolean)
    };
    const invalid = [
        given.name !== undefined && !NAME.test(given.name) && `--name: use ${NAME_HINT}`,
        given.agents?.some(a => !(a in AGENTS)) && `--agents: choose from ${Object.keys(AGENTS).join(', ')}`,
        given.stack !== undefined && given.stack !== 'none' && !(given.stack in STACKS) && `--stack: choose from ${Object.keys(STACKS).join(', ')}, none`,
        given.codegen === false && given.stack !== undefined && '--no-codegen: leave out --stack'
    ].filter(Boolean);
    if (invalid.length) {
        invalid.forEach(line => console.error(line));
        return 2;
    }
    const complete = given.name !== undefined && given.agents !== undefined && (given.stack !== undefined || given.codegen === false);
    if (!complete && !process.stdin.isTTY) {
        console.error('Not interactive: pass --name, --agents and --stack or --no-codegen.');
        return 2;
    }
    const options = complete
        ? { name: given.name!, agents: given.agents as Agent[], stack: given.stack === 'none' ? undefined : given.stack as Stack, codegen: given.codegen, modules: given.modules }
        : await ask(dir, given);
    if (!options) return 1;
    const releases = await fetchModules(options.modules ?? []);
    if (!releases) return 1;

    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, 'package.json'))) writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: options.name, private: true }, null, 2) + '\n');
    const packages = ['@appling/cli', '@appling/ai', ...(options.stack && options.codegen !== false ? [STACKS[options.stack]] : [])];
    const manager = packageManager(dir);
    const root = checkout();
    if (root && manager === 'bun') console.warn(`bun cannot link the packages of ${root}; installing them from the registry.`);
    const linked = root && manager !== 'bun' ? root : undefined;
    if (linked) console.log(`Linking ${packages.join(', ')} from ${linked}; build them there with pnpm build.`);
    const install = spawnSync(manager, [...(manager === 'npm' ? ['install', '--save-dev'] : ['add', '-D']), ...packages.map(p => spec(p, manager, linked))],
        { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
    if (install.status !== 0) {
        console.error(`Installing ${packages.join(' ')} with ${manager} failed.`);
        return 1;
    }
    scaffold(dir, options);
    const checked = releases.length ? await placeModules(dir, releases, check) : 0;
    console.log(`Appling is set up for ${options.agents.map(a => AGENTS[a].label).join(', ')}. Start your agent in ${relative(process.cwd(), dir) || 'this folder'} and describe the application you want.`);
    return checked;
}

/** Writes the model, the generate target (or disables code generation) and each agent's wiring. Safe to run again: existing settings are kept. */
export function scaffold(dir: string, { name, agents, stack, codegen }: InitOptions): void {
    const module = name.replace(/-/g, '_');
    if (codegen === false) updateJson(join(dir, CONFIG), c => { c.codegen = { ...c.codegen, enabled: false }; });
    else if (stack) addTarget(dir, stack, module);
    else if (!existsSync(join(dir, CONFIG))) writeFileSync(join(dir, CONFIG), '{}\n');
    ignore(dir, ['node_modules/', '.appling/view.json']);
    const root = projectRoot(dir);
    if (!existsSync(root) || !findApplingFiles(root).length) {
        mkdirSync(join(root, 'models'), { recursive: true });
        writeFileSync(join(root, 'models', `${module}.appling`), `module ${module} {\n}\n`);
    }
    const skills = readdirSync(join(dir, SKILLS));
    for (const agent of agents) {
        AGENTS[agent].setup(dir);
        for (const skill of skills) link(join(dir, AGENTS[agent].skills, skill), join(dir, SKILLS, skill));
    }
}

async function ask(dir: string, given: { name?: string; agents?: string[]; stack?: string; codegen?: boolean; modules?: string[] }): Promise<InitOptions | undefined> {
    intro('appling init');
    const name = given.name ?? await text({
        message: 'Project name',
        initialValue: NAME.test(basename(dir)) ? basename(dir) : '',
        validate: value => NAME.test(value ?? '') ? undefined : `Use ${NAME_HINT}.`
    });
    if (isCancel(name)) return stop();
    const agents = given.agents ?? await multiselect({
        message: 'Coding agents to connect',
        options: Object.entries(AGENTS).map(([value, agent]) => ({ value, label: agent.label })),
        required: true
    });
    if (isCancel(agents)) return stop();
    const modules = given.modules ?? await chooseModules();
    if (!modules) return stop();
    const codegen = given.stack !== undefined || (given.codegen ?? await confirm({ message: 'Generate code from the model?' }));
    if (isCancel(codegen)) return stop();
    if (!codegen) {
        outro('Installing');
        return { name, agents: agents as Agent[], codegen: false, modules };
    }
    const stack = given.stack ?? await select({
        message: 'Stack to generate the application with',
        options: [...Object.keys(STACKS).map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) })), { value: 'none', label: 'Decide later' }]
    });
    if (isCancel(stack)) return stop();
    outro('Installing');
    return { name, agents: agents as Agent[], stack: stack === 'none' ? undefined : stack as Stack, modules };
}

/** The library's modules to start with, the most used first; none when the library is not reachable, undefined when cancelled. */
async function chooseModules(): Promise<string[] | undefined> {
    const modules = await searchLibrary().catch((error: Error) => {
        log.warn(`${error.message} Starting without library modules.`);
        return [];
    });
    if (!modules.length) return [];
    const chosen = await multiselect({
        message: 'Library modules to start with',
        options: modules.map(m => ({ value: m.name, label: m.name, hint: m.description })),
        required: false
    });
    return isCancel(chosen) ? undefined : chosen;
}

function stop(): undefined {
    cancel('Cancelled.');
    return undefined;
}

/** The checkout of the Appling repository when this CLI runs from it, such as a linked CLI; undefined for an installed one. */
export function checkout(): string | undefined {
    const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
    return existsSync(join(root, 'pnpm-workspace.yaml')) && existsSync(join(root, 'packages/cli/package.json')) ? root : undefined;
}

/**
 * What the package manager installs for a package: from a checkout, its folder there, linked (npm links a folder,
 * pnpm and yarn take `link:`), so the project uses the code of the checkout; else its name, from the registry.
 */
export function spec(name: string, manager: string, root?: string): string {
    const folder = root && join(root, 'packages', name.replace('@appling/', ''));
    if (!folder || !existsSync(join(folder, 'package.json')) || JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).name !== name) return name;
    return manager === 'npm' ? folder : `link:${folder}`;
}

/** The project's lockfile decides, then the package manager that ran init (npx, pnpm dlx, yarn dlx, bunx), else npm. */
function packageManager(dir: string): string {
    const locks: [string, string][] = [['pnpm-lock.yaml', 'pnpm'], ['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['bun.lockb', 'bun'], ['package-lock.json', 'npm']];
    const lock = locks.find(([file]) => existsSync(join(dir, file)));
    if (lock) return lock[1];
    const runner = process.env.npm_config_user_agent?.split('/')[0];
    return runner && ['pnpm', 'yarn', 'bun'].includes(runner) ? runner : 'npm';
}

function updateJson(path: string, change: (json: any) => void): void {
    const json = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    change(json);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify(json, null, 2) + '\n');
}

/** Appends the text unless the file already has its first line. */
function appendOnce(path: string, text: string): void {
    const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
    if (current.includes(text.split('\n')[0])) return;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, current ? `${current.trimEnd()}\n\n${text}\n` : `${text}\n`);
}

function union(list: string[] | undefined, item: string): string[] {
    return [...new Set([...(list ?? []), item])];
}

/** A relative link, so the project can move; a junction on Windows, which needs no privileges. */
function link(path: string, target: string): void {
    try {
        lstatSync(path);
        return;
    } catch {
        mkdirSync(dirname(path), { recursive: true });
        symlinkSync(relative(dirname(path), target), path, 'junction');
    }
}
