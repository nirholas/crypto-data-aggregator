'use client';

import { startTransition } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Retry handler for route error boundaries. `reset()` alone only re-mounts the
 * client tree, so a page that threw while rendering on the server would
 * immediately show the same error. Refreshing the router refetches the server
 * render, and resetting inside the same transition swaps the boundary back to
 * the page once the new render arrives.
 */
export function useRouteRetry(reset: () => void): () => void {
  const router = useRouter();
  return () => {
    startTransition(() => {
      router.refresh();
      reset();
    });
  };
}
