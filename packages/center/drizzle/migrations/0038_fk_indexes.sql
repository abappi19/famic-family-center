CREATE INDEX "attachment_recipients_device_idx" ON "attachment_recipients" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "devices_user_idx" ON "devices" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "sessions_device_idx" ON "sessions" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "sessions_parent_device_idx" ON "sessions" USING btree ("parent_device_id");--> statement-breakpoint
CREATE INDEX "envelopes_sender_device_idx" ON "envelopes" USING btree ("sender_device_id");--> statement-breakpoint
CREATE INDEX "envelopes_sender_user_idx" ON "envelopes" USING btree ("sender_user_id");