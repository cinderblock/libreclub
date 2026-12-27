/** Pictures that vite-imagetools makes from the settings in an import's address. */
declare module '*&as=picture' {
  const picture: import('./server/site').Sizes;
  export default picture;
}

declare module '*&format=webp' {
  const src: string;
  export default src;
}
