/** What a website still needs. The editor uses it too, so it can't import anything only the server has. */
import type { Section } from './site';

const filled = (...texts: string[]) => texts.every(text => text.trim());

/** What a section still needs before strangers see it. */
export function missing(section: Section): string | undefined {
  if (!filled(section.title)) return 'Add a heading.';
  switch (section.kind) {
    case 'cover':
      return filled(section.text) ? undefined : 'Add a sentence under the heading.';
    case 'text':
      return section.paragraphs.some(paragraph => filled(paragraph))
        ? undefined
        : 'Write something, or remove the section.';
    case 'cards':
      if (!section.cards.length) return 'Add a highlight, or remove the section.';
      return section.cards.every(card => filled(card.title, card.text))
        ? undefined
        : 'Every highlight needs a heading and some text.';
    case 'prices':
      if (!section.prices.length) return 'Add a price, or remove the section.';
      return section.prices.every(({ name, price }) => filled(name, price))
        ? undefined
        : 'Every price needs a name and a price.';
    case 'places':
      if (!section.places.length) return 'Add a location, or remove the section.';
      if (!section.places.every(({ name, address }) => filled(name, address)))
        return 'Every location needs a name and an address.';
      return !section.email?.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(section.email.trim())
        ? undefined
        : 'That email address doesn’t look right.';
    case 'photos':
      return section.photos.length ? undefined : 'Add a photo, or remove the section.';
    case 'schedule':
      return undefined;
  }
}
