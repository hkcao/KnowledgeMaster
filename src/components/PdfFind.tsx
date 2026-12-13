import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { PDFPageProxy } from "pdfjs-dist";

export interface PdfHit {
  page: number;
  start: number;
  end: number;
}

// Offsets refer to the concatenated text layer, which has no characters for <br>.
function normalize(parts: string[], fuzzy: boolean) {
  let text = "";
  let offset = 0;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const part of parts) {
    for (const char of part) {
      const start = offset;
      offset += char.length;
      const value = char.normalize("NFKC").toLowerCase();
      if (fuzzy && /[\s\p{P}\u00ad\u200b]/u.test(value)) continue;
      const token = /\s/u.test(value) ? " " : value;
      if (token === " " && text.endsWith(" ")) continue;
      text += token;
      for (let i = 0; i < token.length; i++) {
        starts.push(start);
        ends.push(offset);
      }
    }
    if (!fuzzy && !text.endsWith(" ")) {
      text += " ";
      starts.push(offset);
      ends.push(offset);
    }
  }
  return { text, starts, ends };
}

async function readLines(page: PDFPageProxy) {
  const content = await page.getTextContent({ includeMarkedContent: true, disableNormalization: true });
  const lines = [""];
  for (const item of content.items) {
    if (!("str" in item)) continue;
    lines[lines.length - 1] += item.str;
    if (item.hasEOL) lines.push("");
  }
  return lines;
}

export default function PdfFind({ pages, onSelect }: {
  pages: PDFPageProxy[];
  onSelect: (hit: PdfHit | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [fuzzy, setFuzzy] = useState(false);
  const [hits, setHits] = useState<PdfHit[]>([]);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const cache = useMemo(() => new Map<number, Promise<string[]>>(), [pages]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      event.preventDefault();
      setOpen(true);
      input.current?.select();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);

  useEffect(() => {
    onSelect(hits[index] ?? null);
  }, [hits, index, onSelect]);

  useEffect(() => {
    setHits([]);
    setIndex(0);
    setStatus("");
    if (!open || !query.trim()) return;
    const needle = normalize([query], fuzzy).text.trim();
    if (!needle) return setStatus("请输入有效字符");
    setStatus("查找中…");
    let cancelled = false;
    async function search() {
      const found: PdfHit[] = [];
      let failures = 0;
      let hasText = false;
      for (let page = 0; page < pages.length; page++) {
        if (!cache.has(page)) cache.set(page, readLines(pages[page]));
        const lines = await cache.get(page)!.catch(() => null);
        if (cancelled) return;
        if (!lines) {
          cache.delete(page);
          failures++;
          continue;
        }
        const { text, starts, ends } = normalize(lines, fuzzy);
        hasText ||= !!lines.join("").trim();
        for (let pos = text.indexOf(needle); pos !== -1; pos = text.indexOf(needle, pos + needle.length)) {
          found.push({ page, start: starts[pos], end: ends[pos + needle.length - 1] });
        }
        if (page % 25 === 24) {
          setStatus(`查找中 ${page + 1}/${pages.length}`);
          await new Promise((done) => setTimeout(done, 0));
          if (cancelled) return;
        }
      }
      setHits(found);
      const message = found.length ? "" : hasText || failures ? "无匹配" : "无可检索文字";
      setStatus(failures ? `${message} ${failures} 页读取失败` : message);
    }
    if (!pages.length) return;
    const timer = window.setTimeout(search, 160);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, pages, cache, query, fuzzy]);

  function move(step: number) {
    if (hits.length) setIndex((current) => (current + step + hits.length) % hits.length);
  }

  return <>
    <button className="icon-button" title="查找 PDF 全文 (⌘/Ctrl+F)" onClick={() => setOpen(!open)}><Search size={15} /></button>
    {open && <div className="pdf-find" role="search" onKeyDown={(event) => {
      if (event.key === "Escape") setOpen(false);
      if (event.key === "Enter" && event.target === input.current && !event.nativeEvent.isComposing) move(event.shiftKey ? -1 : 1);
    }}>
      <input autoFocus ref={input} value={query} aria-label="查找 PDF 全文" placeholder="查找 PDF 全文" onChange={(event) => setQuery(event.target.value)} />
      <label title="忽略空格、换行、连字符和标点"><input type="checkbox" checked={fuzzy} onChange={(event) => setFuzzy(event.target.checked)} />模糊</label>
      <button className="icon-button" disabled={!hits.length} title="上一处 (Shift+Enter)" onClick={() => move(-1)}><ChevronUp size={15} /></button>
      <button className="icon-button" disabled={!hits.length} title="下一处 (Enter)" onClick={() => move(1)}><ChevronDown size={15} /></button>
      <button className="icon-button" title="关闭查找 (Esc)" onClick={() => setOpen(false)}><X size={15} /></button>
      <span role="status">{hits[index] && `${index + 1}/${hits.length} · 第 ${hits[index].page + 1} 页`}{status}</span>
    </div>}
  </>;
}
