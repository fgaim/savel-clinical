import { NextResponse } from 'next/server';

/** Standard `{ error, details? }` API error shape (same contract as savel-core). */
export function apiError(status: number, message: string, details?: Record<string, unknown>): NextResponse {
  const body: { error: string; details?: Record<string, unknown> } = { error: message };
  if (details) body.details = details;
  return NextResponse.json(body, { status });
}
