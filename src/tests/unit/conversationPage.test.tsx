import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ConversationPage } from '@/pages/ConversationPage';

// The /chat route renders the chatcn chatbot block on local structural state.
// These tests exercise the real component tree (thread, composer, streaming)
// so a broken integration fails here instead of at runtime in the browser.

const renderPage = () =>
  render(
    <MemoryRouter>
      <ConversationPage />
    </MemoryRouter>,
  );

describe('chatcn chatbot page', () => {
  it('renders the seeded thread, composer and model picker', async () => {
    renderPage();
    expect(
      await screen.findByText(/Welcome to clab chat/),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Ask anything/)).toBeInTheDocument();
    expect(screen.getByText('Demo Echo')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Conversation demo' })).toBeInTheDocument();
    expect(screen.getByText(/standalone Worker-backed chat is separate/i)).toBeInTheDocument();
  });

  it('streams an echo reply for a sent message', async () => {
    renderPage();
    const input = await screen.findByPlaceholderText(/Ask anything/);
    fireEvent.change(input, { target: { value: 'hello lab' } });
    expect(input).toHaveValue('hello lab');
    fireEvent.click(screen.getByRole('button', { name: /send message/i }));

    expect((await screen.findAllByText('hello lab')).length).toBeGreaterThan(0);
    expect(
      (await screen.findAllByText(/Echo — local demo/, {}, { timeout: 5_000 }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('clears the thread through New chat and shows the empty state', async () => {
    renderPage();
    await screen.findByText(/Welcome to clab chat/);
    fireEvent.click(screen.getByRole('button', { name: /new chat/i }));
    expect(
      await screen.findByText(/What should we work on\?/),
    ).toBeInTheDocument();
  });
});
