import { describe, expect, it } from 'vitest';
import {
  buildCleanProjectZip,
  isExportPathAllowed,
  REQUIRED_RELEASE_PATHS,
} from '../server/projectExport';

describe('ORBITINVEST GitHub Production ZIP Export', () => {
  it('blocks secrets, env files, build artifacts, backups, SQLite files, and archives while keeping .env.example', () => {
    expect(isExportPathAllowed('.env')).toBe(false);
    expect(isExportPathAllowed('.env.local')).toBe(false);
    expect(isExportPathAllowed('.env.production')).toBe(false);
    expect(isExportPathAllowed('node_modules/react/index.js')).toBe(false);
    expect(isExportPathAllowed('dist/index.html')).toBe(false);
    expect(isExportPathAllowed('backups/export.json')).toBe(false);
    expect(isExportPathAllowed('.git/config')).toBe(false);
    expect(isExportPathAllowed('.aistudio/meta.json')).toBe(false);
    expect(isExportPathAllowed('data/local.db')).toBe(false);
    expect(isExportPathAllowed('orbitinvest.zip')).toBe(false);
    expect(isExportPathAllowed('serviceAccountKey.json')).toBe(false);
    expect(isExportPathAllowed('private.pem')).toBe(false);

    expect(isExportPathAllowed('.env.example')).toBe(true);
    expect(isExportPathAllowed('.gitignore')).toBe(true);
    expect(isExportPathAllowed('package.json')).toBe(true);
    expect(isExportPathAllowed('render.yaml')).toBe(true);
    expect(isExportPathAllowed('firestore.rules')).toBe(true);
  });

  it('packages the complete latest project with official logo, 4 investor portraits, 8 strategies, Render & Firebase configs, and zero secrets', () => {
    const exported = buildCleanProjectZip(process.cwd());
    expect(exported.missingRequired).toEqual([]);
    expect(exported.fileCount).toBeGreaterThan(50);
    expect(exported.zipBytes).toBeGreaterThan(100_000);
    // Valid PKZIP local header magic signature PK\x03\x04
    expect(exported.zipBuffer.subarray(0, 4).toString('hex')).toBe('504b0304');

    const fileSet = new Set(exported.files);
    for (const reqPath of REQUIRED_RELEASE_PATHS) {
      expect(fileSet.has(reqPath)).toBe(true);
    }

    // Ensure no excluded or secret paths leaked into archive
    for (const rel of exported.files) {
      expect(rel).not.toMatch(/^\.env(?!\.example$)/);
      expect(rel).not.toMatch(/^node_modules\//);
      expect(rel).not.toMatch(/^dist\//);
      expect(rel).not.toMatch(/^backups\//);
      expect(rel).not.toMatch(/\.db$/i);
      expect(rel).not.toMatch(/\.zip$/i);
    }
  });
});
