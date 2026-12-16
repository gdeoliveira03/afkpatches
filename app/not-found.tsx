import Link from "next/link";

export default function NotFound() {
  return (
    <section className="band">
      <h1>We don&apos;t have that page</h1>
      <p>The game may not be covered yet. <Link href="/">See the games we have</Link>.</p>
    </section>
  );
}
