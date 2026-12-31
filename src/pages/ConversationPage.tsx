import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SEOHead } from '../components/common/SEOHead';
import {
  Chatbot,
  type ChatbotChat,
  type ChatbotStatus,
} from '@/components/chatcn/chatbot/chatbot';
import type { ChatcnMessage, ChatcnTextPart } from '@/lib/chatcn-types';

// Local structural demo thread: the chatcn chatbot block is typed structurally,
// so it runs on plain React state here — no model runtime is wired, replies are
// streamed echoes generated in this file.

const seedMessages: ChatcnMessage[] = [
  {
    id: 'seed-a1',
    role: 'assistant',
    parts: [
      { type: 'step-start' },
      {
        type: 'text',
        text: '**Welcome to clab chat.** This is a local conversation demo driven by the chatcn `chatbot` block — suggestions, attachments, the model picker and the stick-to-bottom conversation are live; replies are streamed echoes, because no model is wired.',
      },
    ],
  },
];

const suggestions = [
  'Open the starter and check why autosave reports a revision conflict.',
  'Summarize what changed in this branch so far.',
  'Draft a release note for the Supabase sign-in work.',
  'Plan the next sprint for the coding workspace.',
];

const models = [
  {
    id: 'demo-echo',
    name: 'Demo Echo',
    provider: 'local',
    description: 'Streams a local echo — no network',
    capabilities: ['tools' as const],
  },
  {
    id: 'demo-thinker',
    name: 'Demo Thinker',
    provider: 'local',
    description: 'Same echo with reasoning controls',
    capabilities: ['reasoning' as const, 'vision' as const],
  },
];

const echoReply = (prompt: string) =>
  `**Echo — local demo.** You asked: “${prompt}”\n\n` +
  'This block renders assistant turns through `MessageParts`, so reasoning, sources, ' +
  'tool cards and markdown all have a home here. Wire `actions.send` to a real ' +
  'runtime (for example `useChatcnChat`) and the same UI streams a model instead.';

export function ConversationPage() {
  const [messages, setMessages] = useState<ChatcnMessage[]>(seedMessages);
  const [status, setStatus] = useState<ChatbotStatus>('ready');
  const [model, setModel] = useState('demo-echo');
  const timers = useRef<number[]>([]);
  const streamTimer = useRef<number | null>(null);
  const replyCounter = useRef(0);

  const clearAllTimers = useCallback(() => {
    for (const timer of timers.current) window.clearTimeout(timer);
    timers.current = [];
    if (streamTimer.current !== null) {
      window.clearInterval(streamTimer.current);
      streamTimer.current = null;
    }
  }, []);

  useEffect(() => clearAllTimers, [clearAllTimers]);

  // Stream a reply word by word so the block's streaming affordances
  // (thinking indicator, streaming caret, stop control) are exercised.
  const streamReply = useCallback((messageId: string, full: string) => {
    const chunks = full.split(/(\s+)/);
    let at = 0;
    setStatus('streaming');
    streamTimer.current = window.setInterval(() => {
      at += 2;
      const text = chunks.slice(0, at).join('');
      const done = at >= chunks.length;
      setMessages((current) =>
        current.map((entry) =>
          entry.id === messageId
            ? {
                ...entry,
                parts: [
                  { type: 'step-start' },
                  { type: 'text', text } satisfies ChatcnTextPart,
                ],
              }
            : entry,
        ),
      );
      if (done && streamTimer.current !== null) {
        window.clearInterval(streamTimer.current);
        streamTimer.current = null;
        setStatus('ready');
      }
    }, 45);
  }, []);

  const send = useCallback(
    (text: string) => {
      const stamp = Date.now();
      const userId = `u-${stamp}`;
      const replyId = `a-${stamp}`;
      const reply = echoReply(text);
      setMessages((current) => [
        ...current,
        { id: userId, role: 'user', parts: [{ type: 'text', text }] },
        { id: replyId, role: 'assistant', parts: [{ type: 'step-start' }] },
      ]);
      setStatus('submitted');
      timers.current.push(
        window.setTimeout(() => streamReply(replyId, reply), 450),
      );
    },
    [streamReply],
  );

  const stop = useCallback(() => {
    clearAllTimers();
    setStatus('ready');
  }, [clearAllTimers]);

  const regenerate = useCallback(() => {
    clearAllTimers();
    const lastAssistant = [...messages]
      .reverse()
      .find((entry) => entry.role === 'assistant');
    const kept = lastAssistant
      ? messages.slice(0, messages.indexOf(lastAssistant))
      : messages;
    const lastUser = [...kept].reverse().find((entry) => entry.role === 'user');
    const firstPart = lastUser?.parts[0];
    const prompt =
      firstPart && firstPart.type === 'text'
        ? (firstPart as ChatcnTextPart).text
        : 'your last message';
    const replyId = `a-${Date.now()}-${(replyCounter.current += 1)}`;
    setMessages([
      ...kept,
      { id: replyId, role: 'assistant', parts: [{ type: 'step-start' }] },
    ]);
    setStatus('submitted');
    timers.current.push(
      window.setTimeout(() => streamReply(replyId, echoReply(prompt)), 350),
    );
  }, [messages, clearAllTimers, streamReply]);

  const chat: ChatbotChat = {
    chatcnMessages: messages,
    status,
    actions: { send, stop, regenerate },
    setMessages: (next) => setMessages(next as ChatcnMessage[]),
  };

  return (
    <div className="dark h-dvh bg-chatcn-bg text-chatcn-fg">
      <SEOHead title="Conversation demo" description="Local conversation demo; replies are echoes and no model is connected." canonicalPath="/chat" robots="noindex, nofollow" />
      <Chatbot
        chat={chat}
        title="Conversation demo"
        fullHeight
        suggestions={suggestions}
        models={models}
        model={model}
        onModelChange={setModel}
        footer={
          <span className="chatcn-text-13 text-chatcn-fg-subtle">
            Local demo thread — replies are streamed echoes, no model is wired. The standalone Worker-backed chat is separate.
          </span>
        }
        headerActions={
          <Link
            to="/workspace"
            className="chatcn-focus chatcn-text-13 rounded-lg text-chatcn-fg-muted hover:text-chatcn-fg"
          >
            ← Workspace
          </Link>
        }
        className="border-chatcn-border"
      />
    </div>
  );
}

export default ConversationPage;
