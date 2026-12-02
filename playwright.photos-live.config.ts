import { defineConfig } from '@playwright/test';
import base from './playwright.account-live.config';
export default defineConfig(base, {
  testDir: './tests/photos-live',
  outputDir: 'photos-live-results',
  globalSetup: './tests/photos-live/setup.ts',
});
