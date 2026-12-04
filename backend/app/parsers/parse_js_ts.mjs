import fs from "node:fs";
import { parse } from "@babel/parser";

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

function getPluginsForExtension(ext) {
  const lower = (ext || "").toLowerCase();
  const base = ["decorators-legacy", "importAttributes", "dynamicImport"];
  if (lower === ".ts" || lower === ".mts" || lower === ".cts") {
    return ["typescript", ...base];
  }
  if (lower === ".tsx") {
    return ["typescript", "jsx", ...base];
  }
  return ["jsx", ...base];
}

function classifyImportDeclaration(node) {
  const specifiers = node.specifiers || [];
  if (specifiers.length === 0) {
    return { dependencyType: "side_effect_import", names: [] };
  }

  let hasDefault = false;
  let hasNamespace = false;
  let hasNamed = false;
  const names = [];

  for (const spec of specifiers) {
    if (spec.type === "ImportDefaultSpecifier") {
      hasDefault = true;
      names.push(spec.local?.name || "default");
    } else if (spec.type === "ImportNamespaceSpecifier") {
      hasNamespace = true;
      names.push(`* as ${spec.local?.name || "ns"}`);
    } else if (spec.type === "ImportSpecifier") {
      hasNamed = true;
      const importedName =
        spec.imported?.name || spec.imported?.value || "unknown";
      const localName = spec.local?.name || importedName;
      names.push(
        importedName === localName ? importedName : `${importedName} as ${localName}`
      );
    }
  }

  const kindCount = [hasDefault, hasNamespace, hasNamed].filter(Boolean).length;
  let dependencyType = "named_import";
  if (kindCount > 1) {
    dependencyType = "mixed_import";
  } else if (hasDefault) {
    dependencyType = "default_import";
  } else if (hasNamespace) {
    dependencyType = "namespace_import";
  }

  return { dependencyType, names };
}

function extractDeclarationNames(decl) {
  if (!decl) return [];
  if (decl.id && decl.id.name) {
    return [decl.id.name];
  }
  if (decl.type === "VariableDeclaration" && Array.isArray(decl.declarations)) {
    const names = [];
    for (const d of decl.declarations) {
      collectBindingNames(d.id, names);
    }
    return names;
  }
  return [];
}

function collectBindingNames(pattern, out) {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      out.push(pattern.name);
      break;
    case "ObjectPattern":
      for (const prop of pattern.properties || []) {
        if (prop.type === "RestElement") {
          collectBindingNames(prop.argument, out);
        } else {
          collectBindingNames(prop.value, out);
        }
      }
      break;
    case "ArrayPattern":
      for (const elem of pattern.elements || []) {
        if (elem) collectBindingNames(elem, out);
      }
      break;
    case "AssignmentPattern":
      collectBindingNames(pattern.left, out);
      break;
    case "RestElement":
      collectBindingNames(pattern.argument, out);
      break;
    default:
      break;
  }
}

function walkAst(node, visitors) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) {
      walkAst(item, visitors);
    }
    return;
  }

  if (typeof node.type === "string") {
    const handler = visitors[node.type];
    if (handler) {
      handler(node);
    }
  }

  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "extra") {
      continue;
    }
    const child = node[key];
    if (child && typeof child === "object") {
      walkAst(child, visitors);
    }
  }
}

function parseSingleFile(entry) {
  let code;
  try {
    code = fs.readFileSync(entry.absPath, "utf8");
  } catch (err) {
    return {
      fileId: entry.fileId,
      relPath: entry.relPath,
      imports: [],
      exports: [],
      parseError: `Unable to read file: ${err.message}`,
    };
  }

  let ast;
  try {
    ast = parse(code, {
      sourceType: "unambiguous",
      plugins: getPluginsForExtension(entry.extension),
      allowImportExportEverywhere: true,
      allowReturnOutsideFunction: true,
    });
  } catch (err) {
    const line = err?.loc?.line ?? null;
    const col = err?.loc?.column ?? null;
    const locSuffix = line !== null ? ` (line ${line}${col !== null ? `:${col}` : ""})` : "";
    return {
      fileId: entry.fileId,
      relPath: entry.relPath,
      imports: [],
      exports: [],
      parseError: `Syntax error${locSuffix}: ${err.message}`,
    };
  }

  const imports = [];
  const exports = [];

  walkAst(ast.program, {
    ImportDeclaration(node) {
      if (!node.source || typeof node.source.value !== "string") return;
      const { dependencyType, names } = classifyImportDeclaration(node);
      imports.push({
        moduleSpecifier: node.source.value,
        dependencyType,
        specifiers: names,
        isTypeOnly: node.importKind === "type",
        line: node.loc?.start?.line ?? 1,
      });
    },

    ExportNamedDeclaration(node) {
      const line = node.loc?.start?.line ?? 1;
      const isTypeOnly = node.exportKind === "type";

      if (node.source && typeof node.source.value === "string") {
        const specNames = (node.specifiers || []).map((spec) => {
          const exported = spec.exported?.name || spec.exported?.value || "unknown";
          const local = spec.local?.name || spec.local?.value || exported;
          return local === exported ? exported : `${local} as ${exported}`;
        });
        imports.push({
          moduleSpecifier: node.source.value,
          dependencyType: "re_export",
          specifiers: specNames,
          isTypeOnly,
          line,
        });
        for (const spec of node.specifiers || []) {
          const exported = spec.exported?.name || spec.exported?.value;
          if (exported) {
            exports.push({
              name: exported,
              kind: isTypeOnly ? "type" : "re_export",
              line,
            });
          }
        }
        return;
      }

      if (node.declaration) {
        const names = extractDeclarationNames(node.declaration);
        for (const name of names) {
          exports.push({
            name,
            kind: isTypeOnly ? "type" : "named",
            line,
          });
        }
      }

      for (const spec of node.specifiers || []) {
        const exported = spec.exported?.name || spec.exported?.value;
        if (exported) {
          exports.push({
            name: exported,
            kind: isTypeOnly ? "type" : "named",
            line,
          });
        }
      }
    },

    ExportAllDeclaration(node) {
      const line = node.loc?.start?.line ?? 1;
      if (node.source && typeof node.source.value === "string") {
        const exportedName = node.exported?.name || "*";
        const spec = node.exported ? `* as ${exportedName}` : "*";
        imports.push({
          moduleSpecifier: node.source.value,
          dependencyType: "re_export_all",
          specifiers: [spec],
          isTypeOnly: node.exportKind === "type",
          line,
        });
        exports.push({
          name: spec,
          kind: "re_export",
          line,
        });
      }
    },

    ExportDefaultDeclaration(node) {
      const line = node.loc?.start?.line ?? 1;
      const declName = node.declaration?.id?.name || node.declaration?.name || null;
      exports.push({
        name: declName ? `default (${declName})` : "default",
        kind: "default",
        line,
      });
    },

    CallExpression(node) {
      const line = node.loc?.start?.line ?? 1;
      const args = node.arguments || [];
      if (args.length === 0 || args[0]?.type !== "StringLiteral") return;
      const specifier = args[0].value;

      if (node.callee?.type === "Import") {
        imports.push({
          moduleSpecifier: specifier,
          dependencyType: "dynamic_import",
          specifiers: [],
          isTypeOnly: false,
          line,
        });
      } else if (
        node.callee?.type === "Identifier" &&
        node.callee.name === "require"
      ) {
        imports.push({
          moduleSpecifier: specifier,
          dependencyType: "commonjs_require",
          specifiers: [],
          isTypeOnly: false,
          line,
        });
      }
    },
  });

  return {
    fileId: entry.fileId,
    relPath: entry.relPath,
    imports,
    exports,
    parseError: null,
  };
}

async function main() {
  const rawInput = await readStdin();
  const entries = JSON.parse(rawInput || "[]");
  const results = entries.map(parseSingleFile);
  process.stdout.write(JSON.stringify({ results }));
}

main().catch((err) => {
  process.stderr.write(err?.stack || String(err));
  process.exit(1);
});
