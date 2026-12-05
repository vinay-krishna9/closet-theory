import { defineConfig } from '@playwright/test';
import base from './playwright.account-live.config';
export default defineConfig(base, {
  testDir: './tests/wears-live',
  outputDir: 'wears-live-results',
  globalSetup: './tests/wears-live/setup.ts',
});
