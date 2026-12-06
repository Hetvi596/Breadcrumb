"use client";
import Editor, { type Monaco } from "@monaco-editor/react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { CodeLines } from "./CodeLines";
import { Skeleton } from "./ui/kit";

function defineTheme(monaco: Monaco) {
  monaco.editor.defineTheme("breadcrumb", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "keyword", foreground: "ffb52e" }, { token: "string", foreground: "f5d394" }, { token: "number", foreground: "9fd8a6" },
      { token: "comment", foreground: "7a6a58", fontStyle: "italic" }, { token: "type", foreground: "e9b8ff" },
    ],
    colors: { "editor.background": "#120c07", "editor.lineHighlightBackground": "#24180f", "editorLineNumber.foreground": "#5d4c3a", "editor.selectionBackground": "#ffb52e33", "editorGutter.background": "#120c07" },
  });
}

/** Read-only source inspection. Monaco loads its runtime from the CDN; if that is unreachable the plain viewer is used. */
export function SourceViewer({ repoId, path, line, height = 420 }: { repoId: number; path: string; line?: number; height?: number }) {
  const q = useQuery({ queryKey: ["file", repoId, path], queryFn: () => api<string>(`/repos/${repoId}/file?path=${encodeURIComponent(path)}`) });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error || typeof q.data !== "string") return <p className="text-sm text-bad">This file is not available.</p>;
  const lang = path.endsWith(".py") ? "python" : path.match(/\.(ts|tsx)$/) ? "typescript" : path.match(/\.(js|jsx|mjs)$/) ? "javascript" : "plaintext";
  return (
    <div className="overflow-hidden rounded-xl border border-line" style={{ height }}>
      <Editor
        height={height}
        language={lang}
        value={q.data}
        theme="breadcrumb"
        beforeMount={defineTheme}
        loading={<CodeLines code={q.data} className="h-full rounded-none border-0" />}
        onMount={(editor) => { if (line) { editor.revealLineInCenter(line); editor.setSelection({ startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 200 }); } }}
        options={{ readOnly: true, minimap: { enabled: false }, fontFamily: "JetBrains Mono", fontSize: 13, scrollBeyondLastLine: false, renderLineHighlight: "line", domReadOnly: true }}
      />
    </div>
  );
}
