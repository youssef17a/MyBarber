import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, PUBLIC_BASE_URL, PUBLIC_HTTPS_PORT, SERVER_DOMAIN, UPLOADS_DIR } from './config.ts';
import { DB_PATH, db, reopenDatabase } from './db.ts';

interface TarEntry {
  name: string;
  data: Buffer;
  mtime?: Date;
}

const MAX_RESTORE_GZIP_BYTES = 150 * 1024 * 1024;
const MAX_RESTORE_UNCOMPRESSED_BYTES = 350 * 1024 * 1024;
const MAX_TAR_ENTRIES = 5000;

function encodeOctal(value: number, width: number): string {
  return value.toString(8).padStart(width - 1, '0') + '\0';
}

function buildTarHeader(entryPath: string, size: number, mtimeSec: number): Buffer {
  const header = Buffer.alloc(512, 0);
  const cleanName = entryPath.replace(/^\/+/, '');
  let namePart = cleanName;
  let prefixPart = '';

  if (Buffer.byteLength(cleanName, 'utf8') > 100) {
    const slashIdx = cleanName.lastIndexOf('/');
    if (slashIdx > 0 && slashIdx < 155 && Buffer.byteLength(cleanName.slice(slashIdx + 1), 'utf8') <= 100) {
      prefixPart = cleanName.slice(0, slashIdx);
      namePart = cleanName.slice(slashIdx + 1);
    } else {
      throw new Error(`Ruta demasiado larga en backup: ${cleanName}`);
    }
  }

  header.write(namePart, 0, 100, 'utf8');
  header.write(encodeOctal(0o644, 8), 100, 8, 'ascii');
  header.write(encodeOctal(0, 8), 108, 8, 'ascii');
  header.write(encodeOctal(0, 8), 116, 8, 'ascii');
  header.write(encodeOctal(size, 12), 124, 12, 'ascii');
  header.write(encodeOctal(mtimeSec, 12), 136, 12, 'ascii');
  header.fill(0x20, 148, 156); // checksum placeholder spaces
  header.write('0', 156, 1, 'ascii'); // regular file
  header.write('ustar\0', 257, 6, 'ascii');
  header.write('00', 263, 2, 'ascii');
  header.write('mybarber', 265, 8, 'ascii');
  header.write('mybarber', 297, 8, 'ascii');
  if (prefixPart) {
    header.write(prefixPart, 345, 155, 'utf8');
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) {
    checksum += header[i];
  }
  header.write(checksum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return header;
}

export function createTarGzBuffer(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = [];
  for (const entry of entries) {
    const mtimeSec = Math.floor((entry.mtime?.getTime() || Date.now()) / 1000);
    const header = buildTarHeader(entry.name, entry.data.length, mtimeSec);
    chunks.push(header);
    if (entry.data.length > 0) {
      chunks.push(entry.data);
      const remainder = entry.data.length % 512;
      if (remainder !== 0) {
        chunks.push(Buffer.alloc(512 - remainder, 0));
      }
    }
  }
  // End of archive (two 512-byte zero blocks)
  chunks.push(Buffer.alloc(1024, 0));
  const tarBuffer = Buffer.concat(chunks);
  return zlib.gzipSync(tarBuffer, { level: 6 });
}

function normalizeSafeTarPath(rawPath: string): string | null {
  const cleaned = rawPath.replace(/\0/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
  if (!cleaned || cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) {
    return null;
  }
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length === 0 || parts.some((p) => p === '..' || p === '.')) {
    return null;
  }
  return parts.join('/');
}

export function extractTarGzEntries(gzipBuffer: Buffer): TarEntry[] {
  if (gzipBuffer.length > MAX_RESTORE_GZIP_BYTES) {
    throw new Error('El archivo de copia supera el límite máximo permitido (150 MB).');
  }
  if (gzipBuffer.length < 4 || gzipBuffer[0] !== 0x1f || gzipBuffer[1] !== 0x8b) {
    throw new Error('El archivo subido no es un paquete .tar.gz válido.');
  }

  const tarBuffer = zlib.gunzipSync(gzipBuffer, { maxOutputLength: MAX_RESTORE_UNCOMPRESSED_BYTES });
  const entries: TarEntry[] = [];
  let offset = 0;

  while (offset + 512 <= tarBuffer.length) {
    const header = tarBuffer.subarray(offset, offset + 512);
    offset += 512;

    if (header.every((b) => b === 0)) {
      break;
    }
    if (entries.length >= MAX_TAR_ENTRIES) {
      throw new Error('El archivo contiene demasiadas entradas para restaurar de forma segura.');
    }

    const nameStr = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefixStr = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = prefixStr ? `${prefixStr}/${nameStr}` : nameStr;
    const sizeStr = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = Number.parseInt(sizeStr || '0', 8);
    const typeFlag = String.fromCharCode(header[156] || 48);

    if (!Number.isFinite(size) || size < 0 || offset + size > tarBuffer.length) {
      throw new Error('Archivo tar corrupto o truncado.');
    }

    const data = size > 0 ? Buffer.from(tarBuffer.subarray(offset, offset + size)) : Buffer.alloc(0);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    // Ignore directories and PAX metadata headers; reject symlinks/special devices
    if (typeFlag === '5' || typeFlag === 'x' || typeFlag === 'g') {
      continue;
    }
    if (typeFlag !== '0' && typeFlag !== '\0') {
      throw new Error(`Tipo de entrada no permitido en backup (${typeFlag}).`);
    }

    const safeName = normalizeSafeTarPath(fullName);
    if (!safeName) {
      throw new Error(`Ruta insegura detectada en backup: ${fullName}`);
    }

    entries.push({ name: safeName, data });
  }

  return entries;
}

function collectFilesRecursively(dir: string, prefix: string): Array<{ relPath: string; absPath: string; size: number; mtime: Date }> {
  if (!fs.existsSync(dir)) return [];
  const results: Array<{ relPath: string; absPath: string; size: number; mtime: Date }> = [];
  const baseResolved = path.resolve(dir);

  const walk = (currentDir: string) => {
    const items = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const item of items) {
      if (item.isSymbolicLink()) continue;
      const fullPath = path.resolve(currentDir, item.name);
      if (!fullPath.startsWith(baseResolved + path.sep)) continue;
      if (item.isDirectory()) {
        walk(fullPath);
      } else if (item.isFile()) {
        const stat = fs.statSync(fullPath);
        const rel = path.relative(baseResolved, fullPath).replace(/\\/g, '/');
        results.push({
          relPath: `${prefix}/${rel}`,
          absPath: fullPath,
          size: stat.size,
          mtime: stat.mtime,
        });
      }
    }
  };

  walk(baseResolved);
  return results;
}

const LOGICAL_EXPORT_TABLES = [
  'platform_settings',
  'subscription_plans',
  'commission_rules',
  'email_templates',
  'users',
  'barbershops',
  'branches',
  'professionals',
  'employees',
  'services',
  'seats',
  'schedules',
  'schedule_blocks',
  'bookings',
  'waitlist_entries',
  'portfolio_items',
  'reviews',
  'favorites',
  'promotions',
  'barbershop_bonuses',
  'payments',
  'media_reports',
  'notifications',
  'chat_threads',
  'chat_messages',
  'gdpr_consent_logs',
  'platform_invitations',
  'audit_logs',
] as const;

export function buildLogicalJsonExport(): Record<string, unknown> {
  const tables: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};

  for (const table of LOGICAL_EXPORT_TABLES) {
    try {
      const rows = db.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
      if (table === 'users') {
        tables[table] = rows.map(({ password_hash: _pw, ...safeUser }) => safeUser);
      } else {
        tables[table] = rows;
      }
      counts[table] = rows.length;
    } catch {
      tables[table] = [];
      counts[table] = 0;
    }
  }

  return {
    format: 'mybarber-logical-backup-v1',
    exportedAt: new Date().toISOString(),
    domain: SERVER_DOMAIN,
    httpsPort: PUBLIC_HTTPS_PORT,
    appUrl: PUBLIC_BASE_URL,
    counts,
    tables,
  };
}

export function getBackupInventory() {
  const dbStat = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH) : { size: 0, mtime: new Date() };
  const uploadFiles = collectFilesRecursively(UPLOADS_DIR, 'uploads');
  const uploadsBytes = uploadFiles.reduce((acc, f) => acc + f.size, 0);

  const countOf = (sql: string): number => {
    try {
      return (db.prepare(sql).get() as { c: number } | undefined)?.c || 0;
    } catch {
      return 0;
    }
  };

  return {
    dbBytes: dbStat.size,
    dbUpdatedAt: dbStat.mtime.toISOString(),
    uploadsCount: uploadFiles.length,
    uploadsBytes,
    counts: {
      users: countOf('SELECT COUNT(*) as c FROM users'),
      barbershops: countOf("SELECT COUNT(*) as c FROM barbershops WHERE status = 'active'"),
      professionals: countOf('SELECT COUNT(*) as c FROM professionals'),
      bookings: countOf('SELECT COUNT(*) as c FROM bookings'),
      portfolioItems: countOf('SELECT COUNT(*) as c FROM portfolio_items'),
      reviews: countOf('SELECT COUNT(*) as c FROM reviews'),
    },
    seoUrlsCount:
      4 +
      countOf("SELECT COUNT(*) as c FROM barbershops WHERE status = 'active' AND COALESCE(approval_status, 'approved') = 'approved'") +
      countOf("SELECT COUNT(*) as c FROM professionals p JOIN users u ON u.id = p.user_id WHERE u.is_active = 1 AND COALESCE(p.approval_status, 'approved') = 'approved'"),
  };
}

export function createFullBackupArchive(platformSettings: Record<string, string>): {
  buffer: Buffer;
  filename: string;
  manifest: Record<string, unknown>;
} {
  const tmpSnapshotPath = path.join(os.tmpdir(), `mybarber-snapshot-${crypto.randomUUID()}.db`);
  try {
    // Atomic consistent snapshot of SQLite WAL database
    const escapedPath = tmpSnapshotPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escapedPath}'`);
    const dbBuffer = fs.readFileSync(tmpSnapshotPath);
    const dbSha256 = crypto.createHash('sha256').update(dbBuffer).digest('hex');

    const uploadFiles = collectFilesRecursively(UPLOADS_DIR, 'uploads');
    const uploadsBytes = uploadFiles.reduce((acc, f) => acc + f.size, 0);
    const logicalExport = buildLogicalJsonExport();
    const logicalBuffer = Buffer.from(JSON.stringify(logicalExport, null, 2), 'utf8');

    const domain = platformSettings.server_domain || SERVER_DOMAIN;
    const httpsPort = platformSettings.public_https_port || String(PUBLIC_HTTPS_PORT);
    const appUrl = platformSettings.app_url || PUBLIC_BASE_URL;

    const manifest = {
      format: 'mybarber-full-backup-v1',
      createdAt: new Date().toISOString(),
      domain,
      httpsPort,
      appUrl,
      dbFile: 'data/mybarber.db',
      dbBytes: dbBuffer.length,
      dbSha256,
      uploadsCount: uploadFiles.length,
      uploadsBytes,
      counts: (logicalExport.counts as Record<string, number>) || {},
    };

    const migrationNotes = [
      `MYBARBER - Copia de seguridad completa (${domain})`,
      `Generada: ${manifest.createdAt}`,
      `Base de datos SQLite: data/mybarber.db (${dbBuffer.length} bytes, SHA-256: ${dbSha256})`,
      `Archivos multimedia (/uploads): ${uploadFiles.length} archivos (${uploadsBytes} bytes)`,
      '',
      'IMPORTANTE SEGURIDAD:',
      '- Este archivo descargado desde el panel NO incluye claves privadas (.env / SESSION_SECRET / STRIPE_SECRET_KEY).',
      '- Al migrar a otro servidor Ubuntu, copia también .env y data/.session_secret por SSH/SCP de forma cifrada.',
      '',
      'RESTAURAR EN UN NUEVO SERVIDOR UBUNTU:',
      `1. Instala MYBARBER en el servidor destino: sudo ./install.sh --domain ${domain} --https-port ${httpsPort}`,
      '2. Copia este .tar.gz al servidor destino (scp mybarber-backup-*.tar.gz usuario@nuevo-srv:/tmp/)',
      '3. Ejecuta: sudo /opt/mybarber/deploy/restore.sh /tmp/mybarber-backup-*.tar.gz',
      '4. Copia tu .env original si deseas mantener SESSION_SECRET y claves SMTP/Stripe.',
      '5. Cambia el registro DNS A de mybarber.es hacia la IP del nuevo servidor.',
      '',
    ].join('\n');

    const entries: TarEntry[] = [
      { name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
      { name: 'README-MIGRACION.txt', data: Buffer.from(migrationNotes, 'utf8') },
      { name: 'data/mybarber.db', data: dbBuffer },
      { name: 'database-export.json', data: logicalBuffer },
      ...uploadFiles.map((f) => ({
        name: f.relPath,
        data: fs.readFileSync(f.absPath),
        mtime: f.mtime,
      })),
    ];

    const buffer = createTarGzBuffer(entries);
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
    const filename = `mybarber-backup-${stamp}.tar.gz`;
    return { buffer, filename, manifest };
  } finally {
    try {
      if (fs.existsSync(tmpSnapshotPath)) fs.unlinkSync(tmpSnapshotPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

export function restoreFromBackupArchive(gzipBuffer: Buffer): {
  restoredDbBytes: number;
  restoredUploadsCount: number;
  safetyBackupFilename: string;
} {
  const entries = extractTarGzEntries(gzipBuffer);
  const dbEntry = entries.find((e) => e.name === 'data/mybarber.db' || e.name === 'mybarber.db');
  if (!dbEntry) {
    throw new Error('El backup no contiene el archivo de base de datos data/mybarber.db.');
  }

  const magic = dbEntry.data.subarray(0, 16).toString('utf8');
  if (magic !== 'SQLite format 3\0') {
    throw new Error('El archivo data/mybarber.db no tiene una cabecera SQLite válida.');
  }

  // Validate SQLite integrity & required tables in an isolated temporary file before touching live DB
  const tmpCheckDb = path.join(os.tmpdir(), `mybarber-restore-check-${crypto.randomUUID()}.db`);
  try {
    fs.writeFileSync(tmpCheckDb, dbEntry.data);
    const probe = new DatabaseSync(tmpCheckDb, { readOnly: true });
    try {
      const checkTables = probe
        .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'barbershops', 'bookings', 'platform_settings')`)
        .all() as Array<{ name: string }>;
      if (checkTables.length < 4) {
        throw new Error('La base de datos del backup no corresponde al esquema de MYBARBER.');
      }
      const integrity = probe.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
      if (integrity?.quick_check !== 'ok') {
        throw new Error('La comprobación de integridad SQLite falló.');
      }
    } finally {
      probe.close();
    }
  } finally {
    try {
      if (fs.existsSync(tmpCheckDb)) fs.unlinkSync(tmpCheckDb);
    } catch {
      // ignore
    }
  }

  // Automatic pre-restore safety snapshot inside data/backups
  const backupsDir = path.join(DATA_DIR, 'backups');
  if (!fs.existsSync(backupsDir)) {
    fs.mkdirSync(backupsDir, { recursive: true });
  }
  const currentConfigRows = db.prepare('SELECT key, value FROM platform_settings').all() as Array<{ key: string; value: string }>;
  const currentCfg: Record<string, string> = {};
  for (const r of currentConfigRows) currentCfg[r.key] = r.value;
  const safety = createFullBackupArchive(currentCfg);
  const safetyName = `pre-restore-${safety.filename}`;
  fs.writeFileSync(path.join(backupsDir, safetyName), safety.buffer, { mode: 0o600 });

  // Restore SQLite file atomically after closing current handle
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  } catch {
    // ignore
  }
  try {
    db.close();
  } catch {
    // ignore
  }
  for (const suffix of ['-wal', '-shm']) {
    const sidecar = `${DB_PATH}${suffix}`;
    if (fs.existsSync(sidecar)) {
      fs.unlinkSync(sidecar);
    }
  }
  fs.writeFileSync(DB_PATH, dbEntry.data);
  reopenDatabase();

  // Restore uploads confined strictly within UPLOADS_DIR
  const uploadsResolved = path.resolve(UPLOADS_DIR);
  const uploadEntries = entries.filter((e) => e.name.startsWith('uploads/'));
  let restoredUploadsCount = 0;
  for (const up of uploadEntries) {
    const rel = up.name.slice('uploads/'.length);
    if (!rel) continue;
    const targetPath = path.resolve(uploadsResolved, rel);
    if (!targetPath.startsWith(uploadsResolved + path.sep)) {
      throw new Error(`Ruta de subida no permitida: ${up.name}`);
    }
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, up.data);
    restoredUploadsCount++;
  }

  return {
    restoredDbBytes: dbEntry.data.length,
    restoredUploadsCount,
    safetyBackupFilename: safetyName,
  };
}
