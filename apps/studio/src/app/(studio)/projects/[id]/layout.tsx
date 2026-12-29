import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NavLink } from "@/components/nav-link";
import { getProject, query } from "@/lib/data";

type Props = { params: Promise<{ id: string }>; children: ReactNode };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: (await query((tx) => getProject(tx, id))).name };
}

export default async function ProjectLayout({ params, children }: Props) {
  const { id } = await params;
  const project = await query((tx) => getProject(tx, id));
  return (
    <>
      <h1>{project.name}</h1>
      <nav aria-label="Project" className="mb-8 mt-3 flex gap-6 border-b border-line">
        <NavLink href={`/projects/${id}`} exact>Brief</NavLink>
        <NavLink href={`/projects/${id}/research`}>Research</NavLink>
      </nav>
      {children}
    </>
  );
}
