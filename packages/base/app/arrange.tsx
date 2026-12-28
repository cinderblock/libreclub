import { Button, Group } from '@mantine/core';

function moved<T>(all: T[], from: number, to: number) {
  const next = all.toSpliced(from, 1);
  next.splice(to, 0, all[from]!);
  return next;
}

/** Moves one of several things up or down, or removes it. */
export function Arrange<T>({
  all,
  at,
  first = 0,
  noun,
  name,
  onChange,
}: {
  all: T[];
  at: number;
  /** Nothing moves above this place. */
  first?: number;
  noun: string;
  /** Which one, for people who can't see where the buttons are. */
  name: string;
  onChange: (all: T[]) => void;
}) {
  return (
    <Group gap="xs">
      <Button
        variant="default"
        size="xs"
        aria-label={`Move ${noun} up: ${name}`}
        disabled={at <= first}
        onClick={() => onChange(moved(all, at, at - 1))}
      >
        Move {noun} up
      </Button>
      <Button
        variant="default"
        size="xs"
        aria-label={`Move ${noun} down: ${name}`}
        disabled={at === all.length - 1}
        onClick={() => onChange(moved(all, at, at + 1))}
      >
        Move {noun} down
      </Button>
      <Button
        variant="subtle"
        size="xs"
        color="red"
        aria-label={`Remove ${noun}: ${name}`}
        onClick={() => onChange(all.toSpliced(at, 1))}
      >
        Remove {noun}
      </Button>
    </Group>
  );
}
