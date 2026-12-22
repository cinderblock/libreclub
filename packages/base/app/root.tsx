import '@mantine/core/styles.css';
import {
  Button,
  ColorSchemeScript,
  Container,
  createTheme,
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

export function loader({ context }: Route.LoaderArgs) {
  const { name, color, words, demo } = context.get(appContext).club;
  return { name, color, words, demo };
}

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: loaderData?.name ?? 'LibreClub' }];

export function useClub() {
  const club = useRouteLoaderData<typeof loader>('root');
  if (!club) throw new Error('Club settings are not loaded');
  return club;
}

// Mantine's defaults put white text on light colors, and gray text that is too pale to read easily.
const readable = { primaryShade: { light: 9, dark: 8 }, autoContrast: true } as const;
const darkerDimmed: CSSVariablesResolver = () => ({
  variables: {},
  light: { '--mantine-color-dimmed': 'var(--mantine-color-gray-7)' },
  dark: {},
});

export function Layout({ children }: { children: ReactNode }) {
  const color = useRouteLoaderData<typeof loader>('root')?.color ?? 'gray';
  return (
    <html lang="en" {...mantineHtmlProps}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <ColorSchemeScript defaultColorScheme="auto" />
        <Meta />
        <Links />
      </head>
      <body style={{ overflowWrap: 'break-word' }}>
        <MantineProvider
          defaultColorScheme="auto"
          theme={createTheme({ primaryColor: color, defaultRadius: 'md', ...readable })}
          cssVariablesResolver={darkerDimmed}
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
