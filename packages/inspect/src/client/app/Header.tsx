import { Glyph, Tip } from '@appling/viz/canvas';
import { Search } from '../search/Search.js';
import { useWorkspace } from './workspace.js';

/** The bar over every page: the workspace, the pending release, the search and whether it is valid. */
export function Header() {
    const { snapshot, index, release, pending, steps, select, find } = useWorkspace();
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
            <Tip side="bottom" text={errors.length ? <><b>{errors.length} error(s)</b>{errors.slice(0, 5).map((error, i) => <span key={i}>{error}</span>)}</> : <b>The model is valid</b>}>
                <span className={errors.length ? 'errors' : 'ok'} role="status" tabIndex={0} aria-label={errors.length ? `${errors.length} error(s)` : 'The model is valid'}>
                    <Glyph name={errors.length ? 'triangle-alert' : 'circle-check'} />{errors.length || ''}
                </span>
            </Tip>
        </header>
    );
}
