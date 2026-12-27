import { Anchor, Badge, Button, Card, Group, Text, Title } from '@mantine/core';
import { data, Link, useFetcher } from 'react-router';
import { appContext } from '../../server/context';
import { tellFixed } from '../../server/notify';
import { markFixed } from '../../server/reports';
import type { ReportTopic } from '../../server/schema';
import { requireStaff } from '../../server/viewer';
import { ListMotion } from '../list-motion';
import { pageTitle, useClub } from '../root';
import { reportTopicNames, unbroken } from '../words';
import type { Route } from './+types/manage-reports';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Reports');

interface Row {
  id: number;
  name: string;
  topic: ReportTopic | null;
  text: string;
  createdAt: number;
  doneAt: number | null;
  sessionId: number | null;
  title: string | null;
  startsAt: number | null;
}

export async function loader({ context }: Route.LoaderArgs) {
  const viewer = requireStaff(context);
  const { club, d1 } = context.get(appContext);
  // Feedback is for whoever it's about, and the owners.
  const { results } = await d1
    .prepare(
      `SELECT r.id, u.name, r.topic, r.text, r.created_at AS createdAt, r.done_at AS doneAt,
         s.id AS sessionId, s.title, s.starts_at AS startsAt
       FROM report r JOIN auth_user u ON u.id = r.member_id LEFT JOIN session s ON s.id = r.session_id
       WHERE r.topic IS NOT NULL OR ?1 OR s.host_id = ?2
       ORDER BY r.topic IS NOT NULL AND r.done_at IS NULL DESC, r.id DESC LIMIT 100`,
    )
    .bind(viewer.role === 'owner' ? 1 : 0, viewer.id)
    .all<Row>();
  const date = new Intl.DateTimeFormat('en-US', { timeZone: club.timeZone, month: 'short', day: 'numeric' });
  const rows = results.map(({ createdAt, doneAt, startsAt, ...row }) => ({
    ...row,
    sent: date.format(createdAt),
    fixed: doneAt && date.format(doneAt),
    when: startsAt && date.format(startsAt),
  }));
  return { problems: rows.filter(row => row.topic), feedback: rows.filter(row => !row.topic) };
}

export async function action({ context, request }: Route.ActionArgs) {
  requireStaff(context);
  const app = context.get(appContext);
  const form = await request.formData();
  const id = Number(form.get('id'));
  if (form.get('intent') !== 'fixed' || !Number.isInteger(id)) throw data('Bad request', { status: 400 });
  const fixed = await markFixed(app.d1, id, new Date());
  if (fixed) app.waitUntil(tellFixed(app, fixed.memberId, fixed.text));
  return null;
}

type Problem = Route.ComponentProps['loaderData']['problems'][number];

function ProblemCard({ problem }: { problem: Problem }) {
  const fetcher = useFetcher();
  const fixed = problem.fixed ?? (fetcher.formData ? 'now' : null);
  return (
    <Card withBorder padding="sm" data-motion={`problem-${problem.id}`}>
      <Group justify="space-between" align="flex-start" wrap="nowrap">
        <div style={{ minWidth: 0 }}>
          <Text>{problem.text}</Text>
          <Text size="sm" c="dimmed">
            {reportTopicNames[problem.topic!]} · {unbroken(problem.name)}, {problem.sent}
          </Text>
        </div>
        {fixed ? (
          <Badge variant="light" color="green" style={{ flexShrink: 0 }}>
            Fixed {fixed === 'now' ? '' : fixed}
          </Badge>
        ) : (
          <fetcher.Form method="post" style={{ flexShrink: 0 }}>
            <input type="hidden" name="id" value={problem.id} />
            <Button
              type="submit"
              name="intent"
              value="fixed"
              variant="light"
              aria-label={`Mark fixed: ${problem.text}`}
            >
              Mark fixed
            </Button>
          </fetcher.Form>
        )}
      </Group>
    </Card>
  );
}

export default function ManageReports({ loaderData }: Route.ComponentProps) {
  const { problems, feedback } = loaderData;
  const { words } = useClub();
  return (
    <ListMotion>
      <Title order={1}>Reports</Title>
      <Title order={2} size="h3">
        Problems
      </Title>
      {problems.length === 0 && (
        <Text>
          Nothing reported.{' '}
          <Anchor component={Link} to="/report">
            Report a problem
          </Anchor>
        </Text>
      )}
      {problems.map(problem => (
        <ProblemCard key={problem.id} problem={problem} />
      ))}
      <Title order={2} size="h3" mt="md" data-motion="feedback">
        Feedback
      </Title>
      {feedback.length === 0 && <Text>Nothing yet. Members can write after {words.session.many} they booked.</Text>}
      {feedback.map(row => (
        <Card key={row.id} withBorder padding="sm" data-motion={`feedback-${row.id}`}>
          <Text>{row.text}</Text>
          <Text size="sm" c="dimmed">
            {unbroken(row.name)} on{' '}
            <Anchor component={Link} to={`/sessions/${row.sessionId}`} inherit>
              {row.title}, {row.when}
            </Anchor>
          </Text>
        </Card>
      ))}
    </ListMotion>
  );
}
