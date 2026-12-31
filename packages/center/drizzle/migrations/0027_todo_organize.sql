ALTER TABLE "todo_lists" ADD COLUMN "group_name" varchar(40);--> statement-breakpoint
ALTER TABLE "todo_lists" ADD COLUMN "color" varchar(16);--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "position" double precision;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "started_at" timestamp with time zone;