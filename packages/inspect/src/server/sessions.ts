import { sessionTitle, type IdeHost } from '@appling/ai';

/** What the inspector client last reported it shows. */
export interface ClientContext {
    selection?: string;
    view?: Record<string, unknown>;
    /** The agent session whose view (visual tools) the canvas shows, when the user opened one. */
    watching?: string;
}

/**
 * The host of this server's sessions: the context is the client's report; actions go to every open client over
 * `/events` as `{ type: 'act', session, color, ...action }`.
 */
export function ideHost(root: string, client: ClientContext, clients: () => number, broadcast: (message: unknown) => void): IdeHost {
    return {
        async context(session) {
            return {
                repo: root, workspace: session.workspace,
                tab: { id: session.id, title: sessionTitle(session), status: session.status, active: false },
                ...client
            };
        },
        async act(session, action) {
            if ((action.action === 'open' || action.action === 'reveal') && !action.elements?.length && !action.file) {
                return { ok: false, reason: `${action.action} needs elements or a file.` };
            }
            if (action.action === 'highlight' && !action.elements) return { ok: false, reason: 'highlight needs elements; an empty list clears them.' };
            broadcast({ type: 'act', session: session.id, color: session.color, ...action });
            return clients() ? { ok: true } : { ok: false, reason: 'No inspector is open.' };
        }
    };
}
