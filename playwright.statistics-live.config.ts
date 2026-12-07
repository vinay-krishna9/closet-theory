import { defineConfig } from '@playwright/test';
import base from './playwright.account-live.config';
export default defineConfig(base, {
  testDir: './tests/statistics-live',
  outputDir: 'statistics-live-results',
  globalSetup: './tests/statistics-live/setup.ts',
});
