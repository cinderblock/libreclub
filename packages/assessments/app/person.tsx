import { pageTitle, useClub } from '@libreclub/base/app/root';
import { unbroken } from '@libreclub/base/app/words';
import { appContext } from '@libreclub/base/server/context';
import { clubToday } from '@libreclub/base/server/schedule';
import { requireStaff } from '@libreclub/base/server/viewer';
import {
  Alert,
  Anchor,
  Button,
  Card,
  Group,
  NumberInput,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useState, type ReactNode } from 'react';
import {
  data,
  Link,
  useFetcher,
  useLoaderData,
  type ActionFunctionArgs,
  type FetcherWithComponents,
  type LoaderFunctionArgs,
  type MetaFunction,
} from 'react-router';
import {
  addAssessment,
  assessmentsOf,
  changeAssessment,
  readEntry,
  removeAssessment,
  usualUnit,
  type Assessment,
} from '../server/assessments';
import type { Sheet } from '../server/inbody';
import { measureKeys, measures, toStored, toTyped, type Measure, type Unit, type Values } from '../server/measures';
import { AssessmentCard, PlainList, readDate, Trends } from './progress';
import { DemoWarning, SheetScanner, SheetSource } from './scan';
import { UnitPicker } from './unit';

export const meta: MetaFunction<typeof loader> = ({ matches, loaderData }) =>
  pageTitle(matches, loaderData?.person.name ?? 'Assessments');

export async function loader({ context, params }: LoaderFunctionArgs) {
  requireStaff(context);
  const { club, d1 } = context.get(appContext);
  const person = await d1
    .prepare(`SELECT m.id, u.name FROM member m JOIN auth_user u ON u.id = m.id WHERE m.id = ?`)
    .bind(params.member!)
    .first<{ id: string; name: string }>();
  if (!person) throw data(null, { status: 404 });
  const assessments = await assessmentsOf(d1, person.id);
  return {
    person,
    assessments,
    unit: assessments[0]?.unit ?? (await usualUnit(d1)),
    today: clubToday(club.timeZone, new Date()),
  };
}

interface Answer {
  problem?: string;
  added?: number;
  saved?: boolean;
}

const refuse = (problem: string) => data<Answer>({ problem }, { status: 400 });

export async function action({ context, params, request }: ActionFunctionArgs) {
  const viewer = requireStaff(context);
  const { club, d1 } = context.get(appContext);
  const member = params.member!;
  const form = await request.formData();
  const intent = form.get('intent');
  const id = Number(form.get('id'));

  if (intent === 'remove') {
    await removeAssessment(d1, member, id);
    return data<Answer>({ saved: true });
  }
  if (intent !== 'add' && intent !== 'change') throw data('Bad request', { status: 400 });
  const { entry, problem } = readEntry(Object.fromEntries(form), clubToday(club.timeZone, new Date()));
  if (!entry) return refuse(problem);
  if (intent === 'change')
    return (await changeAssessment(d1, member, id, entry))
      ? data<Answer>({ saved: true })
      : refuse('This one is gone. Reload the page.');
  const added = await addAssessment(d1, member, viewer.id, entry);
  if (!added && entry.scan) return refuse('This sheet was already added. Look for its day below.');
  if (!added) throw data(null, { status: 404 });
  return data<Answer>({ added });
}

function EntryForm({
  fetcher,
  name,
  unit,
  today,
  assessment,
  children,
}: {
  fetcher: FetcherWithComponents<Answer>;
  /** Whose it is. */
  name: string;
  unit: Unit;
  today: string;
  assessment?: Assessment;
  children: ReactNode;
}) {
  // Not the shared unit, so that numbers fill back in as they were typed.
  const typedIn = assessment?.unit ?? unit;
  const [picked, setPicked] = useState(typedIn);
  const [scanning, setScanning] = useState(false);
  const [sheet, setSheet] = useState<Sheet>();
  const typedFrom = (values: Values | undefined, unit: Unit) =>
    Object.fromEntries(
      measureKeys.map(key => [key, values?.[key] === undefined ? '' : toTyped(key, values[key], unit)]),
    ) as Record<Measure, number | string>;
  const [numbers, setNumbers] = useState(() => typedFrom(assessment?.values, typedIn));
  const fillFrom = (read: Sheet | undefined) => {
    setSheet(read);
    setNumbers(typedFrom(read?.values, picked));
  };
  const pick = (next: Unit) => {
    setPicked(next);
    // Numbers someone typed stay, because they may have only noticed the unit now. A sheet's change, with corrections.
    if (!sheet || next === picked) return;
    const same = typedFrom(sheet.values, picked);
    const change = (key: 'weight' | 'muscle') => {
      const number = numbers[key];
      if (number === '') return number;
      return toTyped(key, number === same[key] ? sheet.values[key] : toStored(key, Number(number), picked), next);
    };
    setNumbers({ ...numbers, weight: change('weight'), muscle: change('muscle') });
  };
  return (
    <fetcher.Form method="post">
      <Stack align="flex-start" gap="sm">
        {!assessment &&
          (scanning ? (
            <SheetScanner
              onRead={read => {
                fillFrom(read);
                setScanning(false);
              }}
              onCancel={() => setScanning(false)}
            />
          ) : (
            <Group>
              <Button
                variant="light"
                onClick={() => {
                  // What went wrong with one sheet says nothing about the next.
                  fetcher.reset();
                  setScanning(true);
                }}
              >
                {sheet ? 'Scan again' : 'Scan an InBody sheet'}
              </Button>
              {sheet && (
                <Button variant="default" onClick={() => fillFrom(undefined)}>
                  Clear the scan
                </Button>
              )}
            </Group>
          ))}
        {sheet && (
          <>
            <SheetSource sheet={sheet} whose={`${unbroken(name)}’s`} />
            <DemoWarning />
            <input type="hidden" name="scan" value={sheet.taken} />
          </>
        )}
        <Group align="flex-end">
          <TextInput
            key={sheet?.taken}
            label="Day"
            name="date"
            type="date"
            max={today}
            defaultValue={sheet?.localDate ?? assessment?.localDate ?? today}
            required
            withAsterisk={false}
          />
          <UnitPicker unit={picked} onPick={pick} />
        </Group>
        <Group align="flex-end">
          {measureKeys.map(measure => {
            const { label, kind, most } = measures[measure];
            return (
              <NumberInput
                key={measure}
                label={kind === 'level' ? label : `${label} (${kind === 'percent' ? '%' : picked})`}
                name={measure}
                allowNegative={false}
                decimalScale={1}
                max={most}
                hideControls
                w={140}
                value={numbers[measure]}
                onChange={number => setNumbers(before => ({ ...before, [measure]: number }))}
              />
            );
          })}
        </Group>
        <Textarea
          label="Note"
          description={`${unbroken(name)} sees this note too. Goals, how they move, or what to work on. Leave out medical details.`}
          name="note"
          maxLength={2000}
          autosize
          minRows={3}
          w="100%"
          defaultValue={assessment?.note}
        />
        {fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group>{children}</Group>
      </Stack>
    </fetcher.Form>
  );
}

function Entry({ assessment, name, unit, today }: { assessment: Assessment; name: string; unit: Unit; today: string }) {
  const fetcher = useFetcher<Answer>();
  const [mode, setMode] = useState<'read' | 'edit' | 'remove'>('read');
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.saved) setMode('read');
  }
  const busy = fetcher.state !== 'idle';
  if (mode === 'edit')
    return (
      <Card withBorder padding="sm" component="li">
        <EntryForm fetcher={fetcher} assessment={assessment} name={name} unit={unit} today={today}>
          <input type="hidden" name="id" value={assessment.id} />
          <Button type="submit" name="intent" value="change" loading={busy}>
            Save
          </Button>
          <Button variant="default" onClick={() => setMode('read')}>
            Never mind
          </Button>
          <Button variant="subtle" color="red" onClick={() => setMode('remove')}>
            Remove
          </Button>
        </EntryForm>
      </Card>
    );
  if (mode === 'remove')
    return (
      <Card withBorder padding="sm" component="li">
        <fetcher.Form method="post">
          <input type="hidden" name="id" value={assessment.id} />
          <Text>
            Remove the one from {readDate(assessment.localDate)}? {unbroken(name)} won’t see it anymore either.
          </Text>
          <Group mt="xs">
            <Button type="submit" name="intent" value="remove" color="red" loading={busy}>
              Yes, remove it
            </Button>
            <Button variant="default" onClick={() => setMode('read')}>
              Keep it
            </Button>
          </Group>
        </fetcher.Form>
      </Card>
    );
  return (
    <AssessmentCard assessment={assessment} unit={unit}>
      <Button
        variant="light"
        style={{ flexShrink: 0 }}
        onClick={() => setMode('edit')}
        aria-label={`Edit ${readDate(assessment.localDate)}`}
      >
        Edit
      </Button>
    </AssessmentCard>
  );
}

export default function PersonPage() {
  const { person, assessments, unit, today } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<Answer>();
  const { words } = useClub();
  const [adding, setAdding] = useState(assessments.length === 0);
  const [seen, setSeen] = useState(fetcher.data);
  if (fetcher.data !== seen) {
    setSeen(fetcher.data);
    if (fetcher.data?.added) setAdding(false);
  }
  return (
    <Stack>
      <Anchor component={Link} to="/manage/assessments">
        Back to everyone
      </Anchor>
      <Title order={1}>{unbroken(person.name)}</Title>
      <Text>
        Only {unbroken(person.name)}, {words.host.many}, and owners see this.
      </Text>
      <Trends assessments={assessments} unit={unit} />
      {adding ? (
        <>
          <Title order={2} size="h3" mt="md">
            Add an assessment
          </Title>
          <EntryForm fetcher={fetcher} name={person.name} unit={unit} today={today}>
            <Button type="submit" name="intent" value="add" loading={fetcher.state !== 'idle'}>
              Add
            </Button>
            {assessments.length > 0 && (
              <Button variant="default" onClick={() => setAdding(false)}>
                Never mind
              </Button>
            )}
          </EntryForm>
        </>
      ) : (
        <Group>
          <Button onClick={() => setAdding(true)}>Add an assessment</Button>
          {fetcher.data?.added && fetcher.state === 'idle' && <Text role="status">Added.</Text>}
        </Group>
      )}
      {assessments.length > 0 && (
        <>
          <Title order={2} size="h3" mt="md">
            Every assessment
          </Title>
          <PlainList>
            {assessments.map(assessment => (
              <Entry key={assessment.id} assessment={assessment} name={person.name} unit={unit} today={today} />
            ))}
          </PlainList>
        </>
      )}
    </Stack>
  );
}
