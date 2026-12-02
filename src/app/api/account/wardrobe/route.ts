import { accountIdentity } from '@/features/account/server';
import { accountDatabase } from '@/lib/supabase/server';
import { wardrobeOperation } from '@/features/wardrobe/account-operation';
import { cleanOwnerPhotos } from '@/features/wardrobe/photo-operation';
import { privateReply } from '@/features/account/profile-operation';
export async function GET(request: Request) {
  return wardrobeOperation(request, await accountIdentity(), accountDatabase);
}
export async function POST(request: Request) {
  const identity = await accountIdentity();
  const response = await wardrobeOperation(request, identity, accountDatabase);
  if (!response.ok || !identity) return response;
  try {
    const token = await identity.getToken();
    if (!token) return response;
    const cleanup = await cleanOwnerPhotos(
      accountDatabase(token),
      identity.userId,
    );
    if (cleanup.unavailable) return response;
    return privateReply(200, {
      ...(await response.json()),
      cleanupPending: cleanup.pending,
    });
  } catch {
    return response;
  }
}
