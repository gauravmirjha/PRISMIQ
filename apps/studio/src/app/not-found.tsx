import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-4 p-6">
      <h1>This page is not here</h1>
      <p>It may have been deleted, or it belongs to a workspace you are not in.</p>
      <Link href="/" className="button">Go to projects</Link>
    </main>
  );
}
