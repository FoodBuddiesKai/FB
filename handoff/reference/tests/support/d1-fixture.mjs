// D1 batch executes all of its statements in a single transaction. The wrapped
// connection intentionally shares one database across all users and requests.
export function d1Adapter(sqlite) {
  const stats = sqlite.prepare("SELECT total_changes() AS changes, last_insert_rowid() AS last_row_id");
  class Statement {
    constructor(sql, bindings = []) {
      this.sql = sql;
      this.bindings = bindings;
    }
    bind(...values) { return new Statement(this.sql, values); }
    async first(column) {
      const row = sqlite.prepare(this.sql).get(...this.bindings);
      return column ? row?.[column] ?? null : row ?? null;
    }
    execute() {
      const before = stats.get().changes;
      const results = sqlite.prepare(this.sql).all(...this.bindings);
      const after = stats.get();
      return { success: true, results, meta: { changes: after.changes - before, last_row_id: after.last_row_id } };
    }
    async run() { return this.execute(); }
    async all() { return this.execute(); }
  }
  return {
    withSession() { return this; },
    prepare(sql) { return new Statement(sql); },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(statement => statement.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

