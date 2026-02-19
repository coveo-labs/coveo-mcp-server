import DOMPurify from "dompurify";
import { marked } from "marked";

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderSanitizedPlainText(markdown: string): string {
  return DOMPurify.sanitize(`<pre>${escapeHtml(markdown)}</pre>`);
}

export function renderSanitizedMarkdown(markdown: string): string {
  if (!markdown.trim()) {
    return "";
  }

  try {
    const parsedMarkdown = marked.parse(markdown, { async: false }) as string;
    return DOMPurify.sanitize(parsedMarkdown);
  } catch {
    return renderSanitizedPlainText(markdown);
  }
}
