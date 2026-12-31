import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ArrowUp, BrainCog, FileText, FolderCode, Globe, Mic, Paperclip, Square, StopCircle, X } from 'lucide-react';

/**
 * AI prompt box — adapted from jahed/ai-prompt-box (21st.dev) to the
 * CatalystLab design tokens. The original ships on framer-motion + Radix;
 * this recreation keeps the same API and behaviour (mode toggles with
 * message prefixes, image/file attachments with previews, voice recorder,
 * autosizing textarea) on plain CSS transitions + lucide icons, and fixes
 * Styles live with the other Lab surfaces in src/pages/workspace.css (the
 * prerender graph cannot import .css files). Improvements over
 * the original's rough edges: scoped paste handling (not document-global),
 * multiple accepted files, real microphone recording when the browser
 * offers MediaRecorder, inline validation errors instead of console logs,
 * and controlled value/files for hosts that keep the draft after sending.
 */

export type PromptBoxMode = 'search' | 'think' | 'canvas';

export interface PromptInputBoxProps {
  /** Called with the (possibly mode-prefixed) message and attached files. */
  onSend?: (message: string, files?: File[]) => void;
  /** Called when the action button is pressed while `isLoading` (stop generation). */
  onStop?: () => void;
  isLoading?: boolean;
  /** Prevents typing and sending. Loading/recording still allow typing next drafts. */
  disabled?: boolean;
  /** Blocks sending (the action button disables) without blocking typing. */
  canSend?: boolean;
  placeholder?: string;
  className?: string;
  /** Controlled draft. Omit for uncontrolled. */
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Controlled attachments. Omit for uncontrolled. */
  files?: File[];
  onFilesChange?: (files: File[]) => void;
  /** Clear draft + attachments after a successful send. Default true (original behaviour). */
  clearOnSend?: boolean;
  /** Let the action button send/submit even with an empty draft (e.g. a landing CTA that resumes a deep link). Enter still only sends with content. */
  allowEmptySubmit?: boolean;
  /** Native `accept` list for the file picker; also filters drag/drop/paste. */
  accept?: string;
  /** Per-file size limit in bytes. Default 10 MB (original). */
  maxFileSizeBytes?: number;
  /** Optional cap on attached files. */
  maxFiles?: number;
  /** Textarea id (pair with an external <label htmlFor>). */
  id?: string;
  /** File input id (hosts/tests may target it directly). */
  inputId?: string;
  /** Accessible name for the textarea when it has no external label. */
  ariaLabel?: string;
  /** Id of a supporting description for the textarea (aria-describedby). */
  ariaDescribedBy?: string;
  maxLength?: number;
  /** Accessible label for the action button while it sends. Defaults per state. */
  sendLabel?: string;
  /** 'dark' (bench) or 'light' (paper) surface. Default 'dark'. */
  variant?: 'dark' | 'light';
  /** Toggle individual chrome pieces off (e.g. builder surfaces keep only attachments). */
  features?: Partial<Record<'search' | 'think' | 'canvas' | 'voice' | 'attachments', boolean>>;
  /** Extra leading action content (e.g. a workspace chip) rendered before the toggles. */
  leadingActions?: ReactNode;
}

const DEFAULT_MAX_FILE_BYTES = 10 * 1024 * 1024;
// Deterministic bar heights so renders never reshuffle the waveform.
const RECORDER_BAR_HEIGHTS = Array.from({ length: 48 }, (_, i) => 18 + ((i * 37) % 82));

type RecorderMime = { extension: string; type: string };

function recorderMime(): RecorderMime {
  if (typeof MediaRecorder === 'undefined') return { extension: 'webm', type: '' };
  if (MediaRecorder.isTypeSupported('audio/webm')) return { extension: 'webm', type: 'audio/webm' };
  if (MediaRecorder.isTypeSupported('audio/mp4')) return { extension: 'm4a', type: 'audio/mp4' };
  if (MediaRecorder.isTypeSupported('audio/ogg')) return { extension: 'ogg', type: 'audio/ogg' };
  return { extension: 'webm', type: '' };
}

function formatDuration(totalSeconds: number) {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function fileKey(file: File) {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function matchesAccept(file: File, accept?: string) {
  if (!accept) return true;
  const name = file.name.toLowerCase();
  return accept.split(',').some((raw) => {
    const token = raw.trim().toLowerCase();
    if (!token || token === '*/*') return true;
    if (token.endsWith('/*')) return file.type.toLowerCase().startsWith(token.slice(0, -1));
    if (token.startsWith('.')) return name.endsWith(token);
    return file.type.toLowerCase() === token;
  });
}

function humanBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const PromptInputBox = forwardRef<HTMLDivElement, PromptInputBoxProps>(function PromptInputBox(
  {
    onSend = () => undefined,
    onStop,
    isLoading = false,
    disabled = false,
    canSend = true,
    placeholder = 'Type your message here...',
    className,
    value,
    defaultValue = '',
    onValueChange,
    files: controlledFiles,
    onFilesChange,
    clearOnSend = true,
    allowEmptySubmit = false,
    accept = 'image/*',
    maxFileSizeBytes = DEFAULT_MAX_FILE_BYTES,
    maxFiles,
    id,
    inputId,
    ariaLabel,
    ariaDescribedBy,
    maxLength,
    sendLabel,
    variant = 'dark',
    features,
    leadingActions,
  },
  ref,
) {
  const showAttachments = features?.attachments ?? true;
  const showVoice = features?.voice ?? true;
  const showSearchToggle = features?.search ?? true;
  const showThinkToggle = features?.think ?? true;
  const showCanvasToggle = features?.canvas ?? true;

  const [uncontrolledValue, setUncontrolledValue] = useState(defaultValue);
  const [uncontrolledFiles, setUncontrolledFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [selectedImage, setSelectedImage] = useState<{ name: string; src: string } | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [showThink, setShowThink] = useState(false);
  const [showCanvas, setShowCanvas] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [inlineError, setInlineError] = useState('');

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const generatedInputId = useId().replace(/:/g, '');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const sendVoiceOnStopRef = useRef(true);
  const recordingSecondsRef = useRef(0);
  const dialogCloseRef = useRef<HTMLButtonElement>(null);

  const currentValue = value ?? uncontrolledValue;
  const currentFiles = controlledFiles ?? uncontrolledFiles;
  const effectiveSearch = showSearchToggle && showSearch;
  const effectiveThink = showThinkToggle && showThink;
  const effectiveCanvas = showCanvasToggle && showCanvas;
  const hasContent = currentValue.trim() !== '' || currentFiles.length > 0;

  const setValue = useCallback(
    (next: string) => {
      if (value === undefined) setUncontrolledValue(next);
      onValueChange?.(next);
      setInlineError('');
    },
    [value, onValueChange],
  );

  const setFiles = useCallback(
    (next: File[]) => {
      if (controlledFiles === undefined) setUncontrolledFiles(next);
      onFilesChange?.(next);
    },
    [controlledFiles, onFilesChange],
  );

  // Autosize the textarea up to the original 240px cap.
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`;
  }, [currentValue]);

  // Drop previews for files that are no longer attached.
  useEffect(() => {
    setPreviews((current) => {
      const keys = new Set(currentFiles.map(fileKey));
      const next = Object.fromEntries(Object.entries(current).filter(([key]) => keys.has(key)));
      return Object.keys(next).length === Object.keys(current).length ? current : next;
    });
  }, [currentFiles]);

  const readPreview = useCallback((file: File) => {
    if (!file.type.startsWith('image/') || typeof FileReader === 'undefined') return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviews((current) => ({ ...current, [fileKey(file)]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  }, []);

  const addFiles = useCallback(
    (candidates: File[]) => {
      if (candidates.length === 0) return;
      const rejected: string[] = [];
      const accepted: File[] = [];
      for (const file of candidates) {
        if (!matchesAccept(file, accept)) rejected.push(`${file.name} is not an accepted file type`);
        else if (file.size > maxFileSizeBytes) rejected.push(`${file.name} is larger than ${humanBytes(maxFileSizeBytes)}`);
        else accepted.push(file);
      }
      const room = maxFiles === undefined ? accepted.length : Math.max(0, maxFiles - currentFiles.length);
      const toAdd = accepted.slice(0, room);
      if (accepted.length > room) rejected.push(`Up to ${maxFiles} file${maxFiles === 1 ? '' : 's'} can be attached`);
      if (toAdd.length > 0) {
        setFiles([...currentFiles, ...toAdd]);
        toAdd.forEach(readPreview);
      }
      setInlineError(rejected[0] ?? '');
    },
    [accept, currentFiles, maxFileSizeBytes, maxFiles, readPreview, setFiles],
  );

  const removeFile = useCallback(
    (index: number) => {
      const removed = currentFiles[index];
      if (removed) {
        setPreviews((current) => {
          const next = { ...current };
          delete next[fileKey(removed)];
          return next;
        });
      }
      setFiles(currentFiles.filter((_, i) => i !== index));
    },
    [currentFiles, setFiles],
  );

  const clearDraft = useCallback(() => {
    setValue('');
    setFiles([]);
    setPreviews({});
  }, [setFiles, setValue]);

  const handleSubmit = useCallback((submitEmpty = false) => {
    if (disabled || isLoading || isRecording || !canSend) return;
    if (!submitEmpty && currentValue.trim() === '' && currentFiles.length === 0) return;
    let messagePrefix = '';
    if (effectiveSearch) messagePrefix = '[Search: ';
    else if (effectiveThink) messagePrefix = '[Think: ';
    else if (effectiveCanvas) messagePrefix = '[Canvas: ';
    const formatted = messagePrefix && currentValue.trim() ? `${messagePrefix}${currentValue}]` : currentValue;
    const outgoingFiles = [...currentFiles];
    if (clearOnSend) clearDraft();
    onSend(formatted, outgoingFiles);
  }, [canSend, clearDraft, clearOnSend, currentFiles, currentValue, disabled, effectiveCanvas, effectiveSearch, effectiveThink, isLoading, isRecording, onSend]);

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const handleRecorderStop = useCallback(() => {
    const seconds = recordingSecondsRef.current;
    const chunks = chunksRef.current;
    chunksRef.current = [];
    const shouldSend = sendVoiceOnStopRef.current;
    stopTimer();
    stopStream();
    recorderRef.current = null;
    setIsRecording(false);
    setRecordingSeconds(0);
    recordingSecondsRef.current = 0;
    if (!shouldSend || chunks.length === 0) return;
    const { extension, type } = recorderMime();
    const blob = new Blob(chunks, type ? { type } : undefined);
    const voiceFile = new File([blob], `voice-message.${extension}`, { type: blob.type || 'audio/webm' });
    if (clearOnSend) clearDraft();
    onSend(`[Voice message - ${formatDuration(seconds)}]`, [voiceFile]);
  }, [clearDraft, clearOnSend, onSend, stopStream, stopTimer]);

  const startRecording = useCallback(async () => {
    if (disabled || isLoading || isRecording) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setInlineError('Microphone recording is unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const { type } = recorderMime();
      const recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      recorderRef.current = recorder;
      chunksRef.current = [];
      sendVoiceOnStopRef.current = true;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = handleRecorderStop;
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingSecondsRef.current = 0;
      timerRef.current = window.setInterval(() => {
        recordingSecondsRef.current += 1;
        setRecordingSeconds(recordingSecondsRef.current);
      }, 1000);
    } catch {
      stopStream();
      setInlineError('Microphone permission was denied, so nothing was recorded.');
    }
  }, [disabled, handleRecorderStop, isLoading, isRecording, stopStream]);

  const stopRecording = useCallback(() => {
    sendVoiceOnStopRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { handleRecorderStop(); }
    } else {
      handleRecorderStop();
    }
  }, [handleRecorderStop]);

  // Stop capture silently on unmount — never send a half-finished recording.
  useEffect(() => () => {
    sendVoiceOnStopRef.current = false;
    stopTimer();
    stopStream();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.onstop = null;
      try { recorder.stop(); } catch { /* already stopped */ }
    }
    recorderRef.current = null;
  }, [stopStream, stopTimer]);

  // Move focus into the preview dialog when it opens.
  useEffect(() => {
    if (selectedImage) dialogCloseRef.current?.focus();
  }, [selectedImage]);

  // Escape closes the image preview.
  useEffect(() => {
    if (!selectedImage) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedImage(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [selectedImage]);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      handleSubmit();
    }
  };

  const droppedFiles = (event: DragEvent) => Array.from(event.dataTransfer.files ?? []);

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = Array.from(event.clipboardData?.files ?? []).filter((file) => file.size > 0);
    if (pasted.length > 0) {
      event.preventDefault();
      addFiles(pasted);
    }
  };

  const toggleMode = (mode: PromptBoxMode) => {
    if (mode === 'search') {
      setShowSearch((prev) => !prev);
      setShowThink(false);
    } else if (mode === 'think') {
      setShowThink((prev) => !prev);
      setShowSearch(false);
    } else {
      setShowCanvas((prev) => !prev);
    }
  };

  const resolvedPlaceholder = effectiveSearch
    ? 'Search the web...'
    : effectiveThink
      ? 'Think deeply...'
      : effectiveCanvas
        ? 'Create on canvas...'
        : placeholder;

  const actionLabel = isRecording
    ? 'Stop recording'
    : isLoading
      ? (onStop ? 'Stop generation' : 'Generating')
      : hasContent
        ? (sendLabel ?? 'Send message')
        : showVoice && !allowEmptySubmit ? 'Voice message' : (sendLabel ?? 'Send message');
  const actionDisabled = disabled
    || (isLoading ? !onStop : hasContent ? !canSend : !(showVoice || allowEmptySubmit));

  const handleActionClick = () => {
    if (isRecording) {
      stopRecording();
    } else if (isLoading) {
      onStop?.();
    } else if (hasContent) {
      handleSubmit();
    } else if (allowEmptySubmit && !showVoice) {
      handleSubmit(true);
    } else {
      void startRecording();
    }
  };

  const classNames = [
    'ai-prompt-box',
    variant === 'light' ? 'ai-prompt-box--light' : '',
    isLoading ? 'is-loading' : '',
    dragging ? 'is-dragging' : '',
    className ?? '',
  ].filter(Boolean).join(' ');

  const toggleButton = (mode: PromptBoxMode, label: string, Icon: typeof Globe) => {
    const active = mode === 'search' ? showSearch : mode === 'think' ? showThink : showCanvas;
    return (
      <button
        type="button"
        className={`ai-prompt-box__toggle ai-prompt-box__toggle--${mode}${active ? ' is-active' : ''}`}
        onClick={() => toggleMode(mode)}
        aria-pressed={active}
        aria-label={label}
        title={label}
        disabled={disabled || isRecording}
      >
        <span className="ai-prompt-box__toggle-icon" aria-hidden="true"><Icon className="h-4 w-4" /></span>
        <span className="ai-prompt-box__toggle-label" aria-hidden="true">{label}</span>
      </button>
    );
  };

  return (
    <div
      ref={ref}
      className={classNames}
      data-prompt-state={isLoading ? 'loading' : isRecording ? 'recording' : 'idle'}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
      }}
      onDrop={(event) => { event.preventDefault(); setDragging(false); if (!disabled && !isRecording) addFiles(droppedFiles(event)); }}
    >
      {currentFiles.length > 0 && !isRecording && (
        <div className="ai-prompt-box__files">
          {currentFiles.map((file, index) => {
            const preview = previews[fileKey(file)];
            if (file.type.startsWith('image/') && preview) {
              return (
                <div className="ai-prompt-box__thumb" key={fileKey(file)}>
                  <button
                    type="button"
                    className="ai-prompt-box__thumb"
                    style={{ border: 0, width: '100%', height: '100%' }}
                    onClick={() => setSelectedImage({ name: file.name, src: preview })}
                    aria-label={`Preview ${file.name}`}
                  >
                    <img src={preview} alt="" />
                  </button>
                  <button type="button" className="ai-prompt-box__file-remove" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            }
            return (
              <span className="ai-prompt-box__file-chip" key={fileKey(file)}>
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{file.name}</span>
                <button type="button" className="ai-prompt-box__file-remove" onClick={() => removeFile(index)} aria-label={`Remove ${file.name}`}>
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className={`ai-prompt-box__textarea-wrap${isRecording ? ' is-recording' : ''}`} aria-hidden={isRecording || undefined}>
        <textarea
          ref={textareaRef}
          id={id}
          className="ai-prompt-box__textarea"
          value={currentValue}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          disabled={disabled || isRecording}
          placeholder={resolvedPlaceholder}
          maxLength={maxLength}
          rows={1}
          aria-label={ariaLabel}
          aria-describedby={ariaDescribedBy}
          tabIndex={isRecording ? -1 : undefined}
        />
      </div>

      {isRecording && (
        <div className="ai-prompt-box__recorder" role="status" aria-label={`Recording, ${formatDuration(recordingSeconds)}`}>
          <span className="ai-prompt-box__recorder-time">
            <span className="ai-prompt-box__recorder-dot" aria-hidden="true" />
            {formatDuration(recordingSeconds)}
          </span>
          <span className="ai-prompt-box__recorder-bars" aria-hidden="true">
            {RECORDER_BAR_HEIGHTS.map((height, i) => (
              <span
                key={i}
                className="ai-prompt-box__recorder-bar"
                style={{ height: `${height}%`, animationDelay: `${i * 0.05}s`, animationDuration: `${0.5 + (i % 5) * 0.12}s` }}
              />
            ))}
          </span>
        </div>
      )}

      {inlineError && (
        <p className="ai-prompt-box__error" role="alert">{inlineError}</p>
      )}

      <div className="ai-prompt-box__actions">
        <div className={`ai-prompt-box__actions-left${isRecording ? ' is-recording' : ''}`} aria-hidden={isRecording || undefined}>
          {leadingActions}
          {showAttachments && (
            <>
              <button
                type="button"
                className="ai-prompt-box__icon-btn"
                onClick={() => uploadInputRef.current?.click()}
                disabled={disabled || isRecording}
                aria-label="Attach files"
                title="Attach files"
                tabIndex={isRecording ? -1 : undefined}
              >
                <Paperclip className="h-5 w-5" aria-hidden="true" />
              </button>
              <input
                ref={uploadInputRef}
                id={inputId ?? generatedInputId}
                className="ai-prompt-box__file-input"
                type="file"
                multiple
                accept={accept}
                onChange={(event) => {
                  addFiles(Array.from(event.target.files ?? []));
                  event.target.value = '';
                }}
                tabIndex={-1}
                aria-hidden="true"
              />
            </>
          )}
          {showSearchToggle && (
            <>
              <span className="ai-prompt-box__divider" aria-hidden="true" />
              {toggleButton('search', 'Search', Globe)}
            </>
          )}
          {showThinkToggle && (
            <>
              <span className="ai-prompt-box__divider" aria-hidden="true" />
              {toggleButton('think', 'Think', BrainCog)}
            </>
          )}
          {showCanvasToggle && (
            <>
              <span className="ai-prompt-box__divider" aria-hidden="true" />
              {toggleButton('canvas', 'Canvas', FolderCode)}
            </>
          )}
        </div>

        <button
          type="button"
          className={[
            'ai-prompt-box__action',
            isRecording ? 'is-recording' : isLoading ? 'is-loading' : hasContent ? 'has-content' : 'is-idle',
          ].join(' ')}
          onClick={handleActionClick}
          disabled={actionDisabled}
          aria-label={actionLabel}
          title={actionLabel}
        >
          {isRecording ? (
            <StopCircle className="h-5 w-5" aria-hidden="true" />
          ) : isLoading ? (
            <Square className="h-4 w-4 is-pulse" aria-hidden="true" />
          ) : hasContent || !showVoice || allowEmptySubmit ? (
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Mic className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {selectedImage && (
        <div className="ai-prompt-box__dialog-backdrop" onClick={() => setSelectedImage(null)}>
          <div
            className="ai-prompt-box__dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${selectedImage.name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <img src={selectedImage.src} alt={selectedImage.name} />
            <button
              type="button"
              className="ai-prompt-box__dialog-close"
              onClick={() => setSelectedImage(null)}
              aria-label="Close preview"
              ref={dialogCloseRef}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
});

PromptInputBox.displayName = 'PromptInputBox';
