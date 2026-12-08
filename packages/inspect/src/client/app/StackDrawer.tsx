import { useEffect, useState, type ReactNode } from 'react';
import { Drawer } from '@base-ui/react/drawer';

/**
 * A drawer of the stack at the right of the canvas area, not modal. It mounts closed and opens right after, since a
 * drawer that mounts open would stand there without sliding in.
 */
export function StackDrawer({ open, stack, onOpenChange, children }: { open: boolean, stack: HTMLElement | null, onOpenChange: Drawer.Root.Props['onOpenChange'], children: ReactNode }) {
    const [entered, setEntered] = useState(false);
    useEffect(() => setEntered(true), []);
    return (
        <Drawer.Root open={open && entered} onOpenChange={onOpenChange} modal={false} swipeDirection="right">
            <Drawer.Portal container={stack} className="drawer-portal">{children}</Drawer.Portal>
        </Drawer.Root>
    );
}
