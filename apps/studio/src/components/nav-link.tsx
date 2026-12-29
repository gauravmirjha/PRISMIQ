"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function NavLink({ href, exact, children }: { href: string; exact?: boolean; children: ReactNode }) {
  const path = usePathname();
  const active = exact ? path === href : path.startsWith(href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className="inline-flex min-h-11 items-center whitespace-nowrap border-b-2 border-transparent text-graphite hover:text-ink aria-[current]:border-ink aria-[current]:font-[600] aria-[current]:text-ink"
    >
      {children}
    </Link>
  );
}
