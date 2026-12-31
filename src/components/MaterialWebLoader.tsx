import { useEffect } from 'react';

export function MaterialWebLoader() {
  useEffect(() => {
    // Progressive enhancement: a failed load must not surface as an
    // unhandled rejection (WebKit rejects this import when a module
    // fetch is disturbed, e.g. mid-reload).
    void import('@material/web/all.js').catch(() => undefined);
  }, []);

  return null;
}
