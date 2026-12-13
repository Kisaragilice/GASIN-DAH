import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const shared = {
  bundle: true,
  format: 'esm',
  target: ['es2020'],
  sourcemap: true,
  logLevel: 'info',
  entryPoints: {
    app: 'src/main.ts',
    styles: 'src/styles/main.css',
  },
  outdir: 'dist',
  entryNames: '[name]',
  assetNames: 'assets/[name]-[hash]',
};

if (watch) {
  const ctx = await context(shared);
  await ctx.watch();
  console.log('esbuild: menunggu perubahan…');
} else {
  await build(shared);
}
