import '@mantine/core/styles.css';
import {
  Badge,
  Button,
  Chip,
  CloseButton,
  ColorSchemeScript,
  Container,
  createTheme,
  darken,
  lighten,
  luminance,
  mantineHtmlProps,
  MantineProvider,
  Stack,
  Text,
  Title,
  type CSSVariablesResolver,
} from '@mantine/core';
import { useEffect, type ReactNode } from 'react';
import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteLoaderData,
} from 'react-router';
import { appContext } from '../server/context';
import type { Route } from './+types/root';
import { brandColors, brandShades } from './brand';
import { appIconUrl, imageUrl } from './club-name';
import { retryScripts } from './retry-scripts';
import classes from './root.module.css';
import { useStayCurrent } from './stay-current';

export { shouldRevalidateAround as shouldRevalidate } from './optimistic';

export function loader({ context }: Route.LoaderArgs) {
  const { club, unofficial } = context.get(appContext);
  const { name, color, words, logo, icon, appIcon, demo } = club;
  return { name, color, words, logo, icon, appIcon, demo, unofficial };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.name ?? 'LibreClub' }];

/** For a page's own `meta`: its name, then the club's. */
export function pageTitle(matches: readonly ({ id: string; loaderData?: unknown } | undefined)[], page: string) {
  const club = matches.find(match => match?.id === 'root')?.loaderData as { name: string } | undefined;
  return [{ title: club ? `${page} · ${club.name}` : page }];
}

export function useClub() {
  const club = useRouteLoaderData<typeof loader>('root');
  if (!club) throw new Error('Club settings are not loaded');
  return club;
}

const readable = {
  primaryShade: 9,
  autoContrast: true,
  // Black text on the lighter colors, where white would be hard to read.
  luminanceThreshold: 0.18,
  primaryColor: 'brand',
  defaultRadius: 'md',
  focusClassName: classes.focus,
  components: {
    Badge: Badge.extend({ defaultProps: { tt: 'none' } }),
    // Without a color of its own, a chosen chip ignores `autoContrast`.
    Chip: Chip.extend({ defaultProps: { color: 'brand' } }),
  },
} as const;

/** Mantine's default colors are too pale to read easily. These reach 4.5:1, whatever color a club picks. */
const darkerText: CSSVariablesResolver = theme => {
  const each = (name: string, change: (color: string) => string) =>
    Object.fromEntries(
      Object.entries(theme.colors).map(([color, shades]) => [`--mantine-color-${color}-${name}`, change(shades[9])]),
    );
  // Away from the text's color: black text gets a lighter button, and white text a darker one.
  const hover = (color: string) =>
    luminance(color) > theme.luminanceThreshold ? lighten(color, 0.1) : darken(color, 0.1);
  const brand = brandColors(theme.colors.brand![9]);
  return {
    variables: each('filled-hover', hover),
    light: {
      ...each('light-color', color => darken(color, 0.35)),
      ...brand.light,
      '--mantine-color-dimmed': 'var(--mantine-color-gray-7)',
      '--mantine-color-error': 'var(--mantine-color-red-9)',
    },
    dark: {
      ...brand.dark,
      // Mantine's is nearly white, so "Remove" would look like any other button.
      '--mantine-color-red-light-color': 'var(--mantine-color-red-4)',
      '--mantine-color-dimmed': '#a6a7ab',
      '--mantine-color-error': 'var(--mantine-color-red-4)',
    },
  };
};

export function Layout({ children }: { children: ReactNode }) {
  // Missing when the club's settings failed to load, so the error page is gray.
  const {
    color = '#495057',
    icon = null,
    appIcon = null,
    unofficial,
  } = useRouteLoaderData<typeof loader>('root') ?? {};
  useEffect(() => {
    document.documentElement.dataset.started = '';
  }, []);
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <script dangerouslySetInnerHTML={{ __html: retryScripts }} />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <ColorSchemeScript defaultColorScheme="auto" />
        {icon ? (
          <link rel="icon" href={imageUrl(icon)} type="image/png" />
        ) : (
          <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        )}
        <link rel="apple-touch-icon" href={appIconUrl(appIcon)} />
        <link rel="manifest" href="/manifest.webmanifest" />
        {unofficial && (
          <>
            <meta name="robots" content="noindex, nofollow" />
            <script dangerouslySetInnerHTML={{ __html: hideDismissed }} />
          </>
        )}
        <Meta />
        <Links />
      </head>
      <body style={{ overflowWrap: 'break-word' }}>
        <MantineProvider
          defaultColorScheme="auto"
          theme={createTheme({ ...readable, colors: { brand: brandShades(color) } })}
          cssVariablesResolver={darkerText}
        >
          {children}
        </MantineProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

const DISMISSED = 'libreclub-demo-dismissed';

/** Runs before the page shows, because the server can't know who dismissed the banner. Storage can be blocked. */
const hideDismissed = `try{if(localStorage.getItem('${DISMISSED}'))document.documentElement.dataset.demoDismissed=''}catch{}`;

function dismiss() {
  document.documentElement.dataset.demoDismissed = '';
  try {
    localStorage.setItem(DISMISSED, 'yes');
  } catch (error) {
    // It comes back on the next visit.
    console.warn('This browser doesn’t let the demo remember that', error);
  }
}

/** So nobody mistakes a demo made for a club for the club's own site. Stays until it's dismissed in this browser. */
function Unofficial() {
  const { unofficial, words } = useClub();
  if (!unofficial) return null;
  return (
    <aside className={classes.unofficial}>
      <div>
        This is an unofficial demo, not the real {unofficial.club} website. The people and {words.session.many} are made
        up. <a href={unofficial.url}>Go to the real website</a>
      </div>
      <CloseButton aria-label="Dismiss" c="inherit" variant="transparent" size="lg" onClick={dismiss} />
    </aside>
  );
}

export default function Root() {
  useStayCurrent();
  useEffect(() => {
    // Missing where the page isn't secure, such as a phone on the dev server.
    navigator.serviceWorker?.register('/sw.js').catch((error: unknown) => console.error(error));
  }, []);
  return (
    <>
      <Unofficial />
      <Outlet />
    </>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const known = isRouteErrorResponse(error);
  const title =
    known && error.status === 404
      ? 'Page not found'
      : known && error.status === 403
        ? 'Not allowed'
        : 'Something went wrong';
  const detail = known && typeof error.data === 'string' && error.status !== 404 ? error.data : undefined;
  return (
    <Container size="xs" py="xl">
      <Stack align="flex-start">
        <Title order={1}>{title}</Title>
        {detail && <Text>{detail}</Text>}
        {import.meta.env.DEV && error instanceof Error && <pre>{error.stack}</pre>}
        <Button component={Link} to="/schedule" variant="light">
          Go to the schedule
        </Button>
      </Stack>
    </Container>
  );
}
