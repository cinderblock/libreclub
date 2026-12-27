import type { Module } from '@libreclub/base/server/module';
import { hasAny } from './server/assessments';
import { clearDemo, fillDemo } from './server/demo';

/** Body measurements and notes that hosts take for members now and then, and how they change. */
export default {
  menu: [],
  manageMenu: [{ to: '/manage/assessments', label: 'Assessments' }],
  sessionLinks: async () => [],
  personalLinks: async ({ d1 }, viewer) =>
    (await hasAny(d1, viewer.id)) ? [{ to: '/assessments', label: 'My assessments' }] : [],
  demo: { clear: clearDemo, fill: fillDemo },
} satisfies Module as Module;
