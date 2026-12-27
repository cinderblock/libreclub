/**
 * How full something was, from 0 to 1, or a bit more if spots were taken away after people booked. In its own file,
 * because the browser needs it, and none of what the rest of the insights bring along.
 */
export const fill = ({ booked, spots }: { booked: number; spots: number }) => (spots ? booked / spots : 0);
