import setupAccounts from '../account-live/setup';
import { readJournal, saveJournal } from '../account-live/fixtures';
export default async function setup() {
  if (process.env.PREFERENCE_TEST_FIXTURES_APPROVED !== '1')
    throw new Error(
      'Named test-project preference fixture approval is required.',
    );
  await setupAccounts();
  const journal = await readJournal();
  journal.preferencesStarted = true;
  await saveJournal(journal);
}
