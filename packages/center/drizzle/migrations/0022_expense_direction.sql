ALTER TABLE "expense_recurrences" ADD COLUMN "direction" text DEFAULT 'out' NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "direction" text DEFAULT 'out' NOT NULL;