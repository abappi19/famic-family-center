ALTER TABLE "todos" ADD COLUMN "done_by" uuid;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "repeat" text;--> statement-breakpoint
ALTER TABLE "todos" ADD CONSTRAINT "todos_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;