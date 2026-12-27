import type { ClubSettings } from './config';

/** A photo in several sizes and formats, from an import ending in `&as=picture`. */
export interface Sizes {
  sources: Record<string, string>;
  img: { src: string; w: number; h: number };
}

export interface Picture {
  src: string | Sizes;
  alt: string;
}

/** The parts a club's public home page is made of. The cover comes first, and the rest in any order. */
export type Section =
  | { kind: 'cover'; title: string; text: string; image?: Picture }
  | { kind: 'text'; id: string; title: string; paragraphs: string[]; image?: Picture }
  | { kind: 'cards'; id: string; title: string; cards: { title: string; text: string }[] }
  | { kind: 'photos'; id: string; title: string; photos: Picture[] }
  | { kind: 'schedule'; id: string; title: string; text?: string }
  | { kind: 'prices'; id: string; title: string; prices: { name: string; price: string; text: string }[] }
  | { kind: 'places'; id: string; title: string; places: Place[]; email?: string };

export interface Place {
  name: string;
  address: string;
  phone?: string;
}

export interface Website {
  /** For search results and link previews. */
  description: string;
  sections: Section[];
}

/** Everything that makes one demo different from another. See `demo/index.ts`. */
export interface Demo {
  club: Omit<ClubSettings, 'offerMinutes' | 'cancelHours' | 'showPast'>;
  /** Addresses of pictures, from importing them. */
  logo?: string;
  icon?: string;
  appIcon?: string;
  series: {
    title: string;
    weekdays: number[];
    startTime: string;
    durationMinutes: number;
    capacity: number;
    minimum?: number;
  }[];
  /** Without one, `/` goes to the schedule. A club's is written in the app: see `server/website.ts`. */
  website?: Website;
  /** Marks a demo as not the club's own site: every page says so, and search engines are kept out. */
  unofficial?: { club: string; url: string };
}
