export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Keeps a person's name on one line. */
export const unbroken = (name: string) => name.replaceAll(' ', '\u00a0');
