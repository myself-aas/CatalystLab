import { useEffect, useMemo, useRef, useState } from 'react';

export interface StudioCommand {
  id: string;
  label: string;
  hint?: string;
  run(): void;
}

/**
 * Keyboard-first command palette for the studio editor (Plan 02 Task 7).
 * Hand-rolled instead of pulling the chatcn command palette (and its
 * dependency) into the studio route: the route has a 90 kB gzip ceiling and
 * this needs only a listbox, arrow keys and Enter. Commands run the same
 * draft ops/actions as the toolbar buttons — the palette owns no state of
 * its own beyond the query text.
 */
export function StudioCommandPalette({
  commands,
  onClose,
}: {
  commands: StudioCommand[];
  onClose(): void;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return commands;
    return commands.filter((command) => (
      command.label.toLowerCase().includes(needle)
      || command.hint?.toLowerCase().includes(needle)
    ));
  }, [commands, query]);

  // Reset the active row synchronously with the query change (render-time
  // adjustment). A post-render effect lags one commit: a fast typist (or
  // an automated Enter right after fill) could run the previously active
  // command — or none, when the stale index fell outside the shrunken
  // filtered list.
  const [prevQuery, setPrevQuery] = useState(query);
  if (query !== prevQuery) {
    setPrevQuery(query);
    setActiveIndex(0);
  }
  const clampedIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  function runCommand(command: StudioCommand) {
    onClose();
    command.run();
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => (current + delta + filtered.length) % filtered.length);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      const command = filtered[clampedIndex];
      if (command) runCommand(command);
    }
  }

  const active = filtered[clampedIndex];

  return (
    <div
      className="studio-palette-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="studio-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Studio commands"
        onKeyDown={handleKeyDown}
      >
        <input
          ref={inputRef}
          type="text"
          className="studio-palette-input"
          aria-label="Search commands"
          role="combobox"
          aria-expanded="true"
          aria-controls="studio-command-list"
          aria-activedescendant={active ? `studio-command-${active.id}` : undefined}
          placeholder="Type a command…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <ul id="studio-command-list" role="listbox" aria-label="Commands" className="studio-palette-list">
          {filtered.map((command, index) => (
            <li
              key={command.id}
              id={`studio-command-${command.id}`}
              role="option"
              aria-selected={index === clampedIndex}
              className={`studio-palette-option${index === clampedIndex ? ' is-active' : ''}`}
              onPointerEnter={() => setActiveIndex(index)}
              onClick={() => runCommand(command)}
            >
              <span>{command.label}</span>
              {command.hint && <span className="studio-palette-hint">{command.hint}</span>}
            </li>
          ))}
          {filtered.length === 0 && (
            <li className="studio-palette-empty">No matching commands.</li>
          )}
        </ul>
        <p className="studio-palette-note">Arrow keys to move · Enter to run · Esc to close</p>
      </div>
    </div>
  );
}
