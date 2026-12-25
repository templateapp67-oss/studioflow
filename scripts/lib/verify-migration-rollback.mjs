import assert from 'node:assert/strict';

const trackedSchemas = ['public', 'studioflow_commercial', 'studioflow_private'];

async function snapshotMigrationState(db) {
  const relations = (await db.query(`
    select n.nspname as schema_name, c.relname, c.relkind,
           c.relrowsecurity, c.relforcerowsecurity, coalesce(c.relacl::text, '') as acl,
           case when c.relkind in ('v', 'm') then pg_get_viewdef(c.oid, true) else '' end as view_definition
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = any($1::text[])
       and c.relkind in ('r','p','v','m','S','f')
     order by n.nspname, c.relname
  `, [trackedSchemas])).rows;
  const columns = (await db.query(`
    select table_schema, table_name, ordinal_position, column_name, data_type, udt_name,
           is_nullable, column_default, character_maximum_length, numeric_precision, numeric_scale
      from information_schema.columns
     where table_schema = any($1::text[])
     order by table_schema, table_name, ordinal_position
  `, [trackedSchemas])).rows;
  const constraints = (await db.query(`
    select n.nspname as schema_name, r.relname as table_name, c.conname, c.contype,
           c.convalidated, pg_get_constraintdef(c.oid, true) as definition
      from pg_constraint c
      join pg_class r on r.oid = c.conrelid
      join pg_namespace n on n.oid = r.relnamespace
     where n.nspname = any($1::text[])
     order by n.nspname, r.relname, c.conname
  `, [trackedSchemas])).rows;
  const policies = (await db.query(`
    select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
      from pg_policies where schemaname = any($1::text[])
     order by schemaname, tablename, policyname
  `, [trackedSchemas])).rows;
  const routines = (await db.query(`
    select n.nspname as schema_name, p.proname, p.prokind,
           pg_get_function_identity_arguments(p.oid) as identity_arguments,
           pg_get_function_result(p.oid) as result_type,
           p.prosecdef as security_definer, p.provolatile as volatility,
           coalesce(p.proconfig::text, '') as config, coalesce(p.proacl::text, '') as acl,
           pg_get_functiondef(p.oid) as definition
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = any($1::text[]) and p.prokind in ('f','p')
     order by n.nspname, p.proname, identity_arguments
  `, [trackedSchemas])).rows;
  const triggers = (await db.query(`
    select n.nspname as schema_name, r.relname as table_name, t.tgname, t.tgenabled,
           pg_get_triggerdef(t.oid, true) as definition
      from pg_trigger t
      join pg_class r on r.oid = t.tgrelid
      join pg_namespace n on n.oid = r.relnamespace
     where not t.tgisinternal and n.nspname = any($1::text[])
     order by n.nspname, r.relname, t.tgname
  `, [trackedSchemas])).rows;
  const tableGrants = (await db.query(`
    select table_schema, table_name, grantee, privilege_type, is_grantable
      from information_schema.table_privileges
     where table_schema = any($1::text[])
     order by table_schema, table_name, grantee, privilege_type
  `, [trackedSchemas])).rows;
  const columnGrants = (await db.query(`
    select table_schema, table_name, column_name, grantee, privilege_type, is_grantable
      from information_schema.column_privileges
     where table_schema = any($1::text[])
     order by table_schema, table_name, column_name, grantee, privilege_type
  `, [trackedSchemas])).rows;
  const routineGrants = (await db.query(`
    select routine_schema, routine_name, specific_name, grantee, privilege_type, is_grantable
      from information_schema.routine_privileges
     where routine_schema = any($1::text[])
     order by routine_schema, routine_name, specific_name, grantee, privilege_type
  `, [trackedSchemas])).rows;
  const enumLabels = (await db.query(`
    select n.nspname as schema_name, t.typname, e.enumsortorder, e.enumlabel
      from pg_enum e join pg_type t on t.oid = e.enumtypid
      join pg_namespace n on n.oid = t.typnamespace
     where n.nspname = any($1::text[])
     order by n.nspname, t.typname, e.enumsortorder
  `, [trackedSchemas])).rows;
  const rowCounts = [];
  for (const relation of relations.filter((row) => ['r', 'p'].includes(row.relkind))) {
    const schema = relation.schema_name.replaceAll('"', '""');
    const table = relation.relname.replaceAll('"', '""');
    const [{ count }] = (await db.query(`select count(*)::text as count from "${schema}"."${table}"`)).rows;
    rowCounts.push([relation.schema_name, relation.relname, count]);
  }
  return { relations, columns, constraints, policies, routines, triggers, tableGrants, columnGrants, routineGrants, enumLabels, rowCounts };
}

/**
 * Prove the migration is fully transactional on the disposable database:
 * execute its statements inside an outer transaction, force a failure after
 * the last statement, roll back, then compare schema, security metadata and
 * table row counts with the pre-migration snapshot. The migration is still
 * applied normally by its owning verifier after this function returns.
 */
export async function assertMigrationRollback(db, sql, label) {
  const before = await snapshotMigrationState(db);
  const transactionalSql = sql
    .replace(/^\s*begin\s*;\s*$/gim, '')
    .replace(/^\s*commit\s*;\s*$/gim, '');
  assert.doesNotMatch(transactionalSql, /^\s*(?:begin|commit)\s*;\s*$/im,
    `${label}: transaction wrappers were removed before rollback simulation`);

  await db.exec('begin');
  try {
    await db.exec(transactionalSql);
  } catch (error) {
    await db.exec('rollback');
    throw new Error(`${label}: migration failed before the deliberate rollback point: ${error instanceof Error ? error.message : String(error)}`);
  }
  await assert.rejects(() => db.exec('select 1 / 0'), /division by zero/i,
    `${label}: the injected failure must abort the migration transaction`);
  await db.exec('rollback');

  const after = await snapshotMigrationState(db);
  assert.deepEqual(after, before, `${label}: rollback must restore schema, RLS, grants, triggers, and row counts`);
  console.log(`PASS: ${label} transaction rollback restores its full tracked PGlite catalog and row counts.`);
}
