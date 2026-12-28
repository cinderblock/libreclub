import { Chip, Group, Input } from '@mantine/core';
import { units, type Unit } from '../server/measures';

export function UnitPicker({ unit, onPick }: { unit: Unit; onPick: (unit: Unit) => void }) {
  return (
    <Input.Wrapper label="Weights in" labelElement="div" role="radiogroup" aria-label="Weights in">
      <Chip.Group value={unit} onChange={value => onPick(value as Unit)}>
        <Group gap={6} h={36}>
          {units.map(each => (
            <Chip key={each} name="unit" value={each}>
              {each}
            </Chip>
          ))}
        </Group>
      </Chip.Group>
    </Input.Wrapper>
  );
}
