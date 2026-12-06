/** Lightweight syntax-coloured code block for previews and diffs (Monaco is used for full inspection). */
const KW = /\b(def|class|return|import|from|if|else|elif|for|in|not|and|or|raise|try|except|with|as|self|None|True|False|const|let|function|export)\b/g;

function colour(line: string) {
  const parts: Array<{ t: string; c: string }> = [];
  const rx = /("[^"]*"|'[^']*')|(#.*$)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_]\w*\b)|(\s+)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(line))) {
    const [t, s, com, num, word] = m;
    let c = "#d9cbb8";
    if (s) c = "#f5d394";
    else if (com) c = "#7a6a58";
    else if (num) c = "#9fd8a6";
    else if (word && KW.test(word)) c = "#ffb52e";
    else if (word && /^[A-Z]/.test(word)) c = "#e9b8ff";
    KW.lastIndex = 0;
    parts.push({ t, c });
  }
  return parts;
}

export function CodeLines({ code, diff = false, startLine = 1, maxLines, className = "" }: { code: string; diff?: boolean; startLine?: number; maxLines?: number; className?: string }) {
  const lines = code.split("\n").slice(0, maxLines);
  return (
    <pre className={`code-mono overflow-auto rounded-xl border border-line/80 bg-[#120c07] p-3 text-[12.5px] leading-[1.6] ${className}`}>
      {lines.map((l, i) => {
        const add = diff && l.startsWith("+") && !l.startsWith("+++");
        const del = diff && l.startsWith("-") && !l.startsWith("---");
        const hunk = diff && (l.startsWith("@@") || l.startsWith("+++") || l.startsWith("---"));
        return (
          <div key={i} className={`flex ${add ? "bg-ok/10" : del ? "bg-bad/10" : ""}`}>
            <span className="w-8 shrink-0 select-none pr-3 text-right text-[#5d4c3a]">{diff ? "" : startLine + i}</span>
            <code className="whitespace-pre">
              {hunk ? <span className="text-amber-deep">{l}</span> : diff ? <span className={add ? "text-ok" : del ? "text-bad" : "text-mute"}>{l}</span> : colour(l).map((p, j) => <span key={j} style={{ color: p.c }}>{p.t}</span>)}
            </code>
          </div>
        );
      })}
    </pre>
  );
}
