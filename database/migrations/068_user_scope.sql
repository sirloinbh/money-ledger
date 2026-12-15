-- Per-user data (#444, epic sirloinbh/project-standards#1321). Every table of a person's own data gets a user_id and a
-- row-level security policy: a request sees and writes only the rows of app.user_id, the user the API sets per connection.
--
-- The rows that exist today belong to the owner. Their id is the database setting app.owner_id, set once on the server
-- (ALTER DATABASE ... SET app.owner_id = '<shared-auth user id>'); this file fails, and changes nothing, when rows exist
-- and it is not set. The one exception is ledger_categories on a database with no ledger entries: it only holds the
-- default categories the migrations seed, so a new install (and the test database) gets them as the 'local' user.
-- The default of user_id is the connection's app.user_id, so an INSERT needs no change; the jobs and the Kakao skill
-- run as the owner (scopedPool with OWNER_USER_ID in server.ts).
--
-- Shared on purpose, no user_id: securities, security_prices, fx_rates, price_fetch_state, price_api_calls,
-- krx_market_days, krx_holidays, krx_holiday_sync, base_rates, news_items (public market data and news), the Level module
-- tables (goal_settings, goal_metrics, level_plans, level_results, plan_revisions, sub_goals, goal_links: central module),
-- app_settings (app-wide, no code reads it), idempotency_keys (already keyed by user_id in every query; the purge job
-- deletes the expired keys of every user), schema_migrations. Still single-owner and guarded in the API until the next
-- stage: kakao_connection, kakao_login_states, kakao_commands (one KakaoTalk connection).
DO $$
DECLARE
  owner text := nullif(current_setting('app.owner_id', true), '');
  tbl text;
  missing bigint;
  holder text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'audit_log', 'budget_alerts_sent', 'daily_picks', 'ledger_budgets', 'ledger_categories', 'ledger_category_rules',
    'ledger_entries', 'ledger_entry_photos', 'ledger_entry_splits', 'ledger_fixed_cost_runs', 'ledger_fixed_costs',
    'ledger_loan_runs', 'ledger_loans', 'ledger_payslip_lines', 'ledger_payslips', 'ledger_recurring_dismissals',
    'ledger_savings', 'ledger_savings_runs', 'ledger_support_marks', 'ledger_support_reminders', 'ledger_tax_salaries',
    'ledger_tax_settlements', 'mock_accounts', 'mock_cash_flows', 'mock_holdings', 'mock_orders',
    'mock_position_questions', 'mock_positions', 'mock_snapshots', 'net_worth_snapshots', 'portfolio_assets',
    'portfolio_income', 'portfolio_prepaid_usages', 'portfolio_trades', 'savings_goals', 'spending_report_changes',
    'spending_reports'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS user_id text', tbl);
    EXECUTE format('SELECT count(*) FROM %I WHERE user_id IS NULL', tbl) INTO missing;
    holder := owner;
    IF missing > 0 AND owner IS NULL THEN
      IF tbl = 'ledger_categories' AND NOT EXISTS (SELECT 1 FROM ledger_entries) THEN
        holder := 'local';
      ELSE
        RAISE EXCEPTION 'app.owner_id is not set, but % has % rows to give to the owner', tbl, missing;
      END IF;
    END IF;
    EXECUTE format('UPDATE %I SET user_id = $1 WHERE user_id IS NULL', tbl) USING holder;
    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN user_id SET DEFAULT coalesce(nullif(current_setting(''app.user_id'', true), ''''), ''local'')',
      tbl);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN user_id SET NOT NULL', tbl);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (user_id)', tbl || '_user_id_idx', tbl);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', tbl || '_user_isolation', tbl);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (user_id = current_setting(''app.user_id'', true)) WITH CHECK (user_id = current_setting(''app.user_id'', true))',
      tbl || '_user_isolation', tbl);
  END LOOP;
END
$$;

-- "One per person" keys now include the person. A key that holds ids of one person's rows stays as it is, because those
-- ids are already unique across everyone: the budget, alert and run keys (category_id, month) / (fixed_cost_id, month) /
-- (loan_id, month) / (savings_id, month), mock_holdings (account_id, security_id), mock_snapshots (account_id,
-- snapshot_date), mock_position_questions (position_id, question_date), the entry_id and order_id links, request_key.
-- ledger_categories (kind, name) also stays globally unique for now: CI and a new install apply every file twice, and
-- 059, 060 and 063 (applied, so their checksums cannot change) name ON CONFLICT (kind, name), which needs exactly that key.
-- Stage 3 changes it to (user_id, kind, name) together with those three files.
-- daily_picks keeps one pick per day for everyone: the daily pick job runs for the owner only until it is made
-- multi-user (its ON CONFLICT names pick_date).
--
-- Each constraint is found by its columns, not by its name, then dropped and made again with user_id in front. A second
-- run finds nothing to drop and the new one already exists.
DO $$
DECLARE
  item record;
  old_name text;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('ledger_payslips', 'u', 'pay_month', 'ledger_payslips_pay_month_key'),
      ('spending_reports', 'u', 'period,start_date', 'spending_reports_period_key'),
      ('net_worth_snapshots', 'p', 'snapshot_date', 'net_worth_snapshots_pkey'),
      ('ledger_recurring_dismissals', 'p', 'merchant_key', 'ledger_recurring_dismissals_pkey'),
      ('ledger_tax_salaries', 'p', 'tax_year', 'ledger_tax_salaries_pkey'),
      ('ledger_tax_settlements', 'p', 'tax_year', 'ledger_tax_settlements_pkey')
    ) AS keys (tbl, kind, cols, new_name)
  LOOP
    SELECT c.conname INTO old_name
    FROM pg_constraint c
    WHERE c.conrelid = item.tbl::regclass AND c.contype = item.kind::"char"
      AND (SELECT string_agg(a.attname::text, ',' ORDER BY array_position(c.conkey, a.attnum))
           FROM pg_attribute a WHERE a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)) = item.cols;
    IF old_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', item.tbl, old_name);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid = item.tbl::regclass AND conname = item.new_name
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I %s (user_id, %s)',
        item.tbl, item.new_name, CASE item.kind WHEN 'p' THEN 'PRIMARY KEY' ELSE 'UNIQUE' END, item.cols);
    END IF;
  END LOOP;
END
$$;

-- One rule per keyword and kind and person, ignoring letter case.
DROP INDEX IF EXISTS ledger_category_rules_keyword_key;
CREATE UNIQUE INDEX IF NOT EXISTS ledger_category_rules_keyword_key
  ON ledger_category_rules (user_id, kind, lower(keyword));

-- Importing the same card file again finds its entries, for each person.
DROP INDEX IF EXISTS ledger_entries_source_key;
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_source_key
  ON ledger_entries (user_id, source, source_card, source_ref) WHERE source IS NOT NULL;

-- One open mock account for each user.
DROP INDEX IF EXISTS mock_accounts_one_open_idx;
CREATE UNIQUE INDEX IF NOT EXISTS mock_accounts_one_open_idx ON mock_accounts (user_id) WHERE closed_at IS NULL;
