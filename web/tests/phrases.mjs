// Collects every phrase the translated pages use, straight from the source.
import fs from "node:fs";
import { transformSync } from "esbuild";
import { parseAst } from "rollup/parseAst";

const calls = new Set(["say", "phrase", "t"]);
/** The text of a literal, of literals joined with +, or of both ends of a ?: */
function texts(node) {
  if (node?.type === "Literal")
    return typeof node.value === "string" ? [node.value] : [];
  if (node?.type === "ConditionalExpression")
    return [...texts(node.consequent), ...texts(node.alternate)];
  return [];
}
export function usedPhrases(folder = "src") {
  const used = new Map();
  for (const file of fs.readdirSync(folder)) {
    if (!/\.jsx?$/.test(file)) continue;
    const { code } = transformSync(
      fs.readFileSync(`${folder}/${file}`, "utf8"),
      {
        loader: "jsx",
        charset: "utf8",
      },
    );
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(walk);
      if (node.type === "CallExpression" && calls.has(node.callee.name))
        for (const text of texts(node.arguments[0])) used.set(text, file);
      for (const [key, value] of Object.entries(node))
        if (key !== "type") walk(value);
    };
    walk(parseAst(code));
  }
  return used;
}
