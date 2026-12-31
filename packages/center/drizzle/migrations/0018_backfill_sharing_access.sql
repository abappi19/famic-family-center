-- Carry the old boolean choice over: allowed answers on its own (auto), not allowed declines (off).
UPDATE "sharing_policies" SET "access" = CASE WHEN "allowed" THEN 'auto' ELSE 'off' END WHERE "access" IS NULL;
