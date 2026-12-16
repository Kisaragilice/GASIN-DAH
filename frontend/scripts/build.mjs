import { build, context } from 'esbuild';

const watch = process.argv.includes('--watch');
const shared = {
  bundle: true,
  format: 'esm',
  target: ['es2020'],
  sourcemap: true,
  splitting: true,
  logLevel: 'info',
  // Three.js r160 di-vendor (vendor/three.module.min.js) dan di-impor dinamis
  // hanya oleh viewer 3D; alias ini memetakan import 'three' ke berkas vendor.
  // `splitting` membuat viewer3d + three menjadi chunk terpisah yang baru
  // diunduh saat pengguna membuka panel 3D.
  alias: { three: './vendor/three.module.min.js' },
  entryPoints: {
    app: 'src/main.ts',
    styles: 'src/styles/main.css',
  },
  outdir: 'dist',
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
};

if (watch) {
  const ctx = await context(shared);
  await ctx.watch();
  console.log('esbuild: menunggu perubahan…');
} else {
  await build(shared);
}
