export {
  blob,
  index,
  integer,
  real,
  sql,
  table,
  text,
  uniqueIndex,
} from './sdkDbStub.js';

const state = {
  tables: {},
  calls: [],
  rawRunResults: [],
  updateResults: [],
};

export function resetRuntimeDb(tables = {}) {
  state.tables = Object.fromEntries(
    Object.entries(tables).map(([name, rows]) => [name, rows.map((row) => ({ ...row }))]),
  );
  state.calls = [];
  state.rawRunResults = [];
  state.updateResults = [];
}

export function queueRawRunResult(result) {
  state.rawRunResults.push(result);
}

export function queueUpdateResult(tableName, result) {
  state.updateResults.push({ table: tableName, result });
}

export function runtimeDbCalls(kind) {
  return kind ? state.calls.filter((call) => call.kind === kind) : [...state.calls];
}

export function runtimeTable(name) {
  return state.tables[name] ?? [];
}

export function eq(column, value) {
  return { kind: 'eq', column: column.name, value };
}

export function ne(column, value) {
  return { kind: 'ne', column: column.name, value };
}

export function isNull(column) {
  return { kind: 'isNull', column: column.name };
}

export function isNotNull(column) {
  return { kind: 'isNotNull', column: column.name };
}

export function inArray(column, values) {
  return { kind: 'inArray', column: column.name, values };
}

export function and(...conditions) {
  return { kind: 'and', conditions: conditions.flat().filter(Boolean) };
}

export function or(...conditions) {
  return { kind: 'or', conditions: conditions.flat().filter(Boolean) };
}

export function asc(column) {
  return { kind: 'asc', column: column.name };
}

export function desc(column) {
  return { kind: 'desc', column: column.name };
}

function columnKey(table, sqlName) {
  for (const [key, column] of Object.entries(table.columns ?? {})) {
    if (column.name === sqlName) return key;
  }
  return sqlName;
}

function matches(table, row, condition) {
  if (!condition) return true;
  const key = condition.column === undefined ? null : columnKey(table, condition.column);
  if (condition.kind === 'eq') return row[key] === condition.value;
  if (condition.kind === 'ne') return row[key] !== condition.value;
  if (condition.kind === 'isNull') return row[key] === null || row[key] === undefined;
  if (condition.kind === 'isNotNull') return row[key] !== null && row[key] !== undefined;
  if (condition.kind === 'inArray') return condition.values.includes(row[key]);
  if (condition.kind === 'and') return condition.conditions.every((item) => matches(table, row, item));
  if (condition.kind === 'or') return condition.conditions.some((item) => matches(table, row, item));
  throw new Error(`Unsupported condition: ${condition.kind}`);
}

function filteredRows(table, condition) {
  return (state.tables[table.name] ?? []).filter((row) => matches(table, row, condition));
}

function orderRows(table, rows, orders) {
  if (orders.length === 0) return rows;
  return [...rows].sort((left, right) => {
    for (const order of orders) {
      const key = columnKey(table, order.column);
      const direction = order.kind === 'desc' ? -1 : 1;
      if (left[key] < right[key]) return -direction;
      if (left[key] > right[key]) return direction;
    }
    return 0;
  });
}

function selectRows(fields) {
  return function runSelect() {
    let rows = filteredRows(this.table, this.condition);
    rows = orderRows(this.table, rows, this.orders);
    if (this.offsetCount !== undefined) rows = rows.slice(this.offsetCount);
    if (this.limitCount !== undefined) rows = rows.slice(0, this.limitCount);
    if (!fields) return rows.map((row) => ({ ...row }));
    return rows.map((row) => {
      const projected = {};
      for (const [outputKey, column] of Object.entries(fields)) {
        projected[outputKey] = row[columnKey(this.table, column.name)];
      }
      return projected;
    });
  };
}

function makeSelect(fields) {
  const query = {
    table: null,
    condition: null,
    orders: [],
    limitCount: undefined,
    offsetCount: undefined,
    from(table) {
      this.table = table;
      return this;
    },
    where(condition) {
      this.condition = condition;
      return this;
    },
    orderBy(...orders) {
      this.orders = orders;
      return this;
    },
    limit(count) {
      this.limitCount = count;
      return this;
    },
    offset(count) {
      this.offsetCount = count;
      return this;
    },
    async all() {
      return selectRows(fields).call(this);
    },
    async get() {
      return selectRows(fields).call(this)[0];
    },
  };
  return query;
}

function makeUpdate(table) {
  const query = {
    values: {},
    condition: null,
    withReturning: false,
    set(values) {
      this.values = values;
      return this;
    },
    where(condition) {
      this.condition = condition;
      return this;
    },
    returning() {
      this.withReturning = true;
      return this;
    },
    async run() {
      state.calls.push({
        kind: 'update',
        table: table.name,
        values: this.values,
        condition: this.condition,
      });
      const queuedIndex = state.updateResults.findIndex((entry) => entry.table === table.name);
      if (queuedIndex !== -1) {
        const [{ result }] = state.updateResults.splice(queuedIndex, 1);
        return result;
      }
      const changed = [];
      for (const row of state.tables[table.name] ?? []) {
        if (!matches(table, row, this.condition)) continue;
        Object.assign(row, this.values);
        changed.push({ ...row });
      }
      return this.withReturning ? changed : { rowsAffected: changed.length };
    },
  };
  return query;
}

function makeDelete(table) {
  const query = {
    condition: null,
    withReturning: false,
    where(condition) {
      this.condition = condition;
      return this;
    },
    returning() {
      this.withReturning = true;
      return this;
    },
    async run() {
      state.calls.push({
        kind: 'delete',
        table: table.name,
        condition: this.condition,
      });
      const rows = state.tables[table.name] ?? [];
      const kept = [];
      const removed = [];
      for (const row of rows) {
        if (matches(table, row, this.condition)) removed.push({ ...row });
        else kept.push(row);
      }
      state.tables[table.name] = kept;
      return this.withReturning ? removed : { rowsAffected: removed.length };
    },
  };
  return query;
}

function rowKeyFor(table, target) {
  if (!target) return null;
  const columns = target.name ? [target] : (Array.isArray(target) ? target : []);
  if (columns.length === 0) return null;
  const match = Object.entries(table.columns ?? {})
    .find(([, column]) => column.name === columns[0].name);
  return match ? match[0] : columns[0].name;
}

function insertConflictKeys(table, values, options) {
  if (options?.target) {
    const targets = Array.isArray(options.target) ? options.target : [options.target];
    return targets.map((target) => rowKeyFor(table, target));
  }
  if (values.key !== undefined) return ['key'];
  return [];
}

function makeInsert(table) {
  const query = {
    rows: [],
    conflictDoNothing: false,
    conflictDoNothingOptions: null,
    conflictUpdate: null,
    values(values) {
      this.rows = Array.isArray(values) ? values : [values];
      return this;
    },
    onConflictDoNothing(options) {
      this.conflictDoNothing = true;
      this.conflictDoNothingOptions = options ?? null;
      return this;
    },
    onConflictDoUpdate(options) {
      this.conflictUpdate = options;
      return this;
    },
    returning() {
      this.withReturning = true;
      return this;
    },
    async run() {
      state.calls.push({ kind: 'insert', table: table.name, values: this.rows });
      const rows = state.tables[table.name] ?? [];
      const output = [];
      for (const values of this.rows) {
        if (this.conflictUpdate) {
          const key = rowKeyFor(table, this.conflictUpdate.target);
          const existing = rows.find((row) => row[key] === values[key]);
          if (existing) {
            Object.assign(existing, this.conflictUpdate.set);
            output.push({ ...existing });
            continue;
          }
        }
        if (this.conflictDoNothing) {
          const keys = insertConflictKeys(table, values, this.conflictDoNothingOptions);
          const duplicate = keys.length > 0
            && rows.some((row) => keys.every((key) => row[key] === values[key]));
          if (duplicate) continue;
        }
        const id = rows.reduce((max, row) => Math.max(max, Number(row.id) || 0), 0) + 1;
        const row = { id, ...values };
        rows.push(row);
        output.push({ ...row });
      }
      state.tables[table.name] = rows;
      return this.withReturning ? output : { rowsAffected: output.length };
    },
  };
  return query;
}

const db = {
  select(fields) {
    return makeSelect(fields);
  },
  update(table) {
    return makeUpdate(table);
  },
  delete(table) {
    return makeDelete(table);
  },
  insert(table) {
    return makeInsert(table);
  },
  async run(sql, params) {
    state.calls.push({ kind: 'run', sql, params });
    const next = state.rawRunResults.shift();
    return next ?? { rowsAffected: 1 };
  },
};

export default db;
