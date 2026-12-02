/**
 * Mocha root hook: silences console.log during tests so application logging
 * (LoggerService) doesn't drown out the reporter output.
 * Set TEST_LOGS=1 to see application logs while debugging.
 */
const original = console.log;

export const mochaHooks = {
  beforeAll() {
    if (!process.env.TEST_LOGS) {
      console.log = () => {
        // intentionally silent
      };
    }
  },
  afterAll() {
    console.log = original;
  }
};
