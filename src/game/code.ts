// Helpers for showing source code: fetching a world's files, naming the
// language of a file, and cutting highlighted HTML into lines. Framework-free.

/** highlight.js language names by file extension; anything else is shown plain. */
const LANGUAGES: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  rb: "ruby",
  go: "go",
  rs: "rust",
  java: "java",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  ps1: "powershell",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  toml: "ini",
  ini: "ini",
  md: "markdown",
  mdx: "markdown",
  html: "xml",
  xml: "xml",
  svg: "xml",
  css: "css",
  scss: "scss",
  less: "less",
  sql: "sql",
  graphql: "graphql",
  lua: "lua",
  r: "r",
  tf: "ini",
  tfvars: "ini",
  hcl: "ini",
};

const FILE_NAMES: Array<[RegExp, string]> = [
  [/^dockerfile/i, "dockerfile"],
  [/^makefile$/i, "makefile"],
];

/** The highlight.js language for a file path, or null to show it as plain text. */
export function languageOf(filePath: string): string | null {
  const name = filePath.slice(filePath.lastIndexOf("/") + 1);
  for (const [pattern, language] of FILE_NAMES) if (pattern.test(name)) return language;
  const dot = name.lastIndexOf(".");
  return dot < 0 ? null : (LANGUAGES[name.slice(dot + 1).toLowerCase()] ?? null);
}

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Cuts highlighted HTML (text with nested <span> tags) into one piece per line.
 * A span still open at a line break (a comment or string over several lines)
 * is closed at the end of the line and reopened on the next, so every line is
 * valid HTML on its own.
 */
export function splitHighlighted(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let line = "";
  const tag = /<span[^>]*>|<\/span>|\n/g;
  let last = 0;
  for (let match = tag.exec(html); match; match = tag.exec(html)) {
    line += html.slice(last, match.index);
    last = match.index + match[0].length;
    if (match[0] === "\n") {
      lines.push(line + "</span>".repeat(open.length));
      line = open.join("");
    } else if (match[0] === "</span>") {
      open.pop();
      line += match[0];
    } else {
      open.push(match[0]);
      line += match[0];
    }
  }
  lines.push(line + html.slice(last) + "</span>".repeat(open.length));
  return lines;
}

export type SourceText = { ok: true; text: string } | { ok: false; error: string };

const sources = new Map<string, Promise<SourceText>>();

/** A source file of a world, fetched once per session. */
export function fetchSource(world: string, filePath: string): Promise<SourceText> {
  const key = `${world}\u0000${filePath}`;
  let pending = sources.get(key);
  if (!pending) {
    pending = fetch(`/api/worlds/${encodeURIComponent(world)}/source?path=${encodeURIComponent(filePath)}`)
      .then(async (response): Promise<SourceText> => {
        if (response.ok) return { ok: true, text: await response.text() };
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        return { ok: false, error: body?.error ?? "The file could not be read" };
      })
      .catch((): SourceText => ({ ok: false, error: "Could not reach the dev server" }));
    sources.set(key, pending);
    // A failure is not remembered: the file may be there next time.
    void pending.then((result) => {
      if (!result.ok) sources.delete(key);
    });
  }
  return pending;
}

/** Highlights a file, loading the highlighter the first time it is needed. */
export async function highlightLines(text: string, filePath: string): Promise<string[]> {
  const language = languageOf(filePath);
  if (language) {
    try {
      const { default: hljs } = await import("highlight.js/lib/common");
      if (hljs.getLanguage(language)) {
        return splitHighlighted(hljs.highlight(text, { language, ignoreIllegals: true }).value);
      }
    } catch {
      /* the highlighter failed to load: plain text still reads */
    }
  }
  return escapeHtml(text).split("\n");
}
