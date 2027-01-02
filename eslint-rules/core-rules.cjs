"use strict";

const {
  BANNED_CONSOLE_METHODS,
  DEFAULT_MAX_LINES,
  fileName,
  isBaselineIgnored,
  isCheckableSourceFile,
  isTestFile,
} = require("./utils.cjs");

// A default or namespace import pulls whatever the module exports, so it
// always counts as reaching the client. A named import is matched on the
// imported name rather than the local alias, so `import { db as database }`
// is still caught.
function importsGuardedBinding(node, bindings) {
  return node.specifiers.some((specifier) => {
    if (
      specifier.type === "ImportDefaultSpecifier" ||
      specifier.type === "ImportNamespaceSpecifier"
    ) {
      return true;
    }
    return (
      specifier.type === "ImportSpecifier" &&
      specifier.imported.type === "Identifier" &&
      bindings.has(specifier.imported.name)
    );
  });
}

function staticPropertyName(node) {
  if (!node.computed && node.property.type === "Identifier") return node.property.name;
  if (node.computed && node.property.type === "Literal" && typeof node.property.value === "string") {
    return node.property.value;
  }
  return null;
}

function isConsoleObject(node) {
  if (node.type === "Identifier") return node.name === "console";
  return (
    node.type === "MemberExpression" &&
    node.object.type === "Identifier" &&
    ["globalThis", "window", "self"].includes(node.object.name) &&
    staticPropertyName(node) === "console"
  );
}

function normalizeModulePath(value) {
  const parts = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return parts.join("/").replace(/\.(?:[cm]?[jt]sx?)$/, "").replace(/\/index$/, "");
}

function canonicalModule(source, filename, cwd) {
  if (source.startsWith("@/")) return normalizeModulePath(`${cwd ?? ""}/src/${source.slice(2)}`);
  if (source.startsWith("./") || source.startsWith("../")) {
    const dir = filename.split("/").slice(0, -1).join("/");
return normalizeModulePath(`${dir}/${source}`);
  }
  return normalizeModulePath(source);
}

function sourceValue(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && node.expressions.length === 0) {
    return node.quasis[0]?.value.cooked ?? null;
  }
  return null;
}

function exportsGuardedBinding(node, bindings) {
  if (node.type === "ExportAllDeclaration") return true;
  return node.specifiers.some((specifier) => {
    const imported = specifier.local;
    return imported.type === "Identifier" && bindings.has(imported.name);
  });
}

const maxLines = {
  meta: {
    type: "suggestion",
    docs: { description: "Enforce a source file size budget." },
    messages: {
      tooLong: [
        "File too large ({{lines}} lines | max {{max}}).",
        "",
        "Refactor into smaller, focused units:",
        "  - Business logic -> domain service or use-case module",
        "  - Repeated UI blocks -> reusable sub-component",
        "  - Data access code -> repository or adapter",
        "  - Helper clusters -> domain-specific utility module",
      ].join("\n"),
    },
    schema: [
      {
        type: "object",
        properties: {
          max: { type: "integer", minimum: 1 },
          ignore: { type: "array", items: { type: "string" } },
          includeTests: { type: "boolean" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = context.options[0] ?? {};
    const max = options.max ?? DEFAULT_MAX_LINES;
    const ignore = options.ignore ?? [];
    // Opt-in, default false. Test files are outside isCheckableSourceFile by
    // design; turning this on is how the same budget gets applied to them in
    // a separate "warn" block without loosening the "error" on production
    // code. See the test-file block in eslint.config.mjs.example.
    const includeTests = options.includeTests ?? false;
    const filename = fileName(context);
    const checkable =
      isCheckableSourceFile(filename) ||
      (includeTests && isTestFile(filename) && !filename.endsWith(".d.ts"));
    if (!checkable || isBaselineIgnored(filename, ignore)) {
      return {};
    }
    return {
      Program(node) {
        // Exempt genuine forwarding/type-only modules by syntax, never by
        // basename. Side-effect imports execute code, so they still count.
        const importedNames = new Set();
        const typeImportedNames = new Set();
        const exportedNames = new Set();
        for (const statement of node.body) {
          if (statement.type === "ImportDeclaration") {
            for (const specifier of statement.specifiers) {
              importedNames.add(specifier.local.name);
              if (statement.importKind === "type" || specifier.importKind === "type") {
                typeImportedNames.add(specifier.local.name);
              }
            }
          }
          if (statement.type === "ExportNamedDeclaration" && !statement.source) {
            for (const specifier of statement.specifiers) {
              if (specifier.local.type === "Identifier") exportedNames.add(specifier.local.name);
            }
          }
        }
        const declarationOnly = node.body.every((statement) => {
          if (["ExportAllDeclaration", "EmptyStatement"].includes(statement.type)) return true;
          if (statement.type === "ImportDeclaration") {
            return (
              statement.importKind === "type" ||
              (statement.specifiers.length > 0 &&
                statement.specifiers.every((specifier) => specifier.importKind === "type" || exportedNames.has(specifier.local.name)))
            );
          }
          if (["ExportNamedDeclaration", "ExportDefaultDeclaration"].includes(statement.type)) {
            if (!statement.declaration) return true;
            statement = statement.declaration;
          }
          return ["TSTypeAliasDeclaration", "TSInterfaceDeclaration"].includes(statement.type);
        }) && [...importedNames].every(
          (name) => exportedNames.has(name) || typeImportedNames.has(name)
        );
        if (declarationOnly) return;
        const lines = context.sourceCode.lines.length;
        if (lines > max) {
          context.report({
            loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
            messageId: "tooLong",
            data: { lines, max },
          });
        }
      },
    };
  },
};

const noDirectConsole = {
  meta: {
    type: "problem",
    docs: { description: "Disallow direct console output outside log adapters." },
    messages: {
      banned: "Use {{logger}} instead of console.{{method}}().",
    },
    schema: [
      {
        type: "object",
        properties: {
          allow: { type: "array", items: { type: "string" } },
          logger: { type: "string" },
        },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = context.options[0] ?? {};
    const allow = new Set(options.allow ?? []);
    const logger = options.logger ?? "the project logging helper";
    // The project's own log adapter -- the file that IS the console wrapper,
    // plus anything that must log before the rest of the infrastructure is
    // reachable -- is exempted with a glob override in the config, not with
    // a hardcoded list here. Test files are exempt in the rule because every
    // rule in this plugin treats them the same way.
    const filename = fileName(context);
    if (isTestFile(filename)) return {};
    const consoleAliases = new Set();
    const methodAliases = new Map();
    const resolveVariable = (node, name) => {
      let scope = context.sourceCode.getScope(node);
      while (scope) {
        if (scope.set.has(name)) return scope.set.get(name);
        scope = scope.upper;
      }
      return null;
    };
    const report = (node, method) => {
      if (!allow.has(method)) {
        context.report({ node, messageId: "banned", data: { logger, method } });
      }
    };
    const isConsole = (node) =>
      isConsoleObject(node) ||
      (node.type === "Identifier" && consoleAliases.has(resolveVariable(node, node.name)));
    return {
      VariableDeclarator(node) {
        if (!node.init) return;
        if (node.id.type === "Identifier" && isConsole(node.init)) {
          consoleAliases.add(resolveVariable(node, node.id.name));
        }
        if (node.id.type === "ObjectPattern" && isConsole(node.init)) {
          for (const property of node.id.properties) {
            if (property.type !== "Property") continue;
            const method = staticPropertyName({ computed: property.computed, property: property.key });
            if (method && BANNED_CONSOLE_METHODS.has(method) && property.value.type === "Identifier") {
              methodAliases.set(resolveVariable(property.value, property.value.name), method);
            }
          }
        }
        if (
          node.id.type === "Identifier" &&
          node.init.type === "MemberExpression" &&
          isConsole(node.init.object)
        ) {
          const method = staticPropertyName(node.init);
          if (method && BANNED_CONSOLE_METHODS.has(method)) {
            methodAliases.set(resolveVariable(node, node.id.name), method);
          }
        }
      },
      AssignmentExpression(node) {
        if (node.left.type === "Identifier" && isConsole(node.right)) {
          consoleAliases.add(resolveVariable(node, node.left.name));
        }
        if (
          node.left.type === "Identifier" &&
          node.right.type === "MemberExpression" &&
          isConsole(node.right.object)
        ) {
          const method = staticPropertyName(node.right);
          if (method && BANNED_CONSOLE_METHODS.has(method)) {
            methodAliases.set(resolveVariable(node, node.left.name), method);
          }
        }
      },
      MemberExpression(node) {
        if (!isConsole(node.object)) return;
        const method = staticPropertyName(node);
        // Método computado não dá para verificar: rejeita em vez de deixar passar.
        if (!method) report(node, "[computed]");
        else if (BANNED_CONSOLE_METHODS.has(method)) report(node, method);
      },
      CallExpression(node) {
        if (node.callee.type === "Identifier") {
          const variable = resolveVariable(node.callee, node.callee.name);
          if (methodAliases.has(variable)) report(node, methodAliases.get(variable));
        }
      },
    };
  },
};

const noDirectDataAccess = {
  meta: {
    type: "problem",
    docs: {
      description: "Keep the database client out of presentation layers.",
    },
    messages: {
      forbidden:
        "Do not import {{module}} from this layer; go through a repository or service instead.",
    },
    // modules and layers are both required with minItems 1. A rule that is
    // half-configured should fail loudly at config load, not quietly match
    // nothing forever.
    schema: [
      {
        type: "object",
        properties: {
          modules: { type: "array", items: { type: "string" }, minItems: 1 },
          layers: { type: "array", items: { type: "string" }, minItems: 1 },
          bindings: { type: "array", items: { type: "string" } },
          extensions: { type: "array", items: { type: "string" } },
        },
        required: ["modules", "layers"],
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const options = context.options[0] ?? {};
    const filename = fileName(context);
    const modules = new Set((options.modules ?? []).map((m) => canonicalModule(m, filename, context.cwd)));
    const layers = options.layers ?? [];
    const bindings = new Set(options.bindings ?? ["db"]);
    const extensions = options.extensions ?? [];
    if (isTestFile(filename)) return {};
    // Two independent ways a file counts as presentation: it sits under one
    // of the guarded paths, or it carries a guarded extension wherever it
    // lives. The extension branch exists because a component file is a
    // component regardless of which directory someone parked it in.
    const guarded =
      layers.some((layer) => filename.includes(layer)) ||
      extensions.some((extension) => filename.endsWith(extension));
    if (!guarded) return {};
    const check = (node, source, guardedBinding) => {
      if (!source || !guardedBinding) return;
      if (!modules.has(canonicalModule(source, filename, context.cwd))) return;
      context.report({ node, messageId: "forbidden", data: { module: source } });
    };
    return {
      ImportDeclaration(node) {
        check(
          node,
          sourceValue(node.source),
          node.specifiers.length === 0 || importsGuardedBinding(node, bindings)
        );
      },
      ExportAllDeclaration(node) {
        check(node, sourceValue(node.source), exportsGuardedBinding(node, bindings));
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node, sourceValue(node.source), exportsGuardedBinding(node, bindings));
      },
      ImportExpression(node) {
        check(node, sourceValue(node.source), true);
      },
    };
  },
};

module.exports = {
  maxLines,
  noDirectConsole,
  noDirectDataAccess,
};
