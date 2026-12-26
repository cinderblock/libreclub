import { index, layout, prefix, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('health', 'routes/health.ts'),
  route('images/:key', 'routes/image.ts'),
  route('api/auth/*', 'routes/auth.ts'),
  route('sign-in', 'routes/sign-in.tsx'),
  layout('routes/members-only.tsx', [
    route('schedule', 'routes/schedule.tsx'),
    route('sessions/:id', 'routes/session.tsx'),
    route('me', 'routes/me.tsx'),
    ...prefix('manage', [
      route('series', 'routes/manage-series.tsx'),
      route('members', 'routes/manage-members.tsx'),
      route('club', 'routes/manage-club.tsx'),
    ]),
  ]),
] satisfies RouteConfig;
