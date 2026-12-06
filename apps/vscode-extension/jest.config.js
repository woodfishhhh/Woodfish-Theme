module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src', '<rootDir>/browser'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  transform: {
    '^.+[/\\\\]browser[/\\\\].+\\.ts$': [
      'ts-jest',
      { tsconfig: '<rootDir>/browser/tsconfig.test.json' },
    ],
    '^.+\\.ts$': 'ts-jest',
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  // Tests run against workspace package sources, so they never depend on a stale build.
  moduleNameMapper: {
    '^@woodfish/theme-core$': '<rootDir>/../../packages/theme-core/src/index.ts',
    '^@woodfish/renderer-runtime$': '<rootDir>/../../packages/renderer-runtime/src/index.ts',
    '^@woodfish/effects$': '<rootDir>/../../packages/effects/src/index.ts',
  },
  collectCoverageFrom: ['src/**/*.ts', '!src/**/*.d.ts'],
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov', 'html'],
};
