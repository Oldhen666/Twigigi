const cache = new Map<string, string>();
export async function translateZh(texts: string[]): Promise<string[]> {
  const out = new Array(texts.length).fill("");
  const need: { i: number; text: string }[] = [];
  texts.forEach((t, i) => {
    if (cache.has(t)) out[i] = cache.get(t)!;
    else need.push({ i, text: t });
  });
  for (let s = 0; s < need.length; s += 8) {
    const batch = need.slice(s, s + 8);
    try {
      const res = await fetch("https://edge.microsoft.com/translate/translatetext?from=en&to=zh-Hans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(batch.map((b) => b.text.slice(0, 4000))),
        cache: "no-store",
      });
      const json = (await res.json()) as { translations: { text: string }[] }[];
      batch.forEach((b, j) => {
        const zh = json[j]?.translations?.[0]?.text ?? b.text;
        cache.set(b.text, zh);
        out[b.i] = zh;
      });
    } catch {
      await new Promise((r) => setTimeout(r, 1200));
      try {
        const res = await fetch("https://edge.microsoft.com/translate/translatetext?from=en&to=zh-Hans", {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify(batch.map((b) => b.text.slice(0, 4000))), cache: "no-store",
        });
        const json = (await res.json()) as { translations: { text: string }[] }[];
        batch.forEach((b, j) => { const zh = json[j]?.translations?.[0]?.text ?? b.text; cache.set(b.text, zh); out[b.i] = zh; });
      } catch { batch.forEach((b) => (out[b.i] = b.text)); }
    }
  }
  return out;
}
export async function translateLongZh(text: string): Promise<string> {
  const chunks: string[] = [];
  for (let i = 0; i < text.length && i < 16000; i += 3500) chunks.push(text.slice(i, i + 3500));
  return (await translateZh(chunks)).join("\n");
}
