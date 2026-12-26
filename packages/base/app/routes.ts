import { index, layout, prefix, route, type RouteConfig } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('health', 'routes/health.ts'),
  route('images/:key', 'routes/image.ts'),
  route('app-icon', 'routes/app-icon.ts'),
  route('manifest.webmanifest', 'routes/manifest.ts'),
  route('api/auth/*', 'routes/auth.ts'),
  route('sign-in', 'routes/sign-in.tsx'),
  layout('routes/members-only.tsx', [
    route('schedule', 'routes/schedule.tsx'),
    route('sessions/:id', 'routes/session.tsx'),
    route('me', 'routes/me.tsx'),
    route('me/device', 'routes/device.ts'),
    route('report', 'routes/report.tsx'),
    ...prefix('manage', [
      index('routes/manage.ts'),
      route('series', 'routes/manage-series.tsx'),
      route('members', 'routes/manage-members.tsx'),
      route('reports', 'routes/manage-reports.tsx'),
      route('club', 'routes/manage-club.tsx'),
    ]),
  ]),
] satisfies RouteConfig;
