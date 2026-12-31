CREATE TABLE "sync_applied_ops" (
	"user_id" uuid NOT NULL,
	"op_id" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_applied_ops_user_id_op_id_pk" PRIMARY KEY("user_id","op_id")
);
