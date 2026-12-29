// Runs inside the inspected page. Plain JavaScript so no build step can rewrite it.
(() => {
  const clean = (s, max) => (s || "").replace(/\s+/g, " ").trim().slice(0, max);
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0;
  };
  const unique = (list, max) => [...new Set(list.filter(Boolean))].slice(0, max);
  const share = (map, max) => {
    const total = [...map.values()].reduce((a, b) => a + b, 0) || 1;
    return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, max)
      .map(([k, v]) => [k, Math.round((v / total) * 1000) / 1000]);
  };
  const add = (map, key, n) => map.set(key, (map.get(key) || 0) + n);

  // Next.js renames fonts, as in "__Inter_Tight_19a459"; report the real name.
  const fontName = (f) => f.split(",")[0].replace(/["']/g, "").trim()
    .replace(/^__(.+)_[0-9a-f]{6}$/, (_, name) => name.replace(/_/g, " "));

  const all = [...document.querySelectorAll("body *")].slice(0, 8000).filter(visible);
  const fonts = new Map(), textColors = new Map(), backgrounds = new Map(), sizes = new Map();
  for (const el of all) {
    const s = getComputedStyle(el);
    let own = 0;
    for (const n of el.childNodes) if (n.nodeType === 3) own += n.textContent.trim().length;
    if (own) {
      add(fonts, fontName(s.fontFamily), own);
      add(textColors, s.color, own);
      add(sizes, Math.round(parseFloat(s.fontSize)), own);
    }
    if (s.backgroundColor !== "rgba(0, 0, 0, 0)") {
      const r = el.getBoundingClientRect();
      add(backgrounds, s.backgroundColor, Math.round(r.width * r.height));
    }
  }

  const heading = (el) => clean(el.querySelector("h1,h2,h3,h4")?.innerText, 160);
  const main = document.querySelector("main") || document.body;
  let blocks = [...main.querySelectorAll("section, article")].filter((el) => !el.parentElement.closest("section, article"));
  if (blocks.length < 2) blocks = [...main.children];
  const images = [...document.images];
  const text = clean(main.innerText, 4000);

  return {
    title: clean(document.title, 300),
    description: clean(document.querySelector('meta[name="description"]')?.content, 500),
    language: clean(document.documentElement.lang, 20),
    headings: all.filter((el) => /^H[1-4]$/.test(el.tagName)).slice(0, 60)
      .map((el) => ({ level: Number(el.tagName[1]), text: clean(el.innerText, 200) })).filter((h) => h.text),
    navigation: unique([...document.querySelectorAll("nav a, header a")].map((a) => clean(a.innerText, 60)), 30),
    sections: blocks.filter(visible).slice(0, 40).map((el) => ({
      tag: el.tagName.toLowerCase(), heading: heading(el), height: Math.round(el.getBoundingClientRect().height),
      images: el.querySelectorAll("img, picture, svg, video").length, links: el.querySelectorAll("a, button").length,
    })),
    actions: unique([...document.querySelectorAll('button, a[class*="btn" i], a[class*="button" i], [role="button"]')]
      .filter(visible).map((el) => clean(el.innerText, 60)), 30),
    fonts: share(fonts, 6).map(([family, s]) => ({ family, share: s })),
    typeScale: [...sizes.keys()].sort((a, b) => b - a).slice(0, 14),
    colors: {
      text: share(textColors, 8).map(([value, s]) => ({ value, share: s })),
      background: share(backgrounds, 8).map(([value, s]) => ({ value, share: s })),
    },
    media: {
      images: images.length, imagesMissingAlt: images.filter((i) => !i.hasAttribute("alt")).length,
      videos: document.querySelectorAll("video").length, canvases: document.querySelectorAll("canvas").length,
    },
    runningAnimations: document.getAnimations().length,
    pageHeight: document.documentElement.scrollHeight,
    textSample: text,
  };
})()
