import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import Link from "next/link";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import { siteUrl } from "./site.ts";

const font = Schibsted_Grotesk({ subsets: ["latin"], variable: "--font" });

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "AFKPatches: game patch notes since you last played", template: "%s | AFKPatches" },
  description: "Pick a game and the day you last played. See the biggest changes since, each linked to its official post.",
  verification: { google: process.env.GOOGLE_SITE_VERIFICATION },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={font.variable}>
      <body>
        <header className="top">
          <Link href="/" className="name">AFKPatches</Link>
        </header>
        <main>{children}</main>
        <footer>
          <p>
            AI (Claude) picks out the changes and answers questions from official Steam posts. It can get them wrong, so check the linked post.
            Patch notes belong to their publishers.
          </p>
          <p>
            Free and <a href="https://github.com/gdeoliveira03/afkpatches">open source</a>. Not affiliated with Valve or Steam.
            {" "}<Link href="/privacy">Privacy</Link>
          </p>
        </footer>
        <Analytics />
      </body>
    </html>
  );
}
