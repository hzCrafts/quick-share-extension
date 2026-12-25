import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appName = 'QuickShare Safari';
const bundleId = 'io.github.hzcrafts.QuickShare-Safari';
const output = fileURLToPath(new URL('../.output/', import.meta.url));
const resources = join(output, 'safari-mv3');
const { version } = JSON.parse(readFileSync(join(resources, 'manifest.json'), 'utf8'));
const staging = mkdtempSync(join(tmpdir(), 'quickshare-safari-'));

function run(command, args) {
  execFileSync(command, args, { stdio: 'inherit' });
}

try {
  let packager = 'safari-web-extension-packager';
  try {
    execFileSync('xcrun', ['--find', packager], { stdio: 'ignore' });
  } catch {
    packager = 'safari-web-extension-converter';
  }
  const derived = join(staging, 'build');
  run('xcrun', [packager, resources, '--project-location', staging,
    '--app-name', appName, '--bundle-identifier', bundleId, '--swift',
    '--macos-only', '--copy-resources', '--no-open', '--no-prompt']);
  run('xcodebuild', [
    '-project', join(staging, appName, `${appName}.xcodeproj`),
    '-scheme', appName, '-configuration', 'Release', '-destination', 'platform=macOS',
    '-derivedDataPath', derived, '-quiet',
    'CODE_SIGN_IDENTITY=-', 'CODE_SIGN_STYLE=Manual', 'DEVELOPMENT_TEAM=',
    `MARKETING_VERSION=${version}`, 'build',
  ]);

  const app = join(derived, 'Build', 'Products', 'Release', `${appName}.app`);
  run('codesign', ['--verify', '--deep', '--strict', app]);

  const packageDir = join(output, 'safari-package');
  const packagedApp = join(packageDir, `${appName}.app`);
  mkdirSync(packageDir, { recursive: true });
  rmSync(packagedApp, { recursive: true, force: true });
  run('ditto', [app, packagedApp]);
  console.log(`QuickShare ${version} for Safari: ${packagedApp}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
