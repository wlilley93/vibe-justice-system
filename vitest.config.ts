import {defineConfig} from 'vitest/config';

// Private custody/replay trees under .court may contain archived test files.
// They are evidence, not additional members of this jurisdiction's suite.
export default defineConfig({test:{include:['test/**/*.test.ts']}});
