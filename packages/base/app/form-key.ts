import { useState } from 'react';

/** A key that changes after each successful add, which clears the form. A failed add keeps what was typed. */
export function useFormKey(added: string | number | undefined) {
  const [key, setKey] = useState(added);
  if (added !== undefined && added !== key) setKey(added);
  return key;
}
