ALTER TABLE "todos" ADD COLUMN "kind" text;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "amount_cents" bigint;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "expense_id" uuid;--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "declined_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "todos" ADD CONSTRAINT "todos_expense_id_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."expenses"("id") ON DELETE set null ON UPDATE no action;