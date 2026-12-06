import setupAccounts from '../account-live/setup';
import { readJournal, saveJournal } from '../account-live/fixtures';
export default async function setup() {
  if (process.env.STATISTICS_TEST_FIXTURES_APPROVED !== '1')
    throw new Error(
      'Named test-project statistics/media fixture approval is required.',
    );
  await setupAccounts();
  const journal = await readJournal();
  journal.wearsStarted = true;
  journal.preferencesStarted = true;
  journal.photosStarted = true;
  await saveJournal(journal);
}
