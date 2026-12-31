ALTER TABLE "todos" ADD COLUMN "important" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "my_day_on" varchar(10);--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "my_day_by" uuid;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "steps" jsonb;--> statement-breakpoint
ALTER TABLE "todos" ADD CONSTRAINT "todos_my_day_by_users_id_fk" FOREIGN KEY ("my_day_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;