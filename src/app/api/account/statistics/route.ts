import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { statisticsOperation } from '@/features/statistics/operation';
export async function GET(request: Request) {
  return statisticsOperation(request, await accountIdentity(), accountDatabase);
}
