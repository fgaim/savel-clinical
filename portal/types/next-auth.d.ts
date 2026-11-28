import 'next-auth';

declare module 'next-auth' {
  interface Session {
    user: { id: string; role: string; email?: string | null; name?: string | null };
  }
}
