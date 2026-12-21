import type { AgentSession } from '@appling/ai';
import type { GraphDiff } from '@appling/model/diff';
import type { LiveChanges } from './live.js';
import type { ChangedFile, Revision } from './review.js';
import type { Snapshot, ViewSettings } from './snapshot.js';
import type { ModelView } from '@appling/viz/views';

/**
 * The side panels for a host that draws some itself (the VS Code extension's Changes and Filter views in its sidebar,
 * and the views of the model in its Projects view instead of the client's rail): the client sends what they show
 * (`PanelState`) after every change and does what they ask (`PanelAction`).
 */
export const PANELS = ['inspector', 'changes', 'review', 'code', 'tasks'] as const;
export type PanelName = typeof PANELS[number];

export interface PanelState {
    /** The snapshot without the file texts. */
    snapshot: Omit<Snapshot, 'files'> & { files: { uri: string, path: string }[] };
    /** The selected element or sub-anchor address. */
    selected?: string;
    live?: LiveChanges;
    sessions: AgentSession[];
    /** The view settings, among them the filters (`tier`, `hidden`, `hiddenModules`), and the view of the model on screen. */
    view: ViewSettings;
    modelView: ModelView;
    /** The review: whether it marks the canvas (`on` and `marked`), the revision compared with and its result. */
    review: { on: boolean, rev: string, marked: boolean, revisions: Revision[], result?: PanelReview };
}

/** The session that claimed an element or one of its parents, as `overlaps` of `@appling/ai` decides. */
export function claimOf(sessions: AgentSession[], qn: string): AgentSession | undefined {
    return sessions.find(s => s.claims.elements.some(c => c === qn || qn.startsWith(`${c}.`) || c.startsWith(`${qn}.`)));
}

export type PanelReview = { ok: true, commit: string, diff: GraphDiff, files: ChangedFile[] } | { ok: false, error: string };

export type PanelAction =
    | { type: 'select', qn: string }
    /** Selects an element under the settings that draw it, as a found one. */
    | { type: 'reveal', qn: string }
    /** Shows a view of the model. */
    | { type: 'show', view: ModelView }
    /** Sets the filters of the views. */
    | { type: 'filter', tier?: ViewSettings['tier'], hidden?: string[], hiddenModules?: string[] }
    /** Puts the cursor into the search field. */
    | { type: 'search' }
    /** The text diff of an element the review marks, from the revision. */
    | { type: 'textDiff', qn: string }
    | { type: 'review', on?: boolean, rev?: string, marked?: boolean };
