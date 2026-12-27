import { Alert, Button, Checkbox, Chip, Group, Input, NumberInput, Stack, TextInput } from '@mantine/core';
import { useState, type ReactNode } from 'react';
import type { FetcherWithComponents } from 'react-router';
import type { Logged, Result } from '../server/results';
import { formatTime, inUnit, units, type Measure, type Unit } from '../server/scoring';
import type { LogAnswer } from './log';

const messages: Record<Logged, string> = {
  logged: 'Saved.',
  first: 'Saved. That’s your first one, so it’s the one to beat.',
  best: 'Saved. That’s a new personal record!',
};

export function LogMessage({ answer }: { answer?: LogAnswer }) {
  return answer?.logged ? (
    <Alert role="status" color={answer.logged === 'best' ? 'green' : undefined}>
      {messages[answer.logged]}
    </Alert>
  ) : null;
}

const whole = { allowDecimal: false, allowNegative: false, hideControls: true, w: 110 } as const;

function Fields({ measure, unit, mine }: { measure: Measure; unit: Unit; mine?: Result }) {
  const [unfinished, setUnfinished] = useState(measure === 'time' && mine?.milliseconds === null);
  switch (measure) {
    case 'load':
      return (
        <Group align="flex-end" gap="xs">
          <NumberInput
            label="Weight"
            name="weight"
            required
            withAsterisk={false}
            allowNegative={false}
            decimalScale={2}
            hideControls
            w={84}
            defaultValue={mine && inUnit(mine.grams!, unit)}
          />
          <Input.Wrapper labelElement="div" role="radiogroup" aria-label="Unit">
            <Chip.Group defaultValue={unit}>
              <Group gap={6} h={36}>
                {units.map(each => (
                  <Chip key={each} name="unit" value={each}>
                    {each}
                  </Chip>
                ))}
              </Group>
            </Chip.Group>
          </Input.Wrapper>
          <NumberInput
            label="Reps"
            name="reps"
            required
            withAsterisk={false}
            {...whole}
            w={64}
            defaultValue={mine?.reps ?? 1}
          />
        </Group>
      );
    case 'time':
      return (
        <>
          {unfinished ? (
            <NumberInput
              label="Reps you got through"
              description="Every rep you finished, added up"
              name="reps"
              required
              withAsterisk={false}
              {...whole}
              w={250}
              defaultValue={mine?.reps ?? undefined}
            />
          ) : (
            <TextInput
              label="Time"
              description="Minutes and seconds, such as 8:32"
              name="time"
              required
              withAsterisk={false}
              autoComplete="off"
              w={250}
              defaultValue={mine?.milliseconds ? formatTime(mine.milliseconds) : undefined}
            />
          )}
          <Checkbox
            name="unfinished"
            label="I ran out of time"
            checked={unfinished}
            onChange={event => setUnfinished(event.currentTarget.checked)}
          />
        </>
      );
    case 'reps':
      return (
        <NumberInput
          label="Reps"
          name="reps"
          required
          withAsterisk={false}
          {...whole}
          defaultValue={mine?.reps ?? undefined}
        />
      );
    case 'rounds':
      return (
        <Group>
          <NumberInput
            label="Full rounds"
            name="rounds"
            required
            withAsterisk={false}
            {...whole}
            defaultValue={mine?.rounds ?? undefined}
          />
          <NumberInput label="Extra reps" name="reps" {...whole} defaultValue={mine?.reps ?? undefined} />
        </Group>
      );
    case 'distance':
      return (
        <NumberInput
          label="Meters"
          name="meters"
          required
          withAsterisk={false}
          {...whole}
          defaultValue={mine?.meters ?? undefined}
        />
      );
  }
}

/** Asks for whatever the measure needs. `children` can add fields or buttons. */
export function ResultForm({
  fetcher,
  measure,
  unit,
  mine,
  children,
  buttons,
  audience,
}: {
  fetcher: FetcherWithComponents<LogAnswer>;
  measure: Measure;
  unit: Unit;
  mine?: Result;
  children?: ReactNode;
  buttons?: ReactNode;
  /** Who will see it. */
  audience?: string;
}) {
  return (
    <fetcher.Form method="post">
      <input type="hidden" name="measure" value={measure} />
      <Stack align="flex-start" gap="sm">
        {children}
        <Fields measure={measure} unit={unit} mine={mine} />
        {/* A lighter weight is just a lighter weight. */}
        {measure !== 'load' && (
          <Checkbox
            name="scaled"
            label="I scaled it"
            description="Lighter, shorter, or easier than written"
            defaultChecked={mine?.scaled}
          />
        )}
        <TextInput
          label="Note (optional)"
          description={audience}
          name="note"
          maxLength={500}
          autoComplete="off"
          w="100%"
          defaultValue={mine?.note}
        />
        {fetcher.data?.problem && (
          <Alert color="red" role="alert">
            {fetcher.data.problem}
          </Alert>
        )}
        <Group>
          <Button type="submit" name="intent" value="log" loading={fetcher.state !== 'idle'}>
            Save
          </Button>
          {buttons}
        </Group>
      </Stack>
    </fetcher.Form>
  );
}
