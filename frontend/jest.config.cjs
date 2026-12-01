module.exports = {
  testEnvironment: 'jsdom',
  testEnvironmentOptions: { customExportConditions: ['node', 'node-addons'] },
  transform: {
    '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.jest.json' }]
  },
  moduleNameMapper: {
    '^preact$': '<rootDir>/../node_modules/preact/dist/preact.js',
    '^preact/jsx-runtime$':
      '<rootDir>/../node_modules/preact/jsx-runtime/dist/jsxRuntime.js'
  }
};
