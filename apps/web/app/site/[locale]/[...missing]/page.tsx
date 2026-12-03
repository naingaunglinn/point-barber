import { notFound } from 'next/navigation';

// An address under `/<locale>/` that no page owns (`/en/prices`) is the site's own 404 page — with the header and the
// footer, in the visitor's language — and not the bare global page.
export default function MissingPage(): never {
  notFound();
}
