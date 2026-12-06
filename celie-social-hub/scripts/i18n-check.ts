/**
 * Translation checker for the React app.
 *
 *   npx tsx scripts/i18n-check.ts                     # missing Vietnamese keys in all of src/
 *   npx tsx scripts/i18n-check.ts --leftovers <paths> # also list text that is not wrapped in t()
 *   npx tsx scripts/i18n-check.ts --json              # machine-readable output
 *
 * Keys are the literal first arguments of t(), tx() and the two text arguments of tn() and
 * pluralize(). A key built from a template literal with ${...} is reported as dynamic: use
 * placeholders instead (t("Hello {name}", { name })). The leftover finder is a heuristic over the
 * TypeScript syntax tree: JSX text, user-facing props (label, title, placeholder...) and other
 * sentence-like string literals that are not inside a translation call.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { VI } from "../src/i18n/vi";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");

export interface Location {
  file: string;
  line: number;
}
export interface Leftover extends Location {
  text: string;
}

const KEY_CALLS = new Set(["t", "tx"]);
const TWO_KEY_CALLS: Record<string, [number, number]> = { tn: [1, 2], pluralize: [1, 2] };
/** Calls whose string arguments are never shown as interface text. */
const IGNORED_CALLS = new Set([
  "t", "tx", "tn", "tServer", "pluralize", "humanize", "fieldLabel", "translateServerMessage",
  "cn", "clsx", "cva", "twMerge", "require", "lazy",
  "apiGet", "apiPost", "apiPatch", "apiPut", "apiDelete", "apiList", "apiSend", "apiUpload", "downloadCsv", "mediaFileUrl",
  "setParam", "setParams", "get", "has", "set", "delete", "getItem", "setItem", "removeItem", "startsWith", "endsWith", "includes",
  "split", "replace", "join", "padStart", "toLocaleUpperCase", "toLocaleLowerCase", "querySelector", "addEventListener",
  "removeEventListener", "invalidateQueries", "isApiError", "navigate", "useNavigate", "statusTone", "Number", "String", "Date",
  "toLocaleString", "toLocaleDateString", "DateTimeFormat", "NumberFormat", "createElement", "encodeURIComponent", "matchMedia",
]);
const IGNORED_MEMBER_OBJECTS = new Set(["console", "JSON", "Object", "Math", "document", "window", "localStorage", "URL", "Intl"]);
/** JSX attributes that never hold interface text. */
const IGNORED_ATTRS = new Set([
  "className", "key", "to", "href", "id", "htmlFor", "name", "type", "variant", "size", "tone", "side", "align", "mode", "value",
  "role", "autoComplete", "inputMode", "accept", "lang", "dir", "src", "rel", "target", "method", "form", "pattern", "step", "min",
  "max", "dateTime", "sortKey", "status", "width", "height", "dataKey", "stackId", "fill", "stroke", "strokeWidth", "strokeDasharray",
  "layout", "orientation", "defaultValue", "path", "permission", "icon", "cx", "cy", "x", "y", "dx", "dy", "radius", "interval",
  "textAnchor", "dominantBaseline", "fontSize", "fontWeight", "points", "d", "viewBox", "xmlns", "transform", "offset",
  "activeDot", "dot", "unit", "yAxisId", "xAxisId", "domain", "scale", "tickFormatter", "tick", "position", "content", "style",
  "aria-hidden", "aria-current", "aria-sort", "aria-controls", "aria-describedby", "aria-labelledby", "aria-expanded",
  "aria-checked", "aria-pressed", "aria-invalid", "aria-live", "data-state", "data-testid", "enterKeyHint", "spellCheck", "wrap",
  "capture", "loading", "decoding", "referrerPolicy", "sandbox", "allow", "matchPrefix", "queryKey", "shape", "barSize", "color",
]);
/** Object properties that never hold interface text. */
const IGNORED_PROPS = new Set([
  ...IGNORED_ATTRS, "headerClassName", "queryKey", "sort", "order", "format", "category", "param", "field", "column", "code",
  "action", "entity", "entity_type", "channel", "platform", "source", "kind", "route", "link_path", "mime", "accept", "tz",
  "timeZone", "locale", "currency", "notation", "month", "day", "year", "hour", "minute", "weekday", "style", "hourCycle",
  "display", "compactDisplay", "unitDisplay", "maximumFractionDigits", "minimumFractionDigits", "method", "credentials",
  "Content-Type", "Accept", "X-Celie-Client", "cacheKey", "group", "prefix", "suffix", "value",
]);
/** Props whose string value is interface text even when it is a single lowercase word. */
const TEXT_PROPS = new Set([
  "label", "title", "description", "placeholder", "emptyLabel", "hint", "header", "empty", "confirmLabel", "message", "caption",
  "tooltip", "subtitle", "eyebrow", "legend", "noun", "help", "aria-label", "alt", "searchPlaceholder", "actionLabel", "text",
  "heading", "period", "tip", "detail", "note", "summary", "lede", "helper", "error", "success", "fallback", "cta",
]);
/** Words that read the same in Vietnamese (brands, acronyms). */
const SAME_WORDS = new Set([
  "celie", "meta", "instagram", "facebook", "tiktok", "zalo", "threads", "youtube", "google", "maps", "messenger", "vnd", "csv",
  "oauth", "api", "ai", "r2", "ig", "fb", "dm", "vip", "momo", "zalopay", "oa", "graph", "claude", "anthropic", "cloudflare",
  "url", "id", "sms", "email", "pdf", "jpeg", "png", "webp", "gif", "mp4", "mov", "utc", "ok", "studio", "hub", "social",
  "the", "first", "girls", "nail", "reel", "story", "hashtag", "caption", "creator", "creators", "webhook", "cron", "insights",
  "gmt", "ict", "vn", "hcmc", "x", "kb", "mb", "gb", "n", "tr", "k", "m", "h", "d", "mo",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "i18n" && dir === SRC) continue;
      walk(p, out);
    } else if (/\.(tsx?|jsx?)$/.test(name) && !name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

function sourceOf(file: string): ts.SourceFile {
  return ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function calleeName(expr: ts.LeftHandSideExpression): string | null {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  return null;
}

function literalText(node: ts.Node): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function loc(sf: ts.SourceFile, node: ts.Node): Location {
  return { file: relative(ROOT, sf.fileName), line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 };
}

/** Every translation key used in the given files, plus keys that are built dynamically. */
export function collectKeys(files: string[] = walk(SRC)): { keys: Map<string, Location[]>; dynamic: Leftover[] } {
  const keys = new Map<string, Location[]>();
  const dynamic: Leftover[] = [];
  const add = (sf: ts.SourceFile, arg: ts.Expression | undefined) => {
    if (!arg) return;
    const text = literalText(arg);
    if (text !== null) {
      const list = keys.get(text) ?? [];
      list.push(loc(sf, arg));
      keys.set(text, list);
    } else if (ts.isTemplateExpression(arg)) {
      dynamic.push({ ...loc(sf, arg), text: arg.getText(sf) });
    }
  };
  for (const file of files) {
    const sf = sourceOf(file);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = calleeName(node.expression);
        if (name && KEY_CALLS.has(name) && ts.isIdentifier(node.expression)) add(sf, node.arguments[0]);
        if (name && TWO_KEY_CALLS[name] && ts.isIdentifier(node.expression)) {
          const [a, b] = TWO_KEY_CALLS[name];
          add(sf, node.arguments[a]);
          if (node.arguments[b]) add(sf, node.arguments[b]);
          else if (name === "pluralize" && node.arguments[a] && literalText(node.arguments[a]) !== null) {
            const one = literalText(node.arguments[a])!;
            const list = keys.get(`${one}s`) ?? [];
            list.push(loc(sf, node.arguments[a]));
            keys.set(`${one}s`, list);
          }
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return { keys, dynamic };
}

/** Keys used in code that have no Vietnamese entry. */
export function missingKeys(files?: string[], dict: Record<string, string> = VI): Leftover[] {
  const { keys } = collectKeys(files);
  const out: Leftover[] = [];
  for (const [key, locations] of keys) if (!(key in dict)) out.push({ ...locations[0], text: key });
  return out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

function isClassList(s: string): boolean {
  const tokens = s.trim().split(/\s+/).map((tok) => tok.replace(/^!/, ""));
  return tokens.every((tok) => /[-:[\]/]/.test(tok) || /^(flex|grid|hidden|block|inline|truncate|italic|uppercase|relative|absolute|fixed|sticky|border|rounded|shadow|underline|grow|shrink|num|display|eyebrow|sr-only|group|peer|container|contents|capitalize|lowercase|ordinal|transition|invisible|visible|static|isolate)$/.test(tok));
}

function sameInVietnamese(s: string): boolean {
  const words = s.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.length > 0 && words.every((w) => SAME_WORDS.has(w) || /^\d+$/.test(w));
}

/** True when a string literal reads like interface text rather than a token, path or class list. */
export function looksLikeText(raw: string, textProp = false): boolean {
  const s = raw.trim();
  if (!/[A-Za-z]{2,}/.test(s) || s.length <= 2) return false;
  if (/^(\/|https?:|mailto:|tel:|#|@|\.|data:|image\/|video\/|application\/|text\/)/.test(s)) return false;
  if (/^[a-z0-9_.:/*-]+$/.test(s) && !textProp) return false; // ids, enum values, permission strings, paths
  if (/^[a-z0-9_.:/*-]+$/.test(s) && /[_.:/]/.test(s)) return false;
  if (/^[A-Z0-9_]+$/.test(s)) return false; // CONSTANTS, HTTP verbs
  if (/^[A-Z][a-z]+[A-Z][A-Za-z]*$/.test(s)) return false; // PascalCase identifiers (ArrowUp, DialogContent)
  if (isClassList(s)) return false;
  if (sameInVietnamese(s)) return false;
  if (/^\{[\w.]+\}$/.test(s)) return false;
  if (!textProp && !/\s/.test(s) && !/^[A-Z]/.test(s)) return false; // single lowercase word outside a text prop
  return true;
}

function propName(node: ts.Node): string | null {
  if (ts.isJsxAttribute(node)) return node.name.getText();
  if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
    const n = node.name;
    return ts.isIdentifier(n) || ts.isStringLiteral(n) ? n.text : null;
  }
  if (ts.isParameter(node) && ts.isIdentifier(node.name)) return node.name.text;
  if (ts.isBindingElement(node)) return node.propertyName && ts.isIdentifier(node.propertyName) ? node.propertyName.text : ts.isIdentifier(node.name) ? node.name.text : null;
  return null;
}

/** Decides whether a string literal sits in a place where it cannot be interface text. */
function ignoredContext(node: ts.Node): { ignore: boolean; textProp: boolean } {
  let child: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;
  while (parent) {
    if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent) || ts.isLiteralTypeNode(parent) || ts.isTypeReferenceNode(parent)) return { ignore: true, textProp: false };
    if (ts.isCaseClause(parent) || ts.isElementAccessExpression(parent)) return { ignore: true, textProp: false };
    if (ts.isBinaryExpression(parent)) {
      const op = parent.operatorToken.kind;
      if ([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.InKeyword, ts.SyntaxKind.InstanceOfKeyword].includes(op)) {
        return { ignore: true, textProp: false };
      }
    }
    if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
      const name = parent.expression && calleeName(parent.expression as ts.LeftHandSideExpression);
      if (name && IGNORED_CALLS.has(name)) return { ignore: true, textProp: false };
      if (ts.isPropertyAccessExpression(parent.expression) && ts.isIdentifier(parent.expression.expression) && IGNORED_MEMBER_OBJECTS.has(parent.expression.expression.text)) {
        return { ignore: true, textProp: false };
      }
      if (ts.isNewExpression(parent) && name && /^(RegExp|Map|Set|URLSearchParams|Intl)$/.test(name)) return { ignore: true, textProp: false };
      return { ignore: false, textProp: false };
    }
    if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) && parent.name === child) return { ignore: true, textProp: false };
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(parent.left) && parent.left.name.text === "displayName") {
      return { ignore: true, textProp: false };
    }
    const name = propName(parent);
    if (name !== null && (ts.isJsxAttribute(parent) || ts.isPropertyAssignment(parent) || ts.isParameter(parent) || ts.isBindingElement(parent))) {
      if (TEXT_PROPS.has(name)) return { ignore: false, textProp: true };
      if (IGNORED_ATTRS.has(name) || IGNORED_PROPS.has(name) || name.startsWith("data-")) return { ignore: true, textProp: false };
      return { ignore: false, textProp: false };
    }
    if (ts.isVariableDeclaration(parent) || ts.isReturnStatement(parent) || ts.isJsxExpression(parent) || ts.isBlock(parent) || ts.isSourceFile(parent)) {
      return { ignore: false, textProp: false };
    }
    child = parent;
    parent = parent.parent;
  }
  return { ignore: false, textProp: false };
}

/** Interface text in the given files that is not passed through a translation helper. */
export function findLeftovers(files: string[] = walk(SRC)): Leftover[] {
  const out: Leftover[] = [];
  for (const file of files) {
    const sf = sourceOf(file);
    const lines = sf.text.split("\n");
    const visit = (node: ts.Node) => {
      const lineNo = () => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
      const allowed = () => {
        const l = lineNo();
        return /i18n-ignore/.test(lines[l] ?? "") || /i18n-ignore/.test(lines[l - 1] ?? "");
      };
      if (ts.isJsxText(node)) {
        const text = node.text.replace(/\s+/g, " ").trim();
        if (/[A-Za-z]{2,}/.test(text) && !sameInVietnamese(text) && !allowed()) out.push({ ...loc(sf, node), text });
      } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const ctx = ignoredContext(node);
        if (!ctx.ignore && looksLikeText(node.text, ctx.textProp) && !allowed()) out.push({ ...loc(sf, node), text: node.text });
      } else if (ts.isTemplateExpression(node)) {
        const ctx = ignoredContext(node);
        const parts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" ");
        if (!ctx.ignore && /[A-Za-z]{3,}\s+[A-Za-z]{2,}/.test(parts) && !isClassList(parts.replace(/\s+/g, " ")) && !allowed()) {
          out.push({ ...loc(sf, node), text: node.getText(sf) });
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

/** Placeholders ({name}) must be identical in the key and its translation. */
export function placeholderMismatches(dict: Record<string, string>): string[] {
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(",");
  return Object.entries(dict)
    .filter(([k, v]) => vars(k) !== vars(v))
    .map(([k, v]) => `${JSON.stringify(k)} -> ${JSON.stringify(v)}`);
}

function main() {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const leftovers = args.includes("--leftovers");
  const paths = args.filter((a) => !a.startsWith("--")).map((p) => resolve(process.cwd(), p));
  const files = paths.length ? paths.flatMap((p) => (statSync(p).isDirectory() ? walk(p) : [p])) : walk(SRC);
  const missing = missingKeys(files);
  const { dynamic } = collectKeys(files);
  const left = leftovers ? findLeftovers(files) : [];
  const mismatched = placeholderMismatches(VI);
  if (json) {
    console.log(JSON.stringify({ missing, dynamic, leftovers: left, placeholderMismatches: mismatched }, null, 2));
  } else {
    const show = (title: string, list: Leftover[]) => {
      console.log(`\n${title}: ${list.length}`);
      for (const m of list) console.log(`  ${m.file}:${m.line}  ${JSON.stringify(m.text)}`);
    };
    show("Missing Vietnamese keys", missing);
    show("Dynamic keys (use {placeholders})", dynamic);
    if (leftovers) show("Untranslated text (heuristic)", left);
    console.log(`\nPlaceholder mismatches: ${mismatched.length}`);
    for (const m of mismatched) console.log(`  ${m}`);
  }
  if (missing.length || dynamic.length || mismatched.length) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
