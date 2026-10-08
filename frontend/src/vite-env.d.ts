// Types for Vite's import.meta.env
/// <reference types="vite/client" />

// Only the env vars declared below are allowed, so a typo is a type error instead of any
interface ViteTypeOptions {
  strictImportMetaEnv: unknown;
}

interface ImportMetaEnv {
  readonly VITE_API_URL?: string; // Backend base URL. Leave unset to use the same origin
}
