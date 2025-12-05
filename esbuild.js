const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/** @type {import('esbuild').BuildOptions} */
const baseConfig = {
  bundle: true,
  minify: production,
  sourcemap: !production,
  platform: 'node',
  target: 'node18',
  logLevel: 'info',
};

// Extension client bundle
const extensionConfig = {
  ...baseConfig,
  entryPoints: ['src/extension.ts'],
  outfile: 'out/extension.js',
  external: ['vscode'],
  format: 'cjs',
};

// Language server bundle
const serverConfig = {
  ...baseConfig,
  entryPoints: ['src/server.ts'],
  outfile: 'out/server.js',
  format: 'cjs',
};

async function build() {
  try {
    if (watch) {
      const extCtx = await esbuild.context(extensionConfig);
      const srvCtx = await esbuild.context(serverConfig);
      await Promise.all([extCtx.watch(), srvCtx.watch()]);
      console.log('Watching for changes...');
    } else {
      await Promise.all([
        esbuild.build(extensionConfig),
        esbuild.build(serverConfig),
      ]);
    }
  } catch (err) {
    console.error(err);
    process.exit(1);
  }
}

build();
