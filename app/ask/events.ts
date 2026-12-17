// What /ask sends back while it works: one JSON object per line. Any number of "progress" lines,
// then either "answer" or "problem".

export type AskEvent =
  | { type: "progress"; text: string }
  /** `left` is how many free questions the visitor still has today, or null if they used their own key. */
  | { type: "answer"; answer: ShownAnswer; left: number | null }
  /** `needsKey` means the visitor's own API key would fix it. */
  | { type: "problem"; text: string; needsKey?: boolean };

export type ShownAnswer = {
  covered: boolean;
  claims: { text: string; sources: ShownSource[] }[];
  note: string;
};
/** `postedAt` is an ISO date, because JSON has no dates. */
export type ShownSource = { title: string; url: string; postedAt: string; quote: string };

export const MAX_QUESTION = 300;
