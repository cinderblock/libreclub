import {
  Alert,
  Box,
  Button,
  Checkbox,
  ColorInput,
  Divider,
  FileButton,
  Group,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { useState } from 'react';
import { data, useFetcher } from 'react-router';
import { settingsSchema } from '../../server/config';
import { appContext } from '../../server/context';
import { GRACE_MINUTES } from '../../server/grace';
import { readPng } from '../../server/images';
import { removeLogo, saveLogo, saveSettings } from '../../server/settings';
import { requireOwner } from '../../server/viewer';
import { brandColors, textOn } from '../brand';
import { imageUrl, Logo } from '../club-name';
import { prepareLogo } from '../logo-file';
import { pageTitle, useClub } from '../root';
import { capitalize } from '../words';
import type { Route } from './+types/manage-club';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Club settings');

export function loader({ context }: Route.LoaderArgs) {
  requireOwner(context);
  const { offerMinutes, cancelHours, showPast } = context.get(appContext).club;
  return { offerMinutes, cancelHours, showPast };
}

const refuse = (problem: string) => data({ problem, saved: undefined }, { status: 400 });
const done = (saved: string) => ({ problem: undefined, saved });

export async function action({ context, request }: Route.ActionArgs) {
  requireOwner(context);
  const { club, db, images } = context.get(appContext);
  if (!images) throw data('The demo’s settings can’t be changed.', { status: 403 });
  const form = await request.formData();

  switch (form.get('intent')) {
    case 'settings': {
      const parsed = settingsSchema.safeParse({
        name: form.get('name'),
        color: form.get('color'),
        words: {
          session: { one: form.get('session'), many: form.get('sessions') },
          host: { one: form.get('host'), many: form.get('hosts') },
        },
        offerMinutes: form.get('offerMinutes'),
        cancelHours: form.get('cancelHours'),
        showPast: form.has('showPast'),
      });
      if (!parsed.success) return refuse(parsed.error.issues[0]!.message);
      await saveSettings(db, parsed.data);
      return done('Saved');
    }
    case 'logo': {
      const [logo, icon, appIcon] = await Promise.all(['logo', 'icon', 'appIcon'].map(key => readPng(form.get(key))));
      if (!logo || !icon || !appIcon) return refuse('That picture can’t be used. Try a different one.');
      await saveLogo(db, images, club, { logo, icon, appIcon });
      return done('Logo saved');
    }
    case 'remove-logo':
      await removeLogo(db, images, club);
      return done('Logo removed');
    default:
      throw data('Bad request', { status: 400 });
  }
}

/** A starting point. Any other color works too. */
const swatches = [
  '#c92a2a',
  '#a61e4d',
  '#862e9c',
  '#5f3dc4',
  '#364fc7',
  '#1864ab',
  '#0b7285',
  '#087f5b',
  '#2b8a3e',
  '#5c940d',
  '#e67700',
  '#d9480f',
];

/** How a color looks on a button and as text, in light and dark mode. */
function ColorPreview({ color }: { color: string }) {
  const { light, dark } = brandColors(color);
  const pages = [
    { name: 'Light mode', background: '#ffffff', label: '#495057', text: light['--mantine-color-anchor'] },
    { name: 'Dark mode', background: '#2e2e2e', label: '#c9c9c9', text: dark['--mantine-color-anchor'] },
  ];
  return (
    <SimpleGrid cols={2} spacing="xs">
      {pages.map(page => (
        <Box
          key={page.name}
          p="sm"
          bg={page.background}
          style={{ border: '1px solid var(--mantine-color-default-border)', borderRadius: 'var(--mantine-radius-md)' }}
        >
          <Text size="xs" c={page.label} mb="xs">
            {page.name}
          </Text>
          <Text
            span
            display="inline-block"
            size="sm"
            fw={600}
            px="sm"
            py={6}
            bg={color}
            c={textOn(color)}
            style={{ borderRadius: 'var(--mantine-radius-md)' }}
          >
            Button
          </Text>{' '}
          <Text span display="inline-block" size="sm" px={4} py={6} c={page.text} td="underline">
            Link
          </Text>
        </Box>
      ))}
    </SimpleGrid>
  );
}

type Answers = { fetcher: ReturnType<typeof useFetcher<typeof action>> };

function Problem({ fetcher }: Answers) {
  if (fetcher.state !== 'idle' || !fetcher.data?.problem) return null;
  return (
    <Alert color="red" role="alert">
      {fetcher.data.problem}
    </Alert>
  );
}

function Saved({ fetcher }: Answers) {
  if (fetcher.state !== 'idle' || !fetcher.data?.saved) return null;
  return (
    <Text size="sm" role="status">
      {fetcher.data.saved}
    </Text>
  );
}

function LogoSection() {
  const { name, logo, demo } = useClub();
  const fetcher = useFetcher<typeof action>();
  const [unreadable, setUnreadable] = useState(false);
  const busy = fetcher.state !== 'idle';

  async function upload(file: File | null) {
    if (!file) return;
    setUnreadable(false);
    let pictures;
    try {
      pictures = await prepareLogo(file);
    } catch {
      setUnreadable(true);
      return;
    }
    const form = new FormData();
    form.set('intent', 'logo');
    form.set('logo', pictures.logo, 'logo.png');
    form.set('icon', pictures.icon, 'icon.png');
    form.set('appIcon', pictures.appIcon, 'app-icon.png');
    await fetcher.submit(form, { method: 'post', encType: 'multipart/form-data' });
  }

  return (
    <Stack>
      <Title order={2}>Logo</Title>
      <Text size="sm">
        Replaces the club’s name at the top of each page, and becomes the icon in browser tabs and on phones. Saves
        right away.
      </Text>
      {logo && <Logo src={imageUrl(logo)} name={name} height={96} />}
      {unreadable ? (
        <Alert color="red" role="alert">
          That file didn’t open as a picture. Try a PNG, JPEG, or SVG.
        </Alert>
      ) : (
        <Problem fetcher={fetcher} />
      )}
      <Group gap="xs">
        <FileButton onChange={file => void upload(file)} accept="image/*" disabled={demo || busy}>
          {props => (
            <Button {...props} variant="default" loading={busy} disabled={demo}>
              {logo ? 'Replace logo' : 'Choose a picture'}
            </Button>
          )}
        </FileButton>
        {logo && (
          <Button
            variant="subtle"
            color="red"
            disabled={busy}
            onClick={() => {
              setUnreadable(false);
              void fetcher.submit({ intent: 'remove-logo' }, { method: 'post' });
            }}
          >
            Remove logo
          </Button>
        )}
        {!unreadable && <Saved fetcher={fetcher} />}
      </Group>
    </Stack>
  );
}

export default function ManageClub({ loaderData }: Route.ComponentProps) {
  const { name, color, words, demo } = useClub();
  const { offerMinutes, cancelHours, showPast } = loaderData;
  const fetcher = useFetcher<typeof action>();
  const [picked, setPicked] = useState(color);
  // Half-typed colors keep the last preview.
  const [previewed, setPreviewed] = useState(color);
  const word = { required: true, withAsterisk: false, maxLength: 30, readOnly: demo };

  return (
    <Stack>
      <Title order={1}>Club settings</Title>
      {demo && <Alert>You can look, but the demo’s settings can’t be changed.</Alert>}
      <fetcher.Form method="post">
        <Stack>
          <TextInput
            label="Name"
            name="name"
            defaultValue={name}
            required
            withAsterisk={false}
            maxLength={60}
            readOnly={demo}
          />
          <ColorInput
            label="Color"
            description="For buttons and links. Text adjusts automatically to stay readable."
            name="color"
            value={picked}
            onChange={value => {
              setPicked(value);
              if (/^#[0-9a-f]{6}$/i.test(value)) setPreviewed(value);
            }}
            swatches={swatches}
            swatchesPerRow={6}
            required
            withAsterisk={false}
            readOnly={demo}
          />
          <ColorPreview color={previewed} />
          <Title order={2} mt="sm">
            Your words
          </Title>
          <Text size="sm">
            What your members call a session and a host. Use lowercase unless a word is always capitalized.
          </Text>
          <SimpleGrid cols={2}>
            <TextInput label="One session" name="session" defaultValue={words.session.one} {...word} />
            <TextInput label="Several sessions" name="sessions" defaultValue={words.session.many} {...word} />
            <TextInput label="One host" name="host" defaultValue={words.host.one} {...word} />
            <TextInput label="Several hosts" name="hosts" defaultValue={words.host.many} {...word} />
          </SimpleGrid>
          <Title order={2} mt="sm">
            Cancelling
          </Title>
          <NumberInput
            label="Hours before the start to cancel by"
            description={`For members with a weekly limit or a pack. Cancelling in time gives the ${words.session.one} back. After that, it still counts, except in the first ${GRACE_MINUTES} minutes after booking. Set each member’s weekly limit on the Members page.`}
            name="cancelHours"
            defaultValue={cancelHours}
            min={0}
            max={168}
            allowDecimal={false}
            required
            withAsterisk={false}
            readOnly={demo}
          />
          <Title order={2} mt="sm">
            Waitlist
          </Title>
          <NumberInput
            label="Minutes before the start to stop filling spots automatically"
            description={`Until then, a free spot goes to the next person waiting. After that, everyone waiting is told, and the first to take it gets it.`}
            name="offerMinutes"
            defaultValue={offerMinutes}
            min={0}
            max={1440}
            allowDecimal={false}
            required
            withAsterisk={false}
            readOnly={demo}
          />
          <Title order={2} mt="sm">
            Earlier weeks
          </Title>
          <Checkbox
            label="Members can look at earlier weeks of the schedule"
            description={`${capitalize(words.host.many)} and owners always can.`}
            name="showPast"
            defaultChecked={showPast}
            disabled={demo}
          />
          <Problem fetcher={fetcher} />
          <Group>
            <Button type="submit" name="intent" value="settings" loading={fetcher.state !== 'idle'} disabled={demo}>
              Save
            </Button>
            <Saved fetcher={fetcher} />
          </Group>
        </Stack>
      </fetcher.Form>
      <Divider />
      <LogoSection />
    </Stack>
  );
}
