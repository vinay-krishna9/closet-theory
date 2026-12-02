import { defineConfig } from '@playwright/test';
import base from './playwright.account-live.config';
export default defineConfig(base, {
  testDir: './tests/preferences-live',
  outputDir: 'preferences-live-results',
  globalSetup: './tests/preferences-live/setup.ts',
});
