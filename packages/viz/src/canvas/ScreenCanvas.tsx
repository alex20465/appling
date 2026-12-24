import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { barMenus, frameOf, kindLabel, menuPath, modalsOf, pageParts, type LayoutRegion, type MenuItem, type Screen, type ScreenDialog, type ScreenFlow, type ScreenNote, type ScreenPart, type ScreenSize } from '../views.js';
import { Glyph } from './Glyph.js';
import { qualifiedOptions, Select } from './Select.js';
import { Dialog } from '@base-ui/react/dialog';
import { Menu } from '@base-ui/react/menu';
import { Popover } from '@base-ui/react/popover';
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
 * with a layout stands in its regions and on its main grid, on the screen size picked above the window; what the layout
 * puts in a modal area opens in a dialog above it.
 */
export function ScreenCanvas({ flow, name, actor, actors, selected, onActor, onSelect }: ScreenProps) {
    const [open, setOpen] = useState<string>();
    const [size, setSize] = useState<ScreenSize>();
    /** The last page that stood in the window itself, behind one that opens in a dialog. */
    const [last, setLast] = useState<string>();
    const screen = flow.screens.find(s => s.qn === open) ?? flow.screens.find(s => s.qn === flow.menus[0]?.items[0]?.page) ?? flow.screens[0];
    const layoutOf = (page?: Screen) => flow.layouts.find(l => l.qn === page?.layout);
    const layout = layoutOf(screen);
    const floats = (page: Screen) => modalsOf(layoutOf(page), layoutOf(page)?.shows[page.qn], size).length > 0;
    const behind = screen && floats(screen) ? flow.screens.find(s => s.qn === last && !floats(s)) ?? flow.screens.find(s => s.layout === screen.layout && !floats(s)) : undefined;
    const go = (page: string) => {
        if (!flow.screens.some(s => s.qn === page)) return;
        if (screen) setLast((behind ?? screen).qn);
        setOpen(page);
    };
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
            <MockWindow flow={flow} name={name} screen={behind ?? screen} above={behind && screen} size={size} selected={selected} go={go} onSelect={onSelect}
                account={<Select className="mock-account" value={actor} options={qualifiedOptions(actors)} label="Signed in as" showLabel align="end" onChange={onActor} />} />
        </div>
    );
}

interface WindowProps {
    flow: ScreenFlow;
    name: string;
    /** The page in the window. */
    screen?: Screen;
    /** The page that opens in a dialog above it. */
    above?: Screen;
    /** The screen size the page's layout is drawn for; as declared without one. */
    size?: ScreenSize;
    selected?: string;
    /** The signed in account at the end of the app bar. */
    account?: ReactNode;
    go(page: string): void;
    onSelect(qn: string): void;
}

/** One browser window of the mockup: the app bar, the regions of the page's layout on one screen size, and the page. */
function MockWindow({ flow, name, screen, above, size, selected, account, go, onSelect }: WindowProps) {
    const [drawer, setDrawer] = useState(false);
    const [box, setBox] = useState<HTMLElement | null>(null);
    const layout = flow.layouts.find(l => l.qn === screen?.layout);
    const aboveLayout = flow.layouts.find(l => l.qn === above?.layout);
    const regions = frameOf(flow.layouts, layout, size);
    const region = (kind: LayoutRegion['kind']) => regions.find(r => r.kind === kind);
    const itemsOf = (r?: { menus: string[] }) => flow.menus.filter(menu => menu.qn && r?.menus.includes(menu.qn)).flatMap(menu => menu.items);
    const top = barMenus(flow, regions).flatMap(menu => menu.items);
    const sider = region('sider');
    const side = itemsOf(sider);
    const icons = !!sider?.icons && !sider.drawer;
    const foot = itemsOf(region('footer'));
    const notesOf = (list: MenuItem[]) => note(flow.menus.filter(menu => menu.items.some(item => list.includes(item))).flatMap(menu => menu.notes ?? []));
    const pathOf = (list: MenuItem[]) => menuPath(list, flow.screens, screen?.qn);
    /** An entry: icon and label, or only the icon. */
    const link = (item: MenuItem, current: boolean, icons = false) => (
        <button key={`${item.label} ${item.page}`} title={icons ? item.label : undefined} aria-label={item.label} aria-current={current ? 'page' : undefined}
            onClick={() => { setDrawer(false); go(item.page); }}>
            {(icons || item.icon) && <Glyph name={item.icon ?? 'circle'} size={18} />}
            {!icons && <span>{item.label}</span>}
        </button>
    );
    /** The top entries of a navigation; the entries nested in the open one stand in `rows`. */
    const links = (list: MenuItem[], icons = false) => list.map(item => link(item, item === pathOf(list)[0], icons));
    /** The entries of a navigation in a column, nested ones below theirs. */
    const tree = (list: MenuItem[], open = pathOf(list).at(-1)): ReactNode => list.map(item => (
        <Fragment key={`${item.label} ${item.page}`}>
            {link(item, item === open)}
            {item.children.length > 0 && <div className="mock-nested" role="group" aria-label={item.label}>{tree(item.children, open)}</div>}
        </Fragment>
    ));
    /** The entries nested in the open one of a navigation, one row per level. */
    const rows = (list: MenuItem[]) => {
        const path = pathOf(list);
        return path.filter(level => level.children.length).map((level, depth) => (
            <nav key={depth} className={`mock-subnav${depth ? ' deep' : ''}`} aria-label={`${level.label} navigation`}>
                {[...(depth ? [] : [level]), ...level.children].map(item => link(item, item === level ? level === path.at(-1) : path.includes(item)))}
            </nav>
        ));
    };
    const mark = (qn?: string) => qn && qn === selected ? ' selected' : '';
    const parts = (kind: 'sider' | 'tabs') => region('main')?.parts.filter(p => p.kind === kind).map(itemsOf).filter(list => list.length) ?? [];
    const columns = region('main')?.columns;
    return (
        <div ref={setBox} className={`mock-window${layout && size ? ` ${size}` : ''}`}>
            <header className="mock-appbar">
                {sider?.drawer && side.length > 0 && <button className="mock-burger" aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>☰</button>}
                <strong className="mock-brand">{human(name)}</strong>
                <nav className="mock-nav" aria-label="Main navigation">{links(top)}{notesOf(top)}</nav>
                {account}
            </header>
            {rows(top)}
            <div className="mock-body">
                {sider && side.length > 0 && (!sider.drawer || drawer) && (
                    <nav className={`mock-sider${sider.drawer ? ' drawer' : ''}${icons ? ' icons' : ''}`} aria-label="Side navigation">
                        {icons ? links(side, true) : tree(side)}
                        {notesOf(side)}
                    </nav>
                )}
                <div className="mock-content">
                    {rows([...(icons ? side : []), ...parts('tabs').flat(), ...foot])}
                    {screen && <Page key={screen.qn} screen={screen} {...pageParts(screen, layout, size)} box={box} columns={columns}
                        tabs={parts('tabs').map((list, i) => <nav key={i} className="mock-body-tabs" aria-label="Tabs">{links(list)}{notesOf(list)}</nav>)}
                        sider={parts('sider').map((list, i) => <nav key={i} className="mock-body-sider" aria-label="Section navigation">{tree(list)}{notesOf(list)}</nav>)} mark={mark} go={go} onSelect={onSelect} />}
                </div>
            </div>
            {region('footer') && <footer className="mock-foot">{links(foot)}{notesOf(foot)}</footer>}
            {above && (
                <MockDialog open box={box} title={titleOf(above.label, `page ${above.qn}`, mark(above.qn), () => onSelect(above.qn), above.notes)} onClose={() => screen && go(screen.qn)}>
                    <Page key={above.qn} screen={above} {...pageParts(above, aboveLayout, size)} box={box} columns={modalsOf(aboveLayout, aboveLayout?.shows[above.qn], size).at(-1)?.columns} titled={false} mark={mark} go={go} onSelect={onSelect} />
                </MockDialog>
            )}
        </div>
    );
}

/** A marker beside a block; hovering or pressing it opens a card with the notes of its elements. */
function note(notes: ScreenNote[]): ReactNode {
    return notes.length > 0 && (
        <Popover.Root>
            <Popover.Trigger openOnHover delay={120} closeDelay={120} className="mock-note" aria-label={`Notes on ${notes.map(n => human(n.label)).join(', ')}`}><Glyph name="text" size={10} /></Popover.Trigger>
            <Popover.Portal>
                <Popover.Positioner className="panel-positioner" side="bottom" align="start" sideOffset={8} collisionPadding={12}>
                    <Popover.Popup className="note-card" initialFocus={false}>
                        {notes.map((n, i) => (
                            <section key={i} className={`layer-${n.layer}`}>
                                <header><span className="note-kind">{kindLabel(n.kind)}</span><strong>{human(n.label)}</strong></header>
                                {n.texts.map((text, t) => <p key={t}>{text.split(/(@\w+(?:\.\w+)*)/).map((piece, w) => w % 2 ? <em key={w}>{piece.slice(1)}</em> : piece)}</p>)}
                            </section>
                        ))}
                    </Popover.Popup>
                </Popover.Positioner>
            </Popover.Portal>
        </Popover.Root>
    );
}

/** A title that selects its element of the model, with its notes beside it. */
function titleOf(label: string, element: string, mark: string, select: () => void, notes: ScreenNote[]): ReactNode {
    return <span className="mock-titled"><button className={`mock-card-title${mark}`} title={element} onClick={select}>{human(label)}</button>{note(notes)}</span>;
}

interface DialogProps {
    open: boolean;
    /** The window it opens in. */
    box: HTMLElement | null;
    title: ReactNode;
    onClose(): void;
    children: ReactNode;
}

/** A dialog above the page, inside the window of the mockup; the inspector beside it stays usable. */
function MockDialog({ open, box, title, onClose, children }: DialogProps) {
    return (
        <Dialog.Root open={open} modal={false} disablePointerDismissal onOpenChange={next => { if (!next) onClose(); }}>
            <Dialog.Portal container={box} className="mock-overlay" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
                <Dialog.Popup className="mock-dialog">
                    <header>
                        <Dialog.Title render={<h2 />}>{title}</Dialog.Title>
                        <Dialog.Close className="mock-close" aria-label="Close">×</Dialog.Close>
                    </header>
                    {children}
                </Dialog.Popup>
            </Dialog.Portal>
        </Dialog.Root>
    );
}

interface PartsProps extends Pick<ScreenDialog, 'parts' | 'dialogs'> {
    box: HTMLElement | null;
    /** The columns of the grid the parts stand on. */
    columns?: number;
    /** The action whose form the dialog around the parts has in its title. */
    titled?: string;
    mark(qn?: string): string;
    go(page: string): void;
    onSelect(qn: string): void;
}

/** The parts of a page or a dialog on their grid, and the dialogs that open from them. */
function Parts({ parts, dialogs, box, columns = 1, titled, mark, go, onSelect }: PartsProps) {
    const [open, setOpen] = useState<string>();
    /** The place of a part in the cascade and on the main grid. */
    const place = (p: ScreenPart) => ({ gridColumn: `span ${Math.min(p.span ?? columns, columns)}` });
    /** An action: it opens the dialog with its form, or selects its element. */
    const button = (action: string, primary = false) => {
        const dialog = !primary && dialogs.some(d => d.opens === action);
        return (
            <button key={action} className={`mock-button${primary ? ' primary' : ''}${mark(action)}`} title={`${dialog ? 'opens ' : 'action '}${action}`} aria-haspopup={dialog ? 'dialog' : undefined}
                onClick={event => { event.stopPropagation(); if (dialog) setOpen(action); else onSelect(action); }}>{human(action.split('.').at(-1)!)}</button>
        );
    };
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
        const element = [p.query && `query ${p.query}`, p.projection && `projection ${p.projection}`, p.submits && `action ${p.submits}`].filter(Boolean).join(' as ');
        const title = titleOf(of.split('.').at(-1)!, element, mark(of), () => onSelect(of), p.notes);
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
            <section key={i} className={`mock-card${p.submits === titled ? ' bare' : ''}`} style={place(p)}>
                {p.submits !== titled && <header>{title}</header>}
                <div className="mock-form">
                    {p.fields.map(f => <label key={f}>{human(f)}<span className="mock-input" /></label>)}
                    <div className="mock-actions">{button(p.submits!, true)}</div>
                </div>
            </section>
        );
    };
    // a dialog no part offers the action of opens from a button above the parts
    const offered = dialogs.map(d => d.opens).filter(opens => !parts.some(p => p.actions.includes(opens)));
    return (
        <div className="mock-parts" style={{ '--columns': columns } as CSSProperties}>
            {offered.length > 0 && <div className="mock-actions mock-opens">{actions(offered, 3)}</div>}
            {parts.map(part)}
            {dialogs.map(dialog => {
                const form = dialog.parts.find(p => p.kind === 'form');
                const name = dialog.opens.split('.').at(-1)!;
                return (
                    <MockDialog key={dialog.opens} open={open === dialog.opens} box={box} onClose={() => setOpen(undefined)}
                        title={form ? titleOf(name, `action ${dialog.opens}`, mark(dialog.opens), () => onSelect(dialog.opens), form.notes) : human(name)}>
                        <Parts parts={dialog.parts} dialogs={dialog.dialogs} box={box} titled={form?.submits} mark={mark} go={go} onSelect={onSelect} />
                    </MockDialog>
                );
            })}
        </div>
    );
}

interface PageProps extends Omit<PartsProps, 'titled'> {
    screen: Screen;
    /** The page has its title above its parts, not in the dialog it opens in. */
    titled?: boolean;
    /** The tabs above the page's components and the sider beside them, of the layout's main region. */
    tabs?: ReactNode;
    sider?: ReactNode;
}

function Page({ screen, titled = true, tabs, sider, ...parts }: PageProps) {
    const { mark, go, onSelect } = parts;
    return (
        <main className="mock-page">
            {screen.flows.map(f => (
                <div key={f.flow} className="mock-stepper" title={`flow ${f.flow}`}>
                    <strong>{human(f.label)}</strong>
                    <span>Step {f.step} of {f.of}</span>
                    <span className="mock-steps" aria-hidden="true">{Array.from({ length: f.of }, (_, i) => <i key={i} className={i < f.step ? 'done' : undefined} />)}</span>
                </div>
            ))}
            {(titled || screen.shows) && <div className="mock-heading">
                {titled && <h1><button className={mark(screen.qn).trim()} title={`page ${screen.qn}`} onClick={() => onSelect(screen.qn)}>{human(screen.label)}</button>{note(screen.notes)}</h1>}
                {screen.shows && <p>{screen.shows}</p>}
            </div>}
            {tabs}
            <div className="mock-inner">
                {sider}
                <Parts {...parts} />
            </div>
            {screen.flows.filter(f => f.next).map(f => (
                <footer key={f.flow} className="mock-footer">
                    <button className="mock-button primary" onClick={() => go(f.next!)}>Continue to {human(f.next!.split('.').at(-1)!)} →</button>
                </footer>
            ))}
        </main>
    );
}

/** A name as an application shows it: `OrderDetail` as `Order detail`, `created_at` as `Created at`. */
function human(name: string): string {
    const words = name.replace(/[_-]+/g, ' ').replace(/(?<=[a-z0-9])([A-Z])/g, ' $1').trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
}


/** A route with sample values for its parameters, as a browser would show it. */
function sampleRoute(route: string): string {
    return route.replace(/\{[^}]+\}/g, '1042');
}
