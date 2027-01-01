// Analyse statique d'un front React + TanStack Router/Query (pur : des
// fichiers en entrée, un FrontApp en sortie). Utilise le parseur du
// compilateur TypeScript ; rien n'est exécuté, aucun type n'est vérifié.
//
// Passe 1 : chaque fichier → ses symboles de premier niveau (composants,
// hooks, queryOptions, routes…) avec des références encore textuelles.
// Passe 2 : les noms sont résolus à travers les imports (alias @/, chemins
// relatifs, index, réexports) en id de symbole « module#Nom ».
import ts from "typescript";
import type {
  Effect,
  Endpoint,
  FrontApp,
  HookCall,
  HookCategory,
  KeyRef,
  ModuleImport,
  ModuleInfo,
  PropValueKind,
  Render,
  RouteInfo,
  StateVar,
  SymbolInfo,
  SymbolKind,
  TypeDecl,
} from "./contract";

export type SourceFile = { path: string; text: string };
export type Alias = { prefix: string; target: string };

export type AnalyzeInput = {
  root: string;
  srcDir: string;
  name: string;
  stack: Record<string, string>;
  /** Chemins relatifs à srcDir. */
  files: SourceFile[];
  /** Alias d'import ("@/" → "" = racine de src). */
  aliases: Alias[];
  readAt: number;
};

// ── Petites aides ─────────────────────────────────────────────────────────

const BUILTIN_HOOKS: Record<string, HookCategory> = {
  useState: "state",
  useReducer: "state",
  useEffect: "effect",
  useLayoutEffect: "effect",
  useInsertionEffect: "effect",
  useMemo: "memo",
  useCallback: "memo",
  useDeferredValue: "memo",
  useTransition: "memo",
  useRef: "ref",
  useImperativeHandle: "ref",
  useId: "ref",
  useContext: "context",
  use: "context",
  useSyncExternalStore: "context",
  useOptimistic: "state",
  useActionState: "state",
  useFormStatus: "state",
  useQuery: "query",
  useSuspenseQuery: "query",
  useQueries: "query",
  useSuspenseQueries: "query",
  useInfiniteQuery: "query",
  useSuspenseInfiniteQuery: "query",
  useIsFetching: "query",
  useMutation: "mutation",
  useIsMutating: "mutation",
  useMutationState: "mutation",
  useQueryClient: "client",
  useNavigate: "router",
  useSearch: "router",
  useParams: "router",
  useLocation: "router",
  useRouter: "router",
  useRouterState: "router",
  useMatch: "router",
  useMatches: "router",
  useMatchRoute: "router",
  useLoaderData: "router",
  useLoaderDeps: "router",
  useRouteContext: "router",
  useBlocker: "router",
  useCanGoBack: "router",
};

const HTTP_METHODS: Record<string, string> = {
  get: "GET",
  getwithmeta: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
  del: "DELETE",
  destroy: "DELETE",
  upload: "POST",
  postform: "POST",
};

const KEY_METHODS = new Set(["invalidateQueries", "refetchQueries", "removeQueries", "resetQueries", "cancelQueries"]);
const DATA_METHODS = new Set(["setQueryData", "setQueriesData"]);

const isPascal = (name: string) => /^[A-Z][A-Za-z0-9]*$/.test(name);
const isHookName = (name: string) => /^use[A-Z0-9]/.test(name) || name === "use";

function lineOf(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function squash(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/,\s*\]/g, "]").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function leadingDoc(sf: ts.SourceFile, node: ts.Node): string | null {
  const ranges = ts.getLeadingCommentRanges(sf.text, node.getFullStart()) ?? [];
  if (ranges.length === 0) return null;
  const text = ranges
    .map((range) => sf.text.slice(range.pos, range.end))
    .map((comment) =>
      comment
        .replace(/^\/\*\*?/, "")
        .replace(/\*\/$/, "")
        .split("\n")
        .map((line) => line.replace(/^\s*(\/\/+|\*)\s?/, "").trimEnd())
        .join("\n")
        .trim(),
    )
    .filter((comment) => comment && !comment.startsWith("eslint") && !comment.startsWith("@ts-"))
    .join("\n")
    .trim();
  return text || null;
}

function trailingComment(sf: ts.SourceFile, node: ts.Node): string | null {
  const ranges = ts.getTrailingCommentRanges(sf.text, node.getEnd() + (sf.text[node.getEnd()] === "," ? 1 : 0)) ?? [];
  const first = ranges[0];
  if (!first) return null;
  return sf.text.slice(first.pos, first.end).replace(/^\/\/\s?/, "").replace(/^\/\*|\*\/$/g, "").trim() || null;
}

/** Le texte d'une chaîne ou d'un template, les ${x} remplacés par :x. */
function pathText(node: ts.Expression): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateExpression(node)) {
    let text = node.head.text;
    for (const span of node.templateSpans) {
      text += `:${paramName(span.expression)}${span.literal.text}`;
    }
    return text;
  }
  return null;
}

function paramName(expression: ts.Expression): string {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (ts.isCallExpression(expression)) return paramName(expression.expression);
  if (ts.isElementAccessExpression(expression)) return paramName(expression.expression);
  return "param";
}

function normalizeEndpoint(path: string): string | null {
  let clean = path.split("?")[0] ?? path;
  // `${API_BASE}/v1/x` → :API_BASE/v1/x → /v1/x
  clean = clean.replace(/^:[A-Za-z_$][\w$]*(?=\/)/, "");
  if (/^https?:\/\/[^/]+/.test(clean)) return clean.replace(/\/+$/, "");
  if (!clean.startsWith("/")) return null;
  return clean.replace(/\/+$/, "") || "/";
}

function propertyOf(object: ts.ObjectLiteralExpression, name: string): ts.Expression | null {
  for (const property of object.properties) {
    if (ts.isPropertyAssignment(property) && propName(property.name) === name) return property.initializer;
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === name) return property.name;
    if (ts.isMethodDeclaration(property) && propName(property.name) === name) return property as unknown as ts.Expression;
  }
  return null;
}

function propName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) return name.text;
  return null;
}

function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

function calleeName(call: ts.CallExpression): string | null {
  const callee = unwrap(call.expression);
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return null;
}

/** Un nœud est-il une fonction (déclaration, flèche, expression) ? */
function isFunctionLike(node: ts.Node): node is ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression {
  return ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

/** memo(…), forwardRef(…), observer(…) : la fonction enveloppée. */
function unwrapComponentCall(expression: ts.Expression): ts.Expression {
  const inner = unwrap(expression);
  if (ts.isCallExpression(inner)) {
    const name = calleeName(inner);
    if (name && ["memo", "forwardRef", "observer", "lazy"].includes(name) && inner.arguments[0]) {
      return unwrapComponentCall(inner.arguments[0]);
    }
  }
  return inner;
}

function containsJsx(node: ts.Node): boolean {
  let found = false;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child) || ts.isJsxFragment(child)) {
      found = true;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function findCall(node: ts.Node, names: Set<string>): ts.CallExpression | null {
  let found: ts.CallExpression | null = null;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(child)) {
      const name = calleeName(child);
      if (name && names.has(name)) {
        found = child;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

/** Le texte en jetons, sans espaces ni commentaires : base de l'empreinte. */
function tokenText(node: ts.Node, sf: ts.SourceFile, selfName: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, sf.languageVariant, sf.text, undefined, node.getStart(sf), node.getEnd() - node.getStart(sf));
  const parts: string[] = [];
  let token = scanner.scan();
  while (token !== ts.SyntaxKind.EndOfFileToken) {
    const text = scanner.getTokenText();
    parts.push(text === selfName ? "$self" : text);
    token = scanner.scan();
  }
  return parts.join(" ");
}

// ── Passe 1 : un fichier ─────────────────────────────────────────────────

type RawImport = { local: string; from: string; imported: string };

type RawHook = HookCall & { argRefs: string[]; rawName: string };
type RawRender = Render & { rawName: string };

type RawSymbol = SymbolInfo & {
  rawHooks: RawHook[];
  rawRenders: RawRender[];
  rawCalls: string[];
  rawRefs: string[];
  rawPropsType: string | null;
  rawRoute: (RouteInfo & { componentName: string | null; pendingName: string | null; errorName: string | null; preloadRefs: string[] }) | null;
  rawKeyRefs: { ref: KeyRef; callee: string | null; keyFn: string | null; target: "query" | "invalidate" | "set" | "inline" }[];
  /** La constante ou la fonction renvoie un tableau (une fabrique de clé) : sa racine. */
  rawReturnsKey: { root: string | null; keyFn: string | null } | null;
};

type RawModule = {
  info: ModuleInfo;
  sf: ts.SourceFile;
  symbols: RawSymbol[];
  /** nom local → import */
  imports: Map<string, RawImport>;
  namespaces: Map<string, string>;
  /** nom exporté → nom local */
  exports: Map<string, string>;
  reexports: { from: string; imported: string; exported: string }[];
  starExports: string[];
  types: TypeDecl[];
};

function moduleArea(id: string): { area: string; feature: string | null } {
  const parts = id.split("/");
  if (parts[0] === "features" && parts.length > 2) return { area: `features/${parts[1]}`, feature: parts[1]! };
  if (parts.length === 1) return { area: ".", feature: null };
  if (parts[0] === "components" && parts[1] === "ui" && parts.length > 2) return { area: "components/ui", feature: null };
  return { area: parts[0]!, feature: null };
}

class ModuleResolver {
  private readonly ids: Set<string>;
  private readonly aliases: Alias[];
  constructor(ids: Set<string>, aliases: Alias[]) {
    this.ids = ids;
    this.aliases = aliases;
  }

  resolve(fromModule: string, specifier: string): string | null {
    let base: string | null = null;
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      const dir = fromModule.split("/").slice(0, -1);
      for (const part of specifier.split("/")) {
        if (part === ".") continue;
        if (part === "..") dir.pop();
        else dir.push(part);
      }
      base = dir.join("/");
    } else {
      for (const alias of this.aliases) {
        if (specifier.startsWith(alias.prefix)) {
          base = [alias.target, specifier.slice(alias.prefix.length)].filter(Boolean).join("/");
          break;
        }
      }
    }
    if (base === null) return null;
    base = base.replace(/\.(js|jsx|mjs)$/, "");
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
      if (this.ids.has(candidate)) return candidate;
    }
    return null;
  }
}

function parseModule(file: SourceFile, resolver: ModuleResolver): RawModule {
  const kind = file.path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(file.path, file.text, ts.ScriptTarget.Latest, true, kind);
  const { area, feature } = moduleArea(file.path);
  const info: ModuleInfo = {
    id: file.path,
    lines: file.text.split("\n").length,
    area,
    feature,
    imports: [],
    exports: [],
    symbols: [],
  };
  const mod: RawModule = {
    info,
    sf,
    symbols: [],
    imports: new Map(),
    namespaces: new Map(),
    exports: new Map(),
    reexports: [],
    starExports: [],
    types: [],
  };

  const localNames = new Map<string, ts.Node>();

  for (const statement of sf.statements) {
    // Imports
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const specifier = statement.moduleSpecifier.text;
      const resolved = resolver.resolve(file.path, specifier);
      const clause = statement.importClause;
      const names: string[] = [];
      if (clause?.name) {
        names.push("default");
        if (resolved) mod.imports.set(clause.name.text, { local: clause.name.text, from: resolved, imported: "default" });
        else mod.imports.set(clause.name.text, { local: clause.name.text, from: `pkg:${specifier}`, imported: "default" });
      }
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          const imported = element.propertyName?.text ?? element.name.text;
          names.push(imported);
          mod.imports.set(element.name.text, { local: element.name.text, from: resolved ?? `pkg:${specifier}`, imported });
        }
      } else if (bindings && ts.isNamespaceImport(bindings)) {
        names.push("*");
        if (resolved) mod.namespaces.set(bindings.name.text, resolved);
        else mod.imports.set(bindings.name.text, { local: bindings.name.text, from: `pkg:${specifier}`, imported: "*" });
      }
      const typeOnly = Boolean(clause?.isTypeOnly);
      info.imports.push({ from: resolved ?? specifier, internal: resolved !== null, names, typeOnly, line: lineOf(sf, statement.getStart(sf)) });
      continue;
    }
    // Réexports
    if (ts.isExportDeclaration(statement)) {
      const specifier = statement.moduleSpecifier && ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : null;
      const resolved = specifier ? resolver.resolve(file.path, specifier) : null;
      if (specifier) {
        info.imports.push({
          from: resolved ?? specifier,
          internal: resolved !== null,
          names: [],
          typeOnly: statement.isTypeOnly,
          line: lineOf(sf, statement.getStart(sf)),
        });
      }
      if (!statement.exportClause) {
        if (resolved) mod.starExports.push(resolved);
      } else if (ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          const local = element.propertyName?.text ?? element.name.text;
          if (resolved) mod.reexports.push({ from: resolved, imported: local, exported: element.name.text });
          else mod.exports.set(element.name.text, local);
        }
      }
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      const expression = unwrap(statement.expression);
      if (ts.isIdentifier(expression)) mod.exports.set("default", expression.text);
      continue;
    }

    const exported = Boolean(ts.getCombinedModifierFlags(statement as unknown as ts.Declaration) & ts.ModifierFlags.Export);
    const isDefault = Boolean(ts.getCombinedModifierFlags(statement as unknown as ts.Declaration) & ts.ModifierFlags.Default);

    // Types
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      const members: string[] = [];
      const literal = ts.isInterfaceDeclaration(statement) ? statement : ts.isTypeLiteralNode(statement.type) ? statement.type : null;
      if (literal) {
        for (const member of literal.members) {
          if (member.name) {
            const name = propName(member.name);
            if (name) members.push(name);
          }
        }
      }
      mod.types.push({ name: statement.name.text, module: file.path, line: lineOf(sf, statement.getStart(sf)), members, exported });
      if (exported) mod.exports.set(statement.name.text, statement.name.text);
      continue;
    }

    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? (isDefault ? "default" : null);
      if (!name) continue;
      localNames.set(name, statement);
      if (exported) mod.exports.set(isDefault ? "default" : name, name);
      mod.symbols.push(analyzeSymbol(sf, file.path, name, statement, statement, exported));
      continue;
    }

    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
        const name = declaration.name.text;
        localNames.set(name, declaration);
        if (exported) mod.exports.set(name, name);
        mod.symbols.push(analyzeSymbol(sf, file.path, name, statement, declaration, exported));
      }
    }
  }

  info.exports = [...mod.exports.keys(), ...mod.reexports.map((reexport) => reexport.exported)];
  info.symbols = mod.symbols.map((symbol) => symbol.id);
  return mod;
}

// ── Un symbole ───────────────────────────────────────────────────────────

function symbolKind(name: string, node: ts.Node): SymbolKind {
  const init = ts.isVariableDeclaration(node) && node.initializer ? unwrapComponentCall(node.initializer) : node;
  if (name === "Route" && findCall(node, new Set(["createFileRoute", "createRootRoute", "createRootRouteWithContext", "createRoute", "createLazyFileRoute"]))) {
    return "route";
  }
  if (isHookName(name)) return "hook";
  if ((findCall(node, new Set(["queryOptions", "infiniteQueryOptions"])) || findQueryObject(node)) && !containsJsx(node)) return "query";
  if (isPascal(name) && (isFunctionLike(init) || ts.isFunctionDeclaration(node)) && containsJsx(node)) return "component";
  if (isFunctionLike(init) || ts.isFunctionDeclaration(node)) return "function";
  return "const";
}

/** Un objet { queryKey, queryFn } qui n'est pas l'argument direct d'un hook (useQuery({...}) sur place). */
function isQueryObject(node: ts.Node): node is ts.ObjectLiteralExpression {
  if (!ts.isObjectLiteralExpression(node) || !propertyOf(node, "queryKey") || !propertyOf(node, "queryFn")) return false;
  let parent = node.parent;
  while (parent && (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent))) parent = parent.parent;
  if (parent && ts.isCallExpression(parent)) {
    const name = calleeName(parent);
    if (name && isHookName(name)) return false;
  }
  return true;
}

function findQueryObject(node: ts.Node): ts.ObjectLiteralExpression | null {
  let found: ts.ObjectLiteralExpression | null = null;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (isQueryObject(child)) {
      found = child;
      return;
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function firstFunction(node: ts.Node): ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | null {
  if (isFunctionLike(node)) return node;
  if (ts.isVariableDeclaration(node) && node.initializer) {
    const init = unwrapComponentCall(node.initializer);
    if (isFunctionLike(init)) return init;
  }
  return null;
}

function analyzeSymbol(sf: ts.SourceFile, module: string, name: string, statement: ts.Statement, node: ts.Node, exported: boolean): RawSymbol {
  const kind = symbolKind(name, node);
  const symbol: RawSymbol = {
    id: `${module}#${name}`,
    name,
    module,
    kind,
    exported,
    line: lineOf(sf, node.getStart(sf)),
    endLine: lineOf(sf, node.getEnd()),
    doc: leadingDoc(sf, statement),
    props: [],
    propsType: null,
    renders: [],
    hooks: [],
    state: [],
    effects: [],
    calls: [],
    uses: [],
    endpoints: [],
    queryKey: null,
    staleTime: null,
    invalidatedKeys: [],
    setsData: [],
    outlet: false,
    route: null,
    metrics: { branches: 0, jsxDepth: 0, jsxElements: 0 },
    fingerprint: null,
    rawHooks: [],
    rawRenders: [],
    rawCalls: [],
    rawRefs: [],
    rawPropsType: null,
    rawRoute: null,
    rawKeyRefs: [],
    rawReturnsKey: null,
    typedQuery: false,
  };

  const fn = firstFunction(node);

  // Props : le premier paramètre.
  if (fn && (kind === "component" || kind === "hook")) {
    const param = fn.parameters[0];
    if (param) {
      if (ts.isObjectBindingPattern(param.name)) {
        for (const element of param.name.elements) {
          if (element.dotDotDotToken && ts.isIdentifier(element.name)) symbol.props.push(`...${element.name.text}`);
          else {
            const prop = element.propertyName ? propName(element.propertyName) : ts.isIdentifier(element.name) ? element.name.text : null;
            if (prop) symbol.props.push(prop);
          }
        }
      } else if (ts.isIdentifier(param.name) && kind === "hook") {
        symbol.props.push(...fn.parameters.map((p) => (ts.isIdentifier(p.name) ? p.name.text : "…")));
      }
      if (param.type) {
        if (ts.isTypeLiteralNode(param.type)) {
          if (symbol.props.length === 0 || !ts.isObjectBindingPattern(param.name)) {
            for (const member of param.type.members) {
              const memberName = member.name ? propName(member.name) : null;
              if (memberName && !symbol.props.includes(memberName)) symbol.props.push(memberName);
            }
          }
          symbol.propsType = squash(param.type.getText(sf), 200);
        } else if (ts.isTypeReferenceNode(param.type) && ts.isIdentifier(param.type.typeName)) {
          symbol.rawPropsType = param.type.typeName.text;
          symbol.propsType = param.type.getText(sf);
        } else {
          symbol.propsType = squash(param.type.getText(sf), 200);
        }
      }
    }
  }
  const propNames = new Set(symbol.props.map((prop) => prop.replace(/^\.\.\./, "")));
  if (fn?.parameters[0] && ts.isIdentifier(fn.parameters[0].name) && kind === "component") propNames.add(fn.parameters[0].name.text);

  // État local (premier passage : il sert à classer les props rendues).
  const stateNames = new Set<string>();
  const setterNames = new Set<string>();
  const collectState = (child: ts.Node) => {
    if (ts.isVariableDeclaration(child) && child.initializer && ts.isCallExpression(unwrap(child.initializer))) {
      const call = unwrap(child.initializer) as ts.CallExpression;
      const hook = calleeName(call);
      if (hook === "useState" || hook === "useReducer") {
        let value = "";
        let setter: string | null = null;
        if (ts.isArrayBindingPattern(child.name)) {
          const [first, second] = child.name.elements;
          if (first && ts.isBindingElement(first) && ts.isIdentifier(first.name)) value = first.name.text;
          if (second && ts.isBindingElement(second) && ts.isIdentifier(second.name)) setter = second.name.text;
        } else if (ts.isIdentifier(child.name)) value = child.name.text;
        if (value) stateNames.add(value);
        if (setter) setterNames.add(setter);
        const initNode = hook === "useReducer" ? call.arguments[1] : call.arguments[0];
        symbol.state.push({
          name: value || "?",
          setter,
          init: initNode ? squash(initNode.getText(sf), 60) : "",
          line: lineOf(sf, child.getStart(sf)),
          reducer: hook === "useReducer",
        });
      }
    }
    ts.forEachChild(child, collectState);
  };
  collectState(node);

  const refs = new Set<string>();
  const calls = new Set<string>();
  let maxDepth = 0;

  const visit = (child: ts.Node, jsxDepth: number) => {
    // Branches
    if (
      ts.isIfStatement(child) ||
      ts.isConditionalExpression(child) ||
      ts.isCaseClause(child) ||
      (ts.isBinaryExpression(child) &&
        [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(child.operatorToken.kind))
    ) {
      symbol.metrics.branches++;
    }

    // Références
    if (ts.isIdentifier(child) && isReference(child)) refs.add(child.text);

    // Une définition de query : { queryKey, queryFn, staleTime }, dans queryOptions() ou non.
    if (isQueryObject(child) && !symbol.rawKeyRefs.some((entry) => entry.target === "query")) {
      const key = propertyOf(child, "queryKey")!;
      symbol.rawKeyRefs.push({ ref: keyRef(sf, key), callee: keyCallee(key), keyFn: keyFunction(key), target: "query" });
      const stale = propertyOf(child, "staleTime");
      if (stale) symbol.staleTime = squash(stale.getText(sf), 40);
    }

    if (ts.isCallExpression(child)) visitCall(child);

    let depth = jsxDepth;
    if (ts.isJsxElement(child) || ts.isJsxSelfClosingElement(child)) {
      depth = jsxDepth + 1;
      maxDepth = Math.max(maxDepth, depth);
      symbol.metrics.jsxElements++;
      const opening = ts.isJsxElement(child) ? child.openingElement : child;
      visitJsx(opening, child);
    }
    ts.forEachChild(child, (grand) => visit(grand, depth));
  };

  const visitCall = (call: ts.CallExpression) => {
    const callee = unwrap(call.expression);
    const name = calleeName(call);
    const line = lineOf(sf, call.getStart(sf));
    if (!name) return;

    // Hooks
    if (isHookName(name)) {
      const full = ts.isPropertyAccessExpression(callee) ? callee.getText(sf) : name;
      const builtin = BUILTIN_HOOKS[name];
      const category: HookCategory = builtin ?? (ts.isPropertyAccessExpression(callee) ? "other" : "custom");
      const argRefs = new Set<string>();
      let inlineKey: string | null = null;
      for (const arg of call.arguments) {
        collectRefs(arg, argRefs);
        if (category === "query") {
          const object = unwrap(arg);
          if (ts.isObjectLiteralExpression(object)) {
            const key = propertyOf(object, "queryKey");
            if (key) {
              inlineKey = squash(key.getText(sf));
              symbol.rawKeyRefs.push({ ref: keyRef(sf, key), callee: keyCallee(key), keyFn: keyFunction(key), target: "inline" });
            }
          }
        }
      }
      symbol.rawHooks.push({
        name: full,
        rawName: ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && callee.expression.text !== "Route" ? full : name,
        category,
        target: null,
        queries: [],
        inlineKey,
        inlineRoot: null,
        line,
        argRefs: [...argRefs],
      });
      if (name === "useEffect" || name === "useLayoutEffect") {
        const body = call.arguments[0];
        const depsNode = call.arguments[1];
        const setters = new Set<string>();
        let fetches = false;
        if (body) {
          const scan = (inner: ts.Node) => {
            if (ts.isCallExpression(inner)) {
              const innerName = calleeName(inner);
              if (innerName && setterNames.has(innerName)) setters.add(innerName);
              if (innerName === "fetch" || isEndpointCall(inner)) fetches = true;
            }
            ts.forEachChild(inner, scan);
          };
          scan(body);
        }
        const deps = depsNode && ts.isArrayLiteralExpression(depsNode) ? depsNode.elements.map((element) => squash(element.getText(sf), 40)) : null;
        symbol.effects.push({
          line,
          deps,
          setters: [...setters],
          fetches,
          size: body ? lineOf(sf, body.getEnd()) - lineOf(sf, body.getStart(sf)) + 1 : 0,
        });
      }
      return;
    }

    if (name === "queryOptions" || name === "infiniteQueryOptions") {
      symbol.typedQuery = true;
      return;
    }

    // Invalidation et écriture du cache
    if (KEY_METHODS.has(name) || DATA_METHODS.has(name)) {
      const arg = call.arguments[0];
      if (arg) {
        const object = unwrap(arg);
        const key = KEY_METHODS.has(name) && ts.isObjectLiteralExpression(object) ? propertyOf(object, "queryKey") : DATA_METHODS.has(name) ? arg : null;
        if (key) symbol.rawKeyRefs.push({ ref: keyRef(sf, key), callee: keyCallee(key), keyFn: keyFunction(key), target: KEY_METHODS.has(name) ? "invalidate" : "set" });
        else if (KEY_METHODS.has(name) && ts.isObjectLiteralExpression(object) === false) {
          // invalidateQueries() sans clé : tout le cache.
        }
        if (KEY_METHODS.has(name) && call.arguments.length === 0) {
          symbol.rawKeyRefs.push({ ref: { key: "(tout)", root: null, query: null, line }, callee: null, keyFn: null, target: "invalidate" });
        }
      } else if (KEY_METHODS.has(name)) {
        symbol.rawKeyRefs.push({ ref: { key: "(tout)", root: null, query: null, line }, callee: null, keyFn: null, target: "invalidate" });
      }
    }

    // Endpoints HTTP
    if (isEndpointCall(call)) {
      const path = pathText(call.arguments[0]!);
      const normalized = path ? normalizeEndpoint(path) : null;
      if (normalized) {
        const method = name === "fetch" ? fetchMethod(call) : (HTTP_METHODS[name.toLowerCase()] ?? name.toUpperCase());
        symbol.endpoints.push({ method, path: normalized, line, via: null });
      }
    }

    if (ts.isIdentifier(callee)) calls.add(callee.text);
  };

  const visitJsx = (opening: ts.JsxOpeningElement | ts.JsxSelfClosingElement, element: ts.Node) => {
    const tag = opening.tagName.getText(sf);
    if (tag === "Outlet") symbol.outlet = true;
    const first = tag.split(".")[0]!;
    if (!isPascal(first) && !tag.includes(".")) return; // élément HTML
    const props = opening.attributes.properties.map((attribute) => {
      if (ts.isJsxSpreadAttribute(attribute)) {
        const expression = unwrap(attribute.expression);
        const from = ts.isIdentifier(expression) && propNames.has(expression.text) ? expression.text : null;
        return { name: `...${squash(attribute.expression.getText(sf), 30)}`, kind: (from ? "prop" : "expression") as PropValueKind, from };
      }
      const attrName = attribute.name.getText(sf);
      return { name: attrName, ...classifyValue(attribute.initializer) };
    });
    let conditional = false;
    let repeated = false;
    for (let parent = element.parent; parent && parent !== node; parent = parent.parent) {
      if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) break;
      if (ts.isConditionalExpression(parent)) conditional = true;
      if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) conditional = true;
      if (ts.isCallExpression(parent) && ["map", "flatMap"].includes(calleeName(parent) ?? "")) repeated = true;
      if (ts.isIfStatement(parent) || ts.isCaseClause(parent)) conditional = true;
    }
    if (!conditional) {
      // un `return <X/>` après un `if (…) return …` : rendu conditionnel aussi
      // — on ne le suit pas, c'est l'arbre « normal ».
    }
    symbol.rawRenders.push({
      name: tag,
      rawName: tag,
      target: null,
      external: null,
      props,
      line: lineOf(sf, opening.getStart(sf)),
      conditional,
      repeated,
    });
  };

  const classifyValue = (initializer: ts.JsxAttributeValue | undefined): { kind: PropValueKind; from: string | null } => {
    if (!initializer) return { kind: "literal", from: null };
    if (ts.isStringLiteral(initializer)) return { kind: "literal", from: null };
    if (ts.isJsxExpression(initializer) && initializer.expression) {
      const expression = unwrap(initializer.expression);
      if (ts.isIdentifier(expression)) {
        if (propNames.has(expression.text)) return { kind: "prop", from: expression.text };
        if (stateNames.has(expression.text)) return { kind: "state", from: null };
        if (setterNames.has(expression.text) || /^(on|handle)[A-Z]/.test(expression.text)) return { kind: "callback", from: null };
        return { kind: "expression", from: null };
      }
      if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression) && expression.expression.text === "props") {
        return { kind: "prop", from: expression.name.text };
      }
      if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) return { kind: "callback", from: null };
      if (
        ts.isStringLiteral(expression) ||
        ts.isNumericLiteral(expression) ||
        ts.isNoSubstitutionTemplateLiteral(expression) ||
        expression.kind === ts.SyntaxKind.TrueKeyword ||
        expression.kind === ts.SyntaxKind.FalseKeyword ||
        expression.kind === ts.SyntaxKind.NullKeyword
      ) {
        return { kind: "literal", from: null };
      }
    }
    return { kind: "expression", from: null };
  };

  visit(node, 0);
  symbol.metrics.jsxDepth = maxDepth;
  symbol.rawRefs = [...refs].filter((ref) => ref !== name);
  symbol.rawCalls = [...calls].filter((call) => call !== name && !isHookName(call));

  // Empreinte : le corps sans espaces ni commentaires, à partir de 8 lignes.
  if ((kind === "component" || kind === "hook" || kind === "function") && symbol.endLine - symbol.line >= 7) {
    symbol.fingerprint = fnv(tokenText(node, sf, name));
  }

  if (kind === "route") symbol.rawRoute = analyzeRoute(sf, node);
  if (ts.isVariableDeclaration(node) && node.initializer) {
    let value: ts.Node = unwrap(node.initializer);
    if (ts.isArrowFunction(value) && !ts.isBlock(value.body)) value = unwrap(value.body);
    if (ts.isArrayLiteralExpression(value)) {
      const ref = keyRef(sf, value);
      symbol.rawReturnsKey = { root: ref.root, keyFn: keyFunction(value) };
    }
  }
  if (kind !== "query") symbol.typedQuery = null;
  return symbol;
}

function isReference(identifier: ts.Identifier): boolean {
  const parent = identifier.parent;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === identifier) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === identifier) return false;
  if (ts.isJsxAttribute(parent)) return false;
  if (ts.isBindingElement(parent) && (parent.propertyName === identifier || parent.name === identifier)) return false;
  if ((ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent) || ts.isParameter(parent)) && parent.name === identifier) return false;
  if (ts.isTypeReferenceNode(parent) || ts.isQualifiedName(parent)) return false;
  if (ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) return false;
  if (ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent)) return false;
  return true;
}

function collectRefs(node: ts.Node, out: Set<string>) {
  const visit = (child: ts.Node) => {
    if (ts.isIdentifier(child) && isReference(child)) out.add(child.text);
    ts.forEachChild(child, visit);
  };
  visit(node);
}

function isEndpointCall(call: ts.CallExpression): boolean {
  const first = call.arguments[0];
  if (!first) return false;
  const path = pathText(first);
  if (path === null || normalizeEndpoint(path) === null) return false;
  const callee = unwrap(call.expression);
  if (ts.isIdentifier(callee)) return callee.text === "fetch";
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text.toLowerCase() in HTTP_METHODS;
  return false;
}

function fetchMethod(call: ts.CallExpression): string {
  const options = call.arguments[1] ? unwrap(call.arguments[1]) : null;
  if (options && ts.isObjectLiteralExpression(options)) {
    const method = propertyOf(options, "method");
    if (method && ts.isStringLiteral(method)) return method.text.toUpperCase();
  }
  return "GET";
}

function keyRef(sf: ts.SourceFile, node: ts.Expression): KeyRef {
  const expression = unwrap(node);
  let root: string | null = null;
  if (ts.isArrayLiteralExpression(expression)) {
    const first = expression.elements[0];
    if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) root = first.text;
  }
  return { key: squash(expression.getText(sf), 120), root, query: null, line: lineOf(sf, node.getStart(sf)) };
}

/** x.queryKey ou x(…).queryKey : le nom de la queryOptions visée. */
function keyCallee(node: ts.Expression): string | null {
  const expression = unwrap(node);
  if (ts.isPropertyAccessExpression(expression) && expression.name.text === "queryKey") {
    const target = unwrap(expression.expression);
    if (ts.isIdentifier(target)) return target.text;
    if (ts.isCallExpression(target) && ts.isIdentifier(unwrap(target.expression))) return (unwrap(target.expression) as ts.Identifier).text;
  }
  return null;
}

/** La clé vient d'une fonction ou d'une constante (commentsKey(id), TEAMS_KEY, [...KEY, id]) : son nom. */
function keyFunction(node: ts.Expression): string | null {
  const expression = unwrap(node);
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isCallExpression(expression) && ts.isIdentifier(unwrap(expression.expression))) return (unwrap(expression.expression) as ts.Identifier).text;
  if (ts.isArrayLiteralExpression(expression)) {
    const first = expression.elements[0];
    if (first && ts.isSpreadElement(first)) return keyFunction(first.expression);
  }
  return null;
}

// ── Routes ───────────────────────────────────────────────────────────────

const ROUTE_FACTORIES = new Set(["createFileRoute", "createRootRoute", "createRootRouteWithContext", "createLazyFileRoute", "createRoute"]);

function analyzeRoute(sf: ts.SourceFile, node: ts.Node): RawSymbol["rawRoute"] {
  const factory = findCall(node, ROUTE_FACTORIES);
  if (!factory) return null;
  const factoryName = calleeName(factory)!;
  let id = factoryName.startsWith("createRoot") ? "__root__" : "";
  if (!id && factory.arguments[0]) id = pathText(factory.arguments[0]) ?? "";

  // createFileRoute("/x")({ … }) : l'objet d'options est l'argument de l'appel externe.
  let options: ts.ObjectLiteralExpression | null = null;
  const findOptions = (child: ts.Node) => {
    if (options) return;
    if (ts.isCallExpression(child)) {
      for (const arg of child.arguments) {
        const value = unwrap(arg);
        if (ts.isObjectLiteralExpression(value) && (propertyOf(value, "component") || propertyOf(value, "validateSearch") || propertyOf(value, "beforeLoad") || propertyOf(value, "loader") || propertyOf(value, "path"))) {
          options = value;
          return;
        }
      }
    }
    ts.forEachChild(child, findOptions);
  };
  findOptions(node);
  const opts = options as ts.ObjectLiteralExpression | null;

  const componentRef = (key: string): string | null => {
    const value = opts ? propertyOf(opts, key) : null;
    if (!value) return null;
    const inner = unwrapComponentCall(value);
    if (ts.isIdentifier(inner)) return inner.text;
    return null;
  };

  const preloadRefs = new Set<string>();
  const redirects = new Set<string>();
  for (const key of ["beforeLoad", "loader"]) {
    const value = opts ? propertyOf(opts, key) : null;
    if (!value) continue;
    collectRefs(value, preloadRefs);
    const visit = (child: ts.Node) => {
      if (ts.isCallExpression(child) && calleeName(child) === "redirect" && child.arguments[0]) {
        const arg = unwrap(child.arguments[0]);
        if (ts.isObjectLiteralExpression(arg)) {
          const to = propertyOf(arg, "to");
          if (to && (ts.isStringLiteral(to) || ts.isNoSubstitutionTemplateLiteral(to))) redirects.add(to.text);
        }
      }
      ts.forEachChild(child, visit);
    };
    visit(value);
  }

  // validateSearch : un z.object({...}) sur place, ou une constante du module.
  const search: RouteInfo["search"] = [];
  const validate = opts ? propertyOf(opts, "validateSearch") : null;
  if (validate) {
    let schema = findZodObject(validate);
    if (!schema) {
      const names = new Set<string>();
      collectRefs(validate, names);
      for (const statement of sf.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (ts.isIdentifier(declaration.name) && names.has(declaration.name.text) && declaration.initializer) {
            schema = findZodObject(declaration.initializer) ?? schema;
          }
        }
      }
    }
    if (schema) {
      for (const property of schema.properties) {
        if (!ts.isPropertyAssignment(property)) continue;
        const name = propName(property.name);
        if (!name) continue;
        search.push({ name, type: zodType(property.initializer, sf), comment: trailingComment(sf, property) });
      }
    }
  }

  const params = [...id.matchAll(/\$([A-Za-z_][\w]*)/g)].map((match) => match[1]!);
  return {
    id,
    url: routeUrl(id),
    params,
    search,
    beforeLoad: Boolean(opts && propertyOf(opts, "beforeLoad")),
    loader: Boolean(opts && propertyOf(opts, "loader")),
    preloads: [],
    redirects: [...redirects],
    component: null,
    pendingComponent: null,
    errorComponent: null,
    layout: false,
    componentName: componentRef("component"),
    pendingName: componentRef("pendingComponent"),
    errorName: componentRef("errorComponent"),
    preloadRefs: [...preloadRefs],
  };
}

function findZodObject(node: ts.Node): ts.ObjectLiteralExpression | null {
  let found: ts.ObjectLiteralExpression | null = null;
  const visit = (child: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(child)) {
      const callee = unwrap(child.expression);
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === "object" && child.arguments[0] && ts.isObjectLiteralExpression(unwrap(child.arguments[0]))) {
        found = unwrap(child.arguments[0]) as ts.ObjectLiteralExpression;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return found;
}

function zodType(node: ts.Expression, sf: ts.SourceFile): string {
  const text = node.getText(sf);
  const enumMatch = text.match(/enum\(\s*\[([^\]]*)\]/);
  let base = enumMatch
    ? enumMatch[1]!
        .split(",")
        .map((value) => value.trim().replace(/^["'`]|["'`]$/g, ""))
        .filter(Boolean)
        .join(" | ")
    : (text.match(/z\s*\.\s*(?:coerce\s*\.\s*)?(string|number|boolean|date|array|object|union|literal|any|unknown)/)?.[1] ?? "?");
  if (/\.regex\(/.test(text) && /\\d\{4\}-\\d\{2\}-\\d\{2\}/.test(text)) base = "date (AAAA-MM-JJ)";
  const optional = /\.(optional|nullish|catch|default)\(/.test(text);
  const fallback = text.match(/\.(?:default|catch)\(([^)]*)\)/)?.[1];
  return `${base}${optional ? "?" : ""}${fallback ? ` = ${squash(fallback, 24)}` : ""}`;
}

/** /_auth/demandes/$projectId → /demandes/$projectId */
export function routeUrl(id: string): string {
  if (id === "__root__") return "/";
  const parts = id
    .split("/")
    .filter((part) => part && !part.startsWith("_") && !/^\(.*\)$/.test(part));
  const url = `/${parts.join("/")}`;
  return url;
}

// ── Passe 2 : résolution ─────────────────────────────────────────────────

export function analyzeFront(input: AnalyzeInput): FrontApp {
  const files = input.files.filter((file) => !/\.(test|spec|stories)\.tsx?$/.test(file.path) && !file.path.endsWith(".d.ts") && !/routeTree\.gen\.ts$/.test(file.path));
  const ids = new Set(files.map((file) => file.path));
  const resolver = new ModuleResolver(ids, input.aliases);
  const warnings: string[] = [];
  const modules = new Map<string, RawModule>();
  for (const file of files) {
    try {
      modules.set(file.path, parseModule(file, resolver));
    } catch (cause) {
      warnings.push(`${file.path} : ${cause instanceof Error ? cause.message : String(cause)}`);
    }
  }

  const symbolsById = new Map<string, RawSymbol>();
  for (const mod of modules.values()) for (const symbol of mod.symbols) symbolsById.set(symbol.id, symbol);

  const resolveExport = (moduleId: string, exported: string, seen = new Set<string>()): string | null => {
    const key = `${moduleId}:${exported}`;
    if (seen.has(key)) return null;
    seen.add(key);
    const mod = modules.get(moduleId);
    if (!mod) return null;
    const local = mod.exports.get(exported);
    if (local) return resolveLocal(moduleId, local, seen);
    for (const reexport of mod.reexports) {
      if (reexport.exported === exported) return resolveExport(reexport.from, reexport.imported, seen);
    }
    for (const star of mod.starExports) {
      const found = resolveExport(star, exported, seen);
      if (found) return found;
    }
    return null;
  };

  const resolveLocal = (moduleId: string, name: string, seen = new Set<string>()): string | null => {
    const mod = modules.get(moduleId);
    if (!mod) return null;
    const dotted = name.split(".");
    if (dotted.length > 1) {
      const namespace = mod.namespaces.get(dotted[0]!);
      if (namespace) return resolveExport(namespace, dotted[1]!, seen);
      return null;
    }
    const local = `${moduleId}#${name}`;
    if (symbolsById.has(local)) return local;
    const imported = mod.imports.get(name);
    if (imported && !imported.from.startsWith("pkg:")) return resolveExport(imported.from, imported.imported, seen);
    return null;
  };

  const externalOf = (moduleId: string, name: string): string | null => {
    const mod = modules.get(moduleId);
    const imported = mod?.imports.get(name.split(".")[0]!);
    return imported?.from.startsWith("pkg:") ? imported.from.slice(4) : null;
  };

  const typesByModule = new Map<string, TypeDecl[]>();
  for (const mod of modules.values()) typesByModule.set(mod.info.id, mod.types);
  const resolveType = (moduleId: string, name: string): TypeDecl | null => {
    const local = typesByModule.get(moduleId)?.find((type) => type.name === name);
    if (local) return local;
    const imported = modules.get(moduleId)?.imports.get(name);
    if (imported && !imported.from.startsWith("pkg:")) {
      return typesByModule.get(imported.from)?.find((type) => type.name === imported.imported) ?? null;
    }
    return null;
  };

  const symbols: SymbolInfo[] = [];
  for (const raw of symbolsById.values()) {
    const kindOf = (id: string | null) => (id ? symbolsById.get(id)?.kind : undefined);

    const renders: Render[] = raw.rawRenders.map(({ rawName, ...render }) => ({
      ...render,
      target: resolveLocal(raw.module, rawName),
      external: externalOf(raw.module, rawName),
    }));

    const keyRoot = (name: string, from: string, depth = 0): string | null => {
      const id = resolveLocal(from, name);
      const target = id ? symbolsById.get(id) : null;
      if (!target?.rawReturnsKey || depth > 3) return null;
      return target.rawReturnsKey.root ?? (target.rawReturnsKey.keyFn ? keyRoot(target.rawReturnsKey.keyFn, target.module, depth + 1) : null);
    };
    const resolveKey = (entry: RawSymbol["rawKeyRefs"][number]): KeyRef => {
      if (!entry.callee) {
        if (entry.ref.root || !entry.keyFn) return entry.ref;
        const root = keyRoot(entry.keyFn, raw.module);
        if (root) return { ...entry.ref, root };
        // une clé lue sur une query : TEAMS.queryKey sans appel
        const query = resolveLocal(raw.module, entry.keyFn);
        if (query && kindOf(query) === "query") return { ...entry.ref, query, root: symbolsById.get(query)!.rawKeyRefs.find((candidate) => candidate.target === "query")?.ref.root ?? null };
        return entry.ref;
      }
      const query = resolveLocal(raw.module, entry.callee);
      if (query && kindOf(query) === "query") {
        const target = symbolsById.get(query)!;
        const own = target.rawKeyRefs.find((candidate) => candidate.target === "query");
        const root = own?.ref.root ?? (own?.keyFn ? keyRoot(own.keyFn, target.module) : null);
        return { ...entry.ref, query, root: root ?? entry.ref.root };
      }
      return entry.ref;
    };
    const hooks: HookCall[] = raw.rawHooks.map(({ argRefs, rawName, ...hook }) => {
      const target = hook.category === "custom" || hook.category === "other" ? resolveLocal(raw.module, rawName) : null;
      const queries = argRefs.map((ref) => resolveLocal(raw.module, ref)).filter((id): id is string => id !== null && kindOf(id) === "query");
      const inline = hook.inlineKey ? raw.rawKeyRefs.find((entry) => entry.target === "inline" && entry.ref.line >= hook.line) : undefined;
      return {
        ...hook,
        category: target ? "custom" : hook.category === "custom" ? "other" : hook.category,
        target,
        queries: [...new Set(queries)],
        inlineRoot: inline ? resolveKey(inline).root : null,
      };
    });

    const callIds = new Set<string>();
    for (const call of raw.rawCalls) {
      const id = resolveLocal(raw.module, call);
      if (id && id !== raw.id && kindOf(id) !== "hook" && kindOf(id) !== "component") callIds.add(id);
    }
    const taken = new Set<string>([...renders.map((render) => render.target), ...hooks.map((hook) => hook.target), ...callIds].filter((id): id is string => id !== null));
    const uses = new Set<string>();
    for (const ref of raw.rawRefs) {
      const id = resolveLocal(raw.module, ref);
      if (id && id !== raw.id && !taken.has(id)) uses.add(id);
    }

    const queryKeyEntry = raw.rawKeyRefs.find((entry) => entry.target === "query");

    let props = raw.props;
    if (props.length === 0 && raw.rawPropsType) props = resolveType(raw.module, raw.rawPropsType)?.members ?? [];

    let route: RouteInfo | null = null;
    if (raw.rawRoute) {
      const { componentName, pendingName, errorName, preloadRefs, ...rest } = raw.rawRoute;
      route = {
        ...rest,
        component: componentName ? resolveLocal(raw.module, componentName) : null,
        pendingComponent: pendingName ? resolveLocal(raw.module, pendingName) : null,
        errorComponent: errorName ? resolveLocal(raw.module, errorName) : null,
        preloads: [...new Set(preloadRefs.map((ref) => resolveLocal(raw.module, ref)).filter((id): id is string => id !== null && kindOf(id) === "query"))],
      };
    }

    const { rawHooks: _h, rawRenders: _r, rawCalls: _c, rawRefs: _f, rawPropsType: _p, rawRoute: _o, rawKeyRefs, rawReturnsKey: _k, ...base } = raw;
    symbols.push({
      ...base,
      props,
      renders,
      hooks,
      calls: [...callIds],
      uses: [...uses],
      queryKey: queryKeyEntry ? resolveKey(queryKeyEntry) : null,
      invalidatedKeys: rawKeyRefs.filter((entry) => entry.target === "invalidate").map(resolveKey),
      setsData: rawKeyRefs.filter((entry) => entry.target === "set").map(resolveKey),
      route,
    });
  }

  const byId = new Map(symbols.map((symbol) => [symbol.id, symbol]));

  // Les endpoints atteints par les fonctions appelées (queryFn: getMe → GET /v1/auth/me).
  const reached = (id: string, depth: number, seen: Set<string>): Endpoint[] => {
    const symbol = byId.get(id);
    if (!symbol || seen.has(id) || depth > 3) return [];
    seen.add(id);
    return [
      ...symbol.endpoints.map((endpoint) => ({ ...endpoint, via: endpoint.via ?? (depth > 0 ? id : null) })),
      // queryFn: getMe (référence) comme queryFn: () => getMe() (appel)
      ...[...symbol.calls, ...(symbol.kind === "query" || depth > 0 ? symbol.uses : [])]
        .filter((call) => byId.get(call)?.kind === "function")
        .flatMap((call) => reached(call, depth + 1, seen)),
    ];
  };
  for (const symbol of symbols) {
    if (symbol.kind !== "query" && symbol.kind !== "hook" && symbol.kind !== "function") continue;
    const all = reached(symbol.id, 0, new Set());
    const unique = new Map(all.map((endpoint) => [`${endpoint.method} ${endpoint.path}`, endpoint]));
    symbol.endpoints = [...unique.values()];
  }

  // Une route est un layout quand son composant ne fait que rendre <Outlet />.
  for (const symbol of symbols) {
    if (!symbol.route) continue;
    const component = symbol.route.component ? byId.get(symbol.route.component) : null;
    symbol.route.layout = Boolean(component?.outlet || symbol.outlet);
  }

  symbols.sort((a, b) => a.id.localeCompare(b.id));
  return {
    root: input.root,
    srcDir: input.srcDir,
    name: input.name,
    stack: input.stack,
    readAt: input.readAt,
    modules: [...modules.values()].map((mod) => mod.info).sort((a, b) => a.id.localeCompare(b.id)),
    symbols,
    types: [...modules.values()].flatMap((mod) => mod.types),
    warnings,
  };
}

// Utilisé par les tests.
export const __test = { routeUrl, normalizeEndpoint, moduleArea };
export type { ModuleImport, StateVar, Effect, Endpoint };
