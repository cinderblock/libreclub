import { index, layout, prefix, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  route('health', 'routes/health.ts'),
  route('api/auth/*', 'routes/auth.ts'),
  route('sign-in', 'routes/sign-in.tsx'),
  layout('routes/members-only.tsx', [
    index('routes/schedule.tsx'),
    route('sessions/:id', 'routes/session.tsx'),
    route('me', 'routes/me.tsx'),
    ...prefix('manage', [route('series', 'routes/manage-series.tsx'), route('members', 'routes/manage-members.tsx')]),
  ]),
] satisfies RouteConfig;
