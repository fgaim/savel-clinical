import IORedis from 'ioredis';
import { Queue } from 'bullmq';
import { config } from '@/lib/config';

let _redis: IORedis | null = null;

export function redis(): IORedis {
  if (!_redis) {
    _redis = new IORedis(config.redisUrl(), {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    });
  }
  return _redis;
}

export function bullConnection() {
  const u = new URL(config.redisUrl());
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password || undefined,
    maxRetriesPerRequest: null,
  };
}

export const QUEUE_NAMES = {
  ingest: 'clinical-ingest',
  rules: 'clinical-rules',
  extract: 'clinical-extract',
  eval: 'clinical-eval',
} as const;

const queues = new Map<string, Queue>();

export function getQueue(name: string): Queue {
  let q = queues.get(name);
  if (!q) {
    q = new Queue(name, { connection: bullConnection() });
    queues.set(name, q);
  }
  return q;
}

export async function enqueueRulesEvaluation(patientId?: string) {
  return getQueue(QUEUE_NAMES.rules).add('evaluate', { patientId: patientId ?? null });
}

export async function enqueueNoteExtraction(patientId?: string) {
  return getQueue(QUEUE_NAMES.extract).add('extract', { patientId: patientId ?? null });
}

export async function enqueueEvalRun(kind = 'full') {
  return getQueue(QUEUE_NAMES.eval).add('eval', { kind });
}
