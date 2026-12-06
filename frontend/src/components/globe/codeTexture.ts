import * as THREE from "three";

const KEYWORDS = /^(def|class|return|import|from|if|elif|else|for|in|not|and|or|try|except|raise|with|as|self|None|True|False|async|await|lambda|yield|public|private|final|static|void|new|const|let|function|export|interface|type)$/;

type Tok = { text: string; color: string; italic?: boolean };

/** Syntax colours taken from the approved Command Center reference. */
const C = { base: "#f7f0e3", kw: "#d98cff", str: "#ffc98a", fn: "#ffd36b", cls: "#62b8ff", num: "#9fe0a8", com: "#b39a7c", op: "#f7f0e3", dot: "#7fd0ff" };

/** Tiny tokenizer for syntax colouring; decoration only, never used for analysis. */
function tokenize(line: string): Tok[] {
  if (/^\s*(#|\/\/)/.test(line)) return [{ text: line, color: C.com, italic: true }];
  const out: Tok[] = [];
  const rx = /("[^"]*"|'[^']*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Z][A-Za-z0-9_]*\b)|(\b[a-z_][a-zA-Z0-9_]*(?=\())|([=+\-*/<>!:]+)|(\s+)|([A-Za-z_][A-Za-z0-9_]*)|(.)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(line))) {
    const [t, str, num, cls, fn, op] = m;
    if (str) out.push({ text: t, color: C.str });
    else if (num) out.push({ text: t, color: C.num });
    else if (KEYWORDS.test(t)) out.push({ text: t, color: C.kw, italic: true });
    else if (cls) out.push({ text: t, color: C.cls });
    else if (fn) out.push({ text: t, color: C.fn });
    else if (op) out.push({ text: t, color: C.op });
    else out.push({ text: t, color: C.base });
  }
  return out;
}

/** Pick the densest real code from each snippet: start at its first class or function. */
function pickLines(snippets: Array<{ file: string; code: string }>, max: number): string[] {
  const out: string[] = [];
  for (const s of snippets) {
    const lines = s.code.split("\n").map((l) => l.replace(/\t/g, "    ").replace(/\s+$/, ""));
    let start = lines.findIndex((l) => /^\s*(class|def|async def|public|export|function)\b/.test(l));
    if (start < 0) start = 0;
    const take = lines.slice(start).filter((l, i, a) => !(l === "" && a[i - 1] === "")).slice(0, 10);
    if (out.length) out.push("");
    out.push(...take);
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}

/** Longitude where the first code column starts, so that column sits on the front of the globe. */
export const CODE_START_LON = -38;
const COLUMNS = 5;
export const SHEET_LAT = 116;

/**
 * Real source code for the full way round the globe. The canvas uses the same pixels-per-degree
 * on both axes so glyphs keep their shape once wrapped onto the sphere.
 */
export function makeCodeTexture(snippets: Array<{ file: string; code: string }>): THREE.CanvasTexture {
  const ppd = 16;
  const w = 360 * ppd, h = SHEET_LAT * ppd;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const fontPx = 36;
  const lineH = 68;
  const sources = snippets.length ? snippets : [{ file: "", code: "# connect a repository to see its source here" }];
  ctx.textBaseline = "top";
  ctx.shadowColor = "rgba(255, 176, 70, 0.55)";
  ctx.shadowBlur = 10;
  // Five even columns, two files each, so every side of the globe has code on it.
  const colW = w / COLUMNS, maxChars = Math.floor((colW - 36) / (fontPx * 0.6));
  for (let c = 0; c < COLUMNS; c++) {
    const at = c * 2 + Math.floor((c * 2) / sources.length);
    const lines = pickLines([sources[at % sources.length], sources[(at + 1) % sources.length]], 21);
    let y = (h - lines.length * lineH) / 2;
    for (const line of lines) {
      let x = c * colW + 12;
      for (const tok of tokenize(line.slice(0, maxChars))) {
        ctx.font = `${tok.italic ? "italic " : ""}${fontPx}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = tok.color;
        ctx.fillText(tok.text, x, y);
        x += ctx.measureText(tok.text).width;
      }
      y += lineH;
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
