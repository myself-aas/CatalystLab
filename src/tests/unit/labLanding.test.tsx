import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LabAuthPanel } from '@/pages/LabAuthPanel';

const renderLanding = () => render(<MemoryRouter><LabAuthPanel /></MemoryRouter>);

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('scrollTo', vi.fn());
});

describe('public workspace landing', () => {
  it('explains the real brief-to-preview workflow', () => {
    renderLanding();
    expect(screen.getByRole('heading', { name: /make the first version/i })).toBeInTheDocument();
    expect(screen.getByText('feel like yours.')).toBeInTheDocument();
    expect(screen.getByText(/not automatically generated into code/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /keep the making part simple/i })).toBeInTheDocument();
  });

  it('lets an example seed the brief composer', () => {
    renderLanding();
    fireEvent.click(screen.getByRole('button', { name: /a calm analytics dashboard for a small team/i }));
    expect(screen.getByLabelText(/what are you building/i)).toHaveValue('A calm analytics dashboard for a small team');
  });

  it('retains the brief for project creation after account sign-up', () => {
    renderLanding();
    fireEvent.change(screen.getByLabelText(/what are you building/i), {
      target: { value: 'A neighborhood bakery with an online menu' },
    });
    fireEvent.click(screen.getByRole('button', { name: /start a project/i }));
    expect(sessionStorage.getItem('clab.pendingBrief')).toBe('A neighborhood bakery with an online menu');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /let’s make a first version/i })).toBeInTheDocument();
  });

  it('opens sign-in and always shows the Google provider option', () => {
    renderLanding();
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /continue with google/i })).toBeInTheDocument();
  });
});
