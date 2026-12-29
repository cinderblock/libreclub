import { pathToFileURL } from 'node:url';
import { index, layout, prefix, route, type RouteConfig, type RouteConfigEntry } from '@react-router/dev/routes';
import { moduleFile, moduleNames } from '../modules';

const moduleRoutes = await Promise.all(
  moduleNames('').map(async name => {
    // A URL, because Vite takes a Windows path for the name of a package.
    const { href } = pathToFileURL(moduleFile(name, 'routes.ts'));
    const routes = (await import(/* @vite-ignore */ href)) as { default: RouteConfigEntry[] };
    return routes.default;
  }),
);

export default [
  index('routes/home.tsx'),
  route('upcoming', 'routes/upcoming.ts'),
  route('health', 'routes/health.ts'),
  route('version', 'routes/version.ts'),
  route('images/:key', 'routes/image.ts'),
  route('app-icon', 'routes/app-icon.ts'),
  route('manifest.webmanifest', 'routes/manifest.ts'),
  route('api/auth/*', 'routes/auth.ts'),
  route('sign-in', 'routes/sign-in.tsx'),
  // Shown inside the editor, so it has no menu of its own.
  route('manage/website/preview', 'routes/website-preview.tsx'),
  route('manage/website/photo', 'routes/website-photo.ts'),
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
      route('packs', 'routes/manage-packs.tsx'),
      route('reports', 'routes/manage-reports.tsx'),
      route('website', 'routes/manage-website.tsx'),
      route('insights', 'routes/manage-insights.tsx'),
      route('club', 'routes/manage-club.tsx'),
    ]),
    ...moduleRoutes.flat(),
  ]),
] satisfies RouteConfig;
