import { useClub } from './root';

export const imageUrl = (key: string) => (key.startsWith('/') ? key : `/images/${key}`);

/** A picture that works on a phone's home screen: solid, square, and never missing. */
export const appIconUrl = (key: string | null) => (key ? imageUrl(key) : '/app-icon.png');

/** The club's logo, or its name if it has none. The white plate keeps dark logos visible in dark mode. */
export function ClubName({ height }: { height: number }) {
  const { name, logo } = useClub();
  return logo ? <Logo src={imageUrl(logo)} name={name} height={height} /> : name;
}

export function Logo({ src, name, height }: { src: string; name: string; height: number }) {
  return (
    <img
      src={src}
      alt={name}
      style={{
        display: 'block',
        maxHeight: height,
        maxWidth: '100%',
        alignSelf: 'flex-start',
        objectFit: 'contain',
        padding: 4,
        borderRadius: 'var(--mantine-radius-sm)',
        background: '#fff',
      }}
    />
  );
}
