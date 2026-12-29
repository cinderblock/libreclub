/** Which build is live, so a page that's been open for a while can tell that it's out of date. See stay-current.ts. */
export function loader() {
  return Response.json({ version: import.meta.env.BUILD_ID }, { headers: { 'cache-control': 'no-store' } });
}
