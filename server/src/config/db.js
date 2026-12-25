import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { env } from './env.js';

let memoryReplSet = null;
let dbMode = 'external';

export function getDbMode() {
  return dbMode;
}

function ensureWindowsVcRuntimeInPath() {
  if (process.platform !== 'win32') return;
  const sysDll = path.join(process.env.WINDIR || 'C:\\Windows', 'System32', 'vcruntime140_1.dll');
  if (fs.existsSync(sysDll)) return;

  // Fallback to common Microsoft app folders that already bundle VC++ runtime DLLs
  // (read-only PATH addition for the child mongod process; never modifies system files).
  const candidateDirs = [
    path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'PCHealthCheck'),
    path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'Microsoft OneDrive'),
    path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'WindowsApps'),
  ];

  for (const dir of candidateDirs) {
    try {
      if (
        fs.existsSync(path.join(dir, 'vcruntime140.dll')) &&
        fs.existsSync(path.join(dir, 'vcruntime140_1.dll')) &&
        fs.existsSync(path.join(dir, 'msvcp140.dll'))
      ) {
        if (!String(process.env.PATH || '').includes(dir)) {
          process.env.PATH = `${dir}${path.delimiter}${process.env.PATH || ''}`;
        }
        return;
      }
    } catch {
      // ignore permission errors scanning candidate dirs
    }
  }
}

export async function connectDatabase() {
  mongoose.set('strictQuery', true);

  let uri = env.mongoUri.trim();

  if (!uri) {
    // Zero-config real MongoDB replica set so ACID multi-document transactions
    // and unique indexes work identically to MongoDB Atlas / production.
    ensureWindowsVcRuntimeInPath();
    console.log('[DB] MONGODB_URI not set — starting local MongoMemoryReplSet...');
    try {
      memoryReplSet = await MongoMemoryReplSet.create({
        replSet: {
          count: 1,
          storageEngine: 'wiredTiger',
          name: 'rs0',
        },
      });
    } catch (err) {
      if (String(err.message || '').includes('3221225781')) {
        console.error(
          '[DB] Windows Visual C++ Redistributable is missing for local mongod. ' +
            'Either install vc_redist.x64.exe from Microsoft or set MONGODB_URI to a MongoDB Atlas connection string.'
        );
      }
      throw err;
    }
    uri = memoryReplSet.getUri('concert-booking');
    dbMode = 'memory-replset';
  }

  await mongoose.connect(uri, {
    maxPoolSize: 50,
    serverSelectionTimeoutMS: 10000,
    retryWrites: true,
    w: 'majority',
  });

  console.log(`[DB] Connected (${dbMode}) -> ${mongoose.connection.name}`);
  return mongoose.connection;
}

export async function disconnectDatabase() {
  await mongoose.disconnect();
  if (memoryReplSet) {
    await memoryReplSet.stop();
    memoryReplSet = null;
  }
}
