'use client';

import { useRouter } from 'next/navigation';
import {
  useEffect,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

/** Loads a console address without a full page load. The current address is loaded again. */
function useConsoleNavigation() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (href: string) =>
    startTransition(() => {
      if (href === window.location.pathname + window.location.search) router.refresh();
      else router.push(href);
    });
  return { pending, go };
}

function Loading() {
  return (
    <span role="status" className="loading">
      Loading…
    </span>
  );
}

/** Not next/link: prefetching would write staff page views to the audit history. */
export function NavLink({ href, children, ...props }: ComponentProps<'a'> & { href: string }) {
  const { pending, go } = useConsoleNavigation();
  const follow = (event: MouseEvent) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    go(href);
  };
  return (
    <a {...props} href={href} onClick={follow} aria-busy={pending || undefined}>
      {children}
      {pending && <Loading />}
    </a>
  );
}

/** Choosing from a list applies at once. The button still works, and reloads an unchanged filter. */
export function FilterForm({ children }: { children: ReactNode }) {
  const { pending, go } = useConsoleNavigation();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget))
      if (typeof value === 'string' && value.trim()) query.set(name, value.trim());
    go('/ops?' + query);
  };
  return (
    <form
      action="/ops"
      method="get"
      className="filters"
      aria-busy={pending || undefined}
      onSubmit={submit}
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) event.currentTarget.requestSubmit();
      }}
    >
      {children}
      {pending && <Loading />}
    </form>
  );
}

export function SignOutButton() {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // Going Back can bring back this page from memory after the session has ended.
    const reload = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', reload);
    return () => window.removeEventListener('pageshow', reload);
  }, []);
  return (
    <form
      action="/sign-out"
      method="post"
      onSubmit={() => {
        document.querySelector('main')?.setAttribute('inert', '');
        setLeaving(true);
      }}
    >
      <button className="signout">Sign out</button>
      {leaving && (
        <div role="status" className="signing-out">
          Signing out…
        </div>
      )}
    </form>
  );
}

const RETRY_SECONDS = 5;
const MAX_RETRIES = 24;

/** The API can take about a minute to wake up; the staff member is still signed in meanwhile. */
export function WaitForApi() {
  const router = useRouter();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= MAX_RETRIES) return;
    const timer = setTimeout(() => {
      setTries(tries + 1);
      router.refresh();
    }, RETRY_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [router, tries]);
  return (
    <section>
      <h1>{tries < MAX_RETRIES ? 'Connecting to the server…' : 'The server is not answering'}</h1>
      <p role="status">
        {tries < MAX_RETRIES
          ? 'You are still signed in. The server may take up to a minute to start, and this page opens by itself when it is ready.'
          : 'You are still signed in. Refresh this page to try again.'}
      </p>
    </section>
  );
}
