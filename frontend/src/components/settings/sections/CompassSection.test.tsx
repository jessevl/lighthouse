/**
 * @file CompassSection.test.tsx
 * @description Settings, Compass: the kinds of AI text a person sees are the ones the server offers. Today's editor's
 * note has a switch only when the server lists it.
 */
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAiStore } from '@/stores/ai';
import type { AiStatus } from '@/types/api';

vi.mock('@/stores/auth', () => ({ useIsAdmin: () => false }));

import CompassSection from './CompassSection';

const status = (show: Record<string, boolean>) => ({ configured: true, can: show, show, hidden: [], languages: ['en'], voice: '', voices: [], models: {} }) as unknown as AiStatus;

describe('CompassSection', () => {
  const load = useAiStore.getState().load;
  afterEach(() => useAiStore.setState({ status: null, load }));

  it('has no switch for the editor’s note while the server does not offer it', () => {
    useAiStore.setState({ status: status({ summary: true, digest: true }), load: async () => {} });
    render(<CompassSection />);
    expect(screen.getByText('AI summaries')).toBeTruthy();
    expect(screen.getByText('While you were away')).toBeTruthy();
    expect(screen.queryByText("Today's editor's note")).toBeNull();
  });

  it('shows it again when the server offers it', () => {
    useAiStore.setState({ status: status({ summary: true, today: true, digest: true }), load: async () => {} });
    render(<CompassSection />);
    expect(screen.getByText("Today's editor's note")).toBeTruthy();
  });
});
