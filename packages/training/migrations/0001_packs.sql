ALTER TABLE `training_booking` ADD `pack_id` integer REFERENCES pack(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `training_booking` ADD `counts` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `training_booking_pack_idx` ON `training_booking` (`pack_id`);