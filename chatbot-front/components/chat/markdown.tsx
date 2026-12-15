"use client";

import { isValidElement, memo, type ReactElement } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./code-block";

const components: Components = {
  pre({ children }) {
    // react-markdown renders fenced code as <pre><code class="language-x">.
    const child = Array.isArray(children) ? children[0] : children;
    if (isValidElement(child)) {
      const { className, children: code } = (child as ReactElement<{ className?: string; children?: unknown }>).props;
      const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1] ?? "";
      return <CodeBlock code={String(code ?? "").replace(/\n$/, "")} lang={lang} />;
    }
    return <pre>{children}</pre>;
  },
  a({ children, href }) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  table({ children }) {
    return (
      <div className="scroll-area overflow-x-auto">
        <table>{children}</table>
      </div>
    );
  },
};

export const Markdown = memo(function Markdown({ content }: { content: string }) {
  return (
    <div className="prose-chat">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {content}
      </ReactMarkdown>
    </div>
  );
});
