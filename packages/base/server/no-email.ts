/** Stands in for an email address staff don't know. Nobody can own one that ends in `.invalid`. See `visitors.ts`. */
export const NO_EMAIL = '@visitor.invalid';

export const realEmail = (email: string) => (email.endsWith(NO_EMAIL) ? null : email);

/** The same as `realEmail`, as a condition. `email` is SQL. */
export const isRealEmail = (email: string) => `${email} NOT LIKE '%${NO_EMAIL}'`;
