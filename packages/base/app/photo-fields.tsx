import { Button, Card, FileButton, Group, Stack, Text, TextInput } from '@mantine/core';
import { useSyncExternalStore } from 'react';
import { MAX_PHOTOS } from '../server/photo-sizes';
import type { Picture, Section } from '../server/site';
import { Arrange } from './arrange';
import classes from './photo-fields.module.css';

/** The photos a section has, or nothing if it can't have any. */
export function photosOf(section: Section): Picture[] | undefined {
  if (section.kind === 'photos') return section.photos;
  if (section.kind === 'cover' || section.kind === 'text') return section.image ? [section.image] : [];
  return undefined;
}

const withPhotos = (section: Section, photos: Picture[]): Section => {
  if (section.kind === 'photos') return { ...section, photos };
  return section.kind === 'cover' || section.kind === 'text' ? { ...section, image: photos[0] } : section;
};

/** Adds to a gallery, and replaces the photo anywhere else. */
export const addPhotos = (section: Section, added: Picture[]) =>
  withPhotos(section, section.kind === 'photos' ? [...section.photos, ...added].slice(0, MAX_PHOTOS) : added);

/** Puts back one that was removed. A new one that replaced it wins. */
export function putPhoto(section: Section, photo: Picture, at: number) {
  const photos = photosOf(section) ?? [];
  return withPhotos(section, section.kind === 'photos' ? photos.toSpliced(at, 0, photo) : [photos[0] ?? photo]);
}

const srcOf = ({ src }: Picture) => (typeof src === 'string' ? src : src.img.src);

/** Only the browser knows, and it never changes. */
const canPaste = () => typeof navigator.clipboard?.read === 'function';
const never = () => () => {};

function PasteButton({ disabled, onFiles, onProblem }: Pick<Props, 'onFiles' | 'onProblem'> & { disabled: boolean }) {
  const offered = useSyncExternalStore(never, canPaste, () => false);
  if (!offered) return null;
  const paste = async () => {
    try {
      const files: File[] = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find(each => each.startsWith('image/'));
        if (type) files.push(new File([await item.getType(type)], 'pasted', { type }));
      }
      if (files.length) onFiles(files);
      else onProblem('There’s no photo to paste. Copy one first.');
    } catch {
      onProblem('Your browser didn’t allow pasting. Choose the photo instead.');
    }
  };
  return (
    <Button variant="default" disabled={disabled} onClick={() => void paste()}>
      Paste photo
    </Button>
  );
}

interface Props {
  section: Section;
  onChange: (section: Section) => void;
  onFiles: (files: File[]) => void;
  onProblem: (message: string) => void;
  /** Whether a photo is on its way here. */
  adding: boolean;
}

/** For a section that can have photos. The editor around it handles pasting and dropping anywhere on the page. */
export function PhotoFields({ section, onChange, onFiles, onProblem, adding }: Props) {
  const photos = photosOf(section);
  if (!photos) return null;
  const gallery = section.kind === 'photos';
  const set = (next: Picture[]) => onChange(withPhotos(section, next));
  const full = gallery && photos.length >= MAX_PHOTOS;
  return (
    <Stack gap="sm" role="group" aria-label={gallery ? 'Photos' : 'Photo'}>
      {photos.map((photo, i) => (
        <Card
          key={srcOf(photo)}
          component="fieldset"
          withBorder
          padding="sm"
          m={0}
          aria-label={gallery ? `Photo ${i + 1}` : 'This photo'}
        >
          <Stack gap="sm">
            <img className={classes.thumb} src={srcOf(photo)} alt={photo.alt} />
            <TextInput
              label="Description (optional)"
              description="What’s in the photo, for people who can’t see it."
              value={photo.alt}
              onChange={event => set(photos.with(i, { ...photo, alt: event.currentTarget.value }))}
              maxLength={200}
            />
            {gallery ? (
              <Arrange all={photos} at={i} noun="photo" name={`${i + 1}`} onChange={set} />
            ) : (
              <Button
                variant="subtle"
                size="xs"
                color="red"
                style={{ alignSelf: 'flex-start' }}
                onClick={() => set([])}
              >
                Remove photo
              </Button>
            )}
          </Stack>
        </Card>
      ))}
      <Group gap="xs">
        <FileButton
          multiple={gallery}
          accept="image/*"
          disabled={adding || full}
          onChange={(picked: File | File[] | null) => {
            const files = [picked ?? []].flat();
            if (files.length) onFiles(files);
          }}
        >
          {props => (
            <Button {...props} variant="default" loading={adding} disabled={full}>
              {gallery ? 'Add photos' : photos.length ? 'Replace photo' : 'Add a photo'}
            </Button>
          )}
        </FileButton>
        <PasteButton disabled={adding || full} onFiles={onFiles} onProblem={onProblem} />
      </Group>
      {full ? (
        <Text size="sm">That’s all {MAX_PHOTOS} that fit here.</Text>
      ) : (
        <Text size="sm" c="dimmed" className={classes.hint}>
          You can also paste or drop a photo here, or on the preview.
        </Text>
      )}
    </Stack>
  );
}
