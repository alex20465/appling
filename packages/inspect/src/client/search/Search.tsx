import { useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete } from '@base-ui/react/autocomplete';
import type { GraphNode } from '@appling/model/graph';
import { Glyph } from '@appling/viz/canvas';
import { kindLabel, search, type GraphIndex } from '@appling/viz/views';

/** The search over every element of the model: the field in the header and the list of what it finds; `/` puts the cursor in it. */
export function Search({ index, onPick }: { index: GraphIndex, onPick(qn: string): void }) {
    const [text, setText] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const group = useRef<HTMLDivElement>(null);
    const found = useMemo(() => search(index, text), [index, text]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || (event.target as HTMLElement).closest('input, select, textarea, [contenteditable]')) return;
            event.preventDefault();
            input.current?.focus();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);

    const pick = (qn: string) => {
        setText('');
        input.current?.blur();
        onPick(qn);
    };

    return (
        // the model is searched by `search`, so the list shows what it found as it is
        <Autocomplete.Root items={found} mode="none" value={text} itemToStringValue={(node: GraphNode) => node.qn} autoHighlight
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
                                {(node: GraphNode) => {
                                    const parent = index.parent(node.qn);
                                    return (
                                        <Autocomplete.Item key={node.qn} value={node} className="select-item">
                                            <span className="select-value">{parent ? node.qn.slice(parent.length + 1) : node.qn}</span>
                                            <span className="select-hint">{kindLabel(node.kind)}{parent ? ` · ${parent}` : ''}</span>
                                        </Autocomplete.Item>
                                    );
                                }}
                            </Autocomplete.List>
                        </Autocomplete.Popup>
                    </Autocomplete.Positioner>
                </Autocomplete.Portal>
            )}
        </Autocomplete.Root>
    );
}
