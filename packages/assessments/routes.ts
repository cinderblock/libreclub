import { relative } from '@react-router/dev/routes';

const { route } = relative(import.meta.dirname);

export default [
  route('assessments', 'app/mine.tsx', { id: 'assessments/mine' }),
  route('manage/assessments', 'app/people.tsx', { id: 'assessments/people' }),
  route('manage/assessments/:member', 'app/person.tsx', { id: 'assessments/person' }),
];
