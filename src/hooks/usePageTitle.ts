import { useEffect } from 'react';

const BASE_TITLE = 'STEAL this. — концепт-стор кроссовок и одежды';

export function usePageTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} — STEAL this.` : BASE_TITLE;
  }, [title]);
}
