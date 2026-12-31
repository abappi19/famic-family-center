ALTER TABLE "birthdates" ADD COLUMN "set_by_parent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "accepted" boolean DEFAULT false NOT NULL;