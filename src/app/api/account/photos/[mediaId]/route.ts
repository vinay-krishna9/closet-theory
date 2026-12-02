import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { readPhoto } from '@/features/wardrobe/photo-operation';
export async function GET(
  request: Request,
  context: { params: Promise<{ mediaId: string }> },
) {
  return readPhoto(
    request,
    (await context.params).mediaId,
    await accountIdentity(),
    accountDatabase,
  );
}
