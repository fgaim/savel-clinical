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
  appUrl: () => env('ERENA_APP_URL', 'http://localhost:3100'),
  redisUrl: () => env('REDIS_URL', 'redis://localhost:6379'),
  collectorUrl: () => env('ERENA_COLLECTOR_URL', 'http://localhost:9181'),
  pdfUrl: () => env('ERENA_PDF_URL', 'http://localhost:9194'),
  /** Web search for the agents (fact-checks, Warsay): tavily, falling back to searxng; or searxng only (E198). */
  searchProvider: () => (env('ERENA_SEARCH_PROVIDER', 'tavily') === 'searxng' ? 'searxng' : 'tavily') as 'tavily' | 'searxng',
  /** Blank: the agents search with SearXNG only. */
  tavilyApiKey: () => env('ERENA_TAVILY_API_KEY', '').trim().split(/\s+/)[0] ?? '', // the key alone, should a comment follow it
  /** Phonon text to speech (OpenAI-style /v1/audio/speech); English only. */
  ttsUrl: () => env('ERENA_TTS_URL', 'http://localhost:9197/v1/audio/speech'),
  /** Where the worker writes brief recordings; the portal mounts it read-only. */
  audioDir: () => env('ERENA_AUDIO_DIR', '/audio'),
  dataDir: () => env('ERENA_DATA_DIR', '/data'),
  /** Publishing needs two people: whoever approved a draft cannot also publish it. */
  twoPersonRule: () => env('ERENA_TWO_PERSON_RULE', 'true') === 'true',
  /** Submit evidence URLs to the Wayback Machine (public archive). */
  waybackEnabled: () => env('ERENA_WAYBACK_ENABLED', 'true') === 'true',
  llm: {
    enabled: () => env('ERENA_LLM_ENABLED', 'true') === 'true',
    apiUrl: () => env('ERENA_LLM_API_URL', 'http://localhost:9191/v1'),
    apiKey: () => env('ERENA_LLM_API_KEY', ''),
    triageModel: () => env('ERENA_LLM_MODEL_TRIAGE', 'glm-5.3-flash'),
    writerModel: () => env('ERENA_LLM_MODEL_WRITER', 'glm-5.2'),
    fallbackModel: () => env('ERENA_LLM_MODEL_FALLBACK', 'deepseek-v4-flash'),
    /** LMGuard admin API (global spend). The master key can read it. */
    adminKey: () => env('LITELLM_MASTER_KEY', env('ERENA_LLM_API_KEY', '')),
  },
  email: {
    resendApiKey: () => env('ERENA_RESEND_API_KEY', ''),
    from: () => env('ERENA_EMAIL_FROM', 'erena.fyi <noreply@erena.fyi>'),
  },
  /** Web push (E158). Off unless both VAPID keys are set (`bunx web-push generate-vapid-keys`). */
  push: {
    publicKey: () => env('ERENA_VAPID_PUBLIC_KEY', ''),
    privateKey: () => env('ERENA_VAPID_PRIVATE_KEY', ''),
    subject: () => env('ERENA_VAPID_SUBJECT', 'mailto:noreply@erena.fyi'),
    enabled: () => !!env('ERENA_VAPID_PUBLIC_KEY', '') && !!env('ERENA_VAPID_PRIVATE_KEY', ''),
  },
  schedule: {
    /** Cron for the daily brief (UTC). */
    dailyBriefCron: () => env('ERENA_DAILY_BRIEF_CRON', '0 3 * * *'),
    weeklyBriefCron: () => env('ERENA_WEEKLY_BRIEF_CRON', '0 9 * * 5'),
  },
};
