import { useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete } from '@base-ui/react/autocomplete';
import { Glyph } from '@appling/viz/canvas';
import { kindLabel, search, type Found, type GraphIndex } from '@appling/viz/views';

/** The search over every element of the model: the field in the header and the list of what it finds; `/`, Ctrl+F or the host (`appling-search`) put the cursor in it. */
export function Search({ index, onPick }: { index: GraphIndex, onPick(qn: string): void }) {
    const [text, setText] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const group = useRef<HTMLDivElement>(null);
    const found = useMemo(() => search(index, text), [index, text]);

    useEffect(() => {
        const focus = () => {
            // in a host's frame the keys go to the host until the frame has the focus
            window.focus();
            input.current?.focus();
            input.current?.select();
        };
        const onKey = (event: KeyboardEvent) => {
            const find = event.key.toLowerCase() === 'f' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
            const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !(event.target as HTMLElement).closest('input, select, textarea, [contenteditable]');
            if (!find && !slash) return;
            event.preventDefault();
            focus();
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('appling-search', focus);
        return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('appling-search', focus);
        };
    }, []);

    const pick = (qn: string) => {
        setText('');
        input.current?.blur();
        onPick(qn);
    };

    return (
        // the model is searched by `search`, so the list shows what it found as it is
        <Autocomplete.Root items={found} mode="none" value={text} itemToStringValue={(found: Found) => found.qn} autoHighlight
            onValueChange={(value, details) => details.reason === 'item-press' ? pick(value) : setText(value)}>
            <div ref={group} className="search select" role="search">
                <Glyph name="search" size={14} />
                <Autocomplete.Input ref={input} type="search" placeholder="Search the model" aria-label="Search the model" aria-keyshortcuts="/" autoComplete="off" spellCheck={false} />
                {!text && <kbd aria-hidden="true">/</kbd>}
            </div>
            {!!text.trim() && (
                <Autocomplete.Portal>
                    <Autocomplete.Positioner className="select-positioner" anchor={group} align="end" sideOffset={6}>
                        <Autocomplete.Popup className="select-list search-list" aria-label="Found elements">
                            <Autocomplete.Empty className="search-none">Nothing found</Autocomplete.Empty>
                            <Autocomplete.List>
                                {(found: Found) => (
                                    <Autocomplete.Item key={found.qn} value={found} className="select-item">
                                        <span className="select-value">{found.name}</span>
                                        <span className="select-hint">{kindLabel(found.kind)}{found.parent ? ` · ${found.parent}` : ''}</span>
                                    </Autocomplete.Item>
                                )}
                            </Autocomplete.List>
                        </Autocomplete.Popup>
                    </Autocomplete.Positioner>
                </Autocomplete.Portal>
            )}
        </Autocomplete.Root>
    );
}
