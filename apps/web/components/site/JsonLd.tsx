import { safeJsonForScript } from '../../lib/site/json-ld';

// One `<script type="application/ld+json">` (FE-SEO-03 · design D10). The content is the output of
// `safeJsonForScript()`: valid JSON with every character that could end the element written as an escape.
export function JsonLd({ data }: Readonly<{ data: unknown }>) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonForScript(data) }}
    />
  );
}
