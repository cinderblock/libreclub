import { Button } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Place, Section, Website } from '../server/site';
import { ClubName } from './club-name';
import classes from './home-page.module.css';
import { Photo } from './photo';
import { useClub } from './root';
import type { Day } from './routes/upcoming';
import { unbroken } from './words';

/** Always fetched, because the rest of the page can be as old as the last deploy. */
function useUpcoming() {
  const [days, setDays] = useState<Day[] | 'failed'>();
  useEffect(() => {
    const leaving = new AbortController();
    fetch('/upcoming', { signal: leaving.signal })
      .then(async response => {
        if (!response.ok) throw new Error(`The schedule answered ${response.status}`);
        setDays((await response.json()) as Day[]);
      })
      .catch((error: unknown) => {
        if (leaving.signal.aborted) return;
        console.error(error);
        setDays('failed');
      });
    return () => leaving.abort();
  }, []);
  return days;
}

/** Takes up about as much room as the real thing, so the page doesn't jump. */
const placeholder = (
  <div className={classes.days} aria-hidden>
    {[0, 1, 2].map(day => (
      <div key={day} className={classes.loading}>
        <h3>&nbsp;</h3>
        <ul className={classes.sessions}>
          {[0, 1, 2].map(session => (
            <li key={session}>
              <div>
                <strong>&nbsp;</strong>
                <span>&nbsp;</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    ))}
  </div>
);

function FetchedDays() {
  return <Days days={useUpcoming()} />;
}

function Days({ days }: { days: ReturnType<typeof useUpcoming> }) {
  const { words } = useClub();
  if (!days) return placeholder;
  if (days === 'failed') return <p>The upcoming {words.session.many} couldn’t load. See the full schedule below.</p>;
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

function SectionBody({ section, days }: { section: Exclude<Section, { kind: 'cover' }>; days?: Day[] }) {
  switch (section.kind) {
    case 'text':
      return section.paragraphs.map((paragraph, i) => <p key={i}>{paragraph}</p>);
    case 'cards':
      return (
        <div className={classes.grid}>
          {section.cards.map((card, i) => (
            <div key={i} className={classes.card}>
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
          {days ? <Days days={days} /> : <FetchedDays />}
          <Button component={Link} to="/schedule" size="md" mt="xl">
            See the full schedule
          </Button>
        </>
      );
    case 'prices':
      return (
        <div className={classes.grid}>
          {section.prices.map(({ name, price, text }, i) => (
            <div key={i} className={classes.card}>
              <h3>{name}</h3>
              <p className={classes.price}>{price}</p>
              {text && <p>{text}</p>}
            </div>
          ))}
        </div>
      );
    case 'places':
      return (
        <>
          <div className={classes.grid}>
            {section.places.map((place, i) => (
              <PlaceCard key={i} place={place} />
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

function PageSection({ section, days }: { section: Section; days?: Day[] }) {
  const { words } = useClub();
  if (section.kind === 'cover') {
    return (
      <section className={section.image ? classes.cover : `${classes.cover} ${classes.plain}`}>
        {/* A phone crops the sides, so this is a little less sharp there than it could be, for a much smaller file. */}
        {section.image && <Photo photo={section.image} sizes="100vw" first />}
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

/** `days` are the coming sessions, for the editor's preview. Visitors fetch theirs. */
export function HomePage({ website, days }: { website: Website; days?: Day[] }) {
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
