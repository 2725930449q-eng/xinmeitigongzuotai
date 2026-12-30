-- Windows v3.0 isolation candidate: separate migration identity.
-- Replaces the structure addition only, not the destructive historical cleanup.
-- Original Mac 019 remains archived as _019_original_BLOCKED.sql and is NOT
-- recorded as executed. Historical planning rows and topic links stay intact.
ALTER TABLE accounts
  ADD COLUMN IF NOT EXISTS operation_strategy jsonb NOT NULL DEFAULT '{}'::jsonb;
