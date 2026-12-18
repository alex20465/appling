import { readLibraryModule, writeLibraryModule, type LibraryRelease } from '@appling/codegen';

/** Validates the project after modules were added; returns the exit code. */
export type Check = (dir: string) => Promise<number>;

/** appling add <module[@version]>...: downloads library modules into the project, then checks it. */
export async function add(args: string[], check: Check): Promise<number> {
    if (!args.length || args.some(a => a.startsWith('-'))) {
        console.error('Usage: appling add <module[@version]>...');
        return 2;
    }
    const releases = await fetchModules(args);
    return releases ? placeModules('.', releases, check) : 1;
}

/** Every release, or undefined after printing why one could not be fetched. */
export async function fetchModules(specs: string[]): Promise<LibraryRelease[] | undefined> {
    try {
        return await Promise.all(specs.map(spec => readLibraryModule(spec)));
    } catch (error) {
        console.error((error as Error).message);
        return undefined;
    }
}

/** Writes the releases into the project and checks it: an invalid combination stays written and exits 1. */
export async function placeModules(dir: string, releases: LibraryRelease[], check: Check): Promise<number> {
    try {
        for (const release of releases) {
            for (const file of writeLibraryModule(dir, release)) console.log(`Added ${release.name}@${release.version} as ${file}`);
        }
    } catch (error) {
        console.error((error as Error).message);
        return 1;
    }
    return check(dir);
}
