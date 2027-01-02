-- One retired login. Fail closed if reassigned, or if the replacement
-- owner is no longer attached to the active shop.
DO $$
DECLARE
  retired_id text;
BEGIN
  SELECT u."_id" INTO retired_id FROM users u
  WHERE u.username = 'hariom' AND u.role = 'owner' AND u."primaryBranchId" IS NULL
    AND encode(sha256(convert_to(u."_id", 'UTF8')), 'hex') = '885ebe39c9ba0daedc491dccbcda9cca4d852b4380b7313e15aee5dc20b5498e'
    AND EXISTS (
      SELECT 1 FROM users replacement
      JOIN branches shop ON shop."_id" = replacement."primaryBranchId"
      JOIN "_BranchToUser" link ON link."B" = replacement."_id" AND link."A" = shop."_id"
      WHERE lower(replacement.username) = 'bhanu' AND replacement.role = 'owner'
        AND shop.name = 'Falka bajar' AND shop."isActive"
    )
  FOR UPDATE;
  IF retired_id IS NULL THEN RETURN; END IF;

  BEGIN
    DELETE FROM users WHERE "_id" = retired_id;
  EXCEPTION WHEN foreign_key_violation OR restrict_violation THEN
    -- Keep the historical attribution for carts and withdrawals.
    DELETE FROM "_BranchToUser" WHERE "B" = retired_id;
    UPDATE users SET role = 'archived', username = 'archived-' || retired_id,
      "passwordHash" = '', mobile = '', updated_at = CURRENT_TIMESTAMP
      WHERE "_id" = retired_id;
  END;
END $$;
