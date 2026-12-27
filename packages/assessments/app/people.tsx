import { pageTitle } from '@libreclub/base/app/root';
import { unbroken } from '@libreclub/base/app/words';
import { appContext } from '@libreclub/base/server/context';
import { requireStaff } from '@libreclub/base/server/viewer';
import { Card, Group, Stack, Text, TextInput, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from 'react-router';
import { everyone } from '../server/assessments';
import { PlainList, readDate } from './progress';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'Assessments');

export async function loader({ context }: LoaderFunctionArgs) {
  requireStaff(context);
  return { people: await everyone(context.get(appContext).d1) };
}

export default function People() {
  const { people } = useLoaderData<typeof loader>();
  const [search, setSearch] = useState('');
  const found = people.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Stack>
      <Title order={1}>Assessments</Title>
      <Text>Pick someone to see their assessments or add a new one.</Text>
      <TextInput
        label="Find a member"
        type="search"
        value={search}
        onChange={event => setSearch(event.currentTarget.value)}
      />
      {found.length === 0 && <Text role="status">No member called that.</Text>}
      <PlainList>
        {found.map(({ id, name, last }) => (
          <li key={id}>
            <Card withBorder padding="sm" component={Link} to={`/manage/assessments/${id}`}>
              <Group justify="space-between" gap="xs">
                <Text fw={600}>{unbroken(name)}</Text>
                <Text size="sm" c="dimmed">
                  {last ? `Last on ${readDate(last)}` : 'None yet'}
                </Text>
              </Group>
            </Card>
          </li>
        ))}
      </PlainList>
    </Stack>
  );
}
