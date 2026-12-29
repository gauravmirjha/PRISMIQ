"use client";

import { useState } from "react";

/** A block of text with a button that copies all of it. */
export function CopyPrompt({ text }: { text: string }) {
  const [said, setSaid] = useState("");
  const copy = () => navigator.clipboard.writeText(text).then(() => setSaid("Copied"), () => setSaid("Your browser blocked copying. Select the text instead"));
  return (
    <div className="sheet">
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-3">
        <button type="button" className="button" onClick={copy}>Copy the prompt</button>
        <span role="status" className="text-graphite">{said}</span>
      </div>
      <pre tabIndex={0} aria-label="Prompt" className="whitespace-pre-wrap break-words px-5 py-5 font-sans text-[15px] leading-relaxed">{text}</pre>
    </div>
  );
}
