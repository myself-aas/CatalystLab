import { useState, type FormEvent } from 'react';
import type { ProjectFiles } from './workspaceTemplates';

export type PreviewViewport = 'phone' | 'tablet' | 'desktop';
export const PREVIEW_VIEWPORTS: Record<PreviewViewport, { label: string; width: number; height: number }> = {
  phone: { label: 'Phone', width: 390, height: 844 },
  tablet: { label: 'Tablet', width: 768, height: 1024 },
  desktop: { label: 'Desktop', width: 1440, height: 900 },
};
export interface PreviewAnnotation { id: string; nodeId: string; text: string; createdAt: string }

export function previewFit(presetWidth: number, availableWidth: number) {
  const width = Math.max(0, Math.min(presetWidth, Math.floor(availableWidth)));
  return { mode: width < presetWidth ? 'fitted' as const : 'actual' as const, width };
}

interface PreviewToolbarProps {
  viewport: PreviewViewport;
  onViewportChange: (viewport: PreviewViewport) => void;
  availableWidth?: number;
  selectedNode: string | null;
  onComment: (comment: { nodeId: string; text: string }) => void;
  annotations: PreviewAnnotation[];
  editDraft?: { files: ProjectFiles; property: string; value: string } | null;
  onApplyEdit?: () => void;
  onDiscardEdit?: () => void;
}

export function PreviewToolbar({ viewport, onViewportChange, availableWidth, selectedNode, onComment, annotations, editDraft, onApplyEdit, onDiscardEdit }: PreviewToolbarProps) {
  const [comment, setComment] = useState('');
  const preset = PREVIEW_VIEWPORTS[viewport];
  const fit = availableWidth && availableWidth > 0 ? previewFit(preset.width, availableWidth) : null;
  function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = comment.trim();
    if (!selectedNode || !text) return;
    onComment({ nodeId: selectedNode, text });
    setComment('');
  }
  return (
    <section className="workspace-preview-toolbar" aria-label="Preview controls">
      <div className="workspace-preview-presets" role="group" aria-label="Preview viewport">
        {(Object.keys(PREVIEW_VIEWPORTS) as PreviewViewport[]).map((key) => {
          const preset = PREVIEW_VIEWPORTS[key];
          return <button key={key} type="button" aria-pressed={viewport === key} onClick={() => onViewportChange(key)}>{preset.label}{' '}<span>{preset.width}×{preset.height}</span></button>;
        })}
      </div>
      <form className="workspace-preview-comment-form" onSubmit={submitComment}>
        <label htmlFor="workspace-preview-comment">Comment on selected element</label>
        <input id="workspace-preview-comment" value={comment} maxLength={500} onChange={(event) => setComment(event.target.value)} placeholder={selectedNode ? `Comment on ${selectedNode}…` : 'Select an element first'} />
        <button type="submit" disabled={!selectedNode || !comment.trim()}>Add comment</button>
      </form>
      <p className="workspace-preview-fit" role="status" aria-live="polite" data-mode={fit?.mode} data-rendered-width={fit?.width}>
        {fit ? fit.mode === 'actual' ? `Actual size · ${preset.width}×${preset.height}` : `Fitted to panel · ${fit.width} px wide (preset ${preset.width}×${preset.height})` : 'Checking preview fit…'}
      </p>
      {editDraft && <div className="workspace-preview-edit-review" role="group" aria-label="Review visual edit"><p>Unapplied {editDraft.property} edit. Review the change, then approve or discard.</p><button type="button" onClick={onDiscardEdit}>Discard edit</button><button type="button" onClick={onApplyEdit}>Apply edit</button></div>}
      {annotations.length > 0 && <ul className="workspace-preview-annotations" aria-label="Preview comments">{annotations.map((item) => <li key={item.id}><strong>{item.nodeId}</strong><span>{item.text}</span></li>)}</ul>}
    </section>
  );
}
