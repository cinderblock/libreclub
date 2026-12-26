import { Anchor, Box, Container, Group, ScrollArea, Text } from '@mantine/core';
import { Link, NavLink, Outlet } from 'react-router';
import { appContext } from '../../server/context';
import { identify, isStaff, viewerContext } from '../../server/viewer';
import { ClubName } from '../club-name';
import { DemoBanner } from '../demo';
import { useClub } from '../root';
import type { Route } from './+types/members-only';

export { shouldRevalidate } from '../optimistic';

export const middleware: Route.MiddlewareFunction[] = [
  async ({ context, request, url }, next) => {
    const cookies = await identify(context, request, url);
    const response = await next();
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    return response;
  },
];

export function loader({ context }: Route.LoaderArgs) {
  const viewer = context.get(viewerContext);
  const website = Boolean(context.get(appContext).website);
  return { website, staff: isStaff(viewer), owner: viewer.role === 'owner', role: viewer.role };
}

function NavItem({ to, children }: { to: string; children: string }) {
  return (
    <Anchor
      component={NavLink}
      to={to}
      end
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
            {loaderData.owner && <NavItem to="/manage/club">Club settings</NavItem>}
          </Group>
          <ScrollArea type="never" mx={-8}>
            <Group component="nav" aria-label="Main" gap="xs" wrap="nowrap" p={4}>
              <NavItem to="/schedule">Schedule</NavItem>
              {loaderData.staff && <NavItem to="/manage/series">{`Weekly ${words.session.many}`}</NavItem>}
              {loaderData.staff && <NavItem to="/manage/members">Members</NavItem>}
              <NavItem to="/me">Me</NavItem>
            </Group>
          </ScrollArea>
        </Container>
      </Box>
      <Container component="main" size="sm" py="lg">
        <Outlet />
      </Container>
    </>
  );
}
