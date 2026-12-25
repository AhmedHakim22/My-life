// Runs on Supabase (Deno). See 20270103_arena_reminders.sql for what calls it.
import { remind } from './send.ts';

declare const Deno: { serve: (handler: (request: Request) => Promise<Response>) => void; env: { get: (name: string) => string | undefined } };

Deno.serve(request => remind(request, { url: Deno.env.get('SUPABASE_URL')!, key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')! }));
