import pino from 'pino';

const root = pino({ level: process.env.LOG_LEVEL ?? 'info', base: { app: 'savel-clinical' } });

export function createLogger(module: string) {
  return root.child({ module });
}
