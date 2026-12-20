import { useState, type CSSProperties, type ReactNode } from 'react';
import { frameOf, type LayoutRegion, type MenuItem, type Screen, type ScreenFlow, type ScreenPart, type ScreenSize } from '../views.js';
import { Glyph } from './Glyph.js';
import { qualifiedOptions, Select } from './Select.js';
import { Menu } from '@base-ui/react/menu';
import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';

interface ScreenProps {
    flow: ScreenFlow;
    /** The application's name in the app bar. */
    name: string;
    /** The actor whose screens these are, and the others to switch to. */
    actor: string;
    actors: string[];
    selected?: string;
    onActor(actor: string): void;
    onSelect(qn: string): void;
}

/**
 * A clickable mockup of the application as one actor sees it: the navigation opens pages, a list row opens the page
 * that details it, a flow continues to its next page; the parts and buttons select their element of the model. A page
 * with a layout stands in its regions and on its main grid, on the screen size picked above the window.
 */
export function ScreenCanvas({ flow, name, actor, actors, selected, onActor, onSelect }: ScreenProps) {
    const [open, setOpen] = useState<string>();
    const [size, setSize] = useState<ScreenSize>();
    const screen = flow.screens.find(s => s.qn === open) ?? flow.screens.find(s => s.qn === flow.menus[0]?.items[0]?.page) ?? flow.screens[0];
    const go = (page: string) => {
        if (!flow.screens.some(s => s.qn === page)) return;
        setOpen(page);
    };
    const layout = flow.layouts.find(l => l.qn === screen?.layout);
    return (
        <div className="mock">
            <div className="mock-top">
                <span className="mock-url" title="The address of this page">{screen ? sampleRoute(screen.route) : '/'}</span>
                {layout && layout.sizes.length > 0 && (
                    <ToggleGroup className="mock-sizes" aria-label="Screen size" value={[size ?? 'declared']} onValueChange={([next]) => setSize(layout.sizes.find(s => s.size === next)?.size)}>
                        <Toggle value="declared">As declared</Toggle>
                        {layout.sizes.map(s => <Toggle key={s.size} value={s.size}>{human(s.size)}</Toggle>)}
                    </ToggleGroup>
                )}
            </div>
            <MockWindow flow={flow} name={name} screen={screen} size={size} selected={selected} go={go} onSelect={onSelect}
                account={<Select className="mock-account" value={actor} options={qualifiedOptions(actors)} label="Signed in as" align="end" lead={<span className="mock-avatar">{initials(actor)}</span>} onChange={onActor} />} />
        </div>
    );
}

interface WindowProps {
    flow: ScreenFlow;
    name: string;
    /** The page in the window. */
    screen?: Screen;
    /** The screen size the page's layout is drawn for; as declared without one. */
    size?: ScreenSize;
    selected?: string;
    /** The signed in account at the end of the app bar. */
    account?: ReactNode;
    go(page: string): void;
    onSelect(qn: string): void;
}

/** One browser window of the mockup: the app bar, the regions of the page's layout on one screen size, and the page. */
function MockWindow({ flow, name, screen, size, selected, account, go, onSelect }: WindowProps) {
    const [drawer, setDrawer] = useState(false);
    const items = flow.menus.flatMap(menu => menu.items);
    const routeOf = (page: string) => flow.screens.find(s => s.qn === page)?.route;
    // the item of the open page, or of the page whose route the open one lies under, such as /leads for /leads/{id}
    const active = items.find(item => item.page === screen?.qn || pagesOf(item).includes(screen?.qn ?? ''))
        ?? items.find(item => screen?.route.startsWith(`${routeOf(item.page)}/`));
    // one row of sub navigation per level, from the main item down to the open page
    const levels: MenuItem[] = [];
    for (let at = active; at?.children.length; at = at.children.find(child => child.page === screen?.qn || pagesOf(child).includes(screen?.qn ?? ''))) levels.push(at);
    const layout = flow.layouts.find(l => l.qn === screen?.layout);
    const regions = frameOf(flow.layouts, layout, size);
    const region = (kind: LayoutRegion['kind']) => regions.find(r => r.kind === kind);
    const itemsOf = (r?: { menus: string[] }) => flow.menus.filter(menu => menu.qn && r?.menus.includes(menu.qn)).flatMap(menu => menu.items);
    // a menu no region holds stays in the app bar, so every page stays in reach
    const placed = new Set(regions.filter(r => r.kind !== 'header').flatMap(r => [...r.menus, ...r.parts.flatMap(p => p.menus)]));
    const top = flow.menus.filter(menu => !menu.qn || !placed.has(menu.qn) || region('header')?.menus.includes(menu.qn)).flatMap(menu => menu.items);
    const sider = region('sider');
    const here = (item: MenuItem) => item.page === screen?.qn || item === active;
    /** The entries of a navigation: icon and label, only the icon in a sider of icons. */
    const links = (list: MenuItem[], icons = false) => list.map(item => (
        <button key={`${item.label} ${item.page}`} title={icons ? item.label : undefined} aria-label={item.label} aria-current={here(item) ? 'page' : undefined}
            onClick={() => { setDrawer(false); go(item.page); }}>
            {(icons || item.icon) && <Glyph name={item.icon ?? 'circle'} size={18} />}
            {!icons && <span>{item.label}</span>}
        </button>
    ));
    const mark = (qn?: string) => qn && qn === selected ? ' selected' : '';
    const part = (kind: 'sider' | 'tabs') => region('main')?.parts.filter(p => p.kind === kind).map(p => (
        <nav key={kind} className={`mock-body-${kind}`} aria-label={kind === 'tabs' ? 'Tabs' : 'Section navigation'}>{links(itemsOf(p))}</nav>
    ));
    const columns = region('main')?.columns;
    // the sub navigation stands below the bar or beside the sider, whichever holds its main item
    const inBar = !active || top.includes(active);
    const subnav = levels.map((level, depth) => (
        <nav key={level.page} className={`mock-subnav${depth ? ' deep' : ''}`} aria-label={`${level.label} navigation`}>
            {[...(depth ? [] : [level]), ...level.children].map(item => (
                <button key={`${item.label} ${item.page}`} aria-current={item.page === screen?.qn || (item !== level && pagesOf(item).includes(screen?.qn ?? '')) ? 'page' : undefined} onClick={() => go(item.page)}>{item.label}</button>
            ))}
        </nav>
    ));
    return (
        <div className={`mock-window${layout && size ? ` ${size}` : ''}`}>
            <header className="mock-appbar">
                {sider?.drawer && <button className="mock-burger" aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>☰</button>}
                <strong className="mock-brand">{human(name)}</strong>
                <nav className="mock-nav" aria-label="Main navigation">{links(top)}</nav>
                {account}
            </header>
            {inBar && subnav}
            <div className="mock-body">
                {sider && (!sider.drawer || drawer) && (
                    <nav className={`mock-sider${sider.drawer ? ' drawer' : ''}${sider.icons && !sider.drawer ? ' icons' : ''}`} aria-label="Side navigation">
                        {links(itemsOf(sider), sider.icons && !sider.drawer)}
                    </nav>
                )}
                <div className="mock-content">
                    {!inBar && subnav}
                    {screen && <Page key={screen.qn} screen={screen} columns={columns} tabs={part('tabs')} sider={part('sider')} mark={mark} go={go} onSelect={onSelect} />}
                </div>
            </div>
            {region('footer') && <footer className="mock-foot">{links(itemsOf(region('footer')))}</footer>}
        </div>
    );
}

interface PageProps {
    screen: Screen;
    /** The columns of the main grid of the page's layout. */
    columns?: number;
    /** The tabs above the page's components and the sider beside them, of the layout's main region. */
    tabs?: ReactNode;
    sider?: ReactNode;
    mark(qn?: string): string;
    go(page: string): void;
    onSelect(qn: string): void;
}

function Page({ screen, columns = 1, tabs, sider, mark, go, onSelect }: PageProps) {
    /** The place of a part in the cascade and on the main grid. */
    const place = (p: ScreenPart) => ({ gridColumn: `span ${Math.min(p.span ?? columns, columns)}` });
    const button = (action: string, primary = false) => (
        <button key={action} className={`mock-button${primary ? ' primary' : ''}${mark(action)}`} title={`action ${action}`} onClick={event => { event.stopPropagation(); onSelect(action); }}>{human(action.split('.').at(-1)!)}</button>
    );
    /** The highest scoring actions as buttons, the others behind a menu. */
    const actions = (list: string[], shown: number) => list.length <= shown + 1 ? list.map(a => button(a)) : [
        ...list.slice(0, shown).map(a => button(a)),
        <Menu.Root key="more" modal={false}>
            <Menu.Trigger className="mock-button" onClick={event => event.stopPropagation()}>{list.length - shown} more</Menu.Trigger>
            <Menu.Portal>
                <Menu.Positioner className="select-positioner" align="end" sideOffset={4}>
                    <Menu.Popup className="mock-more">
                        {list.slice(shown).map(a => <Menu.Item key={a} render={button(a)} />)}
                    </Menu.Popup>
                </Menu.Positioner>
            </Menu.Portal>
        </Menu.Root>
    ];
    const part = (p: ScreenPart, i: number) => {
        const of = p.query ?? p.projection ?? p.submits!;
        const title = (
            <button className={`mock-card-title${mark(of)}`} title={[p.query && `query ${p.query}`, p.projection && `projection ${p.projection}`, p.submits && `action ${p.submits}`].filter(Boolean).join(' as ')} onClick={() => onSelect(of)}>
                {human(of.split('.').at(-1)!)}
            </button>
        );
        if (p.kind === 'list') return (
            <section key={i} className="mock-card" style={place(p)}>
                <header>{title}<span className="mock-search" aria-hidden="true">Search</span></header>
                <table className="mock-table">
                    <thead><tr>{p.fields.map(f => <th key={f}>{human(f)}</th>)}{p.actions.length > 0 && <th />}{p.opens && <th />}</tr></thead>
                    <tbody>
                        {[0, 1, 2, 3].map(row => (
                            <tr key={row} className={p.opens ? 'opens' : undefined} title={p.opens ? `opens ${p.opens}` : undefined} onClick={() => p.opens && go(p.opens)}>
                                {p.fields.map((f, c) => <td key={f}><span className="mock-bar" style={{ width: `${45 + ((row * 3 + c * 5) % 6) * 9}%` }} /></td>)}
                                {p.actions.length > 0 && <td className="mock-row-actions">{actions(p.actions, 2)}</td>}
                                {p.opens && <td className="mock-chevron" aria-hidden="true">›</td>}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </section>
        );
        if (p.kind === 'detail') return (
            <section key={i} className="mock-card" style={place(p)}>
                <header>{title}<span className="mock-actions">{actions(p.actions, 3)}</span></header>
                <dl className="mock-fields">
                    {p.fields.map((f, c) => <div key={f}><dt>{human(f)}</dt><dd><span className="mock-bar" style={{ width: `${40 + (c * 7 % 5) * 12}%` }} /></dd></div>)}
                </dl>
            </section>
        );
        return (
            <section key={i} className="mock-card" style={place(p)}>
                <header>{title}</header>
                <div className="mock-form">
                    {p.fields.map(f => <label key={f}>{human(f)}<span className="mock-input" /></label>)}
                    <div className="mock-actions">{button(p.submits!, true)}</div>
                </div>
            </section>
        );
    };
    return (
        <main className="mock-page">
            {screen.flows.map(f => (
                <div key={f.flow} className="mock-stepper" title={`flow ${f.flow}`}>
                    <strong>{human(f.label)}</strong>
                    <span>Step {f.step} of {f.of}</span>
                    <span className="mock-steps" aria-hidden="true">{Array.from({ length: f.of }, (_, i) => <i key={i} className={i < f.step ? 'done' : undefined} />)}</span>
                </div>
            ))}
            <div className="mock-heading">
                <h1><button className={mark(screen.qn).trim()} title={`page ${screen.qn}`} onClick={() => onSelect(screen.qn)}>{human(screen.label)}</button></h1>
                {screen.shows && <p>{screen.shows}</p>}
            </div>
            {tabs}
            <div className="mock-inner">
                {sider}
                <div className="mock-parts" style={{ '--columns': columns } as CSSProperties}>{screen.parts.map(part)}</div>
            </div>
            {screen.flows.filter(f => f.next).map(f => (
                <footer key={f.flow} className="mock-footer">
                    <button className="mock-button primary" onClick={() => go(f.next!)}>Continue to {human(f.next!.split('.').at(-1)!)} →</button>
                </footer>
            ))}
        </main>
    );
}


function pagesOf(item: MenuItem): string[] {
    return item.children.flatMap(child => [child.page, ...pagesOf(child)]);
}

/** A name as an application shows it: `OrderDetail` as `Order detail`, `created_at` as `Created at`. */
function human(name: string): string {
    const words = name.replace(/[_-]+/g, ' ').replace(/(?<=[a-z0-9])([A-Z])/g, ' $1').trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

function initials(qn: string): string {
    return human(qn.split('.').at(-1)!).split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}

/** A route with sample values for its parameters, as a browser would show it. */
function sampleRoute(route: string): string {
    return route.replace(/\{[^}]+\}/g, '1042');
}
