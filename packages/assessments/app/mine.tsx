import { pageTitle, useClub } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { viewerContext } from '@libreclub/base/server/viewer';
import { Anchor, Stack, Text, Title } from '@mantine/core';
import { Link, useLoaderData, type LoaderFunctionArgs, type MetaFunction } from 'react-router';
import { assessmentsOf } from '../server/assessments';
import { AssessmentCard, PlainList, Trends } from './progress';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'My assessments');

export async function loader({ context }: LoaderFunctionArgs) {
  const { d1 } = context.get(appContext);
  const assessments = await assessmentsOf(d1, context.get(viewerContext).id);
  return { assessments, unit: assessments[0]?.unit ?? 'lb' };
}

export default function Mine() {
  const { assessments, unit } = useLoaderData<typeof loader>();
  const { words } = useClub();
  return (
    <Stack>
      <Anchor component={Link} to="/me">
        Back to my page
      </Anchor>
      <Title order={1}>My assessments</Title>
      <Text>Only you, {words.host.many}, and owners see this.</Text>
      {assessments.length === 0 && (
        <Text>Nothing here yet. Your first one shows up after you do it with a {words.host.one}.</Text>
      )}
      <Trends assessments={assessments} unit={unit} />
      {assessments.length > 0 && (
        <>
          <Title order={2} size="h3" mt="md">
            Every assessment
          </Title>
          <PlainList>
            {assessments.map(assessment => (
              <AssessmentCard key={assessment.id} assessment={assessment} unit={unit} />
            ))}
          </PlainList>
        </>
      )}
    </Stack>
  );
}
