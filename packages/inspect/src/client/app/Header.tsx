import { Glyph, Select, Tip } from '@appling/viz/canvas';
import type { ViewSettings } from '../../shared/snapshot.js';
import { Search } from '../search/Search.js';
import { useWorkspace } from './workspace.js';

/** How much of the model the views draw, from what the business runs on down to everything. */
const RELEVANCE_OPTIONS = [
    { value: 'core', label: 'Core', hint: 'what the business runs on' },
    { value: 'supporting', label: 'Supporting', hint: 'and what it needs' },
    { value: 'peripheral', label: 'Peripheral', hint: 'and housekeeping' },
    { value: 'internal', label: 'Everything', hint: 'and internals' }
];

/** The bar over every page: the workspace, the pending release, the search, how much of the model shows and whether it is valid. */
export function Header() {
    const { snapshot, index, release, pending, steps, view, select, find, changeView } = useWorkspace();
    const errors = snapshot.errors;
    return (
        <header className="bar">
            <img src="/appling-icon.svg" alt="" width={20} height={20} />
            <strong>Appling</strong>
            <span className="muted">{decodeURIComponent(snapshot.root.replace('file://', ''))}</span>
            {release && (
                <button className="release" onClick={() => pending[0] && select(pending[0].qn)} disabled={!pending.length}>
                    release {release.version} · {steps} migration step(s) since
                </button>
            )}
            <Search index={index} onPick={find} />
            <Select className="relevance-pick" value={view.relevance ?? 'internal'} options={RELEVANCE_OPTIONS} label="Show" showLabel align="end" onChange={level => changeView({ ...view, relevance: level as ViewSettings['relevance'] })} />
            <Tip side="bottom" text={errors.length ? <><b>{errors.length} error(s)</b>{errors.slice(0, 5).map((error, i) => <span key={i}>{error}</span>)}</> : <b>The model is valid</b>}>
                <span className={errors.length ? 'errors' : 'ok'} role="status" tabIndex={0} aria-label={errors.length ? `${errors.length} error(s)` : 'The model is valid'}>
                    <Glyph name={errors.length ? 'triangle-alert' : 'circle-check'} />{errors.length || ''}
                </span>
            </Tip>
        </header>
    );
}
