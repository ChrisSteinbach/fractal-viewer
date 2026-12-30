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
      "src/app/{scene,interactions}.ts",
      "src/app/{guide,picture}-scene*.ts",
      "src/points/points-scene*.ts",
      "src/solid/{solid-scene,voxel-material}.ts",
      "src/surface/surface-{scene,material}*.ts",
      "src/surface/surface-lighting-material.ts",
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

  // A part of the project calculates, and knows no package, no web page and no
  // app: here only the language's own names exist, and the two global ones below.
  // What does need the browser is named, file by file or by family.
  {
    files: ["src/!(app|browser)/*.ts"],
    ignores: [
      "**/*.test.ts",
      "src/distance/mesh-sdf-texture.ts",
      "src/flame/flame-{worker,gpu-adaptive-pass,gpu-backend,gpu-resources}.ts",
      "src/flame/flame-gpu-fake.fixture.ts",
      "src/glass/glass-{compute,device}.ts",
      "src/points/{cloud-generator,cloud-worker,points-scene*}.ts",
      "src/solid/{solid-scene,voxel-material,voxel-worker}.ts",
      "src/surface/real-light-{blur,compute,copy,floor,jobs,lit,motion,rays,view}.ts",
      "src/surface/surface-{compute,grid-worker,material,scene}*.ts",
      "src/surface/surface-{diagnostics,grid-pin,lighting-material}.ts",
      "src/surface/surface-{query,sampling}.ts",
    ],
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
              regex: "^(?!\\.\\.?/(?!app/))",
              message:
                "A part of the project uses no package and nothing of the app, so that it runs and is tested without them.",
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
