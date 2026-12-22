// Typed ESLint configuration for strict JavaScript or TypeScript. Copy it next to the
// project's tsconfig.json and add it to the `lint` script, for example:
//   "lint": "eslint --max-warnings=0 src && eslint --max-warnings=0 --config eslint.types.mjs src"
// so the project hooks and CI run it. Requires typescript-eslint and typescript.
import tseslint from 'typescript-eslint';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

/** Helpers whose result is a received body that no schema has validated yet. Fill in the project's own. */
const BODY_READERS = new Set([]);

/** Reject `any` written in JSDoc and the @ts-ignore family, which hide type diagnostics. */
export const noJsdocAny = {
  meta: { type: 'problem', schema: [], messages: { explicitAny: 'Use a concrete type in JSDoc.', suppressed: 'Do not suppress type diagnostics.' } },
  create(context) {
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (/^\s*(?:\*\s*)?@ts-(?:ignore|expect-error|nocheck)\b/u.test(comment.value) && comment.loc) context.report({ loc: comment.loc, messageId: 'suppressed' });
        }
        const source = ts.createSourceFile(context.filename, context.sourceCode.text, ts.ScriptTarget.Latest, true);
        const inspect = (node, insideDoc) => {
          const inDoc = insideDoc || node.kind === ts.SyntaxKind.JSDoc;
          if (inDoc && node.kind === ts.SyntaxKind.AnyKeyword) {
            context.report({ loc: { start: context.sourceCode.getLocFromIndex(node.getStart(source)), end: context.sourceCode.getLocFromIndex(node.end) }, messageId: 'explicitAny' });
          }
          for (const child of node.getChildren(source)) inspect(child, inDoc);
        };
        inspect(source, false);
      },
    };
  },
};

function unwrap(expression) {
  while (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isTypeAssertionExpression(expression)
    || ts.isNonNullExpression(expression) || ts.isAwaitExpression(expression)) expression = expression.expression;
  return expression;
}

/** True for `JSON.parse(...)`, a response `.json()`, a body reader, or a name bound to one of them. */
function readsUnvalidatedBody(expression, tracked) {
  const value = unwrap(expression);
  if (ts.isIdentifier(value)) return tracked.has(value.text);
  if (!ts.isCallExpression(value)) return false;
  const callee = value.expression;
  if (ts.isPropertyAccessExpression(callee)) {
    if (ts.isIdentifier(callee.expression) && callee.expression.text === 'JSON' && callee.name.text === 'parse') return true;
    return callee.name.text === 'json' || BODY_READERS.has(callee.name.text);
  }
  return ts.isIdentifier(callee) && BODY_READERS.has(callee.text);
}

/** Reject a type assertion on a received body before a schema validated it. */
export const noUncheckedJsonAssertion = {
  meta: { type: 'problem', schema: [], messages: { unchecked: 'Validate a received body with its schema before narrowing its type.' } },
  create(context) {
    return {
      Program() {
        const source = ts.createSourceFile(context.filename, context.sourceCode.text, ts.ScriptTarget.Latest, true);
        const tracked = new Set();
        let grew = true;
        while (grew) {
          grew = false;
          const visit = node => {
            if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && !tracked.has(node.name.text) && readsUnvalidatedBody(node.initializer, tracked)) {
              tracked.add(node.name.text);
              grew = true;
            }
            ts.forEachChild(node, visit);
          };
          visit(source);
        }
        const report = (expression, type) => {
          if (type && type.kind !== ts.SyntaxKind.UnknownKeyword && readsUnvalidatedBody(expression, tracked)) {
            context.report({ loc: { start: context.sourceCode.getLocFromIndex(type.getStart(source)), end: context.sourceCode.getLocFromIndex(type.end) }, messageId: 'unchecked' });
          }
        };
        const inspect = node => {
          if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) report(node.expression, node.type);
          else if (ts.isParenthesizedExpression(node)) report(node.expression, ts.getJSDocType(node));
          else if (ts.isVariableDeclaration(node) && node.initializer) report(node.initializer, node.type ?? ts.getJSDocType(node));
          ts.forEachChild(node, inspect);
        };
        inspect(source);
      },
    };
  },
};

export default [{
  files: ['**/*.{js,mjs,jsx,ts,tsx}'],
  languageOptions: {
    parser: tseslint.parser,
    parserOptions: { project: './tsconfig.json', tsconfigRootDir: fileURLToPath(new URL('.', import.meta.url)) },
  },
  // Inline disables would switch these rules off; exceptions go through the ratchet's registry.
  linterOptions: { noInlineConfig: true },
  plugins: {
    '@typescript-eslint': tseslint.plugin,
    'project-types': { rules: { 'no-jsdoc-any': noJsdocAny, 'no-unchecked-json-assertion': noUncheckedJsonAssertion } },
  },
  rules: {
    'project-types/no-jsdoc-any': 'error',
    'project-types/no-unchecked-json-assertion': 'error',
    ...Object.fromEntries(['no-explicit-any', 'no-unsafe-assignment', 'no-unsafe-argument', 'no-unsafe-call', 'no-unsafe-member-access', 'no-unsafe-return']
      .map(name => [`@typescript-eslint/${name}`, 'error'])),
  },
}];
