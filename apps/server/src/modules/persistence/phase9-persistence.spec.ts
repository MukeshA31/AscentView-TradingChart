import { addMoney, divDecimal, mulDecimal, subMoney, toFixedNumber } from './decimal-math';
import { applyPhase9Migration, PHASE9_MIGRATION_VERSION, rollbackPhase9Migration } from '../../migrations/phase9.migration';
import { withDbTransaction } from './pg-repository.service';

describe('Phase 9.2: PostgreSQL Persistence, Transactions & Decimal Safety', () => {
  test('decimal-math avoids floating point drift in balances and P/L', () => {
    // Classic JS float trap: 0.1 + 0.2 === 0.30000000000000004
    expect(addMoney(0.1, 0.2, 2)).toBe(0.3);
    expect(subMoney(100.55, 0.35, 2)).toBe(100.2);
    expect(mulDecimal(100.05, 3, 2)).toBe(300.15);
    expect(divDecimal(10, 3, 4)).toBe(3.3333);
    expect(toFixedNumber(1.005, 2)).toBe(1.01);
  });

  test('applies and rolls back 004_phase9_enterprise_persistence migration cleanly', async () => {
    const executedSql: string[] = [];
    const mockClient = {
      query: jest.fn(async (sql: string) => {
        executedSql.push(sql);
        if (sql.includes('SELECT version FROM schema_migrations')) {
          return { rows: [] };
        }
        return { rows: [] };
      })
    } as any;

    await applyPhase9Migration(mockClient);
    expect(executedSql.some(s => s.includes('CREATE TABLE IF NOT EXISTS paper_accounts'))).toBe(true);
    expect(executedSql.some(s => s.includes('CREATE TABLE IF NOT EXISTS trading_signals'))).toBe(true);
    expect(executedSql.some(s => s.includes('CREATE TABLE IF NOT EXISTS execution_orders'))).toBe(true);
    expect(executedSql.some(s => s.includes('CREATE TABLE IF NOT EXISTS tenants'))).toBe(true);
    expect(executedSql.some(s => s.includes('INSERT INTO schema_migrations'))).toBe(true);

    await rollbackPhase9Migration(mockClient);
    expect(executedSql.some(s => s.includes('DROP TABLE IF EXISTS'))).toBe(true);
    expect(PHASE9_MIGRATION_VERSION).toBe('004_phase9_enterprise_persistence');
  });

  test('withDbTransaction commits on success and rolls back on failure', async () => {
    const ops: string[] = [];
    const fakeClient = {
      query: jest.fn(async (sql: string) => {
        ops.push(sql);
        return { rows: [] };
      }),
      release: jest.fn()
    };
    const fakePool = { connect: jest.fn(async () => fakeClient) } as any;

    const val = await withDbTransaction(async c => {
      await c.query('UPDATE paper_accounts SET balance = 500');
      return 42;
    }, fakePool);
    expect(val).toBe(42);
    expect(ops).toEqual(['BEGIN', 'UPDATE paper_accounts SET balance = 500', 'COMMIT']);

    ops.length = 0;
    await expect(
      withDbTransaction(async c => {
        await c.query('INSERT INTO paper_orders VALUES (1)');
        throw new Error('DB Constraint Error');
      }, fakePool)
    ).rejects.toThrow('DB Constraint Error');
    expect(ops).toEqual(['BEGIN', 'INSERT INTO paper_orders VALUES (1)', 'ROLLBACK']);
  });
});
