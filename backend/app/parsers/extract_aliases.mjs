import fs from "node:fs";
import path from "node:path";
import { parse } from "@babel/parser";

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.on("error", reject);
  });
}

function propKeyName(prop) {
  if (!prop || !prop.key) return null;
  if (prop.key.type === "Identifier") return prop.key.name;
  if (prop.key.type === "StringLiteral") return prop.key.value;
  return null;
}

function extractStaticPathExpr(node) {
  if (!node) return null;

  if (node.type === "StringLiteral") {
    return node.value;
  }

  // path.resolve(__dirname, 'src', ...) or resolve(__dirname, 'src')
  if (node.type === "CallExpression") {
    const callee = node.callee;
    const isResolve =
      (callee?.type === "Identifier" && callee.name === "resolve") ||
      (callee?.type === "MemberExpression" &&
        callee.property?.type === "Identifier" &&
        (callee.property.name === "resolve" || callee.property.name === "join"));

    if (isResolve) {
      const parts = [];
      for (const arg of node.arguments || []) {
        if (arg.type === "Identifier" && arg.name === "__dirname") {
          continue;
        }
        if (arg.type === "StringLiteral") {
          parts.push(arg.value);
        } else {
          return null;
        }
      }
      if (parts.length > 0) {
        return parts.join("/");
      }
    }

    // fileURLToPath(new URL('./src', import.meta.url))
    if (
      callee?.type === "Identifier" &&
      callee.name === "fileURLToPath" &&
      node.arguments?.[0]?.type === "NewExpression"
    ) {
      return extractStaticPathExpr(node.arguments[0]);
    }
  }

  // new URL('./src', import.meta.url)
  if (
    node.type === "NewExpression" &&
    node.callee?.type === "Identifier" &&
    node.callee.name === "URL" &&
    node.arguments?.[0]?.type === "StringLiteral"
  ) {
    return node.arguments[0].value;
  }

  return null;
}

function walkAst(node, visitor) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) walkAst(item, visitor);
    return;
  }
  if (typeof node.type === "string") {
    visitor(node);
  }
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "extra") continue;
    const child = node[key];
    if (child && typeof child === "object") walkAst(child, visitor);
  }
}

function extractFromConfigFile(entry) {
  let code;
  try {
    code = fs.readFileSync(entry.absPath, "utf8");
  } catch {
    return { relPath: entry.relPath, aliases: {} };
  }

  const ext = path.extname(entry.absPath).toLowerCase();
  const plugins = ext === ".ts" || ext === ".mts" || ext === ".cts" ? ["typescript"] : ["jsx"];

  let ast;
  try {
    ast = parse(code, {
      sourceType: "unambiguous",
      plugins,
      allowImportExportEverywhere: true,
    });
  } catch {
    return { relPath: entry.relPath, aliases: {} };
  }

  const aliases = {};

  walkAst(ast.program, (node) => {
    if (node.type !== "ObjectProperty") return;
    if (propKeyName(node) !== "alias") return;

    const val = node.value;
    if (val?.type === "ObjectExpression") {
      for (const prop of val.properties || []) {
        if (prop.type !== "ObjectProperty") continue;
        const key = propKeyName(prop);
        const target = extractStaticPathExpr(prop.value);
        if (key && target) {
          aliases[key] = target;
        }
      }
    } else if (val?.type === "ArrayExpression") {
      for (const elem of val.elements || []) {
        if (elem?.type !== "ObjectExpression") continue;
        let findVal = null;
        let replacementVal = null;
        for (const prop of elem.properties || []) {
          if (prop.type !== "ObjectProperty") continue;
          const k = propKeyName(prop);
          if (k === "find" && prop.value?.type === "StringLiteral") {
            findVal = prop.value.value;
          } else if (k === "replacement") {
            replacementVal = extractStaticPathExpr(prop.value);
          }
        }
        if (findVal && replacementVal) {
          aliases[findVal] = replacementVal;
        }
      }
    }
  });

  return { relPath: entry.relPath, aliases };
}

async function main() {
  const raw = await readStdin();
  const entries = JSON.parse(raw || "[]");
  const results = entries.map(extractFromConfigFile);
  process.stdout.write(JSON.stringify({ results }));
}

main().catch((err) => {
  process.stderr.write(err?.stack || String(err));
  process.exit(1);
});
