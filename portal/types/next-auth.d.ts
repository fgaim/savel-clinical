import 'next-auth';
import 'next-auth/jwt';

declare module 'next-auth' {
  interface Session {
    /** `realId`/`demoUntil` are set only while a signed-in person is demoing as a persona (lib/demo.ts). */
    user: { id: string; role: string; email?: string | null; name?: string | null; realId?: string; demoUntil?: number };
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id?: string;
    role?: string;
    realId?: string;
    realRole?: string;
    demoUntil?: number;
  }
}
