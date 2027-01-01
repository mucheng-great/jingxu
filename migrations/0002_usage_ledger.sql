create table if not exists usage_ledger (
  id text primary key,
  at timestamptz not null default now(),
  kind text not null,
  project_id text not null default '',
  title text not null default '',
  amount integer not null,
  unit text not null,
  detail text not null default '',
  ref text not null
);

create unique index if not exists usage_ledger_ref_uidx on usage_ledger (ref);
create index if not exists usage_ledger_at_idx on usage_ledger (at desc);
