ALTER TABLE "sharing_policies" ALTER COLUMN "access" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "sharing_policies" DROP COLUMN "allowed";