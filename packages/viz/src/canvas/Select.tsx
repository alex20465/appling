import type { ReactNode } from 'react';
import { Select as BaseSelect } from '@base-ui/react/select';
import { Glyph } from './Glyph.js';

export interface SelectOption {
    value: string;
    label: string;
    /** Muted text after the label, such as the module of a declaration. */
    hint?: string;
}

interface SelectProps {
    value: string;
    options: SelectOption[];
    /** What is picked, for assistive technology and in front of the value. */
    label: string;
    /** Shows the label in front of the value. */
    showLabel?: boolean;
    /** Drawn before the value, such as an avatar. */
    lead?: ReactNode;
    /** Which edge of the trigger the list aligns to. */
    align?: 'start' | 'end';
    className?: string;
    onChange(value: string): void;
}

/** A dropdown in the look of the canvas: a trigger with the picked value and a list of the options under it. */
export function Select({ value, options, label, showLabel, lead, align = 'start', className, onChange }: SelectProps) {
    const picked = options.find(o => o.value === value);
    return (
        <div className={`select${className ? ` ${className}` : ''}`}>
            <BaseSelect.Root value={value} onValueChange={next => { if (next !== null && next !== value) onChange(next); }}>
                <BaseSelect.Trigger className="select-trigger" aria-label={`${label}: ${picked?.label ?? value}`}>
                    {lead}
                    {showLabel && <span className="select-label">{label}</span>}
                    <span className="select-value">{picked?.label ?? value}</span>
                    <Glyph name="chevron-down" size={14} />
                </BaseSelect.Trigger>
                <BaseSelect.Portal>
                    <BaseSelect.Positioner className="select-positioner" align={align} sideOffset={6} alignItemWithTrigger={false}>
                        <BaseSelect.Popup className="select-list" aria-label={label}>
                            {options.map(o => (
                                <BaseSelect.Item key={o.value} value={o.value} className="select-item">
                                    <BaseSelect.ItemText className="select-value">{o.label}</BaseSelect.ItemText>
                                    {o.hint && <span className="select-hint">{o.hint}</span>}
                                    <BaseSelect.ItemIndicator className="select-check"><Glyph name="check" size={14} /></BaseSelect.ItemIndicator>
                                </BaseSelect.Item>
                            ))}
                        </BaseSelect.Popup>
                    </BaseSelect.Positioner>
                </BaseSelect.Portal>
            </BaseSelect.Root>
        </div>
    );
}

/** The options of qualified names: the name, its module as the hint. */
export function qualifiedOptions(qns: string[]): SelectOption[] {
    return qns.map(qn => {
        const dot = qn.lastIndexOf('.');
        return { value: qn, label: qn.slice(dot + 1), hint: dot > 0 ? qn.slice(0, dot) : undefined };
    });
}
