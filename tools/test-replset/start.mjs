// Starts a single-node in-memory MongoDB replica set for backend/tests/integration and prints its URI.
// Usage (from this folder):  npm ci --ignore-scripts && node start.mjs
// Then in another terminal:  set MONGO_TEST_URI=<printed uri>  and  python -m pytest tests/integration
// The data lives in memory/temp files only and is gone when this process stops (Ctrl+C).
import { MongoMemoryReplSet } from 'mongodb-memory-server';

const replSet = await MongoMemoryReplSet.create({
  binary: { version: process.env.MONGOMS_VERSION || '8.0.4' },
  replSet: { count: 1, storageEngine: 'wiredTiger' },
});
const uri = replSet.getUri();
console.log(`MONGO_TEST_URI=${uri}`);

const stop = async () => {
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30); // keep running until stopped
