import { Button } from '@mantine/core';
import { Link, redirect } from 'react-router';
import { appContext } from '../../server/context';
import { seedDemo } from '../../server/demo';
import { upcoming } from '../../server/schedule';
import type { Place, Section } from '../../server/site';
import { sessionTime } from '../../server/time';
import { ClubName } from '../club-name';
import { Photo } from '../photo';
import { useClub } from '../root';
import { unbroken } from '../words';
import type { Route } from './+types/home';
import classes from './home.module.css';

export async function loader({ context }: Route.LoaderArgs) {
  const { club, d1, website } = context.get(appContext);
  if (!website) throw redirect('/schedule');
  const showsSchedule = website.sections.some(section => section.kind === 'schedule');
  if (club.demo) await seedDemo(d1, club);
  const sessions = showsSchedule ? await upcoming(d1, new Date(), 3) : [];
  const days: { day: string; sessions: { id: number; title: string; time: string; left: number }[] }[] = [];
  for (const { id, title, startsAt, endsAt, left } of sessions) {
    const { day, start, end } = sessionTime(new Date(startsAt), new Date(endsAt), club.timeZone);
    if (days.at(-1)?.day !== day) days.push({ day, sessions: [] });
    days.at(-1)!.sessions.push({ id, title, time: `${unbroken(start)} – ${unbroken(end)}`, left });
  }
  return { website, days };
}

type Days = Route.ComponentProps['loaderData']['days'];

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const club = matches.find(match => match?.id === 'root')?.loaderData as { name: string } | undefined;
  return [{ title: club?.name }, { name: 'description', content: loaderData?.website.description }];
};

function Schedule({ days }: { days: Days }) {
  const { words } = useClub();
  if (days.length === 0) return <p>No {words.session.many} are scheduled right now.</p>;
  return (
    <div className={classes.days}>
      {days.map(({ day, sessions }) => (
        <div key={day}>
          <h3>{day}</h3>
          <ul className={classes.sessions}>
            {sessions.map(session => (
              <li key={session.id}>
                <Link to={`/sessions/${session.id}`}>
                  <strong>{session.title}</strong>
                  <span>{session.time}</span>
                  {session.left > 0 ? (
                    <span className={classes.quiet}>
                      {session.left} {session.left === 1 ? 'spot' : 'spots'} left
                    </span>
                  ) : (
                    <span className={classes.full}>Waitlist only</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PlaceCard({ place }: { place: Place }) {
  return (
    <div className={classes.card}>
      <h3>{place.name}</h3>
      <p>{place.address}</p>
      <p className={classes.links}>
        <a href={`https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: place.address })}`}>
          Get directions
        </a>
        {place.phone && <a href={`tel:${place.phone.replace(/[^+\d]/g, '')}`}>{unbroken(place.phone)}</a>}
      </p>
    </div>
  );
}

function SectionBody({ section, days }: { section: Exclude<Section, { kind: 'cover' }>; days: Days }) {
  switch (section.kind) {
    case 'text':
      return section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>);
    case 'cards':
      return (
        <div className={classes.grid}>
          {section.cards.map(card => (
            <div key={card.title} className={classes.card}>
              <h3>{card.title}</h3>
              <p>{card.text}</p>
            </div>
          ))}
        </div>
      );
    case 'photos':
      return (
        <div className={classes.photos}>
          {section.photos.map(photo => (
            <Photo
              key={typeof photo.src === 'string' ? photo.src : photo.src.img.src}
              photo={photo}
              sizes="(min-width: 48em) 33vw, 100vw"
            />
          ))}
        </div>
      );
    case 'schedule':
      return (
        <>
          {section.text && <p>{section.text}</p>}
          <Schedule days={days} />
          <Button component={Link} to="/schedule" size="md" mt="xl">
            See the full schedule
          </Button>
        </>
      );
    case 'prices':
      return (
        <div className={classes.grid}>
          {section.prices.map(({ name, price, text }) => (
            <div key={name} className={classes.card}>
              <h3>{name}</h3>
              <p className={classes.price}>{price}</p>
              <p>{text}</p>
            </div>
          ))}
        </div>
      );
    case 'places':
      return (
        <>
          <div className={classes.grid}>
            {section.places.map(place => (
              <PlaceCard key={place.name} place={place} />
            ))}
          </div>
          {section.email && (
            <p className={classes.links}>
              <a href={`mailto:${section.email}`}>{section.email}</a>
            </p>
          )}
        </>
      );
  }
}

function PageSection({ section, days }: { section: Section; days: Days }) {
  const { words } = useClub();
  if (section.kind === 'cover') {
    return (
      <section className={classes.cover}>
        {/* A phone crops the sides, so this is a little less sharp there than it could be, for a much smaller file. */}
        <Photo photo={section.image} sizes="100vw" first />
        <div className={classes.inner}>
          <h1>{section.title}</h1>
          <p>{section.text}</p>
          <Button component={Link} to="/schedule" size="lg">
            Find a {words.session.one}
          </Button>
        </div>
      </section>
    );
  }
  const image = section.kind === 'text' ? section.image : undefined;
  return (
    <section id={section.id} className={classes.section} aria-labelledby={`${section.id}-title`}>
      <div className={image ? `${classes.inner} ${classes.beside}` : classes.inner}>
        <div>
          <h2 id={`${section.id}-title`}>{section.title}</h2>
          <SectionBody section={section} days={days} />
        </div>
        {image && <Photo photo={image} sizes="(min-width: 48em) 33rem, 100vw" />}
      </div>
    </section>
  );
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { website, days } = loaderData;
  const { name } = useClub();
  const linked = website.sections.filter(section => section.kind !== 'cover');
  return (
    <div className={classes.page}>
      <header className={classes.header}>
        <div className={classes.inner}>
          <strong>
            <ClubName height={64} />
          </strong>
          <nav aria-label="On this page">
            {linked.map(section => (
              <a key={section.id} href={`#${section.id}`}>
                {section.title}
              </a>
            ))}
          </nav>
          <Button component={Link} to="/schedule" variant="default">
            Sign in
          </Button>
        </div>
      </header>
      <main>
        {website.sections.map(section => (
          <PageSection key={section.kind === 'cover' ? 'cover' : section.id} section={section} days={days} />
        ))}
      </main>
      <footer className={classes.footer}>
        <div className={classes.inner}>
          <span>{name}</span>
          <a href="https://libreclub.tomsawyerlabs.com/">Runs on LibreClub</a>
        </div>
      </footer>
    </div>
  );
}
