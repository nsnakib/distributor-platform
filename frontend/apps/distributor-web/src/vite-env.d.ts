/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** FE-9.02 RUM collector URL (same-origin path or https URL). Unset: RUM is off. */
  readonly VITE_RUM_ENDPOINT?: string;
  /** Share of page loads that report Web Vitals, 0 to 1. Default 0.1. */
  readonly VITE_RUM_SAMPLE_RATE?: string;
}
