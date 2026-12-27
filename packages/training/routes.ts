import { relative } from '@react-router/dev/routes';

const { route } = relative(import.meta.dirname);

export default [
  route('training', 'app/training.tsx', { id: 'training/training' }),
  route('manage/training', 'app/manage-training.tsx', { id: 'training/manage-training' }),
];
