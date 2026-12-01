import { defineConfig } from "vite-plus";

export default defineConfig({
	pack: {
		entry: "src/index.ts",
		format: ["esm", "cjs"],
		fixedExtension: true,
		unbundle: true,
		target: "es2021",
		dts: { sourcemap: true },
		sourcemap: true,
	},
	fmt: {
		useTabs: true,
		printWidth: 80,
		sortPackageJson: false,
		ignorePatterns: ["*.md", "tests/**/*.json", "tests/**/*.xml"],
	},
	lint: {
		rules: {
			"no-param-reassign": "error",
			"no-unused-vars": ["warn", { args: "none" }],
		},
	},
});
