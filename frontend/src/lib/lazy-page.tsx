import { type ComponentType, lazy } from 'react';

/**
 * A page loaded on first use (#450). Until its chunk arrives the nearest Suspense shows its fallback; once
 * `preload()` has resolved (the app calls it when the browser is idle, tests may call it up front) the page
 * renders at once, with no extra suspended render. A chunk that failed to load is tried again on the next call.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
  let loaded: ComponentType<P> | undefined;
  const preload = () =>
    load().then((component) => {
      loaded = component;
      return { default: component };
    });
  const Lazy = lazy(preload) as unknown as ComponentType<P>;
  const Page = (props: P) => {
    const Loaded = loaded;
    return Loaded ? <Loaded {...props} /> : <Lazy {...props} />;
  };
  return Object.assign(Page, { preload });
}
