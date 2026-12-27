import type { Config } from '@react-router/dev/config';

export default {
  ssr: true,
  // Served as a file, without starting the Worker. Set in vite.config.ts.
  prerender: () => (process.env.STATIC_HOME ? ['/'] : []),
} satisfies Config;
