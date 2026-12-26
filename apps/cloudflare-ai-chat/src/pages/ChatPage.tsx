import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { MODELS, type ModelId } from '../models';
import { readWorkersAiStream } from '../stream';
import { chatRequestMessages, type ChatMessage } from '../chatHistory';

const STARTERS = [
  'Explain a difficult idea in simple terms',
  'Help me plan a small project',
  'Give me three ideas for a weekend',
];

export function ChatPage() {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [model, setModel] = useState<ModelId>(MODELS[0].id);
  const [prompt, setPrompt] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const endOfMessages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'end' });
  }, [messages]);

  async function sendMessage(event?: FormEvent) {
    event?.preventDefault();
    const content = prompt.trim();
    if (!content || isLoading) return;

    const nextMessages = [...messages, { role: 'user' as const, content }];
    const withPlaceholder = [...nextMessages, { role: 'assistant' as const, content: '' }];
    setMessages(withPlaceholder);
    setPrompt('');
    setError('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, messages: chatRequestMessages(nextMessages) }),
      });

      if (!response.ok) {
        let message = 'The request could not be completed.';
        try {
          const body: unknown = await response.json();
          if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
            message = body.error;
          }
        } catch {
          message = 'The server returned an invalid error response.';
        }
        throw new Error(message);
      }

      if (!response.body) throw new Error('The server did not start a response stream.');

      for await (const text of readWorkersAiStream(response.body)) {
        setMessages((current) => current.map((item, index) =>
          index === current.length - 1 ? { ...item, content: item.content + text } : item,
        ));
      }
    } catch (caught) {
      setMessages((current) => current.filter((item) => item.content.length > 0));
      setError(caught instanceof Error ? caught.message : 'The response could not be completed.');
    } finally {
      setIsLoading(false);
    }
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage();
    }
  }

  function startNewChat() {
    if (isLoading) return;
    setMessages([]);
    setPrompt('');
    setError('');
  }

  function handleModelChange(value: string) {
    const nextModel = MODELS.find((item) => item.id === value);
    if (nextModel) setModel(nextModel.id);
  }

  const selectedModel = MODELS.find((item) => item.id === model) ?? MODELS[0];

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true">C</span>
          <span>Catalyst<span className="brand-light">Lab</span></span>
        </Link>
        <button className="new-chat" type="button" onClick={startNewChat} disabled={isLoading}>
          <span aria-hidden="true">+</span> New chat
        </button>
        <div className="sidebar-spacer" />
        <div className="sidebar-note">
          <span className="status-dot" />
          <span>Powered by Workers AI</span>
        </div>
        <div className="sidebar-footer">A small place for big ideas.</div>
      </aside>

      <section className="chat-panel" aria-label="AI chat">
        <header className="topbar">
          <div className="topbar-title">
            <span className="eyebrow">PLAYGROUND</span>
            <span className="topbar-heading">A conversation, started.</span>
          </div>
          <label className="model-select">
            <span className="model-label">MODEL</span>
            <select
              aria-label="Choose model"
              value={model}
              onChange={(event) => handleModelChange(event.target.value)}
              disabled={isLoading}
            >
              {MODELS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
              ))}
            </select>
          </label>
        </header>

        <div className="conversation">
          {messages.length === 0 ? (
            <div className="welcome">
              <span className="welcome-spark" aria-hidden="true">✳</span>
              <p className="eyebrow">YOUR THINKING PARTNER</p>
              <h1>What’s on your mind?</h1>
              <p className="welcome-copy">
                Ask a question, explore an idea, or start with one of these.
              </p>
              <div className="starter-grid">
                {STARTERS.map((starter, index) => (
                  <button
                    className="starter-card"
                    key={starter}
                    type="button"
                    onClick={() => setPrompt(starter)}
                  >
                    <span className="starter-number">0{index + 1}</span>
                    <span>{starter}</span>
                    <span className="starter-arrow" aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message, index) => (
                <article className={`message message-${message.role}`} key={`${index}-${message.role}`}>
                  <div className="message-avatar" aria-hidden="true">
                    {message.role === 'user' ? 'Y' : '✳'}
                  </div>
                  <div className="message-content">
                    <div className="message-name">{message.role === 'user' ? 'You' : selectedModel.label}</div>
                    <p>{message.content || (isLoading ? <span className="typing-indicator">Thinking…</span> : '')}</p>
                  </div>
                </article>
              ))}
              <div ref={endOfMessages} />
            </div>
          )}
        </div>

        <footer className="composer-wrap">
          {error && <p className="error-message" role="alert">{error}</p>}
          <form className="composer" onSubmit={(event) => void sendMessage(event)}>
            <textarea
              aria-label="Your message"
              placeholder="Message CatalystLab AI…"
              rows={2}
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              onKeyDown={handleComposerKeyDown}
              maxLength={4_000}
              disabled={isLoading}
            />
            <div className="composer-bottom">
              <span className="composer-hint">Enter to send · Shift + Enter for a new line</span>
              <button
                className="send-button"
                type="submit"
                aria-label="Send message"
                disabled={!prompt.trim() || isLoading}
              >
                {isLoading ? <span className="send-spinner" aria-hidden="true" /> : <span aria-hidden="true">↑</span>}
              </button>
            </div>
          </form>
          <p className="disclaimer">
            Responses are generated by {selectedModel.label}. Check important information.
          </p>
        </footer>
      </section>
    </main>
  );
}
