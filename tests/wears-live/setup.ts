import setupAccounts from '../account-live/setup';
import { readJournal, saveJournal } from '../account-live/fixtures';
export default async function setup() {
  if (process.env.WEAR_TEST_FIXTURES_APPROVED !== '1')
    throw new Error('Named test-project wear fixture approval is required.');
  await setupAccounts();
  const journal = await readJournal();
  journal.preferencesStarted = true;
  journal.wearsStarted = true;
  await saveJournal(journal);
}
