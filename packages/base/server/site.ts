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

/** Addresses of a demo's own pictures, from importing them. All of them or none, or LibreClub's would fill the gaps. */
type Pictures =
  | {
      logo: string;
      icon: string;
      /** For phones' home screens: a solid 512-pixel square PNG, with the logo inside the middle 80%. */
      appIcon: string;
    }
  | { logo?: undefined; icon?: undefined; appIcon?: undefined };

/** Everything that makes one demo different from another. See `demo/index.ts`. */
export type Demo = Pictures & {
  club: Omit<ClubSettings, 'offerMinutes' | 'cancelHours' | 'showPast'>;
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
};
