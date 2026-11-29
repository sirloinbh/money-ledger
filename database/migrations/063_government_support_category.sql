-- #430 Default income category for government support payments (the screen shows "Government support"). The name is
-- stored in Korean like the other defaults. A re-run keeps a renamed or hidden one as the user left it.
INSERT INTO ledger_categories (kind, name)
VALUES ('income', U&'\C815\BD80\C9C0\C6D0\AE08') -- Government support
ON CONFLICT (kind, name) DO NOTHING;
