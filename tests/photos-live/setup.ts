import setupAccounts from '../account-live/setup';
import { readJournal, saveJournal } from '../account-live/fixtures';
export default async function setup() {
  if (process.env.PHOTO_TEST_FIXTURES_APPROVED !== '1')
    throw new Error(
      'Explicit named test-project media fixture approval is required.',
    );
  await setupAccounts();
  const journal = await readJournal();
  journal.photosStarted = true;
  await saveJournal(journal);
}
