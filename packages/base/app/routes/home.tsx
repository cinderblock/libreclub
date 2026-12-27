import { redirect } from 'react-router';
import { appContext } from '../../server/context';
import { HomePage } from '../home-page';
import type { Route } from './+types/home';

/** Can run when the site is built, with no database, so it only reads what's fixed in the code. */
export function loader({ context }: Route.LoaderArgs) {
  const { website } = context.get(appContext);
  if (!website) throw redirect('/schedule');
  return { website };
}

export const meta: Route.MetaFunction = ({ loaderData, matches }) => {
  const club = matches.find(match => match?.id === 'root')?.loaderData as { name: string } | undefined;
  return [{ title: club?.name }, { name: 'description', content: loaderData?.website.description }];
};

export default function Home({ loaderData }: Route.ComponentProps) {
  return <HomePage website={loaderData.website} />;
}
