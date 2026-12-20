import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoadingIndicator } from './LoadingIndicator';

describe('LoadingIndicator', () => {
  it('announces its visible label as a status', () => {
    render(<LoadingIndicator label="Loading fleet…" />);

    expect(screen.getByRole('status')).toHaveAccessibleName('Loading fleet…');
    expect(screen.getByText('Loading fleet…')).toBeInTheDocument();
  });

  it('hides immediately when inactive and no minimum is configured', () => {
    const { rerender } = render(<LoadingIndicator />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    rerender(<LoadingIndicator active={false} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('LoadingIndicator minimum display duration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps a fast load on screen until the minimum has elapsed, then hides', () => {
    const { rerender } = render(<LoadingIndicator minDisplayMs={300} />);

    // The data arrives after only 50ms.
    act(() => {
      vi.advanceTimersByTime(50);
    });
    rerender(<LoadingIndicator active={false} minDisplayMs={300} />);
    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(screen.getByRole('status')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('hides at once when the load already took longer than the minimum', () => {
    const { rerender } = render(<LoadingIndicator minDisplayMs={300} />);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    rerender(<LoadingIndicator active={false} minDisplayMs={300} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('never shows when it starts inactive', () => {
    render(<LoadingIndicator active={false} minDisplayMs={300} />);

    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('stays visible if loading resumes before the minimum expires', () => {
    const { rerender } = render(<LoadingIndicator minDisplayMs={300} />);
    rerender(<LoadingIndicator active={false} minDisplayMs={300} />);
    act(() => {
      vi.advanceTimersByTime(100);
    });

    rerender(<LoadingIndicator active minDisplayMs={300} />);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
