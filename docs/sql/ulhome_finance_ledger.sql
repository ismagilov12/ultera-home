-- ULTERA owner-only operating ledger. Apply only to the existing ULTERA database.
-- There is deliberately no INSERT of real records in source control.
begin;
create table if not exists public.ulhome_finance_ledger (
  source_key text primary key check (length(source_key) between 1 and 180),
  source_url text check (length(source_url) <= 350),
  kind text not null check (kind in ('procurement','payroll','income')),
  status text not null check (status in ('requested','paid','partial','unverified')),
  occurred_on date not null,
  paid_on date,
  party text check (length(party) <= 160),
  memo text check (length(memo) <= 500),
  amount_minor bigint check (amount_minor between 0 and 999999999999),
  paid_minor bigint check (paid_minor between 1 and 999999999999),
  currency text not null default 'UAH' check (currency ~ '^[A-Z]{3}$'),
  evidence_note text check (length(evidence_note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ulhome_finance_ledger_paid_evidence check (
    (status in ('paid','partial') and paid_on is not null and paid_minor is not null)
    or (status in ('requested','unverified') and paid_on is null and paid_minor is null)
  ),
  constraint ulhome_finance_ledger_partial check (status <> 'partial' or amount_minor is null or paid_minor < amount_minor)
);
alter table public.ulhome_finance_ledger enable row level security;
revoke all privileges on table public.ulhome_finance_ledger from public, anon, authenticated, service_role;
grant select on table public.ulhome_finance_ledger to service_role;
create index if not exists ulhome_finance_ledger_occurred_idx on public.ulhome_finance_ledger(occurred_on desc,source_key asc);
create index if not exists ulhome_finance_ledger_paid_idx on public.ulhome_finance_ledger(paid_on) where paid_on is not null;
commit;
