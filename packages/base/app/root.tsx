import '@mantine/core/styles.css';
import {
  Badge,
  Button,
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
import type { ReactNode } from 'react';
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

export { shouldRevalidate } from './optimistic';

export function loader({ context }: Route.LoaderArgs) {
  const { name, color, words, demo } = context.get(appContext).club;
  return { name, color, words, demo };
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
  components: { Badge: Badge.extend({ defaultProps: { tt: 'none' } }) },
} as const;

/** Mantine's default colors are too pale to read easily. These reach 4.5:1 for every color a club can pick. */
const darkerText: CSSVariablesResolver = theme => {
  const each = (name: string, change: (color: string) => string) =>
    Object.fromEntries(
      Object.entries(theme.colors).map(([color, shades]) => [`--mantine-color-${color}-${name}`, change(shades[9])]),
    );
  // Away from the text's color: black text gets a lighter button, and white text a darker one.
  const hover = (color: string) =>
    luminance(color) > theme.luminanceThreshold ? lighten(color, 0.1) : darken(color, 0.1);
  return {
    variables: each('filled-hover', hover),
    light: {
      ...each('light-color', color => darken(color, 0.35)),
      '--mantine-color-anchor': darken(theme.colors[theme.primaryColor]![9], 0.35),
      '--mantine-color-dimmed': 'var(--mantine-color-gray-7)',
      '--mantine-color-error': 'var(--mantine-color-red-9)',
    },
    dark: {
      '--mantine-color-anchor': theme.colors[theme.primaryColor]![3],
      '--mantine-color-dimmed': '#a6a7ab',
      '--mantine-color-error': 'var(--mantine-color-red-4)',
    },
  };
};

export function Layout({ children }: { children: ReactNode }) {
  const color = useRouteLoaderData<typeof loader>('root')?.color ?? 'gray';
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <ColorSchemeScript defaultColorScheme="auto" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <Meta />
        <Links />
      </head>
      <body style={{ overflowWrap: 'break-word' }}>
        <MantineProvider
          defaultColorScheme="auto"
          theme={createTheme({ primaryColor: color, defaultRadius: 'md', ...readable })}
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

export default function Root() {
  return <Outlet />;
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
        <Button component={Link} to="/" variant="light">
          Go to the schedule
        </Button>
      </Stack>
    </Container>
  );
}
