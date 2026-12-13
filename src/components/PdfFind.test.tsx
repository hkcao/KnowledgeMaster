import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PDFPageProxy } from "pdfjs-dist";
import PdfFind from "./PdfFind";

afterEach(cleanup);

function page(...lines: string[]) {
  return { getTextContent: vi.fn(async () => ({
    items: lines.map((str) => ({ str, hasEOL: true }))
  })) } as unknown as PDFPageProxy;
}

it("finds unmounted pages, cycles through occurrences and reuses page text", async () => {
  const pages = Array.from({ length: 40 }, () => page("other"));
  pages[39] = page("xx Cache cache", "KV-", "Cache，。");
  const select = vi.fn();
  render(<PdfFind pages={pages} onSelect={select} />);
  fireEvent.keyDown(window, { key: "f", ctrlKey: true });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "cache" } });
  await waitFor(() => expect(select).toHaveBeenLastCalledWith({ page: 39, start: 3, end: 8 }));
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(select).toHaveBeenLastCalledWith({ page: 39, start: 17, end: 22 });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(select).toHaveBeenLastCalledWith({ page: 39, start: 3, end: 8 });
  fireEvent.change(input, { target: { value: "ＫＶ cache" } });
  await screen.findByText("无匹配");
  fireEvent.click(screen.getByRole("checkbox"));
  await waitFor(() => expect(select).toHaveBeenLastCalledWith({ page: 39, start: 14, end: 22 }));
  expect(pages[39].getTextContent).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(input, { key: "Escape" });
  expect(select).toHaveBeenLastCalledWith(null);
});

it("continues after an unreadable page and ignores a superseded query", async () => {
  const slow = page();
  let resolve!: (value: Awaited<ReturnType<PDFPageProxy["getTextContent"]>>) => void;
  const pending = new Promise<Awaited<ReturnType<PDFPageProxy["getTextContent"]>>>((done) => { resolve = done; });
  vi.mocked(slow.getTextContent).mockReturnValue(pending);
  const bad = page();
  vi.mocked(bad.getTextContent).mockRejectedValue(new Error("broken page"));
  const select = vi.fn();
  render(<PdfFind pages={[slow, bad, page("new")]} onSelect={select} />);
  fireEvent.keyDown(window, { key: "f", metaKey: true });
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "old" } });
  await waitFor(() => expect(slow.getTextContent).toHaveBeenCalled());
  fireEvent.change(input, { target: { value: "new" } });
  resolve(await page("old").getTextContent());
  await waitFor(() => expect(select).toHaveBeenLastCalledWith({ page: 2, start: 0, end: 3 }));
  expect(select).not.toHaveBeenCalledWith(expect.objectContaining({ page: 0 }));
  expect(screen.getByText(/1 页读取失败/)).toBeVisible();
});
