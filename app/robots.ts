import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { siteUrl } from "./site.ts";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection(); // Read SITE_URL when asked, not once when the site is built.
  return { rules: { userAgent: "*", allow: "/" }, sitemap: new URL("/sitemap.xml", siteUrl).href };
}
