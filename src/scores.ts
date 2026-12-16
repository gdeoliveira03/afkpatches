// Scores yes/no patch guesses against the labels.

type Guess = { isPatch: boolean; guessedPatch: boolean };

type Scores = {
  posts: number;
  patches: number;
  /** Real patches it found. */
  found: number;
  /** News it wrongly called a patch. */
  falseAlarms: number;
  /** found / patches. The target is at least 0.95. */
  recall: number;
  /** How often it's right when it says "patch". */
  precision: number;
};

export function score(guesses: Guess[]): Scores {
  const patches = guesses.filter((guess) => guess.isPatch).length;
  const found = guesses.filter((guess) => guess.isPatch && guess.guessedPatch).length;
  const falseAlarms = guesses.filter((guess) => !guess.isPatch && guess.guessedPatch).length;
  return {
    posts: guesses.length,
    patches,
    found,
    falseAlarms,
    recall: patches === 0 ? 0 : found / patches,
    precision: found + falseAlarms === 0 ? 0 : found / (found + falseAlarms),
  };
}

export const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
