import { Alert, Button, Card, Chip, Group, Input, Stack, Text, Textarea, Title } from '@mantine/core';
import { data, Form, useNavigation } from 'react-router';
import { appContext } from '../../server/context';
import { tellProblem } from '../../server/notify';
import { problemSchema, reportProblem } from '../../server/reports';
import type { ReportTopic } from '../../server/schema';
import { viewerContext } from '../../server/viewer';
import { useFormKey } from '../form-key';
import { pageTitle, useClub } from '../root';
import { capitalize, reportTopicNames } from '../words';
import type { Route } from './+types/report';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Report a problem');

export async function loader({ context }: Route.LoaderArgs) {
  const { club, d1 } = context.get(appContext);
  const { results } = await d1
    .prepare(
      `SELECT id, text, created_at AS createdAt, done_at AS doneAt FROM report
       WHERE member_id = ? AND topic IS NOT NULL ORDER BY id DESC LIMIT 5`,
    )
    .bind(context.get(viewerContext).id)
    .all<{ id: number; text: string; createdAt: number; doneAt: number | null }>();
  const date = new Intl.DateTimeFormat('en-US', { timeZone: club.timeZone, month: 'short', day: 'numeric' });
  return {
    mine: results.map(({ id, text, createdAt, doneAt }) => ({
      id,
      text,
      state: doneAt ? `Fixed ${date.format(doneAt)}` : `Reported ${date.format(createdAt)}`,
    })),
  };
}

export async function action({ context, request }: Route.ActionArgs) {
  const app = context.get(appContext);
  const viewer = context.get(viewerContext);
  const parsed = problemSchema.safeParse(Object.fromEntries(await request.formData()));
  if (!parsed.success) return data({ problem: parsed.error.issues[0]!.message, sent: undefined }, { status: 400 });
  const { topic, text } = parsed.data;
  const { meta } = await reportProblem(app.d1, viewer.id, topic, text, new Date());
  app.waitUntil(tellProblem(app, viewer, text));
  return { problem: undefined, sent: meta.last_row_id };
}

export default function Report({ loaderData, actionData }: Route.ComponentProps) {
  const formKey = useFormKey(actionData?.sent);
  const busy = useNavigation().state !== 'idle';
  const { words } = useClub();
  return (
    <Stack>
      <Title order={1}>Report a problem</Title>
      <Text>
        Is something leaking, broken, dirty, or used up? The owners hear about it right away.{' '}
        {capitalize(words.host.many)} can see it too, with your name.
      </Text>
      {actionData?.problem && (
        <Alert color="red" role="alert">
          {actionData.problem}
        </Alert>
      )}
      {actionData?.sent && <Alert role="status">Sent. Thank you! We’ll let you know when it’s fixed.</Alert>}
      <Form method="post" key={formKey}>
        <Stack align="flex-start">
          <Input.Wrapper label="What kind?" labelElement="div" role="radiogroup" aria-label="What kind?">
            <Chip.Group>
              <Group gap="xs">
                {(Object.keys(reportTopicNames) as ReportTopic[]).map(topic => (
                  <Chip key={topic} name="topic" value={topic}>
                    {reportTopicNames[topic]}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <Textarea
            label="What’s wrong, and where?"
            placeholder="The bathroom faucet is dripping."
            name="text"
            required
            withAsterisk={false}
            maxLength={1000}
            autosize
            minRows={3}
            w="100%"
          />
          <Button type="submit" loading={busy}>
            Send
          </Button>
        </Stack>
      </Form>
      {loaderData.mine.length > 0 && (
        <Stack component="section" gap="xs">
          <Title order={2} size="h4">
            Your reports
          </Title>
          {loaderData.mine.map(row => (
            <Card key={row.id} withBorder padding="sm">
              <Text>{row.text}</Text>
              <Text size="sm" c="dimmed">
                {row.state}
              </Text>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
