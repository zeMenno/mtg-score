/**
 * Static scanner that keeps `src/core` pure (see docs/ARCHITECTURE.md).
 *
 * Rules (allowlist based, so new packages are blocked until consciously allowed):
 * - Production files may only import relative modules that stay inside `src/core`.
 * - Test files (`*.test.ts`) may additionally import the test libraries in TEST_ONLY_PACKAGES.
 * - No file may reference browser / IO globals (window, document, navigator, storage, …),
 *   nor the non-deterministic `Date.now()` / `Math.random()`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import ts from 'typescript';

export const TEST_ONLY_PACKAGES = ['vitest', 'fast-check'] as const;

export const FORBIDDEN_GLOBALS = [
  'window',
  'document',
  'navigator',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'location',
  'history',
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'RTCPeerConnection',
  'self',
  'globalThis',
  'crypto',
  'performance',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'process',
  'require',
] as const;

/** `object.property` member accesses that make code non-deterministic. */
export const FORBIDDEN_MEMBERS = [
  ['Date', 'now'],
  ['Math', 'random'],
] as const;

export type Violation = { file: string; line: number; message: string };

export function isTestFile(file: string): boolean {
  return /\.test\.tsx?$/.test(file);
}

/** Recursively lists .ts/.tsx files below `dir`. */
export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listSourceFiles(full));
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out.sort();
}

function isInside(child: string, parent: string): boolean {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel));
}

function checkSpecifier(
  specifier: string,
  file: string,
  coreRoot: string,
  allowTestPackages: boolean,
): string | null {
  if (specifier.startsWith('.')) {
    const target = resolve(dirname(file), specifier);
    return isInside(target, coreRoot) ? null : `imports "${specifier}" from outside src/core`;
  }
  if (allowTestPackages && (TEST_ONLY_PACKAGES as readonly string[]).includes(specifier)) {
    return null;
  }
  return `imports package "${specifier}" (core may only import relative core modules)`;
}

/** Whether an identifier node is a value reference (not a property name or declaration). */
function isFreeReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isQualifiedName(parent) && parent.right === node) return false;
  if (
    (ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodDeclaration(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isEnumMember(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  ) {
    return false;
  }
  if (
    (ts.isVariableDeclaration(parent) ||
      ts.isParameter(parent) ||
      ts.isFunctionDeclaration(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isInterfaceDeclaration(parent) ||
      ts.isTypeAliasDeclaration(parent) ||
      ts.isBindingElement(parent) ||
      ts.isImportSpecifier(parent) ||
      ts.isExportSpecifier(parent) ||
      ts.isLabeledStatement(parent)) &&
    (parent as { name?: ts.Node }).name === node
  ) {
    return false;
  }
  // Type positions (`foo: Window`) are harmless; only values matter.
  if (ts.isTypeReferenceNode(parent)) return false;
  return true;
}

/**
 * A type checker over just this file with no lib: any identifier that resolves to a symbol
 * declared in the file is local (a parameter, variable, import…); anything else is a global.
 */
function createChecker(sf: ts.SourceFile): ts.TypeChecker {
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, allowJs: false };
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (name === sf.fileName ? sf : undefined),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => undefined,
    getCurrentDirectory: () => dirname(sf.fileName),
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === sf.fileName,
    readFile: () => undefined,
  };
  return ts.createProgram([sf.fileName], options, host).getTypeChecker();
}

function isDeclaredLocally(node: ts.Identifier, sf: ts.SourceFile, checker: ts.TypeChecker) {
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return symbol?.declarations?.some((d) => d.getSourceFile() === sf) ?? false;
}

/** Scans one file's source text. `file` must be an absolute path inside `coreRoot`. */
export function scanSource(source: string, file: string, coreRoot: string): Violation[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const checker = createChecker(sf);
  const allowTestPackages = isTestFile(file);
  const violations: Violation[] = [];
  const report = (node: ts.Node, message: string) => {
    const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
    violations.push({ file, line: line + 1, message });
  };
  const checkModule = (node: ts.Node, specifier: ts.Expression | undefined) => {
    if (specifier && ts.isStringLiteralLike(specifier)) {
      const problem = checkSpecifier(specifier.text, file, coreRoot, allowTestPackages);
      if (problem) report(node, problem);
    } else if (specifier) {
      report(node, 'uses a non-literal module specifier');
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      checkModule(node, node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node)) {
      if (ts.isExternalModuleReference(node.moduleReference)) {
        checkModule(node, node.moduleReference.expression);
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      checkModule(node, node.arguments[0]);
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg)) checkModule(node, arg.literal);
    } else if (ts.isIdentifier(node)) {
      if (
        (FORBIDDEN_GLOBALS as readonly string[]).includes(node.text) &&
        isFreeReference(node) &&
        !isDeclaredLocally(node, sf, checker)
      ) {
        report(node, `references browser/IO global "${node.text}"`);
      }
    } else if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      const objectName = node.expression.text;
      const member = node.name.text;
      if (FORBIDDEN_MEMBERS.some(([o, m]) => o === objectName && m === member)) {
        report(node, `uses non-deterministic ${objectName}.${member}()`);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return violations;
}

/** Scans every .ts/.tsx file in `coreRoot`. */
export function scanCore(coreRoot: string): Violation[] {
  return listSourceFiles(coreRoot).flatMap((file) =>
    scanSource(readFileSync(file, 'utf8'), file, coreRoot),
  );
}
