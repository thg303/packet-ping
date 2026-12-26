import { registerHooks } from 'node:module';

let ddlPromise;

function renderColumn(column) {
  const type = column.flags.primaryKey && column.flags.autoIncrement
    ? 'INTEGER'
    : column.kind;
  const parts = [column.name, type];
  if (column.flags.primaryKey) parts.push('PRIMARY KEY');
  if (column.flags.autoIncrement) parts.push('AUTOINCREMENT');
  if (column.flags.notNull) parts.push('NOT NULL');
  if (column.flags.unique) parts.push('UNIQUE');
  if (column.defaultValue !== undefined) {
    const value = column.defaultValue;
    parts.push(`DEFAULT ${value?.__sql ?? value}`);
  }
  if (column.flags.constraint) parts.push(column.flags.constraint);
  return parts.join(' ');
}

function renderExpression(value) {
  if (value && value.__sql) return value.__sql;
  return value.name;
}

function renderSchema(schema) {
  const statements = [];
  for (const descriptor of Object.values(schema)) {
    if (!descriptor?.__table || descriptor.isDeprecated) continue;
    const columns = Object.values(descriptor.columns)
      .filter((column) => !column.flags.deprecated)
      .map(renderColumn)
      .join(', ');
    statements.push(`CREATE TABLE ${descriptor.name} (${columns})`);
    for (const extra of Object.values(descriptor.extras)) {
      if (!extra?.name || extra.isDeprecated) continue;
      const unique = extra.unique ? 'UNIQUE ' : '';
      const columnsSql = extra.columns.map(renderExpression).join(', ');
      const where = extra._where ? ` WHERE ${renderExpression(extra._where)}` : '';
      statements.push(
        `CREATE ${unique}INDEX ${extra.name} ON ${descriptor.name} (${columnsSql})${where}`,
      );
    }
  }
  return statements.join(';\n') + ';';
}

export async function schemaDdl() {
  if (!ddlPromise) {
    registerHooks({
      resolve(specifier, context, nextResolve) {
        if (specifier === 'sdk/db') {
          return {
            url: new URL('./sdkDbStub.js', import.meta.url).href,
            shortCircuit: true,
          };
        }
        return nextResolve(specifier, context);
      },
    });
    ddlPromise = import('../../tgcloud/schema.js').then(renderSchema);
  }
  return ddlPromise;
}
