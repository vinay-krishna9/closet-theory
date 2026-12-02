import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { photoOperation } from '@/features/wardrobe/photo-operation';
export async function POST(request: Request) {
  return photoOperation(
    request,
    await accountIdentity(),
    accountDatabase,
    'cleanup',
  );
}
