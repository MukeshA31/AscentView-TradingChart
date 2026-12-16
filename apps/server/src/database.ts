import { Pool } from 'pg';
import { config } from './config';

export class Database {
  private static instance: Pool | null = null;

  public static getPool(): Pool {
    if (!Database.instance) {
      Database.instance = new Pool({
        host: config.db.host,
        port: config.db.port,
        user: config.db.user,
        password: config.db.password,
        database: config.db.name,
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2000,
      });

      Database.instance.on('error', (err) => {
        console.error('Unexpected error on idle PostgreSQL client:', err);
      });
    }
    return Database.instance;
  }

  public static async close(): Promise<void> {
    if (Database.instance) {
      await Database.instance.end();
      Database.instance = null;
    }
  }
}
