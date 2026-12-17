import { shortDate } from "../../dates.ts";

type Props = { title: string; url: string; postedAt: Date; quote: string };

/** The official post behind a claim, and the exact words in it. */
export function Source({ title, url, postedAt, quote }: Props) {
  return (
    <>
      <p className="source">
        <a href={url}>{title}</a>, {shortDate(postedAt)}
      </p>
      <details>
        <summary>Original words</summary>
        <blockquote>{quote}</blockquote>
      </details>
    </>
  );
}
