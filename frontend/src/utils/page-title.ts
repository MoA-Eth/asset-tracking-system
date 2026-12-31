import { useEffect } from 'react';

/**
 * The top bar holds the one title of each page. A page whose title depends on what it is doing (the person
 * picker serves Issue, Transfer and Return) tells the top bar here; null goes back to the page's usual title.
 */
export type PageTitle = { title: string; subtitle: string } | null;

const EVENT = 'ats:page-title';

export const setPageTitle = (title: PageTitle) => {
  window.dispatchEvent(new CustomEvent<PageTitle>(EVENT, { detail: title }));
};

/** Sets the top bar's title while the page shows it, and puts the usual one back when it changes or goes */
export const usePageTitle = (title: PageTitle) => {
  const key = title ? `${title.title}\n${title.subtitle}` : '';
  useEffect(() => {
    if (!key) return;
    const [t, s] = key.split('\n');
    setPageTitle({ title: t, subtitle: s });
    return () => setPageTitle(null);
  }, [key]);
};

export const onPageTitle = (listener: (title: PageTitle) => void) => {
  const handler = (e: Event) => listener((e as CustomEvent<PageTitle>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
};
