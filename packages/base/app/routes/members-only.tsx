import { Anchor, Box, Container, Group, ScrollArea, Text } from '@mantine/core';
import modules from '#modules';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { appContext } from '../../server/context';
import { identify, isStaff, viewerContext } from '../../server/viewer';
import { ClubName } from '../club-name';
import { DemoBanner } from '../demo';
import { refreshDevice } from '../device';
import { useClub } from '../root';
import type { Route } from './+types/members-only';

export { shouldRevalidateAround as shouldRevalidate } from '../optimistic';

export const middleware: Route.MiddlewareFunction[] = [
  async ({ context, request, url }, next) => {
    const cookies = await identify(context, request, url);
    const response = await next();
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    return response;
  },
];

export async function loader({ context }: Route.LoaderArgs) {
  const { d1, website } = context.get(appContext);
  const { role } = context.get(viewerContext);
  const staff = isStaff({ role });
  const problems = staff
    ? await d1
        .prepare(`SELECT count(*) AS n FROM report WHERE topic IS NOT NULL AND done_at IS NULL`)
        .first<number>('n')
    : 0;
  return {
    website: Boolean(website),
    staff,
    owner: role === 'owner',
    role,
    problems,
    menu: modules.flatMap(module => module.menu),
    manageMenu: staff ? modules.flatMap(module => module.manageMenu) : [],
  };
}

function NavItem({ to, end = true, children }: { to: string; end?: boolean; children: string }) {
  return (
    <Anchor
      component={NavLink}
      to={to}
      end={end}
      c="inherit"
      underline="never"
      py="xs"
      px={4}
      style={{ whiteSpace: 'nowrap' }}
    >
      {({ isActive }: { isActive: boolean }) => (
        <Text span fz={{ base: 'sm', xs: 'md' }} fw={isActive ? 700 : 400} c={isActive ? undefined : 'dimmed'}>
          {children}
        </Text>
      )}
    </Anchor>
  );
}

export default function MembersOnly({ loaderData }: Route.ComponentProps) {
  const { words, demo } = useClub();
  const managing = useLocation().pathname.startsWith('/manage');
  const reports = loaderData.problems ? ` (${loaderData.problems})` : '';

  useEffect(() => {
    if (!demo) refreshDevice().catch((error: unknown) => console.error(error));
  }, [demo]);

  return (
    <>
      {demo && <DemoBanner role={loaderData.role} />}
      <Box component="header" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Container size="sm" pt="sm">
          <Group justify="space-between" wrap="nowrap">
            <Text component="div" fw={800} size="lg" miw={0}>
              {loaderData.website ? (
                <Anchor component={Link} to="/" inherit c="inherit" underline="never">
                  <ClubName height={48} />
                </Anchor>
              ) : (
                <ClubName height={48} />
              )}
            </Text>
          </Group>
          <ScrollArea type="never" mx={-8}>
            <Group component="nav" aria-label="Main" gap="xs" wrap="nowrap" p={4}>
              <NavItem to="/schedule">Schedule</NavItem>
              {loaderData.menu.map(({ to, label }) => (
                <NavItem key={to} to={to} end={false}>
                  {label}
                </NavItem>
              ))}
              <NavItem to="/me">Me</NavItem>
              {loaderData.staff && (
                <NavItem to="/manage" end={false}>
                  {`Manage${reports}`}
                </NavItem>
              )}
            </Group>
          </ScrollArea>
          {managing && loaderData.staff && (
            <Group component="nav" aria-label="Manage" mx={-4} pb={4} style={{ gap: '0 var(--mantine-spacing-xs)' }}>
              <NavItem to="/manage/series">{`Weekly ${words.session.many}`}</NavItem>
              {loaderData.manageMenu.map(({ to, label }) => (
                <NavItem key={to} to={to}>
                  {label}
                </NavItem>
              ))}
              <NavItem to="/manage/members">Members</NavItem>
              <NavItem to="/manage/reports">{`Reports${reports}`}</NavItem>
              {loaderData.owner && <NavItem to="/manage/club">Club settings</NavItem>}
            </Group>
          )}
        </Container>
      </Box>
      <Container component="main" size="sm" py="lg">
        <Outlet />
      </Container>
    </>
  );
}
