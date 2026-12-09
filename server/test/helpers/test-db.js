import mongoose from 'mongoose';

// ---------------------------------------------------------------------------
// Koneksi MongoDB untuk tes. Mendukung dua mode:
//  1. MONGO_TEST_URI di-set (mis. mongodb://127.0.0.1:27017/miyochat_test)
//  2. tanpa URI  -> mongodb-memory-server (diunduh saat pertama kali)
// Bila tidak ada MongoDB sama sekali, tes integrasi akan DI-SKIP dengan
// pesan jelas (bukan lulus palsu).
// ---------------------------------------------------------------------------

let memoryServer = null;
let connected = false;
let unavailableReason = null;

export async function connectTestDatabase() {
  if (connected) return mongoose.connection;
  const uri = process.env.MONGO_TEST_URI;
  try {
    if (uri) {
      await mongoose.connect(uri, { serverSelectionTimeoutMS: 3000 });
    } else {
      const { MongoMemoryServer } = await import('mongodb-memory-server');
      memoryServer = await MongoMemoryServer.create();
      await mongoose.connect(memoryServer.getUri(), { serverSelectionTimeoutMS: 5000 });
    }
    connected = true;
    return mongoose.connection;
  } catch (error) {
    unavailableReason = error.message;
    return null;
  }
}

export async function resetDatabase() {
  if (!connected) return;
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

export async function disconnectTestDatabase() {
  if (connected) await mongoose.disconnect();
  if (memoryServer) await memoryServer.stop();
  connected = false;
  memoryServer = null;
}

export function databaseAvailable() {
  return connected;
}

export function databaseUnavailableReason() {
  return unavailableReason;
}
