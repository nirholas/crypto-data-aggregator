import { afterEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

/**
 * Pages now throw when CoinGecko is rate limiting instead of rendering (and
 * letting ISR cache) an empty table. The route error boundary is what the
 * visitor sees, so its Try again button has to refetch the server render.
 * reset() alone only re-mounts the client tree and would show the same error.
 */
const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import RouteError from '@/app/error';
import CoinPageError from '@/app/coin/[coinId]/error';
import LocaleCoinPageError from '@/app/[locale]/coin/[coinId]/error';

afterEach(() => {
  cleanup();
  refresh.mockReset();
});

describe.each([
  ['app/error', RouteError],
  ['coin/[coinId]/error', CoinPageError],
  ['[locale]/coin/[coinId]/error', LocaleCoinPageError],
])('%s', (_name, Boundary) => {
  it('refetches the server render and resets the boundary when Try again is pressed', () => {
    const reset = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<Boundary error={Object.assign(new Error('x'), { digest: 'abc' })} reset={reset} />);

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
  });
});

describe('app/error copy', () => {
  it('tells the visitor the data provider may be rate limiting and offers a way out', () => {
    render(<RouteError error={new Error('x')} reset={() => {}} />);

    expect(screen.getByText(/rate limiting|temporarily unavailable/i)).toBeTruthy();
    expect(screen.getByRole('link', { name: /go home/i })).toBeTruthy();
  });
});
