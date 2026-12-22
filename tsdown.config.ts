import { defineConfig, type UserConfig } from 'tsdown'

/** The module id used by the DSH Web shell's client module loader. */
const PACKAGE_NAME = '@mosaicaccount/dsh-advisor'

/**
 * Modules that the Web shell already owns. Keeping these as `require(...)` calls
 * lets this plugin share the shell's React and JSX runtime instances.
 *
 * The client imports every DSH package as a type only. A value import from one
 * of those packages would be bundled here and create a second copy of its code,
 * so the external list deliberately contains only React.
 */
const CLIENT_EXTERNALS = new Set(['react', 'react/jsx-runtime'])

/** Node-side half loaded by Cordis. All dependencies are inlined. */
const host: UserConfig = {
  name: PACKAGE_NAME,
  entry: { index: 'src/index.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2023',
  fixedExtension: false,
  dts: false,
  clean: false,
  deps: {
    neverBundle: () => false,
    alwaysBundle: () => true,
  },
}

/** Browser half in the DSH dynamic client-module format. */
const client: UserConfig = {
  name: `${PACKAGE_NAME}/client`,
  entry: { client: 'src/client/index.tsx' },
  outDir: 'lib',
  format: ['cjs'],
  platform: 'browser',
  target: 'es2023',
  dts: false,
  sourcemap: true,
  clean: false,
  deps: {
    neverBundle: (specifier: string) => CLIENT_EXTERNALS.has(specifier),
    alwaysBundle: (specifier: string) => !CLIENT_EXTERNALS.has(specifier),
  },
  inputOptions: {
    platform: 'browser',
    resolve: {
      conditionNames: ['production', 'browser', 'import', 'module', 'default'],
    },
  },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  outputOptions: {
    entryFileNames: 'client.js',
    sourcemapExcludeSources: false,
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PACKAGE_NAME)}, factory: (require) => {`,
    footer: 'return module.exports; } });',
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

export default defineConfig([host, client])
