import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { currentUser } from "@/lib/auth";

const BANDS = ["orchestration", "research", "ux", "direction", "design", "build", "quality"];

export default async function AuthLayout({ children }: { children: ReactNode }) {
  if (await currentUser()) redirect("/");
  return (
    <main className="grid min-h-dvh md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex flex-col bg-sheet px-6 py-8 sm:px-12">
        <p className="text-lg font-[720] [font-stretch:125%]">PRISMIQ</p>
        <div className="my-auto w-full max-w-sm py-10">{children}</div>
      </div>
      {/* One brief in, seven disciplines out: the product, drawn once. */}
      <div aria-hidden className="relative hidden overflow-hidden md:block">
        <svg viewBox="0 0 600 800" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
          <path d="M0 402 L252 402 L252 398 L0 398Z" fill="var(--color-sheet)" />
          {BANDS.map((d, i) => (
            <path key={d} d={`M250 ${386 + i * 4} L600 ${120 + i * 80} L600 ${200 + i * 80} L250 ${390 + i * 4}Z`} fill={`var(--color-${d})`} />
          ))}
          <path d="M250 300 L282 500 L218 500Z" fill="var(--color-sheet)" />
        </svg>
      </div>
    </main>
  );
}
