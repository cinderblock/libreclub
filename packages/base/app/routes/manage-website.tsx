import {
  Accordion,
  Alert,
  Anchor,
  Button,
  Card,
  Divider,
  Group,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  TextInput,
  Title,
} from '@mantine/core';
import { useElementSize } from '@mantine/hooks';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { data, useBeforeUnload, useBlocker, useFetcher } from 'react-router';
import { z } from 'zod';
import { appContext } from '../../server/context';
import { deleteUnusedPhotos } from '../../server/photos';
import type { Picture, Section, Website } from '../../server/site';
import { requireOwner } from '../../server/viewer';
import { MAX_PHOTOS } from '../../server/photo-sizes';
import { missing } from '../../server/website-check';
import { loadDraft, readWebsite, saveWebsite, takeOffline, type Problem } from '../../server/website';
import { Arrange } from '../arrange';
import { addPhotos, PhotoFields, photosOf, putPhoto } from '../photo-fields';
import { keepHere, listenForPictures, shrink, upload } from '../photo-file';
import { pageTitle, useClub } from '../root';
import { addable, blank, hints, kindNames, newSection, starter, withHints } from '../website-content';
import type { Route } from './+types/manage-website';
import classes from './manage-website.module.css';
import type { Picked, Shown } from './website-preview';

export const meta: Route.MetaFunction = ({ matches }) => pageTitle(matches, 'Website');

export async function loader({ context }: Route.LoaderArgs) {
  requireOwner(context);
  const { club, db, website } = context.get(appContext);
  // A demo's is fixed in its code.
  const { draft, version, state } = club.demo
    ? { draft: website, version: 0, state: 'off' as const }
    : await loadDraft(db);
  return { draft: draft ?? starter(club), version, state };
}

const change = z.discriminatedUnion('intent', [
  z.object({ intent: z.enum(['save', 'publish']), version: z.number().int(), website: z.unknown() }),
  z.object({ intent: z.literal('offline') }),
]);

interface Answer {
  done?: string;
  /** The saved draft's new version. */
  version?: number;
  problem?: Problem;
}

const refuse = (problem: Problem) => data<Answer>({ problem }, { status: 400 });

export async function action({ context, request }: Route.ActionArgs) {
  requireOwner(context);
  const { club, db, images, waitUntil } = context.get(appContext);
  // Strangers could use it to put anything on a public page.
  if (club.demo) throw data('The demo’s website can’t be changed.', { status: 403 });
  const parsed = change.safeParse(await request.json());
  if (!parsed.success) throw data('Bad request', { status: 400 });
  if (parsed.data.intent === 'offline') {
    await takeOffline(db);
    return data<Answer>({ done: 'The website is off' });
  }
  const publishing = parsed.data.intent === 'publish';
  const read = readWebsite(parsed.data.website, publishing);
  if ('problem' in read) return refuse(read.problem);
  const version = await saveWebsite(db, read.website, parsed.data.version, publishing);
  if (version === undefined)
    return refuse({
      message:
        'A newer version was saved after you opened this page, maybe in another tab. Copy anything you want to keep, then reload.',
    });
  if (images) waitUntil(deleteUnusedPhotos(db, images, new Date()));
  return data<Answer>({ version, done: publishing ? 'Published' : 'Draft saved' });
}

/** Something that was just removed, and how to get it back. */
interface Removed {
  name: string;
  /** The section it was, or was in. */
  key: string;
  whole: boolean;
  restore: (sections: Section[]) => Section[];
}

const keyOf = (section: Section) => (section.kind === 'cover' ? 'cover' : section.id);

/** A list inside a section, such as its prices. */
function Items<T extends object>({
  items,
  noun,
  blank: empty,
  onChange,
  children,
}: {
  items: T[];
  noun: string;
  blank: T;
  onChange: (items: T[]) => void;
  children: (item: T, change: (part: Partial<T>) => void) => ReactNode;
}) {
  return (
    <>
      {items.map((item, i) => (
        <Card key={i} component="fieldset" withBorder padding="sm" m={0} aria-label={`${noun} ${i + 1}`}>
          <Stack gap="sm">
            {children(item, part => onChange(items.with(i, { ...item, ...part })))}
            <Arrange all={items} at={i} noun={noun} name={`${i + 1}`} onChange={onChange} />
          </Stack>
        </Card>
      ))}
      <Button variant="default" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...items, empty])}>
        Add a {noun}
      </Button>
    </>
  );
}

const area = { autosize: true, minRows: 2 };

function SectionFields({ section, onChange }: { section: Section; onChange: (section: Section) => void }) {
  switch (section.kind) {
    case 'cover':
      return (
        <Textarea
          label="Text"
          value={section.text}
          onChange={event => onChange({ ...section, text: event.currentTarget.value })}
          placeholder={hints.cover}
          maxLength={300}
          {...area}
        />
      );
    case 'text':
      return (
        <Textarea
          label="Text"
          description="Leave an empty line between paragraphs."
          // Kept exactly as typed. Saving drops the empty ones.
          value={section.paragraphs.join('\n\n')}
          onChange={event => onChange({ ...section, paragraphs: event.currentTarget.value.split('\n\n') })}
          placeholder={hints.paragraphs}
          {...area}
          minRows={5}
        />
      );
    case 'cards':
      return (
        <Items
          items={section.cards}
          noun="highlight"
          blank={blank.card}
          onChange={cards => onChange({ ...section, cards })}
        >
          {(card, change) => (
            <>
              <TextInput
                label="Heading"
                value={card.title}
                onChange={event => change({ title: event.currentTarget.value })}
                maxLength={80}
              />
              <Textarea
                label="Text"
                value={card.text}
                onChange={event => change({ text: event.currentTarget.value })}
                placeholder={hints.card}
                maxLength={600}
                {...area}
              />
            </>
          )}
        </Items>
      );
    case 'schedule':
      return (
        <>
          <Textarea
            label="Text above the list (optional)"
            value={section.text ?? ''}
            onChange={event => onChange({ ...section, text: event.currentTarget.value })}
            maxLength={600}
            {...area}
          />
          <Text size="sm">The next three days come straight from your schedule, with how many spots are left.</Text>
        </>
      );
    case 'prices':
      return (
        <Items
          items={section.prices}
          noun="price"
          blank={blank.price}
          onChange={prices => onChange({ ...section, prices })}
        >
          {(price, change) => (
            <>
              <TextInput
                label="Name"
                value={price.name}
                onChange={event => change({ name: event.currentTarget.value })}
                placeholder={hints.priceName}
                maxLength={80}
              />
              <TextInput
                label="Price"
                value={price.price}
                onChange={event => change({ price: event.currentTarget.value })}
                placeholder={hints.price}
                maxLength={40}
              />
              <Textarea
                label="Details (optional)"
                value={price.text}
                onChange={event => change({ text: event.currentTarget.value })}
                placeholder={hints.priceText}
                maxLength={300}
                {...area}
              />
            </>
          )}
        </Items>
      );
    case 'places':
      return (
        <>
          <Items
            items={section.places}
            noun="location"
            blank={blank.place}
            onChange={places => onChange({ ...section, places })}
          >
            {(place, change) => (
              <>
                <TextInput
                  label="Name"
                  value={place.name}
                  onChange={event => change({ name: event.currentTarget.value })}
                  placeholder={hints.placeName}
                  maxLength={80}
                />
                <TextInput
                  label="Address"
                  value={place.address}
                  onChange={event => change({ address: event.currentTarget.value })}
                  placeholder={hints.address}
                  maxLength={200}
                />
                <TextInput
                  label="Phone (optional)"
                  type="tel"
                  value={place.phone ?? ''}
                  onChange={event => change({ phone: event.currentTarget.value })}
                  maxLength={40}
                />
              </>
            )}
          </Items>
          <TextInput
            label="Email (optional)"
            description="Anyone can see it."
            type="email"
            value={section.email ?? ''}
            onChange={event => onChange({ ...section, email: event.currentTarget.value })}
            maxLength={200}
          />
        </>
      );
    case 'photos':
      return null;
  }
}

const widths = { phone: 390, desktop: 1280 };

/** The page as visitors would see it, shrunk to fit. */
function Preview({ website, show, examples, onPick }: Shown & { examples: boolean; onPick: (picked: Picked) => void }) {
  const [device, setDevice] = useState<keyof typeof widths>('phone');
  const { ref, width: room, height } = useElementSize();
  const frame = useRef<HTMLIFrameElement>(null);

  const pick = useEffectEvent(onPick);
  useEffect(() => {
    const receive = ({ origin, source, data: message }: MessageEvent<Picked | 'preview-ready'>) => {
      if (origin !== location.origin || source !== frame.current?.contentWindow) return;
      if (typeof message === 'object' && 'at' in message) pick(message);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);

  useEffect(() => {
    const send = () => frame.current?.contentWindow?.postMessage({ website, show } satisfies Shown, location.origin);
    send();
    // It asks once it has loaded, which can be after the first change.
    const answer = ({ source, data: message }: MessageEvent) => {
      if (message === 'preview-ready' && source === frame.current?.contentWindow) send();
    };
    window.addEventListener('message', answer);
    return () => window.removeEventListener('message', answer);
  }, [website, show]);

  const width = widths[device];
  const scale = Math.min(1, room / width) || 1;
  return (
    <Stack gap="xs" className={classes.side}>
      {examples && <Text size="sm">Empty fields show example text here. It’s never published.</Text>}
      <SegmentedControl
        className={classes.sizes}
        aria-label="Preview size"
        style={{ alignSelf: 'flex-start' }}
        data={[
          { value: 'phone', label: 'Phone' },
          { value: 'desktop', label: 'Computer' },
        ]}
        value={device}
        onChange={value => setDevice(value as keyof typeof widths)}
      />
      <div ref={ref} className={classes.preview}>
        <iframe
          ref={frame}
          src="/manage/website/preview"
          title="Website preview"
          style={{
            left: (room - width * scale) / 2,
            width,
            height: height / scale,
            transform: `scale(${scale})`,
          }}
        />
      </div>
    </Stack>
  );
}

export default function ManageWebsite({ loaderData }: Route.ComponentProps) {
  const club = useClub();
  const { demo } = club;
  const names = kindNames(club);
  const fetcher = useFetcher<Answer>();
  const busy = fetcher.state !== 'idle';

  const [website, setWebsite] = useState<Website>(loaderData.draft);
  /** What the server has, and which version that is. */
  const [saved, setSaved] = useState({ website, version: loaderData.version });
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState('edit');
  const [turningOff, setTurningOff] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [removed, setRemoved] = useState<Removed>();
  /** The section that a photo is on its way to. */
  const [adding, setAdding] = useState<string>();
  const queue = useRef(Promise.resolve());
  const items = useRef(new Map<string, HTMLElement>());
  const sent = useRef(website);

  const { sections } = website;
  const unfinished = sections.some(missing);
  const dirty = !demo && website !== saved.website;
  const edit = (part: Partial<Website>) => {
    setWebsite({ ...website, ...part });
    // It may have been about what just changed. Publishing checks again.
    setProblem(undefined);
  };
  const setSections = (next: Section[]) => edit({ sections: next });

  const send = (intent: 'save' | 'publish') => {
    sent.current = website;
    setRemoved(undefined);
    setProblem(undefined);
    void fetcher.submit(JSON.stringify({ intent, version: saved.version, website }), {
      method: 'post',
      encType: 'application/json',
    });
  };

  const add = (files: File[], key: string | null) => {
    const section = sections.find(each => keyOf(each) === key);
    if (!section) return setProblem('Open the section the photo belongs in, then add it again.');
    if (!photosOf(section))
      return setProblem('Photos fit on the cover, beside text, and in a Photos section. Open one of those first.');
    if (!files.length) return setProblem('That isn’t a photo.');
    const room = section.kind === 'photos' ? MAX_PHOTOS - section.photos.length : 1;
    if (room === 0) return setProblem(`Only ${MAX_PHOTOS} photos fit in one section. Remove one first.`);
    setOpen(key);
    setProblem(undefined);
    // One after the other, so that none is lost when someone pastes faster than they upload.
    queue.current = queue.current.then(() => store(files, section));
  };
  const store = async (files: File[], section: Section) => {
    const key = keyOf(section);
    setAdding(key);
    const added: Picture[] = [];
    let failed: string | undefined;
    for (const file of section.kind === 'photos' ? files.slice(0, MAX_PHOTOS - section.photos.length) : [files[0]!]) {
      const shrunk = await shrink(file).catch((error: unknown) => console.error(error));
      if (!shrunk) {
        failed = 'Your browser can’t open that photo. Try a JPEG or PNG.';
        continue;
      }
      try {
        added.push({ src: demo ? keepHere(shrunk) : await upload(shrunk), alt: '' });
      } catch (error) {
        console.error(error);
        failed = 'The photo couldn’t be uploaded. Check your connection and try again.';
      }
    }
    // Whatever was typed meanwhile stays.
    if (added.length)
      setWebsite(now => ({
        ...now,
        sections: now.sections.map(each => (keyOf(each) === key ? addPhotos(each, added) : each)),
      }));
    if (section.kind === 'photos' && files.length > MAX_PHOTOS - section.photos.length)
      failed ??= `Only ${MAX_PHOTOS} photos fit in one section, so the rest weren’t added.`;
    if (failed) setProblem(failed);
    setAdding(undefined);
  };
  const addHere = useEffectEvent((files: File[], target: Element | null) => {
    const over = target?.closest<HTMLElement>('[data-section]')?.dataset.section;
    add(files, over ?? open);
  });
  useEffect(() => listenForPictures((files, target) => addHere(files, target)), []);

  const answer = fetcher.data;
  useEffect(() => {
    if (answer?.version) setSaved({ website: sent.current, version: answer.version });
    if (!answer?.problem) return;
    const { section: at, message } = answer.problem;
    const section = at === undefined ? undefined : sent.current.sections[at];
    setProblem(section ? `${section.title.trim() || names[section.kind]}: ${message}` : message);
    if (section) {
      setOpen(keyOf(section));
      setView('edit');
      // Once it has opened, because the one above it closes.
      setTimeout(() => items.current.get(keyOf(section))?.scrollIntoView({ block: 'center' }), 250);
    }
    // Once for each answer. The names only change with the club's settings.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [answer]);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useBeforeUnload(event => {
    if (dirty) event.preventDefault();
  });

  return (
    <Stack className={classes.page} data-view={view}>
      <Title order={1}>Website</Title>
      {demo ? (
        <Alert>Try changing anything. The preview is real, but the demo can’t save or publish.</Alert>
      ) : loaderData.state === 'off' ? (
        <Text>
          A public home page for your club. It’s off for now, so visitors go straight to the schedule. Already have a
          website? Leave this off, and link to the schedule from there.
        </Text>
      ) : (
        <Text>
          {loaderData.state === 'live'
            ? 'Your website is public.'
            : 'Your website is public. Your latest draft isn’t published yet.'}{' '}
          <Anchor href="/" target="_blank" inherit>
            View it
          </Anchor>
        </Text>
      )}
      <SegmentedControl
        className={classes.views}
        aria-label="View"
        data={[
          { value: 'edit', label: 'Edit' },
          { value: 'preview', label: 'Preview' },
        ]}
        value={view}
        onChange={setView}
      />
      <div className={classes.columns}>
        <Stack className={classes.fields}>
          <Accordion variant="separated" order={2} value={open} onChange={setOpen}>
            {sections.map((section, i) => {
              const key = keyOf(section);
              const name = section.title.trim() || names[section.kind];
              const about = [name !== names[section.kind] && names[section.kind], missing(section) && 'Not finished']
                .filter(Boolean)
                .join(' · ');
              return (
                <Accordion.Item
                  key={key}
                  value={key}
                  data-section={key}
                  ref={element => {
                    if (element) items.current.set(key, element);
                    return () => void items.current.delete(key);
                  }}
                >
                  <Accordion.Control>
                    <Text span display="block" fw={600}>
                      {name}
                    </Text>
                    {about && (
                      <Text span display="block" size="sm" c="dimmed">
                        {about}
                      </Text>
                    )}
                  </Accordion.Control>
                  <Accordion.Panel>
                    <Stack gap="sm">
                      <TextInput
                        label="Heading"
                        description={
                          section.kind === 'cover' ? undefined : 'Keep it short. It’s also a link in the page’s menu.'
                        }
                        value={section.title}
                        onChange={event =>
                          setSections(sections.with(i, { ...section, title: event.currentTarget.value }))
                        }
                        placeholder={hints.heading}
                        maxLength={80}
                      />
                      <SectionFields section={section} onChange={next => setSections(sections.with(i, next))} />
                      <PhotoFields
                        section={section}
                        onChange={next => {
                          const had = photosOf(section) ?? [];
                          const at = had.findIndex((photo, k) => photosOf(next)?.[k] !== photo);
                          if ((photosOf(next)?.length ?? 0) < had.length)
                            setRemoved({
                              name: 'the photo',
                              key,
                              whole: false,
                              restore: now =>
                                now.map(each => (keyOf(each) === key ? putPhoto(each, had[at]!, at) : each)),
                            });
                          setSections(sections.with(i, next));
                        }}
                        onFiles={files => add(files, key)}
                        onProblem={setProblem}
                        adding={adding === key}
                      />
                      {section.kind !== 'cover' && (
                        <>
                          <Divider />
                          <Arrange
                            all={sections}
                            at={i}
                            first={1}
                            noun="section"
                            name={name}
                            onChange={next => {
                              if (next.length < sections.length)
                                setRemoved({
                                  name: `“${name}”`,
                                  key,
                                  whole: true,
                                  restore: now => now.toSpliced(i, 0, section),
                                });
                              setSections(next);
                            }}
                          />
                        </>
                      )}
                    </Stack>
                  </Accordion.Panel>
                </Accordion.Item>
              );
            })}
          </Accordion>
          <div role="group" aria-labelledby="add-section">
            <Text id="add-section" fw={600} mb="xs">
              Add a section
            </Text>
            <Group gap="xs">
              {addable.map(kind => (
                <Button
                  key={kind}
                  aria-label={`Add ${names[kind]}`}
                  variant="default"
                  size="xs"
                  disabled={sections.length >= 20}
                  onClick={() => {
                    const section = newSection(kind, club, sections);
                    setSections([...sections, section]);
                    setOpen(keyOf(section));
                  }}
                >
                  {names[kind]}
                </Button>
              ))}
            </Group>
          </div>
          <Textarea
            label="Description for search results"
            description="One or two sentences, also shown when someone shares a link. They aren’t on the page itself."
            value={website.description}
            onChange={event => edit({ description: event.currentTarget.value })}
            maxLength={300}
            {...area}
          />
        </Stack>
        <Preview
          website={withHints(website)}
          show={open}
          examples={unfinished}
          onPick={({ at, photos }) => {
            if (photos) add(photos, at ?? open);
            else setOpen(at);
          }}
        />
      </div>
      <Stack className={classes.bar} gap="xs">
        {blocker.state === 'blocked' && (
          <Alert role="alert" title="You have unsaved changes">
            <Text size="sm" mb="xs">
              They’ll be lost if you leave now.
            </Text>
            <Group gap="xs">
              <Button onClick={() => blocker.reset()}>Keep editing</Button>
              <Button variant="subtle" color="red" onClick={() => blocker.proceed()}>
                Leave without saving
              </Button>
            </Group>
          </Alert>
        )}
        {turningOff && (
          <Alert role="alert" title="Turn the website off?">
            <Text size="sm" mb="xs">
              Visitors will go straight to the schedule. Your draft stays here, and you can publish it again any time.
            </Text>
            <Group gap="xs">
              <Button
                color="red"
                onClick={() => {
                  setTurningOff(false);
                  setProblem(undefined);
                  void fetcher.submit(JSON.stringify({ intent: 'offline' }), {
                    method: 'post',
                    encType: 'application/json',
                  });
                }}
              >
                Yes, turn it off
              </Button>
              <Button variant="default" onClick={() => setTurningOff(false)}>
                Keep it on
              </Button>
            </Group>
          </Alert>
        )}
        {removed && (
          <Group gap="xs">
            <Text size="sm" role="status">
              Removed {removed.name}
            </Text>
            <Button
              variant="default"
              size="xs"
              // Another section can have its place in the page's address by now.
              disabled={sections.some(section => keyOf(section) === removed.key) === removed.whole}
              onClick={() => {
                setSections(removed.restore(sections));
                setOpen(removed.key);
                setRemoved(undefined);
              }}
            >
              Undo
            </Button>
            <Button variant="subtle" size="xs" onClick={() => setRemoved(undefined)}>
              Dismiss
            </Button>
          </Group>
        )}
        {problem && !busy && (
          <Alert color="red" role="alert">
            {problem}
          </Alert>
        )}
        <Group gap="xs">
          <Button loading={busy} disabled={demo || Boolean(adding)} onClick={() => send('publish')}>
            Publish
          </Button>
          <Button variant="default" disabled={demo || busy || !dirty || Boolean(adding)} onClick={() => send('save')}>
            Save draft
          </Button>
          {loaderData.state !== 'off' && !turningOff && (
            <Button variant="subtle" color="red" disabled={busy} onClick={() => setTurningOff(true)}>
              Turn website off
            </Button>
          )}
          <Text size="sm" role="status">
            {adding ? 'Adding the photo…' : busy || demo ? '' : dirty ? 'Not saved yet' : (answer?.done ?? '')}
          </Text>
        </Group>
      </Stack>
    </Stack>
  );
}
