"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="band">
      <h1>The brief didn&apos;t load</h1>
      <p>We couldn&apos;t read the patch data. Your game and date are still in the address, so you can try again.</p>
      <button type="button" onClick={reset}>Try again</button>
    </section>
  );
}
