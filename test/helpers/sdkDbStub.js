class Column {
  constructor(kind, name, options = {}) {
    this.kind = kind;
    this.name = name;
    this.options = options;
    this.flags = {};
  }

  primaryKey(options = {}) {
    this.flags.primaryKey = true;
    this.flags.autoIncrement = Boolean(options.autoIncrement);
    return this;
  }

  notNull() {
    this.flags.notNull = true;
    return this;
  }

  unique() {
    this.flags.unique = true;
    return this;
  }

  default(value) {
    this.defaultValue = value;
    return this;
  }

  deprecated() {
    this.flags.deprecated = true;
    return this;
  }

  constraint(value) {
    this.flags.constraint = value;
    return this;
  }
}

class Index {
  constructor(name, unique = false) {
    this.name = name;
    this.unique = unique;
    this.columns = [];
  }

  on(...columns) {
    this.columns = columns;
    return this;
  }

  where(expression) {
    this._where = expression;
    return this;
  }

  deprecated() {
    this.isDeprecated = true;
    return this;
  }
}

function renderFragment(value) {
  if (value && value.__sql) return value.__sql;
  if (value instanceof Column) return value.name;
  if (typeof value === 'string') return `'${value.replaceAll("'", "''")}'`;
  return String(value);
}

export function sql(strings, ...values) {
  let text = '';
  strings.forEach((part, index) => {
    text += part;
    if (index < values.length) text += renderFragment(values[index]);
  });
  return { __sql: text };
}

export function integer(name, options) {
  return new Column('INTEGER', name, options);
}

export function text(name, options) {
  return new Column('TEXT', name, options);
}

export function blob(name, options) {
  return new Column('BLOB', name, options);
}

export function real(name, options) {
  return new Column('REAL', name, options);
}

export function index(name) {
  return new Index(name);
}

export function uniqueIndex(name) {
  return new Index(name, true);
}

export function table(name, columns, extra = () => ({})) {
  const descriptor = {
    __table: true,
    name,
    columns,
    extras: extra(columns),
  };
  for (const [key, column] of Object.entries(columns)) descriptor[key] = column;
  descriptor.deprecated = () => descriptor;
  return descriptor;
}
