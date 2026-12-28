/** What the website editor starts from. */
import type { Club } from '../server/config';
import type { Place, Section, Website } from '../server/site';

type Kind = Section['kind'];
type About = Pick<Club, 'name' | 'words'>;

/** What the editor calls each kind of section. */
export const kindNames = ({ words }: Pick<Club, 'words'>): Record<Kind, string> => ({
  cover: 'Cover',
  text: 'Text',
  cards: 'Highlights',
  photos: 'Photos',
  schedule: `Upcoming ${words.session.many}`,
  prices: 'Prices',
  places: 'Locations',
});

/** Kinds an owner can add. The cover is always there. */
export const addable = ['text', 'photos', 'cards', 'schedule', 'prices', 'places'] as const;
type Addable = (typeof addable)[number];

const starts: Record<Addable, string> = {
  text: 'about',
  photos: 'photos',
  cards: 'highlights',
  schedule: 'schedule',
  prices: 'prices',
  places: 'visit',
};

/** The part of a section's address after the `#`, different from every other section's. */
function freeId(kind: Addable, sections: Section[]) {
  const taken = new Set(sections.map(section => (section.kind === 'cover' ? '' : section.id)));
  const start = starts[kind];
  for (let i = 1; ; i++) {
    const id = i === 1 ? start : `${start}-${i}`;
    if (!taken.has(id)) return id;
  }
}

export const blank = {
  card: { title: '', text: '' },
  price: { name: '', price: '', text: '' },
  place: { name: '', address: '' } as Place,
};

export function newSection(kind: Addable, { words }: About, sections: Section[]): Section {
  const id = freeId(kind, sections);
  switch (kind) {
    case 'text':
      return { kind, id, title: '', paragraphs: [''] };
    case 'photos':
      return { kind, id, title: 'Photos', photos: [] };
    case 'cards':
      return { kind, id, title: '', cards: [blank.card] };
    case 'schedule':
      return { kind, id, title: `Upcoming ${words.session.many}` };
    case 'prices':
      return { kind, id, title: 'Prices', prices: [blank.price] };
    case 'places':
      return { kind, id, title: 'Visit', places: [blank.place] };
  }
}

/** Written as far as it can be without making anything up. The rest is blank, and has to be filled in to publish. */
export function starter(club: About): Website {
  const { name, words } = club;
  const sections: Section[] = [
    {
      kind: 'cover',
      title: `Welcome to ${name}`,
      text: `See upcoming ${words.session.many} and save your spot.`,
    },
  ];
  for (const kind of ['text', 'schedule', 'prices', 'places'] as const) {
    const section = newSection(kind, club, sections);
    sections.push(section.kind === 'text' ? { ...section, title: 'About' } : section);
  }
  return { description: `See the schedule and book ${words.session.many} at ${name}.`, sections };
}

/** Shown in empty fields, and in the preview until they're filled in. Never published. */
export const hints = {
  heading: 'Your heading',
  cover: 'One sentence on what you do and who it’s for.',
  paragraphs: 'What you offer, who it’s for, and what a first visit is like.',
  card: 'A sentence or two.',
  priceName: 'Drop-in',
  price: '$25',
  priceText: 'What’s included.',
  placeName: 'Main location',
  address: '123 Example Street, Your City',
};

export function withHints(website: Website): Website {
  const sections = website.sections.map((section): Section => {
    const title = section.title.trim() || hints.heading;
    switch (section.kind) {
      case 'cover':
        return { ...section, title, text: section.text.trim() || hints.cover };
      case 'text': {
        const paragraphs = section.paragraphs.filter(paragraph => paragraph.trim());
        return { ...section, title, paragraphs: paragraphs.length ? paragraphs : [hints.paragraphs] };
      }
      case 'cards':
        return {
          ...section,
          title,
          cards: section.cards.map(card => ({ title: card.title || hints.heading, text: card.text || hints.card })),
        };
      case 'prices':
        return {
          ...section,
          title,
          prices: section.prices.map(({ name, price, text }) => ({
            name: name || hints.priceName,
            price: price || hints.price,
            // Can stay blank, so the example shows only while the whole price is.
            text: text || (name || price ? '' : hints.priceText),
          })),
        };
      case 'places':
        return {
          ...section,
          title,
          places: section.places.map(place => ({
            ...place,
            name: place.name || hints.placeName,
            address: place.address || hints.address,
          })),
        };
      case 'schedule':
      case 'photos':
        return { ...section, title };
    }
  });
  return { ...website, sections };
}
