import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // Global ignores
  { ignores: ["dist/", "dev-dist/", "node_modules/", "scripts/out/"] },

  // Base JS recommended rules
  eslint.configs.recommended,

  // TypeScript type-checked rules
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // Project-wide rules
  {
    rules: {
      eqeqeq: ["error", "always"],
      "no-restricted-syntax": [
        "error",
        {
          selector: "AssignmentExpression[left.property.name='innerHTML']",
          message:
            "Use textContent or createElement instead of innerHTML to prevent XSS.",
        },
        {
          selector: "AssignmentExpression[left.property.name='outerHTML']",
          message:
            "Use textContent or createElement instead of outerHTML to prevent XSS.",
        },
        {
          selector: "CallExpression[callee.property.name='insertAdjacentHTML']",
          message:
            "Use textContent or createElement instead of insertAdjacentHTML to prevent XSS.",
        },
        {
          selector:
            "CallExpression[callee.property.name='write'][callee.object.name='document']",
          message:
            "Use textContent or createElement instead of document.write to prevent XSS.",
        },
      ],
      "no-param-reassign": "error",

      // TypeScript-specific
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "separate-type-imports" },
      ],
    },
  },

  // Three.js stays in the files that draw. The rest can be tested without it.
  {
    files: ["src/**/*.ts"],
    ignores: [
      "**/*.{test,fixture}.ts",
      "src/app/gpu-bench/**",
      "src/app/scene.ts",
      "src/app/{guide,picture,points,solid,surface}-scene*.ts",
      "src/app/surface-material*.ts",
      "src/app/{surface-lighting,voxel}-material.ts",
      "src/app/interactions.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^three($|/)",
              message:
                "Only the files that draw use Three.js. Hand this one the numbers it needs.",
            },
          ],
        },
      ],
    },
  },

  // The fractal core knows nothing of the app, of packages or of a web page:
  // here only the language's own names exist, and the two global ones below.
  {
    files: ["src/fractal/**/*.ts"],
    ignores: ["**/*.test.ts"],
    languageOptions: {
      parserOptions: { lib: ["es2022"] },
      globals: { crypto: "readonly", TextEncoder: "readonly" },
    },
    rules: {
      "no-undef": "error",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^(?!\\./)",
              message:
                "The fractal core imports only its own files, so that it runs and is tested without the app.",
            },
          ],
        },
      ],
    },
  },

  // Test file overrides
  {
    files: ["**/*.test.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-floating-promises": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
);
