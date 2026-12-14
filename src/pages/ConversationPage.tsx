import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Conversation, ConversationContent } from '../components/ui/chatcn/conversation';
import { ScrollToBottom } from '../components/ui/chatcn/scroll-to-bottom';

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

// The data-slot/data-role attributes are part of the chatcn contract: the
// Conversation anchor scrolls new user turns near the top by matching
// [data-slot="message"][data-role="user"].
const seedTurns: ChatTurn[] = [
  {
    id: 'seed-1',
    role: 'user',
    text: 'Open the starter and check why autosave reports a revision conflict.',
  },
  {
    id: 'seed-2',
    role: 'assistant',
    text: 'The save endpoint compares the revision you sent against the row in lab_projects. When they differ it answers 409 instead of overwriting — reload the latest revision, then save again.',
  },
  {
    id: 'seed-3',
    role: 'user',
    text: 'And the preview stays sandboxed while I edit?',
  },
  {
    id: 'seed-4',
    role: 'assistant',
    text: 'Yes — project source is only ever sent to CodeSandbox Sandpack. It is never evaluated in the CatalystLab origin or the Express process.',
  },
];

const cannedReplies = [
  'Scroll up anywhere in the thread and stick-to-bottom releases in the same event; returning to the bottom 64 px re-engages it.',
  'New user turns anchor near the top so the reply has room to stream underneath them.',
  'The pill re-engages the follow and reports unread messages while you are reading older turns.',
  'History prepended above the reader keeps their place through overflow-anchor and a manual fallback.',
];

export function ConversationPage() {
  const [turns, setTurns] = useState<ChatTurn[]>(seedTurns);
  const [draft, setDraft] = useState('');
  const replyIndex = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    setTurns((current) => [...current, { id: `u-${Date.now()}`, role: 'user', text }]);
    const reply = cannedReplies[replyIndex.current % cannedReplies.length];
    replyIndex.current += 1;
    timers.current.push(
      window.setTimeout(() => {
        setTurns((current) => [...current, { id: `a-${Date.now()}`, role: 'assistant', text: reply }]);
      }, 700),
    );
  }

  return (
    <div className="dark flex h-dvh flex-col bg-chatcn-bg text-chatcn-fg chatcn-text-14">
      <header className="flex items-center justify-between gap-4 border-b border-chatcn-border px-4 py-3 sm:px-6">
        <Link to="/lab" className="chatcn-focus rounded-lg text-chatcn-fg-muted hover:text-chatcn-fg">
          ← Workspace
        </Link>
        <span className="chatcn-text-13 font-medium">Conversation</span>
        <span className="chatcn-text-13 text-chatcn-fg-subtle">chatcn thread scroller</span>
      </header>

      <Conversation className="min-h-0 flex-1">
        <ConversationContent>
          {turns.map((turn) => (
            <div
              key={turn.id}
              data-slot="message"
              data-role={turn.role}
              className={turn.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
            >
              <p
                className={
                  turn.role === 'user'
                    ? 'max-w-[80%] rounded-2xl rounded-br-md bg-chatcn-primary px-4 py-2.5 text-chatcn-primary-fg shadow-chatcn-sm'
                    : 'max-w-[85%] rounded-2xl rounded-bl-md border border-chatcn-border bg-chatcn-card px-4 py-2.5 text-chatcn-fg shadow-chatcn-xs'
                }
              >
                {turn.text}
              </p>
            </div>
          ))}
        </ConversationContent>
        <ScrollToBottom />
      </Conversation>

      <form onSubmit={submit} className="flex items-center gap-2 border-t border-chatcn-border px-4 py-3 sm:px-6">
        <label htmlFor="chatcn-composer" className="sr-only">
          Message
        </label>
        <input
          id="chatcn-composer"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Ask the workspace…"
          className="chatcn-focus min-w-0 flex-1 rounded-xl border border-chatcn-border bg-chatcn-inset px-4 py-2.5 text-chatcn-fg outline-none placeholder:text-chatcn-fg-faint"
        />
        <button
          type="submit"
          className="chatcn-focus chatcn-press rounded-xl bg-chatcn-primary px-4 py-2.5 chatcn-text-13 font-medium text-chatcn-primary-fg"
        >
          Send
        </button>
      </form>
    </div>
  );
}

export default ConversationPage;
