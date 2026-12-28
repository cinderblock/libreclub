/** A made-up club with every kind of section, for the browser tests. */
import type { Demo } from '../../server/site';
import appIcon from './app-icon.png?no-inline';
import hall from './hall.svg?no-inline';
import wall from './wall.jpg?w=480;960&format=avif;webp;jpg&as=picture';

export default {
  club: {
    name: 'Example Climbing',
    color: '#ed1c24',
    words: { session: { one: 'climb', many: 'climbs' }, host: { one: 'guide', many: 'guides' } },
  },
  logo: hall,
  icon: hall,
  appIcon,
  // Closed on Sundays.
  series: [
    { title: 'Morning Wall', weekdays: [1, 2, 3, 4, 5, 6], startTime: '07:00', durationMinutes: 60, capacity: 6 },
    { title: 'Evening Wall', weekdays: [1, 2, 3, 4, 5, 6], startTime: '19:00', durationMinutes: 60, capacity: 8 },
  ],
  unofficial: { club: 'Example Climbing', url: 'https://club.example/' },
  website: {
    description: 'Small group climbing in Example City.',
    sections: [
      { kind: 'cover', title: 'Climb with friends', text: 'Small groups.', image: { src: wall, alt: '' } },
      {
        kind: 'text',
        id: 'about',
        title: 'About',
        paragraphs: ['One.', 'Two.'],
        image: { src: wall, alt: 'The hall' },
      },
      { kind: 'cards', id: 'how', title: 'How it works', cards: [{ title: 'Small', text: 'Up to eight.' }] },
      { kind: 'schedule', id: 'schedule', title: 'Coming up' },
      {
        kind: 'prices',
        id: 'prices',
        title: 'Prices',
        prices: [{ name: 'Drop in', price: '$10', text: 'One climb.' }],
      },
      {
        kind: 'photos',
        id: 'photos',
        title: 'Photos',
        photos: [
          { src: hall, alt: 'The hall from the door' },
          { src: wall, alt: 'The wall' },
        ],
      },
      {
        kind: 'places',
        id: 'visit',
        title: 'Visit',
        places: [{ name: 'Main hall', address: '1 Example St, Example City', phone: '(555) 555-0100' }],
        email: 'hello@club.example',
      },
    ],
  },
} satisfies Demo as Demo;
