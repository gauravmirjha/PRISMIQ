import type { TaskView } from "@/lib/data";
import { TASK_LABEL } from "@/lib/labels";

const W = 212, H = 82, GAP_X = 52, GAP_Y = 16;

/** The run as a dependency graph: columns are order, colour is the department. */
export function TaskGraph({ tasks, label }: { tasks: TaskView[]; label: string }) {
  const byKey = new Map(tasks.map((t) => [t.key, t]));
  const ranks = new Map<string, number>();
  const rank = (t: TaskView): number => {
    const known = ranks.get(t.key);
    if (known !== undefined) return known;
    const r = t.depends_on.length ? 1 + Math.max(...t.depends_on.map((k) => rank(byKey.get(k)!))) : revisionRank(t);
    ranks.set(t.key, r);
    return r;
  };
  // A revision has no dependencies of its own; place it after the approval that asked for it.
  const revisionRank = (t: TaskView): number => {
    const n = Number(/-r(\d+)$/.exec(t.key)?.[1] ?? 0);
    if (!n) return 0;
    const base = t.key.replace(/-r\d+$/, "");
    const before = byKey.get(n === 1 ? base : `${base}-r${n - 1}`);
    return before ? rank(before) + 2 : 0;
  };
  const columns: TaskView[][] = [];
  for (const t of tasks) (columns[rank(t)] ??= []).push(t);
  const place = new Map<string, { x: number; y: number }>();
  columns.forEach((col, c) => col.forEach((t, r) => place.set(t.key, { x: c * (W + GAP_X), y: r * (H + GAP_Y) })));
  const width = columns.length * (W + GAP_X) - GAP_X;
  const height = Math.max(...columns.map((c) => c.length)) * (H + GAP_Y) - GAP_Y;
  return (
    <div className="-mx-5 overflow-x-auto px-5 sm:-mx-8 sm:px-8" tabIndex={0} role="region" aria-label={label}>
      <ol className="relative" style={{ width, height }}>
        <svg aria-hidden width={width} height={height} className="absolute inset-0">
          {tasks.flatMap((t) => t.depends_on.map((k) => {
            const a = place.get(k)!, b = place.get(t.key)!;
            const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x, b.y + H / 2];
            return <path key={`${k}-${t.key}`} d={`M${x1} ${y1} C${x1 + GAP_X / 2} ${y1} ${x2 - GAP_X / 2} ${y2} ${x2} ${y2}`}
              fill="none" strokeWidth={2} stroke={byKey.get(k)!.status === "succeeded" ? `var(--color-${byKey.get(k)!.department ?? "ink"})` : "var(--color-line)"} />;
          }))}
        </svg>
        {tasks.map((t) => {
          const hue = `var(--color-${t.department ?? "ink"})`;
          const idle = ["queued", "cancelled"].includes(t.status);
          const { x, y } = place.get(t.key)!;
          return (
            <li key={t.id} className="sheet absolute overflow-hidden py-2.5 pl-4 pr-3" style={{ left: x, top: y, width: W, height: H }}>
              <span aria-hidden className={`absolute inset-y-0 left-0 w-1.5 ${t.status === "running" ? "working" : ""}`}
                style={{ background: idle ? "var(--color-line)" : ["failed", "blocked"].includes(t.status) ? "var(--color-alert)" : hue }} />
              <p className={`line-clamp-2 leading-snug font-[600] ${idle ? "text-graphite" : ""}`}>{t.title}</p>
              <p className={`text-[13px] ${["failed", "blocked"].includes(t.status) ? "text-alert" : "text-graphite"}`}>{TASK_LABEL[t.status]}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
