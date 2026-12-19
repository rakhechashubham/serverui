import { StreamLanguage } from "@codemirror/language";
import type { Extension } from "@codemirror/state";

export type EditorLanguageSpec = {
  id: string;
  label: string;
  load: () => Promise<Extension>;
};

const PLAIN_TEXT: EditorLanguageSpec = {
  id: "plaintext",
  label: "Plain Text",
  load: async () => [],
};

const SHELL_SPEC: EditorLanguageSpec = {
  id: "shell",
  label: "Shell",
  load: async () => {
    const { shell } = await import("@codemirror/legacy-modes/mode/shell");
    return StreamLanguage.define(shell);
  },
};

const PROPERTIES_SPEC: EditorLanguageSpec = {
  id: "properties",
  label: "Config",
  load: async () => {
    const { properties } = await import("@codemirror/legacy-modes/mode/properties");
    return StreamLanguage.define(properties);
  },
};

const DOCKERFILE_SPEC: EditorLanguageSpec = {
  id: "dockerfile",
  label: "Dockerfile",
  load: async () => {
    const { dockerFile } = await import("@codemirror/legacy-modes/mode/dockerfile");
    return StreamLanguage.define(dockerFile);
  },
};

const MAKEFILE_SPEC: EditorLanguageSpec = {
  id: "makefile",
  label: "Makefile",
  load: async () => {
    const { shell } = await import("@codemirror/legacy-modes/mode/shell");
    return StreamLanguage.define(shell);
  },
};

const CMAKE_SPEC: EditorLanguageSpec = {
  id: "cmake",
  label: "CMake",
  load: async () => {
    const { cmake } = await import("@codemirror/legacy-modes/mode/cmake");
    return StreamLanguage.define(cmake);
  },
};

const NGINX_SPEC: EditorLanguageSpec = {
  id: "nginx",
  label: "Nginx",
  load: async () => {
    const { nginx } = await import("@codemirror/legacy-modes/mode/nginx");
    return StreamLanguage.define(nginx);
  },
};

const TOML_SPEC: EditorLanguageSpec = {
  id: "toml",
  label: "TOML",
  load: async () => {
    const { toml } = await import("@codemirror/legacy-modes/mode/toml");
    return StreamLanguage.define(toml);
  },
};

const RUBY_SPEC: EditorLanguageSpec = {
  id: "ruby",
  label: "Ruby",
  load: async () => {
    const { ruby } = await import("@codemirror/legacy-modes/mode/ruby");
    return StreamLanguage.define(ruby);
  },
};

const LUA_SPEC: EditorLanguageSpec = {
  id: "lua",
  label: "Lua",
  load: async () => {
    const { lua } = await import("@codemirror/legacy-modes/mode/lua");
    return StreamLanguage.define(lua);
  },
};

const PERL_SPEC: EditorLanguageSpec = {
  id: "perl",
  label: "Perl",
  load: async () => {
    const { perl } = await import("@codemirror/legacy-modes/mode/perl");
    return StreamLanguage.define(perl);
  },
};

const POWERSHELL_SPEC: EditorLanguageSpec = {
  id: "powershell",
  label: "PowerShell",
  load: async () => {
    const { powerShell } = await import("@codemirror/legacy-modes/mode/powershell");
    return StreamLanguage.define(powerShell);
  },
};

const DIFF_SPEC: EditorLanguageSpec = {
  id: "diff",
  label: "Diff",
  load: async () => {
    const { diff } = await import("@codemirror/legacy-modes/mode/diff");
    return StreamLanguage.define(diff);
  },
};

const EXTENSION_MAP: Record<string, EditorLanguageSpec> = {
  ts: {
    id: "typescript",
    label: "TypeScript",
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  },
  mts: {
    id: "typescript",
    label: "TypeScript",
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  },
  cts: {
    id: "typescript",
    label: "TypeScript",
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  },
  tsx: {
    id: "tsx",
    label: "TypeScript JSX",
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true, jsx: true }),
  },
  js: {
    id: "javascript",
    label: "JavaScript",
    load: async () => (await import("@codemirror/lang-javascript")).javascript(),
  },
  mjs: {
    id: "javascript",
    label: "JavaScript",
    load: async () => (await import("@codemirror/lang-javascript")).javascript(),
  },
  cjs: {
    id: "javascript",
    label: "JavaScript",
    load: async () => (await import("@codemirror/lang-javascript")).javascript(),
  },
  jsx: {
    id: "jsx",
    label: "JavaScript JSX",
    load: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  },
  json: {
    id: "json",
    label: "JSON",
    load: async () => (await import("@codemirror/lang-json")).json(),
  },
  jsonc: {
    id: "json",
    label: "JSON",
    load: async () => (await import("@codemirror/lang-json")).json(),
  },
  yml: {
    id: "yaml",
    label: "YAML",
    load: async () => (await import("@codemirror/lang-yaml")).yaml(),
  },
  yaml: {
    id: "yaml",
    label: "YAML",
    load: async () => (await import("@codemirror/lang-yaml")).yaml(),
  },
  xml: {
    id: "xml",
    label: "XML",
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  },
  svg: {
    id: "xml",
    label: "SVG",
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  },
  plist: {
    id: "xml",
    label: "XML",
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  },
  html: {
    id: "html",
    label: "HTML",
    load: async () => (await import("@codemirror/lang-html")).html(),
  },
  htm: {
    id: "html",
    label: "HTML",
    load: async () => (await import("@codemirror/lang-html")).html(),
  },
  css: {
    id: "css",
    label: "CSS",
    load: async () => (await import("@codemirror/lang-css")).css(),
  },
  scss: {
    id: "scss",
    label: "SCSS",
    load: async () => (await import("@codemirror/lang-css")).css(),
  },
  less: {
    id: "less",
    label: "Less",
    load: async () => (await import("@codemirror/lang-css")).css(),
  },
  md: {
    id: "markdown",
    label: "Markdown",
    load: async () => (await import("@codemirror/lang-markdown")).markdown(),
  },
  markdown: {
    id: "markdown",
    label: "Markdown",
    load: async () => (await import("@codemirror/lang-markdown")).markdown(),
  },
  mdx: {
    id: "markdown",
    label: "Markdown",
    load: async () => (await import("@codemirror/lang-markdown")).markdown(),
  },
  sql: {
    id: "sql",
    label: "SQL",
    load: async () => (await import("@codemirror/lang-sql")).sql(),
  },
  py: {
    id: "python",
    label: "Python",
    load: async () => (await import("@codemirror/lang-python")).python(),
  },
  pyw: {
    id: "python",
    label: "Python",
    load: async () => (await import("@codemirror/lang-python")).python(),
  },
  pyi: {
    id: "python",
    label: "Python",
    load: async () => (await import("@codemirror/lang-python")).python(),
  },
  go: {
    id: "go",
    label: "Go",
    load: async () => (await import("@codemirror/lang-go")).go(),
  },
  rs: {
    id: "rust",
    label: "Rust",
    load: async () => (await import("@codemirror/lang-rust")).rust(),
  },
  php: {
    id: "php",
    label: "PHP",
    load: async () => (await import("@codemirror/lang-php")).php(),
  },
  phtml: {
    id: "php",
    label: "PHP",
    load: async () => (await import("@codemirror/lang-php")).php(),
  },
  c: {
    id: "c",
    label: "C",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  h: {
    id: "c",
    label: "C Header",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  cpp: {
    id: "cpp",
    label: "C++",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  cc: {
    id: "cpp",
    label: "C++",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  cxx: {
    id: "cpp",
    label: "C++",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  hpp: {
    id: "cpp",
    label: "C++ Header",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  hxx: {
    id: "cpp",
    label: "C++ Header",
    load: async () => (await import("@codemirror/lang-cpp")).cpp(),
  },
  java: {
    id: "java",
    label: "Java",
    load: async () => (await import("@codemirror/lang-java")).java(),
  },
  sh: SHELL_SPEC,
  bash: SHELL_SPEC,
  zsh: SHELL_SPEC,
  ksh: SHELL_SPEC,
  fish: SHELL_SPEC,
  ps1: POWERSHELL_SPEC,
  psm1: POWERSHELL_SPEC,
  toml: TOML_SPEC,
  ini: { ...PROPERTIES_SPEC, id: "ini", label: "INI" },
  conf: PROPERTIES_SPEC,
  cfg: PROPERTIES_SPEC,
  cnf: PROPERTIES_SPEC,
  properties: { ...PROPERTIES_SPEC, label: "Properties" },
  env: { ...PROPERTIES_SPEC, id: "env", label: "Dotenv" },
  service: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  socket: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  timer: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  target: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  mount: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  unit: { ...PROPERTIES_SPEC, id: "systemd", label: "Systemd" },
  dockerfile: DOCKERFILE_SPEC,
  mk: MAKEFILE_SPEC,
  cmake: CMAKE_SPEC,
  nginx: NGINX_SPEC,
  rb: RUBY_SPEC,
  lua: LUA_SPEC,
  pl: PERL_SPEC,
  pm: PERL_SPEC,
  diff: DIFF_SPEC,
  patch: DIFF_SPEC,
  txt: PLAIN_TEXT,
  log: { id: "log", label: "Log", load: async () => [] },
  csv: { id: "csv", label: "CSV", load: async () => [] },
};

function baseNameLower(fileName: string) {
  return (fileName.split("/").pop() || fileName).toLowerCase();
}

export function getEditorLanguageSpec(fileName: string): EditorLanguageSpec {
  const normalizedPath = fileName.toLowerCase();
  const base = baseNameLower(fileName);

  if (base === "dockerfile" || base === "containerfile" || base.startsWith("dockerfile.")) {
    return DOCKERFILE_SPEC;
  }
  if (base === "makefile" || base === "gnumakefile") {
    return MAKEFILE_SPEC;
  }
  if (base === "cmakelists.txt") {
    return CMAKE_SPEC;
  }
  if (base === "nginx.conf" || (normalizedPath.includes("/nginx/") && base.endsWith(".conf"))) {
    return NGINX_SPEC;
  }
  if (base === ".env" || base.startsWith(".env.")) {
    return { ...PROPERTIES_SPEC, id: "env", label: "Dotenv" };
  }
  if (
    base === ".bashrc" ||
    base === ".bash_profile" ||
    base === ".zshrc" ||
    base === ".zprofile" ||
    base === ".profile" ||
    base === ".ashrc"
  ) {
    return SHELL_SPEC;
  }
  if (
    base === ".gitignore" ||
    base === ".dockerignore" ||
    base === ".npmignore" ||
    base === ".eslintignore" ||
    base === ".prettierignore"
  ) {
    return { ...SHELL_SPEC, id: "ignore", label: "Ignore" };
  }
  if (base === "gemfile" || base === "rakefile" || base === "vagrantfile" || base === "podfile") {
    return RUBY_SPEC;
  }
  if (
    base === "hosts" ||
    base === "fstab" ||
    base === "crontab" ||
    base === "os-release" ||
    base === "sudoers"
  ) {
    return PROPERTIES_SPEC;
  }

  const dot = base.lastIndexOf(".");
  if (dot > 0) {
    const ext = base.slice(dot + 1);
    const match = EXTENSION_MAP[ext];
    if (match) return match;
  }

  return PLAIN_TEXT;
}

export function getLanguageLabel(fileName: string): string {
  return getEditorLanguageSpec(fileName).label;
}

export async function loadEditorLanguage(fileName: string): Promise<Extension> {
  return getEditorLanguageSpec(fileName).load();
}
