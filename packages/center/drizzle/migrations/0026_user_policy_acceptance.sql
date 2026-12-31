ALTER TABLE "users" ADD COLUMN "policy_version" varchar(16);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "policy_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "policy_accepted_by" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "declared_minor" boolean DEFAULT false NOT NULL;