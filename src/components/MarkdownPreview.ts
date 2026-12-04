import { createElement } from "react";
import Markdown from "react-markdown";

export function MarkdownPreview({ text }: { text: string }) {
  return createElement(Markdown, { skipHtml: true, disallowedElements: ["img"] }, text);
}
