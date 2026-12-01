const mongoose = require('mongoose');

const RETRY_MS = 15000;
const isServerless = () => Boolean(process.env.VERCEL);

let connPromise = null;
let retryTimer = null;
let warnedFallback = false;

// Connect once and share the connection. On Vercel the module (and this connection) is
// reused across requests on a warm instance; each request awaits it via ensureDatabase.
// On a normal server, a failed connection retries in the background every 15 seconds.
const connectDB = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve(mongoose.connection);
  if (connPromise) return connPromise;

  const mongoUri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/kuberagold';
  connPromise = mongoose
    .connect(mongoUri, {
      // Cold starts on Vercel can need longer for the first Atlas handshake (function limit is 15 s)
      serverSelectionTimeoutMS: isServerless() ? 8000 : 5000,
      // Few connections per instance, and idle ones closed: during a traffic surge Vercel starts
      // many instances at once, and together they must stay under the Atlas connection limit
      maxPoolSize: isServerless() ? 3 : 10,
      minPoolSize: 0,
      maxIdleTimeMS: isServerless() ? 20000 : 0,
    })
    .then((conn) => {
      console.log(`[Database] MongoDB connected: ${conn.connection.host}`);
      return conn.connection;
    })
    .catch((error) => {
      connPromise = null; // let the next request (or retry) try again
      console.warn(`[Database Warning] Could not connect to MongoDB: ${error.message}`);
      if (process.env.NODE_ENV === 'production') {
        console.warn('[Database] Production mode: API answers 503 until the database is reachable.');
      } else if (!warnedFallback) {
        warnedFallback = true;
        console.warn('[Database Note] Development fallback: using the in-memory demo store. Nothing you change is saved until MongoDB connects.');
      }
      if (!isServerless()) {
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => connectDB().catch(() => {}), RETRY_MS);
      }
      throw error;
    });
  return connPromise;
};

// Resolves true as soon as the connection is up again, or false after `ms`.
const waitForConnection = (ms) => new Promise((resolve) => {
  if (mongoose.connection.readyState === 1) return resolve(true);
  const conn = mongoose.connection;
  const done = (ok) => {
    clearTimeout(timer);
    conn.off('connected', onUp);
    conn.off('reconnected', onUp);
    resolve(ok);
  };
  const onUp = () => done(true);
  const timer = setTimeout(() => done(false), ms);
  conn.on('connected', onUp);
  conn.on('reconnected', onUp);
});

// Express middleware: in production/serverless, wait for the database before handling
// the request. In development it never waits, so the memory fallback stays fast.
// Two cases: a new instance still connecting (cold start), and a warm instance whose earlier
// connection dropped (e.g. Atlas busy during a traffic surge). Before, the second case answered
// 503 instantly; now it waits up to 3 s for the driver to reconnect, then starts a fresh connection.
// Shared by all requests waiting at the same moment, so only one reconnect happens
let recovering = null;
const recover = () => {
  if (!recovering) {
    recovering = (async () => {
      const lostEarlierConnection = connPromise && mongoose.connection.readyState !== 2;
      if (lostEarlierConnection && !(await waitForConnection(3000))) {
        console.warn('[Database] Connection did not come back within 3 s; reconnecting.');
        connPromise = null;
        await mongoose.disconnect().catch(() => {});
      }
      if (mongoose.connection.readyState !== 1) await connectDB();
    })().catch(() => {}).finally(() => { recovering = null; });
  }
  return recovering;
};

const ensureDatabase = async (req, res, next) => {
  const mustWait = process.env.NODE_ENV === 'production' || isServerless();
  if (mustWait && mongoose.connection.readyState !== 1) {
    await recover(); // on failure, requireDatabaseInProduction answers 503
  }
  next();
};

mongoose.connection.on('disconnected', () => console.warn('[Database] MongoDB disconnected; the driver will try to reconnect.'));
mongoose.connection.on('reconnected', () => console.log('[Database] MongoDB reconnected.'));

module.exports = connectDB;
module.exports.ensureDatabase = ensureDatabase;
