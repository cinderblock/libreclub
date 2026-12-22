import { Anchor, Box, Container, Group, ScrollArea, Text } from '@mantine/core';
import { NavLink, Outlet } from 'react-router';
import { identify, isStaff, viewerContext } from '../../server/viewer';
import { useClub } from '../root';
import type { Route } from './+types/members-only';

export const middleware: Route.MiddlewareFunction[] = [
  async ({ context, request }, next) => {
    const cookies = await identify(context, request);
    const response = await next();
    for (const cookie of cookies) response.headers.append('set-cookie', cookie);
    return response;
  },
];

export function loader({ context }: Route.LoaderArgs) {
  return { staff: isStaff(context.get(viewerContext)) };
}

function NavItem({ to, children }: { to: string; children: string }) {
  return (
    <Anchor component={NavLink} to={to} end c="inherit" underline="never" py="xs" style={{ whiteSpace: 'nowrap' }}>
      {({ isActive }: { isActive: boolean }) => (
        <Text span fw={isActive ? 700 : 400} c={isActive ? undefined : 'dimmed'}>
          {children}
        </Text>
      )}
    </Anchor>
  );
}

export default function MembersOnly({ loaderData }: Route.ComponentProps) {
  const { name, words } = useClub();
  return (
    <>
      <Box component="header" style={{ borderBottom: '1px solid var(--mantine-color-default-border)' }}>
        <Container size="sm" pt="sm">
          <Text fw={800} size="lg">
            {name}
          </Text>
          <ScrollArea type="never">
            <Group component="nav" aria-label="Main" gap="lg" wrap="nowrap">
              <NavItem to="/">Schedule</NavItem>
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
