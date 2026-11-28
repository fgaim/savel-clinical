/**
 * Runtime configuration. Secrets and infra come from process.env only; read them here,
 * not scattered through the code (savel-core convention).
 */
function env(name: string, fallback?: string): string {
  const v = process.env[name];
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing required env var ${name}`);
  }
  return v;
}

export const config = {
  appName: 'Savel Clinical',
  appUrl: () => env('CLINICAL_APP_URL', 'http://localhost:3200'),
  redisUrl: () => env('REDIS_URL', 'redis://localhost:6379'),
  /** Python sidecar: experimental risk model, PubMed ingestion, PDF text extraction. */
  pyUrl: () => env('CLINICAL_PY_URL', 'http://localhost:9281'),
  pdfUrl: () => env('CLINICAL_PDF_URL', 'http://localhost:9294'),
  /** Repo-level clinical configuration (rules, drugs, cohort, knowledge sources). */
  configDir: () => env('CLINICAL_CONFIG_DIR', ''),
  dataDir: () => env('CLINICAL_DATA_DIR', '/data'),
  llm: {
    enabled: () => env('CLINICAL_LLM_ENABLED', 'true') === 'true',
    apiUrl: () => env('CLINICAL_LLM_API_URL', 'http://localhost:9291/v1'),
    apiKey: () => env('CLINICAL_LLM_API_KEY', ''),
    primaryModel: () => env('CLINICAL_LLM_MODEL_PRIMARY', 'glm-5.3-flash'),
    writerModel: () => env('CLINICAL_LLM_MODEL_WRITER', 'glm-5.2'),
    fallbackModel: () => env('CLINICAL_LLM_MODEL_FALLBACK', 'deepseek-v4-flash'),
    /** LMGuard admin API (global spend). The master key can read it. */
    adminKey: () => env('LITELLM_MASTER_KEY', env('CLINICAL_LLM_API_KEY', '')),
  },
  email: {
    resendApiKey: () => env('CLINICAL_RESEND_API_KEY', ''),
    from: () => env('CLINICAL_EMAIL_FROM', 'Savel Clinical <noreply@clinical.savel.ai>'),
  },
  schedule: {
    weeklyBriefCron: () => env('CLINICAL_WEEKLY_BRIEF_CRON', '0 6 * * 1'),
    rulesCron: () => env('CLINICAL_RULES_CRON', '0 2 * * *'),
  },
  /**
   * Demo personas: signed-in staff may temporarily act as a synthetic account (Demo personas page,
   * lib/demo.ts). Never offered before sign-in. Off in real deployments.
   */
  demoPersonas: () => env('CLINICAL_DEMO_PERSONAS', 'true') === 'true',
  /** Accounts on this email domain are synthetic demo personas (except the configured first admin). */
  demoDomain: () => env('CLINICAL_DEMO_DOMAIN', 'clinical.savel.ai').toLowerCase(),
  adminEmail: () => env('CLINICAL_ADMIN_EMAIL', '').toLowerCase(),
};
