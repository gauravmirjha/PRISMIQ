import type { Concept, FontName } from "@prismiq/schemas";
import type { CSSProperties } from "react";
import "./specimen.css";

const stack = (font: FontName) => `"${font} Variable", ${["Fraunces", "Newsreader", "Literata", "Playfair Display"].includes(font) ? "Georgia, serif" : "system-ui, sans-serif"}`;
const SHADOW = { none: "none", soft: "0 18px 40px -20px rgb(0 0 0 / .4)", hard: "6px 6px 0 var(--s-ink)" };

/** The opening of the site as this direction would set it. Pictures are described, not faked. */
export function Specimen({ concept: c }: { concept: Concept }) {
  const { color, type, space, shape } = c.tokens;
  // Five steps up the scale, held to a size that still fits a headline on a laptop.
  const headline = Math.min(124, Math.max(52, type.baseSize * type.ratio ** 5));
  const style = {
    "--canvas": color.canvas, "--s-surface": color.surface, "--s-ink": color.ink, "--s-soft": color.inkSoft, "--s-line": color.line,
    "--s-accent": color.accent, "--s-accent-ink": color.accentInk, "--display": stack(type.display), "--text": stack(type.text),
    "--weight": type.displayWeight, "--tracking": `${type.displayTracking}em`, "--leading": type.displayLeading, "--base": `${type.baseSize}px`,
    "--ratio": type.ratio, "--h": `${headline}px`, "--h-fluid": `${headline / 11}cqw`, "--unit": `${space.unit}px`, "--section": `${space.section}px`,
    "--radius": `${shape.radius}px`, "--border": `${shape.border}px`, "--shadow": SHADOW[shape.shadow],
  } as CSSProperties;
  const { headline: words, support, action, items } = c.opening;
  const head = (size?: "full" | "mid") => <p className="sp-h" data-size={size}>{words}</p>;
  const act = <span className="sp-act">{action}</span>;
  const pic = <div className="sp-pic"><span>Picture: {c.imagery}</span></div>;
  const list = (
    <dl className="sp-items sp-cols">{items.map((i) => <div key={i.title}><dt>{i.title}</dt><dd className="sp-soft">{i.detail}</dd></div>)}</dl>
  );
  const body = {
    statement: <div className="sp-open">{head("full")}<div className="sp-foot"><p className="sp-p">{support}</p>{act}</div>{list}</div>,
    split: <div className="sp-open"><div className="sp-open sp-split" style={{ padding: 0 }}><div className="sp-stack">{head("mid")}<p className="sp-p">{support}</p>{act}</div>{pic}</div>{list}</div>,
    poster: <><div className="sp-open sp-poster">{head()}<div className="sp-foot"><p className="sp-p">{support}</p>{act}</div></div><div className="sp-open">{list}</div></>,
    editorial: <div className="sp-open sp-editorial">{head()}<div className="sp-stack" style={{ alignContent: "end" }}><p>{support}</p>{act}</div>{pic}<dl className="sp-items">{items.map((i) => <div key={i.title}><dt>{i.title}</dt><dd className="sp-soft">{i.detail}</dd></div>)}</dl></div>,
    index: <div className="sp-open sp-index"><div className="sp-stack" style={{ alignContent: "start" }}>{head("mid")}<p className="sp-p">{support}</p>{act}</div><dl>{items.map((i) => <div key={i.title} className="sp-row"><dt className="sp-h" style={{ fontSize: "calc(var(--base) * var(--ratio) * var(--ratio))" }}>{i.title}</dt><dd className="sp-soft">{i.detail}</dd></div>)}</dl></div>,
    stage: <div className="sp-open sp-stage">{head("mid")}<p className="sp-p">{support}</p><div className="sp-around"><dl className="sp-items">{items.slice(0, 2).map((i) => <div key={i.title}><dt>{i.title}</dt><dd className="sp-soft">{i.detail}</dd></div>)}</dl>{pic}<dl className="sp-items">{items.slice(2, 4).map((i) => <div key={i.title}><dt>{i.title}</dt><dd className="sp-soft">{i.detail}</dd></div>)}</dl></div>{act}</div>,
  }[c.composition];
  return <div className="specimen" style={style} role="img" aria-label={`Preview of ${c.name}: ${words}. ${support}`}>{body}</div>;
}
