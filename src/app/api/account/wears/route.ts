import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { wearOperation } from '@/features/outfits/wear-operation';
async function handle(request: Request) {
  return wearOperation(request, await accountIdentity(), accountDatabase);
}
export const GET = handle;
export const POST = handle;
