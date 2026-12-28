import { notFound } from "next/navigation";

// Catch-all for URLs that match no route. Throwing here (rather than letting
// Next fall through to its global 404) renders [locale]/not-found.tsx inside
// the locale layout, so the page is localized, themed and has a proper <html lang>.
export default function UnknownRoute(): never {
  notFound();
}
