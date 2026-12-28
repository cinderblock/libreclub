import type { Module } from '@libreclub/base/server/module';
import { clearDemo, fillDemo } from './server/demo';

/** Body measurements and notes that hosts take for members now and then, and how they change. */
export default {
  menu: [],
  manageMenu: [{ to: '/manage/assessments', label: 'Assessments' }],
  sessionLinks: async () => [],
  // Even before the first one, because members can scan a sheet themselves.
  personalLinks: async () => [{ to: '/assessments', label: 'My assessments' }],
  demo: { clear: clearDemo, fill: fillDemo },
} satisfies Module as Module;
