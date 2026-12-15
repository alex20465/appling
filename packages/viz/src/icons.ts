import { icons } from 'lucide';

/** The shapes of an icon, drawn on a 24 by 24 box with a stroke and no fill. */
export type Icon = [tag: string, attributes: Record<string, string | number>][];

/** The Lucide icon of this name as lucide.dev lists it, such as `shopping-cart`; undefined when there is none. */
export function iconOf(name: string): Icon | undefined {
    return (icons as Record<string, Icon>)[name.split('-').map(part => part.charAt(0).toUpperCase() + part.slice(1)).join('')];
}

/** The icon of each kind while the view settings name none. */
const KIND_ICONS: Record<string, string> = {
    Role: 'shield', Actor: 'user', Tenant: 'building-2', Entity: 'box', ValueType: 'braces', Enum: 'list', Action: 'zap', Event: 'bell', Machine: 'workflow', Job: 'clock',
    UseCase: 'route', Query: 'search', Projection: 'table', External: 'plug', Interface: 'cable', Page: 'layout-template', Navigation: 'compass', Flow: 'git-branch', Messages: 'message-square', Layout: 'layout-dashboard'
};

/** The icon of a node: the one the view settings give its qualified name or its kind, else the kind's own. */
export function iconFor(icons: Record<string, string> | undefined, qn: string | undefined, kind: string | undefined): Icon | undefined {
    const name = icons?.[qn ?? ''] ?? icons?.[kind ?? ''] ?? KIND_ICONS[kind ?? ''];
    return name ? iconOf(name) : undefined;
}
