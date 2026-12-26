import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup } from '@base-ui/react/toggle-group';
import { Glyph, Tip } from '@appling/viz/canvas';
import { useWorkspace } from './workspace.js';

/** The rail at the left of every page, after the activity bar of VS Code: one button per view of the model, the one on screen lit. */
export function ViewRail() {
    const { views, modelView, showView } = useWorkspace();
    return (
        <ToggleGroup className="view-rail" aria-label="Views" orientation="vertical" value={[modelView]} onValueChange={([next]) => { if (next) showView(next); }}>
            {views.map((v, i) => (
                <Tip key={v.id} side="right" text={<><b>{v.label}</b>{v.question}<kbd>{i + 1}</kbd></>}>
                    <Toggle value={v.id} aria-label={`${v.label}: ${v.question}`} aria-keyshortcuts={String(i + 1)}><Glyph name={v.icon} size={24} /></Toggle>
                </Tip>
            ))}
        </ToggleGroup>
    );
}
