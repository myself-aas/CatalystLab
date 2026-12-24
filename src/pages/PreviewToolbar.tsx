import { useState, type FormEvent } from 'react';
import type { LabFiles } from './labTemplates';

export type PreviewViewport = 'phone' | 'tablet' | 'desktop';
export const PREVIEW_VIEWPORTS: Record<PreviewViewport, { label: string; width: number; height: number }> = {
  phone: { label: 'Phone', width: 390, height: 844 },
  tablet: { label: 'Tablet', width: 768, height: 1024 },
  desktop: { label: 'Desktop', width: 1440, height: 900 },
};
export interface PreviewAnnotation { id: string; nodeId: string; text: string; createdAt: string }

interface PreviewToolbarProps {
  viewport: PreviewViewport;
  onViewportChange: (viewport: PreviewViewport) => void;
  selectedNode: string | null;
  onComment: (comment: { nodeId: string; text: string }) => void;
  annotations: PreviewAnnotation[];
  editDraft?: { files: LabFiles; property: string; value: string } | null;
  onApplyEdit?: () => void;
  onDiscardEdit?: () => void;
}

export function PreviewToolbar({ viewport, onViewportChange, selectedNode, onComment, annotations, editDraft, onApplyEdit, onDiscardEdit }: PreviewToolbarProps) {
  const [comment, setComment] = useState('');
  function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = comment.trim();
    if (!selectedNode || !text) return;
    onComment({ nodeId: selectedNode, text });
    setComment('');
  }
  return (
    <section className="lab-preview-toolbar" aria-label="Preview controls">
      <div className="lab-preview-presets" role="group" aria-label="Preview viewport">
        {(Object.keys(PREVIEW_VIEWPORTS) as PreviewViewport[]).map((key) => {
          const preset = PREVIEW_VIEWPORTS[key];
          return <button key={key} type="button" aria-pressed={viewport === key} aria-label={`${preset.label} ${preset.width} by ${preset.height}`} onClick={() => onViewportChange(key)}>{preset.label}<span>{preset.width}×{preset.height}</span></button>;
        })}
      </div>
      <form className="lab-preview-comment-form" onSubmit={submitComment}>
        <label htmlFor="lab-preview-comment">Comment on selected element</label>
        <input id="lab-preview-comment" value={comment} maxLength={500} onChange={(event) => setComment(event.target.value)} placeholder={selectedNode ? `Comment on ${selectedNode}…` : 'Select an element first'} />
        <button type="submit" disabled={!selectedNode || !comment.trim()}>Add comment</button>
      </form>
      {editDraft && <div className="lab-preview-edit-review" role="group" aria-label="Review visual edit"><p>Unapplied {editDraft.property} edit. Review the change, then approve or discard.</p><button type="button" onClick={onDiscardEdit}>Discard edit</button><button type="button" onClick={onApplyEdit}>Apply edit</button></div>}
      {annotations.length > 0 && <ul className="lab-preview-annotations" aria-label="Preview comments">{annotations.map((item) => <li key={item.id}><strong>{item.nodeId}</strong><span>{item.text}</span></li>)}</ul>}
    </section>
  );
}
