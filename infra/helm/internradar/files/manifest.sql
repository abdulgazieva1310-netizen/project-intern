SELECT format('table %s=%s', c.relname,
       (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM %I', c.relname), false, true, '')))[1]::text)
FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
WHERE s.nspname = 'public' AND c.relkind = 'r' ORDER BY c.relname;
SELECT format('indexes=%s', count(*)) FROM pg_indexes WHERE schemaname = 'public';
SELECT format('migration=%s', max(name)) FROM django_migrations WHERE app = 'domain';
