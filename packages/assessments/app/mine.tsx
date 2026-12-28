import { pageTitle, useClub } from '@libreclub/base/app/root';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { viewerContext } from '@libreclub/base/server/viewer';
import { Alert, Anchor, Button, Card, Group, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import {
  data,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import { addAssessment, assessmentsOf, readEntry, removeOwn, usualUnit, type Assessment } from '../server/assessments';
import type { Sheet } from '../server/inbody';
import { format, measureKeys, measures, toTyped, type Unit } from '../server/measures';
import { AssessmentCard, PlainList, readDate, Trends } from './progress';
import classes from './progress.module.css';
import { DemoWarning, SheetScanner, SheetSource } from './scan';
import { UnitPicker } from './unit';

export const meta: MetaFunction = ({ matches }) => pageTitle(matches, 'My assessments');

export async function loader({ context }: LoaderFunctionArgs) {
  const { d1 } = context.get(appContext);
  const assessments = await assessmentsOf(d1, context.get(viewerContext).id);
  return { assessments, unit: assessments[0]?.unit ?? (await usualUnit(d1)) };
}

interface Answer {
  problem?: string;
  added?: number;
}

export async function action({ context, request }: ActionFunctionArgs) {
  const { club, d1 } = context.get(appContext);
  const { id: me } = context.get(viewerContext);
  const form = await request.formData();
  const intent = form.get('intent');
  if (intent === 'remove') {
    await removeOwn(d1, me, Number(form.get('id')));
    return data<Answer>({});
  }
  if (intent !== 'add' || !form.get('scan')) throw data('Bad request', { status: 400 });
  const today = clubToday(club.timeZone, new Date());
  if (String(form.get('date')) > today) {
    const problem = `This sheet’s date is in the future, so the scale’s clock may be off. Ask one of your ${club.words.host.many} to add it.`;
    return data<Answer>({ problem }, { status: 400 });
  }
  const { entry, problem } = readEntry({ ...Object.fromEntries(form), note: '' }, today);
  if (!entry) return data<Answer>({ problem }, { status: 400 });
  const added = await addAssessment(d1, me, me, entry);
  return added
    ? data<Answer>({ added })
    : data<Answer>({ problem: 'This sheet was already added. Look for its day below.' }, { status: 400 });
}

/** Members scan their own sheet, but don't type numbers in. */
function Scan({ unit: usual }: { unit: Unit }) {
  const fetcher = useFetcher<Answer>();
  const [scanning, setScanning] = useState(false);
  const [sheet, setSheet] = useState<Sheet>();
  // Theirs may be printed in the other one.
  const [unit, setUnit] = useState(usual);
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.added) setSheet(undefined);
  }
  const { words } = useClub();
  const scan = () => {
    // What went wrong with one sheet says nothing about the next.
    fetcher.reset();
    setScanning(true);
  };
  if (scanning)
    return (
      <SheetScanner
        onRead={read => {
          setSheet(read);
          setScanning(false);
        }}
        onCancel={() => setScanning(false)}
      />
    );
  if (!sheet)
    return (
      <Group>
        <Button onClick={scan}>Scan an InBody sheet</Button>
        {fetcher.data?.added && fetcher.state === 'idle' && <Text role="status">Saved.</Text>}
      </Group>
    );
  return (
    <Card withBorder padding="sm" component="section" aria-label="From your sheet">
      <fetcher.Form method="post">
        <SheetSource sheet={sheet} whose="your" />
        <input type="hidden" name="scan" value={sheet.taken} />
        <input type="hidden" name="date" value={sheet.localDate} />
        <Group mt="xs">
          <UnitPicker unit={unit} onPick={setUnit} />
        </Group>
        <dl className={classes.numbers}>
          {measureKeys.map(measure => (
            <div key={measure}>
              <dt>{measures[measure].label}</dt>
              <dd>{format(measure, sheet.values[measure], unit)}</dd>
              <input type="hidden" name={measure} value={toTyped(measure, sheet.values[measure], unit)} />
            </div>
          ))}
        </dl>
        <Text size="sm" mt="xs">
          Once you save it, {words.host.many} and owners see it too.
        </Text>
        <DemoWarning />
        {fetcher.data?.problem && (
          <Alert color="red" role="alert" mt="xs">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group mt="sm">
          <Button type="submit" name="intent" value="add" loading={fetcher.state !== 'idle'}>
            Save
          </Button>
          <Button variant="light" onClick={scan}>
            Scan again
          </Button>
          <Button variant="default" onClick={() => setSheet(undefined)}>
            Never mind
          </Button>
        </Group>
      </fetcher.Form>
    </Card>
  );
}

function RemoveOwn({ assessment: { id, localDate } }: { assessment: Assessment }) {
  const fetcher = useFetcher<Answer>();
  const [sure, setSure] = useState(false);
  if (!sure)
    return (
      <Button variant="subtle" color="red" onClick={() => setSure(true)} aria-label={`Remove ${readDate(localDate)}`}>
        Remove
      </Button>
    );
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="id" value={id} />
      <Group justify="flex-end" gap="xs">
        <Button type="submit" name="intent" value="remove" color="red" loading={fetcher.state !== 'idle'}>
          Yes, remove it
        </Button>
        <Button variant="default" onClick={() => setSure(false)}>
          Keep it
        </Button>
      </Group>
    </fetcher.Form>
  );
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
        <Text>Nothing here yet. Scan an InBody 380 sheet, or do an assessment with one of your {words.host.many}.</Text>
      )}
      <Scan unit={unit} />
      <Trends assessments={assessments} unit={unit} />
      {assessments.length > 0 && (
        <>
          <Title order={2} size="h3" mt="md">
            Every assessment
          </Title>
          <PlainList>
            {assessments.map(assessment => (
              <AssessmentCard key={assessment.id} assessment={assessment} unit={unit} mine>
                {assessment.own && <RemoveOwn assessment={assessment} />}
              </AssessmentCard>
            ))}
          </PlainList>
        </>
      )}
    </Stack>
  );
}
