ALTER TABLE "user" ADD COLUMN "strictMode" boolean NOT NULL DEFAULT false;
ALTER TABLE device_recovery
  ALTER COLUMN public_key DROP NOT NULL,
  ALTER COLUMN backup DROP NOT NULL,
  ADD CONSTRAINT recovery_pair CHECK ((public_key IS NULL) = (backup IS NULL));
ALTER TABLE device_keys ALTER COLUMN backup DROP NOT NULL;
