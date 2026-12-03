import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { preferenceOperation } from '@/features/outfits/preference-operation';
async function handle(request: Request) {
  return preferenceOperation(request, await accountIdentity(), accountDatabase);
}
export const GET = handle;
export const POST = handle;
