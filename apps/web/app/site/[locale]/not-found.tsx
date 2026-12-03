import { NotFoundView } from '../../../components/site/NotFoundView';

// The 404 page of the site tree (FE-SYS-01): shown inside the frame, in the page's language, for `notFound()` of a
// page and for any address under `/<locale>/…` no route has (the catch-all page below sends those here).
export default function SiteNotFound() {
  return <NotFoundView />;
}
