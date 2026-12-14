const { execFileSync } = require('node:child_process');
const { chmodSync, existsSync } = require('node:fs');
const { join } = require('node:path');

/**
 * Ad-hoc sign the assembled macOS app bundle (including bundled ffmpeg) before DMG/ZIP packaging.
 * Without an ad-hoc seal, Apple Silicon reports modified unsigned Electron bundles as "damaged"
 * and refuses to offer System Settings -> Privacy & Security -> Open Anyway.
 */
module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return;
  const appName = context.packager.appInfo.productFilename;
  const appPath = join(context.appOutDir, `${appName}.app`);
  const ffmpegPath = join(appPath, 'Contents', 'Resources', 'ffmpeg');

  if (existsSync(ffmpegPath)) {
    chmodSync(ffmpegPath, 0o755);
    execFileSync('codesign', ['--force', '--sign', '-', ffmpegPath], { stdio: 'inherit' });
  }
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { stdio: 'inherit' });
};
