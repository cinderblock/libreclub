import { relative } from '@react-router/dev/routes';

const { route } = relative(import.meta.dirname);

export default [
  route('workouts', 'app/workouts.tsx', { id: 'gym/workouts' }),
  route('workouts/records', 'app/records.tsx', { id: 'gym/records' }),
  route('workouts/records/:exercise', 'app/record.tsx', { id: 'gym/record' }),
  route('manage/workouts', 'app/manage-workouts.tsx', { id: 'gym/manage-workouts' }),
  route('manage/exercises', 'app/manage-exercises.tsx', { id: 'gym/manage-exercises' }),
];
