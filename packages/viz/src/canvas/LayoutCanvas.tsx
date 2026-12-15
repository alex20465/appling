import { useState } from 'react';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { regionsOf, type LayoutRegion, type LayoutView, type ScreenSize } from '../views.js';
import { qualifiedOptions, Select } from './Select.js';

interface LayoutProps {
    layouts: LayoutView[];
    selected?: string;
    onSelect(qn: string): void;
}

/**
 * A layout as a plan of its areas: the regions with their names and the navigations they hold, the body parts of
 * main and the components of one page as blocks on the grid, as declared or on a screen size the layout changes.
 * An area selects its navigation, or the layout when it holds none; a block selects the page.
 */
export function LayoutCanvas({ layouts, selected, onSelect }: LayoutProps) {
    const [picked, setPicked] = useState<string>();
    const [shown, setShown] = useState<string>();
    const [at, setAt] = useState<ScreenSize>();
    const layout = layouts.find(l => l.qn === picked) ?? layouts.find(l => l.qn === selected || l.pages.some(p => p.qn === selected)) ?? layouts[0];
    const page = layout.pages.find(p => p.qn === shown) ?? layout.pages.find(p => p.qn === selected) ?? layout.pages[0];
    const size = layout.sizes.find(s => s.size === at)?.size;
    const regions = regionsOf(layout, size);
    const region = (kind: LayoutRegion['kind']) => regions.find(r => r.kind === kind);
    const names = (holder: { menus: string[] }) => holder.menus.map(qn => qn.split('.').at(-1)).join(', ');
    /** One area of the plan: its name, the navigations it holds, and a press that selects the first of them. */
    const area = (name: string, holder: { menus: string[] } | undefined, className: string) => holder && (
        <button className={`plan-area ${className}${[layout.qn, ...holder.menus].includes(selected ?? '') ? ' selected' : ''}`} title={holder.menus.map(qn => `navigation ${qn}`).join(', ') || `layout ${layout.qn}`} onClick={() => onSelect(holder.menus[0] ?? layout.qn)}>
            <b>{name}</b>
            {holder.menus.length > 0 && <span>{names(holder)}</span>}
        </button>
    );
    const sider = region('sider');
    const main = region('main');
    const columns = main?.columns ?? 1;
    return (
        <div className="plan">
            <div className="plan-bar">
                {layouts.length > 1 && <Select className="plan-picker" value={layout.qn} options={qualifiedOptions(layouts.map(l => l.qn))} label="Layout" showLabel onChange={next => { setPicked(next); setShown(undefined); }} />}
                {layout.sizes.length > 0 && (
                    <ToggleGroup className="mock-sizes" aria-label="Screen size" value={[size ?? 'declared']} onValueChange={([next]) => setAt(layout.sizes.find(s => s.size === next)?.size)}>
                        <Toggle value="declared">As declared</Toggle>
                        {layout.sizes.map(s => <Toggle key={s.size} value={s.size}>When {s.size}</Toggle>)}
                    </ToggleGroup>
                )}
                {layout.pages.length > 1 && (
                    <span className="plan-pages">
                        {layout.pages.map(p => <button key={p.qn} title={`page ${p.qn}`} aria-pressed={p === page} onClick={() => setShown(p.qn)}>{p.label}</button>)}
                    </span>
                )}
            </div>
            <div className={`plan-frame${size ? ` ${size}` : ''}`}>
                {area('header', region('header'), 'header')}
                <div className="plan-body">
                    {area(sider?.drawer ? 'drawer' : sider?.icons ? 'sider, icons' : 'sider', sider, `sider${sider?.drawer ? ' drawer' : ''}${sider?.icons ? ' icons' : ''}`)}
                    <div className="plan-main">
                        <button className={`plan-name${layout.qn === selected ? ' selected' : ''}`} title={`layout ${layout.qn}`} onClick={() => onSelect(layout.qn)}><b>main</b><span>{columns} {columns === 1 ? 'column' : 'columns'}</span></button>
                        {main?.parts.filter(p => p.kind === 'tabs').map(p => area('tabs', p, 'tabs'))}
                        <div className="plan-inner">
                            {main?.parts.filter(p => p.kind === 'sider').map(p => area('sider', p, 'sider'))}
                            <div className="plan-parts" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                                {page?.parts.map((p, i) => (
                                    <button key={i} className={`plan-area part${page.qn === selected ? ' selected' : ''}`} style={{ gridColumn: `span ${Math.min(p.span ?? columns, columns)}` }} title={`page ${page.qn}`} onClick={() => onSelect(page.qn)}>
                                        <b>{p.kind}</b>
                                        <span>span {Math.min(p.span ?? columns, columns)}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
                {area('footer', region('footer'), 'footer')}
            </div>
        </div>
    );
}
