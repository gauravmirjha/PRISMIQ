/** RFC 9309: the group for our agent, else "*"; longest rule wins, allow on ties. */
export function robotsAllows(robots: string, agent: string, path: string): boolean {
  const groups: { agents: string[]; rules: { allow: boolean; path: string }[] }[] = [];
  let readingAgents = false;
  for (const raw of robots.split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const at = line.indexOf(":");
    if (at < 1) continue;
    const field = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (field === "user-agent") {
      if (!readingAgents) groups.push({ agents: [], rules: [] });
      groups.at(-1)!.agents.push(value.toLowerCase());
      readingAgents = true;
    } else if (field === "allow" || field === "disallow") {
      readingAgents = false;
      if (value) groups.at(-1)?.rules.push({ allow: field === "allow", path: value });
    }
  }
  const own = groups.filter((g) => g.agents.includes(agent.toLowerCase()));
  const rules = (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
  let best = { allow: true, length: -1 };
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    if (rule.path.length > best.length || (rule.path.length === best.length && rule.allow)) {
      best = { allow: rule.allow, length: rule.path.length };
    }
  }
  return best.allow;
}

/** "*" matches anything and a final "$" anchors the end. Linear: no regex backtracking. */
function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0]!)) return false;
  let at = parts[0]!.length;
  const middle = parts.slice(1);
  const last = anchored ? middle.pop() : undefined;
  for (const part of middle) {
    const found = path.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  if (!anchored) return true;
  return last === undefined ? at === path.length : path.length - last.length >= at && path.endsWith(last);
}
