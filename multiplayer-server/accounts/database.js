import {MongoClient} from 'mongodb';

// Reuse a bounded pool for the long-lived Render process. The database and
// collections are unchanged, so existing accounts, hashes and sessions survive.
export function createDatabase(uri) {
  let connection;
  const unavailable = () => Object.assign(new Error('Render could not reach MongoDB.'), {
    code: 'DATABASE_UNAVAILABLE', status: 503
  });
  async function connect() {
    if (!connection) {
      let client;
      try {
        client = new MongoClient(uri, {
          maxPoolSize: 10, minPoolSize: 0, maxIdleTimeMS: 60000,
          serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000,
          socketTimeoutMS: 15000, waitQueueTimeoutMS: 8000
        });
      } catch { throw unavailable(); }
      connection = client.connect().then(() => client).catch(async () => {
        connection = undefined;
        await client.close().catch(() => {});
        throw unavailable();
      });
    }
    return connection;
  }
  const useDatabase = async callback => {
    try {
      const client = await connect();
      return await callback(client.db('epikblox'));
    } catch (error) {
      if (/Mongo(?:Network|ServerSelection|OperationTimeout|WaitQueueTimeout)/.test(error?.name || '')) {
        throw unavailable();
      }
      throw error;
    }
  };
  useDatabase.close = async () => {
    const active = connection;
    connection = undefined;
    if (active) await (await active).close();
  };
  return useDatabase;
}
