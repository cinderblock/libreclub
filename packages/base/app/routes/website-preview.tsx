import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { appContext } from '../../server/context';
import type { Website } from '../../server/site';
import { requireOwner, signedIn } from '../../server/viewer';
import { HomePage } from '../home-page';
import { listenForPictures } from '../photo-file';
import { pageTitle } from '../root';
import type { Route } from './+types/website-preview';
import { comingDays } from './upcoming';

export const middleware: Route.MiddlewareFunction[] = [signedIn];

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Website preview');

export async function loader({ context }: Route.LoaderArgs) {
  requireOwner(context);
  return { days: await comingDays(context.get(appContext)) };
}

/** What the editor sends. */
export interface Shown {
  website: Website;
  /** The section being edited, to scroll to. */
  show: string | null;
}

/** What it sends back: the section someone pointed at, and any photos they put there. */
export interface Picked {
  at: string | null;
  photos?: File[];
}

const tell = (message: Picked | 'preview-ready') => window.parent.postMessage(message, location.origin);

/** Named as the editor names them. */
function sectionAt(element: Element | null) {
  const section = element?.closest('main > section');
  return section ? section.id || 'cover' : null;
}

/** Links to other pages would leave the preview. The ones to a place on this page work. */
function stay(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (link && !link.getAttribute('href')?.startsWith('#')) event.preventDefault();
}

/** The real page, showing whatever the editor around it sends. */
export default function WebsitePreview({ loaderData }: Route.ComponentProps) {
  const [{ website, show }, setShown] = useState<Partial<Shown>>({});
  /** Already in view, because someone selected it here. */
  const picked = useRef<string>(null);
  useEffect(() => {
    const receive = ({ origin, source, data }: MessageEvent<Partial<Shown>>) => {
      if (origin === location.origin && source === window.parent && data.website) setShown(data);
    };
    window.addEventListener('message', receive);
    tell('preview-ready');
    const stop = listenForPictures((photos, target) => tell({ at: sectionAt(target) ?? picked.current, photos }));
    return () => {
      stop();
      window.removeEventListener('message', receive);
    };
  }, []);
  useEffect(() => {
    if (!show || show === picked.current) return;
    picked.current = null;
    const scroll = () => {
      // Not `scrollIntoView`, which would scroll the editor around this page too.
      const top = document.getElementById(show)?.getBoundingClientRect().top;
      window.scrollTo({ top: top === undefined ? 0 : top + window.scrollY });
    };
    scroll();
    // The page has no size while hidden, and moves everything when its width changes.
    let width = window.innerWidth;
    const resized = () => {
      if (window.innerWidth !== width) scroll();
      width = window.innerWidth;
    };
    window.addEventListener('resize', resized);
    return () => window.removeEventListener('resize', resized);
  }, [show]);
  if (!website) return null;
  return (
    // Not a control: the editor has a button for each section too.
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      onClickCapture={event => {
        stay(event);
        const at = event.target instanceof Element ? sectionAt(event.target) : null;
        if (!at) return;
        picked.current = at;
        tell({ at });
      }}
    >
      <HomePage website={website} days={loaderData.days} />
    </div>
  );
}
