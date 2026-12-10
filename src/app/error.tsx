'use client';

import { ErrorFallback } from '@/components/ErrorBoundary';
import { useRouteRetry } from '@/lib/use-route-retry';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const retry = useRouteRetry(reset);

  return (
    <div className="min-h-screen flex items-center justify-center bg-surface px-4">
      <ErrorFallback
        error={error}
        onRetry={retry}
        title="This page could not load"
        description="Market data is temporarily unavailable. The data provider may be rate limiting requests or did not answer in time. Try again in a few seconds."
      />
    </div>
  );
}
