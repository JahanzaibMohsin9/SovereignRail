import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  { ignores: ["dist/", "public/"] },
  js.configs.recommended,
  {
    files: ["**/*.{js,jsx,mjs}"],
    languageOptions: {
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { "react-hooks": hooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      // `const { secret, ...rest }` is how this code leaves a field out.
      "no-unused-vars": [
        "error",
        { varsIgnorePattern: "^React$", ignoreRestSiblings: true },
      ],
    },
  },
  {
    // The build fills in the list of files to keep offline.
    files: ["src/sw.js"],
    languageOptions: { globals: { __FILES__: "readonly" } },
  },
];
