/**
 * Runtime configuration. Secrets and infra come from process.env only; read them here,
 * not scattered through the code.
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
  appUrl: () => env('CLINICAL_APP_URL', 'http://localhost:3200'),
  redisUrl: () => env('REDIS_URL', 'redis://localhost:9299'),
  pyUrl: () => env('CLINICAL_PY_URL', 'http://localhost:9281'),
  pdfUrl: () => env('CLINICAL_PDF_URL', 'http://localhost:9294'),
  llm: {
    enabled: () => env('CLINICAL_LLM_ENABLED', 'true') === 'true',
    apiUrl: () => env('CLINICAL_LLM_API_URL', 'http://localhost:9291/v1'),
    apiKey: () => env('CLINICAL_LLM_API_KEY', env('LITELLM_MASTER_KEY', '')),
    primaryModel: () => env('CLINICAL_LLM_MODEL_PRIMARY', 'glm-5.3-flash'),
    writerModel: () => env('CLINICAL_LLM_MODEL_WRITER', 'glm-5.2'),
    fallbackModel: () => env('CLINICAL_LLM_MODEL_FALLBACK', 'deepseek-v4-flash'),
    adminKey: () => env('LITELLM_MASTER_KEY', env('CLINICAL_LLM_API_KEY', '')),
  },
  email: {
    resendApiKey: () => env('CLINICAL_RESEND_API_KEY', ''),
    from: () => env('CLINICAL_EMAIL_FROM', 'Savel Clinical <noreply@clinical.savel.ai>'),
  },
};
