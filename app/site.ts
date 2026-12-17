// Where the site is online. Search engines need full addresses, not just paths. Vercel sets its
// own variable; anyone else hosting this sets SITE_URL.

const onVercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const siteUrl = process.env.SITE_URL || (onVercel ? `https://${onVercel}` : "http://localhost:3000");
