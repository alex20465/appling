import type { ReactElement, ReactNode } from 'react';
import { Tooltip } from '@base-ui/react/tooltip';

/** A tooltip on one element in the look of the canvas; the element itself stays the trigger. */
export function Tip({ text, side = 'top', disabled, children }: { text: ReactNode, side?: 'top' | 'right' | 'bottom' | 'left', disabled?: boolean, children: ReactElement<Record<string, unknown>> }) {
    return (
        <Tooltip.Root disabled={disabled}>
            <Tooltip.Trigger render={children} />
            <Tooltip.Portal>
                <Tooltip.Positioner className="tip-positioner" side={side} sideOffset={8}>
                    <Tooltip.Popup className="tip">{text}</Tooltip.Popup>
                </Tooltip.Positioner>
            </Tooltip.Portal>
        </Tooltip.Root>
    );
}
