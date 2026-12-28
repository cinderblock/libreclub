import { Anchor, Box, Container, Group, ScrollArea, Text } from '@mantine/core';
import modules from '#modules';
import { useEffect } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { appContext } from '../../server/context';
import { isStaff, signedIn, viewerContext } from '../../server/viewer';
import { ClubName } from '../club-name';
import { DemoBanner } from '../demo';
import { refreshDevice } from '../device';
import { useClub } from '../root';
import type { Route } from './+types/members-only';

export { shouldRevalidateAround as shouldRevalidate } from '../optimistic';

export const middleware: Route.MiddlewareFunction[] = [signedIn];

export async function loader({ context }: Route.LoaderArgs) {
  const app = context.get(appContext);
  const { d1, website } = app;
  const viewer = context.get(viewerContext);
  const { role } = viewer;
  const staff = isStaff({ role });
  const problems = staff
    ? await d1
        .prepare(`SELECT count(*) AS n FROM report WHERE topic IS NOT NULL AND done_at IS NULL`)
        .first<number>('n')
    : 0;
  const waiting: Record<string, number> = Object.assign(
    {},
    ...(staff ? await Promise.all(modules.map(module => module.waiting?.(app, viewer))) : []),
  );
  return {
    website: Boolean(website),
    staff,
    owner: role === 'owner',
    role,
    problems,
    menu: modules.flatMap(module => module.menu),
    manageMenu: staff
      ? modules.flatMap(module => module.manageMenu).map(link => ({ ...link, waiting: waiting[link.to] ?? 0 }))
      : [],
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
  const count = (n: number) => (n ? ` (${n})` : '');
  const reports = count(loaderData.problems ?? 0);
  const all = count(loaderData.manageMenu.reduce((sum, { waiting }) => sum + waiting, loaderData.problems ?? 0));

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
                  {`Manage${all}`}
                </NavItem>
              )}
            </Group>
          </ScrollArea>
          {managing && loaderData.staff && (
            <Group component="nav" aria-label="Manage" mx={-4} pb={4} style={{ gap: '0 var(--mantine-spacing-xs)' }}>
              <NavItem to="/manage/series">{`Weekly ${words.session.many}`}</NavItem>
              {loaderData.manageMenu.map(({ to, label, waiting }) => (
                <NavItem key={to} to={to}>
                  {label + count(waiting)}
                </NavItem>
              ))}
              <NavItem to="/manage/members">Members</NavItem>
              {loaderData.owner && <NavItem to="/manage/packs">Packs</NavItem>}
              <NavItem to="/manage/reports">{`Reports${reports}`}</NavItem>
              {loaderData.owner && <NavItem to="/manage/insights">Insights</NavItem>}
              {loaderData.owner && <NavItem to="/manage/website">Website</NavItem>}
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
