import { useEffect } from 'react';

export function MaterialWebLoader() {
  useEffect(() => {
    void import('@material/web/all.js');
  }, []);

  return null;
}
