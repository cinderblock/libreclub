import type { Picture } from '../server/site';

/** `sizes` is how wide the photo is shown, so the browser can pick the smallest file that looks sharp. */
export function Photo({ photo: { src, alt }, sizes, first }: { photo: Picture; sizes: string; first?: boolean }) {
  const loading = first ? ({ fetchPriority: 'high' } as const) : ({ loading: 'lazy' } as const);
  if (typeof src === 'string') return <img src={src} alt={alt} {...loading} />;
  return (
    <picture>
      {Object.entries(src.sources).map(([format, files]) => (
        <source key={format} type={`image/${format}`} srcSet={files} sizes={sizes} />
      ))}
      <img src={src.img.src} width={src.img.w} height={src.img.h} alt={alt} {...loading} />
    </picture>
  );
}
