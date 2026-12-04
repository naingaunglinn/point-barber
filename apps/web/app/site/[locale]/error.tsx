'use client';

import { useEffect } from 'react';

import { ErrorView } from '../../../components/site/ErrorView';
import { reportCaught } from '../../../lib/observability/browser';

// The error page of the site tree (FE-SYS-02): a render error of a page shows inside the frame, reports itself when
// error reporting is on (add-staging-deploy design D10) and offers a retry.
export default function SiteError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  useEffect(() => {
    reportCaught(error);
  }, [error]);
  return <ErrorView onRetry={reset} />;
}
