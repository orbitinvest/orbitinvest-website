import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const EXCLUDED_TOP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.aistudio',
  '.vitest',
  'backups',
  'data',
  'uploads',
]);

const EXCLUDED_FILE_PATTERNS: RegExp[] = [
  /^\.env$/i,
  /^\.env\.(?!example$).+/i,
  /\.db(?:-wal|-shm)?$/i,
  /\.zip$/i,
  /\.pem$/i,
  /\.key$/i,
  /serviceAccount.*\.json$/i,
  /firebase-adminsdk.*\.json$/i,
  /^\.DS_Store$/i,
];

export const REQUIRED_RELEASE_PATHS = [
  'package.json',
  'render.yaml',
  'server.ts',
  'server/routes.ts',
  'server/strategyMarketData.ts',
  'src/components/StrategyReferenceCard.tsx',
  'src/components/MajorInvestorsDirectory.tsx',
  'public/assets/aistudio/file_00000000167c8210828eaf2ed1ab5c8a_e3d10431.png',
  'src/assets/images/portrait_elon_musk_1796071826272.jpg',
  'src/assets/images/portrait_gwynne_shotwell_1796071827117.jpg',
  'src/assets/images/portrait_kimbal_musk_1796071827436.jpg',
  'src/assets/images/portrait_robyn_denholm_1796071828141.jpg',
  'firebase-applet-config.json',
  'firebase.json',
  '.firebaserc',
  'firestore.rules',
  'firestore.indexes.json',
  '.env.example',
  '.gitignore',
] as const;

export function isExportPathAllowed(relPosixPath: string): boolean {
  const normalized = relPosixPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.includes('..')) return false;
  const segments = normalized.split('/');
  if (EXCLUDED_TOP_DIRS.has(segments[0])) return false;
  const basename = segments[segments.length - 1];
  for (const seg of segments) {
    if (seg === 'node_modules' || seg === '.git') return false;
  }
  return !EXCLUDED_FILE_PATTERNS.some((re) => re.test(basename));
}

// Standard IEEE 802.3 CRC-32 table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(mtime: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, mtime.getFullYear());
  const dosTime =
    ((mtime.getHours() & 0x1f) << 11) |
    ((mtime.getMinutes() & 0x3f) << 5) |
    ((mtime.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((mtime.getMonth() + 1) & 0x0f) << 5) |
    (mtime.getDate() & 0x1f);
  return { dosTime, dosDate };
}

export interface ProjectZipExportResult {
  zipBuffer: Buffer;
  files: string[];
  fileCount: number;
  totalUncompressedBytes: number;
  zipBytes: number;
  missingRequired: string[];
}

function collectExportFiles(rootDir: string): Array<{ relPath: string; absPath: string; mtime: Date }> {
  const resolvedRoot = path.resolve(rootDir);
  const results: Array<{ relPath: string; absPath: string; mtime: Date }> = [];

  function walk(currentDir: string) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const absPath = path.resolve(currentDir, entry.name);
      if (!absPath.startsWith(resolvedRoot + path.sep)) continue;
      const relPosix = path.relative(resolvedRoot, absPath).split(path.sep).join('/');
      if (!isExportPathAllowed(relPosix)) continue;
      if (entry.isDirectory()) {
        walk(absPath);
      } else if (entry.isFile()) {
        const stat = fs.statSync(absPath);
        results.push({ relPath: relPosix, absPath, mtime: stat.mtime });
      }
    }
  }

  walk(resolvedRoot);
  return results;
}

/**
 * Builds a clean, secret-free PKZIP archive of the complete ORBITINVEST project
 * ready to extract directly into a GitHub repository connected to Render.
 * Uses only Node built-in fs/path/zlib (no shell execution or external binaries).
 */
export function buildCleanProjectZip(rootDir = process.cwd()): ProjectZipExportResult {
  const entries = collectExportFiles(rootDir);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  let totalUncompressedBytes = 0;

  for (const item of entries) {
    const raw = fs.readFileSync(item.absPath);
    totalUncompressedBytes += raw.length;
    const checksum = crc32(raw);
    const compressed = zlib.deflateRawSync(raw, { level: 6 });
    const useDeflate = compressed.length < raw.length;
    const payload = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const nameBuf = Buffer.from(item.relPath, 'utf8');
    const { dosTime, dosDate } = toDosTimeDate(item.mtime);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + payload.length;
  }

  const centralDirBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  const zipBuffer = Buffer.concat([...localParts, centralDirBuf, eocd]);
  const files = entries.map((e) => e.relPath);
  const fileSet = new Set(files);
  const missingRequired = REQUIRED_RELEASE_PATHS.filter((reqPath) => !fileSet.has(reqPath));

  return {
    zipBuffer,
    files,
    fileCount: files.length,
    totalUncompressedBytes,
    zipBytes: zipBuffer.length,
    missingRequired,
  };
}
